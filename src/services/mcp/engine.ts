// src/services/mcp/engine.ts — the ONE permission engine every MCP tool and the
// Settings "Test connectivity" call (HIBANA-MCP-SPEC §9; v2 per
// HIBANA-MCP-TOKENS-SPEC.md §10).
//
// authorize(grant, action, target) → allow / deny(with code) / needs-approval, in
// the spec's exact order:
//   1. master switch on? token/grant active, not expired, not revoked? user active?
//   2. the area's VERB allows this action kind (v2: the per-area matrix)
//   3. target is in the grant's project scope (project-tied areas) — or a global
//      area the grant explicitly opens
//   4. approval mode — with the V8 carve-out:
//        • SOFT delete always pends (even on direct-mode grants);
//        • HARD delete never pends (immediate on any grant mode — the verb
//          checkbox is the explicit trust grant; the 7-day journal snapshot is
//          the recovery, not approval).
//   5. (rate limit — enforced by the transport layer, which owns the keys)
//   6. a write under an approval-mode grant → needs-approval (the caller stores a
//      pending change instead of applying).
//
// PURE FUNCTION over the parsed grant: no DB, no clock reads — `now` is a
// parameter so the matrix tests are deterministic and fail-closed behavior is
// provable (any parse/lookup error upstream yields deny, never allow).
//
// v2 additions (§10): normalizeVerbs (the pure matrix normalizer — parse,
// drop unknowns, enforce T1 dependencies DOWN never up, enforce §7.3
// availability, fall back to the v1 derivation when verbs_json is NULL) and
// the verb-gated toolVisible().

import type { McpArea, McpErrorCode, McpGrant, McpVerb, McpVerbs, McpVerbSet, VerbInput } from './types'
import { HARD_DELETABLE_AREAS, MCP_AREAS, MCP_VERBS, PROJECT_TIED_AREAS, WRITABLE_AREAS } from './types'

export type McpActionKind = 'read' | 'write' | 'soft_delete' | 'hard_delete' | 'status_change'

export interface McpAction {
  kind: McpActionKind
  /** The area the tool belongs to (ignored for status_change — always projects). */
  area: McpArea
}

export interface McpTarget {
  /** The owning project id for project-tied rows; null/undefined for global
   *  items (a to-do, an idea, a note, a sticky). */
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
 *  fail closed on unknown areas in stored JSON). The v1 view; the v2 engine
 *  reads verbsOf below. */
export function levelOf(grant: McpGrant, area: McpArea): 'none' | 'read' | 'write' {
  const v = grant.verbs[area]
  if (!v) return 'none'
  return v.write ? 'write' : v.read ? 'read' : 'none'
}

/** The grant's verb set for an area — fail closed on anything unknown. */
export function verbsOf(grant: McpGrant, area: McpArea): McpVerbSet {
  const v = grant.verbs?.[area]
  return {
    read: v?.read === true,
    write: v?.write === true,
    soft_delete: v?.soft_delete === true,
    hard_delete: v?.hard_delete === true,
    status_change: v?.status_change === true,
  }
}

// --- normalizeVerbs (spec §10 — THE pure matrix normalizer) -------------------------
//
// Sources, in order: an explicit sparse VerbInput (the editor/API path), a
// stored verbs_json string (the persisted matrix), or the v1 legacy shape
// (areas_json levels + the two global flags — T2's zero-rewrite derivation).
// Every path lands in the SAME normalized full matrix, and the output is never
// more permissive than the input (the property the unit matrix pins).

const EMPTY_SET: McpVerbSet = { read: false, write: false, soft_delete: false, hard_delete: false, status_change: false }

function emptyMatrix(): McpVerbs {
  const out = {} as McpVerbs
  for (const a of MCP_AREAS) out[a] = { ...EMPTY_SET }
  return out
}

/** Does this area exist in the §7.3 availability table? */
function knownArea(area: string): area is McpArea {
  return (MCP_AREAS as readonly string[]).includes(area)
}

/** T1 dependencies enforced DOWN, never up (§10: unchecking a prerequisite
 * removes its dependents; the editor auto-checks the other way — that is the
 * UI's job, never the normalizer's). */
function enforceDependencies(area: McpArea, v: McpVerbSet): void {
  if (!v.read) v.write = false // write ⇒ read
  if (!v.write) v.soft_delete = false // soft_delete ⇒ write
  if (!v.write) v.hard_delete = false // hard_delete ⇒ write
  // §7.3 availability — hard guards that override ANY input:
  if (area === 'projects') v.hard_delete = false // V9: projects are never hard-deleted
  if (!WRITABLE_AREAS.includes(area)) v.write = false // calendar/tags: read-only views
  if (!WRITABLE_AREAS.includes(area)) { v.soft_delete = false; v.hard_delete = false }
  // status_change exists only on projects (S3); OFF by default everywhere else.
  if (area !== 'projects') v.status_change = false
  // A calendar/tags area can still hold `read`; nothing else to drop.
}

/** Apply a sparse verb input onto the matrix (unknown areas/verbs dropped,
 * non-boolean values dropped — fail closed on every axis). */
function applySparse(matrix: McpVerbs, input: VerbInput | null | undefined): void {
  if (!input) return
  for (const [areaKey, verbObj] of Object.entries(input)) {
    if (!knownArea(areaKey)) continue
    const target = matrix[areaKey]
    if (verbObj == null || typeof verbObj !== 'object') continue
    for (const [verb, on] of Object.entries(verbObj)) {
      if ((MCP_VERBS as readonly string[]).includes(verb) && on === true) {
        ;(target as Record<McpVerb, boolean>)[verb as McpVerb] = true
      }
    }
  }
}

/** THE normalizer (spec §10). Pure; never more permissive than its input. */
export function normalizeVerbs(input: VerbInput | null | undefined): McpVerbs {
  const matrix = emptyMatrix()
  applySparse(matrix, input)
  for (const area of MCP_AREAS) enforceDependencies(area, matrix[area])
  return matrix
}

/** Parse a stored verbs_json (NULL/corrupt → the empty matrix; the caller
 * decides the legacy fallback). */
export function parseVerbsJson(json: string | null | undefined): McpVerbs | null {
  if (json == null) return null
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return null // fail closed: an unreadable matrix allows nothing
  }
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return null
  return normalizeVerbs(raw as VerbInput)
}

/** Serialize the matrix for storage (0073's verbs_json): sparse — only the
 * areas with at least one true verb, and inside them only the true verbs.
 * Missing = false on the read path, so the shape stays compact and tolerant. */
export function serializeVerbs(verbs: McpVerbs): string {
  const out: Record<string, Record<string, true>> = {}
  for (const area of MCP_AREAS) {
    const v = verbs[area]
    const on: Record<string, true> = {}
    for (const verb of MCP_VERBS) if (v[verb]) on[verb] = true
    if (Object.keys(on).length) out[area] = on
  }
  return JSON.stringify(out)
}

/** T2's legacy derivation: the v1 shape (areas_json levels + the two global
 * flags) → the v2 matrix. Deliberate fail-closed drops: the v1 quirk "delete
 * allowed at read level" dies here (no live token relied on it — the e2e
 * cleanup revoked every prod grant); calendar 'write' degrades to 'read'
 * (§7.3 — the derived view can never exceed the availability table). */
export function deriveVerbsFromLegacy(
  areas: Partial<Record<McpArea, unknown>>,
  allowDelete: boolean,
  allowStatusChange: boolean,
): McpVerbs {
  const matrix = emptyMatrix()
  for (const area of MCP_AREAS) {
    const lvl = areas[area]
    if (lvl === 'read' || lvl === 'write') matrix[area].read = true
    if (lvl === 'write') matrix[area].write = true
  }
  // allow_delete=1 → soft_delete on every WRITE area (and only write areas).
  if (allowDelete) {
    for (const area of WRITABLE_AREAS) {
      if (matrix[area].write) matrix[area].soft_delete = true
    }
  }
  // allow_status_change=1 → projects.status_change — only with the projects
  // area granted at all (v1 required it; preserved exactly).
  if (allowStatusChange && (matrix.projects.read || matrix.projects.write)) {
    matrix.projects.status_change = true
  }
  // §7.3 availability applied to the derivation too: a legacy calendar
  // 'write' level degrades to read (the derived view can never exceed the
  // availability table), and calendar/tags never hold write-family verbs.
  for (const area of MCP_AREAS) {
    if (!WRITABLE_AREAS.includes(area)) {
      matrix[area].write = false
      matrix[area].soft_delete = false
      matrix[area].hard_delete = false
    }
  }
  return matrix
}

/** The v1 level view of a matrix (T2's both-columns contract — edits keep
 *  areas_json in sync for old readers; 'none' entries omitted). */
export function areasViewOf(verbs: McpVerbs): Partial<Record<McpArea, 'read' | 'write'>> {
  const out: Partial<Record<McpArea, 'read' | 'write'>> = {}
  for (const area of MCP_AREAS) {
    const v = verbs[area]
    if (v.write) out[area] = 'write'
    else if (v.read) out[area] = 'read'
  }
  return out
}

/** Build the full engine-ready matrix for a grant row: verbs_json when present
 *  (normalized), else the legacy derivation. Exported for the grant service +
 *  the unit matrix. */
export function matrixOf(row: { verbs_json: string | null; areas_json: string; allow_delete: 0 | 1; allow_status_change: 0 | 1 }): McpVerbs {
  const stored = parseVerbsJson(row.verbs_json)
  if (stored) return stored
  let areas: Partial<Record<McpArea, unknown>> = {}
  try {
    areas = JSON.parse(row.areas_json) as Partial<Record<McpArea, unknown>>
  } catch {
    areas = {} // fail closed
  }
  return deriveVerbsFromLegacy(areas, row.allow_delete === 1, row.allow_status_change === 1)
}

/** Check 3 — is this target inside the grant's project scope? Global-area targets
 *  (no project) are in scope whenever the area itself is granted (spec §5.3: the
 *  global areas default OFF for selected-projects tokens unless explicitly granted). */
export function inScope(grant: McpGrant, area: McpArea, target: McpTarget): boolean {
  if (grant.scope === 'all') return true
  const projectTied = PROJECT_TIED_AREAS.includes(area)
  if (projectTied) return target.projectId != null && grant.projectIds.has(target.projectId)
  // Global area under a selected-projects grant: allowed only via the explicit
  // area grant itself (a verb on the area), which the caller already checked —
  // so scoping here reduces to "the area is granted at all".
  return true
}

/** THE engine (spec §9 + v2 §10). Rate limiting (check 5) lives in the
 *  transport layer. V8 semantics are pinned here: soft_delete actions ALWAYS
 *  need approval (any grant mode), hard_delete actions NEVER pend (immediate,
 *  any grant mode). */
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

  // 2/3. verb + area, then project scope.
  const verbs = verbsOf(grant, action.area)
  const areaGranted = verbs.read || verbs.write

  if (action.kind === 'status_change') {
    // S3: the projects-only extra flag — OFF by default even with write.
    if (levelOf(grant, 'projects') === 'none') return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, 'projects', target)) return { ok: false, code: 'NOT_FOUND' }
    if (!verbsOf(grant, 'projects').status_change) return { ok: false, code: 'STATUS_CHANGE_NOT_ALLOWED' }
    // Approval semantics preserved from v1 (§7.5: only the DELETE verbs carry
    // fixed V8 semantics; status writes stay mode-gated).
    return { ok: true, needsApproval: grant.approval === 'approval' }
  }

  if (action.kind === 'soft_delete') {
    if (!areaGranted) return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, action.area, target)) return { ok: false, code: 'NOT_FOUND' }
    if (!verbs.soft_delete) return { ok: false, code: 'DELETE_NOT_ALLOWED' }
    // V8: soft delete ALWAYS pends for the owner's approval — even on
    // direct-mode grants. Approve → the module trash; reject → nothing.
    return { ok: true, needsApproval: true }
  }

  if (action.kind === 'hard_delete') {
    if (!areaGranted) return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, action.area, target)) return { ok: false, code: 'NOT_FOUND' }
    if (!verbs.hard_delete) return { ok: false, code: 'HARD_DELETE_NOT_ALLOWED' }
    // V8: hard delete applies IMMEDIATELY on ANY grant mode — the verb
    // checkbox is the explicit trust grant; the journaled full-row snapshot
    // (7-day window) is the recovery, not approval.
    return { ok: true, needsApproval: false }
  }

  if (action.kind === 'write') {
    if (!areaGranted) return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!verbs.write) return { ok: false, code: 'FORBIDDEN_AREA' }
    if (!inScope(grant, action.area, target)) return { ok: false, code: 'NOT_FOUND' }
    return { ok: true, needsApproval: grant.approval === 'approval' }
  }

  // read
  if (!verbs.read) return { ok: false, code: 'FORBIDDEN_AREA' }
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
  if (!verbsOf(grant, action.area).read) return { ok: false, code: 'FORBIDDEN_AREA' }
  return { ok: true, needsApproval: false }
}

// --- tools/list visibility (v2: verb-gated) -----------------------------------------

/** Does the grant hold ANY soft-delete verb (delete_item can target several
 *  areas; the per-call authorize() checks the ROUTED area's verb — the list
 *  gate only answers "would any target be deletable"). */
export function anySoftDelete(grant: McpGrant): boolean {
  return HARD_DELETABLE_AREAS.concat(['projects'] as const).some((a) => verbsOf(grant, a).soft_delete)
}

/** Same for hard delete (projects can never hold it — §7.3/V9). */
export function anyHardDelete(grant: McpGrant): boolean {
  return HARD_DELETABLE_AREAS.some((a) => verbsOf(grant, a).hard_delete)
}

/** The tools/list filter (spec §6.1 v2 §10): a tool appears only when its
 * area + verb are allowed. `delete` (delete_item) needs a soft_delete verb
 * somewhere; the new `hard_delete` kind (hard_delete_item) needs a
 * hard_delete verb; folder tools (create_folder/rename_folder) need the write
 * verb on notes OR ideas (V11 — their area rides the args, so the list gate
 * accepts either); sticky tools need the sticky area's verbs;
 * get_change_status ('approvals') is listable for approval-mode grants AND
 * for any grant holding a delete verb (V8: direct grants now produce pending
 * soft deletes). */
export function toolVisible(
  grant: McpGrant,
  tool: { area: McpArea | null; kind: McpActionKind | 'hard_delete' | 'status' | 'approvals' | 'always' | 'folders' },
): boolean {
  if (tool.kind === 'always') return true
  if (tool.kind === 'approvals') return grant.approval === 'approval' || anySoftDelete(grant) || anyHardDelete(grant)
  if (tool.kind === 'status') return verbsOf(grant, 'projects').status_change
  if (tool.kind === 'soft_delete') return anySoftDelete(grant)
  if (tool.kind === 'hard_delete') return anyHardDelete(grant)
  if (tool.kind === 'folders') return verbsOf(grant, 'notes').write || verbsOf(grant, 'ideas').write
  const area = tool.area
  if (!area) return false
  const verbs = verbsOf(grant, area)
  if (tool.kind === 'read') return verbs.read
  return verbs.write
}
