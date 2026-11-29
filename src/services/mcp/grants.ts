// src/services/mcp/grants.ts — the grant registry (spec §5.5/§7.2/§7.4).
//
// CRUD over mcp_grants + mcp_grant_projects behind the Db interface (portable:
// D1 and node:sqlite). Grants are the ONE permission record for PATs and (Phase 3)
// connected apps; every edit is live on the next request because the MCP auth path
// re-loads the grant per request (tokens.ts).

import { sha256Hex } from '../../lib/crypto'
import { uuid } from '../../lib/ids'
import type { Db } from '../../db/types'
import type { McpArea, McpAreaLevel, McpGrant, McpGrantRow, ProjectScope, ApprovalMode } from './types'
import { MCP_AREAS } from './types'

export interface GrantInput {
  name: string
  areas: Partial<Record<McpArea, McpAreaLevel>>
  scope: ProjectScope
  projectIds?: string[]
  allowDelete?: boolean
  allowStatusChange?: boolean
  approval?: ApprovalMode
  /** Expiry in days from now; 0/null = never. */
  expiryDays?: number | null
}

/** Parse a stored row into the engine-ready grant (scope rows loaded separately). */
export function parseGrant(row: McpGrantRow, projectIds: string[] = []): McpGrant {
  let areas: Partial<Record<McpArea, McpAreaLevel>> = {}
  try {
    const raw = JSON.parse(row.areas_json) as Record<string, unknown>
    for (const k of MCP_AREAS) {
      const v = raw[k]
      if (v === 'read' || v === 'write') areas[k] = v
    }
  } catch {
    areas = {} // fail closed: an unreadable grant allows nothing
  }
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    areas,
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

/** Create a grant + its selected-projects rows in one write batch. */
export async function createGrant(db: Db, userId: string, input: GrantInput): Promise<string> {
  const id = uuid()
  const now = new Date().toISOString()
  const areas = { ...input.areas }
  for (const k of MCP_AREAS) if (areas[k] === 'none') delete areas[k]
  await db.transaction(async (tx) => {
    tx.sql(
      `INSERT INTO mcp_grants (id, user_id, name, areas_json, project_scope, allow_delete, allow_status_change, approval_mode, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, userId, input.name, JSON.stringify(areas), input.scope,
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
  const areas = { ...input.areas }
  for (const k of MCP_AREAS) if (areas[k] === 'none') delete areas[k]
  await db.transaction(async (tx) => {
    tx.sql(
      `UPDATE mcp_grants SET name = ?, areas_json = ?, project_scope = ?, allow_delete = ?, allow_status_change = ?, approval_mode = ?, expires_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [
        input.name, JSON.stringify(areas), input.scope,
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

/** A stable, plain-language access summary for lists/whoami (spec §7.2). */
export function grantSummary(grant: McpGrant): string {
  const parts: string[] = []
  const label: Record<McpArea, string> = { projects: 'projects', tasks: 'Kanban', todo: 'to-do list', ideas: 'ideas', notes: 'notes', calendar: 'calendar' }
  for (const area of MCP_AREAS) {
    const lvl = grant.areas[area]
    if (lvl === 'read') parts.push(`read ${label[area]}`)
    else if (lvl === 'write') parts.push(`change ${label[area]}`)
  }
  const scope = grant.scope === 'all' ? 'all projects' : `${grant.projectIds.size} selected project${grant.projectIds.size === 1 ? '' : 's'}`
  return `${parts.length ? parts.join(', ') : 'no access'} · ${scope}`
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
 *  passed (the 7 days are stamped into expires_at at proposal time — §7.5). */
export async function mcpSweep(db: Db, now: Date = new Date()): Promise<{ auditDeleted: number; idemDeleted: number; pendingExpired: number; pendingDeleted: number }> {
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
  return { auditDeleted: audit.changes, idemDeleted: idem.changes, pendingExpired: expired.changes, pendingDeleted: purged.changes }
}

/** Hash helper shared with the OAuth tables (Phase 3): SHA-256 hex. */
export const hashSecret = sha256Hex
