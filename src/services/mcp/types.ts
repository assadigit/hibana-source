// src/services/mcp/types.ts — the MCP feature's row/domain types (Phase 1).
//
// One home for the shapes shared by the permission engine, the token registry,
// the grant admin API and (Phase 2+) the tool layer. Pure data — no imports from
// routes (the layer rules keep services one level above db/lib only).
//
// v2 (HIBANA-MCP-TOKENS-SPEC.md §7.1/§7.2): the AREA list grows (sticky =
// the dashboard quick-notebook, V7; tags read-only, V11) and every grant
// carries a per-area VERB MATRIX (read/write/soft_delete/hard_delete, plus the
// projects-only status_change). The v1 level view (areas_json) is kept in sync
// for old readers (T2's both-columns contract); the engine gates on verbs only.

/** A part of Hibana a grant can open (spec §7.1, mapped to real modules in
 *  docs/mcp/RECON.md §2 + §12). `search` is not an area — it rides whatever
 *  areas the grant can read. NEW in v2: `sticky` (the quick-notebook, V7) and
 *  `tags` (read-only, V11). */
export const MCP_AREAS = ['projects', 'tasks', 'todo', 'ideas', 'notes', 'sticky', 'calendar', 'tags'] as const
export type McpArea = (typeof MCP_AREAS)[number]

/** Per-area permission level (the v1 view — kept in sync with the verb matrix
 *  so old readers and the legacy UI keep working; T2). */
export type McpAreaLevel = 'none' | 'read' | 'write'

/** The v2 verbs (spec §7.2). `status_change` exists ONLY on projects (S3
 *  carried: the separate flag, OFF by default even with write). */
export type McpVerb = 'read' | 'write' | 'soft_delete' | 'hard_delete' | 'status_change'
export const MCP_VERBS: readonly McpVerb[] = ['read', 'write', 'soft_delete', 'hard_delete', 'status_change']

/** The fully-normalized per-area verb set — what the engine reads. Every
 *  verb the area does not carry (or is not allowed to carry, §7.3) is false. */
export interface McpVerbSet {
  read: boolean
  write: boolean
  soft_delete: boolean
  hard_delete: boolean
  status_change: boolean
}

/** The normalized whole matrix: every area present, all-false where closed. */
export type McpVerbs = Record<McpArea, McpVerbSet>

/** Areas that can hold write-family verbs at all (§7.3: calendar and tags are
 *  read-only views — their write keys are dropped by normalization). */
export const WRITABLE_AREAS: readonly McpArea[] = ['projects', 'tasks', 'todo', 'ideas', 'notes', 'sticky']

/** Areas whose hard delete verb exists (§7.3): projects is NEVER hard-deletable
 *  (V9 — the Protected-areas guardrail); calendar/tags never delete anything. */
export const HARD_DELETABLE_AREAS: readonly McpArea[] = ['tasks', 'todo', 'ideas', 'notes', 'sticky']

/** Areas that belong to a project (scoped by the grant's project list). The others
 *  (todo, ideas, notes, sticky, calendar, tags) are GLOBAL areas: a
 *  selected-projects grant gets them only through an explicit area grant. */
export const PROJECT_TIED_AREAS: readonly McpArea[] = ['projects', 'tasks']

/** The Kanban columns — the dev_tasks.status enum (devboard.js STATUSES, the
 *  RECON §12.1 correction: FIVE fixed lanes incl. 'bug', same for every
 *  project; 'done' is final). */
export const KANBAN_COLUMNS = ['idea', 'bug', 'planned', 'in_progress', 'done'] as const
export type KanbanColumn = (typeof KANBAN_COLUMNS)[number]

export type ProjectScope = 'all' | 'selected'
export type ApprovalMode = 'direct' | 'approval'

/** What one grant allows — the parsed, engine-ready form of an mcp_grants row.
 *  `verbs` is the v2 truth (normalized); `areas` is the v1 level view derived
 *  from it (write → 'write', read → 'read', else absent). */
export interface McpGrant {
  id: string
  userId: string
  name: string
  verbs: McpVerbs
  /** The v1 view — kept for whoami's legacy keys and the old Settings list;
   *  the ENGINE never reads this (verbs only). */
  areas: Partial<Record<McpArea, McpAreaLevel>>
  scope: ProjectScope
  projectIds: Set<string>
  /** The v1 global delete flag, kept as the legacy-derivation INPUT + display;
   *  engine gating reads the derived verbs, never this. */
  allowDelete: boolean
  allowStatusChange: boolean
  approval: ApprovalMode
  expiresAt: string | null
  revokedAt: string | null
}

/** The mcp_grants row as stored (areas + verbs still JSON). */
export interface McpGrantRow {
  id: string
  user_id: string
  name: string
  areas_json: string
  /** v2 (0073): NULL = legacy shape — the engine derives verbs at read time. */
  verbs_json: string | null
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
 *  errors with a plain message, never stack traces. v2 adds
 *  HARD_DELETE_NOT_ALLOWED (kept separate from DELETE_NOT_ALLOWED for honest
 *  logs — §10). */
export type McpErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN_AREA'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'DELETE_NOT_ALLOWED'
  | 'HARD_DELETE_NOT_ALLOWED'
  | 'STATUS_CHANGE_NOT_ALLOWED'
  | 'MCP_DISABLED'
  | 'SERVER_ERROR'

/** The preset starting points on the token editor (spec §7.2 step 2 + T9).
 *  v2 shapes: the presets fill the VERB matrix — "Full access" deliberately
 *  leaves hard delete + project-status OFF everywhere (T9: full must never
 *  silently include the two most dangerous verbs). */
export type McpPreset = 'readonly' | 'kanban' | 'full' | 'custom'

/** Sparse verb input (the editor/API shape): only the areas being set, only
 *  the verbs being turned on. Everything else = false. */
export type VerbInput = Partial<Record<McpArea, Partial<Record<McpVerb, boolean>>>>

export const PRESET_VERBS: Record<Exclude<McpPreset, 'custom'>, VerbInput> = {
  // "Read everything": every area read, touch nothing (T9's widened readonly).
  readonly: {
    projects: { read: true }, tasks: { read: true }, todo: { read: true }, ideas: { read: true },
    notes: { read: true }, sticky: { read: true }, calendar: { read: true }, tags: { read: true },
  },
  // "Kanban worker": read projects, change tasks/Kanban, add progress notes
  // (progress notes are the projects area's write path — RECON §2).
  kanban: {
    projects: { read: true, write: true, soft_delete: false },
    tasks: { read: true, write: true },
  },
  // "Full access": all areas read+write+soft_delete — EXCEPT hard delete and
  // project-status, which stay unchecked even in "Full" (T9), and calendar/
  // tags which are read-only by §7.3.
  full: {
    projects: { read: true, write: true },
    tasks: { read: true, write: true, soft_delete: true },
    todo: { read: true, write: true, soft_delete: true },
    ideas: { read: true, write: true, soft_delete: true },
    notes: { read: true, write: true, soft_delete: true },
    sticky: { read: true, write: true, soft_delete: true },
    calendar: { read: true },
    tags: { read: true },
  },
}

/** Allowed expiry choices in days (spec S2; default 90 applied by the editor). */
export const EXPIRY_CHOICES = [7, 30, 90, 365, 0] as const // 0 = never
export const DEFAULT_EXPIRY_DAYS = 90

/** The v1 level view of the presets (the admin API's legacy input path still
 *  posts levels + flags; the grant service derives the verbs — T2). Kept for
 *  the v1 admin surface until Phase 3 replaces it with the matrix editor API. */
export const PRESET_AREAS: Record<Exclude<McpPreset, 'custom'>, Partial<Record<McpArea, McpAreaLevel>>> = {
  readonly: { projects: 'read', tasks: 'read' },
  kanban: { projects: 'write', tasks: 'write' },
  full: { projects: 'write', tasks: 'write', notes: 'write' },
}

/** The `hib_` token prefix (spec §4: recognizable prefix, ≥32 random bytes). */
export const TOKEN_PREFIX = 'hib_'

/** The hard 7-day undo window (T3: 168h, stamped per action). */
export const UNDO_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
