// src/tests/sync-clients-stamps-m12.test.ts — the desktop port M12 (the Tier-3
// clients round's S05-class stamping half; RECON §39.2's recorded SYNC FACT:
// tasks [7 cols] + payments [8 cols] carried NO updated_at in 0006 and their
// two hard-DELETE routes were bare).
//
// Coverage (migration 0007 + the module.ts seams + the `clients` scope):
//   • the stamp battery (both adapters) — every visible mutation of a client
//     task/payment moves updated_at: the creates stamp the birth moment, PATCH
//     done (the toggle + its completed_at) and PATCH title stamp the task,
//     PATCH status stamps the payment; a DELETE of a MISSING row stays quiet
//     (no phantom tombstone — the {ok:true} contract is unchanged).
//   • the tombstone battery (both adapters) — the two hard-DELETE routes write
//     their `task`/`payment` tombstone in the SAME transaction as the DELETE
//     (the dev_task precedent), user-scoped in the ledger.
//   • the clients-scope battery (both adapters) — the delta serves tasks +
//     payments under scope=clients with the exact field allow-lists; the
//     strict-since cut (a moved row is served, a quiet row is not, the
//     collection is OMITTED when nothing moved); scope=projects never serves
//     the family; absent scope = all six scopes (the pre-M12 desktop's explicit
//     five-scope pulls keep their shape verbatim); the tombstones are NOT
//     scope-filtered (a clients delete is visible to a projects-scope pull);
//     user isolation both ways (rows + tombstones).
//   • migration backward-compat (node) — a 0006-era DB (the family's birth
//     schema, the pre-0007 live shape) carries legacy rows, the real runner
//     applies 0007 with the sorted-file walk, and the backfill fills
//     updated_at = COALESCE(completed_at, created_at) for tasks and
//     COALESCE(paid_at, created_at) for payments — never a fabricated clock;
//     the upgraded DB then serves the family through the endpoint.

import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSqliteDb } from '../db/sqlite'
import { applyMigrations } from '../db/migrate-node'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface ChangesBody {
  server_time: string
  upserts: Record<string, Record<string, unknown>[]>
  tombstones: { entity: string; entity_id: string; deleted_at: string }[]
  next_cursor: string | null
}

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  userId: string
  headers: Record<string, string>
  close(): void
}

function makeHarness(kind: AdapterKind): Harness {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return { db: t.db, app, userId: '', headers: {}, close: t.close }
}

async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const h = makeHarness(kind)
  h.userId = await makeUser(h.db)
  const token = await createSession(h.db, h.userId)
  h.headers = { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN }
  return h
}

/** The deterministic-stamp tick: consecutive writes must differ for `>` assertions. */
const tick = () => new Promise((r) => setTimeout(r, 6))

async function seedClientProject(h: Harness): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects`, {
    method: 'POST',
    headers: h.headers,
    body: JSON.stringify({ title: 'Client Site', type: 'client', client_name: 'Acme' }),
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function addTask(h: Harness, projectId: string, title = 'site task'): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title }) })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function addPayment(h: Harness, projectId: string, label = 'Deposit'): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}/payments`, { method: 'POST', headers: h.headers, body: JSON.stringify({ label, amount: 500, currency: 'USD' }) })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function pull(h: Harness, query: string): Promise<ChangesBody> {
  const res = await h.app.request(`${ORIGIN}/api/sync/changes${query}`, { headers: h.headers })
  expect(res.status).toBe(200)
  return (await res.json()) as ChangesBody
}

async function stampOf(db: Db, table: string, id: string): Promise<string> {
  const rows = await db.query<{ v: string | null }>(`SELECT updated_at AS v FROM ${table} WHERE id = ?`, [id])
  return rows[0]?.v ?? ''
}

// --- the stamp battery -------------------------------------------------------------------------

describe('M12 client stamps — the S05 stamp law over tasks + payments, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('task create stamps the birth moment (updated_at == created_at, never NULL)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        const tid = await addTask(h, pid)
        const rows = await h.db.query<{ created_at: string; updated_at: string | null }>('SELECT created_at, updated_at FROM tasks WHERE id = ?', [tid])
        expect(rows[0].updated_at).not.toBeNull()
        expect(rows[0].updated_at).toBe(rows[0].created_at)
      } finally {
        h.close()
      }
    })

    it('PATCH done and PATCH title each move the task stamp; the payment twin moves on status', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        const tid = await addTask(h, pid)
        const payId = await addPayment(h, pid)

        const born = await stampOf(h.db, 'tasks', tid)
        await tick()
        const doneRes = await h.app.request(`${ORIGIN}/api/tasks/${tid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ done: 1 }) })
        expect(doneRes.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'tasks', tid))).toBeGreaterThan(Date.parse(born))

        const doneStamp = await stampOf(h.db, 'tasks', tid)
        await tick()
        const titleRes = await h.app.request(`${ORIGIN}/api/tasks/${tid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ title: 'renamed task' }) })
        expect(titleRes.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'tasks', tid))).toBeGreaterThan(Date.parse(doneStamp))

        const payBorn = await stampOf(h.db, 'payments', payId)
        await tick()
        const payRes = await h.app.request(`${ORIGIN}/api/payments/${payId}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ status: 'paid' }) })
        expect(payRes.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'payments', payId))).toBeGreaterThan(Date.parse(payBorn))
      } finally {
        h.close()
      }
    })

    it('a DELETE of a missing row stays quiet — {ok:true}, no phantom tombstone (the contract kept)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const before = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        const ghost = crypto.randomUUID()
        const t = await h.app.request(`${ORIGIN}/api/tasks/${ghost}`, { method: 'DELETE', headers: h.headers })
        expect(t.status).toBe(200)
        expect(((await t.json()) as { ok: boolean }).ok).toBe(true)
        const p = await h.app.request(`${ORIGIN}/api/payments/${ghost}`, { method: 'DELETE', headers: h.headers })
        expect(p.status).toBe(200)
        const after = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        expect(after[0].n).toBe(before[0].n) // the pre-read gates the ledger to real rows
      } finally {
        h.close()
      }
    })
  })
})

// --- the tombstone battery ---------------------------------------------------------------------

describe('M12 client tombstones — the two hard-DELETE routes write in-tx, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('DELETE /api/tasks/:id writes the `task` tombstone beside the DELETE; the delta serves it', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        const tid = await addTask(h, pid)
        const res = await h.app.request(`${ORIGIN}/api/tasks/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const ledger = await h.db.query<{ entity: string; entity_id: string }>('SELECT entity, entity_id FROM sync_tombstones WHERE user_id = ?', [h.userId])
        expect(ledger).toHaveLength(1)
        expect(ledger[0].entity).toBe('task')
        expect(ledger[0].entity_id).toBe(tid)
        const gone = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE id = ?', [tid])
        expect(gone[0].n).toBe(0) // the delete really happened
        const body = await pull(h, '?scope=clients')
        expect(body.tombstones.map((t) => t.entity)).toContain('task')
        expect(body.tombstones.find((t) => t.entity === 'task')?.entity_id).toBe(tid)
      } finally {
        h.close()
      }
    })

    it('DELETE /api/payments/:id writes the `payment` twin; both tombstones ride ANY scope (not scope-filtered)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        const tid = await addTask(h, pid)
        const payId = await addPayment(h, pid)
        await h.app.request(`${ORIGIN}/api/tasks/${tid}`, { method: 'DELETE', headers: h.headers })
        await h.app.request(`${ORIGIN}/api/payments/${payId}`, { method: 'DELETE', headers: h.headers })
        // a projects-scope pull sees the client tombstones too (SYNC.md §4's law)
        const body = await pull(h, '?scope=projects')
        const entities = body.tombstones.map((t) => t.entity)
        expect(entities).toContain('task')
        expect(entities).toContain('payment')
      } finally {
        h.close()
      }
    })

    it('the ledger is user-scoped — another user never sees my task tombstones', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const other = await makeUser(h.db)
        const otherToken = await createSession(h.db, other)
        const otherHeaders = { Cookie: `__Host-hibana_session=${otherToken}`, 'Content-Type': 'application/json', Origin: ORIGIN }
        const pid = await seedClientProject(h)
        const tid = await addTask(h, pid)
        await h.app.request(`${ORIGIN}/api/tasks/${tid}`, { method: 'DELETE', headers: h.headers })
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=clients`, { headers: otherHeaders })
        const body = (await res.json()) as ChangesBody
        expect(body.tombstones).toHaveLength(0) // my delete is invisible to the other user
      } finally {
        h.close()
      }
    })
  })
})

// --- the clients-scope battery ------------------------------------------------------------------

describe('M12 the `clients` scope — the delta contract extension, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('scope=clients serves tasks + payments with the exact field allow-lists', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        const tid = await addTask(h, pid, 'allow-list probe')
        const payId = await addPayment(h, pid, 'Allow probe')
        const body = await pull(h, '?scope=clients')
        expect(Object.keys(body.upserts).sort()).toEqual(['payments', 'tasks']) // no whole-table sets in this scope
        expect(body.upserts.tasks).toHaveLength(1)
        expect(body.upserts.payments).toHaveLength(1)
        expect(Object.keys(body.upserts.tasks[0]).sort()).toEqual(['completed_at', 'created_at', 'done', 'due_date', 'id', 'project_id', 'title', 'updated_at'])
        expect(Object.keys(body.upserts.payments[0]).sort()).toEqual(['amount', 'created_at', 'currency', 'id', 'label', 'paid_at', 'project_id', 'status', 'updated_at'])
        expect(body.upserts.tasks[0].id).toBe(tid)
        expect(body.upserts.payments[0].id).toBe(payId)
      } finally {
        h.close()
      }
    })

    it('the strict-since cut: a moved row is served, a quiet row is not, the collection is omitted when nothing moved', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        const quiet = await addTask(h, pid, 'quiet task')
        const moved = await addTask(h, pid, 'moved task')
        const payId = await addPayment(h, pid)
        const page1 = await pull(h, '?scope=clients')
        expect(page1.upserts.tasks).toHaveLength(2)

        await tick()
        await h.app.request(`${ORIGIN}/api/tasks/${moved}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ done: 1 }) })
        const page2 = await pull(h, `?scope=clients&since=${encodeURIComponent(page1.server_time)}`)
        expect(page2.upserts.tasks).toHaveLength(1)
        expect(page2.upserts.tasks[0].id).toBe(moved) // only the moved row
        expect(page2.upserts.payments).toBeUndefined() // quiet collection OMITTED (absent = no change)
        expect(await stampOf(h.db, 'tasks', quiet)).not.toBe('')

        // an unchanged world since page2's watermark: the whole upserts map is empty
        const page3 = await pull(h, `?scope=clients&since=${encodeURIComponent(page2.server_time)}`)
        expect(Object.keys(page3.upserts)).toHaveLength(0)
        void payId
      } finally {
        h.close()
      }
    })

    it('scope=projects never serves the clients family; absent scope = all six (the family rides)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        await addTask(h, pid)
        await addPayment(h, pid)
        const projects = await pull(h, '?scope=projects')
        expect(projects.upserts.tasks).toBeUndefined()
        expect(projects.upserts.payments).toBeUndefined()
        expect(projects.upserts.projects).toBeDefined() // the scope's own family still rides
        const all = await pull(h, '') // absent = all six scopes
        expect(all.upserts.tasks).toBeDefined()
        expect(all.upserts.payments).toBeDefined()
      } finally {
        h.close()
      }
    })

    it('user isolation — another user sees neither my rows nor my project-joined family', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedClientProject(h)
        await addTask(h, pid, 'secret client task')
        await addPayment(h, pid, 'secret invoice')
        const other = await makeUser(h.db)
        const otherToken = await createSession(h.db, other)
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=clients`, { headers: { Cookie: `__Host-hibana_session=${otherToken}`, Origin: ORIGIN } })
        const body = (await res.json()) as ChangesBody
        expect(body.upserts.tasks ?? []).toHaveLength(0)
        expect(body.upserts.payments ?? []).toHaveLength(0)
      } finally {
        h.close()
      }
    })

    it('the vocabulary guard — an unknown scope name still 400s, the clients cursor round-trips', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const bad = await h.app.request(`${ORIGIN}/api/sync/changes?scope=clients,bogus`, { headers: h.headers })
        expect(bad.status).toBe(400)
        const page = await pull(h, '?scope=clients')
        expect(page.next_cursor).toBeNull() // a two-row family fits one page
      } finally {
        h.close()
      }
    })
  })
})

// --- migration backward-compat (the production upgrade path) -----------------------------------

describe('M12 migration 0007 backward-compat — the 0006-era DB upgraded by the real runner', () => {
  it('node: the backfill fills updated_at from the rows\' own moments — COALESCE(completed_at, created_at) for tasks, COALESCE(paid_at, created_at) for payments', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hibana-m12-upgrade-'))
    try {
      const path = join(dir, 'test.db')
      const full = join(process.cwd(), 'migrations')
      const subset = join(dir, 'migrations')
      mkdirSync(subset)
      for (const f of readdirSync(full)) {
        if (!f.endsWith('.sql')) continue
        const n = Number.parseInt(f.slice(0, 4), 10)
        if (Number.isFinite(n) && n <= 6) copyFileSync(join(full, f), join(subset, f))
      }
      applyMigrations(path, subset) // the DB a pre-0007 prod deploy would have
      // Legacy rows, inserted BEFORE the stamp exists (the 0006-era shape):
      // a done task (completed_at set), an open task (born only), a paid payment,
      // a pending payment. The user INSERT stays on the 0001-era column set
      // (email_verified_at is 0015's — a 0006-era DB does not carry it).
      const adapter = createSqliteDb(path)
      const userId = crypto.randomUUID()
      await adapter.execute(
        "INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [userId, 'legacy', `legacy-${userId.slice(0, 8)}@test.local`, 'pbkdf2$100000$x$y', 'owner', 'en', 'gregorian', 'UTC', '2026-08-01T00:00:00.000Z'],
      )
      const PAST = '2026-08-15T10:00:00.000Z'
      const LATER = '2026-09-01T09:30:00.000Z'
      await adapter.execute('INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, \'Legacy Client\', \'\', \'client\', \'building\', 0, \'\', ?, ?)', [crypto.randomUUID(), userId, PAST, LATER])
      const legacy = await adapter.query<{ id: string }>('SELECT id FROM projects WHERE user_id = ?', [userId])
      const doneTask = crypto.randomUUID()
      const openTask = crypto.randomUUID()
      await adapter.execute('INSERT INTO tasks (id, project_id, title, done, due_date, created_at, completed_at) VALUES (?, ?, \'legacy done\', 1, NULL, ?, ?)', [doneTask, legacy[0].id, PAST, LATER])
      await adapter.execute('INSERT INTO tasks (id, project_id, title, done, due_date, created_at, completed_at) VALUES (?, ?, \'legacy open\', 0, NULL, ?, NULL)', [openTask, legacy[0].id, LATER])
      const paidPay = crypto.randomUUID()
      const pendPay = crypto.randomUUID()
      await adapter.execute('INSERT INTO payments (id, project_id, label, amount, currency, status, paid_at, created_at) VALUES (?, ?, \'legacy paid\', 10, \'USD\', \'paid\', ?, ?)', [paidPay, legacy[0].id, LATER, PAST])
      await adapter.execute('INSERT INTO payments (id, project_id, label, amount, currency, status, paid_at, created_at) VALUES (?, ?, \'legacy pending\', 20, \'USD\', \'pending\', NULL, ?)', [pendPay, legacy[0].id, LATER])
      adapter.close()

      applyMigrations(path, full) // + 0007 (and the rest) by the real runner — 0007 lands FIRST in the sorted walk

      const upgraded = createSqliteDb(path)
      try {
        const tasks = await upgraded.query<{ id: string; updated_at: string | null }>('SELECT id, updated_at FROM tasks WHERE project_id = ?', [legacy[0].id])
        const byId = new Map(tasks.map((t) => [t.id, t.updated_at]))
        expect(byId.get(doneTask)).toBe(LATER) // COALESCE(completed_at, created_at)
        expect(byId.get(openTask)).toBe(LATER) // born-only rows keep their birth moment
        const pays = await upgraded.query<{ id: string; updated_at: string | null }>('SELECT id, updated_at FROM payments WHERE project_id = ?', [legacy[0].id])
        const payById = new Map(pays.map((p) => [p.id, p.updated_at]))
        expect(payById.get(paidPay)).toBe(LATER) // COALESCE(paid_at, created_at)
        expect(payById.get(pendPay)).toBe(LATER)
        // the indexes exist (rule 9)
        const idx = await upgraded.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('idx_tasks_updated', 'idx_payments_updated')")
        expect(idx.map((r) => r.name).sort()).toEqual(['idx_payments_updated', 'idx_tasks_updated'])

        // the upgraded DB serves the family through the endpoint (the S06 upgrade-arm shape)
        const app = createApp({ db: upgraded, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
        const token = await createSession(upgraded, userId)
        const res = await app.request(`${ORIGIN}/api/sync/changes?scope=clients`, { headers: { Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN } })
        expect(res.status).toBe(200)
        const body = (await res.json()) as ChangesBody
        expect(body.upserts.tasks).toHaveLength(2) // the backfilled stamps are served — they ARE the rows' own moments
        expect(body.upserts.payments).toHaveLength(2)
      } finally {
        upgraded.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
