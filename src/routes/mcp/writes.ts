// src/routes/mcp/writes.ts — MCP Phase 4: the WRITE cores (spec §8.2 write tools).
//
// ONE rule above all (spec §6.1/RECON §3): every write rides the SAME core the
// web UI and the desktop outbox use — updateDevTaskCore/createDevTaskCore for
// tasks (extracted in Phase 1), and the project/hurdle/note cores extracted
// here from their routes (behavior-neutral, the S257 precedent). No parallel
// data path exists: same SQL, same stamps (updated_at, touchProject, history
// rows), same validation order.
//
// Concurrency (§8.1/§8.4): every update takes expected_updated_at; a mismatch
// answers CONFLICT with the current values so the agent can re-read and retry.
// Idempotency: create tools take an idempotency_key (0071) — a repeat returns
// the first result instead of a duplicate.

import { uuid } from '../../lib/ids'
import type { Config, DevTaskRow, ProjectRow } from '../../types'
import type { Db } from '../../db/types'
import { touchProject } from '../devboard-helpers'
import { writeTombstone } from '../../services/sync/tombstones' // S04 (desktop port §8.2.1)
import { updateDevTaskCore, type UpdateDevTaskBody } from '../devboard/tasks'
import { kanbanColumns, scopedTask, decodeCursor, cursorWhere } from './reads'
import { KANBAN_COLUMNS } from '../../services/mcp/types'
import { McpToolError } from './tools'
import { rememberIdempotent, recallIdempotent } from './idempotency'

export type Versioned = { expected_updated_at?: string }

function checkVersion(expected: string | undefined, actual: string, what: string): void {
  if (expected !== undefined && expected !== actual) {
    throw new McpToolError('CONFLICT', `${what} changed since you last read it — read it again and retry.`, { current_updated_at: actual })
  }
}

// --- progress notes (the POST /api/projects/:id/note core, verbatim) ---------------------

export async function addProgressNoteCore(
  cfg: Config,
  p: ProjectRow,
  note: string,
  pinAsLatest: boolean,
  actor?: string,
): Promise<{ ok: true }> {
  const now = new Date().toISOString()
  // §8.2 pin_as_latest (default true): false = a dated log entry WITHOUT moving
  // the pinned where-left-off note (the E2E round caught the flag being ignored).
  // The web route keeps its own always-pin semantics — this core serves MCP.
  if (pinAsLatest) {
    await cfg.db.execute('UPDATE projects SET latest_note = ?, updated_at = ? WHERE id = ? AND user_id = ?', [note, now, p.id, p.user_id])
  }
  // Log a history entry when the note actually changed (the autosave rule) — or
  // always for a log-only note (a new dated entry is the point of the call).
  if (note !== p.latest_note || !pinAsLatest) {
    await cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at, actor) VALUES (?, ?, ?, ?, ?)', [
      uuid(), p.id, note, now, actor ?? null,
    ])
  }
  return { ok: true }
}

// --- hurdles (the POST /api/projects/:projectId/hurdles + PATCH /api/hurdles/:id cores) ----

export async function addHurdleCore(cfg: Config, p: ProjectRow, text: string): Promise<string[]> {
  const lines = text.split(/\r?\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 50)
  if (!lines.length) throw new McpToolError('VALIDATION', 'The hurdle text is empty.')
  const sort = await cfg.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [p.id])
  const now = new Date().toISOString()
  const ids: string[] = []
  let sortOrder = sort[0].n
  await cfg.db.transaction(async (tx) => {
    for (const line of lines) {
      const id = uuid()
      ids.push(id)
      // M16 (the S05 stamp law, migration 0077): the create stamps the birth
      // moment — same SQL, same stamps as the app route (this file's own law).
      tx.sql('INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        id, p.id, line.slice(0, 500), 'open', sortOrder++, now, now,
      ])
    }
    tx.sql('UPDATE projects SET updated_at = ? WHERE id = ?', [now, p.id])
  })
  return ids // v2 (§11): every created id — the journal's undo removes them all
}

export async function setHurdleStatusCore(cfg: Config, userId: string, hurdleId: string, status: 'open' | 'solved'): Promise<{ projectId: string } | null> {
  const rows = await cfg.db.query<{ id: string; project_id: string; status: string }>(
    'SELECT id, project_id, status FROM hurdles WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ?)',
    [hurdleId, userId],
  )
  if (!rows.length) return null
  const now = new Date().toISOString()
  // M16 (the S05 stamp law): the status transition moves the row's updated_at —
  // same SQL, same stamps as the app route's PATCH arm.
  await cfg.db.execute('UPDATE hurdles SET status = ?, solved_at = ?, updated_at = ? WHERE id = ?', [
    status, status === 'solved' ? now : null, now, hurdleId,
  ])
  await touchProject(cfg, rows[0].project_id, now)
  return { projectId: rows[0].project_id }
}

// --- project fields (the PATCH /api/projects/:id core for title/description) ---------------

export async function updateProjectFieldsCore(
  cfg: Config,
  p: ProjectRow,
  fields: { title?: string; description?: string },
): Promise<{ ok: true }> {
  const sets: string[] = []
  const params: unknown[] = []
  if (fields.title !== undefined) {
    sets.push('title = ?')
    params.push(fields.title)
  }
  if (fields.description !== undefined) {
    sets.push('description = ?')
    params.push(fields.description)
  }
  if (!sets.length) return { ok: true }
  sets.push('updated_at = ?')
  params.push(new Date().toISOString())
  params.push(p.id, p.user_id)
  await cfg.db.execute(`UPDATE projects SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params)
  return { ok: true }
}

// --- create_project (the POST /api/projects core for the MCP shape) -------------------------

export async function createProjectCore(cfg: Config, userId: string, title: string, description: string): Promise<string> {
  return createProjectAtStage(cfg, userId, title, description, 'spark')
}

// --- status changes (the PATCH status + revive/archive semantics, S3) ------------------------

export type StatusAction =
  | { kind: 'set'; status: 'planning' | 'queued' | 'developing' | 'awaiting_dev' | 'operational' | 'archived' }
  | { kind: 'revive'; status: 'planning' | 'queued' | 'developing' | 'operational' }
  | { kind: 'archive' }
  | { kind: 'unarchive' }

export async function applyStatusActionCore(cfg: Config, p: ProjectRow, action: StatusAction, actor?: string): Promise<void> {
  const now = new Date().toISOString()
  const history = (note: string) =>
    cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at, actor) VALUES (?, ?, ?, ?, ?)', [uuid(), p.id, note, now, actor ?? null])
  if (action.kind === 'set') {
    if (action.status === p.status) return
    await cfg.db.execute('UPDATE projects SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?', [action.status, now, p.id, p.user_id])
    await history(`Status → ${action.status}`)
  } else if (action.kind === 'revive') {
    if (p.status !== 'awaiting_dev') throw new McpToolError('VALIDATION', 'Only an On Hold project can be revived.')
    await cfg.db.execute('UPDATE projects SET status = ?, archived_state = NULL, updated_at = ? WHERE id = ? AND user_id = ?', [action.status, now, p.id, p.user_id])
    await history(`Revived → ${action.status}`)
  } else if (action.kind === 'archive') {
    await cfg.db.execute("UPDATE projects SET archived_state = 'offline', updated_at = ? WHERE id = ? AND user_id = ?", [now, p.id, p.user_id])
    await history('Archived — parked, not deleted')
  } else {
    await cfg.db.execute("UPDATE projects SET archived_state = 'online', updated_at = ? WHERE id = ? AND user_id = ?", [now, p.id, p.user_id])
    await history('Restored from archive')
  }
}

// --- tasks: the shared cores with the concurrency + move grammar on top ----------------------

export interface MoveTaskInput {
  task_id: string
  to_column: string
  position?: number
  expected_updated_at?: string
  dry_run?: boolean
}

export async function moveTaskCore(cfg: Config, userId: string, grantProjectId: string | undefined, input: MoveTaskInput): Promise<{ moved: boolean; task: DevTaskRow }> {
  const task = await ownedTaskForMcp(cfg, userId, grantProjectId, input.task_id)
  checkVersion(input.expected_updated_at, task.updated_at ?? task.created_at, 'The task')
  const cols = kanbanColumns().map((c) => c.id)
  // Case-insensitive by contract (build spec §8.2: "to_column (id or case-insensitive
  // name)") — the E2E round caught 'IN_PROGRESS' refused by the exact list check.
  const normalized = String(input.to_column).trim().toLowerCase()
  if (!cols.includes(normalized as never)) {
    throw new McpToolError('VALIDATION', `Unknown column "${input.to_column}". Valid columns: ${cols.join(', ')}.`)
  }
  if (input.dry_run) return { moved: false, task }
  await updateDevTaskCore(cfg, userId, task, { status: normalized as UpdateDevTaskBody['status'] }, 'en')
  if (input.position !== undefined) {
    await cfg.db.execute('UPDATE dev_tasks SET sort_order = ?, updated_at = ? WHERE id = ?', [Math.max(0, input.position | 0), new Date().toISOString(), task.id])
  }
  const fresh = await scopedTask(cfg.db, { scope: 'all', projectIds: new Set(), userId, name: '', areas: {}, allowDelete: false, allowStatusChange: false, approval: 'direct', expiresAt: null, revokedAt: null } as never, userId, task.id)
  return { moved: true, task: fresh as unknown as DevTaskRow }
}

async function ownedTaskForMcp(cfg: Config, userId: string, grantProjectId: string | undefined, taskId: string): Promise<DevTaskRow> {
  const rows = await cfg.db.query<DevTaskRow>(
    'SELECT * FROM dev_tasks WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ?)',
    [taskId, userId],
  )
  if (!rows.length) throw new McpToolError('NOT_FOUND', 'Not found.')
  if (grantProjectId !== undefined && rows[0].project_id !== grantProjectId) throw new McpToolError('NOT_FOUND', 'Not found.')
  return rows[0]
}

// --- idempotency (§8.1: repeating a create key returns the first result) ---------------------

export { rememberIdempotent, recallIdempotent }

// --- the sadhana (to-do) cores — the /api/sadhana/tasks create + complete grammar ------------

export async function createTodoCore(cfg: Config, userId: string, title: string, quadrant: number, dueDate: string | null): Promise<string> {
  const id = uuid()
  const now = new Date().toISOString()
  // The board's quadrants are 1-4 (the schema CHECK); the UI's first quadrant is 1.
  const quad = Math.min(Math.max(quadrant | 0, 1), 4) || 1
  await cfg.db.execute(
    `INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, fuzzy, due_date, due_time, recurring, recur_type, recur_config, recur_last, created_at, updated_at)
     VALUES (?, ?, ?, ?, '', '', NULL, ?, NULL, 0, NULL, '', NULL, ?, ?)`,
    [id, userId, quad, title.trim().slice(0, 255), dueDate ?? null, now, now],
  )
  return id
}

export async function completeTodoCore(cfg: Config, userId: string, todoId: string, done: boolean): Promise<void> {
  // The app's own grammar (routes/sadhana/tasks.ts): completing stamps
  // cleared_at = today (the immediate-archive semantic); un-completing clears it
  // back onto the board. sadhana_tasks has NO done_at column.
  const now = new Date().toISOString()
  const today = new Date().toISOString().slice(0, 10)
  const res = await cfg.db.execute(
    'UPDATE sadhana_tasks SET done = ?, cleared_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [done ? 1 : 0, done ? today : null, now, todoId, userId],
  )
  if (res.changes === 0) throw new McpToolError('NOT_FOUND', 'Not found.')
}

export async function updateTodoCore(cfg: Config, userId: string, todoId: string, fields: { title?: string; due_date?: string | null }): Promise<void> {
  const sets: string[] = ['updated_at = ?']
  const params: unknown[] = [new Date().toISOString()]
  if (fields.title !== undefined) {
    sets.push('title = ?')
    params.push(fields.title.trim().slice(0, 500))
  }
  if (fields.due_date !== undefined) {
    sets.push('due_date = ?')
    params.push(fields.due_date)
  }
  params.push(todoId, userId)
  const res = await cfg.db.execute(`UPDATE sadhana_tasks SET ${sets.join(', ')} WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, params)
  if (res.changes === 0) throw new McpToolError('NOT_FOUND', 'Not found.')
}

// --- reads for the to-do area (the sadhana board rows, allowlisted) ---------------------------

export interface TodoCard {
  id: string
  title: string
  quadrant: number
  done: boolean
  due_date: string | null
  updated_at: string
}

export async function listTodos(db: Db, userId: string, opts: { done?: boolean; limit?: number; cursor?: string } = {}): Promise<TodoCard[]> {
  const conds = ['user_id = ?', 'deleted_at IS NULL']
  const params: unknown[] = [userId]
  if (opts.done === true) conds.push('done = 1')
  if (opts.done === false) conds.push('done = 0')
  const cur = decodeCursor(opts.cursor, McpToolError)
  const curWhere = cursorWhere(cur, 'sadhana_tasks')
  if (curWhere.sql) { conds.push(curWhere.sql); params.push(...curWhere.params) }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100)
  const rows = await db.query<{ id: string; title: string; quadrant: number; done: number; due_date: string | null; updated_at: string }>(
    `SELECT id, title, quadrant, done, due_date, updated_at FROM sadhana_tasks WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT ${limit}`,
    params,
  )
  return rows.map((r) => ({ id: r.id, title: r.title, quadrant: r.quadrant, done: r.done === 1, due_date: r.due_date, updated_at: r.updated_at }))
}

/** create_project with an explicit stage (the base core above files sparks for
 *  the ideas area; a project starts at Planning, the lowest working stage). */
export async function createProjectAtStage(cfg: Config, userId: string, title: string, description: string, status: 'planning' | 'spark'): Promise<string> {
  const id = uuid()
  const now = new Date().toISOString()
  await cfg.db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at) VALUES (?, ?, ?, ?, 'personal', ?, 0, '', 0, ?, ?)",
    [id, userId, title.slice(0, 200), description.slice(0, 2000), status, now, now],
  )
  return id
}

// --- deletes (D8 + S4: the app's own lifecycle mechanisms, RECON §4.3) -------------------------

export type DeleteOutcome = { went_to: 'trash' | 'archive'; restore_hint: string }

export async function deleteProjectCore(cfg: Config, p: ProjectRow): Promise<DeleteOutcome> {
  const now = new Date().toISOString()
  // S04 (desktop port §8.2.1): the app route's soft-delete twin — the tombstone
  // mirrors the row's deleted_at, same transaction (the "single mechanism").
  await cfg.db.transaction(async (tx) => {
    tx.sql('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?', [now, now, p.id, p.user_id])
    writeTombstone(tx, p.user_id, 'project', p.id, now)
  })
  return { went_to: 'trash', restore_hint: 'Settings → Data → Trash (7 days).' }
}

export async function deleteTaskCore(cfg: Config, task: DevTaskRow): Promise<DeleteOutcome> {
  // The app's own archive semantics: project_archives is permanent + restorable.
  const links = await cfg.db.query<{ id: string; name: string; color: string }>(
    'SELECT tg.id, tg.name, tg.color FROM dev_task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = ?',
    [task.id],
  )
  const now = new Date().toISOString()
  await cfg.db.transaction(async (tx) => {
    tx.sql(
      `INSERT INTO project_archives (id, project_id, title, status, priority, category_id, sprint_id, done_at, original_created_at, archived_at, tags) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [task.id, task.project_id, task.title, task.status, task.priority, task.category_id, task.sprint_id, task.done_at, task.created_at, now, JSON.stringify(links.map((l) => ({ name: l.name, color: l.color })))],
    )
    tx.sql('DELETE FROM dev_tasks WHERE id = ?', [task.id])
  })
  return { went_to: 'archive', restore_hint: 'The project page’s Archived history (the archive shelf restores it).' }
}

export async function deleteTodoCore(cfg: Config, userId: string, todoId: string): Promise<DeleteOutcome> {
  const now = new Date().toISOString()
  // S05 (desktop port §8.2.1): the soft delete and its sync tombstone ride ONE
  // transaction — the app route's own twin (the tombstone mirrors the row's
  // deleted_at; the "single mechanism"). Pre-Read gate: an already-trashed todo
  // keeps its NOT_FOUND answer with no phantom tombstone.
  const existing = await cfg.db.query<{ deleted_at: string | null }>(
    'SELECT deleted_at FROM sadhana_tasks WHERE id = ? AND user_id = ?',
    [todoId, userId],
  )
  if (!existing.length || existing[0].deleted_at !== null) throw new McpToolError('NOT_FOUND', 'Not found.')
  await cfg.db.transaction(async (tx) => {
    tx.sql('UPDATE sadhana_tasks SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [now, now, todoId, userId])
    writeTombstone(tx, userId, 'sadhana_task', todoId, now)
  })
  return { went_to: 'trash', restore_hint: 'The to-do board’s deleted filter (7-day undo).' }
}

/** Delete a vault note (E2E round: the test spec's E2 deletes notes through AI
 *  access too) — the app's OWN trash mechanism (vault soft-delete, restorable
 *  from the vault Trash view / the notes restore endpoint). */
export async function deleteNoteCore(cfg: Config, userId: string, noteId: string): Promise<DeleteOutcome> {
  const now = new Date().toISOString()
  // S05 (desktop port §8.2.1): the soft delete and its sync tombstone ride ONE
  // transaction — the app route's own twin. Pre-read gate: an already-trashed
  // note keeps its NOT_FOUND answer with no phantom tombstone.
  const existing = await cfg.db.query<{ deleted_at: string | null }>(
    'SELECT deleted_at FROM vault_notes WHERE id = ? AND user_id = ?',
    [noteId, userId],
  )
  if (!existing.length || existing[0].deleted_at !== null) throw new McpToolError('NOT_FOUND', 'Not found.')
  await cfg.db.transaction(async (tx) => {
    tx.sql('UPDATE vault_notes SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [now, now, noteId, userId])
    writeTombstone(tx, userId, 'vault_note', noteId, now)
  })
  return { went_to: 'trash', restore_hint: 'Notes → Trash (restore from there).' }
}

/** Delete an idea (a spark) — the projects soft-delete path, exactly what a
 *  project delete uses (S4: trash, restorable; never force). */
export async function deleteIdeaCore(cfg: Config, userId: string, ideaId: string): Promise<DeleteOutcome> {
  const rows = await cfg.db.query<ProjectRow>("SELECT * FROM projects WHERE id = ? AND user_id = ? AND status = 'spark' AND deleted_at IS NULL", [ideaId, userId])
  if (!rows.length) throw new McpToolError('NOT_FOUND', 'Not found.')
  return deleteProjectCore(cfg, rows[0])
}

// --- the column grammar for validation reuse ---------------------------------------------------

export function validColumns(): readonly string[] {
  return KANBAN_COLUMNS
}
