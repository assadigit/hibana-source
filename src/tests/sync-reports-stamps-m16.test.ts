// src/tests/sync-reports-stamps-m16.test.ts — the desktop port M16 (the reports/
// hurdles family's S05-class stamping half; RECON §48's evaluation verdict:
// hurdles carried NO updated_at in 0003 and its delete paths were bare — the
// same gap class 0061/0007/0074 closed before it; backlog_docs was born stamped
// in 0033 with its S04 tombstone already riding the delete, needing only this
// round's registry entry).
//
// Coverage (migration 0077 + the seams in core/hurdles.ts + the MCP cores + the
// `reports` scope):
//   • the stamp battery (both adapters) — every visible mutation of a hurdle
//     moves updated_at: the create stamps the birth moment, PATCH status (the
//     toggle + its solved_at) and PATCH text stamp the row, the drag-reorder
//     stamps EVERY moved row, the MCP cores stamp identically (the "same SQL,
//     same stamps" law), and the MCP undo of a resolve STAMPS the restore
//     (journal.ts's NO_VERSION_TABLES dropped 'hurdles' — a restore IS a
//     visible mutation, the delta must re-serve the row). A DELETE of a
//     MISSING row stays a 404 with no phantom tombstone (the isolation-suite
//     contract kept).
//   • the tombstone battery (both adapters) — the route's hard DELETE and the
//     MCP undo of an add_hurdle write their `hurdle` tombstones in the SAME
//     transaction as the DELETE (the dev_task precedent), user-scoped in the
//     ledger, visible to ANY scope (not scope-filtered); the backlog_doc
//     delete's S04 tombstone rides the same ledger unchanged.
//   • the reports-scope battery (both adapters) — the delta serves hurdles +
//     backlog_docs under scope=reports with the exact field allow-lists; the
//     strict-since cut (a moved row is served, a quiet row is not, the
//     collection is OMITTED when nothing moved); scope=projects never serves
//     the family; absent scope = all seven scopes (the pre-M16 desktop's
//     explicit six-scope pulls keep their shape verbatim); user isolation both
//     ways (rows + tombstones).
//   • migration backward-compat (node) — the LIVE-SHAPE DB (every migration
//     before 0077 applied — both live D1s today) carries legacy hurdle rows,
//     the real runner applies 0077, and the backfill fills updated_at =
//     COALESCE(solved_at, created_at) — never a fabricated clock; the upgraded
//     DB then serves the family through the endpoint.

import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSqliteDb } from '../db/sqlite'
import { applyMigrations } from '../db/migrate-node'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { addHurdleCore, setHurdleStatusCore } from '../routes/mcp/writes'
import { undoAction } from '../routes/mcp/undo'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import type { VerbInput } from '../services/mcp/types'
import type { Config, ProjectRow } from '../types'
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

async function seedProject(h: Harness, title = 'P1'): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects`, {
    method: 'POST',
    headers: h.headers,
    body: JSON.stringify({ title }),
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function addHurdle(h: Harness, projectId: string, text = 'API key expiry\nDisk quota'): Promise<string[]> {
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}/hurdles`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text }) })
  expect(res.status).toBe(201)
  return ((await res.json()) as { ids: string[] }).ids
}

async function addBacklogDoc(h: Harness, projectId: string, title = 'Q1 plan'): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}/backlog/docs`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title, content: 'the plan body' }) })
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

/** The MCP dispatch harness (the mcp-journal shape): a real grant + the real
 * /mcp JSON-RPC endpoint, so the journal rows exist for the undo cores. */
async function mcpCall(h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<{ isError?: boolean; structured: Record<string, unknown> }> {
  const res = await h.app.request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  expect(res.status).toBe(200)
  const text = await res.text()
  const line = text.split('\n').find((l) => l.startsWith('data:')) ?? text
  const body = JSON.parse(line.slice(5).trim()) as { result?: { isError?: boolean; structuredContent?: Record<string, unknown> } }
  return { isError: body.result?.isError, structured: { ...(body.result?.structuredContent ?? {}) } }
}

async function setupMcpUser(h: Harness): Promise<{ userId: string; secret: string }> {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const verbs: VerbInput = { projects: { read: true, write: true } } // the hurdle tools ride the projects verbs
  const grantId = await createGrant(h.db, userId, { name: 'M16Battery', verbs, scope: 'all', approval: 'direct', expiryDays: 0 })
  const created = await createToken(h.db, userId, grantId)
  return { userId, secret: created!.secret }
}

async function seedProjectRow(db: Db, userId: string, title = 'P1'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, title, now, now],
  )
  return id
}

// --- the stamp battery -------------------------------------------------------------------------

describe('M16 hurdle stamps — the S05 stamp law over hurdles, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('hurdle create stamps the birth moment (updated_at == created_at, never NULL)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const ids = await addHurdle(h, pid)
        expect(ids).toHaveLength(2) // the multi-line composer
        const rows = await h.db.query<{ created_at: string; updated_at: string | null }>('SELECT created_at, updated_at FROM hurdles WHERE id = ?', [ids[0]])
        expect(rows[0].updated_at).not.toBeNull()
        expect(rows[0].updated_at).toBe(rows[0].created_at)
      } finally {
        h.close()
      }
    })

    it('PATCH status and PATCH text each move the stamp', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const ids = await addHurdle(h, pid, 'single line')
        const hid = ids[0]

        const born = await stampOf(h.db, 'hurdles', hid)
        await tick()
        const solved = await h.app.request(`${ORIGIN}/api/hurdles/${hid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ status: 'solved' }) })
        expect(solved.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'hurdles', hid))).toBeGreaterThan(Date.parse(born))

        const solvedStamp = await stampOf(h.db, 'hurdles', hid)
        await tick()
        const edited = await h.app.request(`${ORIGIN}/api/hurdles/${hid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ text: 'renamed hurdle' }) })
        expect(edited.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'hurdles', hid))).toBeGreaterThan(Date.parse(solvedStamp))
      } finally {
        h.close()
      }
    })

    it('the drag-reorder stamps EVERY moved row', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const ids = await addHurdle(h, pid, 'one\ntwo\nthree')
        const stampsBefore = await Promise.all(ids.map((id) => stampOf(h.db, 'hurdles', id)))
        await tick()
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles/reorder`, {
          method: 'POST',
          headers: h.headers,
          body: JSON.stringify({ ids: [...ids].reverse() }),
        })
        expect(res.status).toBe(200)
        for (let i = 0; i < ids.length; i++) {
          expect(Date.parse(await stampOf(h.db, 'hurdles', ids[i]))).toBeGreaterThan(Date.parse(stampsBefore[i]))
        }
      } finally {
        h.close()
      }
    })

    it('the MCP cores stamp identically — same SQL, same stamps (addHurdleCore + setHurdleStatusCore)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const pRows = await h.db.query<ProjectRow>('SELECT * FROM projects WHERE id = ?', [pid])
        const cfg = { db: h.db } as unknown as Config
        const ids = await addHurdleCore(cfg, pRows[0], 'mcp one\nmcp two')
        const rows = await h.db.query<{ created_at: string; updated_at: string | null }>('SELECT created_at, updated_at FROM hurdles WHERE id = ?', [ids[0]])
        expect(rows[0].updated_at).toBe(rows[0].created_at)

        const born = await stampOf(h.db, 'hurdles', ids[0])
        await tick()
        const out = await setHurdleStatusCore(cfg, h.userId, ids[0], 'solved')
        expect(out?.projectId).toBe(pid)
        expect(Date.parse(await stampOf(h.db, 'hurdles', ids[0]))).toBeGreaterThan(Date.parse(born))
      } finally {
        h.close()
      }
    })

    it('a DELETE of a missing row stays a 404 — no phantom tombstone (the isolation-suite contract kept)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const before = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        const ghost = crypto.randomUUID()
        const res = await h.app.request(`${ORIGIN}/api/hurdles/${ghost}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(404)
        const after = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        expect(after[0].n).toBe(before[0].n)
      } finally {
        h.close()
      }
    })
  })
})

// --- the tombstone battery ---------------------------------------------------------------------

describe('M16 hurdle tombstones — the hard-DELETE paths write in-tx, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('DELETE /api/hurdles/:id writes the `hurdle` tombstone beside the DELETE; the delta serves it', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const ids = await addHurdle(h, pid, 'doomed')
        const res = await h.app.request(`${ORIGIN}/api/hurdles/${ids[0]}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const ledger = await h.db.query<{ entity: string; entity_id: string }>('SELECT entity, entity_id FROM sync_tombstones WHERE user_id = ?', [h.userId])
        expect(ledger).toHaveLength(1)
        expect(ledger[0].entity).toBe('hurdle')
        expect(ledger[0].entity_id).toBe(ids[0])
        const gone = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE id = ?', [ids[0]])
        expect(gone[0].n).toBe(0)
        const body = await pull(h, '?scope=reports')
        expect(body.tombstones.map((t) => t.entity)).toContain('hurdle')
        expect(body.tombstones.find((t) => t.entity === 'hurdle')?.entity_id).toBe(ids[0])
      } finally {
        h.close()
      }
    })

    it('the MCP undo of add_hurdle writes a tombstone for EVERY created id, and the undo of resolve stamps the restore', async () => {
      const h = makeHarness(kind)
      try {
        const t = await setupMcpUser(h)
        const cfg = { db: h.db } as unknown as Config

        // (A) resolve → undo the resolve: the RESTORE stamps the row (journal.ts's NO_VERSION flip)
        const pidA = await seedProjectRow(h.db, t.userId, 'PA')
        const addedA = await mcpCall(h, t.secret, 'add_hurdle', { project_id: pidA, text: 'resolve undo target' })
        expect(addedA.isError).toBeFalsy()
        const idA = (await h.db.query<{ id: string }>('SELECT id FROM hurdles WHERE project_id = ? ORDER BY sort_order', [pidA]))[0].id
        const solved = await mcpCall(h, t.secret, 'resolve_hurdle', { hurdle_id: idA, status: 'solved' })
        expect(solved.isError).toBeFalsy()
        const solvedStamp = await stampOf(h.db, 'hurdles', idA)
        await tick()
        const resolveAction = (await h.db.query<{ id: string }>(
          "SELECT id FROM mcp_actions WHERE user_id = ? AND kind = 'update' AND target_type = 'hurdle' ORDER BY created_at, id",
          [t.userId],
        ))[0]
        const undoResolve = await undoAction(cfg, t.userId, resolveAction.id)
        expect(undoResolve.state).toBe('restored')
        const restored = await h.db.query<{ status: string; updated_at: string | null }>('SELECT status, updated_at FROM hurdles WHERE id = ?', [idA])
        expect(restored[0].status).toBe('open')
        expect(restored[0].updated_at).not.toBeNull()
        expect(Date.parse(restored[0].updated_at as string)).toBeGreaterThan(Date.parse(solvedStamp)) // the restore stamps — the delta re-serves the row

        // (B) a FRESH project's create → undo the create: every id leaves WITH its tombstone, in one tx
        // (a fresh row is required: the create's undo must not T4-conflict on a row the resolve touched)
        const pidB = await seedProjectRow(h.db, t.userId, 'PB')
        const addedB = await mcpCall(h, t.secret, 'add_hurdle', { project_id: pidB, text: 'undo me one\nundo me two' })
        expect(addedB.isError).toBeFalsy()
        const idsB = (await h.db.query<{ id: string }>('SELECT id FROM hurdles WHERE project_id = ? ORDER BY sort_order', [pidB])).map((r) => r.id)
        expect(idsB).toHaveLength(2)
        const createAction = (await h.db.query<{ id: string }>(
          "SELECT id FROM mcp_actions WHERE user_id = ? AND kind = 'create' AND target_type = 'hurdle' AND project_id = ? ORDER BY created_at, id",
          [t.userId, pidB],
        ))[0]
        const undoCreate = await undoAction(cfg, t.userId, createAction.id)
        expect(undoCreate.state).toBe('restored')
        const gone = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [pidB])
        expect(gone[0].n).toBe(0)
        const ledger = await h.db.query<{ entity: string; entity_id: string }>('SELECT entity, entity_id FROM sync_tombstones WHERE user_id = ? ORDER BY entity_id', [t.userId])
        expect(ledger).toHaveLength(2)
        for (const row of ledger) {
          expect(row.entity).toBe('hurdle')
          expect(idsB).toContain(row.entity_id)
        }
      } finally {
        h.close()
      }
    })

    it('tombstones ride ANY scope (not scope-filtered) and the ledger is user-scoped', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const other = await makeUser(h.db)
        const otherToken = await createSession(h.db, other)
        const otherHeaders = { Cookie: `__Host-hibana_session=${otherToken}`, Origin: ORIGIN }
        const pid = await seedProject(h)
        const ids = await addHurdle(h, pid, 'scoped')
        await h.app.request(`${ORIGIN}/api/hurdles/${ids[0]}`, { method: 'DELETE', headers: h.headers })
        // a projects-scope pull sees the hurdle tombstone too (SYNC.md §4's law)
        const projects = await pull(h, '?scope=projects')
        expect(projects.tombstones.map((t) => t.entity)).toContain('hurdle')
        // another user never sees my tombstones
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=reports`, { headers: otherHeaders })
        const body = (await res.json()) as ChangesBody
        expect(body.tombstones).toHaveLength(0)
      } finally {
        h.close()
      }
    })
  })
})

// --- the reports-scope battery -------------------------------------------------------------------

describe('M16 the `reports` scope — the delta contract extension, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('scope=reports serves hurdles + backlog_docs with the exact field allow-lists', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const ids = await addHurdle(h, pid, 'allow-list probe')
        const docId = await addBacklogDoc(h, pid)
        const body = await pull(h, '?scope=reports')
        expect(Object.keys(body.upserts).sort()).toEqual(['backlog_docs', 'hurdles']) // no whole-table sets in this scope
        expect(body.upserts.hurdles).toHaveLength(1)
        expect(body.upserts.backlog_docs).toHaveLength(1)
        expect(Object.keys(body.upserts.hurdles[0]).sort()).toEqual(['created_at', 'id', 'project_id', 'solved_at', 'sort_order', 'status', 'text', 'updated_at'])
        expect(Object.keys(body.upserts.backlog_docs[0]).sort()).toEqual(['content', 'created_at', 'id', 'project_id', 'title', 'updated_at'])
        expect(body.upserts.hurdles[0].id).toBe(ids[0])
        expect(body.upserts.backlog_docs[0].id).toBe(docId)
      } finally {
        h.close()
      }
    })

    it('the strict-since cut: a moved hurdle is served, quiet rows are not, a quiet collection is OMITTED', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const quietIds = await addHurdle(h, pid, 'quiet hurdle')
        const movedIds = await addHurdle(h, pid, 'moved hurdle')
        const docId = await addBacklogDoc(h, pid)
        const page1 = await pull(h, '?scope=reports')
        expect(page1.upserts.hurdles).toHaveLength(2)

        await tick()
        await h.app.request(`${ORIGIN}/api/hurdles/${movedIds[0]}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ status: 'solved' }) })
        const page2 = await pull(h, `?scope=reports&since=${encodeURIComponent(page1.server_time)}`)
        expect(page2.upserts.hurdles).toHaveLength(1)
        expect(page2.upserts.hurdles[0].id).toBe(movedIds[0]) // only the moved row
        expect(page2.upserts.backlog_docs).toBeUndefined() // quiet collection OMITTED (absent = no change)
        expect(await stampOf(h.db, 'hurdles', quietIds[0])).not.toBe('')
        void docId

        // an unchanged world since page2's watermark: the whole upserts map is empty
        const page3 = await pull(h, `?scope=reports&since=${encodeURIComponent(page2.server_time)}`)
        expect(Object.keys(page3.upserts)).toHaveLength(0)
      } finally {
        h.close()
      }
    })

    it('scope=projects never serves the reports family; absent scope = all seven (the family rides)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        await addHurdle(h, pid)
        await addBacklogDoc(h, pid)
        const projects = await pull(h, '?scope=projects')
        expect(projects.upserts.hurdles).toBeUndefined()
        expect(projects.upserts.backlog_docs).toBeUndefined()
        expect(projects.upserts.projects).toBeDefined() // the scope's own family still rides
        const all = await pull(h, '') // absent = all seven scopes
        expect(all.upserts.hurdles).toBeDefined()
        expect(all.upserts.backlog_docs).toBeDefined()
      } finally {
        h.close()
      }
    })

    it('user isolation — another user sees neither my rows nor my project-joined family', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        await addHurdle(h, pid, 'secret hurdle')
        await addBacklogDoc(h, pid, 'Secret plan')
        const other = await makeUser(h.db)
        const otherToken = await createSession(h.db, other)
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=reports`, { headers: { Cookie: `__Host-hibana_session=${otherToken}`, Origin: ORIGIN } })
        const body = (await res.json()) as ChangesBody
        expect(body.upserts.hurdles ?? []).toHaveLength(0)
        expect(body.upserts.backlog_docs ?? []).toHaveLength(0)
      } finally {
        h.close()
      }
    })

    it('the vocabulary guard — an unknown scope name still 400s, the reports cursor round-trips', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const bad = await h.app.request(`${ORIGIN}/api/sync/changes?scope=reports,bogus`, { headers: h.headers })
        expect(bad.status).toBe(400)
        const page = await pull(h, '?scope=reports')
        expect(page.next_cursor).toBeNull() // a two-row family fits one page
      } finally {
        h.close()
      }
    })

    it('the backlog_doc delete\'s S04 tombstone rides the reports scope unchanged', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const docId = await addBacklogDoc(h, pid)
        const res = await h.app.request(`${ORIGIN}/api/backlog/docs/${docId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const body = await pull(h, '?scope=reports')
        const doc = body.tombstones.find((t) => t.entity === 'backlog_doc')
        expect(doc?.entity_id).toBe(docId) // the pre-existing S04 seam, served through the new scope
      } finally {
        h.close()
      }
    })
  })
})

// --- migration backward-compat (the production upgrade path) -----------------------------------

describe('M16 migration 0077 backward-compat — the live-shape DB (schema 76) upgraded by the real runner', () => {
  it('node: the backfill fills updated_at from the rows\' own moments — COALESCE(solved_at, created_at), never a fabricated clock', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hibana-m16-upgrade-'))
    try {
      const path = join(dir, 'test.db')
      const full = join(process.cwd(), 'migrations')
      const subset = join(dir, 'migrations')
      mkdirSync(subset)
      for (const f of readdirSync(full)) {
        if (!f.endsWith('.sql')) continue
        const n = Number.parseInt(f.slice(0, 4), 10)
        if (Number.isFinite(n) && n < 77) copyFileSync(join(full, f), join(subset, f)) // the live shape: everything before 0077
      }
      applyMigrations(path, subset) // the DB both live D1s carry today (schema 76)
      // Legacy hurdle rows, inserted through the 0003-era column set (the live
      // tables' actual shape — hurdles was never altered between 0003 and 0077):
      // a SOLVED hurdle (solved_at set), an OPEN born-only one, a re-opened one
      // (solved then re-opened: solved_at NULL again — its creation is the last
      // stamped moment it honestly carries).
      const adapter = createSqliteDb(path)
      const userId = crypto.randomUUID()
      await adapter.execute(
        "INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [userId, 'legacy', `legacy-${userId.slice(0, 8)}@test.local`, 'pbkdf2$100000$x$y', 'owner', 'en', 'gregorian', 'UTC', '2026-08-01T00:00:00.000Z'],
      )
      const EARLY = '2026-08-15T10:00:00.000Z'
      const LATER = '2026-09-01T09:30:00.000Z'
      await adapter.execute(
        "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'Legacy Work', '', 'personal', 'developing', 0, '', ?, ?)",
        [crypto.randomUUID(), userId, EARLY, LATER],
      )
      const legacy = await adapter.query<{ id: string }>('SELECT id FROM projects WHERE user_id = ?', [userId])
      const solvedHurdle = crypto.randomUUID()
      const openHurdle = crypto.randomUUID()
      const reopenedHurdle = crypto.randomUUID()
      await adapter.execute(
        "INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at, solved_at) VALUES (?, ?, 'legacy solved', 'solved', 0, ?, ?)",
        [solvedHurdle, legacy[0].id, EARLY, LATER],
      )
      await adapter.execute(
        "INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at, solved_at) VALUES (?, ?, 'legacy open', 'open', 1, ?, NULL)",
        [openHurdle, legacy[0].id, LATER],
      )
      await adapter.execute(
        "INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at, solved_at) VALUES (?, ?, 'legacy reopened', 'open', 2, ?, NULL)",
        [reopenedHurdle, legacy[0].id, EARLY],
      )
      adapter.close()

      applyMigrations(path, full) // + 0077 by the real runner — the exact live-upgrade step

      const upgraded = createSqliteDb(path)
      try {
        const rows = await upgraded.query<{ id: string; updated_at: string | null }>('SELECT id, updated_at FROM hurdles WHERE project_id = ?', [legacy[0].id])
        const byId = new Map(rows.map((r) => [r.id, r.updated_at]))
        expect(byId.get(solvedHurdle)).toBe(LATER) // COALESCE(solved_at, created_at)
        expect(byId.get(openHurdle)).toBe(LATER) // born-only rows keep their birth moment
        expect(byId.get(reopenedHurdle)).toBe(EARLY) // the re-opened row's last STAMPED moment is its creation
        // the index exists (rule 9)
        const idx = await upgraded.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_hurdles_updated'")
        expect(idx).toHaveLength(1)

        // the upgraded DB serves the family through the endpoint (the S06 upgrade-arm shape)
        const app = createApp({ db: upgraded, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
        const token = await createSession(upgraded, userId)
        const res = await app.request(`${ORIGIN}/api/sync/changes?scope=reports`, { headers: { Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN } })
        expect(res.status).toBe(200)
        const body = (await res.json()) as ChangesBody
        expect(body.upserts.hurdles).toHaveLength(3) // the backfilled stamps are served — they ARE the rows' own moments
      } finally {
        upgraded.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
