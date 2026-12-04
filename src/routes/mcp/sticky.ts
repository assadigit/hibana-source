// src/routes/mcp/sticky.ts — MCP v2 Phase 2: the STICKY write tools (V7) + the
// FOLDER tools (V11) — HIBANA-MCP-TOKENS-SPEC.md §11.
//
// Sticky notes are the dashboard quick-notebook (quick_notes): the tools ride the
// SAME cores the /api/notes widget uses (quicknotes-cores.ts — the extraction the
// spec's "the same /api/notes cores" line ordered), full verb set per V7. The
// optional project_id link is IGNORED for scoping (§7.1: sticky is a global area).
// Delete rides delete_item with target_type 'sticky' (V8: always pends; approve →
// the module's 7-day trash); hard delete rides hard_delete_item.
//
// Folder tools (V11): create_folder/rename_folder for notes (note_folders, the
// POST/PATCH /api/vault/folders shapes) and ideas (spark_folders, the sparks
// folder shapes) — gated by the area's write verb (§10). The recorded v1 gap.
//
// The run bodies live as module-level functions (the fn-shape gate's 60-line leaf
// rule): each is ONE tool's flow, independently testable through the dispatcher.

import { uuid } from '../../lib/ids'
import type { Config } from '../../types'
import type { McpAuth } from '../../services/mcp/types'
import { createStickyCore, patchStickyCore, readSticky, stickyItems } from '../quicknotes-cores'
import { recallIdempotent, rememberIdempotent } from './idempotency'
import { McpToolError } from './tools'
import type { DispatchOut, WriteTool } from './dispatch'

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)

const NOTE_COLORS = ['yellow', 'green', 'pink', 'blue'] as const
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const FOLDER_NAME_LIMIT = { notes: 80, ideas: 50 } as const // the vault vs the sparks shelf

function assertColor(color: string | undefined): void {
  if (color !== undefined && !NOTE_COLORS.includes(color as (typeof NOTE_COLORS)[number])) {
    throw new McpToolError('VALIDATION', `color must be one of ${NOTE_COLORS.join(', ')}.`)
  }
}

// --- the sticky run bodies ------------------------------------------------------------

/** create_sticky_note's flow (§11: mode, text, title, color, day, project link). */
async function runCreateSticky(cfg: Config, auth: McpAuth, a: Record<string, unknown>): Promise<DispatchOut> {
  const mode = str(a.mode) === 'list' ? 'list' : 'note'
  const text = str(a.text)
  if (text === undefined || !text.trim()) throw new McpToolError('VALIDATION', 'text is required (for a list, one item per line).')
  assertColor(str(a.color))
  const noteDate = str(a.note_date)
  if (noteDate !== undefined && noteDate !== '' && !ISO_DATE.test(noteDate)) throw new McpToolError('VALIDATION', 'note_date must be YYYY-MM-DD.')
  const key = str(a.idempotency_key)
  if (key) {
    const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
    if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_sticky_note' }, journalSkip: true }
  }
  if (bool(a.dry_run)) return { result: { dry_run: true, would: `create the sticky ${mode}` }, summary: `Dry-run: the sticky ${mode} would be created.`, audit: { result: 'ok', summary: `dry-run create sticky ${mode}`, targetType: 'sticky' } }
  const out = await createStickyCore(cfg, auth.grant.userId, {
    kind: mode, title: str(a.title), content: text, projectId: str(a.project_id) ?? null,
    color: str(a.color), noteDate: noteDate ?? null, sticky: bool(a.sticky) === true,
  })
  if (!out.ok) throw new McpToolError(out.reason === 'project' || out.reason === 'id_conflict' ? 'NOT_FOUND' : 'VALIDATION', out.reason === 'project' || out.reason === 'id_conflict' ? 'Not found.' : 'The note text is empty.')
  const res = { ok: true, id: out.id, mode } as Record<string, unknown>
  if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, res)
  return { result: res, summary: `Sticky ${mode} created.`, audit: { result: 'ok', summary: `created sticky ${mode}`, targetType: 'sticky', targetId: out.id, targetTitle: (str(a.title) ?? text).slice(0, 80) } }
}

/** update_sticky_note's flow. A list note's text IS its items JSON — the same
 *  grammar the web PATCH accepts; get_sticky_note returns the parsed items. */
async function runUpdateSticky(cfg: Config, auth: McpAuth, a: Record<string, unknown>): Promise<DispatchOut> {
  const noteId = str(a.note_id)
  if (!noteId) throw new McpToolError('VALIDATION', 'note_id is required.')
  const n = await readSticky(cfg.db, auth.grant.userId, noteId)
  if (!n) throw new McpToolError('NOT_FOUND', 'Not found.')
  const expected = str(a.expected_updated_at)
  if (expected !== undefined && expected !== n.updated_at) throw new McpToolError('CONFLICT', 'The note changed since you last read it — read it again and retry.', { current_updated_at: n.updated_at })
  const title = str(a.title)
  const text = str(a.text)
  const color = str(a.color)
  const noteDate = str(a.note_date)
  const projectId = str(a.project_id)
  const hasAny = [title, text, color, noteDate, projectId].some((v) => v !== undefined) || bool(a.sticky) !== undefined || bool(a.done) !== undefined
  if (!hasAny) throw new McpToolError('VALIDATION', 'Nothing to update — title, text, color, note_date, sticky, done or project_id required.')
  assertColor(color)
  if (noteDate !== undefined && noteDate !== '' && !ISO_DATE.test(noteDate)) throw new McpToolError('VALIDATION', 'note_date must be YYYY-MM-DD.')
  if (bool(a.dry_run)) return { result: { dry_run: true, would: 'update the sticky note', kind: n.kind, items: n.kind === 'list' ? stickyItems(n).length : undefined }, summary: 'Dry-run: the note would be updated.', audit: { result: 'ok', summary: 'dry-run sticky update', targetType: 'sticky', targetId: n.id } }
  const out = await patchStickyCore(cfg, auth.grant.userId, noteId, {
    title, content: text, color, noteDate: noteDate === '' ? null : noteDate,
    sticky: bool(a.sticky), done: bool(a.done),
    projectId: projectId === undefined ? undefined : projectId === '' ? null : projectId,
  })
  if (!out.ok) throw new McpToolError('NOT_FOUND', 'Not found.')
  return { result: { ok: true, note_id: noteId }, summary: `Sticky note "${(title ?? (n.title || 'Untitled')).slice(0, 40)}" updated.`, audit: { result: 'ok', summary: `updated sticky note "${(n.title || 'Untitled').slice(0, 40)}"`, targetType: 'sticky', targetId: n.id, targetTitle: (n.title || 'Untitled').slice(0, 80) } }
}

// --- the folder run bodies ------------------------------------------------------------

/** create_folder's flow: the POST /api/vault/folders + sparks/folders shapes. */
async function runCreateFolder(cfg: Config, auth: McpAuth, a: Record<string, unknown>): Promise<DispatchOut> {
  const area = str(a.area) === 'ideas' ? 'ideas' : 'notes'
  const name = str(a.name)
  if (!name?.trim()) throw new McpToolError('VALIDATION', 'area (notes|ideas) and name are required.')
  const parentId = str(a.parent_id)
  if (area === 'ideas' && parentId !== undefined) throw new McpToolError('VALIDATION', 'Idea folders do not nest — parent_id is notes-only.')
  const key = str(a.idempotency_key)
  if (key) {
    const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
    if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_folder' }, journalSkip: true }
  }
  if (bool(a.dry_run)) return { result: { dry_run: true, would: `create the ${area} folder` }, summary: `Dry-run: the ${area} folder would be created.`, audit: { result: 'ok', summary: `dry-run create ${area} folder`, targetType: 'folder' } }
  const id = uuid()
  const now = new Date().toISOString()
  const clean = name.trim().slice(0, FOLDER_NAME_LIMIT[area])
  if (area === 'ideas') {
    // The POST /api/projects/sparks/folders shape: append at the end.
    const max = await cfg.db.query<{ m: number }>('SELECT COALESCE(MAX(sort_order), -1) AS m FROM spark_folders WHERE user_id = ?', [auth.grant.userId])
    await cfg.db.execute(
      'INSERT INTO spark_folders (id, user_id, name, icon, color_fill, color_text, sort_order, created_at) VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?)',
      [id, auth.grant.userId, clean, (max[0]?.m ?? -1) + 1, now],
    )
  } else {
    // The POST /api/vault/folders shape (parent validated owned when given).
    if (parentId) {
      const owned = await cfg.db.query('SELECT id FROM note_folders WHERE id = ? AND user_id = ?', [parentId, auth.grant.userId])
      if (!owned.length) throw new McpToolError('VALIDATION', 'The parent folder does not exist.')
    }
    await cfg.db.execute(
      'INSERT INTO note_folders (id, user_id, parent_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
      [id, auth.grant.userId, parentId ?? null, clean, now, now],
    )
  }
  const res = { ok: true, id, area } as Record<string, unknown>
  if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, res)
  return { result: res, summary: `${area === 'ideas' ? 'Sparks' : 'Notes'} folder "${clean.slice(0, 40)}" created.`, audit: { result: 'ok', summary: `created ${area} folder`, targetType: 'folder', targetId: id, targetTitle: clean.slice(0, 80) } }
}

/** rename_folder's flow: the PATCH shapes (note_folders stamps, sparks does not). */
async function runRenameFolder(cfg: Config, auth: McpAuth, a: Record<string, unknown>): Promise<DispatchOut> {
  const area = str(a.area) === 'ideas' ? 'ideas' : 'notes'
  const folderId = str(a.folder_id)
  const name = str(a.name)
  if (!folderId || !name?.trim()) throw new McpToolError('VALIDATION', 'area (notes|ideas), folder_id and name are required.')
  const clean = name.trim().slice(0, FOLDER_NAME_LIMIT[area])
  if (bool(a.dry_run)) return { result: { dry_run: true, would: 'rename the folder' }, summary: 'Dry-run: the folder would be renamed.', audit: { result: 'ok', summary: `dry-run rename ${area} folder`, targetType: 'folder', targetId: folderId } }
  if (area === 'ideas') {
    const res = await cfg.db.execute('UPDATE spark_folders SET name = ? WHERE id = ? AND user_id = ?', [clean, folderId, auth.grant.userId])
    if (res.changes === 0) throw new McpToolError('NOT_FOUND', 'Not found.')
  } else {
    const res = await cfg.db.execute('UPDATE note_folders SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?', [clean, new Date().toISOString(), folderId, auth.grant.userId])
    if (res.changes === 0) throw new McpToolError('NOT_FOUND', 'Not found.')
  }
  return { result: { ok: true, folder_id: folderId, name: clean }, summary: `Folder renamed to "${clean.slice(0, 40)}".`, audit: { result: 'ok', summary: `renamed ${area} folder`, targetType: 'folder', targetId: folderId, targetTitle: clean.slice(0, 80) } }
}

// --- the tool literals ------------------------------------------------------------------

/** The sticky area's write tools (§11: list/get are reads in tools.ts; delete rides
 *  delete_item target_type 'sticky'). */
export function stickyTools(): WriteTool[] {
  return [
    {
      name: 'create_sticky_note',
      area: 'sticky',
      kind: 'write',
      journalKind: 'create',
      projectOf: () => null, // sticky is a global area; the project link is display-only (§7.1)
      targetOf: (a) => ({ type: 'sticky', title: str(a.title) ?? str(a.text) }),
      summaryOf: (a) => `Create a sticky ${str(a.mode) === 'list' ? 'list' : 'note'} "${(str(a.text) ?? '').slice(0, 40)}"`,
      run: runCreateSticky,
    },
    {
      name: 'update_sticky_note',
      area: 'sticky',
      kind: 'write',
      journalKind: 'update',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'sticky', id: str(a.note_id) }),
      summaryOf: () => 'Update a sticky note',
      run: runUpdateSticky,
    },
  ]
}

/** The folder tools (V11) — the area rides the args (notes|ideas), so the
 *  dispatcher routes it per call (the same pattern as delete_item's type routing). */
export function folderTools(): WriteTool[] {
  return [
    {
      name: 'create_folder',
      area: 'notes', // routed per args.area in dispatchTool
      kind: 'write',
      journalKind: 'create',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'folder', title: str(a.name) }),
      summaryOf: (a) => `Create a ${str(a.area) === 'ideas' ? 'sparks' : 'notes'} folder "${(str(a.name) ?? '').slice(0, 40)}"`,
      run: runCreateFolder,
    },
    {
      name: 'rename_folder',
      area: 'notes', // routed per args.area in dispatchTool
      kind: 'write',
      journalKind: 'update',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'folder', id: str(a.folder_id) }),
      summaryOf: (a) => `Rename a ${str(a.area) === 'ideas' ? 'sparks' : 'notes'} folder`,
      run: runRenameFolder,
    },
  ]
}
