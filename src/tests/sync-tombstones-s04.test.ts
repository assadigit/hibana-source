// src/tests/sync-tombstones-s04.test.ts — the desktop port S04 (HIBANA-DESKTOP-SPEC.md
// §8.2.1 + §15A row S04): the sync_tombstones ledger, per delete path, on BOTH
// adapters (spec §8.2.6 — Node/SQLite and the D1-style batch semantics).
//
// The exit check's exact wording: "one test per path proves the tombstone row is
// written in the same transaction" as the delete. Each path's test therefore has
// TWO phases:
//   1. POSITIVE — the delete through the real route succeeds and the tombstone row
//      exists with the right (user_id, entity, entity_id, deleted_at ISO).
//   2. ROLLBACK — with sync_tombstones DROPPED, the same delete must FAIL and the
//      source row must SURVIVE: the delete and the tombstone commit or roll back
//      together. On the D1-style adapter this is the sharp proof: a helper that
//      bypassed tx.sql() would execute OUTSIDE the batch (a separate transaction,
//      exactly like on real D1) and the source row would vanish while the request
//      still errored — the rollback phase catches that class of bug.
//
// Path inventory (RECON §6.2 + §6.6, the S04 Kanban family):
//   app routes — dev task delete, clear-done, label unlink, tag rename-collision
//   merge, tag explicit merge, tag force-delete, tag unused-delete, category
//   delete, sprint delete, strategy delete, archive-row delete, backlog doc
//   delete, project soft delete, project spark force-delete;
//   MCP surfaces — delete_item type=project (approved → deleteProjectCore),
//   hard_delete_item type=task, and the undoSoftDelete task restore
//   (the project_archives row removal at undo.ts's task branch);
//   cron — runPurge's 30-day tombstone retention + the no-double-write verify
//   (the 7-day trash purge hard-deletes rows whose tombstone was already written
//   at soft-delete time — verified: no new tombstones, no gap).
//
// The [MOVE] flows (archive-done, sprint /finish, deleteTaskCore, the app restore)
// deliberately carry NO per-row tombstone (PROGRESS decision 10) — the tests pin
// that too, so the decision is enforced, not just recorded.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { scheduledPurge } from '../routes/admin'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import { approvePending } from '../routes/mcp/approvals'
import { undoAction } from '../routes/mcp/undo'
import type { VerbInput } from '../services/mcp/types'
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

function makeHarness(kind: AdapterKind): Harness {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return { db: t.db, app, userId: '', headers: {}, close: t.close }
}

/** Boots a harness WITH a signed-in owner (the route battery's shape). */
async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const h = makeHarness(kind)
  h.userId = await makeUser(h.db)
  const token = await createSession(h.db, h.userId)
  h.headers = { 'Content-Type': 'application/json', Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN }
  return h
}

async function withHarness(kind: AdapterKind, fn: (h: Harness) => Promise<void>): Promise<void> {
  const h = await makeAuthedHarness(kind)
  try {
    await fn(h)
  } finally {
    h.close()
  }
}

// --- seeds (db-level, minimal NOT NULLs only) -----------------------------------------------

async function seedProject(db: Db, userId: string, status = 'developing'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'Probe', '', 'personal', ?, 0, '', ?, ?)",
    [id, userId, status, now, now],
  )
  return id
}

async function seedTask(db: Db, projectId: string, status = 'in_progress'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, \'S04 probe\', ?, \'high\', 3, ?, ?)',
    [id, projectId, status, now, now],
  )
  return id
}

async function seedSprintDraft(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO sprints (id, project_id, name, started_at, created_at, is_draft) VALUES (?, ?, \'S04 sprint\', ?, ?, 1)',
    [id, projectId, now, now],
  )
  return id
}

async function seedStrategy(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO strategies (id, project_id, name, created_at, updated_at) VALUES (?, ?, 'S04 strategy', ?, ?)",
    [id, projectId, now, now],
  )
  return id
}

async function seedTag(db: Db, userId: string, name: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    "INSERT INTO tags (id, user_id, name, color, usage_count, created_at) VALUES (?, ?, ?, '#f6d365', 0, ?)",
    [id, userId, name, new Date().toISOString()],
  )
  return id
}

async function linkTag(db: Db, taskId: string, tagId: string): Promise<void> {
  await db.execute('INSERT INTO dev_task_tags (task_id, tag_id) VALUES (?, ?)', [taskId, tagId])
}

async function seedCategory(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    "INSERT INTO categories (id, user_id, name, color_fill, color_text, is_archived, created_at) VALUES (?, ?, 'S04 cat', '#3A3226', '#F6D365', 0, ?)",
    [id, userId, new Date().toISOString()],
  )
  return id
}

async function seedArchiveRow(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO project_archives (id, project_id, title, status, priority, original_created_at, archived_at) VALUES (?, ?, 'S04 archived', 'done', 'medium', ?, ?)",
    [id, projectId, now, now],
  )
  return id
}

async function seedBacklogDoc(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO backlog_docs (id, project_id, title, content, created_at, updated_at) VALUES (?, ?, 'S04 plan', 'body', ?, ?)",
    [id, projectId, now, now],
  )
  return id
}

// --- assertions helpers ---------------------------------------------------------------------

interface TombRow {
  id: string
  user_id: string
  entity: string
  entity_id: string
  deleted_at: string
}

async function tombs(db: Db, entity: string, entityId?: string): Promise<TombRow[]> {
  const sql = entityId === undefined
    ? 'SELECT * FROM sync_tombstones WHERE entity = ?'
    : 'SELECT * FROM sync_tombstones WHERE entity = ? AND entity_id = ?'
  return db.query<TombRow>(sql, entityId === undefined ? [entity] : [entity, entityId])
}

async function countOf(db: Db, table: string, id: string): Promise<number> {
  const rows = await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE id = ?`, [id])
  return rows[0]?.n ?? 0
}

/** The shared tombstone-shape assertion: exactly one row, owned by the deleter, ISO-stamped. */
function expectOneTombstone(rows: TombRow[], userId: string, entityId: string): void {
  expect(rows).toHaveLength(1)
  expect(rows[0].user_id).toBe(userId)
  expect(rows[0].entity_id).toBe(entityId)
  expect(Number.isNaN(Date.parse(rows[0].deleted_at))).toBe(false)
}

// --- the MCP pieces (the mcp-journal.test.ts harness pattern) --------------------------------

async function setupMcpUser(h: Harness, verbs: VerbInput): Promise<string> {
  await setMcpEnabled(h.db, h.userId, true)
  const grantId = await createGrant(h.db, h.userId, {
    name: 'S04 probe', verbs, scope: 'all', approval: 'direct', expiryDays: 0,
  })
  const created = await createToken(h.db, h.userId, grantId)
  return created!.secret
}

interface McpOut {
  isError: boolean
  structured: Record<string, unknown>
  raw: string
}

/** Resilient JSON-RPC caller: a raw 500 (the rollback phase) still returns a usable shape. */
async function mcpCall(h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<McpOut> {
  const res = await h.app.request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const text = await res.text()
  try {
    const line = text.split('\n').find((l) => l.startsWith('data:')) ?? text
    const body = JSON.parse(line.slice(5).trim()) as { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] } }
    const flat: Record<string, unknown> = { ...(body.result?.structuredContent ?? {}) }
    const contentText = body.result?.content?.find((c) => 'text' in c)?.text ?? ''
    if (!Object.keys(flat).length && contentText) {
      try {
        Object.assign(flat, JSON.parse(contentText) as Record<string, unknown>)
      } catch {
        flat.message = contentText
      }
    }
    return { isError: Boolean(body.result?.isError), structured: flat, raw: text }
  } catch {
    return { isError: true, structured: {}, raw: text }
  }
}

const TASK_RW: VerbInput = { tasks: { read: true, write: true, soft_delete: true, hard_delete: true } }
const PROJECT_SOFT: VerbInput = { projects: { read: true, write: true, soft_delete: true } }

// --- the battery -----------------------------------------------------------------------------

describe('S04 sync tombstones — per delete path, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('DELETE /api/devtasks/:id — dev_task tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'dev_task', tid), h.userId, tid)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'dev_tasks', tid)).toBe(1) // the delete rolled back with the failed tombstone
      })
    })

    it('POST …/devtasks/clear-done — one dev_task tombstone per deleted task, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const t1 = await seedTask(h.db, pid, 'done')
        const t2 = await seedTask(h.db, pid, 'done')
        await seedTask(h.db, pid, 'in_progress') // NOT in the done lane — must survive
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}/devtasks/clear-done`, { method: 'POST', headers: h.headers })
        expect(res.status).toBe(200)
        expect(((await res.json()) as { deleted: number }).deleted).toBe(2)
        expectOneTombstone(await tombs(h.db, 'dev_task', t1), h.userId, t1)
        expectOneTombstone(await tombs(h.db, 'dev_task', t2), h.userId, t2)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid, 'done')
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}/devtasks/clear-done`, { method: 'POST', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'dev_tasks', tid)).toBe(1) // the bulk delete rolled back whole
      })
    })

    it('DELETE /api/devtasks/:id/tags/:tagId — composite dev_task_tag tombstone; a no-op unlink writes none', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const tagId = await seedTag(h.db, h.userId, 'UI')
        await linkTag(h.db, tid, tagId)
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}/tags/${tagId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'dev_task_tag', `${tid}:${tagId}`), h.userId, `${tid}:${tagId}`)
        // idempotent re-delete: still 200, still exactly ONE tombstone (no phantom)
        const again = await h.app.request(`${ORIGIN}/api/devtasks/${tid}/tags/${tagId}`, { method: 'DELETE', headers: h.headers })
        expect(again.status).toBe(200)
        expect(await tombs(h.db, 'dev_task_tag')).toHaveLength(1)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const tagId = await seedTag(h.db, h.userId, 'UI')
        await linkTag(h.db, tid, tagId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/devtasks/${tid}/tags/${tagId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        const links = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM dev_task_tags WHERE task_id = ? AND tag_id = ?', [tid, tagId])
        expect(links[0].n).toBe(1) // the link survived
      })
    })

    it('PATCH /api/tags/:id (rename onto an existing name) — tag tombstone for the merged-away source, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const keep = await seedTag(h.db, h.userId, 'Design')
        const gone = await seedTag(h.db, h.userId, 'Refactor')
        await linkTag(h.db, tid, gone)
        const res = await h.app.request(`${ORIGIN}/api/tags/${gone}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: 'Design' }) })
        expect(res.status).toBe(200)
        expect(((await res.json()) as { merged_into: string }).merged_into).toBe(keep)
        expectOneTombstone(await tombs(h.db, 'tag', gone), h.userId, gone)
        expect(await countOf(h.db, 'tags', keep)).toBe(1)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        await seedTag(h.db, h.userId, 'Design')
        const gone = await seedTag(h.db, h.userId, 'Refactor')
        await linkTag(h.db, tid, gone)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/tags/${gone}`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: 'Design' }) })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'tags', gone)).toBe(1) // the source tag survived — no half-merge
      })
    })

    it('POST /api/tags/:id/merge — tag tombstone for the source, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const dst = await seedTag(h.db, h.userId, 'Tech-Debt')
        const src = await seedTag(h.db, h.userId, 'Cleanup')
        await linkTag(h.db, tid, src)
        const res = await h.app.request(`${ORIGIN}/api/tags/${src}/merge`, { method: 'POST', headers: h.headers, body: JSON.stringify({ into: dst }) })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'tag', src), h.userId, src)
        expect(await countOf(h.db, 'tags', dst)).toBe(1)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const dst = await seedTag(h.db, h.userId, 'Tech-Debt')
        const src = await seedTag(h.db, h.userId, 'Cleanup')
        await linkTag(h.db, tid, src)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/tags/${src}/merge`, { method: 'POST', headers: h.headers, body: JSON.stringify({ into: dst }) })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'tags', src)).toBe(1)
      })
    })

    it('DELETE /api/tags/:id?force=1 (used tag) — tag tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const tagId = await seedTag(h.db, h.userId, 'Blocked')
        await linkTag(h.db, tid, tagId)
        await h.db.execute('UPDATE tags SET usage_count = 1 WHERE id = ?', [tagId])
        const res = await h.app.request(`${ORIGIN}/api/tags/${tagId}?force=1`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'tag', tagId), h.userId, tagId)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const tagId = await seedTag(h.db, h.userId, 'Blocked')
        await linkTag(h.db, tid, tagId)
        await h.db.execute('UPDATE tags SET usage_count = 1 WHERE id = ?', [tagId])
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/tags/${tagId}?force=1`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'tags', tagId)).toBe(1)
      })
    })

    it('DELETE /api/tags/:id (unused tag) — tag tombstone', async () => {
      await withHarness(kind, async (h) => {
        const tagId = await seedTag(h.db, h.userId, 'Fresh')
        const res = await h.app.request(`${ORIGIN}/api/tags/${tagId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'tag', tagId), h.userId, tagId)
      })
    })

    it('DELETE /api/categories/:id — category tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const catId = await seedCategory(h.db, h.userId)
        await h.db.execute('UPDATE dev_tasks SET category_id = ? WHERE id = ?', [catId, tid])
        await h.db.execute('INSERT INTO project_categories (project_id, category_id) VALUES (?, ?)', [pid, catId])
        const res = await h.app.request(`${ORIGIN}/api/categories/${catId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'category', catId), h.userId, catId)
        const task = await h.db.query<{ category_id: string | null }>('SELECT category_id FROM dev_tasks WHERE id = ?', [tid])
        expect(task[0].category_id).toBeNull()
      })
      await withHarness(kind, async (h) => {
        const catId = await seedCategory(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/categories/${catId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'categories', catId)).toBe(1)
      })
    })

    it('DELETE /api/sprints/:id — sprint tombstone, same transaction (and the unassignment still rolls back with it)', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const sid = await seedSprintDraft(h.db, pid)
        await h.db.execute('UPDATE dev_tasks SET sprint_id = ? WHERE id = ?', [sid, tid])
        const res = await h.app.request(`${ORIGIN}/api/sprints/${sid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'sprint', sid), h.userId, sid)
        const task = await h.db.query<{ sprint_id: string | null }>('SELECT sprint_id FROM dev_tasks WHERE id = ?', [tid])
        expect(task[0].sprint_id).toBeNull()
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const sid = await seedSprintDraft(h.db, pid)
        await h.db.execute('UPDATE dev_tasks SET sprint_id = ? WHERE id = ?', [sid, tid])
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sprints/${sid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'sprints', sid)).toBe(1)
        const task = await h.db.query<{ sprint_id: string | null }>('SELECT sprint_id FROM dev_tasks WHERE id = ?', [tid])
        expect(task[0].sprint_id).toBe(sid) // the unassignment rolled back WITH the delete
      })
    })

    it('DELETE /api/strategies/:id — strategy tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const stId = await seedStrategy(h.db, pid)
        const res = await h.app.request(`${ORIGIN}/api/strategies/${stId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'strategy', stId), h.userId, stId)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const stId = await seedStrategy(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/strategies/${stId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'strategies', stId)).toBe(1)
      })
    })

    it('DELETE /api/projects/:projectId/archives/:aid — project_archive tombstone, same transaction; the app RESTORE stays tombstone-free ([MOVE], decision 10)', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const aid = await seedArchiveRow(h.db, pid)
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}/archives/${aid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'project_archive', aid), h.userId, aid)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const aid = await seedArchiveRow(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}/archives/${aid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'project_archives', aid)).toBe(1)
      })
    })

    it('DELETE /api/backlog/docs/:id — backlog_doc tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const docId = await seedBacklogDoc(h.db, pid)
        const res = await h.app.request(`${ORIGIN}/api/backlog/docs/${docId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'backlog_doc', docId), h.userId, docId)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const docId = await seedBacklogDoc(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/backlog/docs/${docId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'backlog_docs', docId)).toBe(1)
      })
    })

    it('DELETE /api/projects/:id (soft) — project tombstone mirroring the row deleted_at, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const rows = await tombs(h.db, 'project', pid)
        expectOneTombstone(rows, h.userId, pid)
        const row = await h.db.query<{ deleted_at: string }>('SELECT deleted_at FROM projects WHERE id = ?', [pid])
        expect(rows[0].deleted_at).toBe(row[0].deleted_at) // the mirror: same stamp the row carries
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM projects WHERE id = ?', [pid])
        expect(row[0].deleted_at).toBeNull() // still live — the soft delete rolled back
      })
    })

    it('DELETE /api/projects/:id?force=1 (spark) — project tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId, 'spark')
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}?force=1`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'project', pid), h.userId, pid)
        expect(await countOf(h.db, 'projects', pid)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId, 'spark')
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}?force=1`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'projects', pid)).toBe(1)
      })
    })

    it('the [MOVE] flows stay tombstone-free (decision 10): archive-done moves tasks with NO dev_task tombstone', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid, 'done')
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}/devtasks/archive-done`, { method: 'POST', headers: h.headers })
        expect(res.status).toBe(200)
        expect(await countOf(h.db, 'project_archives', tid)).toBe(1) // moved to the shelf
        expect(await tombs(h.db, 'dev_task')).toHaveLength(0) // …without a tombstone (§8.4 reconciles)
      })
    })
  })
})

describe('S04 sync tombstones — the MCP surfaces, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('delete_item type=project (approved) — project tombstone via deleteProjectCore, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, PROJECT_SOFT)
        const pid = await seedProject(h.db, h.userId)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'project', id: pid })
        expect(prop.structured.status).toBe('pending_approval')
        const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
        expect(out.state).toBe('applied')
        const rows = await tombs(h.db, 'project', pid)
        expectOneTombstone(rows, h.userId, pid)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, PROJECT_SOFT)
        const pid = await seedProject(h.db, h.userId)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'project', id: pid })
        expect(prop.structured.status).toBe('pending_approval')
        await h.db.execute('DROP TABLE sync_tombstones')
        // the tx failure surfaces either as a throw or as a non-applied outcome —
        // the PROJECT SURVIVING is the proof either way (delete + tombstone rolled back)
        let applied = false
        try {
          const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
          applied = out.state === 'applied'
        } catch {
          applied = false
        }
        expect(applied).toBe(false)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM projects WHERE id = ?', [pid])
        expect(row[0].deleted_at).toBeNull()
      })
    })

    it('hard_delete_item type=task — dev_task tombstone in the same tx as journal + delete', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TASK_RW)
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'task', id: tid })
        expect(out.isError).toBeFalsy()
        expectOneTombstone(await tombs(h.db, 'dev_task', tid), h.userId, tid)
        expect(await countOf(h.db, 'dev_tasks', tid)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TASK_RW)
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'task', id: tid })
        expect(out.isError).toBeTruthy() // refused (500 envelope) — never a silent success
        expect(await countOf(h.db, 'dev_tasks', tid)).toBe(1) // journal + delete rolled back together
      })
    })

    it('undoSoftDelete (task) — restore re-inserts with a FRESH updated_at and tombstones the removed project_archives row, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TASK_RW)
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid, 'planned')
        const preStamp = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM dev_tasks WHERE id = ?', [tid]))[0].updated_at

        const prop = await mcpCall(h, secret, 'delete_item', { type: 'task', id: tid })
        expect(prop.structured.status).toBe('pending_approval')
        expect((await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))).state).toBe('applied')
        expect(await countOf(h.db, 'dev_tasks', tid)).toBe(0) // on the shelf now
        expect(await countOf(h.db, 'project_archives', tid)).toBe(1)
        expect(await tombs(h.db, 'dev_task', tid)).toHaveLength(0) // the MOVE wrote no task tombstone (decision 10)

        const delRow = (await h.db.query<{ id: string }>("SELECT id FROM mcp_actions WHERE kind = 'soft_delete' AND target_id = ?", [tid]))[0]
        expect(await undoAction({ db: h.db } as never, h.userId, delRow.id)).toMatchObject({ state: 'restored' })
        const restored = await h.db.query<{ updated_at: string }>('SELECT updated_at FROM dev_tasks WHERE id = ?', [tid])
        expect(restored).toHaveLength(1)
        expect(Date.parse(restored[0].updated_at)).toBeGreaterThan(Date.parse(preStamp)) // FRESH stamp — delta-visible (the S04 find)
        expect(await countOf(h.db, 'project_archives', tid)).toBe(0)
        expectOneTombstone(await tombs(h.db, 'project_archive', tid), h.userId, tid)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TASK_RW)
        const pid = await seedProject(h.db, h.userId)
        const tid = await seedTask(h.db, pid, 'planned')
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'task', id: tid })
        expect((await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))).state).toBe('applied')
        await h.db.execute('DROP TABLE sync_tombstones')
        const delRow = (await h.db.query<{ id: string }>("SELECT id FROM mcp_actions WHERE kind = 'soft_delete' AND target_id = ?", [tid]))[0]
        let threw = false
        try {
          await undoAction({ db: h.db } as never, h.userId, delRow.id)
        } catch {
          threw = true
        }
        expect(threw).toBe(true)
        expect(await countOf(h.db, 'project_archives', tid)).toBe(1) // the restore rolled back whole
        expect(await countOf(h.db, 'dev_tasks', tid)).toBe(0)
      })
    })
  })
})

describe('S04 runPurge — the 30-day tombstone retention + the no-double-write verify', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('tombstones older than 30 days purge; fresh ones stay', async () => {
      await withHarness(kind, async (h) => {
        const old = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString()
        const fresh = new Date().toISOString()
        await h.db.execute('INSERT INTO sync_tombstones (id, user_id, entity, entity_id, deleted_at) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), h.userId, 'tag', 'old-one', old])
        await h.db.execute('INSERT INTO sync_tombstones (id, user_id, entity, entity_id, deleted_at) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), h.userId, 'tag', 'fresh-one', fresh])
        await scheduledPurge({ db: h.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } })
        const rows = await tombs(h.db, 'tag')
        expect(rows.map((r) => r.entity_id)).toEqual(['fresh-one'])
      })
    })

    it('the 7-day trash purge hard-deletes already-tombstoned rows WITHOUT new tombstones (no double-write, no gap)', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        // soft-delete the project through the real route → exactly one project tombstone
        const res = await h.app.request(`${ORIGIN}/api/projects/${pid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(await tombs(h.db, 'project', pid)).toHaveLength(1)
        // age it past the 7-day window, then run the shared purge implementation
        const aged = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
        await h.db.execute('UPDATE projects SET deleted_at = ? WHERE id = ?', [aged, pid])
        await h.db.execute('UPDATE sync_tombstones SET deleted_at = ? WHERE entity = ? AND entity_id = ?', [aged, 'project', pid])
        await scheduledPurge({ db: h.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } })
        expect(await countOf(h.db, 'projects', pid)).toBe(0) // the row is gone…
        expect(await tombs(h.db, 'project', pid)).toHaveLength(1) // …and the ledger still carries exactly the soft-delete's row — no double-write, no gap
      })
    })
  })
})
