// src/routes/mcp/approvals.ts — MCP Phase 4: the Approval inbox (spec §7.5).
//
// List / approve / reject the pending changes an approval-mode token queued.
// Approve re-dispatches the STORED proposal through the same dispatcher with
// approved=true — permissions re-checked LIVE, the version re-checked against
// the target's current state (a stale target answers CONFLICT, surfaced for
// Ali to see and decide). Nothing here is reachable with an MCP token: it all
// sits behind the session-authed admin API.

import type { Config } from '../../types'
import { loadGrant } from '../../services/mcp/grants'
import { authenticate } from '../../services/mcp/tokens'
import type { Db } from '../../db/types'
import { dispatchTool } from './dispatch'
import { McpToolError } from './tools'
import { auditMcp } from '../../services/mcp/grants'

export interface PendingRow {
  id: string
  grant_id: string
  tool: string
  target_type: string
  target_id: string
  target_title: string
  project_id: string | null
  proposed_json: string
  before_version: string | null
  summary: string
  status: string
  created_at: string
  expires_at: string
  decided_at: string | null
}

export async function listPending(db: Db, userId: string): Promise<PendingRow[]> {
  return db.query<PendingRow>(
    "SELECT id, grant_id, tool, target_type, target_id, target_title, project_id, proposed_json, before_version, summary, status, created_at, expires_at, decided_at FROM mcp_pending_changes WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 100",
    [userId],
  )
}

export interface ApproveOutcome {
  ok: boolean
  state: 'applied' | 'conflict' | 'rejected-by-permissions' | 'gone'
  detail: string
}

/** Approve one pending change: re-check everything live, then apply. */
export async function approvePending(cfg: Config, userId: string, changeId: string): Promise<ApproveOutcome> {
  const rows = await cfg.db.query<PendingRow & { user_id: string }>(
    "SELECT * FROM mcp_pending_changes WHERE id = ? AND user_id = ? AND status = 'pending'",
    [changeId, userId],
  )
  if (!rows.length) return { ok: false, state: 'gone', detail: 'This change is no longer pending.' }
  const row = rows[0]

  // The grant is re-loaded LIVE (an edit or revoke since the proposal applies now).
  const grant = await loadGrant(cfg.db, userId, row.grant_id)
  if (!grant || grant.revokedAt !== null) return { ok: false, state: 'rejected-by-permissions', detail: 'The access that proposed this was revoked.' }

  // A synthetic McpAuth for the dispatcher (the token row is bookkeeping here —
  // the approve action runs as the OWNER's decision on the grant's authority).
  const auth = {
    token: { id: 'approval', grant_id: grant.id, user_id: userId, token_hash: '', prefix: 'approve', last4: '…', created_at: '', last_used_at: null, revoked_at: null },
    grant,
    enabled: true,
    userActive: true,
  }
  let args: Record<string, unknown> = {}
  try {
    args = JSON.parse(row.proposed_json) as Record<string, unknown>
  } catch {
    return { ok: false, state: 'gone', detail: 'The stored proposal is unreadable.' }
  }
  // §7.5 stale-target detection: when the agent did not send expected_updated_at,
  // the proposal captured the target's version SERVER-SIDE (before_version) —
  // inject it so the core's version check trips CONFLICT if the target moved.
  if (!args.expected_updated_at && row.before_version) {
    args = { ...args, expected_updated_at: row.before_version }
  }

  try {
    const out = await dispatchTool(cfg, auth, row.tool, args, { approved: true })
    if (out.audit.result === 'denied') {
      await decide(cfg.db, changeId, 'rejected')
      return { ok: false, state: 'rejected-by-permissions', detail: out.summary }
    }
    await decide(cfg.db, changeId, 'approved')
    await auditMcp(cfg.db, {
      userId, grantId: grant.id, grantName: `${grant.name} (approved)`, tool: row.tool,
      targetType: row.target_type, targetId: row.target_id, targetTitle: row.target_title,
      projectId: row.project_id, result: 'ok', summary: `APPROVED: ${out.audit.summary}`.slice(0, 500),
    })
    return { ok: true, state: 'applied', detail: out.summary }
  } catch (err) {
    if (err instanceof McpToolError && err.code === 'CONFLICT') {
      // §7.5: the target changed since the proposal — keep it pending so Ali can
      // see the conflict and reject, or approve again after reviewing.
      return { ok: false, state: 'conflict', detail: 'This item changed since the agent proposed it. Review the current state, then approve again or reject.' }
    }
    if (err instanceof McpToolError) {
      await decide(cfg.db, changeId, 'rejected')
      return { ok: false, state: 'rejected-by-permissions', detail: err.message }
    }
    return { ok: false, state: 'conflict', detail: 'Applying this change failed — it stays pending; try again or reject.' }
  }
}

/** Reject one pending change. */
export async function rejectPending(cfg: Config, userId: string, changeId: string): Promise<boolean> {
  const rows = await cfg.db.query<{ id: string }>(
    "SELECT id FROM mcp_pending_changes WHERE id = ? AND user_id = ? AND status = 'pending'",
    [changeId, userId],
  )
  if (!rows.length) return false
  await decide(cfg.db, changeId, 'rejected')
  return true
}

/** Approve / reject EVERY pending change from one grant (§7.5 bulk actions). */
export async function decideAllFromGrant(cfg: Config, userId: string, grantId: string, approve: boolean): Promise<{ count: number }> {
  const rows = await listPending(cfg.db, userId)
  const mine = rows.filter((r) => r.grant_id === grantId)
  let count = 0
  for (const r of mine) {
    const out = approve ? await approvePending(cfg, userId, r.id) : { ok: await rejectPending(cfg, userId, r.id) }
    if (out.ok) count++
  }
  return { count }
}

async function decide(db: Db, changeId: string, status: 'approved' | 'rejected'): Promise<void> {
  await db.execute(
    "UPDATE mcp_pending_changes SET status = ?, decided_at = ?, proposed_json = '{}' WHERE id = ? AND status = 'pending'",
    [status, new Date().toISOString(), changeId],
  )
}

// keep the authenticate import referenced for the type contract above (the
// dispatcher owns real auth; approvals ride the owner's session instead)
void authenticate
