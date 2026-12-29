import { describe, it, expect } from 'vitest'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { SYNC_SCOPES } from '../services/sync/delta'
import type { Config } from '../types'
import type { Db } from '../db/types'

// WEB-2 (the Quick Notebook Expansion pack): the Scratch Paper's account-level
// persistence battery — the /api/scratchpaper route (SPEC §4.6 + §7) and the delta
// registry's `scratch` whole-family (D-W2-1). The M17 canvas battery's harness shape:
// BOTH adapters (Node/SQLite + the D1-style shim) so the LWW upsert + the whole-set
// serve are proven on the two SQL dialects the one codebase runs.
//
// The conflict policy under test is D-W2-2 — the canvas_elements Q4-A law verbatim:
// the CLIENT's edit moment is the LWW key (the server stores it as-is), an equal
// stamp is an idempotent replay, an older stamp is skipped and answered with the
// stored truth, and `revision` moves only on applied writes (the same-moment tiebreak
// the queue's double-drain can produce).

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface PaperRow { content: string; color: string; updated_at: string | null; revision: number }

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  userId: string
  headers: Record<string, string>
  close(): void
}

function makeHarness(kind: AdapterKind): Harness {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } } as Config)
  return { db: t.db, app, userId: '', headers: {}, close: t.close }
}

async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const h = makeHarness(kind)
  h.userId = await makeUser(h.db)
  const token = await createSession(h.db, h.userId)
  h.headers = { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN }
  return h
}

interface ChangesBody {
  server_time: string
  upserts: Record<string, Record<string, unknown>[]>
  tombstones: { entity: string; entity_id: string; deleted_at: string }[]
  next_cursor: string | null
}

async function pull(h: Harness, qs: string): Promise<{ status: number; body: ChangesBody | null }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/sync/changes${qs}`, { headers: h.headers }))
  return { status: res.status, body: res.ok ? ((await res.json()) as ChangesBody) : null }
}

async function put(h: Harness, body: Record<string, unknown>): Promise<{ status: number; body: (PaperRow & { ok?: boolean; applied?: boolean }) | null }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, { method: 'PUT', headers: h.headers, body: JSON.stringify(body) }))
  return { status: res.status, body: res.ok ? ((await res.json()) as PaperRow & { ok: boolean; applied: boolean }) : null }
}

async function getRow(h: Harness): Promise<{ status: number; body: PaperRow | null }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, { headers: h.headers }))
  return { status: res.status, body: res.ok ? ((await res.json()) as PaperRow) : null }
}

describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter — /api/scratchpaper', (_label, kind) => {
  it('GET on a fresh account answers the honest defaults — no row, never a 404', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const { status, body } = await getRow(h)
      expect(status).toBe(200)
      // WEB-6: the honest defaults now carry pattern 'lines' (the ruling style).
      expect(body).toEqual({ content: '', color: 'yellow', pattern: 'lines', updated_at: null, revision: 0 })
      // a READ never creates the row
      const rows = await h.db.query('SELECT user_id FROM scratch_papers WHERE user_id = ?', [h.userId])
      expect(rows).toHaveLength(0)
    } finally { h.close() }
  })

  it('PUT stores the row (revision 1) and GET returns it; a second write bumps the revision', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      let r = await put(h, { content: 'first words\nsecond line', color: 'green' })
      expect(r.status).toBe(200)
      expect(r.body!.applied).toBe(true)
      expect(r.body!.content).toBe('first words\nsecond line')
      expect(r.body!.color).toBe('green')
      expect(r.body!.revision).toBe(1)
      expect(typeof r.body!.updated_at).toBe('string')

      r = await put(h, { content: 'edited', color: 'pink' })
      expect(r.body!.applied).toBe(true)
      expect(r.body!.revision).toBe(2)

      const g = await getRow(h)
      expect(g.body).toMatchObject({ content: 'edited', color: 'pink', revision: 2 })
    } finally { h.close() }
  })

  it("WEB-9: the WARM PAPER color ('paper') persists — migration 0085 widened the 0081 CHECK that rejected it (the live-verification catch)", async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r = await put(h, { content: 'warm paper words', color: 'paper', pattern: 'lines' })
      expect(r.status).toBe(200)
      expect(r.body!.applied).toBe(true)
      expect(r.body!.color).toBe('paper')
      const g = await getRow(h)
      expect(g.body).toMatchObject({ content: 'warm paper words', color: 'paper' })
      // the wall still holds: a foreign color never lands
      const bad = await put(h, { color: 'purple' })
      expect(bad.status).toBe(400)
    } finally { h.close() }
  })

  it('the client stamp is the LWW key: the server stores the CLIENT\'s moment, not its own', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const at = '2026-12-27T10:00:00.000Z'
      const r = await put(h, { content: 'queued truth', color: 'blue', updated_at: at })
      expect(r.body!.updated_at).toBe(at) // the canvas law: the row keeps the edit's TRUE moment
    } finally { h.close() }
  })

  it('an OLDER write is skipped (applied:false) and answered with the stored NEWER truth — never a 409', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'newer device wins', color: 'yellow', updated_at: '2026-12-27T12:00:00.000Z' })
      const old = await put(h, { content: 'stale queued edit', color: 'blue', updated_at: '2026-12-27T11:00:00.000Z' })
      expect(old.status).toBe(200)
      expect(old.body!.applied).toBe(false)
      expect(old.body!.content).toBe('newer device wins') // the losing writer sees the winner's row
      expect(old.body!.revision).toBe(1) // and the row never moved
      const g = await getRow(h)
      expect(g.body).toMatchObject({ content: 'newer device wins', revision: 1 })
    } finally { h.close() }
  })

  it('an EQUAL stamp is an idempotent replay (the queue\'s double-drain) — skipped, no revision bump', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'same op', color: 'pink', updated_at: '2026-12-27T09:00:00.000Z' })
      const replay = await put(h, { content: 'same op', color: 'pink', updated_at: '2026-12-27T09:00:00.000Z' })
      expect(replay.body!.applied).toBe(false)
      expect(replay.body!.revision).toBe(1)
    } finally { h.close() }
  })

  it('PATCH rides the same whole-row replace: a color-only write preserves the content', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'the text stays', color: 'yellow' })
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, {
        method: 'PATCH', headers: h.headers, body: JSON.stringify({ color: 'green' }),
      }))
      expect(res.status).toBe(200)
      const row = (await res.json()) as PaperRow & { applied: boolean }
      expect(row.applied).toBe(true)
      expect(row.content).toBe('the text stays') // SPEC §4.5: color never touches text
      expect(row.color).toBe('green')
    } finally { h.close() }
  })

  it('Zod at the route level (rule 10): a bad color, an oversized content, and a garbage stamp all 400', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      expect((await put(h, { content: 'x', color: 'red' })).status).toBe(400)
      expect((await put(h, { content: 'y'.repeat(20_001) })).status).toBe(400)
      expect((await put(h, { content: 'x', updated_at: 'not-a-date' })).status).toBe(400)
      expect((await put(h, { content: 'x', color: 42 })).status).toBe(400)
    } finally { h.close() }
  })

  it('a client-supplied user_id is stripped — ownership is the authed user only (rule 1)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const other = await makeUser(h.db)
      const r = await put(h, { content: 'mine', color: 'yellow', user_id: other })
      expect(r.status).toBe(200)
      const rows = await h.db.query<{ user_id: string }>('SELECT user_id FROM scratch_papers')
      expect(rows.map((x) => x.user_id)).toEqual([h.userId]) // only the caller's row exists
    } finally { h.close() }
  })

  it('a field-less PUT is a no-op: applied:false, the stored row untouched', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'real edit', color: 'blue', updated_at: '2026-12-27T08:00:00.000Z' })
      const r = await put(h, {})
      expect(r.body!.applied).toBe(false)
      const g = await getRow(h)
      expect(g.body).toMatchObject({ content: 'real edit', color: 'blue', revision: 1 })
    } finally { h.close() }
  })

  it('account isolation: two users, two papers — one row each, never the other\'s content', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      // the second account on the SAME db (the isolation case is about rows, not files)
      const other = await makeUser(h.db)
      const otherToken = await createSession(h.db, other)
      const otherHeaders = { Cookie: `__Host-hibana_session=${otherToken}`, 'Content-Type': 'application/json', Origin: ORIGIN }

      const putAs = async (headers: Record<string, string>, content: string, color: string) =>
        h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, { method: 'PUT', headers, body: JSON.stringify({ content, color }) }))
      expect((await putAs(h.headers, 'A\'s paper', 'yellow')).status).toBe(200)
      expect((await putAs(otherHeaders, 'B\'s paper', 'green')).status).toBe(200)

      const getAs = async (headers: Record<string, string>) =>
        (await ((await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, { headers }))).json())) as PaperRow
      expect((await getAs(h.headers)).content).toBe('A\'s paper')
      expect((await getAs(otherHeaders)).content).toBe('B\'s paper')

      const rows = await h.db.query<{ user_id: string; content: string }>('SELECT user_id, content FROM scratch_papers')
      expect(rows).toHaveLength(2)
      expect(rows.map((r) => r.content).sort()).toEqual(['A\'s paper', 'B\'s paper'])
    } finally { h.close() }
  })

  it('unauthenticated GET/PUT 401; the T6 origin gate 403s a headerless write', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const anon = await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`))
      expect(anon.status).toBe(401)
      // the anon PUT carries a TRUSTED Origin so it passes T6 and reaches the auth layer
      const anonPut = await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ content: 'x' }),
      }))
      expect(anonPut.status).toBe(401)

      const noOrigin = { Cookie: h.headers.Cookie, 'Content-Type': 'application/json' }
      const gated = await h.app.fetch(new Request(`${ORIGIN}/api/scratchpaper`, { method: 'PUT', headers: noOrigin, body: JSON.stringify({ content: 'x' }) }))
      expect(gated.status).toBe(403) // SWOT T6: neither Origin nor Referer → reject (before auth)
    } finally { h.close() }
  })
})

describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter — the `scratch` delta scope (D-W2-1)', (_label, kind) => {
  it('scope=scratch serves the ONE-row whole set with the exact 5-field allow-list', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'the shared paper', color: 'pink', updated_at: '2026-12-27T10:30:00.000Z' })
      const { status, body } = await pull(h, '?scope=scratch')
      expect(status).toBe(200)
      const rows = body!.upserts.scratch_papers
      expect(rows).toHaveLength(1)
      expect(Object.keys(rows[0]).sort()).toEqual(['color', 'content', 'revision', 'updated_at', 'user_id'])
      expect(rows[0]).toMatchObject({ content: 'the shared paper', color: 'pink', updated_at: '2026-12-27T10:30:00.000Z', revision: 1, user_id: h.userId })
    } finally { h.close() }
  })

  it('an empty whole set is still served as [] — "never wrote" must never read as "absent"', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const { body } = await pull(h, '?scope=scratch')
      expect(body!.upserts.scratch_papers).toEqual([])
    } finally { h.close() }
  })

  it('the notes family NEVER serves scratch_papers — the pre-WEB-2 desktop\'s pulls stay verbatim', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'x', color: 'yellow' })
      for (const scope of ['notes', 'projects', 'kanban', 'todo', 'ideas', 'clients', 'reports', 'canvas', 'detail']) {
        const { body } = await pull(h, `?scope=${scope}`)
        expect(body!.upserts.scratch_papers).toBeUndefined()
      }
      // the whole pre-WEB-2 vocabulary, one csv — exactly what a live desktop sends
      const { body } = await pull(h, '?scope=' + SYNC_SCOPES.filter((s) => s !== 'scratch').join(','))
      expect(body!.upserts.scratch_papers).toBeUndefined()
    } finally { h.close() }
  })

  it('absent scope = all ELEVEN (scratch tenth, linkdump last — the appended-scope law)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'rides every whole pull', color: 'blue' })
      const { body } = await pull(h, '')
      expect(body!.upserts.scratch_papers).toHaveLength(1)
      // WEB-3 (D-W3-3): the linkdump scope joins APPENDED LAST — scratch is now
      // tenth, never last; the scope vocabulary test follows the ladder.
      expect(SYNC_SCOPES[9]).toBe('scratch')
      expect(SYNC_SCOPES[SYNC_SCOPES.length - 1]).toBe('linkdump')
      expect(SYNC_SCOPES).toHaveLength(11)
    } finally { h.close() }
  })

  it('the whole set is USER-scoped — another account\'s paper never rides the pull', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await put(h, { content: 'A only', color: 'yellow' })
      // the second account on the SAME db: B\'s scratch pull must answer B\'s own
      // (empty) set — never A\'s row (rule 1, the direct user_id scoping).
      const other = await makeUser(h.db)
      const otherToken = await createSession(h.db, other)
      const otherHeaders = { Cookie: `__Host-hibana_session=${otherToken}`, Origin: ORIGIN }
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/sync/changes?scope=scratch`, { headers: otherHeaders }))
      const body = (await res.json()) as ChangesBody
      expect(body.upserts.scratch_papers).toEqual([])
    } finally { h.close() }
  })
})
