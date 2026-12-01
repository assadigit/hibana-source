// src/services/mcp/journal.ts — MCP v2 Phase 2: the Agent Action Journal writers
// (HIBANA-MCP-TOKENS-SPEC.md §7.4/§9, table mcp_actions from migration 0073).
//
// ONE row per MUTATING action, whatever the actor (V10):
//   • journalAgent() — agent rows (PAT or connected app, direct OR approval-applied):
//     born undo_state='open' with the hard 7-day window stamped (T3), before/after
//     snapshots, and after_version for the undo conflict check (T4).
//   • journalUser()  — the owner's own web/desktop rows: attribution + light summary,
//     born not_undoable (T7 — their trash views cover recovery). Failures are logged
//     and swallowed: a broken activity row must never break the user's action (§6).
//
// Layer law: this is a SERVICE — pure DB writers only, no route imports. The undo
// CORES (which ride the domain cores in routes/) live in routes/mcp/undo.ts.
//
// T6: snapshots are capped at 256 KB per entry; an oversized entry degrades to
// not_undoable with the reason in the summary (honest degradation — notes are
// ≤200 KB by NOTE_BODY_LIMIT, so everything fits today).

import { uuid } from '../../lib/ids'
import type { Db, Tx } from '../../db/types'
import { UNDO_WINDOW_MS } from './types'

/** The journal grammar (0073's CHECK constraint, mirrored for typing). */
export type JournalKind = 'create' | 'update' | 'move' | 'soft_delete' | 'hard_delete' | 'status_change' | 'undo'
export type UndoState = 'open' | 'done' | 'expired' | 'conflicted' | 'not_undoable'

/** T6: the per-entry snapshot cap (256 KB — every current row shape fits under it). */
export const SNAPSHOT_CAP_BYTES = 262_144

/** What one journal row records — the shared draft shape every writer path fills. */
export interface JournalDraft {
  userId: string
  /** Agent rows: grant attribution (no FK — rows outlive the grant, v1 precedent). */
  grantId: string | null
  grantName: string | null
  /** The MCP tool (agents) — route name for user rows. */
  tool: string
  kind: JournalKind
  area: string
  targetType: string
  targetId: string | null
  projectId: string | null
  /** The changed fields' old values; null on creates. */
  before: Record<string, unknown> | null
  /** What was written; the FULL row snapshot on hard deletes (V8). */
  after: Record<string, unknown> | null
  /** The target's updated_at at action time → the undo conflict check (T4). */
  afterVersion: string | null
  summary: string
}

const INSERT_SQL = `INSERT INTO mcp_actions
  (id, user_id, actor_type, actor_label, grant_id, grant_name, tool, kind, area, target_type, target_id, project_id,
   before_json, after_json, after_version, summary, undo_state, undone_by_action, created_at, undo_expires_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`

/** The serialized size of the two snapshots (T6's per-ENTRY cap). */
export function snapshotBytes(draft: Pick<JournalDraft, 'before' | 'after'>): number {
  const a = draft.before == null ? 2 : JSON.stringify(draft.before).length
  const b = draft.after == null ? 2 : JSON.stringify(draft.after).length
  return a + b
}

/** The (sql, params) pair for one journal insert — shared by the direct writer and
 *  the transactional path (hard delete journals in the SAME operation as the DELETE,
 *  V8: the snapshot IS the recovery, so it can never lag the delete). `over.id`
 *  lets a caller that needs the row's id (the undo core's chain link) supply it. */
export function journalRowSql(
  draft: JournalDraft,
  actor: { type: 'agent' | 'user'; label: string },
  over: { undoState: UndoState; undoExpiresAt: string | null; createdAt: string; id?: string },
): { sql: string; params: unknown[] } {
  return {
    sql: INSERT_SQL,
    params: [
      over.id ?? uuid(), draft.userId, actor.type, actor.label, draft.grantId, draft.grantName,
      draft.tool, draft.kind, draft.area, draft.targetType, draft.targetId, draft.projectId,
      draft.before == null ? null : JSON.stringify(draft.before),
      draft.after == null ? null : JSON.stringify(draft.after),
      draft.afterVersion, draft.summary.slice(0, 500), over.undoState, over.createdAt, over.undoExpiresAt,
    ],
  }
}

/** The stamps for one agent action: born 'open' with the hard 7-day window (T3),
 *  unless the entry is oversized (T6 → not_undoable, reason in the summary) or the
 *  caller marks it undoless. */
export function agentStamps(
  draft: JournalDraft,
  now: Date,
): { undoState: UndoState; undoExpiresAt: string | null; summary: string } {
  if (snapshotBytes(draft) > SNAPSHOT_CAP_BYTES) {
    return {
      undoState: 'not_undoable',
      undoExpiresAt: new Date(now.getTime() + UNDO_WINDOW_MS).toISOString(),
      summary: `${draft.summary} (snapshot too large to keep reversible — logged for the record only)`.slice(0, 500),
    }
  }
  return { undoState: 'open', undoExpiresAt: new Date(now.getTime() + UNDO_WINDOW_MS).toISOString(), summary: draft.summary.slice(0, 500) }
}

/** Append ONE agent action row. Returns the row's undo_state ('open' or the T6
 *  'not_undoable' degradation), or null when the write failed — failures are
 *  swallowed (the auditMcp precedent: observability must never fail a request;
 *  the mutation already applied). */
export async function journalAgent(db: Db, draft: JournalDraft, now: Date = new Date()): Promise<UndoState | null> {
  try {
    const stamps = agentStamps(draft, now)
    const row = journalRowSql(
      { ...draft, summary: stamps.summary },
      { type: 'agent', label: draft.grantName ?? 'agent' },
      { undoState: stamps.undoState, undoExpiresAt: stamps.undoExpiresAt, createdAt: now.toISOString() },
    )
    await db.execute(row.sql, row.params)
    return stamps.undoState
  } catch {
    return null // a lost journal row loses undo for that action, never the action itself
  }
}

/** The transactional variant (hard delete): returns the queued statement so the
 *  caller enqueues it in the SAME tx as the DELETE — the snapshot can never lag
 *  the delete (V8's recovery contract). */
export function journalAgentTx(
  tx: Tx,
  draft: JournalDraft,
  grantName: string | null,
  now: Date = new Date(),
): void {
  const stamps = agentStamps(draft, now)
  const row = journalRowSql(
    { ...draft, summary: stamps.summary },
    { type: 'agent', label: grantName ?? 'agent' },
    { undoState: stamps.undoState, undoExpiresAt: stamps.undoExpiresAt, createdAt: now.toISOString() },
  )
  tx.sql(row.sql, row.params)
}

// --- user rows (V10, T7) -----------------------------------------------------------------

export interface UserJournalInput {
  userId: string
  /** The web route's name (e.g. "PATCH /api/notes/:id") — user rows carry route names. */
  route: string
  kind: JournalKind
  area: string
  targetType: string
  targetId: string | null
  projectId: string | null
  /** Best-effort cheap snapshots (whatever the route already loaded — T7). */
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  summary: string
  /** "You (web)" or "You (desktop)" — the §12.2 attribution signal. */
  via: 'web' | 'desktop'
}

/** The §12.2 desktop-request identification: an explicit X-Hibana-Client header
 *  wins (Phase 6 adds it to the desktop's Go client); the interim UA fallback
 *  covers the currently deployed desktop build. Display-only, never security. */
export function userActorFromSignals(clientHeader: string | null | undefined, userAgent: string | null | undefined): 'web' | 'desktop' {
  if (clientHeader && clientHeader.toLowerCase() === 'desktop') return 'desktop'
  if (userAgent && /^Go-http-client\//.test(userAgent)) return 'desktop'
  return 'web'
}

/** Append ONE user-action row: born not_undoable (T7 — the module trash views cover
 *  the user's recovery; user-row undo is a v3 candidate). Swallowed failures. */
export async function journalUser(db: Db, input: UserJournalInput, now: Date = new Date()): Promise<void> {
  try {
    const row = journalRowSql(
      {
        userId: input.userId, grantId: null, grantName: null, tool: input.route, kind: input.kind,
        area: input.area, targetType: input.targetType, targetId: input.targetId, projectId: input.projectId,
        before: input.before ?? null, after: input.after ?? null, afterVersion: null,
        summary: input.summary.slice(0, 500),
      },
      { type: 'user', label: input.via === 'desktop' ? 'You (desktop)' : 'You (web)' },
      { undoState: 'not_undoable', undoExpiresAt: null, createdAt: now.toISOString() },
    )
    await db.execute(row.sql, row.params)
  } catch {
    // §6: a broken activity row must never break the user's action
  }
}

// --- retention (T3/§9: rides mcpSweep) ----------------------------------------------------

export interface JournalSweepResult {
  /** open/conflicted rows whose window passed — flipped to 'expired'. */
  journalExpired: number
  /** rows past undo_expires_at whose JSONs were pruned (summary-only afterwards). */
  journalPruned: number
  /** rows older than the 90-day audit retention, deleted. */
  journalDeleted: number
}

/** The journal's retention pass: the undo window prunes snapshots (the row keeps its
 *  summary for the 90-day audit view), the 90-day clock deletes the row. Idempotent,
 *  cheap (indexed columns), called from mcpSweep on the existing cron/lazy wiring. */
export async function pruneJournal(db: Db, now: Date = new Date()): Promise<JournalSweepResult> {
  const nowIso = now.toISOString()
  const expired = await db.execute(
    "UPDATE mcp_actions SET undo_state = 'expired' WHERE undo_state IN ('open','conflicted') AND undo_expires_at IS NOT NULL AND undo_expires_at <= ?",
    [nowIso],
  )
  const pruned = await db.execute(
    'UPDATE mcp_actions SET before_json = NULL, after_json = NULL WHERE undo_expires_at IS NOT NULL AND undo_expires_at <= ? AND (before_json IS NOT NULL OR after_json IS NOT NULL)',
    [nowIso],
  )
  const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString()
  const deleted = await db.execute('DELETE FROM mcp_actions WHERE created_at < ?', [cutoff])
  return { journalExpired: expired.changes, journalPruned: pruned.changes, journalDeleted: deleted.changes }
}
