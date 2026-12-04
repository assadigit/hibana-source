// src/tests/sync-tombstones-s05.test.ts — the desktop port S05 (HIBANA-DESKTOP-SPEC.md
// §8.2.1 + §15A row S05): the To-do/Notes/Ideas tombstone ledger, per delete path,
// on BOTH adapters (spec §8.2.6 — Node/SQLite and the D1-style batch semantics),
// plus the §8.2.3-item-3 per-user quadrant state marker (migration 0075).
//
// The exit check's exact wording: "one tombstone test per new path on BOTH adapters
// (the S04 pattern)". Each path's test has TWO phases:
//   1. POSITIVE — the delete through the real route succeeds and the tombstone row
//      exists with the right (user_id, entity, entity_id, deleted_at ISO).
//      Soft deletes mirror the row's own deleted_at stamp (the single mechanism).
//   2. ROLLBACK — with sync_tombstones DROPPED, the same delete must FAIL and the
//      source row must SURVIVE: the delete and the tombstone commit or roll back
//      together. On the D1-style adapter this is the sharp proof: a helper that
//      bypassed tx.sql() would execute OUTSIDE the batch (a separate transaction,
//      exactly like on real D1) and the source row would vanish while the request
//      still errored — the rollback phase catches that class of bug.
//
// Path inventory (RECON §6.3–§6.6 + the S04 deferrals, the S05 families):
//   To-do — sadhana soft delete, hard delete (satellites ride), archive purge,
//   recur-history clear (per-row belt-and-braces + the task stamp), journal note
//   delete, journal entry delete, quadrant restore-default;
//   Notes — quick-note soft delete (the shared deleteStickyCore), the move path's
//   soft-delete arm, vault soft delete, vault purge, note-folder subtree delete;
//   Ideas — spark-folder delete (sweep stamped);
//   Screenshots — the S04 decision-19 deferral: mass purge + single delete;
//   MCP — delete_item todo/note (approved soft cores), hard_delete_item
//   todo/note/sticky, the undo of an agent-created spark/note folder;
//   Marker — the quadrant rename/reorder/restore-default stamps (0075), rollback
//   included (the marker and the state change ride the same tx);
//   Cron — the no-double-write verify extended to the S05 families (a quick note's
//   soft-delete tombstone is the only one; the 7-day purge adds none).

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

async function seedSadhanaTask(db: Db, userId: string, over: Partial<{ deleted_at: string | null; cleared_at: string | null }> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date(Date.now() - 3600_000).toISOString() // back-dated: any route stamp is strictly greater
  await db.execute(
    `INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, due_date, done, deleted_at, cleared_at, recurring, recur_type, recur_config, recur_last, position, created_at, updated_at)
     VALUES (?, ?, 1, 'S05 todo', '', NULL, 0, ?, ?, 0, NULL, '', NULL, 0, ?, ?)`,
    [id, userId, over.deleted_at ?? null, over.cleared_at ?? null, now, now],
  )
  return id
}

async function seedSadhanaUpdate(db: Db, taskId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute('INSERT INTO sadhana_updates (id, task_id, text, created_at) VALUES (?, ?, ?, ?)', [id, taskId, 'S05 entry', new Date().toISOString()])
  return id
}

async function seedRecurHistory(db: Db, taskId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute('INSERT INTO sadhana_recur_history (id, task_id, completed_on, created_at) VALUES (?, ?, ?, ?)', [id, taskId, '2026-12-01', new Date().toISOString()])
  return id
}

async function seedQuadrantName(db: Db, userId: string, q: number): Promise<void> {
  await db.execute('INSERT INTO sadhana_quadrant_names (user_id, quadrant, name, subtitle, icon_id, accent_color) VALUES (?, ?, ?, NULL, NULL, NULL)', [userId, q, `Custom ${q}`])
}

async function seedQuickNote(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date(Date.now() - 3600_000).toISOString() // back-dated: any route stamp is strictly greater
  await db.execute(
    "INSERT INTO quick_notes (id, user_id, kind, title, content, sort_order, color, created_at, updated_at) VALUES (?, ?, 'note', 'S05 sticky', 'text', 0, 'yellow', ?, ?)",
    [id, userId, now, now],
  )
  return id
}

async function seedNoteFolder(db: Db, userId: string, parentId: string | null, name: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute('INSERT INTO note_folders (id, user_id, parent_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)', [id, userId, parentId, name, now, now])
  return id
}

async function seedVaultNote(db: Db, userId: string, folderId: string | null, over: Partial<{ deleted_at: string | null }> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date(Date.now() - 3600_000).toISOString() // back-dated: any route stamp is strictly greater
  await db.execute(
    'INSERT INTO vault_notes (id, user_id, folder_id, title, content, tags, starred, deleted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
    [id, userId, folderId, 'S05 note', 'body', '', over.deleted_at ?? null, now, now],
  )
  return id
}

async function seedSparkFolder(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute('INSERT INTO spark_folders (id, user_id, name, sort_order, created_at) VALUES (?, ?, ?, 0, ?)', [id, userId, 'S05 spark folder', new Date().toISOString()])
  return id
}

async function seedProject(db: Db, userId: string, status = 'developing', folderId: string | null = null): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date(Date.now() - 3600_000).toISOString() // back-dated: any route stamp is strictly greater
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, folder_id, created_at, updated_at) VALUES (?, ?, 'S05 probe', '', 'personal', ?, 0, '', ?, ?, ?)",
    [id, userId, status, folderId, now, now],
  )
  return id
}

async function seedScreenshot(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    'INSERT INTO screenshots (id, project_id, github_path, mime_type, caption, resolved, task_id, bytes, filename, created_at) VALUES (?, ?, ?, ?, ?, 0, NULL, 8, ?, ?)',
    [id, projectId, '', 'image/png', '', 'probe.png', new Date().toISOString()],
  )
  return id
}

/** A journal row an agent's folder-create would have left (undoCreate's input). */
async function seedFolderCreateAction(db: Db, userId: string, area: 'ideas' | 'notes', folderId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    `INSERT INTO mcp_actions (id, user_id, actor_type, actor_label, tool, kind, area, target_type, target_id, project_id, before_json, after_json, after_version, summary, undo_state, created_at, undo_expires_at)
     VALUES (?, ?, 'agent', 'S05 probe', 'create_folder', 'create', ?, 'folder', ?, NULL, NULL, ?, NULL, 'S05 folder create', 'open', ?, ?)`,
    [id, userId, area, folderId, JSON.stringify({ id: folderId }), new Date().toISOString(), new Date(Date.now() + 3600_000).toISOString()],
  )
  return id
}

// --- assertion helpers ---------------------------------------------------------------------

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

function expectOneTombstone(rows: TombRow[], userId: string, entityId: string): void {
  expect(rows).toHaveLength(1)
  expect(rows[0].user_id).toBe(userId)
  expect(rows[0].entity_id).toBe(entityId)
  expect(Number.isNaN(Date.parse(rows[0].deleted_at))).toBe(false)
}

interface MarkerRow {
  user_id: string
  marker: string
  updated_at: string
}

async function markers(db: Db, userId: string): Promise<MarkerRow[]> {
  return db.query<MarkerRow>("SELECT * FROM sync_state_markers WHERE user_id = ? AND marker = 'sadhana_quadrants'", [userId])
}

// --- the MCP pieces (the mcp-journal.test.ts harness pattern) --------------------------------

async function setupMcpUser(h: Harness, verbs: VerbInput): Promise<string> {
  await setMcpEnabled(h.db, h.userId, true)
  const grantId = await createGrant(h.db, h.userId, {
    name: 'S05 probe', verbs, scope: 'all', approval: 'direct', expiryDays: 0,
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

const TODO_SOFT: VerbInput = { todo: { read: true, write: true, soft_delete: true, hard_delete: true } }
const NOTE_SOFT: VerbInput = { notes: { read: true, write: true, soft_delete: true, hard_delete: true } }
const STICKY_SOFT: VerbInput = { sticky: { read: true, write: true, soft_delete: true, hard_delete: true } }

// --- the battery: app routes ----------------------------------------------------------------

describe('S05 sync tombstones — the To-do/Notes/Ideas families, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('DELETE /api/sadhana/tasks/:id — sadhana_task tombstone mirroring deleted_at, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const rows = await tombs(h.db, 'sadhana_task', tid)
        expectOneTombstone(rows, h.userId, tid)
        const row = await h.db.query<{ deleted_at: string }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [tid])
        expect(rows[0].deleted_at).toBe(row[0].deleted_at) // the mirror
      })
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [tid])
        expect(row[0].deleted_at).toBeNull() // still live — the soft delete rolled back
      })
    })

    it('DELETE /api/sadhana/tasks/:id/hard — sadhana_task tombstone, satellites ride, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const noteId = await seedSadhanaUpdate(h.db, tid)
        const histId = await seedRecurHistory(h.db, tid)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/hard`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'sadhana_task', tid), h.userId, tid)
        expect(await countOf(h.db, 'sadhana_updates', noteId)).toBe(0)
        expect(await countOf(h.db, 'sadhana_recur_history', histId)).toBe(0)
        expect(await tombs(h.db, 'sadhana_update')).toHaveLength(0) // the satellites ride the task's row — no per-satellite tombstones
      })
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        await seedSadhanaUpdate(h.db, tid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${tid}/hard`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'sadhana_tasks', tid)).toBe(1) // the task AND its satellites survived
        expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_updates WHERE task_id = ?', [tid]))[0].n).toBe(1)
      })
    })

    it('DELETE /api/sadhana/archive — one sadhana_task tombstone per purged task, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const cleared = new Date().toISOString()
        const t1 = await seedSadhanaTask(h.db, h.userId, { cleared_at: cleared })
        const t2 = await seedSadhanaTask(h.db, h.userId, { cleared_at: cleared })
        const live = await seedSadhanaTask(h.db, h.userId)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/archive`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(((await res.json()) as { purged: number }).purged).toBe(2)
        expectOneTombstone(await tombs(h.db, 'sadhana_task', t1), h.userId, t1)
        expectOneTombstone(await tombs(h.db, 'sadhana_task', t2), h.userId, t2)
        expect(await countOf(h.db, 'sadhana_tasks', live)).toBe(1) // open tasks survive
      })
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId, { cleared_at: new Date().toISOString() })
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/archive`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'sadhana_tasks', tid)).toBe(1) // the purge rolled back whole
      })
    })

    it('DELETE /api/sadhana/recur-history/:taskId — one sadhana_recur_history tombstone per row + the task stamp, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const preStamp = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM sadhana_tasks WHERE id = ?', [tid]))[0].updated_at
        const h1 = await seedRecurHistory(h.db, tid)
        const h2 = await seedRecurHistory(h.db, tid)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/recur-history/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(((await res.json()) as { removed: number }).removed).toBe(2)
        expectOneTombstone(await tombs(h.db, 'sadhana_recur_history', h1), h.userId, h1)
        expectOneTombstone(await tombs(h.db, 'sadhana_recur_history', h2), h.userId, h2)
        const post = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM sadhana_tasks WHERE id = ?', [tid]))[0].updated_at
        expect(Date.parse(post)).toBeGreaterThan(Date.parse(preStamp)) // gap 7: the task is stamped
      })
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const hid = await seedRecurHistory(h.db, tid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/recur-history/${tid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'sadhana_recur_history', hid)).toBe(1) // the clear rolled back
      })
    })

    it('DELETE /api/sadhana/notes/:id — sadhana_update tombstone + the parent task stamp, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const preStamp = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM sadhana_tasks WHERE id = ?', [tid]))[0].updated_at
        const noteId = await seedSadhanaUpdate(h.db, tid)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/notes/${noteId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'sadhana_update', noteId), h.userId, noteId)
        const post = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM sadhana_tasks WHERE id = ?', [tid]))[0].updated_at
        expect(Date.parse(post)).toBeGreaterThan(Date.parse(preStamp)) // gap 6
      })
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const noteId = await seedSadhanaUpdate(h.db, tid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/notes/${noteId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'sadhana_updates', noteId)).toBe(1)
      })
    })

    it('DELETE /api/sadhana/updates/:id — sadhana_update tombstone + the parent task stamp, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const entryId = await seedSadhanaUpdate(h.db, tid)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/updates/${entryId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'sadhana_update', entryId), h.userId, entryId)
        expect(await countOf(h.db, 'sadhana_updates', entryId)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const tid = await seedSadhanaTask(h.db, h.userId)
        const entryId = await seedSadhanaUpdate(h.db, tid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/updates/${entryId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'sadhana_updates', entryId)).toBe(1)
      })
    })

    it('PATCH /api/sadhana/quadrants/:q (restore-default) — sadhana_quadrant_name tombstone (entity_id = the quadrant) + the state marker, same transaction; a no-op restore writes neither', async () => {
      await withHarness(kind, async (h) => {
        await seedQuadrantName(h.db, h.userId, 2)
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/2`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: null }) })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'sadhana_quadrant_name', '2'), h.userId, '2')
        expect((await markers(h.db, h.userId))).toHaveLength(1) // the 0075 marker moved
      })
      await withHarness(kind, async (h) => {
        // no custom row exists → the restore is a no-op: no phantom tombstone, no marker
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/3`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: null }) })
        expect(res.status).toBe(200)
        expect(await tombs(h.db, 'sadhana_quadrant_name')).toHaveLength(0)
        expect(await markers(h.db, h.userId)).toHaveLength(0)
      })
      await withHarness(kind, async (h) => {
        await seedQuadrantName(h.db, h.userId, 2)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/2`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: null }) })
        expect(res.status).toBe(500)
        const row = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_quadrant_names WHERE user_id = ? AND quadrant = 2', [h.userId])
        expect(row[0].n).toBe(1) // the restore-default rolled back
      })
    })

    it('DELETE /api/notes/:id — quick_note tombstone mirroring deleted_at (the shared deleteStickyCore), same transaction', async () => {
      await withHarness(kind, async (h) => {
        const nid = await seedQuickNote(h.db, h.userId)
        const res = await h.app.request(`${ORIGIN}/api/notes/${nid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const rows = await tombs(h.db, 'quick_note', nid)
        expectOneTombstone(rows, h.userId, nid)
        const row = await h.db.query<{ deleted_at: string }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [nid])
        expect(rows[0].deleted_at).toBe(row[0].deleted_at) // the mirror
        // idempotent re-delete: still 404 (the pre-read gate), still exactly ONE tombstone
        const again = await h.app.request(`${ORIGIN}/api/notes/${nid}`, { method: 'DELETE', headers: h.headers })
        expect(again.status).toBe(404)
        expect(await tombs(h.db, 'quick_note')).toHaveLength(1)
      })
      await withHarness(kind, async (h) => {
        const nid = await seedQuickNote(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/notes/${nid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [nid])
        expect(row[0].deleted_at).toBeNull()
      })
    })

    it('POST /api/notes/:id/move — the moved sticky leaves quick_notes WITH its tombstone (the deleteStickyCore arm)', async () => {
      await withHarness(kind, async (h) => {
        const nid = await seedQuickNote(h.db, h.userId)
        const res = await h.app.request(`${ORIGIN}/api/notes/${nid}/move`, { method: 'POST', headers: h.headers, body: JSON.stringify({ target: 'todo' }) })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'quick_note', nid), h.userId, nid)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [nid])
        expect(row[0].deleted_at).not.toBeNull() // the move soft-deleted the source
        const tasks = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_tasks WHERE user_id = ?', [h.userId])
        expect(tasks[0].n).toBe(1) // the destination to-do exists
      })
      await withHarness(kind, async (h) => {
        const nid = await seedQuickNote(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/notes/${nid}/move`, { method: 'POST', headers: h.headers, body: JSON.stringify({ target: 'todo' }) })
        expect(res.status).toBe(500)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [nid])
        expect(row[0].deleted_at).toBeNull() // the move's leave rolled back
      })
    })

    it('DELETE /api/vault/notes/:id — vault_note tombstone mirroring deleted_at, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const nid = await seedVaultNote(h.db, h.userId, null)
        const res = await h.app.request(`${ORIGIN}/api/vault/notes/${nid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        const rows = await tombs(h.db, 'vault_note', nid)
        expectOneTombstone(rows, h.userId, nid)
        const row = await h.db.query<{ deleted_at: string }>('SELECT deleted_at FROM vault_notes WHERE id = ?', [nid])
        expect(rows[0].deleted_at).toBe(row[0].deleted_at)
      })
      await withHarness(kind, async (h) => {
        const nid = await seedVaultNote(h.db, h.userId, null)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/vault/notes/${nid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM vault_notes WHERE id = ?', [nid])
        expect(row[0].deleted_at).toBeNull()
      })
    })

    it('POST /api/vault/notes/:id/purge — vault_note tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const nid = await seedVaultNote(h.db, h.userId, null, { deleted_at: new Date().toISOString() })
        const res = await h.app.request(`${ORIGIN}/api/vault/notes/${nid}/purge`, { method: 'POST', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'vault_note', nid), h.userId, nid)
        expect(await countOf(h.db, 'vault_notes', nid)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const nid = await seedVaultNote(h.db, h.userId, null, { deleted_at: new Date().toISOString() })
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/vault/notes/${nid}/purge`, { method: 'POST', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'vault_notes', nid)).toBe(1)
      })
    })

    it('DELETE /api/vault/folders/:id — one note_folder tombstone per subtree row; the unfiled notes survive + are stamped, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const parent = await seedNoteFolder(h.db, h.userId, null, 'S05 parent')
        const child = await seedNoteFolder(h.db, h.userId, parent, 'S05 child')
        const noteId = await seedVaultNote(h.db, h.userId, child)
        const preStamp = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM vault_notes WHERE id = ?', [noteId]))[0].updated_at
        const res = await h.app.request(`${ORIGIN}/api/vault/folders/${parent}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(((await res.json()) as { unfiled: number }).unfiled).toBe(2)
        expectOneTombstone(await tombs(h.db, 'note_folder', parent), h.userId, parent)
        expectOneTombstone(await tombs(h.db, 'note_folder', child), h.userId, child)
        const note = await h.db.query<{ folder_id: string | null; updated_at: string }>('SELECT folder_id, updated_at FROM vault_notes WHERE id = ?', [noteId])
        expect(note[0].folder_id).toBeNull() // unfiled, never destroyed
        expect(Date.parse(note[0].updated_at)).toBeGreaterThan(Date.parse(preStamp)) // and stamped
      })
      await withHarness(kind, async (h) => {
        const parent = await seedNoteFolder(h.db, h.userId, null, 'S05 parent')
        const child = await seedNoteFolder(h.db, h.userId, parent, 'S05 child')
        const noteId = await seedVaultNote(h.db, h.userId, child)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/vault/folders/${parent}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'note_folders', parent)).toBe(1)
        expect(await countOf(h.db, 'note_folders', child)).toBe(1)
        const note = await h.db.query<{ folder_id: string | null }>('SELECT folder_id FROM vault_notes WHERE id = ?', [noteId])
        expect(note[0].folder_id).toBe(child) // the unfile rolled back with the delete
      })
    })

    it('DELETE /api/projects/sparks/folders/:id — spark_folder tombstone; the swept ideas are unfiled + stamped, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const folderId = await seedSparkFolder(h.db, h.userId)
        const sparkId = await seedProject(h.db, h.userId, 'spark', folderId)
        const preStamp = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM projects WHERE id = ?', [sparkId]))[0].updated_at
        const res = await h.app.request(`${ORIGIN}/api/projects/sparks/folders/${folderId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'spark_folder', folderId), h.userId, folderId)
        const spark = await h.db.query<{ folder_id: string | null; updated_at: string }>('SELECT folder_id, updated_at FROM projects WHERE id = ?', [sparkId])
        expect(spark[0].folder_id).toBeNull() // swept to unfiled
        expect(Date.parse(spark[0].updated_at)).toBeGreaterThan(Date.parse(preStamp)) // gap 9: stamped
      })
      await withHarness(kind, async (h) => {
        const folderId = await seedSparkFolder(h.db, h.userId)
        const sparkId = await seedProject(h.db, h.userId, 'spark', folderId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/projects/sparks/folders/${folderId}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'spark_folders', folderId)).toBe(1)
        const spark = await h.db.query<{ folder_id: string | null }>('SELECT folder_id FROM projects WHERE id = ?', [sparkId])
        expect(spark[0].folder_id).toBe(folderId) // the sweep rolled back with the delete
      })
    })

    it('DELETE /api/media/screenshots — one screenshot tombstone per purged row, same transaction (the S04 decision-19 deferral)', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const s1 = await seedScreenshot(h.db, pid)
        const s2 = await seedScreenshot(h.db, pid)
        const res = await h.app.request(`${ORIGIN}/api/media/screenshots`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(((await res.json()) as { deleted: number }).deleted).toBe(2)
        expectOneTombstone(await tombs(h.db, 'screenshot', s1), h.userId, s1)
        expectOneTombstone(await tombs(h.db, 'screenshot', s2), h.userId, s2)
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const sid = await seedScreenshot(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/media/screenshots`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'screenshots', sid)).toBe(1)
      })
    })

    it('DELETE /api/screenshots/:id — screenshot tombstone + the cover clear + the project stamp, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const sid = await seedScreenshot(h.db, pid)
        const preStamp = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM projects WHERE id = ?', [pid]))[0].updated_at
        await h.db.execute('UPDATE projects SET cover_shot_id = ? WHERE id = ?', [sid, pid])
        const res = await h.app.request(`${ORIGIN}/api/screenshots/${sid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expectOneTombstone(await tombs(h.db, 'screenshot', sid), h.userId, sid)
        const project = await h.db.query<{ cover_shot_id: string | null; updated_at: string }>('SELECT cover_shot_id, updated_at FROM projects WHERE id = ?', [pid])
        expect(project[0].cover_shot_id).toBeNull()
        expect(Date.parse(project[0].updated_at)).toBeGreaterThan(Date.parse(preStamp)) // the route's own [STAMPED] semantics, kept
      })
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const sid = await seedScreenshot(h.db, pid)
        await h.db.execute('DROP TABLE sync_tombstones')
        const res = await h.app.request(`${ORIGIN}/api/screenshots/${sid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(500)
        expect(await countOf(h.db, 'screenshots', sid)).toBe(1)
      })
    })
  })
})

// --- the battery: the MCP surfaces ------------------------------------------------------------

describe('S05 sync tombstones — the MCP surfaces, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('delete_item type=todo (approved) — sadhana_task tombstone via deleteTodoCore, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TODO_SOFT)
        const tid = await seedSadhanaTask(h.db, h.userId)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'todo', id: tid })
        expect(prop.structured.status).toBe('pending_approval')
        const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
        expect(out.state).toBe('applied')
        const rows = await tombs(h.db, 'sadhana_task', tid)
        expectOneTombstone(rows, h.userId, tid)
        const row = await h.db.query<{ deleted_at: string }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [tid])
        expect(rows[0].deleted_at).toBe(row[0].deleted_at) // the mirror
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TODO_SOFT)
        const tid = await seedSadhanaTask(h.db, h.userId)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'todo', id: tid })
        await h.db.execute('DROP TABLE sync_tombstones')
        let applied = false
        try {
          const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
          applied = out.state === 'applied'
        } catch {
          applied = false
        }
        expect(applied).toBe(false)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [tid])
        expect(row[0].deleted_at).toBeNull()
      })
    })

    it('delete_item type=note (approved) — vault_note tombstone via deleteNoteCore, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, NOTE_SOFT)
        const nid = await seedVaultNote(h.db, h.userId, null)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'note', id: nid })
        expect(prop.structured.status).toBe('pending_approval')
        const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
        expect(out.state).toBe('applied')
        expectOneTombstone(await tombs(h.db, 'vault_note', nid), h.userId, nid)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, NOTE_SOFT)
        const nid = await seedVaultNote(h.db, h.userId, null)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'note', id: nid })
        await h.db.execute('DROP TABLE sync_tombstones')
        let applied = false
        try {
          const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
          applied = out.state === 'applied'
        } catch {
          applied = false
        }
        expect(applied).toBe(false)
        const row = await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM vault_notes WHERE id = ?', [nid])
        expect(row[0].deleted_at).toBeNull()
      })
    })

    it('delete_item type=sticky (approved) — quick_note tombstone via the shared deleteStickyCore, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, STICKY_SOFT)
        const nid = await seedQuickNote(h.db, h.userId)
        const prop = await mcpCall(h, secret, 'delete_item', { type: 'sticky', id: nid })
        expect(prop.structured.status).toBe('pending_approval')
        const out = await approvePending({ db: h.db } as never, h.userId, String(prop.structured.change_id))
        expect(out.state).toBe('applied')
        expectOneTombstone(await tombs(h.db, 'quick_note', nid), h.userId, nid)
      })
    })

    it('hard_delete_item type=todo — sadhana_task tombstone in the same tx as journal + delete', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TODO_SOFT)
        const tid = await seedSadhanaTask(h.db, h.userId)
        await seedSadhanaUpdate(h.db, tid)
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'todo', id: tid })
        expect(out.isError).toBeFalsy()
        expectOneTombstone(await tombs(h.db, 'sadhana_task', tid), h.userId, tid)
        expect(await countOf(h.db, 'sadhana_tasks', tid)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, TODO_SOFT)
        const tid = await seedSadhanaTask(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'todo', id: tid })
        expect(out.isError).toBeTruthy()
        expect(await countOf(h.db, 'sadhana_tasks', tid)).toBe(1) // journal + delete rolled back together
      })
    })

    it('hard_delete_item type=note — vault_note tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, NOTE_SOFT)
        const nid = await seedVaultNote(h.db, h.userId, null)
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'note', id: nid })
        expect(out.isError).toBeFalsy()
        expectOneTombstone(await tombs(h.db, 'vault_note', nid), h.userId, nid)
        expect(await countOf(h.db, 'vault_notes', nid)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, NOTE_SOFT)
        const nid = await seedVaultNote(h.db, h.userId, null)
        await h.db.execute('DROP TABLE sync_tombstones')
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'note', id: nid })
        expect(out.isError).toBeTruthy()
        expect(await countOf(h.db, 'vault_notes', nid)).toBe(1)
      })
    })

    it('hard_delete_item type=sticky — quick_note tombstone, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, STICKY_SOFT)
        const nid = await seedQuickNote(h.db, h.userId)
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'sticky', id: nid })
        expect(out.isError).toBeFalsy()
        expectOneTombstone(await tombs(h.db, 'quick_note', nid), h.userId, nid)
        expect(await countOf(h.db, 'quick_notes', nid)).toBe(0)
      })
      await withHarness(kind, async (h) => {
        const secret = await setupMcpUser(h, STICKY_SOFT)
        const nid = await seedQuickNote(h.db, h.userId)
        await h.db.execute('DROP TABLE sync_tombstones')
        const out = await mcpCall(h, secret, 'hard_delete_item', { type: 'sticky', id: nid })
        expect(out.isError).toBeTruthy()
        expect(await countOf(h.db, 'quick_notes', nid)).toBe(1)
      })
    })

    it('undo of an agent-created spark folder — spark_folder tombstone + the swept ideas stamped, same transaction (the app route twin)', async () => {
      await withHarness(kind, async (h) => {
        const folderId = await seedSparkFolder(h.db, h.userId)
        const sparkId = await seedProject(h.db, h.userId, 'spark', folderId)
        const past = new Date(Date.now() - 3600_000).toISOString()
        await h.db.execute('UPDATE projects SET updated_at = ? WHERE id = ?', [past, sparkId])
        const actionId = await seedFolderCreateAction(h.db, h.userId, 'ideas', folderId)
        const out = await undoAction({ db: h.db } as never, h.userId, actionId)
        expect(out.state).toBe('restored')
        expectOneTombstone(await tombs(h.db, 'spark_folder', folderId), h.userId, folderId)
        const spark = await h.db.query<{ folder_id: string | null; updated_at: string }>('SELECT folder_id, updated_at FROM projects WHERE id = ?', [sparkId])
        expect(spark[0].folder_id).toBeNull()
        expect(Date.parse(spark[0].updated_at)).toBeGreaterThan(Date.parse(past)) // the undo sweep stamps too (gap 9)
      })
      await withHarness(kind, async (h) => {
        const folderId = await seedSparkFolder(h.db, h.userId)
        await seedProject(h.db, h.userId, 'spark', folderId)
        const actionId = await seedFolderCreateAction(h.db, h.userId, 'ideas', folderId)
        await h.db.execute('DROP TABLE sync_tombstones')
        let threw = false
        try {
          await undoAction({ db: h.db } as never, h.userId, actionId)
        } catch {
          threw = true
        }
        expect(threw).toBe(true)
        expect(await countOf(h.db, 'spark_folders', folderId)).toBe(1) // the folder-create undo rolled back whole
      })
    })

    it('undo of an agent-created note folder — one note_folder tombstone per subtree row, same transaction (the app route twin)', async () => {
      await withHarness(kind, async (h) => {
        const parent = await seedNoteFolder(h.db, h.userId, null, 'S05 parent')
        const child = await seedNoteFolder(h.db, h.userId, parent, 'S05 child')
        const noteId = await seedVaultNote(h.db, h.userId, child)
        const actionId = await seedFolderCreateAction(h.db, h.userId, 'notes', parent)
        const out = await undoAction({ db: h.db } as never, h.userId, actionId)
        expect(out.state).toBe('restored')
        expectOneTombstone(await tombs(h.db, 'note_folder', parent), h.userId, parent)
        expectOneTombstone(await tombs(h.db, 'note_folder', child), h.userId, child)
        const note = await h.db.query<{ folder_id: string | null }>('SELECT folder_id FROM vault_notes WHERE id = ?', [noteId])
        expect(note[0].folder_id).toBeNull() // unfiled, never destroyed
      })
      await withHarness(kind, async (h) => {
        const parent = await seedNoteFolder(h.db, h.userId, null, 'S05 parent')
        const child = await seedNoteFolder(h.db, h.userId, parent, 'S05 child')
        const actionId = await seedFolderCreateAction(h.db, h.userId, 'notes', parent)
        await h.db.execute('DROP TABLE sync_tombstones')
        let threw = false
        try {
          await undoAction({ db: h.db } as never, h.userId, actionId)
        } catch {
          threw = true
        }
        expect(threw).toBe(true)
        expect(await countOf(h.db, 'note_folders', parent)).toBe(1)
        expect(await countOf(h.db, 'note_folders', child)).toBe(1)
      })
    })
  })
})

// --- the battery: the §8.2.3-item-3 quadrant state marker -------------------------------------

describe('S05 sync state markers — the quadrant family, both adapters', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('PATCH /api/sadhana/quadrants/:q (upsert) — the marker moves with the write, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/1`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: 'Focus' }) })
        expect(res.status).toBe(200)
        const rows = await markers(h.db, h.userId)
        expect(rows).toHaveLength(1)
        expect(Number.isNaN(Date.parse(rows[0].updated_at))).toBe(false)
        const names = await h.db.query<{ name: string }>('SELECT name FROM sadhana_quadrant_names WHERE user_id = ? AND quadrant = 1', [h.userId])
        expect(names[0].name).toBe('Focus')
      })
      await withHarness(kind, async (h) => {
        await h.db.execute('DROP TABLE sync_state_markers')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/1`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: 'Focus' }) })
        expect(res.status).toBe(500)
        const names = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_quadrant_names WHERE user_id = ? AND quadrant = 1', [h.userId])
        expect(names[0].n).toBe(0) // the rename rolled back with the failed marker
      })
    })

    it('POST /api/sadhana/quadrants/reorder — the marker moves with the order write, same transaction', async () => {
      await withHarness(kind, async (h) => {
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/reorder`, { method: 'POST', headers: h.headers, body: JSON.stringify({ ids: [4, 2, 1, 3] }) })
        expect(res.status).toBe(200)
        expect((await markers(h.db, h.userId))).toHaveLength(1)
        const user = await h.db.query<{ sadhana_quadrant_order: string }>('SELECT sadhana_quadrant_order FROM users WHERE id = ?', [h.userId])
        expect(user[0].sadhana_quadrant_order).toBe('4,2,1,3')
      })
      await withHarness(kind, async (h) => {
        await h.db.execute('DROP TABLE sync_state_markers')
        const res = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/reorder`, { method: 'POST', headers: h.headers, body: JSON.stringify({ ids: [4, 2, 1, 3] }) })
        expect(res.status).toBe(500)
        const user = await h.db.query<{ sadhana_quadrant_order: string }>('SELECT sadhana_quadrant_order FROM users WHERE id = ?', [h.userId])
        expect(user[0].sadhana_quadrant_order).toBe('1,3,2,4') // the reorder rolled back with the failed marker
      })
    })
  })
})

// --- the battery: the cron no-double-write verify, S05 families ---------------------------------

describe('S05 runPurge — the no-double-write verify extends to the S05 families', () => {
  describe.each([['Node/SQLite', 'node'], ['D1-style', 'd1']] as const)('%s adapter', (_label, kind) => {
    it('the 7-day trash purge hard-deletes an already-tombstoned quick note WITHOUT a new tombstone (no double-write, no gap)', async () => {
      await withHarness(kind, async (h) => {
        const nid = await seedQuickNote(h.db, h.userId)
        const res = await h.app.request(`${ORIGIN}/api/notes/${nid}`, { method: 'DELETE', headers: h.headers })
        expect(res.status).toBe(200)
        expect(await tombs(h.db, 'quick_note', nid)).toHaveLength(1)
        const aged = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
        await h.db.execute('UPDATE quick_notes SET deleted_at = ? WHERE id = ?', [aged, nid])
        await h.db.execute('UPDATE sync_tombstones SET deleted_at = ? WHERE entity = ? AND entity_id = ?', [aged, 'quick_note', nid])
        await scheduledPurge({ db: h.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } })
        expect(await countOf(h.db, 'quick_notes', nid)).toBe(0)
        expect(await tombs(h.db, 'quick_note', nid)).toHaveLength(1) // exactly the soft-delete's row
      })
    })
  })
})
