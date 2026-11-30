// src/routes/mcp/areas.ts — MCP Phase 5: the notes (vault), ideas (sparks) and
// calendar areas (spec §8.2; RECON §2/§4.5).
//
// Notes ride the SAME cores the vault UI uses (the POST/PATCH shapes from
// routes/vault/notes.ts, extracted behavior-neutral): same validation order,
// same title/content caps (NOTE_TITLE_LIMIT/NOTE_BODY_LIMIT), same tag
// normalization, same live-notes-only update rule. Ideas are the sparks slice
// of `projects` (status='spark' + spark_folders) — created through the same
// INSERT shape as POST /api/projects (client-id idempotency included), updated
// through the same fields. The calendar is a DERIVED view (no events table,
// RECON §4.5): read-only list_events over the four real sources, project dues
// scope-filtered by the grant; "creating events" = setting due dates through
// the other areas' tools.
//
// All reads are allowlisted fields only (no user_id, no sort internals).

import { uuid } from '../../lib/ids'
import type { Config } from '../../types'
import { decodeCursor, cursorWhere } from './reads'
import type { Db } from '../../db/types'
import type { McpGrant } from '../../services/mcp/types'
import { normalizeTags, NOTE_BODY_LIMIT, NOTE_TITLE_LIMIT, excerptOf, wordCount } from '../vault/helpers'
import { McpToolError } from './tools'
import { recallIdempotent, rememberIdempotent } from './idempotency'

const now = () => new Date().toISOString()

// --- notes: the read faces ------------------------------------------------------------------

export interface NoteCard {
  id: string
  title: string
  excerpt: string
  tags: string[]
  starred: boolean
  updated_at: string
}

export async function listNotes(
  db: Db,
  userId: string,
  opts: { text?: string; starred?: boolean; limit?: number; cursor?: string } = {},
): Promise<NoteCard[]> {
  const conds = ['user_id = ?', 'deleted_at IS NULL']
  const params: unknown[] = [userId]
  if (opts.text) {
    const like = `%${opts.text.replace(/[\\%_]/g, (m) => '\\' + m)}%`
    conds.push("(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')")
    params.push(like, like)
  }
  if (opts.starred) conds.push('starred = 1')
  const cur = decodeCursor(opts.cursor, McpToolError)
  const curWhere = cursorWhere(cur, 'vault_notes')
  if (curWhere.sql) { conds.push(curWhere.sql); params.push(...curWhere.params) }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100)
  const rows = await db.query<{ id: string; title: string; content: string; tags: string; starred: number; updated_at: string }>(
    `SELECT id, title, content, tags, starred, updated_at FROM vault_notes WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT ${limit}`,
    params,
  )
  return rows.map((n) => ({ id: n.id, title: n.title, excerpt: excerptOf(n.content), tags: n.tags ? n.tags.split(' ').filter(Boolean) : [], starred: n.starred === 1, updated_at: n.updated_at }))
}

export interface NoteFull {
  id: string
  title: string
  content: string
  tags: string[]
  starred: boolean
  created_at: string
  updated_at: string
}

export async function readNote(db: Db, userId: string, noteId: string): Promise<NoteFull | null> {
  const rows = await db.query<{ id: string; title: string; content: string; tags: string; starred: number; created_at: string; updated_at: string }>(
    'SELECT id, title, content, tags, starred, created_at, updated_at FROM vault_notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [noteId, userId],
  )
  if (!rows.length) return null
  const n = rows[0]
  return { id: n.id, title: n.title, content: n.content, tags: n.tags ? n.tags.split(' ').filter(Boolean) : [], starred: n.starred === 1, created_at: n.created_at, updated_at: n.updated_at }
}

// --- notes: the write cores (the POST/PATCH /api/vault/notes shapes) --------------------------

export async function createNoteCore(cfg: Config, userId: string, title: string, content: string, tags: string): Promise<string> {
  const id = uuid()
  const ts = now()
  await cfg.db.execute(
    'INSERT INTO vault_notes (id, user_id, folder_id, title, content, tags, starred, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, 0, ?, ?)',
    [id, userId, title.trim().slice(0, NOTE_TITLE_LIMIT), content.slice(0, NOTE_BODY_LIMIT), normalizeTags(tags), ts, ts],
  )
  return id
}

export interface NoteUpdate {
  title?: string
  content?: string
  tags?: string
  mode?: 'replace' | 'append'
}

export async function updateNoteCore(cfg: Config, userId: string, noteId: string, upd: NoteUpdate): Promise<NoteFull | null> {
  const existing = await readNote(cfg.db, userId, noteId)
  if (!existing) return null
  const sets: string[] = []
  const params: unknown[] = []
  if (upd.title !== undefined) { sets.push('title = ?'); params.push(upd.title.trim().slice(0, NOTE_TITLE_LIMIT)) }
  if (upd.content !== undefined) {
    // §8.2: replace or append — append keeps the note's own history at its top.
    const body = upd.mode === 'append' ? `${existing.content}${existing.content ? '\n\n' : ''}${upd.content}` : upd.content
    sets.push('content = ?')
    params.push(body.slice(0, NOTE_BODY_LIMIT))
  }
  if (upd.tags !== undefined) { sets.push('tags = ?'); params.push(normalizeTags(upd.tags)) }
  if (sets.length) {
    sets.push('updated_at = ?')
    params.push(now())
    await cfg.db.execute(`UPDATE vault_notes SET ${sets.join(', ')} WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, [...params, noteId, userId])
  }
  return readNote(cfg.db, userId, noteId)
}

// --- ideas: the sparks slice of projects -------------------------------------------------------

export interface IdeaCard {
  id: string
  title: string
  description: string
  folder: string | null
  tags: string[]
  updated_at: string
}

export async function listIdeas(db: Db, userId: string, opts: { text?: string; folder?: string; limit?: number; cursor?: string } = {}): Promise<IdeaCard[]> {
  const conds = ["p.user_id = ?", "p.status = 'spark'", 'p.deleted_at IS NULL', "(p.archived_state IS NULL OR p.archived_state != 'offline')"]
  const params: unknown[] = [userId]
  if (opts.text) {
    const like = `%${opts.text.replace(/[\\%_]/g, (m) => '\\' + m)}%`
    conds.push("(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')")
    params.push(like, like)
  }
  const joinFolder = opts.folder !== undefined && opts.folder !== '' // '' = the unfiltered root
  if (opts.folder !== undefined) {
    if (opts.folder === '') conds.push('p.folder_id IS NULL')
    else { conds.push('f.name = ? COLLATE NOCASE'); params.push(opts.folder) }
  }
  const cur = decodeCursor(opts.cursor, McpToolError)
  const curWhere = cursorWhere(cur, 'p')
  if (curWhere.sql) { conds.push(curWhere.sql); params.push(...curWhere.params) }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100)
  const rows = await db.query<{ id: string; title: string; description: string; folder_name: string | null; updated_at: string }>(
    `SELECT p.id, p.title, p.description, f.name AS folder_name, p.updated_at
     FROM projects p ${joinFolder ? 'JOIN' : 'LEFT JOIN'} spark_folders f ON f.id = p.folder_id
     WHERE ${conds.join(' AND ')} ORDER BY p.updated_at DESC, p.id DESC LIMIT ${limit}`,
    params,
  )
  const tagRows = rows.length
    ? await db.query<{ project_id: string; name: string }>(
        `SELECT pt.project_id, t.name FROM project_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.project_id IN (${rows.map(() => '?').join(',')})`,
        rows.map((r) => r.id),
      )
    : []
  const tagsBy = new Map<string, string[]>()
  for (const t of tagRows) (tagsBy.get(t.project_id) ?? tagsBy.set(t.project_id, []).get(t.project_id)!).push(t.name)
  return rows.map((r) => ({ id: r.id, title: r.title, description: r.description, folder: r.folder_name, tags: tagsBy.get(r.id) ?? [], updated_at: r.updated_at }))
}

export async function scopedIdea(db: Db, userId: string, ideaId: string): Promise<IdeaCard | null> {
  const rows = await db.query<{ id: string; title: string; description: string; folder_name: string | null; status: string; deleted_at: string | null; updated_at: string }>(
    `SELECT p.id, p.title, p.description, f.name AS folder_name, p.status, p.deleted_at, p.updated_at FROM projects p LEFT JOIN spark_folders f ON f.id = p.folder_id WHERE p.id = ? AND p.user_id = ?`,
    [ideaId, userId],
  )
  if (!rows.length || rows[0].status !== 'spark' || rows[0].deleted_at !== null) return null
  const r = rows[0]
  return { id: r.id, title: r.title, description: r.description, folder: r.folder_name, tags: [], updated_at: r.updated_at }
}

/** Folder NAME → id (case-insensitive; the app's own grammar ignores unknown folders). */
export async function folderIdByName(db: Db, userId: string, name: string): Promise<string | null> {
  const rows = await db.query<{ id: string }>('SELECT id FROM spark_folders WHERE user_id = ? AND name = ? COLLATE NOCASE', [userId, name.trim()])
  return rows[0]?.id ?? null
}

export async function createIdeaCore(cfg: Config, userId: string, title: string, description: string, folderId: string | null, idempotentId?: string): Promise<{ id: string; duplicate?: boolean }> {
  // The offline-replay safety of POST /api/projects: a caller-supplied id that
  // already landed for this user answers { duplicate } instead of a PK blow-up.
  if (idempotentId) {
    const existing = await cfg.db.query<{ user_id: string }>('SELECT user_id FROM projects WHERE id = ?', [idempotentId])
    if (existing.length) {
      if (existing[0].user_id === userId) return { id: idempotentId, duplicate: true }
      throw new McpToolError('VALIDATION', 'That id belongs to another account.')
    }
  }
  const id = idempotentId ?? uuid()
  const ts = now()
  await cfg.db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, 'personal', 'spark', 0, '', ?, ?, ?)",
    [id, userId, title.trim().slice(0, 200), description.slice(0, 2000), folderId, ts, ts],
  )
  return { id }
}

export async function updateIdeaCore(cfg: Config, userId: string, ideaId: string, fields: { title?: string; description?: string }): Promise<boolean> {
  const sets: string[] = []
  const params: unknown[] = []
  if (fields.title !== undefined) { sets.push('title = ?'); params.push(fields.title.trim().slice(0, 200)) }
  if (fields.description !== undefined) { sets.push('description = ?'); params.push(fields.description.slice(0, 2000)) }
  if (!sets.length) return true
  sets.push('updated_at = ?')
  params.push(now())
  params.push(ideaId, userId)
  const res = await cfg.db.execute(
    `UPDATE projects SET ${sets.join(', ')} WHERE id = ? AND user_id = ? AND status = 'spark' AND deleted_at IS NULL`,
    params,
  )
  return res.changes > 0
}

// --- calendar: the derived read-only view (RECON §4.5) ----------------------------------------

export type EventKind = 'project_due' | 'client_task_due' | 'todo_due' | 'day_note'

export interface CalendarEvent {
  date: string // Gregorian YYYY-MM-DD (the storage key — agents convert for display)
  kind: EventKind
  id: string
  title: string
  done?: boolean
  status?: string
}

export async function listEvents(
  db: Db,
  grant: McpGrant,
  userId: string,
  start: string,
  end: string,
): Promise<CalendarEvent[]> {
  const [projects, clientTasks, todos, dayNotes] = await Promise.all([
    db.query<{ id: string; title: string; status: string; due_date: string }>(
      `SELECT id, title, status, due_date FROM projects
       WHERE user_id = ? AND deleted_at IS NULL AND due_date IS NOT NULL AND due_date >= ? AND due_date <= ?`,
      [userId, start, end],
    ),
    db.query<{ id: string; title: string; done: 0 | 1; due_date: string }>(
      `SELECT t.id, t.title, t.done, t.due_date FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE p.user_id = ? AND p.deleted_at IS NULL AND p.type = 'client' AND t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?`,
      [userId, start, end],
    ),
    db.query<{ id: string; title: string; done: 0 | 1; due_date: string }>(
      `SELECT id, title, done, due_date FROM sadhana_tasks
       WHERE user_id = ? AND deleted_at IS NULL AND due_date IS NOT NULL AND due_date >= ? AND due_date <= ?`,
      [userId, start, end],
    ),
    db.query<{ id: string; title: string; content: string; note_date: string }>(
      `SELECT id, title, content, note_date FROM quick_notes
       WHERE user_id = ? AND deleted_at IS NULL AND note_date IS NOT NULL AND note_date >= ? AND note_date <= ?`,
      [userId, start, end],
    ),
  ])
  const inScope = (projectId: string) => grant.scope === 'all' || grant.projectIds.has(projectId)
  const events: CalendarEvent[] = []
  for (const p of projects) {
    if (!inScope(p.id)) continue // the scope rule: out-of-scope dues never appear
    events.push({ date: p.due_date, kind: 'project_due', id: p.id, title: p.title, status: p.status })
  }
  for (const t of clientTasks) events.push({ date: t.due_date, kind: 'client_task_due', id: t.id, title: t.title, done: t.done === 1 })
  for (const s of todos) events.push({ date: s.due_date, kind: 'todo_due', id: s.id, title: s.title, done: s.done === 1 })
  for (const n of dayNotes) events.push({ date: n.note_date, kind: 'day_note', id: n.id, title: (n.title || n.content || 'Note').replace(/\s+/g, ' ').slice(0, 80) })
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return events
}

// --- shared helpers ---------------------------------------------------------------------------

export function checkVersionRequired(expected: string | undefined, actual: string, what: string): void {
  // §8.2 update_note REQUIRES expected_updated_at (notes are the concurrent-edit hotspot).
  if (expected === undefined) throw new McpToolError('VALIDATION', `${what}: expected_updated_at is required (take it from your last read).`)
  if (expected !== actual) throw new McpToolError('CONFLICT', `${what} changed since you last read it — read it again and retry.`, { current_updated_at: actual })
}

export { recallIdempotent, rememberIdempotent, wordCount }
