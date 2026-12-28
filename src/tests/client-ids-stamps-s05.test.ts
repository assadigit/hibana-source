// src/tests/client-ids-stamps-s05.test.ts — the desktop port S05 (HIBANA-DESKTOP-SPEC.md
// §8.2.2 + §8.2.3, §15A row S05): the idempotent-create contract on every create used
// by the four offline areas + the Kanban, and the updated_at stamping fixes RECON §6.7
// listed (the gaps the tombstone battery does not already assert).
//
// The §15A S05 exit checks, verbatim:
//   • "same user + same id → 200 same body" — each create's test replays the exact
//     body with the SAME id and asserts status 200 + the SAME response shape the
//     fresh create returned (the routes re-read the row where the create echoes it).
//   • "other user's id → the ownership-failure result" — a row owned by ANOTHER user
//     holding that id answers 409 id_conflict (the projects-create precedent — the
//     repo's only pre-S05 implementation of this exact contract; never confirms
//     existence: the verdict is identical whether the foreign row exists or not).
//   • "absent id → unchanged behavior" — two creates without an id produce two rows
//     (the server-generated uuid path, byte-identical to pre-S05).
//
// The stamp block covers RECON §6.7 gaps 1-6 + 11 (the label/deps/sprint/category/
// journal/tag-merge stamps): every assertion is "the affected row's updated_at moved",
// plus the no-op arms (idempotent re-adds, unchanged label sets) staying quiet.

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

async function seedProject(db: Db, userId: string, status = 'developing'): Promise<string> {
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'S05 probe', '', 'personal', ?, 0, '', ?, ?)",
    [id, userId, status, now, now],
  )
  return id
}

async function seedTask(db: Db, projectId: string, status = 'in_progress'): Promise<string> {
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, 'S05 task', ?, 'high', 3, ?, ?)",
    [id, projectId, status, now, now],
  )
  return id
}

async function seedSprintDraft(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO sprints (id, project_id, name, started_at, created_at, is_draft) VALUES (?, ?, 'S05 sprint', ?, ?, 1)",
    [id, projectId, now, now],
  )
  return id
}

async function seedSadhanaTask(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = PAST()
  await db.execute(
    "INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, done, recurring, recur_config, position, created_at, updated_at) VALUES (?, ?, 1, 'S05 todo', '', 0, 0, '', 0, ?, ?)",
    [id, userId, now, now],
  )
  return id
}

async function seedTag(db: Db, userId: string, name: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    "INSERT INTO tags (id, user_id, name, color, usage_count, created_at) VALUES (?, ?, ?, '#f6d365', 0, ?)",
    [id, userId, name, PAST()],
  )
  return id
}

async function linkTag(db: Db, taskId: string, tagId: string): Promise<void> {
  await db.execute('INSERT INTO dev_task_tags (task_id, tag_id) VALUES (?, ?)', [taskId, tagId])
}

async function seedCategory(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    "INSERT INTO categories (id, user_id, name, color_fill, color_text, is_archived, created_at) VALUES (?, ?, 'S05 cat', '#3A3226', '#F6D365', 0, ?)",
    [id, userId, PAST()],
  )
  return id
}

async function stampOf(db: Db, table: string, id: string, col = 'updated_at'): Promise<string> {
  const rows = await db.query<{ v: string }>(`SELECT ${col} AS v FROM ${table} WHERE id = ?`, [id])
  return rows[0]?.v ?? ''
}

// --- the client-id battery --------------------------------------------------------------------

describe('S05 client-supplied ids — the idempotent create contract, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('POST /api/sadhana/tasks — replay 200 same body; foreign id 409; absent id unchanged', async () => {
      await withHarness(kind, async (h) => {
        const body = { title: 'offline todo', quadrant: 2, id: crypto.randomUUID() }
        const first = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify(body) })
        expect(first.status).toBe(201)
        expect(((await first.json()) as { id: string }).id).toBe(body.id)
        const replay = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify(body) })
        expect(replay.status).toBe(200)
        expect(((await replay.json()) as { id: string }).id).toBe(body.id) // the same body shape
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_tasks WHERE user_id = ?', [h.userId]))[0].n).toBe(1)
        // foreign id → the ownership failure, never a second row
        const other = await makeUser(h.db)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO sadhana_tasks (id, user_id, quadrant, title, created_at, updated_at) VALUES (?, ?, 1, 'theirs', ?, ?)", [foreignId, other, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ ...body, id: foreignId }) })
        expect(foreign.status).toBe(409)
        // absent id → two creates, two rows (the pre-S05 behavior)
        const a = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'no id', quadrant: 1 }) })
        const b = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'no id', quadrant: 1 }) })
        expect(a.status).toBe(201)
        expect(b.status).toBe(201)
        expect(((await a.json()) as { id: string }).id).not.toBe(((await b.json()) as { id: string }).id)
      })
    })

    it('POST /api/sadhana/quadrants/:q (quick-add) — replay 200 same body; foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/2`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'quick', id }) })
        expect(first.status).toBe(201)
        expect(((await first.json()) as { id: string }).id).toBe(id)
        const replay = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/2`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'quick', id }) })
        expect(replay.status).toBe(200)
        expect(((await replay.json()) as { id: string }).id).toBe(id)
        const other = await makeUser(h.db)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO sadhana_tasks (id, user_id, quadrant, title, created_at, updated_at) VALUES (?, ?, 1, 'theirs', ?, ?)", [foreignId, other, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/2`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'quick', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/projects/:id/devtasks — replay 200 same body (tags re-read); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/projects/${pid}/devtasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'offline task', tags: ['UI'], id }) })
        expect(first.status).toBe(201)
        const firstBody = (await first.json()) as { ok: boolean; id: string; tags: { name: string }[] }
        expect(firstBody.id).toBe(id)
        expect(firstBody.tags.map((t) => t.name)).toEqual(['UI'])
        const replay = await h.app.request(`${ORIGIN}/api/projects/${pid}/devtasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'offline task', tags: ['UI'], id }) })
        expect(replay.status).toBe(200)
        const replayBody = (await replay.json()) as { ok: boolean; id: string; tags: { name: string }[] }
        expect(replayBody.id).toBe(id)
        expect(replayBody.tags.map((t) => t.name)).toEqual(['UI']) // the SAME body shape — the live tag set
        // the replay must answer the ORIGINAL create's success even when the sprint gate would now fail
        const other = await makeUser(h.db)
        const otherProject = await seedProject(h.db, other)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO dev_tasks (id, project_id, title, status, priority, created_at, updated_at) VALUES (?, ?, 'theirs', 'idea', 'low', ?, ?)", [foreignId, otherProject, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/projects/${pid}/devtasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/sadhana/tasks/:id/notes — replay 200 same body (id, text, ts); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'offline note', id }) })
        expect(first.status).toBe(201)
        const firstBody = (await first.json()) as { ok: boolean; id: string; text: string; ts: string }
        expect(firstBody.id).toBe(id)
        const replay = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'offline note', id }) })
        expect(replay.status).toBe(200)
        const replayBody = (await replay.json()) as { ok: boolean; id: string; text: string; ts: string }
        expect(replayBody.id).toBe(id)
        expect(replayBody.text).toBe(firstBody.text)
        expect(replayBody.ts).toBe(firstBody.ts) // the ORIGINAL row's created_at — same body
        const other = await makeUser(h.db)
        const otherTask = await seedSadhanaTask(h.db, other)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO sadhana_updates (id, task_id, text, created_at) VALUES (?, ?, 'theirs', ?)", [foreignId, otherTask, PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/sadhana/tasks/:id/updates — replay 200 same body; foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/updates`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'offline entry', id }) })
        expect(first.status).toBe(200) // the route's ORIGINAL fresh status (byte-identical when absent)
        const replay = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/updates`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'offline entry', id }) })
        expect(replay.status).toBe(200)
        expect(((await replay.json()) as { ok: boolean }).ok).toBe(true)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_updates WHERE task_id = ?', [tid]))[0].n).toBe(1)
        const other = await makeUser(h.db)
        const otherTask = await seedSadhanaTask(h.db, other)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO sadhana_updates (id, task_id, text, created_at) VALUES (?, ?, 'theirs', ?)", [foreignId, otherTask, PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/updates`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/vault/notes — replay 200 same body (the note row); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'offline note', content: 'body', id }) })
        expect(first.status).toBe(201)
        const firstBody = (await first.json()) as { ok: boolean; note: { id: string; title: string } }
        expect(firstBody.note.id).toBe(id)
        const replay = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'offline note', content: 'body', id }) })
        expect(replay.status).toBe(200)
        const replayBody = (await replay.json()) as { ok: boolean; note: { id: string; title: string } }
        expect(replayBody.note.id).toBe(id)
        expect(replayBody.note.title).toBe(firstBody.note.title)
        const other = await makeUser(h.db)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO vault_notes (id, user_id, title, content, created_at, updated_at) VALUES (?, ?, 'theirs', 'x', ?, ?)", [foreignId, other, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/vault/folders — replay 200 same body (the folder row); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/vault/folders`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline folder', id }) })
        expect(first.status).toBe(201)
        const firstBody = (await first.json()) as { ok: boolean; folder: { id: string; name: string } }
        expect(firstBody.folder.id).toBe(id)
        const replay = await h.app.request(`${ORIGIN}/api/vault/folders`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline folder', id }) })
        expect(replay.status).toBe(200)
        const replayBody = (await replay.json()) as { ok: boolean; folder: { id: string; name: string } }
        expect(replayBody.folder.id).toBe(id)
        expect(replayBody.folder.name).toBe(firstBody.folder.name)
        const other = await makeUser(h.db)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO note_folders (id, user_id, name, sort_order, created_at, updated_at) VALUES (?, ?, 'theirs', 0, ?, ?)", [foreignId, other, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/vault/folders`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/projects/sparks/folders — replay 200 same body ({folder}); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/projects/sparks/folders`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline shelf', id }) })
        expect(first.status).toBe(201)
        const firstBody = (await first.json()) as { folder: { id: string; name: string; icon: string | null; n: number } }
        expect(firstBody.folder.id).toBe(id)
        expect(firstBody.folder.n).toBe(0)
        const replay = await h.app.request(`${ORIGIN}/api/projects/sparks/folders`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline shelf', id }) })
        expect(replay.status).toBe(200)
        const replayBody = (await replay.json()) as { folder: { id: string; name: string; icon: string | null; n: number } }
        expect(replayBody.folder.id).toBe(id)
        expect(replayBody.folder.name).toBe(firstBody.folder.name)
        expect(replayBody.folder.n).toBe(0) // same shape: the re-counted spark total
        const other = await makeUser(h.db)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO spark_folders (id, user_id, name, sort_order, created_at) VALUES (?, ?, 'theirs', 0, ?)", [foreignId, other, PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/projects/sparks/folders`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/projects/:id/sprints — replay 200 same body (draft flag re-derived, before the draft gate); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/projects/${pid}/sprints`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline sprint', id }) })
        expect(first.status).toBe(201)
        const firstBody = (await first.json()) as { ok: boolean; id: string; name: string; version: string | null; draft: boolean }
        expect(firstBody.id).toBe(id)
        expect(firstBody.draft).toBe(true)
        // the replay must answer 200 even though the draft it created now exists
        // (the draft_exists gate would 409 a fresh create — the id check runs first)
        const replay = await h.app.request(`${ORIGIN}/api/projects/${pid}/sprints`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline sprint', id }) })
        expect(replay.status).toBe(200)
        const replayBody = (await replay.json()) as { ok: boolean; id: string; name: string; version: string | null; draft: boolean }
        expect(replayBody.id).toBe(id)
        expect(replayBody.name).toBe(firstBody.name)
        expect(replayBody.draft).toBe(true)
        const other = await makeUser(h.db)
        const otherProject = await seedProject(h.db, other)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO sprints (id, project_id, name, started_at, created_at, is_draft) VALUES (?, ?, 'theirs', ?, ?, 1)", [foreignId, otherProject, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/projects/${pid}/sprints`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/projects/:id/strategies — replay 200 same body (before the name gate); foreign id 409', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/projects/${pid}/strategies`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline strategy', id }) })
        expect(first.status).toBe(201)
        expect(((await first.json()) as { id: string }).id).toBe(id)
        // the replay must answer 200 even though the name it took is now taken
        const replay = await h.app.request(`${ORIGIN}/api/projects/${pid}/strategies`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'offline strategy', id }) })
        expect(replay.status).toBe(200)
        expect(((await replay.json()) as { id: string }).id).toBe(id)
        const other = await makeUser(h.db)
        const otherProject = await seedProject(h.db, other)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO strategies (id, project_id, name, status, priority, created_at, updated_at) VALUES (?, ?, 'theirs', 'active', 'low', ?, ?)", [foreignId, otherProject, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/projects/${pid}/strategies`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
      })
    })

    it('POST /api/notes (quick notes) — replay 200 same body; foreign id 409; absent id unchanged', async () => {
      await withHarness(kind, async (h) => {
        const id = crypto.randomUUID()
        const first = await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ kind: 'note', content: 'offline sticky', id }) })
        expect(first.status).toBe(201)
        expect(((await first.json()) as { ok: boolean; id: string }).id).toBe(id)
        const replay = await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ kind: 'note', content: 'offline sticky', id }) })
        expect(replay.status).toBe(200)
        expect(((await replay.json()) as { ok: boolean; id: string }).id).toBe(id)
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM quick_notes WHERE user_id = ?', [h.userId]))[0].n).toBe(1)
        const other = await makeUser(h.db)
        const foreignId = crypto.randomUUID()
        await h.db.execute("INSERT INTO quick_notes (id, user_id, kind, title, content, sort_order, color, created_at, updated_at) VALUES (?, ?, 'note', 'theirs', 'x', 0, 'yellow', ?, ?)", [foreignId, other, PAST(), PAST()])
        const foreign = await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ kind: 'note', content: 'x', id: foreignId }) })
        expect(foreign.status).toBe(409)
        // absent id → two creates, two rows
        await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ kind: 'note', content: 'no id' }) })
        await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ kind: 'note', content: 'no id' }) })
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM quick_notes WHERE user_id = ?', [h.userId]))[0].n).toBe(3)
      })
    })
  })
})

// --- the stamp battery (RECON §6.7 gaps the tombstone file does not already cover) ------------

describe('S05 updated_at stamps — the §8.2.3 fixes, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('gap 1 — POST /api/devtasks/:id/tags stamps the task; the unlink stamps it too', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const pre = await stampOf(h.db, 'dev_tasks', tid)
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}/tags`, { method: 'POST', headers: h.headers, body: JSON.stringify({ name: 'UI' }) })
        expect(res.status).toBe(201)
        const tagId = ((await res.json()) as { id: string }).id
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', tid))).toBeGreaterThan(Date.parse(pre))
        const pre2 = await stampOf(h.db, 'dev_tasks', tid)
        const unlink = await h.app.request(`${ORIGIN}/api/devtasks/${tid}/tags/${tagId}`, { method: 'DELETE', headers: h.headers })
        expect(unlink.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', tid))).toBeGreaterThan(Date.parse(pre2))
      })
    })

    it('gap 1 no-op — an unlink of an absent label stamps nothing (no phantom stamp)', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const pre = await stampOf(h.db, 'dev_tasks', tid)
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}/tags/${crypto.randomUUID()}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(await stampOf(h.db, 'dev_tasks', tid)).toBe(pre) // quiet
      })
    })

    it('gap 2 — PATCH with a CHANGED tag set stamps the task; an unchanged set stays quiet', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        await h.app.request(`${ORIGIN}/api/devtasks/${tid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ tags: ['UI'] }) })
        const afterSet = await stampOf(h.db, 'dev_tasks', tid)
        // re-assert the SAME set → no change → no stamp
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ tags: ['UI'] }) })
        expect(res.status).toBe(200)
        expect(await stampOf(h.db, 'dev_tasks', tid)).toBe(afterSet) // quiet — the set didn't change
        // a changed set stamps
        await h.app.request(`${ORIGIN}/api/devtasks/${tid}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ tags: ['UI', 'Security'] }) })
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', tid))).toBeGreaterThan(Date.parse(afterSet))
      })
    })

    it('gap 3 — dependency add stamps the task; the idempotent re-add stays quiet; the removal stamps', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const blocked = await seedTask(h.db, pid)
        const blocker = await seedTask(h.db, pid)
        const pre = await stampOf(h.db, 'dev_tasks', blocked)
        const add = await h.app.request(`${ORIGIN}/api/devtasks/${blocked}/deps`, { method: 'POST', headers: h.headers, body: JSON.stringify({ blocker_id: blocker }) })
        expect(add.status).toBe(201)
        const afterAdd = await stampOf(h.db, 'dev_tasks', blocked)
        expect(Date.parse(afterAdd)).toBeGreaterThan(Date.parse(pre))
        // idempotent re-add: 200 existing, no stamp
        const readd = await h.app.request(`${ORIGIN}/api/devtasks/${blocked}/deps`, { method: 'POST', headers: h.headers, body: JSON.stringify({ blocker_id: blocker }) })
        expect(((await readd.json()) as { existing: boolean }).existing).toBe(true)
        expect(await stampOf(h.db, 'dev_tasks', blocked)).toBe(afterAdd)
        // removal stamps (the route's task = the blocked one)
        const del = await h.app.request(`${ORIGIN}/api/devtasks/${blocked}/deps/${blocker}`, { method: 'DELETE', headers: h.headers })
        expect(del.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', blocked))).toBeGreaterThan(Date.parse(afterAdd))
      })
    })

    it('gap 4 — sprint delete stamps the unassigned tasks', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const sid = await seedSprintDraft(h.db, pid)
        await h.db.execute('UPDATE dev_tasks SET sprint_id = ? WHERE id = ?', [sid, tid])
        const pre = await stampOf(h.db, 'dev_tasks', tid)
        const res = await h.app.request(`${ORIGIN}/api/sprints/${sid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const task = await h.db.query<{ sprint_id: string | null; updated_at: string }>('SELECT sprint_id, updated_at FROM dev_tasks WHERE id = ?', [tid])
        expect(task[0].sprint_id).toBeNull()
        expect(Date.parse(task[0].updated_at)).toBeGreaterThan(Date.parse(pre))
      })
    })

    it('gap 5 — category delete stamps the null-assigned tasks', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const catId = await seedCategory(h.db, h.userId)
        await h.db.execute('UPDATE dev_tasks SET category_id = ? WHERE id = ?', [catId, tid])
        const pre = await stampOf(h.db, 'dev_tasks', tid)
        const res = await h.app.request(`${ORIGIN}/api/categories/${catId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const task = await h.db.query<{ category_id: string | null; updated_at: string }>('SELECT category_id, updated_at FROM dev_tasks WHERE id = ?', [tid])
        expect(task[0].category_id).toBeNull()
        expect(Date.parse(task[0].updated_at)).toBeGreaterThan(Date.parse(pre))
      })
    })

    it('gap 6 — journal create, edit and delete all stamp the parent task', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const pre = await stampOf(h.db, 'sadhana_tasks', tid)
        const created = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/notes`, { method: 'POST', headers: h.headers, body: JSON.stringify({ text: 'first' }) })
        expect(created.status).toBe(201)
        const noteId = ((await created.json()) as { id: string }).id
        const afterCreate = await stampOf(h.db, 'sadhana_tasks', tid)
        expect(Date.parse(afterCreate)).toBeGreaterThan(Date.parse(pre))
        const patched = await h.app.request(`${ORIGIN}/api/sadhana/updates/${noteId}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ text: 'edited' }) })
        expect(patched.status).toBe(200)
        const afterEdit = await stampOf(h.db, 'sadhana_tasks', tid)
        expect(Date.parse(afterEdit)).toBeGreaterThan(Date.parse(afterCreate))
        const removed = await h.app.request(`${ORIGIN}/api/sadhana/updates/${noteId}`, { method: 'DELETE', headers: h.headers })
        expect(removed.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'sadhana_tasks', tid))).toBeGreaterThan(Date.parse(afterEdit))
      })
    })

    it('gap 11 — tag merge stamps every affected task; the force-delete cascade does too', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const t1 = await seedTask(h.db, pid)
        const t2 = await seedTask(h.db, pid)
        const dst = await seedTag(h.db, h.userId, 'Keep')
        const src = await seedTag(h.db, h.userId, 'Gone')
        await linkTag(h.db, t1, src)
        await linkTag(h.db, t2, src)
        const pre1 = await stampOf(h.db, 'dev_tasks', t1)
        const pre2 = await stampOf(h.db, 'dev_tasks', t2)
        const res = await h.app.request(`${ORIGIN}/api/tags/${src}/merge`, { method: 'POST', headers: h.headers, body: JSON.stringify({ into: dst }) })
        expect(res.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', t1))).toBeGreaterThan(Date.parse(pre1))
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', t2))).toBeGreaterThan(Date.parse(pre2))
        // force-delete a used tag: every task that carried it is stamped
        const used = await seedTag(h.db, h.userId, 'Used')
        await linkTag(h.db, t1, used)
        await h.db.execute('UPDATE tags SET usage_count = 1 WHERE id = ?', [used])
        const pre3 = await stampOf(h.db, 'dev_tasks', t1)
        const force = await h.app.request(`${ORIGIN}/api/tags/${used}?force=1`, { method: 'DELETE', headers: h.headers })
        expect(force.status).toBe(200)
        expect(Date.parse(await stampOf(h.db, 'dev_tasks', t1))).toBeGreaterThan(Date.parse(pre3))
      })
    })
  })
})
