// src/services/mcp/grants.ts — the grant registry (spec §5.5/§7.2/§7.4; v2 per
// HIBANA-MCP-TOKENS-SPEC.md §9/T2).
//
// CRUD over mcp_grants + mcp_grant_projects behind the Db interface (portable:
// D1 and node:sqlite). Grants are the ONE permission record for PATs and
// connected apps; every edit is live on the next request because the MCP auth
// path re-loads the grant per request (tokens.ts).
//
// v2 (T2): the verb matrix is the truth; `verbs_json` is written on every EDIT
// while `areas_json` (the v1 level view) is kept in sync for old readers.
// Legacy rows (verbs_json NULL) derive their matrix at read time — zero data
// rewrites, fail closed.

import { sha256Hex } from '../../lib/crypto'
import { uuid } from '../../lib/ids'
import type { Db } from '../../db/types'
import type { McpArea, McpAreaLevel, McpGrant, McpGrantRow, McpVerbs, ProjectScope, ApprovalMode, VerbInput } from './types'
import { MCP_AREAS } from './types'
import { areasViewOf, matrixOf, normalizeVerbs, serializeVerbs } from './engine'
import { pruneJournal } from './journal'

export interface GrantInput {
  name: string
  /** The v2 truth (preferred): the sparse verb matrix. */
  verbs?: VerbInput
  /** The v1 legacy path (admin API until Phase 3): levels + the global flags —
   *  the matrix is derived exactly as T2 specifies. */
  areas?: Partial<Record<McpArea, McpAreaLevel>>
  scope: ProjectScope
  projectIds?: string[]
  allowDelete?: boolean
  allowStatusChange?: boolean
  approval?: ApprovalMode
  /** Expiry in days from now; 0/null = never. */
  expiryDays?: number | null
}

/** Parse a stored row into the engine-ready grant (scope rows loaded separately).
 *  verbs_json present → normalized matrix; NULL → the legacy derivation (T2).
 *  The v1 `areas` view always derives FROM the matrix so both columns read
 *  consistently whatever their source. */
export function parseGrant(row: McpGrantRow, projectIds: string[] = []): McpGrant {
  const verbs: McpVerbs = matrixOf(row)
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    verbs,
    areas: areasViewOf(verbs),
    scope: row.project_scope === 'selected' ? 'selected' : 'all',
    projectIds: new Set(projectIds),
    allowDelete: row.allow_delete === 1,
    allowStatusChange: row.allow_status_change === 1,
    approval: row.approval_mode === 'approval' ? 'approval' : 'direct',
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  }
}

function expiryIso(days: number | null | undefined): string | null {
  if (!days) return null
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
}

/** The stored shape of a grant input: the normalized verb matrix + the v1
 *  level view kept in sync (T2's both-columns contract — every EDIT writes
 *  both, whichever input path it came from). */
function storedShapes(input: GrantInput): { verbsJson: string; areasJson: string } {
  const verbs = input.verbs != null
    ? normalizeVerbs(input.verbs)
    : legacyShapes(input)
  return { verbsJson: serializeVerbs(verbs), areasJson: JSON.stringify(areasViewOf(verbs)) }
}

/** The v1 input path (levels + flags) → the derived matrix (T2 derivation). */
function legacyShapes(input: GrantInput): McpVerbs {
  const raw: { verbs_json: null; areas_json: string; allow_delete: 0 | 1; allow_status_change: 0 | 1 } = {
    verbs_json: null,
    areas_json: JSON.stringify(input.areas ?? {}),
    allow_delete: input.allowDelete ? 1 : 0,
    allow_status_change: input.allowStatusChange ? 1 : 0,
  }
  return matrixOf(raw)
}

/** Create a grant + its selected-projects rows in one write batch. */
export async function createGrant(db: Db, userId: string, input: GrantInput): Promise<string> {
  const id = uuid()
  const now = new Date().toISOString()
  const { verbsJson, areasJson } = storedShapes(input)
  await db.transaction(async (tx) => {
    tx.sql(
      `INSERT INTO mcp_grants (id, user_id, name, areas_json, verbs_json, project_scope, allow_delete, allow_status_change, approval_mode, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, userId, input.name, areasJson, verbsJson, input.scope,
        input.allowDelete ? 1 : 0, input.allowStatusChange ? 1 : 0,
        input.approval === 'approval' ? 'approval' : 'direct',
        expiryIso(input.expiryDays), now, now,
      ],
    )
    for (const pid of input.scope === 'selected' ? input.projectIds ?? [] : []) {
      tx.sql('INSERT OR IGNORE INTO mcp_grant_projects (grant_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?)', [id, pid, userId, now])
    }
  })
  return id
}

/** Edit a grant (live on the next request). Scope rows are replaced atomically;
 *  the projects must belong to the user (rule 1 — foreign ids are dropped, the
 *  caller surfaces the count). Returns false when the grant is not the user's. */
export async function updateGrant(db: Db, userId: string, grantId: string, input: GrantInput): Promise<boolean> {
  const owned = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM mcp_grants WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [grantId, userId])
  if (!owned[0]?.n) return false
  const now = new Date().toISOString()
  const { verbsJson, areasJson } = storedShapes(input)
  await db.transaction(async (tx) => {
    tx.sql(
      `UPDATE mcp_grants SET name = ?, areas_json = ?, verbs_json = ?, project_scope = ?, allow_delete = ?, allow_status_change = ?, approval_mode = ?, expires_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [
        input.name, areasJson, verbsJson, input.scope,
        input.allowDelete ? 1 : 0, input.allowStatusChange ? 1 : 0,
        input.approval === 'approval' ? 'approval' : 'direct',
        expiryIso(input.expiryDays), now, grantId, userId,
      ],
    )
    tx.sql('DELETE FROM mcp_grant_projects WHERE grant_id = ?', [grantId])
    for (const pid of input.scope === 'selected' ? input.projectIds ?? [] : []) {
      tx.sql('INSERT OR IGNORE INTO mcp_grant_projects (grant_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?)', [grantId, pid, userId, now])
    }
  })
  return true
}

/** Revoke a grant (its tokens die with it on the next request — the auth path
 *  checks grant.revoked_at live). Idempotent. */
export async function revokeGrant(db: Db, userId: string, grantId: string): Promise<boolean> {
  const res = await db.execute('UPDATE mcp_grants SET revoked_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [
    new Date().toISOString(), new Date().toISOString(), grantId, userId,
  ])
  return res.changes > 0
}

/** M45/B (D-227): hard-DELETE a grant — the owner's order ("a delete button for
 *  each token created, completely visible"): revoke KEEPS the row as history;
 *  delete REMOVES it. The grant row + its tokens + scope rows + pending proposals
 *  + oauth rows go in ONE transaction (the FK cascade order made explicit — the
 *  plain-Node SQLite path may run with FKs off, so the deletes are never assumed).
 *  The audit trail OUTLIVES the deletion by design (mcp_audit_log.grant_id carries
 *  no FK — 0068's own comment: "audit outlives grant deletion"); no audit row is
 *  written for user-side settings mutations (the revoke route's own precedent —
 *  the activity timeline is the AGENTS' record). Returns false when the grant is
 *  not the user's. */
export async function deleteGrant(db: Db, userId: string, grantId: string): Promise<boolean> {
  const rows = await db.query<{ name: string }>('SELECT name FROM mcp_grants WHERE id = ? AND user_id = ?', [grantId, userId])
  if (!rows.length) return false
  await db.transaction(async (tx) => {
    tx.sql('DELETE FROM mcp_tokens WHERE grant_id = ?', [grantId])
    tx.sql('DELETE FROM mcp_grant_projects WHERE grant_id = ?', [grantId])
    tx.sql('DELETE FROM mcp_pending_changes WHERE grant_id = ?', [grantId])
    tx.sql('DELETE FROM mcp_oauth_codes WHERE grant_id = ?', [grantId])
    tx.sql('DELETE FROM mcp_oauth_tokens WHERE grant_id = ?', [grantId])
    tx.sql('DELETE FROM mcp_grants WHERE id = ? AND user_id = ?', [grantId, userId])
  })
  return true
}

/** Load the engine-ready grant (row + scope rows). Null when absent/foreign. */
export async function loadGrant(db: Db, userId: string, grantId: string): Promise<McpGrant | null> {
  const rows = await db.query<McpGrantRow>('SELECT * FROM mcp_grants WHERE id = ? AND user_id = ?', [grantId, userId])
  if (!rows.length) return null
  const scopeRows = await db.query<{ project_id: string }>('SELECT project_id FROM mcp_grant_projects WHERE grant_id = ?', [grantId])
  return parseGrant(rows[0], scopeRows.map((r) => r.project_id))
}

/** List a user's grants (newest first), with live token counts for the UI. */
export async function listGrants(db: Db, userId: string): Promise<Array<McpGrantRow & { active_tokens: number }>> {
  return db.query<McpGrantRow & { active_tokens: number }>(
    `SELECT g.*, (SELECT COUNT(*) FROM mcp_tokens t WHERE t.grant_id = g.id AND t.revoked_at IS NULL) AS active_tokens
     FROM mcp_grants g WHERE g.user_id = ? ORDER BY g.created_at DESC`,
    [userId],
  )
}

/** A stable, plain-language access summary for lists/whoami (spec §7.2; v2:
 *  the verb-aware sentence — delete verbs get their own words). */
export function grantSummary(grant: McpGrant): string {
  const parts: string[] = []
  const label: Record<McpArea, string> = { projects: 'projects', tasks: 'Kanban', todo: 'to-do list', ideas: 'ideas', notes: 'notes', sticky: 'sticky notes', calendar: 'calendar', tags: 'tags' }
  const verbsOf = (a: McpArea) => grant.verbs?.[a]
  for (const area of MCP_AREAS) {
    const v = verbsOf(area)
    if (!v) continue
    if (v.write) parts.push(`change ${label[area]}`)
    else if (v.read) parts.push(`read ${label[area]}`)
  }
  const hard = MCP_AREAS.filter((a) => verbsOf(a)?.hard_delete)
  const scope = grant.scope === 'all' ? 'all projects' : `${grant.projectIds.size} selected project${grant.projectIds.size === 1 ? '' : 's'}`
  const tail = hard.length ? ` · hard delete on ${hard.map((a) => label[a]).join(', ')}` : ''
  return `${parts.length ? parts.join(', ') : 'no access'} · ${scope}${tail}`
}

// --- the master switch (S1) ---------------------------------------------------------

/** Read the per-user switch (absent row = OFF — fail closed). */
export async function mcpEnabled(db: Db, userId: string): Promise<boolean> {
  const rows = await db.query<{ enabled: 0 | 1 }>('SELECT enabled FROM mcp_settings WHERE user_id = ?', [userId])
  return rows[0]?.enabled === 1
}

/** Set the switch (upsert). Turning it off blocks all MCP requests immediately but
 *  keeps tokens (spec §7.1). */
export async function setMcpEnabled(db: Db, userId: string, enabled: boolean): Promise<void> {
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO mcp_settings (user_id, enabled, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`,
    [userId, enabled ? 1 : 0, now],
  )
}

// --- the audit log (§7.6) -----------------------------------------------------------

export interface AuditInput {
  userId: string
  grantId: string | null
  grantName?: string
  tool: string
  targetType?: string
  targetId?: string | null
  targetTitle?: string
  projectId?: string | null
  result: 'ok' | 'denied' | 'pending' | 'error'
  summary: string
}

/** Append one audit row. Self-guarded: a failed audit write NEVER fails the request
 *  (the recordError precedent). Secrets never ride these fields by construction —
 *  only tool names, ids, result codes and short excerpts. */
export async function auditMcp(db: Db, entry: AuditInput): Promise<void> {
  try {
    await db.execute(
      `INSERT INTO mcp_audit_log (id, user_id, grant_id, tool, target_type, target_id, project_id, result, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid(), entry.userId, entry.grantId, entry.tool,
        entry.targetType ?? '', entry.targetId ?? null, entry.projectId ?? null,
        entry.result, entry.summary.slice(0, 500), new Date().toISOString(),
      ],
    )
  } catch {
    // observability must never break the response
  }
}

/** The 90-day retention sweep (spec §7.6) — cheap idempotent DELETEs, run lazily
 *  from the cron tick. Also flips pending approvals whose own 7-day expires_at has
 *  passed (the 7 days are stamped into expires_at at proposal time — §7.5).
 *  v2 (§9/T3): the JOURNAL rides the same tick — pruneJournal flips expired undo
 *  windows, nulls their snapshots (the row keeps its summary for the 90-day audit
 *  view) and deletes rows past the 90-day retention. */
export async function mcpSweep(db: Db, now: Date = new Date()): Promise<{ auditDeleted: number; idemDeleted: number; pendingExpired: number; pendingDeleted: number; journalExpired: number; journalPruned: number; journalDeleted: number }> {
  const auditCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString()
  const audit = await db.execute('DELETE FROM mcp_audit_log WHERE created_at < ?', [auditCutoff])
  const idem = await db.execute('DELETE FROM mcp_idempotency WHERE created_at < ?', [auditCutoff])
  const nowIso = now.toISOString()
  const expired = await db.execute(
    "UPDATE mcp_pending_changes SET status = 'expired', decided_at = ? WHERE status = 'pending' AND expires_at <= ?",
    [nowIso, nowIso],
  )
  // Decided/expired proposals keep only their shell — the proposed content is
  // deleted once it can no longer be approved (spec §10 data-hygiene note).
  const purged = await db.execute(
    "UPDATE mcp_pending_changes SET proposed_json = '{}' WHERE status IN ('approved','rejected','expired') AND proposed_json != '{}'",
  )
  const journal = await pruneJournal(db, now)
  return { auditDeleted: audit.changes, idemDeleted: idem.changes, pendingExpired: expired.changes, pendingDeleted: purged.changes, ...journal }
}

/** Hash helper shared with the OAuth tables (Phase 3): SHA-256 hex. */
export const hashSecret = sha256Hex
