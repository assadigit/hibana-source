// src/tests/detail-create-dedupe-m23.test.ts — the create-dedupe round (the M22b
// note's named "future shared-feature round", closed web-first per the owner's
// four-part order; spec docs/specs/create-dedupe-409.md in the desktop repo): the
// S05 idempotent-create contract (HIBANA-DESKTOP-SPEC.md §8.2.2) extended to the
// detail family's three creates, the client-ids-stamps-s05.test.ts harness shape
// verbatim.
//
// The contract under test (per route, with `id` a valid UUID in the body):
//   • 'mine'    → 200 with the create's SAME body shape + duplicate:true (the
//                 offline outbox replay: the transport lost the first response,
//                 the row is already there — never a second row, never a 500 on
//                 the primary key) + NO phantom project re-stamp.
//   • 'foreign' → 409 id_conflict (the ownership-failure class — never confirms
//                 existence).
//   • 'absent'  → two creates without an id produce two rows (server-minted,
//                 byte-identical to pre-M23).
//
// Route-specific grammar (decisions D-161/D-162 in the desktop PROGRESS):
//   • hurdles — the id-bearing create is SINGLE-LINE (one op → one row → one id);
//               id + multi-line text answers 400 invalid_input. The htmx replay
//               arm re-renders the list fragment with 200 (the fresh 201's own
//               shape).
//   • backlog docs — the id joins createBacklogDocSchema; the same three arms.
//   • links — the grammar already carried the id; the GUARD is the round's own
//               close (the replay used to answer 500 on the PK, dead-lettering
//               the queued op — decision D-161's stuck-badge form).

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  userId: string
  headers: Record<string, string>
  close(): void
}

async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  const userId = await makeUser(t.db)
  const token = await createSession(t.db, userId)
  return {
    db: t.db, app, userId,
    headers: { 'Content-Type': 'application/json', Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN },
    close: t.close,
  }
}

async function withHarness(kind: AdapterKind, fn: (h: Harness) => Promise<void>): Promise<void> {
  const h = await makeAuthedHarness(kind)
  try {
    await fn(h)
  } finally {
    h.close()
  }
}

// --- seeds -----------------------------------------------------------------------------------

const PAST = () => new Date(Date.now() - 3600_000).toISOString()

async function seedProject(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'M23 probe', '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, now, now],
  )
  return id
}

/** A foreign row with a KNOWN id, owned by ANOTHER user (the 409 arm's subject). */
async function foreignHurdleId(db: Db): Promise<string> {
  const other = await makeUser(db)
  const pid = await seedProject(db, other)
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at, updated_at) VALUES (?, ?, 'theirs', 'open', 0, ?, ?)",
    [id, pid, now, now],
  )
  return id
}

async function foreignBacklogDocId(db: Db): Promise<string> {
  const other = await makeUser(db)
  const pid = await seedProject(db, other)
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO backlog_docs (id, project_id, title, content, created_at, updated_at) VALUES (?, ?, 'theirs', '', ?, ?)",
    [id, pid, now, now],
  )
  return id
}

async function foreignLinkId(db: Db): Promise<string> {
  const other = await makeUser(db)
  const pid = await seedProject(db, other)
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO links (id, project_id, label, url, created_at, updated_at) VALUES (?, ?, 'theirs', 'https://theirs.example', ?, ?)",
    [id, pid, now, now],
  )
  return id
}

// --- the battery -------------------------------------------------------------------------------

describe('M23 create-dedupe — the detail family\'s idempotent-create contract, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('POST /api/projects/:id/hurdles — replay 200 same body; foreign id 409; absent id unchanged; multi-line+id 400; no phantom re-stamp', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const id = crypto.randomUUID()
        const body = JSON.stringify({ id, text: 'offline hurdle' })
        const first = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: h.headers, body })
        expect(first.status).toBe(201)
        const firstJson = (await first.json()) as { ok: boolean; id: string; ids: string[] }
        expect(firstJson.id).toBe(id)
        expect(firstJson.ids).toEqual([id]) // the client id IS the canonical row id
        // The replay (transport lost the first response): 200, same body + the flag.
        const stampBefore = (await h.db.query<{ u: string }>('SELECT updated_at AS u FROM projects WHERE id = ?', [pid]))[0].u
        const replay = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: h.headers, body })
        expect(replay.status).toBe(200)
        const replayJson = (await replay.json()) as { ok: boolean; id: string; ids: string[]; duplicate: boolean }
        expect(replayJson.id).toBe(id)
        expect(replayJson.ids).toEqual([id])
        expect(replayJson.duplicate).toBe(true)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [pid]))[0].n).toBe(1)
        // No phantom project re-stamp on the replay.
        const stampAfter = (await h.db.query<{ u: string }>('SELECT updated_at AS u FROM projects WHERE id = ?', [pid]))[0].u
        expect(stampAfter).toBe(stampBefore)
        // The htmx replay arm: the fresh create's own fragment shape, 200.
        const htmxReplay = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: { ...h.headers, 'HX-Request': 'true' }, body })
        expect(htmxReplay.status).toBe(200)
        expect(htmxReplay.headers.get('content-type') ?? '').toContain('text/html')
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [pid]))[0].n).toBe(1)
        // Foreign id → 409 id_conflict, never a second row.
        const foreign = await foreignHurdleId(h.db)
        const conflict = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: h.headers, body: JSON.stringify({ id: foreign, text: 'collision' }) })
        expect(conflict.status).toBe(409)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [pid]))[0].n).toBe(1)
        // D-162: an id-bearing create is single-line — id + multi-line answers 400.
        const multi = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: h.headers, body: JSON.stringify({ id: crypto.randomUUID(), text: 'one\ntwo' }) })
        expect(multi.status).toBe(400)
        // Absent id → the pre-M23 composer verbatim: one row per line, server-minted.
        const a = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'no id' }) })
        const b = await h.app.request(`${ORIGIN}/api/projects/${pid}/hurdles`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'no id' }) })
        expect(a.status).toBe(201)
        expect(b.status).toBe(201)
        expect(((await a.json()) as { id: string }).id).not.toBe(((await b.json()) as { id: string }).id)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [pid]))[0].n).toBe(3)
      })
    })

    it('POST /api/projects/:id/backlog/docs — replay 200 same body; foreign id 409; absent id unchanged', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const id = crypto.randomUUID()
        const body = JSON.stringify({ id, title: 'offline doc', content: 'the plan' })
        const first = await h.app.request(`${ORIGIN}/api/projects/${pid}/backlog/docs`, { method: 'POST', headers: h.headers, body })
        expect(first.status).toBe(201)
        expect(((await first.json()) as { id: string }).id).toBe(id) // the client id canonical
        const replay = await h.app.request(`${ORIGIN}/api/projects/${pid}/backlog/docs`, { method: 'POST', headers: h.headers, body })
        expect(replay.status).toBe(200)
        const replayJson = (await replay.json()) as { ok: boolean; id: string; duplicate: boolean }
        expect(replayJson.id).toBe(id)
        expect(replayJson.duplicate).toBe(true)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM backlog_docs WHERE project_id = ?', [pid]))[0].n).toBe(1)
        // Foreign id → 409.
        const foreign = await foreignBacklogDocId(h.db)
        const conflict = await h.app.request(`${ORIGIN}/api/projects/${pid}/backlog/docs`, { method: 'POST', headers: h.headers, body: JSON.stringify({ id: foreign, title: 'collision', content: '' }) })
        expect(conflict.status).toBe(409)
        // Absent id → two creates, two rows (server-minted, unchanged).
        const a = await h.app.request(`${ORIGIN}/api/projects/${pid}/backlog/docs`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'no id', content: '' }) })
        const b = await h.app.request(`${ORIGIN}/api/projects/${pid}/backlog/docs`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'no id', content: '' }) })
        expect(a.status).toBe(201)
        expect(b.status).toBe(201)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM backlog_docs WHERE project_id = ?', [pid]))[0].n).toBe(3)
      })
    })

    it('POST /api/projects/:id/links — the guard closes the replay-500 (D-161): replay 200 same body; foreign id 409; absent id unchanged', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const id = crypto.randomUUID()
        const body = JSON.stringify({ id, url: 'https://hibana.example' })
        const first = await h.app.request(`${ORIGIN}/api/projects/${pid}/links`, { method: 'POST', headers: h.headers, body })
        expect(first.status).toBe(201)
        expect(((await first.json()) as { id: string }).id).toBe(id)
        // Pre-M23 this replay answered 500 on the primary key (the stuck-badge
        // form of the class — the op dead-lettered, the badge never cleared).
        const replay = await h.app.request(`${ORIGIN}/api/projects/${pid}/links`, { method: 'POST', headers: h.headers, body })
        expect(replay.status).toBe(200)
        const replayJson = (await replay.json()) as { ok: boolean; id: string; duplicate: boolean }
        expect(replayJson.id).toBe(id)
        expect(replayJson.duplicate).toBe(true)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM links WHERE project_id = ?', [pid]))[0].n).toBe(1)
        // Foreign id → 409.
        const foreign = await foreignLinkId(h.db)
        const conflict = await h.app.request(`${ORIGIN}/api/projects/${pid}/links`, { method: 'POST', headers: h.headers, body: JSON.stringify({ id: foreign, url: 'https://collision.example' }) })
        expect(conflict.status).toBe(409)
        // Absent id → two creates, two rows (unchanged).
        const a = await h.app.request(`${ORIGIN}/api/projects/${pid}/links`, { method: 'POST', headers: h.headers, body: JSON.stringify({ url: 'https://a.example' }) })
        const b = await h.app.request(`${ORIGIN}/api/projects/${pid}/links`, { method: 'POST', headers: h.headers, body: JSON.stringify({ url: 'https://b.example' }) })
        expect(a.status).toBe(201)
        expect(b.status).toBe(201)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM links WHERE project_id = ?', [pid]))[0].n).toBe(3)
      })
    })
  })
})
