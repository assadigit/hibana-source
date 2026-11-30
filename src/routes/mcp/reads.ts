// src/routes/mcp/reads.ts — MCP Phase 2: the READ services (spec §8.2), scope-
// enforcing and allowlisted.
//
// Lives in the routes layer ON PURPOSE: it reuses the app's own domain helpers
// (loadProjectProgress) so an agent sees EXACTLY what the project page shows —
// same computed progress, same column vocabulary (RECON §4.2: the five fixed
// dev_tasks.status lanes), same "recent" ordering.
//
// Scope rules (spec §5.3 + §4 security):
//   • every query is user-scoped (rule 1) AND grant-scoped (project list / area);
//   • out-of-scope ids are NOT_FOUND (never FORBIDDEN — existence must not leak);
//   • field allowlists only: no user_id, no sort internals, no folder/logo paths;
//   • lists are capped (limit ≤ 100, default 25) with updated_at-desc ordering
//     unless stated.

import type { Config, ProjectRow } from '../../types'
import { KANBAN_COLUMNS, type KanbanColumn, type McpGrant } from '../../services/mcp/types'
import { levelOf } from '../../services/mcp/engine'
import { McpToolError } from './tools'
import { loadProjectProgress } from '../projects/helpers'
import type { Db } from '../../db/types'

/** The SQL fragment + params that scope project-tied reads to the grant. */
export function projectScopeSql(grant: McpGrant, userId: string): { sql: string; params: unknown[] } {
  if (grant.scope === 'all') return { sql: '', params: [userId] }
  const ids = [...grant.projectIds]
  if (ids.length === 0) return { sql: ' AND 1 = 0', params: [userId] } // selected-with-empty = sees nothing
  return { sql: ` AND p.id IN (${ids.map(() => '?').join(',')})`, params: [userId, ...ids] }
}

/** The base project-list conditions the app itself uses (live, non-archived,
 *  non-spark — sparks belong to the ideas area) + the grant's scope. */
function projectWhere(grant: McpGrant, userId: string): { sql: string; params: unknown[] } {
  const scope = projectScopeSql(grant, userId)
  return {
    sql: `p.user_id = ? AND p.deleted_at IS NULL AND (p.archived_state IS NULL OR p.archived_state != 'offline') AND p.status != 'spark'${scope.sql}`,
    params: scope.params,
  }
}

export interface ProjectCard {
  id: string
  title: string
  status: string
  type: string
  progress: number | null
  due_date: string | null
  updated_at: string
}

// --- cursor pagination (spec §8.1: "limit default 25, max 100, with cursor
// pagination") — a keyset over (updated_at DESC, id DESC): the opaque cursor is
// the LAST RETURNED row's key; the next page continues strictly after it, so
// there are never duplicates or gaps even when rows share a timestamp. ---

export interface PageCursor { t: string; id: string }

export function encodeCursor(row: { updated_at?: string | null; id?: string | null }): string | null {
  if (!row?.updated_at || !row?.id) return null
  return btoa(`${row.updated_at}|${row.id}`).replace(/\+/g, '-').replace(/\//g, '_')
}

/** Decode a client-supplied cursor; an unreadable one is a VALIDATION error. */
export function decodeCursor(raw: string | undefined, error: new (code: 'VALIDATION', message: string) => Error): PageCursor | null {
  if (!raw) return null
  try {
    const [t, id] = atob(raw.replace(/-/g, '+').replace(/_/g, '/')).split('|')
    if (!t || !id) throw new Error('bad shape')
    return { t, id }
  } catch {
    throw new error('VALIDATION', 'The cursor is not valid — restart from the first page.')
  }
}

/** The keyset WHERE fragment for one alias (p / t / n …) — a BARE condition:
 *  callers push it into their `conds` array which is joined with ' AND '. */
export function cursorWhere(cur: PageCursor | null, alias: string): { sql: string; params: unknown[] } {
  if (!cur) return { sql: '', params: [] }
  return { sql: `(${alias}.updated_at < ? OR (${alias}.updated_at = ? AND ${alias}.id < ?))`, params: [cur.t, cur.t, cur.id] }
}

export async function listProjects(
  db: Db,
  grant: McpGrant,
  userId: string,
  opts: { status?: string; text?: string; limit?: number; cursor?: string } = {},
): Promise<ProjectCard[]> {
  const where = projectWhere(grant, userId)
  const conds: string[] = [where.sql]
  const params: unknown[] = [...where.params]
  const cur = decodeCursor(opts.cursor, McpToolError)
  if (opts.status) {
    conds.push('p.status = ?')
    params.push(opts.status)
  }
  if (opts.text) {
    const like = `%${opts.text.replace(/[\\%_]/g, (m) => '\\' + m)}%`
    conds.push("(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')")
    params.push(like, like)
  }
  const curWhere = cursorWhere(cur, 'p')
  if (curWhere.sql) { conds.push(curWhere.sql); params.push(...curWhere.params) }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100)
  const rows = await db.query<ProjectRow>(
    `SELECT p.* FROM projects p WHERE ${conds.join(' AND ')} ORDER BY p.updated_at DESC, p.id DESC LIMIT ${limit}`,
    params,
  )
  const progress = await loadProjectProgress({ db } as Config, rows)
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    status: p.status,
    type: p.type,
    progress: progress.get(p.id) ?? null,
    due_date: p.due_date,
    updated_at: p.updated_at,
  }))
}

/** Fetch ONE in-scope project or null (null = not found OR out of scope — the
 *  caller answers NOT_FOUND either way; no existence leak). */
export async function scopedProject(db: Db, grant: McpGrant, userId: string, projectId: string): Promise<ProjectRow | null> {
  const where = projectWhere(grant, userId)
  const rows = await db.query<ProjectRow>(
    `SELECT p.* FROM projects p WHERE ${where.sql} AND p.id = ? LIMIT 1`,
    [...where.params, projectId],
  )
  return rows[0] ?? null
}

export interface TaskCard {
  id: string
  project_id: string
  title: string
  column: KanbanColumn
  priority: string
  tags: string[]
  sprint_id: string | null
  done_at: string | null
  due_at: string | null
  created_at: string
  updated_at: string
}

const TASK_CARD_SQL = `SELECT t.id, t.project_id, t.title, t.status, t.priority, t.sprint_id, t.done_at, t.due_at, t.created_at, t.updated_at,
  COALESCE((SELECT GROUP_CONCAT(tg.name) FROM dev_task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = t.id), '') AS tag_names`

function toTaskCard(row: Record<string, unknown>): TaskCard {
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    title: row.title as string,
    column: (KANBAN_COLUMNS as readonly string[]).includes(row.status as string) ? (row.status as KanbanColumn) : 'idea',
    priority: row.priority as string,
    tags: row.tag_names ? String(row.tag_names).split(',').filter(Boolean) : [],
    sprint_id: (row.sprint_id as string | null) ?? null,
    done_at: (row.done_at as string | null) ?? null,
    due_at: (row.due_at as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  }
}

export async function listTasks(
  db: Db,
  grant: McpGrant,
  userId: string,
  opts: { projectId?: string; column?: string; text?: string; done?: boolean; limit?: number; cursor?: string } = {},
): Promise<TaskCard[]> {
  const scope = projectScopeSql(grant, userId)
  const conds: string[] = [`p.user_id = ? AND p.deleted_at IS NULL${scope.sql}`]
  const params: unknown[] = [...scope.params]
  const cur = decodeCursor(opts.cursor, McpToolError)
  if (opts.projectId) {
    conds.push('t.project_id = ?')
    params.push(opts.projectId)
  }
  if (opts.column) {
    conds.push('t.status = ?')
    params.push(opts.column)
  }
  if (opts.text) {
    const like = `%${opts.text.replace(/[\\%_]/g, (m) => '\\' + m)}%`
    conds.push("t.title LIKE ? ESCAPE '\\'")
    params.push(like)
  }
  if (opts.done === true) conds.push("t.status = 'done'")
  if (opts.done === false) conds.push("t.status != 'done'")
  const curWhere = cursorWhere(cur, 't')
  if (curWhere.sql) { conds.push(curWhere.sql); params.push(...curWhere.params) }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100)
  const rows = await db.query<Record<string, unknown>>(
    `${TASK_CARD_SQL} FROM dev_tasks t JOIN projects p ON p.id = t.project_id WHERE ${conds.join(' AND ')}
     ORDER BY t.updated_at DESC, t.id DESC LIMIT ${limit}`,
    params,
  )
  return rows.map(toTaskCard)
}

/** One in-scope task (via its in-scope project — rule 1 + scope, no leaks). */
export async function scopedTask(db: Db, grant: McpGrant, userId: string, taskId: string): Promise<(TaskCard & { project_title: string }) | null> {
  const scope = projectScopeSql(grant, userId)
  const rows = await db.query<Record<string, unknown>>(
    `${TASK_CARD_SQL}, p.title AS project_title FROM dev_tasks t JOIN projects p ON p.id = t.project_id
     WHERE p.user_id = ? AND p.deleted_at IS NULL${scope.sql} AND t.id = ? LIMIT 1`,
    [...scope.params, taskId],
  )
  if (!rows.length) return null
  return { ...toTaskCard(rows[0]), project_title: rows[0].project_title as string }
}

/** The "ready to work on" list (spec §8.2): a project's open tasks in the board's
 *  own priority-then-order grammar, planning first (workable before wishful). */
export async function nextTasks(db: Db, grant: McpGrant, userId: string, projectId: string, limit = 15): Promise<TaskCard[]> {
  const scope = projectScopeSql(grant, userId)
  const rows = await db.query<Record<string, unknown>>(
    `${TASK_CARD_SQL} FROM dev_tasks t JOIN projects p ON p.id = t.project_id
     WHERE p.user_id = ? AND p.deleted_at IS NULL${scope.sql} AND t.project_id = ? AND t.status != 'done'
     ORDER BY CASE t.status WHEN 'planned' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'bug' THEN 2 WHEN 'idea' THEN 3 ELSE 4 END,
       CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END,
       t.sort_order, t.created_at LIMIT ${Math.min(limit, 50)}`,
    [...scope.params, projectId],
  )
  return rows.map(toTaskCard)
}

export interface ColumnInfo {
  id: KanbanColumn
  label: string
  order: number
  is_final: boolean
}

const COLUMN_LABELS: Record<KanbanColumn, string> = {
  idea: 'New ideas',
  bug: 'Problems',
  planned: 'Upcoming plan',
  in_progress: 'In Progress',
  done: 'Implemented',
}

/** The REAL kanban columns (spec §8.2: agents must use this instead of guessing
 *  names). The board's fixed five lanes in reading order; 'done' is final. */
export function kanbanColumns(): ColumnInfo[] {
  return KANBAN_COLUMNS.map((id, order) => ({ id, label: COLUMN_LABELS[id], order, is_final: id === 'done' }))
}

/** The task counts per column for get_project's context pack. */
export async function columnCounts(db: Db, projectId: string): Promise<Record<string, number>> {
  const rows = await db.query<{ status: string; n: number }>(
    'SELECT status, COUNT(*) AS n FROM dev_tasks WHERE project_id = ? GROUP BY status',
    [projectId],
  )
  const out: Record<string, number> = {}
  for (const c of KANBAN_COLUMNS) out[c] = 0
  for (const r of rows) out[r.status] = r.n
  return out
}

export interface HurdleCard {
  id: string
  text: string
  status: 'open' | 'solved'
}

export async function projectHurdles(db: Db, projectId: string): Promise<HurdleCard[]> {
  const rows = await db.query<{ id: string; text: string; status: string }>(
    'SELECT id, text, status FROM hurdles WHERE project_id = ? ORDER BY sort_order, created_at',
    [projectId],
  )
  return rows.map((h) => ({ id: h.id, text: h.text, status: h.status === 'solved' ? 'solved' : 'open' }))
}

export interface LinkCard {
  id: string
  label: string
  url: string
}

export async function projectLinks(db: Db, projectId: string): Promise<LinkCard[]> {
  const rows = await db.query<{ id: string; label: string; url: string }>(
    'SELECT id, label, url FROM links WHERE project_id = ? ORDER BY created_at',
    [projectId],
  )
  return rows.map((l) => ({ id: l.id, label: l.label, url: l.url }))
}

/** The where-left-off pack (spec §8.2 get_project): pinned latest note + the last
 *  N dated log entries from project_history_log. The actor field (0070) marks
 *  agent-written entries — the same "by Agent" attribution the UI badge shows. */
export async function whereLeftOff(db: Db, projectId: string, entries = 10): Promise<{ note: string; at: string; actor: string | null }[]> {
  const rows = await db.query<{ note: string; created_at: string; actor: string | null }>(
    'SELECT note, created_at, actor FROM project_history_log WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
    [projectId, Math.min(Math.max(entries, 1), 50)],
  )
  return rows.map((r) => ({ note: r.note, at: r.created_at, actor: r.actor ?? null }))
}

export interface SearchHit {
  type: 'project' | 'task'
  id: string
  title: string
  project_id: string | null
  project_title: string | null
  excerpt: string
}

/** Text search across ONLY the areas + projects the grant can read (spec §8.2).
 *  LIKE-based on purpose: single-user scale, scope-safe by construction, and the
 *  FTS tables' shape is tuned for the palette UI, not agent consumption. */
export async function searchScoped(
  db: Db,
  grant: McpGrant,
  userId: string,
  q: string,
  limit = 20,
): Promise<SearchHit[]> {
  const like = `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`
  const cap = Math.min(Math.max(limit, 1), 50)
  const out: SearchHit[] = []
  const scope = projectScopeSql(grant, userId)
  if (levelOf(grant, 'projects') !== 'none') {
    const rows = await db.query<{ id: string; title: string; description: string; latest_note: string }>(
      `SELECT p.id, p.title, p.description, p.latest_note FROM projects p
       WHERE p.user_id = ? AND p.deleted_at IS NULL AND (p.archived_state IS NULL OR p.archived_state != 'offline') AND p.status != 'spark'${scope.sql}
         AND (p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR p.latest_note LIKE ? ESCAPE '\\')
       ORDER BY p.updated_at DESC LIMIT ${cap}`,
      [...scope.params, like, like, like],
    )
    for (const r of rows) {
      out.push({ type: 'project', id: r.id, title: r.title, project_id: null, project_title: null, excerpt: excerptOf(q, `${r.description}\n${r.latest_note}`) })
    }
  }
  if (levelOf(grant, 'tasks') !== 'none') {
    const rows = await db.query<{ id: string; title: string; project_id: string; project_title: string }>(
      `SELECT t.id, t.title, t.project_id, p.title AS project_title FROM dev_tasks t JOIN projects p ON p.id = t.project_id
       WHERE p.user_id = ? AND p.deleted_at IS NULL${scope.sql} AND t.title LIKE ? ESCAPE '\\'
       ORDER BY t.updated_at DESC LIMIT ${cap}`,
      [...scope.params, like],
    )
    for (const r of rows) {
      out.push({ type: 'task', id: r.id, title: r.title, project_id: r.project_id, project_title: r.project_title, excerpt: excerptOf(q, r.title) })
    }
  }
  return out.slice(0, cap * 2)
}

function excerptOf(q: string, text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const at = clean.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return clean.slice(0, 120)
  const start = Math.max(0, at - 40)
  return (start > 0 ? '…' : '') + clean.slice(start, start + 140)
}
