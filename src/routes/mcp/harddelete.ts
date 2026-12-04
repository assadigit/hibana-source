// src/routes/mcp/harddelete.ts — MCP v2 Phase 2: the HARD delete cores + the
// hard_delete_item tool (HIBANA-MCP-TOKENS-SPEC.md §11, V8).
//
// V8 semantics (Ali's corrected decision, pinned in engine.ts — never re-litigate):
// hard delete applies IMMEDIATELY on ANY grant mode. No approval step, no trash,
// no archive shelf — the verb checkbox is the explicit trust grant. The FULL row
// snapshot is journaled IN THE SAME transaction as the DELETE (journalAgentTx):
// that snapshot, recoverable from the activity log for the 7-day window, IS the
// safety net (undo re-inserts the row byte-exact; §7.4's hard_delete row).
//
// Per-type semantics mirror the app's own erase paths exactly (RECON §12.4):
//   task  → the WEB task delete: plain DELETE FROM dev_tasks (tags cascade),
//           usage counts refreshed, a history row logged — MINUS the archive shelf.
//   todo  → the sadhana /hard path: satellites (tags, updates journal, recur
//           history) purged with the task in one tx.
//   note  → the vault "delete forever": DELETE FROM vault_notes.
//   idea  → the sparks force-delete: archive rows swept, the projects row deleted
//           (children cascade), screenshot bytes purged best-effort first.
//   sticky → DELETE FROM quick_notes.
//   project → NEVER (V9 — the engine drops the verb; this core refuses it too).

import type { Config } from '../../types'
import type { McpAuth } from '../../services/mcp/types'
import { journalAgentTx } from '../../services/mcp/journal'
import { writeTombstone } from '../../services/sync/tombstones' // S04 (desktop port §8.2.1)
import { refreshTagUsage, logHistory } from '../devboard-helpers'
import { purgeShotBytes } from '../../services/shotstore'
import { tableFor, snapshotRow } from './journal'
import { McpToolError } from './tools'

export type HardDeleteType = 'task' | 'todo' | 'note' | 'idea' | 'sticky'

export const HARD_DELETE_TYPES: readonly HardDeleteType[] = ['task', 'todo', 'note', 'idea', 'sticky']

/** The area each hard-deletable type belongs to (§7.3 — projects are absent by V9). */
const AREA_OF: Record<HardDeleteType, string> = { task: 'tasks', todo: 'todo', note: 'notes', idea: 'ideas', sticky: 'sticky' }

/** The per-type DELETE statements — each mirrors the app's own erase path
 *  (RECON §12.4): task = the web delete (tags cascade, usage refreshed, history
 *  logged — minus the archive shelf); todo = the sadhana /hard satellites purge;
 *  idea = the sparks force-delete (bytes first, archives swept with the row);
 *  note/sticky = the row, gone. The journal row rides the SAME tx (V8). */
async function eraseForType(cfg: Config, auth: McpAuth, targetType: HardDeleteType, targetId: string, snapshot: Record<string, unknown>, journalDraft: Parameters<typeof journalAgentTx>[1]): Promise<void> {
  const db = cfg.db
  const userId = auth.grant.userId
  const table = tableFor(targetType)!
  const now = new Date()
  if (targetType === 'task') {
    const linked = await db.query<{ tag_id: string }>('SELECT tag_id FROM dev_task_tags WHERE task_id = ?', [targetId])
    await db.transaction(async (tx) => {
      journalAgentTx(tx, journalDraft, auth.grant.name, now)
      tx.sql('DELETE FROM dev_tasks WHERE id = ?', [targetId])
      // S04 (desktop port §8.2.1): the MCP hard delete writes the same dev_task
      // tombstone as the web delete — one ledger, every surface (spec §8.2.1
      // "every delete path").
      writeTombstone(tx, userId, 'dev_task', targetId, now.toISOString())
    })
    await refreshTagUsage(cfg, linked.map((r) => r.tag_id))
    await logHistory(cfg, String(snapshot.project_id), `Task removed (hard delete): ${String(snapshot.title ?? '')}`.slice(0, 200))
    return
  }
  if (targetType === 'todo') {
    await db.transaction(async (tx) => {
      journalAgentTx(tx, journalDraft, auth.grant.name, now)
      tx.sql('DELETE FROM sadhana_tags WHERE task_id = ?', [targetId])
      tx.sql('DELETE FROM sadhana_updates WHERE task_id = ?', [targetId])
      tx.sql('DELETE FROM sadhana_recur_history WHERE task_id = ?', [targetId])
      tx.sql('DELETE FROM sadhana_tasks WHERE id = ? AND user_id = ?', [targetId, userId])
      // S05 (desktop port §8.2.1): the sadhana_task tombstone — the app's /hard
      // route's twin (the satellites ride the task's row like S04's cascades).
      writeTombstone(tx, userId, 'sadhana_task', targetId, now.toISOString())
    })
    return
  }
  if (targetType === 'idea') {
    // Bytes best-effort first (their storage keys become unfindable after the row goes).
    try { await purgeShotBytes(cfg, [targetId]) } catch { /* already gone */ }
    await db.transaction(async (tx) => {
      journalAgentTx(tx, journalDraft, auth.grant.name, now)
      tx.sql('DELETE FROM project_archives WHERE project_id = ?', [targetId])
      tx.sql('DELETE FROM projects WHERE id = ? AND user_id = ?', [targetId, userId])
      // S04 (desktop port §8.2.1): the idea IS a projects row — the same `project`
      // tombstone the app's spark force-delete writes (the projects table is S04's
      // family; the cascading children ride the project's tombstone).
      writeTombstone(tx, userId, 'project', targetId, now.toISOString())
    })
    return
  }
  const userScoped = table === 'vault_notes' || table === 'quick_notes'
  await db.transaction(async (tx) => {
    journalAgentTx(tx, journalDraft, auth.grant.name, now)
    tx.sql(`DELETE FROM ${table} WHERE id = ?${userScoped ? ' AND user_id = ?' : ''}`, userScoped ? [targetId, userId] : [targetId])
    // S05 (desktop port §8.2.1): the note/sticky hard deletes write their
    // tombstones in the SAME tx — the app's vault-purge twin + the sticky's
    // row (quick_notes has no app-side hard-delete path; this is the only one,
    // and its tombstone is the delta's only signal for the row).
    writeTombstone(tx, userId, table === 'vault_notes' ? 'vault_note' : 'quick_note', targetId, now.toISOString())
  })
}

/** The atomic erase: full-row snapshot journaled + the row deleted in ONE tx
 *  (V8's "the snapshot IS the recovery" — it can never lag the delete). */
export async function hardDeleteCore(
  cfg: Config,
  auth: McpAuth,
  targetType: HardDeleteType,
  targetId: string,
): Promise<{ snapshot: Record<string, unknown> }> {
  const table = tableFor(targetType)
  if (!table) throw new McpToolError('VALIDATION', 'This type cannot be hard-deleted.')
  const snapshot = await snapshotRow(cfg.db, table, targetId, auth.grant.userId)
  if (!snapshot) throw new McpToolError('NOT_FOUND', 'Not found.')
  const title = targetType === 'note' ? String(snapshot.title ?? 'Untitled') : String(snapshot.title ?? '')
  const journalDraft = {
    userId: auth.grant.userId, grantId: auth.grant.id, grantName: auth.grant.name,
    tool: 'hard_delete_item', kind: 'hard_delete' as const,
    area: AREA_OF[targetType],
    targetType, targetId,
    projectId: (snapshot.project_id as string | null) ?? null,
    before: null, after: snapshot, afterVersion: null,
    summary: `hard-deleted ${targetType} "${title.slice(0, 40)}" — the full snapshot is the 7-day recovery`,
  }
  await eraseForType(cfg, auth, targetType, targetId, snapshot, journalDraft)
  return { snapshot }
}

/** The tool-facing wrapper: validation + the plain-language response shape.
 *  The dispatcher never calls this for 'project' (engine refuses the verb); the
 *  belt-and-braces VALIDATION check below keeps the contract if that ever drifts. */
export async function runHardDeleteTool(cfg: Config, auth: McpAuth, args: Record<string, unknown>): Promise<{
  result: Record<string, unknown>
  summary: string
  audit: { result: 'ok'; summary: string; targetType: string; targetId: string; targetTitle?: string; projectId?: string | null }
  journalSelf: true
}> {
  const type = args.type
  const id = args.id
  if (typeof type !== 'string' || typeof id !== 'string' || !id) {
    throw new McpToolError('VALIDATION', 'type (task|todo|note|idea|sticky) and id are required.')
  }
  if (!HARD_DELETE_TYPES.includes(type as HardDeleteType)) {
    throw new McpToolError('VALIDATION', 'Projects are protected — they can never be hard-deleted (they archive instead). type must be task, todo, note, idea or sticky.')
  }
  const { snapshot } = await hardDeleteCore(cfg, auth, type as HardDeleteType, id)
  const title = type === 'note' ? String(snapshot.title ?? 'Untitled') : String(snapshot.title ?? '')
  return {
    result: {
      ok: true, deleted: true, type, id,
      recoverable_until: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      recovery: 'The full snapshot lives in the activity log for 7 days — undo from there restores it exactly.',
    },
    summary: `${cap(type)} "${title.slice(0, 40)}" hard-deleted — recoverable for 7 days from the activity log.`,
    audit: { result: 'ok', summary: `hard-deleted ${type} "${title.slice(0, 40)}"`, targetType: type, targetId: id, targetTitle: title.slice(0, 80), projectId: (snapshot.project_id as string | null) ?? null },
    journalSelf: true,
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
