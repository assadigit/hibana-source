// src/routes/mcp/journal.ts — MCP v2 Phase 2: the DISPATCH-layer journal hook +
// the snapshot helpers (HIBANA-MCP-TOKENS-SPEC.md §11: "one place, in the dispatch
// layer where audit already hooks, so approval-applied writes journal at APPLY time").
//
// The hook wraps every mutating WriteTool run in dispatchTool:
//   1. BEFORE the run: snapshot the target row (the tool's targetOf already names it).
//   2. AFTER a successful run: re-snapshot, DIFF the two, and write ONE mcp_actions
//      row — kind from the tool's metadata (create/update/move/soft_delete/
//      hard_delete/status_change), before_json = the changed fields' OLD values,
//      after_json = the NEW ones (the FULL row on creates and hard deletes, V8/§7.4),
//      after_version = the post-write updated_at (T4's undo conflict check).
//
// The generic diff keeps every tool honest without per-tool snapshot plumbing: a
// field-level before/after is exactly what update-undo restores, a full-row after
// is exactly what create-undo/hard-delete-undo need. hard_delete_item journals
// ITSELF inside its delete transaction (harddelete.ts) — the hook defers to it
// (out.journalSelf).
//
// Layer law: routes/mcp may import services + domain cores; the WRITER lives in
// services/mcp/journal.ts (pure DB) and the UNDO CORES in routes/mcp/undo.ts.

import type { Config, Db } from '../../types'
import type { McpAuth } from '../../services/mcp/types'
import { journalAgent, type JournalDraft, type JournalKind } from '../../services/mcp/journal'
import type { WriteTool, DispatchOut } from './dispatch'

/** target_type → table (the journal's data home). 'folder' needs the area to
 *  disambiguate note_folders vs spark_folders. Null = not a journalable table. */
export function tableFor(targetType: string, area?: string | null): string | null {
  switch (targetType) {
    case 'project': case 'idea': return 'projects'
    case 'task': return 'dev_tasks'
    case 'todo': return 'sadhana_tasks'
    case 'note': return 'vault_notes'
    case 'sticky': return 'quick_notes'
    case 'hurdle': return 'hurdles'
    case 'folder': return area === 'ideas' ? 'spark_folders' : 'note_folders'
    default: return null
  }
}

/** The ownership WHERE fragment per table (rule 1: every read is user-scoped —
 *  dev_tasks/hurdles are project-scoped, so the subquery carries the ownership). */
function ownedSql(table: string): { where: string; params: unknown[] } | null {
  switch (table) {
    case 'projects': case 'vault_notes': case 'sadhana_tasks': case 'quick_notes': case 'note_folders': case 'spark_folders':
      return { where: 'user_id = ?', params: [] }
    case 'dev_tasks': case 'hurdles':
      return { where: 'project_id IN (SELECT id FROM projects WHERE user_id = ?)', params: [] }
    default:
      return null
  }
}

/** SELECT * one row as a plain record (the §12.5 rule: snapshots and re-inserts
 *  ride SELECT * + column-name-built SQL, never a fixed column list, so later
 *  migrations can't silently break them). Null when absent/foreign. */
export async function snapshotRow(db: Db, table: string, id: string, userId: string): Promise<Record<string, unknown> | null> {
  const owned = ownedSql(table)
  if (!owned) return null
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM ${table} WHERE id = ? AND ${owned.where} LIMIT 1`,
    [id, userId],
  )
  return rows.length ? rows[0] : null
}

/** Tables with no updated_at column (no version → T4 checks skip for them; the
 *  undo restore must not stamp one either). M16 removed 'hurdles' (migration
 *  0077 gave it the column): the undo restore now stamps the restore — the
 *  S05 law, a restore IS a visible mutation — and versionOf serves the live
 *  stamp to the T4 chain. spark_folders stays until its own stamping round. */
export const NO_VERSION_TABLES = new Set(['spark_folders'])

/** The target's live updated_at (the version for T4 checks). Null when the row is
 *  gone or the table has no updated_at (spark folders). */
export async function versionOf(db: Db, targetType: string, targetId: string, userId: string, area?: string | null): Promise<string | null> {
  const table = tableFor(targetType, area)
  if (!table || NO_VERSION_TABLES.has(table)) return null
  const owned = ownedSql(table)
  if (!owned) return null
  const rows = await db.query<{ updated_at: string | null }>(
    `SELECT updated_at FROM ${table} WHERE id = ? AND ${owned.where} LIMIT 1`,
    [targetId, userId],
  )
  return rows.length ? (rows[0].updated_at ?? null) : null
}

/** The fields whose values differ between two snapshots (null/absent aware). */
export function diffFields(before: Record<string, unknown> | null, after: Record<string, unknown> | null): { changed: boolean; keys: string[] } {
  if (before == null || after == null) return { changed: true, keys: [] }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  const out: string[] = []
  for (const k of keys) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out.push(k)
  }
  return { changed: out.length > 0, keys: out }
}

// --- the dispatch-layer hook ----------------------------------------------------------------

/** Which journal kind does this tool produce? Write tools declare create/update/
 *  move via journalKind; the delete/status kinds come from tool.kind. Read-ish
 *  tools (list_todos, get_change_status — kind 'write' with NO journalKind)
 *  return null and never journal. */
export function journalKindOf(tool: WriteTool): JournalKind | null {
  if (tool.kind === 'soft_delete' || tool.kind === 'hard_delete' || tool.kind === 'status_change') return tool.kind
  if (tool.kind === 'write' && tool.journalKind) return tool.journalKind
  return null
}

/** The pre-run snapshot: undefined when the tool is not journalable; null when the
 *  target has no id yet (creates) or its table is not journalable. */
export async function beforeJournalSnapshot(
  db: Db,
  tool: WriteTool,
  args: Record<string, unknown>,
  area: string | null,
  userId: string,
): Promise<Record<string, unknown> | null | undefined> {
  if (journalKindOf(tool) === null) return undefined
  if (tool.kind === 'hard_delete') return null // the tool self-journals in its own tx
  const target = tool.targetOf(args)
  if (!target.id) return null
  const table = tableFor(target.type, area)
  if (!table) return null
  return await snapshotRow(db, table, target.id, userId)
}

/** The before/after pair for one journaled outcome (§7.4's shapes):
 *  creates → the full new row; row-gone soft deletes → the full BEFORE row (the
 *  re-insert recovery) + where it went; everything else → the changed fields'
 *  old and new values (the DIFF). Null/null = nothing to journal. */
function snapshotsFor(
  kind: JournalKind,
  beforeSnap: Record<string, unknown> | null | undefined,
  afterSnap: Record<string, unknown> | null,
): { before: Record<string, unknown> | null; after: Record<string, unknown> | null; changed: boolean } {
  if (kind === 'create') return { before: null, after: afterSnap, changed: afterSnap != null }
  if (afterSnap == null && beforeSnap != null) {
    // The row is GONE: a task soft delete moved it to the archive shelf.
    return { before: beforeSnap, after: { went_to: 'archive' }, changed: true }
  }
  if (beforeSnap == null) {
    // No pre-run target — journal the full after row; undo soft-deletes by id.
    return { before: null, after: afterSnap, changed: afterSnap != null }
  }
  const diff = diffFields(beforeSnap, afterSnap)
  if (!diff.changed) return { before: null, after: null, changed: false } // a no-op run changed nothing
  const pick = (snap: Record<string, unknown> | null): Record<string, unknown> | null => {
    if (snap == null) return null
    const o: Record<string, unknown> = {}
    for (const k of diff.keys) o[k] = snap[k]
    return o
  }
  return { before: pick(beforeSnap), after: pick(afterSnap), changed: true }
}

/** The post-run journal write. Skips: dry-runs (§8.1 — no data change), idempotent
 *  replays (out.journalSkip — the first run already journaled), self-journaled
 *  tools (hard delete), non-ok results (denials/errors journal nothing — those
 *  stay in the lightweight audit log, T7), and empty diffs (a no-op run changed
 *  nothing, so there is nothing to undo). Failures are swallowed (the mutation
 *  already applied — the journalAgent contract). */
export async function journalOutcome(
  cfg: Config,
  auth: McpAuth,
  input: {
    tool: WriteTool
    toolName: string
    args: Record<string, unknown>
    out: DispatchOut
    area: string | null
    beforeSnap: Record<string, unknown> | null | undefined
  },
): Promise<void> {
  const kind = journalKindOf(input.tool)
  if (kind === null) return
  if (input.args.dry_run === true) return
  if (input.out.journalSkip) return
  if (input.out.journalSelf) return
  if (input.out.audit.result !== 'ok') return
  const targetType = input.out.audit.targetType ?? ''
  const targetId = input.out.audit.targetId ?? null
  if (!targetType || !targetId) return
  const table = tableFor(targetType, input.area)
  if (!table) return
  const afterSnap = await snapshotRow(cfg.db, table, targetId, auth.grant.userId)
  const pair = snapshotsFor(kind, input.beforeSnap, afterSnap)
  if (!pair.changed && !input.out.journalNote) return
  const draft: JournalDraft = {
    userId: auth.grant.userId,
    grantId: auth.grant.id,
    grantName: auth.grant.name,
    tool: input.toolName,
    kind,
    area: input.area ?? input.tool.area ?? '',
    targetType,
    targetId,
    projectId: input.out.audit.projectId ?? null,
    before: pair.before,
    after: pair.after,
    afterVersion: (afterSnap?.updated_at as string | undefined) ?? null,
    summary: input.out.summary,
  }
  if (input.out.journalNote) {
    draft.after = { ...(draft.after ?? {}), ...input.out.journalNote }
  }
  await journalAgent(cfg.db, draft)
}

/** The extra data a tool wants merged into after_json (add_hurdle's multi-id undo). */
export type { JournalKind }
