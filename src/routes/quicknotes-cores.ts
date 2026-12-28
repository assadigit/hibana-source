// src/routes/quicknotes-cores.ts — MCP v2 Phase 2: the sticky-notes area's shared
// write cores (HIBANA-MCP-TOKENS-SPEC.md §11, V7).
//
// Extracted behavior-neutrally from routes/quicknotes.ts (the S257 precedent —
// the updateDevTaskCore carve): the SAME SQL, caps and stamps the /api/notes
// handlers use, so the MCP sticky tools and the dashboard widget write through
// ONE data path. No parallel path exists (spec §6 non-negotiables).
//
// Lists store their items as JSON in content: [{id, t, d}] (t = text, d = done) —
// exactly the quick-notes grammar. The web route shells keep their zod schemas,
// htmx re-render and response shapes; only the DB writes moved here.

import { uuid } from '../lib/ids'
import type { Config, Db } from '../types'
import type { QuickNote } from './quicknotes-helpers'
import { type TaskItem, parseItems } from './quicknotes-helpers'
import { writeTombstone } from '../services/sync/tombstones' // S05 (desktop port §8.2.1)
import { idempotencyVerdict } from '../services/sync/idempotency' // S05 (§8.2.2)

export interface StickyCreateInput {
  /** Optional client-chosen id (offline-replay safety, the quick-add grammar). */
  id?: string
  kind: 'note' | 'list'
  title?: string
  /** note mode: the text (≤20k, trimmed); list mode: one item per line. */
  content: string
  projectId?: string | null
  color?: string
  noteDate?: string | null
  sticky?: boolean
}

export type StickyCreateResult = { ok: true; id: string; duplicate?: true } | { ok: false; reason: 'empty' | 'project' | 'id_conflict' }

export interface StickyPatchInput {
  title?: string
  content?: string
  projectId?: string | null
  color?: string
  noteDate?: string | null
  sticky?: boolean
  done?: boolean
}

export type StickyPatchResult = { ok: true } | { ok: false; reason: 'not_found' | 'project' }

/** Rule 1: an attach target must be the user's own live project. */
async function ownProject(db: Db, userId: string, projectId: string | null): Promise<boolean> {
  if (!projectId) return true
  const rows = await db.query('SELECT id FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [projectId, userId])
  return rows.length > 0
}

/** The POST /api/notes core: create one sticky (note or list). */
export async function createStickyCore(cfg: Config, userId: string, input: StickyCreateInput): Promise<StickyCreateResult> {
  if (!input.content.trim()) return { ok: false, reason: 'empty' }
  if (input.projectId && !(await ownProject(cfg.db, userId, input.projectId))) return { ok: false, reason: 'project' }
  // S05 (desktop port §8.2.2): the optional client-chosen id is now an idempotent
  // create — same user + same id → the SAME {ok:true,id} result (the offline
  // replay; the route layer maps it to 200); another user's id → 'id_conflict'
  // (the ownership-failure class — the callers own the HTTP error codes; the
  // projects-create precedent answers 409 id_conflict); absent id → the create
  // proceeds exactly as before (byte-identical).
  if (input.id) {
    const verdict = await idempotencyVerdict(cfg.db, 'quick_notes', input.id, userId)
    if (verdict === 'mine') return { ok: true, id: input.id, duplicate: true }
    if (verdict === 'foreign') return { ok: false, reason: 'id_conflict' }
  }
  const now = new Date().toISOString()
  const id = input.id ?? uuid()
  // Append at the end of the user's order (sticky-view reorder can move it later).
  const pos = (await cfg.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL', [userId]))[0]?.n ?? 0
  if (input.kind === 'list') {
    // Every Enter adds one task; lines split server-side so a pasted block still
    // creates one item per line (the user-requested behavior).
    const items: TaskItem[] = input.content
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((t) => ({ id: uuid(), t: t.slice(0, 300), d: 0 as const }))
    await cfg.db.execute(
      'INSERT INTO quick_notes (id, user_id, kind, title, content, project_id, sort_order, note_date, sticky, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, userId, 'list', input.title ?? '', JSON.stringify(items), input.projectId ?? null, pos, input.noteDate ?? null, input.sticky ? 1 : 0, now, now],
    )
  } else {
    await cfg.db.execute(
      'INSERT INTO quick_notes (id, user_id, kind, title, content, project_id, sort_order, color, note_date, sticky, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, userId, 'note', input.title ?? '', input.content.trim().slice(0, 20_000), input.projectId ?? null, pos, input.color ?? 'yellow', input.noteDate ?? null, input.sticky ? 1 : 0, now, now],
    )
  }
  return { ok: true, id }
}

/** The PATCH /api/notes/:id core: edit a sticky's fields (or attach/detach it). */
export async function patchStickyCore(cfg: Config, userId: string, noteId: string, input: StickyPatchInput): Promise<StickyPatchResult> {
  const rows = await cfg.db.query<QuickNote>('SELECT * FROM quick_notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [noteId, userId])
  if (!rows.length) return { ok: false, reason: 'not_found' }
  const n = rows[0]
  if (input.projectId !== undefined && !(await ownProject(cfg.db, userId, input.projectId))) return { ok: false, reason: 'project' }
  const sets: string[] = []
  const params: unknown[] = []
  if (input.title !== undefined) { sets.push('title = ?'); params.push(input.title.slice(0, 120)) }
  if (input.content !== undefined) {
    sets.push('content = ?')
    params.push(n.kind === 'list' ? input.content : input.content.trim().slice(0, 20_000))
  }
  if (input.projectId !== undefined) { sets.push('project_id = ?'); params.push(input.projectId) }
  if (input.color !== undefined) { sets.push('color = ?'); params.push(input.color) }
  if (input.noteDate !== undefined) { sets.push('note_date = ?'); params.push(input.noteDate) }
  if (input.sticky !== undefined) { sets.push('sticky = ?'); params.push(input.sticky ? 1 : 0) }
  // 0038 — only a project-linked note carries the done flag; free notes ignore it.
  if (input.done !== undefined && n.project_id) {
    sets.push('done = ?')
    params.push(input.done ? 1 : 0)
  }
  if (sets.length) {
    sets.push('updated_at = ?')
    params.push(new Date().toISOString())
    await cfg.db.execute(`UPDATE quick_notes SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, [...params, n.id, userId])
  }
  return { ok: true }
}

/** The DELETE /api/notes/:id core: soft-delete the whole sticky (the 7-day trash). */
export async function deleteStickyCore(cfg: Config, userId: string, noteId: string): Promise<boolean> {
  // S05 (desktop port §8.2.1): pre-read gated (the S04 label-unlink pattern — the
  // idempotent re-delete of an already-trashed note must answer the same
  // not-found/false WITHOUT a phantom tombstone; the Tx interface returns no
  // changes count, so the gate is the existence+live read). The soft delete and
  // its sync tombstone then ride ONE transaction — the tombstone mirrors the
  // row's deleted_at stamp (the "single mechanism"; the deleteProjectCore
  // shape). One core covers BOTH surfaces: the web route and the MCP sticky tools.
  const existing = await cfg.db.query<{ deleted_at: string | null }>(
    'SELECT deleted_at FROM quick_notes WHERE id = ? AND user_id = ?',
    [noteId, userId],
  )
  if (!existing.length || existing[0].deleted_at !== null) return false
  const now = new Date().toISOString()
  await cfg.db.transaction(async (tx) => {
    tx.sql('UPDATE quick_notes SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [now, now, noteId, userId])
    writeTombstone(tx, userId, 'quick_note', noteId, now)
  })
  return true
}

/** The POST /api/notes/:id/restore core (the module trash restore). */
export async function restoreStickyCore(cfg: Config, userId: string, noteId: string): Promise<boolean> {
  const now = new Date().toISOString()
  const res = await cfg.db.execute('UPDATE quick_notes SET deleted_at = NULL, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL', [now, noteId, userId])
  return res.changes > 0
}

// --- the read faces the MCP sticky tools share (allowlisted fields, user-scoped) -------------

export interface StickyCard {
  id: string
  kind: 'note' | 'list'
  title: string
  content: string
  project_id: string | null
  color: string
  note_date: string | null
  sticky: boolean
  done: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

function cardOf(n: QuickNote): StickyCard {
  return {
    id: n.id, kind: n.kind, title: n.title, content: n.content, project_id: n.project_id,
    color: n.color, note_date: n.note_date, sticky: n.sticky === 1, done: n.done === 1,
    sort_order: n.sort_order, created_at: n.created_at, updated_at: n.updated_at,
  }
}

export async function listSticky(db: Db, userId: string, opts: { limit?: number; cursor?: { t: string; id: string } | null } = {}): Promise<StickyCard[]> {
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100)
  const conds = ['user_id = ?', 'deleted_at IS NULL']
  const params: unknown[] = [userId]
  if (opts.cursor) {
    conds.push('(updated_at < ? OR (updated_at = ? AND id < ?))')
    params.push(opts.cursor.t, opts.cursor.t, opts.cursor.id)
  }
  const rows = await db.query<QuickNote>(
    `SELECT * FROM quick_notes WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT ${limit}`,
    params,
  )
  return rows.map(cardOf)
}

export async function readSticky(db: Db, userId: string, noteId: string): Promise<StickyCard | null> {
  const rows = await db.query<QuickNote>('SELECT * FROM quick_notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [noteId, userId])
  return rows.length ? cardOf(rows[0]) : null
}

/** The list-mode items, parsed (the same grammar the widget renders). */
export function stickyItems(note: { kind: string; content: string }): TaskItem[] {
  return note.kind === 'list' ? parseItems(note.content) : []
}
