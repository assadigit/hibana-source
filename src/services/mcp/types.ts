// src/services/mcp/types.ts — the MCP feature's row/domain types (Phase 1).
//
// One home for the shapes shared by the permission engine, the token registry,
// the grant admin API and (Phase 2+) the tool layer. Pure data — no imports from
// routes (the layer rules keep services one level above db/lib only).

/** A part of Hibana a grant can open (spec §5.1, mapped to real modules in
 *  docs/mcp/RECON.md §2). `search` is not an area — it rides whatever areas the
 *  grant can read. */
export const MCP_AREAS = ['projects', 'tasks', 'todo', 'ideas', 'notes', 'calendar'] as const
export type McpArea = (typeof MCP_AREAS)[number]

/** Per-area permission level (spec §5.2). */
export type McpAreaLevel = 'none' | 'read' | 'write'

/** Areas that belong to a project (scoped by the grant's project list). The others
 *  (todo, ideas, notes, calendar) are GLOBAL areas: a selected-projects grant gets
 *  them only through an explicit area grant (spec §5.3). */
export const PROJECT_TIED_AREAS: readonly McpArea[] = ['projects', 'tasks']

/** The Kanban columns — the dev_tasks.status enum (devboard.js STATUSES, the RECON
 *  §4.2 correction: five fixed lanes, same for every project; 'done' is final). */
export const KANBAN_COLUMNS = ['idea', 'bug', 'planned', 'in_progress', 'done'] as const
export type KanbanColumn = (typeof KANBAN_COLUMNS)[number]

export type ProjectScope = 'all' | 'selected'
export type ApprovalMode = 'direct' | 'approval'

/** What one grant allows — the parsed, engine-ready form of an mcp_grants row. */
export interface McpGrant {
  id: string
  userId: string
  name: string
  areas: Partial<Record<McpArea, McpAreaLevel>>
  scope: ProjectScope
  projectIds: Set<string>
  allowDelete: boolean
  allowStatusChange: boolean
  approval: ApprovalMode
  expiresAt: string | null
  revokedAt: string | null
}

/** The mcp_grants row as stored (areas still JSON). */
export interface McpGrantRow {
  id: string
  user_id: string
  name: string
  areas_json: string
  project_scope: ProjectScope
  allow_delete: 0 | 1
  allow_status_change: 0 | 1
  approval_mode: ApprovalMode
  expires_at: string | null
  created_at: string
  updated_at: string
  revoked_at: string | null
  kind?: 'pat' | 'oauth'      // 0069: oauth = a connected-app grant
  client_name?: string | null // 0069: the app's display name (oauth grants)
}

/** The mcp_tokens row as stored (token_hash only — the secret never persists). */
export interface McpTokenRow {
  id: string
  grant_id: string
  user_id: string
  token_hash: string
  prefix: string
  last4: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

/** The authentication context one MCP request resolved to (live from the DB —
 *  spec §4: permissions are evaluated per request, never baked into the token). */
export interface McpAuth {
  token: McpTokenRow
  grant: McpGrant
  /** The master switch for this user (S1) — checked live on every request. */
  enabled: boolean
  /** The owning user's live status (banned users fail closed at auth time). */
  userActive: boolean
}

/** Machine-readable MCP error codes (spec §8.1) — surfaced as JSON-RPC tool
 *  errors with a plain message, never stack traces. */
export type McpErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN_AREA'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'DELETE_NOT_ALLOWED'
  | 'STATUS_CHANGE_NOT_ALLOWED'
  | 'MCP_DISABLED'
  | 'SERVER_ERROR'

/** The preset starting points on the token editor (spec §7.2 step 2). */
export type McpPreset = 'readonly' | 'kanban' | 'full' | 'custom'

export const PRESET_AREAS: Record<Exclude<McpPreset, 'custom'>, Partial<Record<McpArea, McpAreaLevel>>> = {
  // "Read only": see the projects + their boards, touch nothing.
  readonly: { projects: 'read', tasks: 'read' },
  // "Kanban worker": read projects, change tasks/Kanban, add progress notes
  // (progress notes are the projects area's write path — RECON §2).
  kanban: { projects: 'write', tasks: 'write' },
  // "Full project agent": read/write projects, tasks, notes; no delete, no status.
  full: { projects: 'write', tasks: 'write', notes: 'write' },
}

/** Allowed expiry choices in days (spec S2; default 90 applied by the editor). */
export const EXPIRY_CHOICES = [7, 30, 90, 365, 0] as const // 0 = never
export const DEFAULT_EXPIRY_DAYS = 90

/** The `hib_` token prefix (spec §4: recognizable prefix, ≥32 random bytes). */
export const TOKEN_PREFIX = 'hib_'
