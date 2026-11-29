// src/services/mcp/engine.ts — the ONE permission engine every MCP tool and the
// Settings "Test connectivity" call (HIBANA-MCP-SPEC §9).
//
// authorize(grant, action, target) → allow / deny(with code) / needs-approval, in
// the spec's exact order:
//   1. master switch on? token/grant active, not expired, not revoked? user active?
//   2. area level allows this action?
//   3. target is in the grant's project scope (project-tied areas) — or a global
//      area the grant explicitly opens?
//   4. special flags: delete, project-status change
//   5. (rate limit — enforced by the transport layer, which owns the IP/token keys)
//   6. a write under an approval-mode grant → needs-approval (the caller stores a
//      pending change instead of applying).
//
// PURE FUNCTION over the parsed grant: no DB, no clock reads — `now` is a
// parameter so the matrix tests are deterministic and fail-closed behavior is
// provable (any parse/lookup error upstream yields deny, never allow).

import type { McpArea, McpAreaLevel, McpErrorCode, McpGrant } from './types'
import { PROJECT_TIED_AREAS } from './types'

export type McpActionKind = 'read' | 'write' | 'delete' | 'status_change'

export interface McpAction {
  kind: McpActionKind
  /** The area the tool belongs to (ignored for status_change — always projects). */
  area: McpArea
}

export interface McpTarget {
  /** The owning project id for project-tied rows; null/undefined for global
   *  items (a to-do, an idea, a note). */
  projectId?: string | null
}

export type AuthorizeResult =
  | { ok: true; needsApproval: boolean }
  | { ok: false; code: McpErrorCode }

/** Grant expired/revoked? (check 1 — the token itself was already authenticated;
 *  the GRANT is re-checked here because edits take effect on the next request.) */
export function grantAlive(grant: McpGrant, now: Date): boolean {
  if (grant.revokedAt !== null) return false
  if (grant.expiresAt !== null && new Date(grant.expiresAt).getTime() <= now.getTime()) return false
  return true
}

/** The grant's effective level for an area ('none' for anything unparsed —
 *  fail closed on unknown areas in stored JSON). */
export function levelOf(grant: McpGrant, area: McpArea): McpAreaLevel {
  const lvl = grant.areas[area]
  return lvl === 'read' || lvl === 'write' ? lvl : 'none'
}

/** Check 3 — is this target inside the grant's project scope? Global-area targets
 *  (no project) are in scope whenever the area itself is granted (spec §5.3: the
 *  global areas default OFF for selected-projects tokens unless explicitly granted). */
export function inScope(grant: McpGrant, area: McpArea, target: McpTarget): boolean {
  if (grant.scope === 'all') return true
  const projectTied = PROJECT_TIED_AREAS.includes(area)
  if (projectTied) return target.projectId != null && grant.projectIds.has(target.projectId)
  // Global area under a selected-projects grant: allowed only via the explicit
  // area grant itself (levelOf !== 'none'), which the caller already checked —
  // so scoping here reduces to "the area is granted at all".
  return true
}

/** THE engine (spec §9). Rate limiting (check 5) lives in the transport layer. */
export function authorize(
  grant: McpGrant,
  enabled: boolean,
  userActive: boolean,
  action: McpAction,
  target: McpTarget,
  now: Date = new Date(),
): AuthorizeResult {
  // 1. master switch + liveness (fail closed on every axis).
  if (!enabled) return { ok: false, code: 'MCP_DISABLED' }
  if (!userActive) return { ok: false, code: 'UNAUTHENTICATED' }
  if (!grantAlive(grant, now)) return { ok: false, code: 'UNAUTHENTICATED' }
  if (grant.userId === '') return { ok: false, code: 'UNAUTHENTICATED' }

  // 2/3. area level + project scope.
  if (action.kind === 'status_change') {
    // S3: the separate "Allow changing project status" flag — OFF by default even
    // when write is on. Only meaningful for the projects area.
    if (levelOf(grant, 'projects') === 'none') return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, 'projects', target)) return { ok: false, code: 'NOT_FOUND' }
    if (!grant.allowStatusChange) return { ok: false, code: 'STATUS_CHANGE_NOT_ALLOWED' }
    return { ok: true, needsApproval: grant.approval === 'approval' }
  }

  const level = levelOf(grant, action.area)
  if (action.kind === 'delete') {
    if (level === 'none') return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, action.area, target)) return { ok: false, code: 'NOT_FOUND' }
    // D8: deleting is OFF by default; the flag is per token.
    if (!grant.allowDelete) return { ok: false, code: 'DELETE_NOT_ALLOWED' }
    return { ok: true, needsApproval: grant.approval === 'approval' }
  }

  if (action.kind === 'write') {
    if (level !== 'write') return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, action.area, target)) return { ok: false, code: 'NOT_FOUND' }
    return { ok: true, needsApproval: grant.approval === 'approval' }
  }

  // read
  if (level === 'none') return { ok: false, code: 'FORBIDDEN_AREA' }
  if (!inScope(grant, action.area, target)) return { ok: false, code: 'NOT_FOUND' }
  return { ok: true, needsApproval: false } // reads are never held for approval (§5.4)
}

/**
 * The COLLECTION variant (list/search/count READ tools): checks 1, 2 and the
 * read approval rule — per-target scope (check 3) is intentionally skipped
 * because the tool's QUERY enforces it (reads.ts filters every row through the
 * grant's project list; an empty selected list simply yields zero rows).
 * Single-object tools use authorize() with the target's projectId.
 * Read-only by design: write/delete/status actions are rejected here — they
 * always name a target and must go through authorize().
 */
export function authorizeCollection(
  grant: McpGrant,
  enabled: boolean,
  userActive: boolean,
  action: McpAction,
  now: Date = new Date(),
): AuthorizeResult {
  if (action.kind !== 'read') return { ok: false, code: 'FORBIDDEN_AREA' }
  if (!enabled) return { ok: false, code: 'MCP_DISABLED' }
  if (!userActive) return { ok: false, code: 'UNAUTHENTICATED' }
  if (!grantAlive(grant, now)) return { ok: false, code: 'UNAUTHENTICATED' }
  if (levelOf(grant, action.area) === 'none') return { ok: false, code: 'FORBIDDEN_AREA' }
  return { ok: true, needsApproval: false }
}

/** The tools/list filter (spec §6.1): a tool appears only when its area + kind are
 *  allowed. Write tools additionally require write level; the delete tool requires
 *  the delete flag; set_project_status requires the status flag; get_change_status
 *  only exists for approval-mode grants. */
export function toolVisible(
  grant: McpGrant,
  tool: { area: McpArea | null; kind: McpActionKind | 'status' | 'approvals' | 'always' },
): boolean {
  if (tool.kind === 'always') return true
  if (tool.kind === 'approvals') return grant.approval === 'approval'
  if (tool.kind === 'status') return grant.allowStatusChange && levelOf(grant, 'projects') !== 'none'
  if (tool.kind === 'delete') return grant.allowDelete
  const area = tool.area
  if (!area) return false
  const level = levelOf(grant, area)
  if (tool.kind === 'read') return level !== 'none'
  return level === 'write'
}
