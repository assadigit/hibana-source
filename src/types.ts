import type { Ai, D1Database, Fetcher, KVNamespace } from '@cloudflare/workers-types'
import type { Db } from './db/types'

// S36: re-export Db so tests (and future consumers) can import the interface from the
// same place they get Config/Env — types.ts is the project's public type surface.
export type { Db }

// Worker bindings (wrangler.toml). Secrets arrive as plain env properties at runtime —
// they are never in the codebase (rule 5).
export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  // Canonical public origin for no-request deep links (S49-b6) — a [vars] entry,
  // not a secret. Unset = the prod domain default (lib/app-url.ts).
  APP_URL?: string
  // Workers AI binding (idea §1 — Magic Button). Added via `[ai]` in wrangler.toml; absent
  // on the Node self-host path, where the feature degrades to a friendly 503 notice.
  AI: Ai
  /** S38: Workers KV binding for screenshot storage (free 1 GB, no card — the
   *  no-card pick since R2's tier is payment-gated). Declared in wrangler.toml for
   *  both envs. Values are written WITHOUT expirationTtl → they never expire; only
   *  DELETE /api/screenshots/:id removes them. See services/kv.ts. */
  HIBANA_SHOTS?: KVNamespace
  ENVIRONMENT: string // 'dev' | 'prod' — set per wrangler environment
  GITHUB_TOKEN?: string
  GITHUB_OWNER?: string
  GITHUB_REPO?: string
  /** S35 (user request 2026-09, "a free cloud storage we connect by API"): Cloudflare R2 —
   *  10 GB-month free, 1M Class A + 10M Class B ops/month, ZERO egress — the natural
   *  pick for a Workers app (same account, wrangler secrets). When set it takes over
   *  screenshot storage from the GitHub Contents API; unset = GitHub as before. Any
   *  S3-compatible endpoint also works via R2_ENDPOINT (B2, Wasabi, MinIO…).
   *  S36: R2 is card-gated (payment method required to enable), so the no-card pick
   *  is Backblaze B2 — 10 GB free, S3 API. R2_REGION overrides the SigV4 scope region
   *  (auto-derived from the endpoint host otherwise: R2→auto, B2→its region, else
   *  us-east-1). */
  R2_ACCOUNT_ID?: string
  R2_ACCESS_KEY_ID?: string
  R2_SECRET_ACCESS_KEY?: string
  R2_BUCKET?: string
  R2_ENDPOINT?: string
  R2_REGION?: string
  BREVO_KEY?: string // legacy — superseded by Resend
  RESEND_KEY?: string
  OWNER_EMAIL?: string
  TELEGRAM_BOT_TOKEN?: string
  TELEGRAM_SECRET?: string
  CAPTCHA_SECRET_KEY?: string // math human-check HMAC secret (replaced Turnstile, 2026-08-30 (e))
  TURNSTILE_SECRET_KEY?: string // legacy — kept as the captcha secret's fallback
  OPEN_REGISTRATION?: string // 'true' = open signup (temporarily); unset/false = invite-only
  BACKUP_ENCRYPTION_KEY?: string // base64 (32 bytes) AES-GCM key for at-rest backup encryption (C3 fix)
  /** Dead-man's switch (dr-integrity session): healthchecks.io ping URL. Prod secret; unset = off. */
  HEALTHCHECK_PING_URL?: string
  /** Mirror origins for the CSRF origin gate (docs/edge-mirror.md) — comma/space separated
   *  full origins, e.g. "https://fast.hibana.ir". Set only when a CDN front (ArvanCloud) is
   *  actually delegated; empty/unset = the gate trusts only the request's own origin. */
  MIRROR_ORIGIN?: string
  /** Self service binding ([[services]] binding="SELF" in wrangler.toml). A worker CANNOT
   *  fetch its own *.workers.dev URL over the network (the edge answers 404 — a documented
   *  Cloudflare limitation), so the Settings connectivity checklist probes its own /mcp
   *  through this binding on workers.dev origins. Custom domains self-fetch fine. */
  SELF?: Fetcher
}

// Everything createApp() needs, in runtime-agnostic form — this is what makes the
// Worker entry and the Node entry both thin shells.
export interface Config {
  db: Db
  isProd: boolean
  /** Canonical public origin ("https://host") for deep links built outside a request
   *  context — cron emails, Telegram reminder pushes, the ICS feed (S49-b6). Env APP_URL;
   *  unset = the prod domain default (see lib/app-url.ts). Request-scoped paths keep
   *  using requestOrigin() and ignore this. */
  appUrl?: string
  github: { owner: string; repo: string; token?: string }
  /** S38: Cloudflare Workers KV screenshot storage — takes precedence over r2 (free,
   *  no card, zero signup — it rides the account the Worker already deploys to).
   *  Binding mode on the Worker, REST mode on the Node self-host path; unset = the
   *  r2/GitHub chain decides. Storage precedence overall: kv → r2 (B2/R2/S3) → GitHub. */
  kv?: import('./services/kv').KvShotsConfig
  /** S61: an explicitly-constructed object store that overrides the whole kv → r2 →
   *  github chain. Used by the NODE server only (HIBANA_SHOTS_DIR disk store — local
   *  dev + e2e had no working shot storage off-Workers; see services/disk-shots.ts).
   *  The Workers entry never sets it. */
  objectStore?: import('./services/r2').ObjectStore
  /** S35: S3-compatible object storage (Cloudflare R2 by default — see Env.R2_*).
   *  When set, screenshot bytes go here instead of the GitHub Contents API; the
   *  media route reads through the same adapter. Runtime-agnostic: plain fetch +
   *  Web Crypto SigV4, works on Workers and Node. */
  r2?: {
    endpoint: string
    bucket: string
    accessKeyId: string
    secretAccessKey: string
  }
  emailKey?: string
  ownerEmail?: string
  telegramToken?: string
  telegramSecret?: string
  captchaSecretKey?: string // math human-check HMAC secret (entries fall back to the legacy Turnstile secret)
  /** Default false — invite-only stays the safe mode; open signup is a deliberate toggle. */
  openRegistration?: boolean
  /** Base64-encoded 32-byte AES-GCM key. When set, backups are encrypted at rest (C3). */
  backupEncryptionKey?: string
  /** Dead-man's switch: healthchecks.io ping URL (prod-only, opt-in). Cron pings on backup-tick
   * success and /fail on failure — an external watchdog that alerts when the pings STOP
   * (catches a silently dead cron, which /api/health can never show). Unset = feature off. */
  healthcheckUrl?: string
  /** Extra origins the CSRF gate treats as "self" — for CDN-fronted mirrors whose host the
   *  proxy rewrites at origin-pull time (docs/edge-mirror.md). Exact string match
   *  ("https://host[:port]"), no trailing slashes. Unset = mirrors not trusted. */
  mirrorOrigins?: string[]
  /** Workers AI runner (idea §1 — Magic Button). A structural slice of the Cloudflare `Ai`
   *  binding (`env.AI.run(model, inputs)`). Wired by the Worker entry; left undefined on
   *  the Node self-host path, where /api/ai/text degrades to a 503 “Workers-only” notice. */
  ai?: import('./services/ai').AiRunner
  assets?: (url: URL, req?: Request) => Promise<Response>
  /** Workers-only: hand a promise to the request's ExecutionContext so it survives the
   *  response being sent. On Workers, a floating `void someDbWrite()` is CANCELLED once
   *  the response returns — the E2E dev run proved it live: hundreds of audit rows and
   *  the pending-approval expiry sweep silently never landed. Wired per-request by the
   *  Worker entry; undefined on Node (callers then await — Node finishes its promises). */
  waitUntil?: (p: Promise<unknown>) => void
  /** Workers-only: probe this worker's own HTTP surface through the SELF service binding
   *  (a worker cannot network-fetch its own URL on ANY origin type: *.workers.dev
   *  answers 404, custom domains answer 522 — both proven live by the E2E runs).
   *  Used by the Settings connectivity checklist's self-probe. Undefined on the Node
   *  self-host, where a plain fetch to its own localhost URL works. */
  selfFetch?: (req: Request) => Promise<Response>
}

export interface UserRow {
  id: string
  username: string | null
  email: string
  password_hash: string
  role: 'owner' | 'member'
  telegram_chat_id: string | null
  telegram_paused: 0 | 1
  /** Plan B (0044): owner-only opt-in for the Telegram backup channel (docs/perf-and-data-safety.md §1). */
  telegram_backup: 0 | 1
  language_pref: 'en' | 'fa'
  calendar_pref: 'gregorian' | 'shamsi'
  timezone: string
  avatar_path: string | null
  email_verified_at: string | null
  banned_until: string | null // 'forever' or an ISO expiry — NULL = active (batch e)
  ban_reason: string | null
  last_seen_at: string | null // presence stamp (requireAuth, 5-min window)
  dash_show_header: 0 | 1
  dash_show_projects: 0 | 1
  dash_show_todo: 0 | 1
  dash_show_notebook: 0 | 1
  dash_show_activity: 0 | 1
  dash_show_checkin: 0 | 1 // S08/F5: the check-in strip's visibility (migration 0080; default 1 = ON)
  link_dump_visible: 0 | 1 // WEB-3 (migration 0082): the Link Dump section's dashboard visibility (default 1 = shown)
  // WEB-6 (migration 0083): the unified Quick Notebook settings — every module's
  // visibility + the sticky notes' default color, one modal (the 0022 family shape).
  scratch_visible: 0 | 1 // the Scratch Paper module (default 1 = shown)
  notes_visible: 0 | 1 // the Sticky notes module — composer + carousel (default 1 = shown)
  sticky_default_color: string // NOTE_COLORS name for NEW quick notes (default 'yellow')
  // WEB-8 (migration 0084): the notebook's font prefs — the handwriting face (the
  // scratch paper + the sticky notes) + the sticky text size, both settings-modal
  // members PATCHed through /api/settings (the 0083 family shape).
  nb_font: string // WEB-10, READ-ONLY since WEB-13: the legacy slug family left the
  // menus (the 0089 cull rewrote every stored row to 'default'); the column stays as
  // historical truth but no PATCH wall reads it.
  // WEB-12 (migration 0088 — the owner's font pack): the handwriting pair. ''
  // (never written) composes 'default' DIRECTLY since WEB-13 (the legacy nb_font
  // fallback died with the cull); 'default' is the explicit revert.
  nb_font_latin: string // '' | 'default' | a pack Latin slug
  nb_font_fa: string // '' | 'default' | a pack Persian slug
  sticky_font_size: string // WEB-13: 'm' | 'l' | 'xl' | 'xxl' (default 'm'; 's' retired at 0089)
  sp_font_size: string // WEB-13 (migration 0089): the paper's OWN size rung — 'm' | 'l' | 'xl' | 'xxl' (default 'm')
  // WEB-9 (migration 0085): the scratch paper's toolbar reachability — 'auto'
  // (the floating selection pill) | 'always' (docked full-width, FLAT).
  sp_toolbar: string
  // WEB-10 (migration 0086): the notebook's writing weight — 'regular' | 'bold'
  // (600 on the paper + the stickies + the composer when bold).
  nb_weight: string
  // WEB-11 (migration 0087): the scratch paper's window height — 's' (4 ruled
  // rows) | 'm' (the 6-row default) | 'l' (10 rows).
  sp_height: string
  // WEB-13 (migration 0089 — the owner's #12, the Dashboard tab): the vault
  // banner's own row (default 1 = shown) + the notebook's child-module order
  // ('' | 'scratch,notes,ld' CSV — '' = the default order).
  dash_show_vault: 0 | 1
  nb_order: string
  dash_order: string
  sadhana_quadrant_order: string
  created_at: string
}

// The 6-stage taxonomy (0060, owner round 2026-09-20: "Planning (formerly
// investigating) → Queued (formerly awaiting) → Developing (formerly doing) →
// Awaiting Development (formerly halted) → Operational (untouched)"); 'unreviewed' is
// retired — its rows folded into planning. LEGACY_STATUS (validation/schemas) maps every
// pre-0060 value (plus the pre-0035 set) onto this order on input, so old clients and
// legacy rows keep working.
export const PROJECT_STAGES = ['planning', 'queued', 'developing', 'awaiting_dev', 'operational'] as const
// S08 (the owner's order F4): 'archived' joins the stage vocabulary as a TRUE 6th stage
// value — the visible category for projects that are working/operational but out of the
// production line or obsolete ("a clue, kept"). It is NOT one of the ACTIVE stages: the
// due query, the dashboard's active-project fetch and every "active work" consumer keep
// reading PROJECT_STAGES (the five) — archived projects never nag and never ride the
// active window. The cold-storage archived_state flow (the Archive page, MCP
// archive/unarchive/revive) is a SEPARATE tier and stays untouched.
export const PROJECT_STAGES_ALL = [...PROJECT_STAGES, 'archived'] as const
export const STATUS_ORDER = ['spark', ...PROJECT_STAGES, 'archived'] as const

export type ProjectStatus = 'spark' | 'planning' | 'queued' | 'developing' | 'awaiting_dev' | 'operational' | 'archived'

export interface ProjectRow {
  id: string
  user_id: string
  title: string
  description: string
  type: 'personal' | 'client'
  status: ProjectStatus
  sort_order: number
  latest_note: string
  progress_percent: number | null
  archived_state: 'online' | 'offline' | null
  client_name: string | null
  due_date: string | null
  reminders_enabled: 0 | 1
  created_at: string
  updated_at: string
  deleted_at: string | null
  folder_id: string | null // batch (s) — spark folders (NULL = «All», see SparkFolderRow)
  logo_path: string | null // 0047 — project logo (GitHub assets repo path; NULL = no logo)
  pinned_at: string | null // 0063 (S161) — spec #5: pinned-at stamp (NULL = unpinned); pinned ideas float to their folder's top
  cover_shot_id: string | null // 0063 (S161) — spec #4: the manually-marked cover screenshot id (NULL = latest upload is the thumb)
  last_checked_at: string | null // 0079 (P&T S3) — last dedicated-page open; NULL = never opened (due reads created_at, lib/checkin.ts)
}

// --- Spark folders (0036, batch s — idea shelves) --------------------------------
export interface SparkFolderRow {
  id: string
  user_id: string
  name: string
  icon: string | null // 0056 (S41) — user-picked emoji (NULL = folder-plus glyph)
  sort_order: number
  created_at: string
  color_fill: string | null // 0063 (S161) — spec #3: the folder's pastel fill (one of the 16 CAT_PAIRS tiles; NULL = hash-of-id default)
  color_text: string | null // 0063 (S161) — the pastel pair's ink half
  banner_path: string | null // 0063 (S161) — spec #1/#2: the banner's object-store key (NULL = pastel placeholder + upload prompt)
}

export interface HurdleRow {
  id: string
  project_id: string
  text: string
  status: 'open' | 'solved'
  sort_order: number
  created_at: string
  solved_at: string | null
}

export interface TagRow {
  id: string
  user_id: string
  name: string
  color: string
  usage_count: number
  created_at: string
}

// --- Dev-board + sprints (0029, user design 2026-08-29) ------------------------
export type DevTaskStatus = 'idea' | 'planned' | 'in_progress' | 'done'
export type DevTaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface TaskCategory {
  id: string
  project_id: string
  name: string
  color: string
  sort_order: number
  created_at: string
}

export interface DevTaskRow {
  id: string
  project_id: string
  title: string
  status: DevTaskStatus
  priority: DevTaskPriority
  category_id: string | null
  sprint_id: string | null
  sort_order: number
  created_at: string
  done_at: string | null
  start_at: string | null // 0030: manual clip start override (NULL = automatic created_at)
  end_at: string | null // 0030: manual clip end override (NULL = automatic done_at|today)
  // 0061 (S126): stamped on every create + column edit — the "recent = last-updated"
  // contract for the overview cards. NULL on rows a pre-0061 writer touched (the
  // migration backfills COALESCE(done_at, created_at); the readers COALESCE again).
  updated_at: string | null
  // 0065 (S240 — spec pack §9/§12.2): the OPTIONAL personal deadline (ISO-8601
  // instant; date-only resolves to local 23:59 client-side). Effective deadline
  // precedence (personal > sprint-inherited > none) is resolved at read time.
  due_at: string | null
  // The deadline's progress START stamp: set when due_at first appears, preserved on
  // edits (extension ≠ re-assignment — §13.2/§12.2), cleared with due_at; re-adding
  // starts a fresh timeline. NULL ⇔ due_at NULL (readers may coalesce to due_at).
  due_origin_at: string | null
}

// 0065 (S240 — spec pack §5): the sprint's explicit lifecycle. status is the
// authoritative truth; the legacy is_draft/ended_at pair stays as the timeline's
// band-edge representation and every writer keeps them in lock-step
// (ended_at NOT NULL ⇔ completed; is_draft=1 ⇔ planned). Nullable-by-construction —
// the 0065 backfill fills every pre-existing row and the service layer stamps every
// write, but a lagging pre-0065 D1 serves rows without the key (readers coalesce
// via devboard-helpers.sprintStatusOf, which re-derives from the legacy pair).
export type SprintStatus = 'planned' | 'active' | 'paused' | 'completed'

export interface SprintRow {
  id: string
  project_id: string
  name: string
  started_at: string
  ended_at: string | null
  created_at: string
  is_draft: 0 | 1 // draft sprint (never started) — the create flow parks it here until /start
  version: string | null // 0052: the sprint's version-number label ("12.1") — free text
  description: string | null // 0052: the sprint's rich doc (markdown + fenced code) — the full-screen editor's subject
  status: SprintStatus | null // 0065 (S240): explicit lifecycle — see SprintStatus above
  emoji: string | null // 0065 (S240 — §4.2): optional identity; NULL = the default sprint glyph
  due_at: string | null // 0065 (S240 — §9): optional sprint-level deadline (ISO-8601 instant)
  due_origin_at: string | null // 0065 (S240 — §12.2): the sprint deadline's progress-start stamp (set/edit-preserve/clear-reset)
  updated_at: string | null // 0065 (S240 — D8): stamped on every sprint write (sync gap); NULL on legacy rows
  strategy_id: string | null // 0066 (S250): the optional strategy this sprint serves (NULL = unassigned; ON DELETE SET NULL)
}

// 0066 (S250 — STRATEGIES-SPEC.md §3): the per-project strategy registry — the broad
// direction tier above sprints (Strategy → Sprint → Task). Lifecycle mirrors the
// sprint grammar (active|paused|completed); priority REUSES the task vocabulary
// (owner decision table §2). Assignment is optional (sprints.strategy_id nullable)
// and one-strategy-per-sprint keeps the roll-up math honest.
export type StrategyStatus = 'active' | 'paused' | 'completed'

export interface StrategyRow {
  id: string
  project_id: string
  name: string
  description: string
  priority: 'low' | 'medium' | 'high' | 'urgent'
  status: StrategyStatus // NOT NULL at birth (0066: a fresh table pins its CHECKs — the 0065 backfill restriction never applied)
  emoji: string | null // optional identity (the sprint emoji token grammar; NULL = the default ⚑ glyph)
  sort_order: number // exists for a future manual drag; v1 sorts priority-first then oldest-first
  created_at: string
  updated_at: string | null
}

// 0065 (S240 — §14): one blocker→blocked edge. The user-facing "Blocks N" view is
// derived; same-project + acyclicity live in the service layer (devboard.ts).
export interface TaskDepRow {
  blocker_task_id: string
  blocked_task_id: string
  created_at: string
}

// 0065 (S240 — D3): the archived task's permanent shape. sprint_name_snapshot is the
// historical sprint label: the sprint's name at archive time on finish, "<name>
// (deleted)" once that sprint is deleted — the archive keeps its history when the
// live FK (sprint_id) is detached.
export interface ProjectArchiveRow {
  id: string
  project_id: string
  title: string
  status: string
  priority: string
  category_id: string | null
  sprint_id: string | null
  done_at: string | null
  original_created_at: string
  archived_at: string
  tags: string // JSON snapshot [{name,color}] (0051/S30 B1)
  sprint_name_snapshot: string | null
}

// --- Notes Vault (0057 — S53: standalone long-form knowledge base, /notes) --------
// Obsidian-style: nested folders + starred + soft-delete + tags. Manual tags are a CSV
// string column; inline #tags are parsed from content. The API namespace is /api/vault
// (quick_notes already owns /api/notes).

export interface NoteFolderRow {
  id: string
  user_id: string
  parent_id: string | null
  name: string
  sort_order: number
  /** 0059 (S86): user-picked emoji shown before the folder name (null = default icon). */
  icon?: string | null
  created_at: string
  updated_at: string
}

export interface VaultNoteRow {
  id: string
  user_id: string
  folder_id: string | null
  title: string
  content: string
  tags: string // CSV of manual tag pills
  starred: 0 | 1
  deleted_at: string | null
  /** 0059 (S86): user-picked emoji shown on the note card + editor (null = none). */
  icon?: string | null
  /** 0059 (S86): manual drag-reorder rank (0 = legacy; sort=manual orders ASC). */
  sort_order?: number
  created_at: string
  updated_at: string
}

// --- Backlog docs (0033 — برنامه آتی «upcoming plan» tab) -----------------------
export interface BacklogDocRow {
  id: string
  project_id: string
  title: string
  content: string
  created_at: string
  updated_at: string
}

export interface LinkRow {
  id: string
  project_id: string
  label: string
  url: string
  created_at: string
}

export interface ScreenshotRow {
  id: string
  project_id: string
  github_path: string
  mime_type: string
  caption: string
  /** 0059 (S86): the ORIGINAL file name (doc uploads — PDF/XLSX/…). NULL = legacy image
   *  rows; the display falls back to parsing the github_path basename. */
  filename?: string | null
  created_at: string
  /** 0053 (S35): 0 = an OPEN UI/UX problem, 1 = fixed. */
  resolved: number
  /** 0054 (S39): the progress-box item this shot is STUCK to (dev_tasks.id; NULL =
   *  unpinned). ON DELETE SET NULL — deleting the task detaches, never loses the picture. */
  task_id?: string | null
  /** 0054 (S39): decoded binary size in bytes, recorded at upload (0 = legacy row;
   *  self-heals on first view via the media file route). */
  bytes?: number
}

export interface InviteRow {
  id: string
  code: string
  created_by: string
  created_at: string
  used_at: string | null
  used_by: string | null
}

export interface TaskRow {
  id: string
  project_id: string
  title: string
  done: 0 | 1
  due_date: string | null
  created_at: string
  completed_at: string | null
  /** 0007 (desktop port M12): the S05-class delta stamp — NULL only for rows created
   *  inside the migration→code window or never re-touched since; the delta never
   *  serves a NULL stamp (strict `updated_at > since`). */
  updated_at: string | null
}

export interface PaymentRow {
  id: string
  project_id: string
  label: string
  amount: number
  currency: string
  status: 'pending' | 'paid'
  paid_at: string | null
  /** 0007 (desktop port M12): the TaskRow twin. */
  updated_at: string | null
}
// --- Plan B backup channel (0044, docs/perf-and-data-safety.md §1) ----------------
/** One row per Plan B document sent to an owner's Telegram chat (drill + retention log). */
export interface PlanBBackupRow {
  id: string
  user_id: string
  chat_id: string
  message_id: number
  file_id: string
  file_size: number
  sha256: string
  schema_version: number
  sent_at: string
}
