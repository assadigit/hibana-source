// src/tests/sync-canvas-stamps-m17.test.ts — the desktop port M17 (the canvas/
// whiteboard family's round; RECON §49's evaluation verdict: canvas_elements is
// BORN STAMPED — 0005's own updated_at NOT NULL is the LWW protocol's key, the
// promote arm stamps, the pages' soft-delete always sends a fresh stamp with
// deleted=1 — NO migration, NO backfill; the family's whole gap was the 7-day
// sweep's bare hard DELETE, closed by this round's S04-class seam).
//
// Coverage (the eighth `canvas` scope + the sweep seam in core/canvas.ts):
//   • the canvas-scope battery (both adapters) — the delta serves
//     canvas_elements under scope=canvas with the exact field allow-lists
//     (both boards ride the ONE collection); deleted=1 rows are served (a
//     soft delete is visible row state, not a tombstone); the strict-since
//     cut; scope=projects never serves the family; absent scope = all eight;
//     the pre-M17 seven-scope pull keeps its shape verbatim AND does not
//     receive the canvas family (append-last, decision 149b); user isolation
//     both ways (direct user_id scoping — no projects JOIN).
//   • the sweep tombstone battery (both adapters) — an eligible soft-deleted
//     element (deleted=1, updated_at older than 7 days) is swept by the next
//     sync POST and its canvas_element tombstone rides the SAME transaction
//     (deletedAt = the row's own updated_at — the soft-delete moment); with
//     sync_tombstones DROPPED the sweep FAILS and the row SURVIVES (the
//     commit-or-roll-back-together contract); a fresh delete and a live row
//     are never swept; the tombstone rides ANY scope (not scope-filtered);
//     the empty sweep writes nothing; a >200-row sweep chunks (every row
//     swept, every tombstone written).
//   • the born-stamped battery (both adapters) — the LWW upsert stamps the
//     client's moment (an older replay is skipped, the row's stamp never
//     regresses); the promote arm stamps the element and sets
//     promoted_project_id.
//
// No migration backward-compat arm: the round is code-only (the registry +
// the seam), the table's DDL is untouched at schema 77 — recorded here as the
// verdict's own proof.

import { describe, it, expect } from 'vitest'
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

/** One legal element record exactly as the pages' queue.js sends it (the zod
 * grammar of core/canvas.ts's elementSchema, all defaulted fields explicit). */
function element(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  const now = new Date().toISOString()
  return {
    id, type: 'note', x: 10, y: 20, width: 180, height: 180, color: '#fef08a',
    content: 'm17', font_size: null, text_align: null, promoted_project_id: null,
    z_index: 0, deleted: 0, locked: 0, angle: 0, board: 'canvas',
    created_at: now, updated_at: now, ...over,
  }
}

/** POST /api/canvas/sync with the given elements (the queue's own flush shape). */
async function syncElements(h: Harness, elements: Record<string, unknown>[]): Promise<{ status: number; body: { ok?: boolean; applied?: string[]; skipped?: number } }> {
  const res = await h.app.request(`${ORIGIN}/api/canvas/sync`, {
    method: 'POST', headers: h.headers, body: JSON.stringify({ elements }),
  })
  return { status: res.status, body: (await res.json()) as { ok?: boolean; applied?: string[]; skipped?: number } }
}

async function pull(h: Harness, query: string): Promise<ChangesBody> {
  const res = await h.app.request(`${ORIGIN}/api/sync/changes${query}`, { headers: h.headers })
  expect(res.status).toBe(200)
  return (await res.json()) as ChangesBody
}

async function canvasRows(h: Harness): Promise<Record<string, unknown>[]> {
  return h.db.query<Record<string, unknown>>('SELECT * FROM canvas_elements WHERE user_id = ? ORDER BY id', [h.userId])
}

/** The serve-eligibility key set the allow-list pins (the 19 served fields). */
const SERVED_FIELDS = ['id', 'user_id', 'type', 'x', 'y', 'width', 'height', 'color', 'content',
  'font_size', 'text_align', 'promoted_project_id', 'z_index', 'deleted', 'locked', 'angle',
  'board', 'created_at', 'updated_at']

// --- the canvas-scope battery ---------------------------------------------------------------

describe('M17 the `canvas` scope — the delta contract extension, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('scope=canvas serves canvas_elements with the exact field allow-lists; both boards ride the ONE collection', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const a = crypto.randomUUID()
        const b = crypto.randomUUID()
        const r = await syncElements(h, [element(a, { board: 'canvas' }), element(b, { board: 'notebook', type: 'sticky', color: '#a5f3fc' })])
        expect(r.status).toBe(200)
        expect(r.body.applied).toEqual([a, b])

        const body = await pull(h, '?scope=canvas')
        const rows = body.upserts['canvas_elements']
        expect(rows).toHaveLength(2)
        for (const row of rows) {
          expect(Object.keys(row).sort()).toEqual([...SERVED_FIELDS].sort())
        }
        const boards = rows.map((row) => row.board).sort()
        expect(boards).toEqual(['canvas', 'notebook'])
        const ids = rows.map((row) => row.id).sort()
        expect(ids).toEqual([a, b].sort())
      } finally {
        h.close()
      }
    })

    it('deleted=1 rows are SERVED — a soft delete is visible row state, not a tombstone', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        const r = await syncElements(h, [element(id)])
        expect(r.status).toBe(200)
        await syncElements(h, [element(id, { deleted: 1, updated_at: new Date(Date.now() + 1000).toISOString() })])
        const body = await pull(h, '?scope=canvas')
        const row = body.upserts['canvas_elements']?.find((row) => row.id === id)
        expect(row).toBeDefined()
        expect(row!.deleted).toBe(1)
      } finally {
        h.close()
      }
    })

    it('the strict-since cut: a moved element is served, a quiet row is not, a quiet collection is OMITTED', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const quiet = crypto.randomUUID()
        const mover = crypto.randomUUID()
        await syncElements(h, [element(quiet), element(mover)])
        const first = await pull(h, '?scope=canvas')
        const watermark = first.server_time
        // the quiet row never moves again; the mover takes one more edit
        await new Promise((r) => setTimeout(r, 6))
        await syncElements(h, [element(mover, { x: 999, updated_at: new Date(Date.now() + 2000).toISOString() })])

        const cut = await pull(h, `?scope=canvas&since=${encodeURIComponent(watermark)}`)
        expect(cut.upserts['canvas_elements']).toHaveLength(1)
        expect(cut.upserts['canvas_elements'][0].id).toBe(mover)
        expect(cut.upserts['canvas_elements'][0].x).toBe(999)

        // nothing moves past the mover's own moment: the collection is OMITTED entirely
        const moved = cut.upserts['canvas_elements'][0].updated_at as string
        const still = await pull(h, `?scope=canvas&since=${encodeURIComponent(moved)}`)
        expect(still.upserts['canvas_elements']).toBeUndefined()
      } finally {
        h.close()
      }
    })

    it('scope=projects never serves the canvas family; absent scope = all eight (the family rides)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        await syncElements(h, [element(id)])
        const scoped = await pull(h, '?scope=projects')
        expect(scoped.upserts['canvas_elements']).toBeUndefined()
        const absent = await pull(h, '?since=' + encodeURIComponent(new Date(Date.now() + 60_000).toISOString()))
        expect(absent.upserts['canvas_elements']).toBeUndefined() // future since: nothing moves — but the scope family is REGISTERED
        const all = await pull(h, '')
        expect(all.upserts['canvas_elements']?.length).toBeGreaterThanOrEqual(1)
      } finally {
        h.close()
      }
    })

    it('the pre-M17 seven-scope pull keeps its shape verbatim AND does not receive the canvas family (append-last)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        await syncElements(h, [element(id)])
        const legacy = 'scope=projects,kanban,todo,notes,ideas,clients,reports'
        const body = await pull(h, `?${legacy}`)
        expect(body.upserts['canvas_elements']).toBeUndefined()
        // the seven-scope pull's page still pages + completes (the cursor contract untouched)
        expect(body.next_cursor).toBeNull()
        // and the seven-scope cursor round-trips: an explicit next pull with the same csv
        const again = await pull(h, `?${legacy}&since=${encodeURIComponent(body.server_time)}`)
        expect(again.upserts['canvas_elements']).toBeUndefined()
      } finally {
        h.close()
      }
    })

    it('user isolation — another user\'s elements are never served (direct user_id scoping)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        await syncElements(h, [element(crypto.randomUUID())])
        // a second user with their own element
        const other = await makeUser(h.db)
        const otherToken = await createSession(h.db, other)
        await h.app.request(`${ORIGIN}/api/canvas/sync`, {
          method: 'POST',
          headers: { Cookie: `__Host-hibana_session=${otherToken}`, 'Content-Type': 'application/json', Origin: ORIGIN },
          body: JSON.stringify({ elements: [element(crypto.randomUUID(), { content: 'foreign' })] }),
        })
        const mine = await pull(h, '?scope=canvas')
        expect(mine.upserts['canvas_elements']!.every((row) => row.user_id === h.userId)).toBe(true)
        expect(mine.upserts['canvas_elements']!.some((row) => row.content === 'foreign')).toBe(false)
      } finally {
        h.close()
      }
    })

    it('the vocabulary guard — an unknown scope name still 400s', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const res = await h.app.request(`${ORIGIN}/api/sync/changes?scope=canvas,nope`, { headers: h.headers })
        expect(res.status).toBe(400)
      } finally {
        h.close()
      }
    })
  })
})

// --- the sweep tombstone battery --------------------------------------------------------

describe('M17 the 7-day sweep seam — the family\'s one hard-DELETE path tombstones in-tx, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('an eligible soft-deleted element is swept by the next sync POST and its canvas_element tombstone rides the same tx (deletedAt = the row\'s own updated_at)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        await syncElements(h, [element(id)])
        // backdate the soft delete: deleted=1 with an updated_at 8 days old
        const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
        await h.db.execute('UPDATE canvas_elements SET deleted = 1, updated_at = ? WHERE id = ? AND user_id = ?', [eightDaysAgo, id, h.userId])

        const r = await syncElements(h, []) // ANY sync POST runs the sweep
        expect(r.status).toBe(200)
        const gone = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM canvas_elements WHERE id = ?', [id])
        expect(gone[0].n).toBe(0)
        const ledger = await h.db.query<{ entity: string; entity_id: string; deleted_at: string; user_id: string }>(
          'SELECT entity, entity_id, deleted_at, user_id FROM sync_tombstones WHERE entity = ?', ['canvas_element'],
        )
        expect(ledger).toHaveLength(1)
        expect(ledger[0].entity_id).toBe(id)
        expect(ledger[0].deleted_at).toBe(eightDaysAgo)
        expect(ledger[0].user_id).toBe(h.userId)
        // the delta serves the tombstone under the canvas scope
        const body = await pull(h, '?scope=canvas')
        expect(body.tombstones.find((t) => t.entity === 'canvas_element' && t.entity_id === id)).toBeDefined()
      } finally {
        h.close()
      }
    })

    it('the rollback proof — with sync_tombstones DROPPED the sweep FAILS and the row SURVIVES (commit or roll back together)', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        await syncElements(h, [element(id)])
        const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
        await h.db.execute('UPDATE canvas_elements SET deleted = 1, updated_at = ? WHERE id = ? AND user_id = ?', [eightDaysAgo, id, h.userId])
        await h.db.execute('DROP TABLE sync_tombstones')

        const r = await syncElements(h, [])
        expect(r.status).toBe(500)
        const alive = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM canvas_elements WHERE id = ?', [id])
        expect(alive[0].n).toBe(1)
      } finally {
        h.close()
      }
    })

    it('a fresh delete (<7d) is never swept; a live row is never swept; the empty sweep writes no tombstones', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const fresh = crypto.randomUUID()
        const live = crypto.randomUUID()
        await syncElements(h, [element(fresh), element(live)])
        await syncElements(h, [element(fresh, { deleted: 1, updated_at: new Date(Date.now() + 1000).toISOString() })])

        const before = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        const r = await syncElements(h, [])
        expect(r.status).toBe(200)
        const rows = await canvasRows(h)
        expect(rows).toHaveLength(2) // both survive: the fresh delete + the live row
        expect(rows.find((row) => row.id === fresh)!.deleted).toBe(1)
        const after = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_tombstones')
        expect(after[0].n).toBe(before[0].n) // nothing swept, nothing tombstoned
      } finally {
        h.close()
      }
    })

    it('the canvas_element tombstone rides ANY scope (not scope-filtered) — a projects pull sees it', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        await syncElements(h, [element(id)])
        const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
        await h.db.execute('UPDATE canvas_elements SET deleted = 1, updated_at = ? WHERE id = ? AND user_id = ?', [eightDaysAgo, id, h.userId])
        await syncElements(h, [])

        const body = await pull(h, '?scope=projects')
        expect(body.tombstones.find((t) => t.entity === 'canvas_element' && t.entity_id === id)).toBeDefined()
      } finally {
        h.close()
      }
    })

    it('a >200-row sweep chunks — every eligible row swept, every tombstone written', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const ids: string[] = []
        const batch: Record<string, unknown>[] = []
        for (let i = 0; i < 205; i++) {
          const id = crypto.randomUUID()
          ids.push(id)
          batch.push(element(id))
        }
        const r = await syncElements(h, batch)
        expect(r.status).toBe(200)
        expect(r.body.applied).toHaveLength(205)
        const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
        await h.db.execute('UPDATE canvas_elements SET deleted = 1, updated_at = ? WHERE user_id = ?', [eightDaysAgo, h.userId])

        const swept = await syncElements(h, [])
        expect(swept.status).toBe(200)
        const left = await canvasRows(h)
        expect(left).toHaveLength(0)
        const ledger = await h.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM sync_tombstones WHERE entity = 'canvas_element'")
        expect(ledger[0].n).toBe(205)
      } finally {
        h.close()
      }
    })
  })
})

// --- the born-stamped battery -----------------------------------------------------------

describe('M17 canvas_elements is born stamped — the LWW stamp law, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('the LWW upsert stamps the client\'s moment; an OLDER replay is skipped and the row\'s stamp never regresses', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        const newer = new Date(Date.now() + 5000).toISOString()
        await syncElements(h, [element(id, { updated_at: newer })])
        const rows = await canvasRows(h)
        expect(rows[0].updated_at).toBe(newer)

        // the older replay (the beacon's fire-and-forget duplicate) cannot clobber
        const older = new Date(Date.now() - 5000).toISOString()
        const r = await syncElements(h, [element(id, { x: 1, updated_at: older })])
        expect(r.status).toBe(200)
        expect(r.body.applied).toEqual([]) // skipped by the LWW compare
        const after = await canvasRows(h)
        expect(after[0].updated_at).toBe(newer)
        expect(after[0].x).toBe(10) // the old write's field never landed
      } finally {
        h.close()
      }
    })

    it('the promote arm stamps the element (updated_at moves) and sets promoted_project_id', async () => {
      const h = await makeAuthedHarness(kind)
      try {
        const id = crypto.randomUUID()
        const born = new Date(Date.now() - 5000).toISOString()
        await syncElements(h, [element(id, { created_at: born, updated_at: born })])
        const before = (await canvasRows(h))[0]
        expect(before.updated_at).toBe(born)

        const res = await h.app.request(`${ORIGIN}/api/canvas/elements/${id}/promote`, {
          method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'M17 promote' }),
        })
        expect(res.status).toBe(201)
        const { projectId } = (await res.json()) as { projectId: string }
        const after = (await canvasRows(h))[0]
        expect(after.promoted_project_id).toBe(projectId)
        expect(String(after.updated_at) > born).toBe(true) // a visible mutation moved the stamp
      } finally {
        h.close()
      }
    })
  })
})
