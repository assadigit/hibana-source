import { describe, it, expect } from 'vitest'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { SYNC_SCOPES } from '../services/sync/delta'
import type { Config } from '../types'
import type { Db } from '../db/types'

// WEB-3 (the Quick Notebook Expansion pack): the Link Dump's route battery — the
// /api/linkdump capture/validation/idempotency/delete/clear/restore semantics +
// the visibility pref's persistence + isolation (SPEC §6 + §7), on BOTH adapters
// (the scratchpaper-sync.test.ts harness shape). The delta registry battery rides
// along: the ELEVENTH scope 'linkdump' (D-W3-3) must never serve under the notes
// family and never break a pre-WEB-3 ten-scope pull.

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface LinkRow {
  id: string
  user_id: string
  url: string
  domain: string
  title: string | null
  favicon_url: string | null
  thumb_url: string | null
  meta_status: string
  created_at: string
  updated_at: string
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

async function post(h: Harness, body: unknown): Promise<{ status: number; body: any }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { method: 'POST', headers: h.headers, body: JSON.stringify(body) }))
  return { status: res.status, body: res.ok ? await res.json() : null }
}

async function get(h: Harness, qs = ''): Promise<{ status: number; body: any }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump${qs}`, { headers: h.headers }))
  return { status: res.status, body: res.ok ? await res.json() : null }
}

async function del(h: Harness, id: string): Promise<{ status: number; body: any }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump/${id}`, { method: 'DELETE', headers: h.headers }))
  return { status: res.status, body: res.ok ? await res.json() : null }
}

async function clear(h: Harness, body: unknown = {}): Promise<{ status: number; body: any }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump/clear`, { method: 'POST', headers: h.headers, body: JSON.stringify(body) }))
  return { status: res.status, body: res.ok ? await res.json() : null }
}

async function patchSettings(h: Harness, body: unknown): Promise<{ status: number }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/settings`, { method: 'PATCH', headers: h.headers, body: JSON.stringify(body) }))
  return { status: res.status }
}

async function getPrefs(h: Harness): Promise<{ status: number; body: any }> {
  const res = await h.app.fetch(new Request(`${ORIGIN}/api/settings`, { headers: h.headers }))
  return { status: res.status, body: res.ok ? await res.json() : null }
}

const UUID = () => crypto.randomUUID()

describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter — /api/linkdump', (_label, kind) => {
  it('GET on a fresh account answers the empty collection (never a 404)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const { status, body } = await get(h)
      expect(status).toBe(200)
      expect(body.links).toEqual([])
      expect(body.total).toBe(0)
    } finally { h.close() }
  })

  it('POST captures an https link with the derived domain; the row is newest-first', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const a = await post(h, { url: 'https://example.com/one' })
      expect(a.status).toBe(200)
      expect(a.body.ok).toBe(true)
      expect(a.body.deduped).toBe(false)
      expect(a.body.link.url).toBe('https://example.com/one')
      expect(a.body.link.domain).toBe('example.com')
      expect(a.body.link.meta_status).toBe('pending')
      const b = await post(h, { url: 'http://other.org/two' })
      expect(b.status).toBe(200)
      const g = await get(h)
      expect(g.body.total).toBe(2)
      expect(g.body.links[0].url).toBe('http://other.org/two') // newest first
    } finally { h.close() }
  })

  it('rejects every non-http(s) scheme at the route level — javascript:, data:, file:, ftp:, mailto:', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      for (const url of [
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        'data:text/html;base64,PHNjcmlwdD4=',
        'file:///etc/passwd',
        'ftp://example.com/x',
        'mailto:a@b.com',
        'not a url',
      ]) {
        const r = await post(h, { url })
        expect(r.status, `scheme must die for ${url}`).toBe(400)
      }
      const g = await get(h)
      expect(g.body.total).toBe(0) // nothing ever landed
    } finally { h.close() }
  })

  it('never changes the destination: the URL is stored verbatim (no trailing-slash or path munging)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r = await post(h, { url: 'https://Example.COM/a/../b?x=1#frag' })
      expect(r.body.link.url).toBe('https://Example.COM/a/../b?x=1#frag')
      expect(r.body.link.domain).toBe('example.com') // the LABEL is derived lowercase; the URL itself is untouched
    } finally { h.close() }
  })

  it('WEB-8 (the owner\'s #12): EVERY URL SHAPE WITH A DOMAIN captures — the scheme is prepended verbatim, nothing else touched', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      // the owner's own list: google.com · http://google.com · https://google.com ·
      // www.google.com · http://www.google.com — all capture; a bare domain rides
      // byte-for-byte with https:// prepended (no trailing slash invented).
      const r1 = await post(h, { url: 'google.com' })
      expect(r1.status).toBe(200)
      expect(r1.body.link.url).toBe('https://google.com')
      expect(r1.body.link.domain).toBe('google.com')
      for (const url of ['http://google.com', 'https://google.com', 'www.google.com', 'http://www.google.com', 'blog.example.co.uk/x?y=1']) {
        const r = await post(h, { url })
        expect(r.status, `must capture ${url}`).toBe(200)
      }
      const www = await post(h, { url: 'www.google.com' })
      expect(www.body.link.url).toBe('https://www.google.com')
      // a shape WITHOUT a domain still dies (no dot, no labels — not a destination)
      for (const url of ['localhost', 'http://localhost:8787', 'justtext', 'https://bad_host.name/x']) {
        const r = await post(h, { url })
        expect(r.status, `must die for ${url}`).toBe(400)
      }
    } finally { h.close() }
  })

  it('WEB-8 (the owner\'s ask): the optional NOTE rides the row — capture, echo, and the clear-all undo arm', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r = await post(h, { url: 'google.com', note: '  best search engine  ' })
      expect(r.status).toBe(200)
      expect(r.body.link.note).toBe('best search engine') // trimmed at the wall
      // the GET echoes it (the dashboard render + the desktop mirror read this)
      const g = await get(h)
      expect(g.body.links[0].note).toBe('best search engine')
      // a note-less capture answers null (never 'undefined' bytes)
      const r2 = await post(h, { url: 'example.com' })
      expect(r2.body.link.note).toBeNull()
      // the clear arm answers every row WITH its note (the undo body's carrier)
      const clear = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump/clear`, { method: 'POST', headers: h.headers, body: JSON.stringify({}) }))
      const cb = (await clear.json()) as { links: { url: string; note: string | null }[] }
      expect(cb.links.some((l: { note: string | null }) => l.note === 'best search engine')).toBe(true)
      // the restore arm re-lands the note with the row
      const restore = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump/clear`, { method: 'POST', headers: h.headers, body: JSON.stringify({ restore: cb.links.map((l: { url: string; note: string | null }, i: number) => ({ id: '00000000-0000-4000-8000-' + String(900 + i).padStart(12, '0'), url: l.url, note: l.note, created_at: new Date(2026, 0, 1).toISOString() })) }) }))
      expect(restore.status).toBe(200)
      const g2 = await get(h)
      expect(g2.body.links.some((l: { note: string | null }) => l.note === 'best search engine')).toBe(true)
      // the hostile edge: an over-long note CLAMPS at 500 (never a hard fail — the
      // transport tolerates 600, the wall slices); control chars are stripped
      const tooLong = await post(h, { url: 'example.com/long', note: 'x'.repeat(600) })
      expect(tooLong.status).toBe(200)
      expect(tooLong.body.link.note).toBe('x'.repeat(500))
      const ctrl = await post(h, { url: 'example.com/ctrl', note: 'a\u0000b\u001fc' })
      expect(ctrl.body.link.note).toBe('a b c')
    } finally { h.close() }
  })

  it('idempotency key 1 — the same client id replays to the SAME row (the offline replay / undo re-POST)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const id = UUID()
      const first = await post(h, { id, url: 'https://example.com/first' })
      expect(first.body.deduped).toBe(false)
      const replay = await post(h, { id, url: 'https://example.com/first' })
      expect(replay.status).toBe(200)
      expect(replay.body.deduped).toBe(true)
      expect(replay.body.link.id).toBe(id)
      const g = await get(h)
      expect(g.body.total).toBe(1) // never a second row
    } finally { h.close() }
  })

  it('a client id held by ANOTHER user answers id_conflict 409 (never confirms existence)', async () => {
    // ONE harness, TWO users (the WEB-2 lesson: two harnesses built two throwaway
    // DBs, so the second user's write could never see the first's row).
    const h = await makeAuthedHarness(kind)
    try {
      const token2 = await createSession(h.db, await makeUser(h.db))
      const headers2 = { Cookie: `__Host-hibana_session=${token2}`, 'Content-Type': 'application/json', Origin: ORIGIN }
      const id = UUID()
      const first = await post(h, { id, url: 'https://example.com/mine' })
      expect(first.status).toBe(200)
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { method: 'POST', headers: headers2, body: JSON.stringify({ id, url: 'https://example.com/theirs' }) }))
      expect(res.status).toBe(409)
      const g2 = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { headers: headers2 }))
      const body2 = (await g2.json()) as { total: number }
      expect(body2.total).toBe(0)
    } finally { h.close() }
  })

  it('WEB-5 (owner bug 7): the same URL RE-CAPTURED lands a SECOND row — no same-URL window exists anymore', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const a = await post(h, { url: 'https://example.com/dupe' })
      expect(a.body.deduped).toBe(false)
      // The same URL, immediately, different client id: the owner's law — a re-paste
      // (deliberate, or a re-add after a delete) is ALWAYS a new row. The old 5-minute
      // window was removed (owner order 2026-12-27: "there must not be limitation").
      const b = await post(h, { url: 'https://example.com/dupe' })
      expect(b.status).toBe(200)
      expect(b.body.deduped).toBe(false)
      expect(b.body.link.id).not.toBe(a.body.link.id) // its own uuid, its own moment
      const g = await get(h)
      expect(g.body.total).toBe(2)
    } finally { h.close() }
  })

  it('WEB-5 (owner bug 7): delete then re-add the same URL — a fresh row lands, no block', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const a = await post(h, { url: 'https://example.com/readd' })
      expect(a.body.deduped).toBe(false)
      const d = await del(h, a.body.link.id)
      expect(d.status).toBe(200)
      // The re-add the owner demonstrated failing live: same URL, new uuid → works.
      const b = await post(h, { url: 'https://example.com/readd' })
      expect(b.status).toBe(200)
      expect(b.body.deduped).toBe(false)
      const g = await get(h)
      expect(g.body.total).toBe(1) // the old row is gone; the new one stands
      expect(g.body.links[0].id).toBe(b.body.link.id)
    } finally { h.close() }
  })

  it('a client-supplied created_at is kept verbatim (the offline capture\'s TRUE moment = the newest-first order)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const at = '2026-12-20T09:00:00.000Z'
      const r = await post(h, { url: 'https://example.com/old', created_at: at })
      expect(r.body.link.created_at).toBe(at)
      await post(h, { url: 'https://example.com/new' })
      const g = await get(h)
      expect(g.body.links[0].url).toBe('https://example.com/new') // the newer server-stamped capture leads
    } finally { h.close() }
  })

  it('DELETE one link removes the row + writes the sync tombstone; the answer carries the row for the undo', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r = await post(h, { url: 'https://example.com/del' })
      const id = r.body.link.id
      const d = await del(h, id)
      expect(d.status).toBe(200)
      expect(d.body.link.url).toBe('https://example.com/del') // the undo body
      const g = await get(h)
      expect(g.body.total).toBe(0)
      const ts = await h.db.query<{ entity: string; entity_id: string }>('SELECT entity, entity_id FROM sync_tombstones WHERE entity = ? AND entity_id = ?', ['link_dump', id])
      expect(ts).toHaveLength(1)
    } finally { h.close() }
  })

  it('DELETE a foreign or missing id answers 404 (ownership is the WHERE; a foreign id never leaks)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const token2 = await createSession(h.db, await makeUser(h.db))
      const headers2 = { Cookie: `__Host-hibana_session=${token2}`, Origin: ORIGIN }
      const r = await post(h, { url: 'https://example.com/owned' })
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump/${r.body.link.id}`, { method: 'DELETE', headers: headers2 }))
      expect(res.status).toBe(404)
      const g = await get(h)
      expect(g.body.total).toBe(1) // untouched
      const missing = await del(h, UUID())
      expect(missing.status).toBe(404)
    } finally { h.close() }
  })

  it('account isolation: two users never see each other\'s links', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const token2 = await createSession(h.db, await makeUser(h.db))
      const headers2 = { Cookie: `__Host-hibana_session=${token2}`, 'Content-Type': 'application/json', Origin: ORIGIN }
      await post(h, { url: 'https://example.com/a1' })
      const res2 = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { method: 'POST', headers: headers2, body: JSON.stringify({ url: 'https://example.com/b1' }) }))
      expect(res2.status).toBe(200)
      const g1 = await get(h)
      const g2 = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { headers: headers2 }))
      const body2 = (await g2.json()) as { total: number; links: { url: string }[] }
      expect(g1.body.total).toBe(1)
      expect(g1.body.links[0].url).toBe('https://example.com/a1')
      expect(body2.total).toBe(1)
      expect(body2.links[0].url).toBe('https://example.com/b1')
    } finally { h.close() }
  })

  it('clear removes the whole collection + tombstones every row; the answer carries every row for the undo', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r1 = await post(h, { url: 'https://example.com/c1' })
      const r2 = await post(h, { url: 'https://example.com/c2' })
      const c = await clear(h)
      expect(c.status).toBe(200)
      expect(c.body.cleared).toBe(2)
      expect(c.body.links.map((l: LinkRow) => l.url).sort()).toEqual(['https://example.com/c1', 'https://example.com/c2'])
      const g = await get(h)
      expect(g.body.total).toBe(0)
      const ts = await h.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM sync_tombstones WHERE entity = 'link_dump'")
      expect(ts[0].n).toBe(2)
      expect([r1.body.link.id, r2.body.link.id]).toEqual(expect.arrayContaining(c.body.links.map((l: LinkRow) => l.id)))
    } finally { h.close() }
  })

  it('the clear UNDO restores the EXACT collection — same ids, same created_at order (SPEC §6.6)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const at1 = '2026-12-20T09:00:00.000Z'
      const at2 = '2026-12-21T09:00:00.000Z'
      const r1 = await post(h, { url: 'https://example.com/u1', created_at: at1 })
      const r2 = await post(h, { url: 'https://example.com/u2', created_at: at2 })
      const c = await clear(h)
      const restore = c.body.links // the exact undo body the client holds
      const u = await clear(h, { restore })
      expect(u.status).toBe(200)
      expect(u.body.restored).toBe(2)
      const g = await get(h)
      expect(g.body.total).toBe(2)
      // The EXACT identity + ordering: same ids, newest-first order preserved.
      expect(g.body.links[0].id).toBe(r2.body.link.id)
      expect(g.body.links[0].created_at).toBe(at2)
      expect(g.body.links[1].id).toBe(r1.body.link.id)
      expect(g.body.links[1].created_at).toBe(at1)
    } finally { h.close() }
  })

  it('the undo arm never duplicates a row that returned on its own (INSERT OR IGNORE)', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r = await post(h, { url: 'https://example.com/own' })
      const c = await clear(h)
      // The user re-dumped the same URL with the SAME id before hitting undo.
      await post(h, { id: r.body.link.id, url: 'https://example.com/own' })
      const u = await clear(h, { restore: c.body.links })
      expect(u.status).toBe(200)
      const g = await get(h)
      expect(g.body.total).toBe(1)
    } finally { h.close() }
  })

  it('GET is bounded: ?limit caps at 100, default 50; offset pages', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      for (let i = 0; i < 3; i++) await post(h, { url: `https://example.com/p${i}` })
      const g = await get(h, '?limit=2')
      expect(g.body.links).toHaveLength(2)
      expect(g.body.total).toBe(3)
      const g2 = await get(h, '?limit=2&offset=2')
      expect(g2.body.links).toHaveLength(1)
      const bad = await get(h, '?limit=1000')
      expect(bad.status).toBe(400)
    } finally { h.close() }
  })

  it('visibility pref: PATCH persists + GET echoes + isolation (the 0022 family shape)', async () => {
    const h = await makeAuthedHarness(kind)
    const h2 = await makeAuthedHarness(kind)
    try {
      /* h2 rides its OWN DB (a pref isolation read only — no cross-DB write needed) */
      const p1 = await patchSettings(h, { link_dump_visible: 0 })
      expect(p1.status).toBe(200)
      const g = await getPrefs(h)
      expect(g.body.prefs.link_dump_visible).toBe(0)
      const g2 = await getPrefs(h2)
      expect(g2.body.prefs.link_dump_visible).toBe(1) // never touched
      // back on
      await patchSettings(h, { link_dump_visible: 1 })
      const g3 = await getPrefs(h)
      expect(g3.body.prefs.link_dump_visible).toBe(1)
      // hiding never touched the rows
      await post(h, { url: 'https://example.com/vis' })
      await patchSettings(h, { link_dump_visible: 0 })
      const rows = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM link_dumps WHERE user_id = ?', [h.userId])
      expect(rows[0].n).toBe(1)
    } finally { h2.close(); h.close() }
  })

  it('unauthenticated calls answer 401 (never create data)', async () => {
    const h = makeHarness(kind)
    try {
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ url: 'https://example.com/anon' }) }))
      expect(res.status).toBe(401)
      const res2 = await h.app.fetch(new Request(`${ORIGIN}/api/linkdump`, { headers: { Origin: ORIGIN } }))
      expect(res2.status).toBe(401)
    } finally { h.close() }
  })
})

describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter — the linkdump delta scope (D-W3-3)', (_label, kind) => {
  it('link_dumps rides its OWN eleventh scope, appended LAST — never the notes family', async () => {
    expect(SYNC_SCOPES).toEqual(['projects', 'kanban', 'todo', 'notes', 'ideas', 'clients', 'reports', 'canvas', 'detail', 'scratch', 'linkdump'])
    expect(SYNC_SCOPES.indexOf('linkdump')).toBe(10)
  })

  it('a pre-WEB-3 TEN-scope pull (the desktop vocabulary) stays valid verbatim + never asks link_dumps', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await post(h, { url: 'https://example.com/scope' })
      const qs = '?scope=' + SYNC_SCOPES.filter((s) => s !== 'linkdump').join(',')
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/sync/changes${qs}`, { headers: h.headers }))
      expect(res.status).toBe(200)
      const body = (await res.json()) as { upserts: Record<string, unknown[]> }
      expect(body.upserts.link_dumps).toBeUndefined() // our family never rides their pull
      expect(body.upserts.scratch_papers).toEqual([]) // the WEB-2 whole set still serves (the empty-set law)
    } finally { h.close() }
  })

  it('scope=linkdump serves the rows (the field allow-list, user-scoped) + scope=notes NEVER serves them', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      await post(h, { url: 'https://example.com/only' })
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/sync/changes?scope=linkdump`, { headers: h.headers }))
      expect(res.status).toBe(200)
      const body = (await res.json()) as { upserts: Record<string, Record<string, unknown>[]> }
      expect(body.upserts.link_dumps).toHaveLength(1)
      expect(Object.keys(body.upserts.link_dumps[0]).sort()).toEqual(
        ['created_at', 'domain', 'favicon_url', 'id', 'meta_status', 'note', 'thumb_url', 'title', 'updated_at', 'url', 'user_id'].sort(),
      )
      expect(body.upserts.link_dumps[0].url).toBe('https://example.com/only')
      const notes = await h.app.fetch(new Request(`${ORIGIN}/api/sync/changes?scope=notes`, { headers: h.headers }))
      const notesBody = (await notes.json()) as { upserts: Record<string, unknown[]> }
      expect(notesBody.upserts.link_dumps).toBeUndefined()
    } finally { h.close() }
  })

  it('absent scopes = ALL eleven (the additive law); a delete converges through the tombstone', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const r = await post(h, { url: 'https://example.com/tomb' })
      await del(h, r.body.link.id)
      const res = await h.app.fetch(new Request(`${ORIGIN}/api/sync/changes`, { headers: h.headers }))
      expect(res.status).toBe(200)
      const body = (await res.json()) as { tombstones: { entity: string; entity_id: string }[] }
      expect(body.tombstones.some((t: { entity: string; entity_id: string }) => t.entity === 'link_dump' && t.entity_id === r.body.link.id)).toBe(true)
    } finally { h.close() }
  })
})
