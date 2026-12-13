// src/routes/mcp/undo.ts — MCP v2 Phase 2: the UNDO cores (HIBANA-MCP-TOKENS-SPEC.md
// §7.4 table + T4). This is Ali's one-click restore from the activity log.
//
// THE CONTRACT (per spec, pinned):
//   • Version-checked: the journal row's after_version (the target's updated_at at
//     action time) must still match the live row — a mismatch answers CONFLICT with
//     the current version and WHAT changed; `force` overrides (the owner's eyes are
//     the guard).
//   • The force flow journals the CURRENT state first: every undo — force or not —
//     writes its own mcp_actions row (kind='undo') whose before_json IS the state it
//     found, so even a force-undo is itself undoable (chains, T4).
//   • Undo-of-undo works: undoing a kind='undo' row restores its before_json, which
//     re-applies what the first undo changed.
//   • User rows are attribution-only (T7): born not_undoable, refused here.
//   • Restores run through the app's own semantics (spec §6): soft-delete undos are
//     the module trash restores, create-undos are the module delete cores (task →
//     the archive shelf), hard-delete undos re-insert the FULL row snapshot (V8),
//     status undos re-check the lifecycle by writing the same history row shape.
//
// Owner-only surface (Phase 3 wires POST /activity/:id/undo onto this core; the
// e2e rides prove it on the wire in Phase 5). Never reachable with an MCP token.

import { uuid } from '../../lib/ids'
import type { Config, Db } from '../../types'
import type { DevTaskRow, ProjectRow } from '../../types'
import { UNDO_WINDOW_MS } from '../../services/mcp/types'
import { journalRowSql, type JournalKind, type UndoState } from '../../services/mcp/journal'
import { writeTombstone } from '../../services/sync/tombstones' // S04 (desktop port §8.2.1)
import { deleteProjectCore, deleteTaskCore, deleteTodoCore, deleteNoteCore, deleteIdeaCore } from './writes'
import { deleteStickyCore } from '../quicknotes-cores'
import { subtreeIds } from '../vault/ownership'
import { McpToolError } from './tools'
import { tableFor, snapshotRow, versionOf, NO_VERSION_TABLES } from './journal'

export interface JournalRow {
  id: string
  user_id: string
  actor_type: 'agent' | 'user'
  actor_label: string
  grant_id: string | null
  grant_name: string | null
  tool: string
  kind: JournalKind
  area: string
  target_type: string
  target_id: string | null
  project_id: string | null
  before_json: string | null
  after_json: string | null
  after_version: string | null
  summary: string
  undo_state: UndoState
  undone_by_action: string | null
  created_at: string
  undo_expires_at: string | null
}

export type UndoOutcome =
  | { state: 'restored'; detail: string; undoActionId: string; undoState: UndoState }
  | { state: 'conflict'; detail: string; currentVersion: string | null; changed: Record<string, unknown> | null }
  | { state: 'expired' | 'gone' | 'not_undoable' | 'already'; detail: string }

interface ParsedJson {
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

function parseJson(row: JournalRow): ParsedJson {
  const one = (raw: string | null): Record<string, unknown> | null => {
    if (raw == null) return null
    try {
      const v = JSON.parse(raw) as unknown
      return v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return { before: one(row.before_json), after: one(row.after_json) }
}

async function loadAction(db: Db, userId: string, actionId: string): Promise<JournalRow | null> {
  const rows = await db.query<JournalRow>('SELECT * FROM mcp_actions WHERE id = ? AND user_id = ? LIMIT 1', [actionId, userId])
  return rows.length ? rows[0] : null
}

// --- the restore primitives ------------------------------------------------------------------

/** The INSERT built from the SNAPSHOT's own column names (§12.5: never a fixed
 *  column list — later migrations can't silently break re-insertion). */
export function insertFromSnapshotSql(table: string, snap: Record<string, unknown>): { sql: string; params: unknown[] } | null {
  const cols = Object.keys(snap).filter((c) => snap[c] !== undefined)
  if (!cols.length) return null
  return {
    sql: `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    params: cols.map((c) => snap[c]),
  }
}

/** Restore field values on a row (the module trash-restore discipline: data fields
 *  back, updated_at stamped NOW — except on the tables that have no updated_at
 *  column: hurdles and spark_folders). Ownership is re-checked by the WHERE.
 *  Returns the changed-rows count. */
async function restoreFields(
  cfg: Config,
  table: string,
  targetId: string,
  userId: string,
  fields: Record<string, unknown>,
): Promise<number> {
  const keys = Object.keys(fields).filter((k) => k !== 'updated_at')
  if (!keys.length) return 0
  const sets = keys.map((k) => `"${k}" = ?`).join(', ')
  const params: unknown[] = keys.map((k) => fields[k])
  const stamps = NO_VERSION_TABLES.has(table) ? '' : ', updated_at = ?'
  if (!NO_VERSION_TABLES.has(table)) params.push(new Date().toISOString())
  const owned = table === 'dev_tasks' || table === 'hurdles'
    ? 'project_id IN (SELECT id FROM projects WHERE user_id = ?)'
    : 'user_id = ?'
  params.push(targetId, userId)
  const res = await cfg.db.execute(`UPDATE ${table} SET ${sets}${stamps} WHERE id = ? AND ${owned}`, params)
  return res.changes
}

/** One journal row for the undo itself (kind='undo'). The chain link: the undo row's
 *  before_json is the CURRENT state it found (T4's "force journals current state"),
 *  so undoing IT restores that — chains work. Rows with nothing captured (the
 *  re-insert undos: the row did not exist) are born not_undoable — honest, no dead
 *  undo buttons. Returns the undo row's id. */
async function journalUndoRow(
  cfg: Config,
  row: JournalRow,
  captured: Record<string, unknown> | null,
  wrote: Record<string, unknown> | null,
  afterVersion: string | null,
  detail: string,
): Promise<string> {
  const undoId = uuid()
  const now = new Date()
  const draft = {
    userId: row.user_id, grantId: null, grantName: null, // the OWNER's undo, not the agent's
    tool: 'undo', kind: 'undo' as const, area: row.area,
    targetType: row.target_type, targetId: row.target_id, projectId: row.project_id,
    before: captured, after: wrote, afterVersion,
    summary: `Undo of "${row.summary.slice(0, 120)}" — ${detail}`.slice(0, 500),
  }
  const stamps = captured == null
    ? { undoState: 'not_undoable' as UndoState, undoExpiresAt: null }
    : { undoState: 'open' as UndoState, undoExpiresAt: new Date(now.getTime() + UNDO_WINDOW_MS).toISOString() }
  const insert = journalRowSql(draft, { type: 'user', label: 'You (web)' }, { ...stamps, createdAt: now.toISOString(), id: undoId })
  await cfg.db.execute(insert.sql, insert.params)
  return undoId
}

async function closeOriginal(cfg: Config, row: JournalRow, undoId: string): Promise<void> {
  await cfg.db.execute(
    "UPDATE mcp_actions SET undo_state = 'done', undone_by_action = ? WHERE id = ? AND user_id = ?",
    [undoId, row.id, row.user_id],
  )
}

// --- the version check (T4) -------------------------------------------------------------------

/** The conflict report: the live version plus the fields that moved since the action. */
async function conflictOf(cfg: Config, row: JournalRow, after: Record<string, unknown> | null): Promise<UndoOutcome> {
  const current = row.target_id ? await versionOf(cfg.db, row.target_type, row.target_id, row.user_id, row.area) : null
  const live = row.target_id ? await snapshotRow(cfg.db, tableFor(row.target_type, row.area) ?? '', row.target_id, row.user_id) : null
  let changed: Record<string, unknown> | null = null
  if (live != null && after != null) {
    const moved: Record<string, unknown> = {}
    for (const k of Object.keys(after)) {
      if (JSON.stringify(live[k]) !== JSON.stringify(after[k])) moved[k] = live[k]
    }
    changed = Object.keys(moved).length ? moved : null
  }
  return { state: 'conflict', detail: 'This item changed after the action. Review what moved, then restore anyway or leave it.', currentVersion: current, changed }
}

// --- per-kind restore paths -------------------------------------------------------------------

/** kind='create': soft-delete the created row through the module's own delete
 *  cores (task → the archive shelf; the others → their 7-day trash). Hurdles have
 *  no trash — the ids the agent created are simply removed (the pre-agent state). */
async function undoCreate(cfg: Config, row: JournalRow, after: ParsedJson['after']): Promise<UndoOutcome> {
  const id = row.target_id ?? ''
  const table = tableFor(row.target_type, row.area)
  if (!table || !id) return { state: 'not_undoable', detail: 'This entry does not name a restorable target.' }
  const live = await snapshotRow(cfg.db, table, id, row.user_id)
  // The trash-bearing types capture the pre-undo state (their undo row is itself
  // undoable); hurdles and folders have no trash semantics — nothing to capture,
  // their undo rows are born not_undoable (no dead undo buttons).
  const hasTrash = ['project', 'task', 'todo', 'note', 'idea', 'sticky'].includes(row.target_type)
  const captured = live && hasTrash ? { deleted_at: live.deleted_at ?? null } : null
  try {
    if (row.target_type === 'project' && live) {
      await deleteProjectCore(cfg, live as unknown as ProjectRow)
    } else if (row.target_type === 'task' && live) {
      await deleteTaskCore(cfg, live as unknown as DevTaskRow)
    } else if (row.target_type === 'todo' && live) {
      await deleteTodoCore(cfg, row.user_id, id)
    } else if (row.target_type === 'note' && live) {
      await deleteNoteCore(cfg, row.user_id, id)
    } else if (row.target_type === 'idea' && live) {
      await deleteIdeaCore(cfg, row.user_id, id)
    } else if (row.target_type === 'sticky') {
      if (!(await deleteStickyCore(cfg, row.user_id, id))) return { state: 'conflict', detail: 'The note no longer exists — nothing to undo.', currentVersion: null, changed: null }
    } else if (row.target_type === 'hurdle') {
      await undoHurdleCreate(cfg, row, after)
    } else if (row.target_type === 'folder') {
      await undoFolderCreate(cfg, row)
    } else {
      return { state: 'conflict', detail: 'The item no longer exists — nothing to undo.', currentVersion: null, changed: null }
    }
  } catch (err) {
    if (err instanceof McpToolError) return { state: 'conflict', detail: err.message, currentVersion: null, changed: null }
    throw err
  }
  const undoId = await journalUndoRow(cfg, row, captured, hasTrash && captured ? { deleted_at: new Date().toISOString() } : { removed: true }, null, 'the created item was removed (trash/archive where the module has one)')
  await closeOriginal(cfg, row, undoId)
  return { state: 'restored', detail: hasTrash ? 'The created item was undone — it now sits in the module trash (recoverable there too).' : 'The created item was removed.', undoActionId: undoId, undoState: captured == null ? 'not_undoable' : 'open' }
}

/** add_hurdle creates several rows; after_json carries every id (journalNote). */
async function undoHurdleCreate(cfg: Config, row: JournalRow, after: Record<string, unknown> | null): Promise<void> {
  const ids = Array.isArray(after?.ids) ? (after!.ids as unknown[]).filter((x): x is string => typeof x === 'string') : row.target_id ? [row.target_id] : []
  if (!ids.length) return
  const marks = ids.map(() => '?').join(',')
  // M16 (desktop port §8.2.1): the undo's deletes and their `hurdle` tombstones
  // ride ONE transaction (the spark-folder precedent two functions below — the
  // delta client learns the rows left, not just the journal).
  await cfg.db.transaction(async (tx) => {
    tx.sql(`DELETE FROM hurdles WHERE id IN (${marks}) AND project_id IN (SELECT id FROM projects WHERE user_id = ?)`, [...ids, row.user_id])
    for (const id of ids) writeTombstone(tx, row.user_id, 'hurdle', id)
  })
}

/** A folder the agent created goes away the way the app deletes folders: the notes
 *  / ideas inside are UNFILED, never destroyed (the owner rule). */
async function undoFolderCreate(cfg: Config, row: JournalRow): Promise<void> {
  const id = row.target_id ?? ''
  if (!id) return
  if (row.area === 'ideas') {
    // S05 (desktop port §8.2.1 + §8.2.3): the app route's spark-folder delete twin —
    // the ideas sweep (STAMPED, gap 9), the folder delete and the spark_folder
    // tombstone ride ONE transaction.
    const now = new Date().toISOString()
    await cfg.db.transaction(async (tx) => {
      tx.sql('UPDATE projects SET folder_id = NULL, updated_at = ? WHERE folder_id = ? AND user_id = ?', [now, id, row.user_id])
      tx.sql('DELETE FROM spark_folders WHERE id = ? AND user_id = ?', [id, row.user_id])
      writeTombstone(tx, row.user_id, 'spark_folder', id)
    })
    return
  }
  const ids = await subtreeIds(cfg.db, row.user_id, id)
  if (!ids.length) return
  // S05 (desktop port §8.2.1): the app route's note-folder delete twin — the unfile
  // sweep (stamped, as the app route does), the chunked subtree deletes and ONE
  // note_folder tombstone per deleted folder row ride ONE transaction (chunked
  // under the D1 param cap — the vault folders route's own pattern).
  const now = new Date().toISOString()
  await cfg.db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i += 98) {
      const part = ids.slice(i, i + 98)
      const marks = part.map(() => '?').join(',')
      tx.sql(`UPDATE vault_notes SET folder_id = NULL, updated_at = ? WHERE user_id = ? AND folder_id IN (${marks})`, [now, row.user_id, ...part])
      tx.sql(`DELETE FROM note_folders WHERE user_id = ? AND id IN (${marks})`, [row.user_id, ...part])
    }
    for (const fid of ids) writeTombstone(tx, row.user_id, 'note_folder', fid)
  })
}

/** kind='hard_delete' (V8): the row is gone; the FULL snapshot in after_json is
 *  the recovery — re-insert it byte-exact (its own updated_at included). */
async function undoHardDelete(cfg: Config, row: JournalRow, after: Record<string, unknown> | null): Promise<UndoOutcome> {
  const table = tableFor(row.target_type, row.area)
  const id = row.target_id ?? ''
  if (!table || !id) return { state: 'not_undoable', detail: 'This entry does not name a restorable target.' }
  if (after == null) return { state: 'not_undoable', detail: 'The recovery snapshot was pruned (the 7-day window passed) or was never captured.' }
  const exists = await snapshotRow(cfg.db, table, id, row.user_id)
  if (exists != null) return { state: 'conflict', detail: 'An item with this id already exists again — it was restored or recreated.', currentVersion: String(exists.updated_at ?? ''), changed: null }
  const insert = insertFromSnapshotSql(table, after)
  if (!insert) return { state: 'not_undoable', detail: 'The recovery snapshot is empty.' }
  await cfg.db.execute(insert.sql, insert.params)
  const undoId = await journalUndoRow(cfg, row, null, { restored: true, id }, (after.updated_at as string | undefined) ?? null, 'the full-row snapshot was re-inserted (V8 recovery)')
  await closeOriginal(cfg, row, undoId)
  return { state: 'restored', detail: 'The item was re-created exactly as it was when it was hard-deleted.', undoActionId: undoId, undoState: 'not_undoable' }
}

/** kind='soft_delete' where the row still exists (the module trash): restore the
 *  trashed fields (deleted_at back to NULL). Where the row is GONE (a task moved to
 *  the archive shelf): re-insert the FULL before row + remove the archive row, in
 *  ONE transaction — the shelf's own restore, byte-exact. */
async function undoSoftDelete(cfg: Config, row: JournalRow, before: Record<string, unknown> | null): Promise<UndoOutcome> {
  const table = tableFor(row.target_type, row.area)
  const id = row.target_id ?? ''
  if (!table || !id) return { state: 'not_undoable', detail: 'This entry does not name a restorable target.' }
  const live = await snapshotRow(cfg.db, table, id, row.user_id)
  if (row.target_type === 'task' && live == null) {
    if (before == null) return { state: 'not_undoable', detail: 'The recovery snapshot was pruned or never captured.' }
    // S04 (desktop port, a fresh RECON §7.1 find): the re-inserted task stamps
    // updated_at NOW — the app's own restore semantics (archives.ts does exactly
    // this). A byte-exact snapshot re-insert would carry the PRE-archive stamp and
    // stay invisible to an updated_at-keyed delta pull forever. The undo row's
    // after_version records the stamp actually written, so undo-of-undo chains
    // keep version-checking cleanly.
    const nowIso = new Date().toISOString()
    const insert = insertFromSnapshotSql('dev_tasks', { ...before, updated_at: nowIso })
    if (!insert) return { state: 'not_undoable', detail: 'The recovery snapshot is empty.' }
    await cfg.db.transaction(async (tx) => {
      tx.sql(insert.sql, insert.params)
      tx.sql('DELETE FROM project_archives WHERE id = ?', [id])
      // S04 (§8.2.1): the shelf row this restore removes carries the SAME tx's
      // project_archive tombstone (the handoff names this exact site; the shelf is
      // a whole-return family, so the tombstone is belt-and-braces — one mechanism,
      // RECON §7.4). The task itself is the [MOVE] row — no dev_task tombstone
      // (decision 10); its fresh updated_at IS the delta signal.
      writeTombstone(tx, row.user_id, 'project_archive', id)
    })
    const undoId = await journalUndoRow(cfg, row, null, { restored: true, id }, nowIso, 'the archived task was restored from its full snapshot')
    await closeOriginal(cfg, row, undoId)
    return { state: 'restored', detail: 'The task was restored from the archive, exactly as it was.', undoActionId: undoId, undoState: 'not_undoable' }
  }
  if (live == null) return { state: 'conflict', detail: 'The item no longer exists — it may have been purged from trash.', currentVersion: null, changed: null }
  if (before == null) return { state: 'not_undoable', detail: 'The snapshot was pruned (the 7-day window passed).' }
  const captured: Record<string, unknown> = {}
  for (const k of Object.keys(before)) captured[k] = live[k]
  await restoreFields(cfg, table, id, row.user_id, before)
  const undoId = await journalUndoRow(cfg, row, captured, before, await versionOf(cfg.db, row.target_type, id, row.user_id, row.area), 'the item was restored from trash')
  await closeOriginal(cfg, row, undoId)
  return { state: 'restored', detail: 'The item was restored from trash.', undoActionId: undoId, undoState: 'open' }
}

/** kind='update' | 'move' | 'status_change' | 'undo': restore the before_json field
 *  values (status undos also write the project history row — the same shape
 *  applyStatusActionCore leaves). */
async function undoFields(cfg: Config, row: JournalRow, before: Record<string, unknown> | null): Promise<UndoOutcome> {
  const table = tableFor(row.target_type, row.area)
  const id = row.target_id ?? ''
  if (!table || !id) return { state: 'not_undoable', detail: 'This entry does not name a restorable target.' }
  if (before == null) return { state: 'not_undoable', detail: 'Nothing was captured to restore (the row did not exist before, or the window pruned it).' }
  const live = await snapshotRow(cfg.db, table, id, row.user_id)
  if (live == null) return { state: 'conflict', detail: 'The item no longer exists — nothing to restore onto.', currentVersion: null, changed: null }
  const captured: Record<string, unknown> = {}
  for (const k of Object.keys(before)) captured[k] = live[k]
  const changed = await restoreFields(cfg, table, id, row.user_id, before)
  if (changed === 0 && Object.keys(before).some((k) => k !== 'updated_at')) {
    return { state: 'conflict', detail: 'The item could not be updated — it may have been purged.', currentVersion: null, changed: null }
  }
  if (row.kind === 'status_change' && table === 'projects') {
    const now = new Date().toISOString()
    await cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at, actor) VALUES (?, ?, ?, ?, ?)', [uuid(), id, `Undo: status restored to ${String(before.status ?? '')}`, now, null])
  }
  const undoId = await journalUndoRow(cfg, row, captured, before, await versionOf(cfg.db, row.target_type, id, row.user_id, row.area), 'the previous values were restored')
  await closeOriginal(cfg, row, undoId)
  return { state: 'restored', detail: 'The previous values were restored.', undoActionId: undoId, undoState: 'open' }
}

// --- THE undo core -----------------------------------------------------------------------------

/** Ali's one-click restore (Phase 3's POST /activity/:id/undo rides this; the unit
 *  matrix drives it directly). Version-checked (T4), force-journals-current (T4),
 *  chains (undo-of-undo), agent rows only (T7). */
export async function undoAction(cfg: Config, userId: string, actionId: string, opts: { force?: boolean } = {}): Promise<UndoOutcome> {
  const row = await loadAction(cfg.db, userId, actionId)
  if (!row) return { state: 'gone', detail: 'This activity entry no longer exists.' }
  if (row.actor_type === 'user' && row.tool !== 'undo') {
    return { state: 'not_undoable', detail: 'Your own actions are not undoable from the log — each module\'s own trash covers them.' }
  }
  if (row.undo_state === 'done') return { state: 'already', detail: 'This action was already undone.' }
  if (row.undo_state === 'not_undoable') return { state: 'not_undoable', detail: 'This action was recorded without undo (too large to keep reversible).' }
  if (row.undo_expires_at !== null && new Date(row.undo_expires_at).getTime() <= Date.now()) {
    await cfg.db.execute("UPDATE mcp_actions SET undo_state = 'expired' WHERE id = ? AND user_id = ?", [row.id, row.user_id])
    return { state: 'expired', detail: 'The 7-day undo window for this action has passed.' }
  }
  const { before, after } = parseJson(row)

  // T4 version gate: the live row must still sit at the version the action left.
  // hard_delete has no version to check (the row is gone; re-insert wins, guarded
  // inside undoHardDelete). A missing after_version (no updated_at column) skips.
  if (row.kind !== 'hard_delete' && row.after_version !== null && row.target_id) {
    const current = await versionOf(cfg.db, row.target_type, row.target_id, userId, row.area)
    if (current !== row.after_version && !opts.force) {
      if (current === null && row.kind !== 'undo') {
        return { state: 'conflict', detail: 'This item no longer exists — review, then force only if you know why.', currentVersion: null, changed: null }
      }
      const out = await conflictOf(cfg, row, after)
      return out
    }
  }

  switch (row.kind) {
    case 'create':
      return await undoCreate(cfg, row, after)
    case 'hard_delete':
      return await undoHardDelete(cfg, row, after)
    case 'soft_delete':
      return await undoSoftDelete(cfg, row, before)
    default:
      return await undoFields(cfg, row, before)
  }
}
