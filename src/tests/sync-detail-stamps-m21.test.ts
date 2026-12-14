// src/tests/sync-detail-stamps-m21.test.ts — the desktop port M21 (the
// project-detail family's S05-class stamping half — the mirror-v12 round,
// decision 66's named revisit; the audit docs/audits/2026-12-15-mirror-v12-
// audit.md's evaluation verdict: links + screenshots carried NO updated_at
// and links' one hard-DELETE path was bare — the same gap class 0061/0007/
// 0074/0077 closed before it; project_history_log is born-stamped
// append-only — INSERT-only at every site, so created_at IS the delta
// watermark, the M17 canvas-elements class needing NO migration).
//
// Coverage (migration 0078 + the seams in core/links.ts + core/media.ts +
// the `detail` scope):
//   • the stamp battery (both adapters) — every visible mutation of a link
//     or a screenshot moves updated_at: the link create stamps the birth
//     moment (updated_at == created_at from ONE JS `now`, the M12 composer
//     law), the link field-edit PATCH (S161's arm, core/links.ts:76 — the
//     table's one UPDATE arm) stamps the row; the screenshot upload stamps
//     its birth moment and the caption/resolved/task-pin PATCH arms each
//     stamp the row. A DELETE of a MISSING link stays a 404 with no
//     phantom tombstone (the isolation-suite contract kept).
//   • the tombstone battery (both adapters) — the link hard DELETE writes
//     its `link` tombstone in the SAME transaction as the DELETE (the
//     hurdles pattern), user-scoped in the ledger, visible to ANY scope
//     (not scope-filtered); the screenshot delete's S25-era `screenshot`
//     tombstone rides the new scope unchanged.
//   • the detail-scope battery (both adapters) — the delta serves links +
//     screenshots + project_history_log under scope=detail with the exact
//     field allow-lists (history's watermark aliased from created_at); the
//     history APPEND is served on the next pull (the note arm writes the
//     journal row — the born-stamped class); the strict-since cut (a moved
//     row is served, a quiet row is not, the collection is OMITTED when
//     nothing moved); scope=projects never serves the family; absent scope
//     = all nine scopes; the pre-M21 desktop's explicit EIGHT-scope csv +
//     cursor stays valid verbatim (the family is NOT served to it); user
//     isolation both ways (rows + tombstones).
//   • migration backward-compat (node) — the LIVE-SHAPE DB (every migration
//     before 0078 applied — both live D1s today) carries legacy links +
//     screenshots rows, the real runner applies 0078, and the backfill fills
//     updated_at = created_at — the row's own moment, never a fabricated
//     clock; the upgraded DB then serves the family through the endpoint.

import { describe, it, expect, afterEach } from 'vitest'
import { vi } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSqliteDb } from '../db/sqlite'
import { applyMigrations } from '../db/migrate-node'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Db } from '../types'

const ORIGIN = 'http://local.test'
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

afterEach(() => {
  vi.unstubAllGlobals()
})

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

async function addLink(h: Harness, projectId: string, label = 'Repo', url = 'https://example.com/repo'): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}/links`, { method: 'POST', headers: h.headers, body: JSON.stringify({ label, url }) })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function uploadShot(h: Harness, projectId: string, caption = ''): Promise<string> {
  // The media-gallery harness shape: the github Contents API stub carries the
  // shot's putObject best-effort arm; the ROW is the truth under test.
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ content: { html_url: 'u' } }), { status: 201, headers: { 'Content-Type': 'application/json' } }))
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}/screenshots`, {
    method: 'POST',
    headers: h.headers,
    body: JSON.stringify({ fileName: 'broken.png', mimeType: 'image/png', dataBase64: PNG_B64, caption }),
  })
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

describe('M21 detail stamps — the S05 stamp law over links + screenshots, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('link create stamps the birth moment (updated_at == created_at, never NULL)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const id = await addLink(h, pid)
        const rows = await h.db.query<{ created_at: string; updated_at: string | null }>('SELECT created_at, updated_at FROM links WHERE id = ?', [id])
        expect(rows[0].updated_at).not.toBeNull()
        expect(rows[0].updated_at).toBe(rows[0].created_at)
      } finally {
        h.close()
      }
    })

    it('the link field-edit PATCH (S161\u2019s arm — the table\u2019s one UPDATE) moves the stamp', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const id = await addLink(h, pid, 'Live Site', 'https://example.com')
        const born = await stampOf(h.db, 'links', id)
        await tick()
        const res = await h.app.request(`${ORIGIN}/api/links/${id}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ label: 'Prod', url: 'https://example.com/prod' }) })
        expect(res.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'links', id))).toBeGreaterThan(Date.parse(born))
      } finally {
        h.close()
      }
    })

    it('screenshot upload stamps the birth moment (updated_at == created_at, never NULL)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const id = await uploadShot(h, pid)
        const rows = await h.db.query<{ created_at: string; updated_at: string | null }>('SELECT created_at, updated_at FROM screenshots WHERE id = ?', [id])
        expect(rows[0].updated_at).not.toBeNull()
        expect(rows[0].updated_at).toBe(rows[0].created_at)
      } finally {
        h.close()
      }
    })

    it('the screenshot PATCH arms each move the stamp (caption, resolved, task pin)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const id = await uploadShot(h, pid)
        const born = await stampOf(h.db, 'screenshots', id)

        await tick()
        const caption = await h.app.request(`${ORIGIN}/api/screenshots/${id}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ caption: 'cards overlap' }) })
        expect(caption.status).toBe(200)
        const afterCaption = await stampOf(h.db, 'screenshots', id)
        expect(Date.parse(afterCaption)).toBeGreaterThan(Date.parse(born))

        await tick()
        const resolved = await h.app.request(`${ORIGIN}/api/screenshots/${id}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ resolved: 1 }) })
        expect(resolved.status).toBe(200)
        const afterResolved = await stampOf(h.db, 'screenshots', id)
        expect(Date.parse(afterResolved)).toBeGreaterThan(Date.parse(afterCaption))

        // the task-pin arm: a dev_tasks row in the same project (0054's law)
        const taskId = crypto.randomUUID()
        await h.db.execute(
          "INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at) VALUES (?, ?, 'pin target', 'bug', 'medium', 0, ?)",
          [taskId, pid, new Date().toISOString()],
        )
        await tick()
        const pin = await h.app.request(`${ORIGIN}/api/screenshots/${id}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ taskId }) })
        expect(pin.status).toBe(200)
        const afterPin = await stampOf(h.db, 'screenshots', id)
        expect(Date.parse(afterPin)).toBeGreaterThan(Date.parse(afterResolved))
      } finally {
        h.close()
      }
    })

    it('a DELETE of a missing link stays a 404 — no phantom tombstone (the isolation-suite contract kept)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const before = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        const ghost = crypto.randomUUID()
        const res = await h.app.request(`${ORIGIN}/api/links/${ghost}`, { method: 'DELETE', headers: h.headers })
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

describe('M21 detail tombstones — the hard-DELETE paths write in-tx, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('DELETE /api/links/:id writes the `link` tombstone beside the DELETE; the delta serves it', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const id = await addLink(h, pid, 'doomed', 'https://example.com/doomed')
        const res = await h.app.request(`${ORIGIN}/api/links/${id}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const ledger = await h.db.query<{ entity: string; entity_id: string }>('SELECT entity, entity_id FROM sync_tombstones WHERE user_id = ?', [h.userId])
        expect(ledger).toHaveLength(1)
        expect(ledger[0].entity).toBe('link')
        expect(ledger[0].entity_id).toBe(id)
        const gone = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM links WHERE id = ?', [id])
        expect(gone[0].n).toBe(0)
        const body = await pull(h, '?scope=detail')
        expect(body.tombstones.map((t) => t.entity)).toContain('link')
        expect(body.tombstones.find((t) => t.entity === 'link')?.entity_id).toBe(id)
      } finally {
        h.close()
      }
    })

    it('the screenshot delete\u2019s S25-era `screenshot` tombstone rides the new scope unchanged', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const id = await uploadShot(h, pid)
        const res = await h.app.request(`${ORIGIN}/api/screenshots/${id}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const body = await pull(h, '?scope=detail')
        expect(body.tombstones.map((t) => t.entity)).toContain('screenshot')
        expect(body.tombstones.find((t) => t.entity === 'screenshot')?.entity_id).toBe(id)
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
        const id = await addLink(h, pid, 'scoped', 'https://example.com/scoped')
        await h.app.request(`${ORIGIN}/api/links/${id}`, { method: 'DELETE', headers: h.headers })
        // a projects-scope pull sees the link tombstone too (SYNC.md §4's law)
        const projects = await pull(h, '?scope=projects')
        expect(projects.tombstones.map((t) => t.entity)).toContain('link')
        // another user never sees my tombstones
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=detail`, { headers: otherHeaders })
        const body = (await res.json()) as ChangesBody
        expect(body.tombstones).toHaveLength(0)
      } finally {
        h.close()
      }
    })
  })
})

// --- the detail-scope battery -------------------------------------------------------------------

describe('M21 the `detail` scope — the delta contract extension, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('scope=detail serves links + screenshots + project_history_log with the exact field allow-lists', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const linkId = await addLink(h, pid)
        const shotId = await uploadShot(h, pid)
        // the note arm writes the journal row (the create route writes none — the
        // history table's writers are the note/status/promote/MCP arms).
        const note = await h.app.request(`${ORIGIN}/api/projects/${pid}/note`, { method: 'POST', headers: h.headers, body: JSON.stringify({ note: 'kick-off' }) })
        expect(note.status).toBe(200)
        const body = await pull(h, '?scope=detail')
        expect(Object.keys(body.upserts).sort()).toEqual(['links', 'project_history_log', 'screenshots']) // no whole-table sets in this scope
        expect(body.upserts.links).toHaveLength(1)
        expect(body.upserts.screenshots).toHaveLength(1)
        expect(body.upserts.project_history_log).toHaveLength(1)
        expect(Object.keys(body.upserts.links[0]).sort()).toEqual(['created_at', 'id', 'label', 'project_id', 'updated_at', 'url'])
        expect(Object.keys(body.upserts.screenshots[0]).sort()).toEqual(['bytes', 'caption', 'created_at', 'filename', 'github_path', 'id', 'mime_type', 'project_id', 'resolved', 'task_id', 'updated_at'])
        expect(Object.keys(body.upserts.project_history_log[0]).sort()).toEqual(['actor', 'created_at', 'id', 'note', 'project_id', 'updated_at'])
        expect(body.upserts.links[0].id).toBe(linkId)
        expect(body.upserts.screenshots[0].id).toBe(shotId)
      } finally {
        h.close()
      }
    })

    it('the history append is served on the next pull (the born-stamped created_at watermark — the note arm writes the journal row)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const page1 = await pull(h, '?scope=detail')
        expect(page1.upserts.project_history_log ?? []).toHaveLength(0) // the create route writes no journal row
        await tick()
        const note = await h.app.request(`${ORIGIN}/api/projects/${pid}/note`, { method: 'POST', headers: h.headers, body: JSON.stringify({ note: 'left off at the nav refactor' }) })
        expect(note.status).toBe(200)
        const page2 = await pull(h, `?scope=detail&since=${encodeURIComponent(page1.server_time)}`)
        expect(page2.upserts.project_history_log).toHaveLength(1)
        expect(page2.upserts.project_history_log[0].note).toBe('left off at the nav refactor')
        expect(page2.upserts.project_history_log[0].updated_at).toBe(page2.upserts.project_history_log[0].created_at) // the alias law
      } finally {
        h.close()
      }
    })

    it('the strict-since cut: a moved link is served, quiet rows are not, a quiet collection is OMITTED', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        const quietId = await addLink(h, pid, 'quiet', 'https://example.com/quiet')
        const movedId = await addLink(h, pid, 'moved', 'https://example.com/moved')
        await uploadShot(h, pid)
        const page1 = await pull(h, '?scope=detail')
        expect(page1.upserts.links).toHaveLength(2)
        expect(page1.upserts.screenshots).toHaveLength(1)

        await tick()
        await h.app.request(`${ORIGIN}/api/links/${movedId}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ label: 'moved again' }) })
        const page2 = await pull(h, `?scope=detail&since=${encodeURIComponent(page1.server_time)}`)
        expect(page2.upserts.links).toHaveLength(1)
        expect(page2.upserts.links[0].id).toBe(movedId) // only the moved row
        expect(page2.upserts.screenshots).toBeUndefined() // quiet collection OMITTED (absent = no change)
        expect(page2.upserts.project_history_log).toBeUndefined() // the PATCH arm writes no journal row
        expect(await stampOf(h.db, 'links', quietId)).not.toBe('')

        // an unchanged world since page2's watermark: the whole upserts map is empty
        const page3 = await pull(h, `?scope=detail&since=${encodeURIComponent(page2.server_time)}`)
        expect(Object.keys(page3.upserts)).toHaveLength(0)
      } finally {
        h.close()
      }
    })

    it('scope=projects never serves the detail family; absent scope = all nine (the family rides)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        await addLink(h, pid)
        await uploadShot(h, pid)
        const note = await h.app.request(`${ORIGIN}/api/projects/${pid}/note`, { method: 'POST', headers: h.headers, body: JSON.stringify({ note: 'journal row' }) })
        expect(note.status).toBe(200)
        const projects = await pull(h, '?scope=projects')
        expect(projects.upserts.links).toBeUndefined()
        expect(projects.upserts.project_history_log).toBeUndefined()
        expect(projects.upserts.projects).toBeDefined() // the scope's own family still rides
        const all = await pull(h, '') // absent = all nine scopes
        expect(all.upserts.links).toBeDefined()
        expect(all.upserts.project_history_log).toBeDefined()
        expect(all.upserts.screenshots).toBeDefined() // via the detail delta AND the kanban whole set — both agree on the stamp
      } finally {
        h.close()
      }
    })

    it('the pre-M21 desktop\u2019s explicit EIGHT-scope csv + cursor stays valid verbatim (links + history stay blind; the screenshots whole set rides with the additive stamp key)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        await addLink(h, pid)
        await uploadShot(h, pid)
        const preM21 = 'projects,kanban,todo,notes,ideas,clients,reports,canvas'
        const page1 = await pull(h, `?scope=${preM21}`)
        expect(page1.upserts.links).toBeUndefined()
        expect(page1.upserts.project_history_log).toBeUndefined()
        expect(page1.upserts.projects).toBeDefined() // its own families ride verbatim
        // screenshots keep riding through the KANBAN whole set (S15-era, unchanged)
        // \u2014 now carrying the additive updated_at key (the M12/M16 wire-delta
        // class: the pre-M21 desktop's pinned whole-set cols ignore the extra key).
        expect(page1.upserts.screenshots).toHaveLength(1)
        expect(page1.upserts.screenshots[0].updated_at).toBeTypeOf('string')
        if (page1.next_cursor) {
          const resumed = await pull(h, `?scope=${preM21}&cursor=${encodeURIComponent(page1.next_cursor)}`)
          expect(resumed.upserts.links).toBeUndefined() // the cursor round-trips, still family-blind
        }
      } finally {
        h.close()
      }
    })

    it('user isolation — another user sees neither my rows nor my project-joined family', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const pid = await seedProject(h)
        await addLink(h, pid, 'secret link', 'https://example.com/secret')
        await uploadShot(h, pid, 'secret shot')
        const other = await makeUser(h.db)
        const otherToken = await createSession(h.db, other)
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=detail`, { headers: { Cookie: `__Host-hibana_session=${otherToken}`, Origin: ORIGIN } })
        const body = (await res.json()) as ChangesBody
        expect(body.upserts.links ?? []).toHaveLength(0)
        expect(body.upserts.screenshots ?? []).toHaveLength(0)
        expect(body.upserts.project_history_log ?? []).toHaveLength(0)
      } finally {
        h.close()
      }
    })

    it('the vocabulary guard — an unknown scope name still 400s', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const bad = await h.app.request(`${ORIGIN}/api/sync/changes?scope=detail,bogus`, { headers: h.headers })
        expect(bad.status).toBe(400)
      } finally {
        h.close()
      }
    })
  })
})

// --- migration backward-compat (the production upgrade path) -----------------------------------

describe('M21 migration 0078 backward-compat — the live-shape DB (schema 77) upgraded by the real runner', () => {
  it('node: the backfill fills updated_at from the rows\u2019 own moments — the direct created_at copy, never a fabricated clock', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hibana-m21-upgrade-'))
    try {
      const path = join(dir, 'test.db')
      const full = join(process.cwd(), 'migrations')
      const subset = join(dir, 'migrations')
      mkdirSync(subset)
      for (const f of readdirSync(full)) {
        if (!f.endsWith('.sql')) continue
        const n = Number.parseInt(f.slice(0, 4), 10)
        if (Number.isFinite(n) && n < 78) copyFileSync(join(full, f), join(subset, f)) // the live shape: everything before 0078
      }
      applyMigrations(path, subset) // the DB both live D1s carry today (schema 77)
      // Legacy fold rows, inserted through the pre-0078 column sets (the live
      // tables' actual shape: links 0003-born, screenshots 0004 + 0053/0054/
      // 0059 — neither ever carried updated_at between birth and 0078).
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
      const legacyLink = crypto.randomUUID()
      const legacyShot = crypto.randomUUID()
      await adapter.execute(
        "INSERT INTO links (id, project_id, label, url, created_at) VALUES (?, ?, 'legacy repo', 'https://example.com/legacy', ?)",
        [legacyLink, legacy[0].id, EARLY],
      )
      await adapter.execute(
        "INSERT INTO screenshots (id, project_id, github_path, mime_type, caption, created_at, resolved, bytes) VALUES (?, ?, 'u/p/shot.png', 'image/png', 'legacy caption', ?, 0, 2048)",
        [legacyShot, legacy[0].id, LATER],
      )
      await adapter.execute(
        "INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, 'legacy journal row', ?)",
        [crypto.randomUUID(), legacy[0].id, LATER],
      )
      adapter.close()

      applyMigrations(path, full) // + 0078 by the real runner — the exact live-upgrade step

      const upgraded = createSqliteDb(path)
      try {
        const linkRow = (await upgraded.query<{ updated_at: string | null }>('SELECT updated_at FROM links WHERE id = ?', [legacyLink]))[0]
        const shotRow = (await upgraded.query<{ updated_at: string | null }>('SELECT updated_at FROM screenshots WHERE id = ?', [legacyShot]))[0]
        expect(linkRow.updated_at).toBe(EARLY) // the direct copy — the row's own moment
        expect(shotRow.updated_at).toBe(LATER)
        // the indexes exist (rule 9)
        const idxLinks = await upgraded.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_links_updated'")
        expect(idxLinks).toHaveLength(1)
        const idxShots = await upgraded.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_screenshots_updated'")
        expect(idxShots).toHaveLength(1)

        // the upgraded DB serves the family through the endpoint (the S06 upgrade-arm shape)
        const app = createApp({ db: upgraded, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
        const token = await createSession(upgraded, userId)
        const res = await app.request(`${ORIGIN}/api/sync/changes?scope=detail`, { headers: { Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN } })
        expect(res.status).toBe(200)
        const body = (await res.json()) as ChangesBody
        expect(body.upserts.links).toHaveLength(1)
        expect(body.upserts.screenshots).toHaveLength(1)
        expect(body.upserts.project_history_log).toHaveLength(1) // the backfilled stamps are served — they ARE the rows' own moments
        expect(body.upserts.links[0].updated_at).toBe(EARLY)
      } finally {
        upgraded.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
