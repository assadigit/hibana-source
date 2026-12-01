# RECON.md — Phase 0 findings for the MCP feature

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Date: 2026-11-30. Spec: `HIBANA-MCP-SPEC.md` (root). Baseline verified before any
feature code: `vitest run` → **1003/1003 pass**, working tree clean at `c12493b6`
(web `0.4.1.53`, migrations 0001–0067, CI green per repo state).

What this file is: the map from the spec's assumptions to the real repo, every
disagreement, and the decisions taken (cheap-to-reverse ones proceed; nothing
expensive was decided silently). The repo wins for facts; the spec wins for behavior.

---

## 1. Stack recap (verified)

- Hono (4.13.x) + TypeScript, one codebase for Cloudflare Workers (D1) and Node 24+
  (`node:sqlite`), behind one `Db` interface (`src/db/types.ts`). Portability is
  enforced by `npm run check:portability` (Node-only imports allowed only in adapter
  files) and `npm run check:boundaries` (layer import rules: routes → services → db).
- Entry points: `src/index.ts` (Workers) and `src/server.ts` (Node) both call
  `createApp(cfg)` in `src/app.ts`. `Config` (`src/types.ts`) carries `db`, `isProd`,
  `appUrl`, `github`, secrets, and `assets`.
- DB discipline: numbered SQL files in `migrations/` (next free number: **0068**);
  Node runner `src/db/migrate-node.ts`, remote D1 via `scripts/d1-migrate.mjs`
  (dev: `pm-app-dev`, prod: `pm-app-prod`). Deploy = push to main → CI → CD
  auto-deploys DEV (`https://hibana.aliassadi.workers.dev`) then PROD
  (`https://hibana.ir`) with health probes. Pre-prod-migration ritual:
  `npm run bookmark:prod` (Time Travel bookmark + Changelogs §9 record).
- Tests: vitest (`src/tests/*.test.ts`) with `makeTestDb()` = real migrations on a
  throwaway `node:sqlite` file + `createApp(...).fetch(Request)`. Workers smoke:
  `npm run test:workers` (needs CF creds). E2E: Playwright in `e2e/` (2 shards, CI).
- Frontend: static HTML in `public/` + htmx + Alpine; i18n via `public/js/i18n-en.js`
  + `i18n-fa.js` (`data-i18n` keys, parity gate `npm run check:i18n-parity`) and
  server-side `trFor()/trL()` (EN string is the key, FA optional). Cache-bust gate
  (`?v=` bumps) + SW version + css-bundle freshness gates in CI.

## 2. Areas → real modules (spec §5.1 mapping)

| Spec area | Real module | Notes |
|---|---|---|
| `projects` | `projects` table; detail = `GET /api/projects/:id` (JSON when not htmx) | Status taxonomy is **not** Pending/Building/Working/Archived — see §4.1. Where-left-off = `projects.latest_note` (pinned) + `project_history_log` (dated log). Hurdles = `hurdles` table. Named links = `links` table. |
| `tasks` (Kanban) | `dev_tasks` table + `GET /api/projects/:id/devboard` (one payload) | Column = `dev_tasks.status` ∈ `idea\|planned\|in_progress\|done` — a **fixed global enum**, identical for every project (spec assumed per-project columns; see §4.2). Final column = `done` ("Implemented"). Order in a column: priority tier (urgent→high→medium→low), then `sort_order`, then `created_at`. |
| `todo` | `sadhana_tasks` (`/to-do-list` board, 4 quadrants, per-user, not project-tied) | Global to-do list exactly as the spec guessed. Full CRUD + complete/move/reorder/soft-delete/restore in `src/routes/sadhana/tasks.ts`. |
| `ideas` | Sparks = `projects` rows with `status='spark'` + `spark_folders` | `create_idea` = `POST /api/projects` (default status `spark`; `createProjectSchema` accepts title/description/folder_id). Promotion = status change (not exposed in v1, per spec). |
| `notes` | `vault_notes` (`/api/vault/notes`) | Obsidian-like KB. Soft-delete → Trash → restore → purge. |
| `calendar` | **No events table.** `GET /api/calendar?start&end` is a derived aggregation | Sources: `projects.due_date`, client-project `tasks.due_date`, `sadhana_tasks.due_date`, day-bound `quick_notes.note_date`. See §4.5 for the v1 shape. |
| not exposed (v1) | canvas (`canvas_elements`), clients (`tasks`/`payments`), settings, account, backups, integrations | Matches spec S5/S6/S7. |

## 3. Service layer (spec §6.1 "one engine")

**Finding: there is no clean JSON service layer.** Business logic lives inside route
handlers; JSON branches exist for every htmx route (`isHtmx(c)` gates the HTML
fragment, JSON otherwise), and the shared logic that was extracted already lives in
importable helpers:

- `src/routes/devboard-helpers.ts` — `ownedTask`, `buildUpdate` (SET-builder),
  `touchProject` (the ONE projects.updated_at stamp), `logHistory`, `setTaskTags`,
  `refreshTagUsage`, `sprintStatusOf`, `boardVersionStamp`, `boardTaskRows`.
- `src/routes/projects/helpers.ts` — `loadProjectProgress`, list/overview loaders.
- `src/routes/vault/helpers.ts`, `src/routes/sadhana-helpers.ts`, `src/routes/sadhana/data.ts`.

**Decision (spec-sanctioned "extract a shared service layer … as small additive
steps"):** the MCP code gets its own module tree `src/services/mcp/` (pure business
rules over `Db`) + `src/routes/mcp/` (HTTP wiring). Where a route already exports a
reusable helper (all of the above), MCP calls it directly. For the three write paths
the spec names explicitly (task move/update, project progress note, project fields),
the route's inline core is extracted into `src/services/mcp/domain.ts` in a
behavior-neutral commit and the route is re-pointed at it, so the UI, the desktop
outbox and MCP literally share one function. The existing test suite
(`kanban-parity`, `kanban-route`, `project-edit-roundtrip`, …) pins the extraction.

## 4. Spec assumptions that were wrong, and the decisions

### 4.1 Project status taxonomy (spec §5.1/§8 "Pending -> Building -> Working -> Archived"; S3)
Reality (migration 0060 + `src/types.ts`): `spark → planning → queued → developing →
awaiting_dev → operational` (labels: Idea / Planning / Up Next / Developing / On
Hold / Operational), plus two ORTHOGONAL flags: `archived_state`
(`'offline'` = parked on the Archive shelf; never a status value) and `deleted_at`
(soft-delete → Trash → restore or cron purge). Reviving "On Hold" (`awaiting_dev`)
requires an explicit target status (`POST /api/projects/:id/revive`).
**Decision:** "Allow changing project status" (S3) covers: any change of `status`
among the five working stages, `revive` from `awaiting_dev`, and
archive/unarchive (`archived_state`). `set_project_status` follows the route rules
exactly (history log row on every change; revive asks for the target; archive never
destroys). "Building/Working/Archived projects are never hard-deleted" (S4) is
ALREADY the app's rule for everything except sparks (`DELETE ?force=1` is
spark-only) — MCP `delete_item` on a project simply uses the soft-delete path
(never `force`).

### 4.2 Kanban columns (spec §8.2/§8.3 "columns come from the project data")
Reality: the board's four columns are the fixed `dev_tasks.status` enum; every
project renders the same lanes. **Decision:** `list_columns` returns the four real
statuses with their EN/FA labels + order (from one constant, shared with the UI
labels) — still no guessing required from the agent, and if the app ever gains
per-project columns the tool keeps its shape. `move_task`/`complete_task` map to
the same write the board uses (`status` change + the done_at stamp rules);
`complete_task` targets `done`. Moving a task never touches project status (already
true). Progress: for client projects, progress is COMPUTED at read time
(`loadProjectProgress`: done tasks / total); personal projects: solved hurdles /
total. `progress_percent` is a manual override column (null = computed). So "the
same progress recalculation as the UI" = nothing extra to recompute on write; the
read path derives it — the MCP `get_project` returns the same computed number the
project page shows.

### 4.3 mcp_trash table (spec §10)
Reality: the app already HAS per-entity soft-delete/trash: projects
(`deleted_at`, `GET /api/settings/trash`, restore, purge), vault notes (Trash view +
restore + purge), sadhana tasks (soft-delete + restore), and done-task archiving
(`project_archives` + restore). **Decision (spec explicitly allows reuse):** no new
`mcp_trash` table. `delete_item` maps each type to the app's own mechanism:
project → soft-delete (restore from Settings → Trash), note → vault soft-delete,
todo → sadhana soft-delete, task → move to `project_archives` (the app's own
permanent, restorable shelf — the "Archive" semantics) + tag-usage recount +
history row. Hurdles and links are NOT deletable via MCP in v1 (the app hard-deletes
them with no trash; returning `VALIDATION` is safer than inventing a bin) — recorded
deviation. The Approval inbox "Recently deleted" view links to the app's existing
trash surfaces; `mcp_pending_changes` still records the proposal.

### 4.4 "Changelog file: read only" (S7) / `get_project` `include_changelog`
Reality: there is no per-project changelog file. The per-project historical record
is `project_history_log` (the dated history feed; the UI's History tab). The
repo-root `Changelogs.md` is the APP's own release log — never exposed.
**Decision:** `get_project` returns the latest N history entries by default (the
"where I left off" pack); `include_changelog: true` returns the FULL history log,
truncated at a cap with `truncated: true`. No file IO.

### 4.5 Calendar area (spec §8.2 list_events/create_event/update_event)
Reality: the Calendar page is a pure read aggregation of due dates (see §2); there
is no event entity to create/update. **Decision:** v1 `calendar` area = read-only
`list_events` (date range required, max 400 days — the route's own bound; spec's
"366" tightened to the real one) returning typed items (`project_due`,
`client_task_due`, `todo_due`, `day_note`). "Creating events" in Hibana = setting a
due date — exposed as `update_todo`/`update_project` fields (`due_date`), so the
write surface for the calendar rides the other areas (no separate create_event
tool). Recorded deviation; revisit only if the app ever grows a real events table.

### 4.6 OAuth helper library (spec §6.4)
Decision: implement the OAuth 2.1 server (authorization code + PKCE S256, DCR,
token, refresh rotation with reuse detection, revocation, discovery documents)
inside Hibana's Hono app on the `Db` interface — NOT Cloudflare
`workers-oauth-provider`/`agents` (Node portability + free tier + one codebase; the
spec prefers this). Verified against the current MCP authorization spec
(RFC 9728 protected-resource metadata, RFC 8414 authorization-server metadata,
`WWW-Authenticate: Bearer resource_metadata="…"` on 401, RFC 8707 resource
indicators for audience binding, DCR at `/oauth/register`). Claude's supported
client options today: "Use Claude's published identity", "Register automatically"
(DCR), or fixed client ID — so we implement DCR + accept client IDs that are
metadata-document URLs (CIMD) by treating registration as informational; the real
gate is Ali's logged-in consent.

### 4.7 MCP SDK choice (spec §6.4 "official MCP TypeScript SDK")
Verified today (npm): v1 (`@modelcontextprotocol/sdk` 1.32.2, spec 2025-11-25) is
the MAINTENANCE line — bug/security fixes only, "at least six months after the v2
release (2026-07-27)", i.e. until ~2027-01. v2 is the stable line:
`@modelcontextprotocol/server` 2.4.0 + `@modelcontextprotocol/hono` 2.0.2
(implements the 2026-07-28 spec, serves BOTH protocol eras — the legacy
`initialize` handshake AND the stateless modern era — from one endpoint;
`createMcpHandler` is a web-standard `(Request) => Promise<Response>` that mounts on
Hono via `handler.fetch(c.req.raw)` and runs on Workers + Node; `requireBearerAuth`,
`oauthMetadataResponse`, `buildOAuthProtectedResourceMetadata`,
`validateOriginHeader`/`validateHostHeader` all exist as exports — verified in the
installed .d.ts). Peer dep hono ^4.11.4 (repo has 4.13.13) and zod (repo has
4.6.6). **Decision: v2** (`@modelcontextprotocol/server@2.4.0`,
`@modelcontextprotocol/hono@2.0.2`, plus `@modelcontextprotocol/client@2.4.0` for
the local bridge + test harness). Streamable HTTP only, stateless factory per
request (no sessions, no Durable Objects). Pin exact versions in package.json.

### 4.8 CSRF gate vs token endpoints (found during recon; must-have change)
`src/app.ts` rejects every POST/PUT/PATCH/DELETE that carries neither a trusted
`Origin` nor `Referer` (the T6 hardening). Non-browser MCP clients (Claude Code,
Codex, the bridge) send neither on `tools/call`. **Decision (small additive carve-out,
same pattern as the existing Telegram-webhook exemption):** the gate skips
`/mcp`, and the OAuth endpoints that do NOT rely on the session cookie
(`/oauth/token`, `/oauth/register`, `/oauth/revoke`, `/.well-known/*`).
`/oauth/authorize` (GET+POST) STAYS behind the gate — it is a browser + session
flow and keeps full CSRF protection. The MCP endpoint separately validates `Origin`
per MCP guidance (browser-based attacks) using the SDK's helpers: browser callers
must send the app's own origin (or none); untrusted origins get 403.

### 4.9 `/mcp/token` (spec §6.3 contingency)
Not shipped unless the Claude Code OAuth-fallback quirk actually reproduces in
Phase 2 testing. The v2 SDK advertises no OAuth metadata unless the server serves
it, so the quirk is not expected; decision recorded, do not build ahead of need.

### 4.10 Local bridge location
`mcp/bridge/` at the repo root (spec's suggestion), OUTSIDE `src/` so the
portability/boundary gates don't apply to it; it is a Node-only program (stdio ↔
Streamable HTTP proxy + `doctor`), run with one command via `node --import tsx`
(`tsx` is already a devDependency; no build step for Ali).

## 5. Auth, sessions, multi-user scoping

- Sessions: cookie `__Host-hibana_session` (Secure, HttpOnly, SameSite=Lax);
  `sessions` table stores the SHA-256 hash; `requireAuth` (src/auth/middleware.ts)
  validates + joins the user row; banned/expired handled there.
- Multi-user: rule 1 — every user-owned table has `user_id` and every query filters
  on it; ownership helpers (`getOwnedProject`, `ownedTask`, `ownedNote`, …) make a
  foreign id a 404. MCP tokens/grants will carry `user_id` and reuse the same
  helpers + the same "NOT_FOUND not FORBIDDEN" convention for out-of-scope ids
  (already the app's behavior — a foreign project id is simply "not found").
- Admin API for the MCP settings UI: session-cookie routes under `/api/mcp-settings`
  (NOT reachable with an MCP token), same CSRF gate as the rest of the app.

## 6. Desktop sync (spec §10.3) — how it really works

`hibana-desktop` (Wails/Go + local SQLite mirror):
- **Pull:** `GET /api/projects?sort=recent` (ETag cheap-poll) + per-board
  `GET /api/projects/:id/devboard` with `If-None-Match` (the `boardVersionStamp`
  weak ETag — one probe fingerprinting every table the payload derives from) → 304 =
  nothing to do; 200 = ReplaceBoard + persist the validator. 404 → gone.
- **Push:** an outbox of ops drained through the SAME REST endpoints the web UI
  uses (session auth), so desktop writes are UI-equivalent by construction.
- **Therefore** agent writes are desktop-visible iff they stamp what the board
  version stamp reads: every `dev_tasks` write must stamp `updated_at`, every
  project-level write must `touchProject` — exactly what the existing route cores
  do, which is why MCP must reuse them (§3). The sync test (spec §10.3) is
  implemented as: MCP write → `boardVersionStamp` changes + board payload carries
  the change (move between columns, and delete-to-archive) — the same signal the
  desktop poll consumes. No desktop code change is needed for agent writes.
- The desktop "island" (frontend/dist) pins board-surface files from the web repo
  by checksum, including `js/i18n-en.js`/`i18n-fa.js` — adding i18n keys changes
  those files and will need an island re-pin in hibana-desktop at the end
  (PIN_REF/PIN_PACKAGE_VERSION bump; the i18n files are carried verbatim, so it is
  the safest kind of re-pin). Coordinated to happen once, after Phase 7, to avoid
  conflicting with the other agent working in that repo.

## 7. Lifecycle / delete rules inventory (for S4 parity)

| Entity | Delete behavior |
|---|---|
| project (non-spark) | soft-delete `deleted_at` → Settings → Trash → restore; cron purge after 7 days |
| project (spark) | hard delete only with explicit `?force=1` |
| dev task | `DELETE` = hard delete (+ tag usage recount); "Archive done" moves to `project_archives` (permanent, restorable) |
| sadhana (to-do) | soft-delete with 7-day undo + restore + hard delete |
| vault note | soft-delete → Trash → restore / purge |
| hurdle / link | hard delete (no trash) — hence not MCP-deletable in v1 (§4.3) |

## 8. i18n, RTL, design tokens

- New UI text: both `public/js/i18n-en.js` and `i18n-fa.js` (parity gate counts
  keys), server fragments via `trFor()`. FA uses Jalali dates via the existing
  `jalali.ts` helpers. CSS logical properties only (rtl.css is loaded LAST by
  contract). New styles go in a NEW sheet (`public/css/mcp.css`) wired only into
  `settings.html` — avoids touching `board-bundle.css`/`devboard.css` (the desktop
  island's pinned sheets) except where unavoidable.
- Cache-bust: every changed `public/` file bumps `?v=` on all referencing pages +
  the SW shell list/version (`check-cache-bust` gate enforces).
- The MCP Settings tab is added to `public/settings.html` (tab bar + section) with
  its JS in a new `public/js/mcp-settings.js` — the page already registers Alpine
  components via `__hibanaPage` (boot.js drains before Alpine walks).

## 9. Free-plan limits relevant to MCP (all verified current)

Workers Free: 100k requests/day, 10 ms CPU/invocation — a stateless MCP request is
a handful of D1 queries, comfortably inside. D1 free: 5M rows read / 100k rows
written / day, 5 GB storage — token lookup (1 read), optional rate-limit upsert
(1 write), audit insert (1 write), tool queries (bounded by limit/cursor + indexes)
— fine for a single-owner invite-only app. KV not needed by MCP. No Durable
Objects, no paid features, no new services. The Workers AI binding is untouched.

## 10. Test / verify / deploy commands (what each phase milestone runs)

- Local ladder: `npm run verify` (tsc --noEmit → eslint 0 warnings → vitest → prod
  build → portability → fn-shape → boundaries) + `node scripts/check-escape-lint.mjs`
  + `node scripts/check-i18n-parity.mjs` + `node scripts/check-cache-bust.mjs` +
  `node scripts/check-css-bundles.mjs` + bundle/precache budgets + `npm run smoke`.
- Workers lane: `npm run test:workers` (real wrangler dev + local D1).
- Deploy: push to main (CI must be green) → CD auto-deploys dev then prod with
  health probes; manual: `npm run deploy` / `npm run deploy:prod`.
- Migrations: dev first (`node scripts/d1-migrate.mjs --db pm-app-dev --name
  00XX_...`), prod only after `npm run bookmark:prod` + verifying the migration is
  purely additive. All MCP tables are NEW tables — additive by construction.
- Versioning per repo rules: bump `package.json` patch per milestone, worklog +
  Changelogs rows, zip via `scripts/make-zip.mjs` into the owner's download folder.

## 11. Open decisions recorded (cheap to reverse)

1. MCP path prefix: `/mcp` exactly as spec; OAuth endpoints under `/oauth/*`;
   discovery under `/.well-known/*` (path-aware variants per RFC 9728/8414).
2. Token format: `hib_` + 43 chars base64url (32 bytes CSPRNG), SHA-256 hash at
   rest, prefix (first 8) + last 4 shown in UI, constant-time compare via the
   existing `timingSafeEqualStr`.
3. Rate limits: per-token (D1 fixed-window, the existing `rate_limits` table +
   `hitRateLimit` pattern with a new rule) and per-IP on unauthenticated endpoints
   (metadata + register), so the free D1 write budget is respected.
4. OAuth access tokens: 1 h, refresh rotation with family revocation on reuse;
   audience bound to the request's MCP resource URL (RFC 8707 `resource`
   parameter), stored hashed.
5. Pending approvals expire after 7 days (spec §7.5); audit rows 90 days (spec
   §7.6) — cleanup piggybacks on the existing 30-min cron tick (lazy sweep), no new
   cron.
6. `whoami` + `search` are always-available tools (spec §8.2).

No finding makes the spec impossible. Proceeding to Phase 1.

---

## 12. RECON v2 — Phase 0 of HIBANA-MCP-TOKENS-SPEC.md (2026-12-01)

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Spec under test: `HIBANA-MCP-TOKENS-SPEC.md` (root, CEMENTED at 7484fdc). Baseline
verified before any v2 code: working tree clean at `7484fdc8`, `node --check sw.js`
clean, `tsc --noEmit` 0, `eslint 0`, `vitest run` **1124/1124** (matches
Changelogs §1's pinned count). Last migration on disk: `0072` — **0073 is free**
and carries the spec's exact name `0073_mcp_verbs_actions.sql`. Both live workers
sit at schema 71 / runtime d42278b (per S271; not touched in Phase 0).

What this section is: the v1 recon's continuation for the v2 build — the four
Phase-0 deliverables the spec names (§16 Phase 0: spec-vs-repo drift,
desktop-request identification, desktop island state, the web-route inventory for
user-action journaling) plus every load-bearing fact the later phases rely on.
The repo wins for facts; the spec wins for behavior.

### 12.1 Spec §2 baseline — re-verified, drift list

Every v1-baseline fact in spec §2 was re-checked in code at 7484fdc8. All hold.
Three cosmetic/adjacent drift points worth pinning (none changes v2 behavior):

1. **The Kanban enum is FIVE lanes, not four.** v1 RECON §2's line said four
   (`idea|planned|in_progress|done`); the real `KANBAN_COLUMNS` (types.ts:23) is
   `idea, bug, planned, in_progress, done` — `bug` exists since migration 0034.
   v2 touches nothing here (the columns ride `move_task` unchanged), but any v2
   doc/example that says "four lanes" must say five.
2. **`MCP_SERVER_VERSION` is stale** (`'0.4.1.57'` in tools.ts:43 vs package
   `0.4.1.59`). It rides the first v2 code commit (Phase 1 bumps it with the
   package version, house practice).
3. **`whoami` still exposes the v1 shape** (`areas`, `can_delete`,
   `can_change_project_status`). Phase 2 extends it with the v2 verb matrix (the
   consent screen + agents read capabilities from it); keep old keys for
   connected clients and add the new ones additively.

Everything else checked clean: engine purity + order (`engine.ts`), the delete
cores and their per-type area routing (`dispatch.ts` deleteWriteTool +
`writes.ts`), the 7-day/90-day sweep shape (`grants.ts mcpSweep` — v2 adds the
journal pruning as additional statements in the SAME function), the audit row's
fire-and-swallow contract (`auditMcp`), idempotency (0071), OAuth + PAT token
models, `/api/mcp-settings/*` session-authed admin surface, `mcp-settings.js`
(Alpine, EN+FA keys present), `settings.html`'s `#settings-mcp` tab +
`mcp.css` + `?v=` bumps, and `get_change_status`'s current approval-mode-only
gating (dispatch.ts:713 + toolVisible 'approvals' — the exact seams the spec's
§7.5/§12 v2 changes widen).

### 12.2 Desktop-request identification (spec §8 parenthetical — the V10 signal)

**Finding:** the desktop's Go HTTP client (`hibana-desktop internal/api/client.go`,
one `Request` path for every outbox/board write) sets `Accept`, `Content-Type`,
`Origin` (the T6 CSRF gate) and `If-None-Match` — and **no** identifying header
of its own. Go's `net/http` default UA (`Go-http-client/1.1`) is the only
implicit signal on the wire today; no `X-Hibana-*` header exists anywhere in the
desktop's request path.

**Decision (cheap, reversible; per AGENTS.md §1 it goes to DECISIONS.md at the
end of the phase-batch):** user-action attribution reads an explicit
**`X-Hibana-Client: desktop`** request header when present → `actor_label`
"You (desktop)"; absent → "You (web)". Phase 6's desktop change adds exactly
one line to `client.go`'s request builder (`req.Header.Set("X-Hibana-Client",
"desktop")`) so the signal is explicit and forward-stable; until that ships,
`journal.user()` also treats UA `^Go-http-client/` as desktop (the interim
fallback covers the current deployed desktop build; both rules are additive and
cheap). Browsers never send that UA and the desktop is the only Go client, so
misattribution risk is negligible. The header is NOT security-relevant (the
session cookie remains the auth; the label is display-only attribution).

### 12.3 Desktop island state (spec §14 first bullet — the honest reading)

**Fact:** the island (`frontend/dist` + `scripts/sync-island.mjs`,
PIN_REF `5a10b036` @ web v0.4.1.57) pins board-surface files only —
`index.html`, `sprint.html`, their JS set (devboard.js, board-page.js, …) and
the i18n trio (`i18n-en.js`/`i18n-fa.js` carried verbatim, MCP v1 keys
wholesale). There is **no settings.html in the island** and no AI Access
surface in the desktop's own settings sheet (desktop-settings.js is
desktop-owned): v1 shipped exactly this way on purpose (S269: "AI Access lives
in the unpinned settings.html, and agent writes reach the desktop through its
existing board sync").

**Reading of spec §14 line 1** ("The desktop's unpinned settings.html + its JS
bundle receive the same editor matrix and activity tab — same assets pattern as
the v1 AI Access sync"): the v1 AI Access sync pattern WAS "nothing pinned, the
i18n keys ride the trio, the panel stays a web surface." Applying the same
pattern to v2 means the desktop needs NO new panel surface; what it needs is:

1. the pinned i18n trio re-pinned once at the end (Phase 6) so the new v2 keys
   ride it (the safest kind of re-pin — files carried verbatim);
2. the `X-Hibana-Client` header (§12.2) so desktop writes journal as
   "You (desktop)" — the V10 functional change;
3. the Phase-6 probe proving hard-deleted tasks never reach the desktop
   (404-on-pull = the expected sync outcome, spec §14 line 2).

A desktop-native AI Access panel (matrix editor inside the Wails settings
sheet) would be a NEW desktop-owned surface v1 never had — out of the v2
pattern unless Ali asks. Recorded here so Phase 4/6 don't invent one; if Ali
wants token management inside the desktop app itself, that's a follow-up on
top of the same admin API.

### 12.4 Web-route inventory for user-action journaling (spec §6 v2 addition, V10)

The six areas' mutating handlers, exact files (verified by grep at 7484fdc8).
Phase 3 instruments each with ONE `journal.user()` call after success —
additive, swallowed failures, zero response-shape change:

| Area | File | Mutating handlers (route → journal kind) |
|---|---|---|
| projects + ideas | `src/routes/projects/index.ts` | `POST /` → create (also the spark/idea path); `POST /reorder` → move; `PATCH /:id` → update; `DELETE /:id` → soft_delete; `POST /:id/restore` → update (restore); `POST /:id/revive`, `/:id/archive`, `/:id/unarchive` → status_change; `POST /:id/note` → update; sparks folders `POST/PATCH/DELETE` + banner PUT/DELETE → update (folder ops, V11-adjacent); logo PUT/DELETE → update |
| tasks (Kanban) | `src/routes/devboard/tasks.ts` | `POST devtasks` → create; `POST /reorder` → move; `PATCH /api/devtasks/:id` → update; `DELETE /api/devtasks/:id` → hard_delete (see the note below); `archive-done`/`clear-done` → update; tags/deps POST+DELETE → update |
| todo | `src/routes/sadhana/tasks.ts` | `POST /tasks` → create; `PATCH /tasks/:id` → update; `complete`/`uncomplete` → update; `move`/`reorder` → move; `DELETE /tasks/:id` → soft_delete; `DELETE /tasks/:id/hard` → hard_delete; `restore` → update; `DELETE /recur-history/:taskId` → update |
| notes | `src/routes/vault/notes.ts` | `POST /notes` → create; `PATCH /notes/:id` → update; `duplicate` → create; `reorder` → move; `DELETE /notes/:id` → soft_delete; `restore` → update; `purge` → hard_delete |
| notes folders | `src/routes/vault/folders.ts` | `POST/PATCH/DELETE /folders*` → update (folder ops) |
| sticky | `src/routes/quicknotes.ts` | `POST /` → create; `PATCH /:id` → update; `POST /list/:id` → create (item); `PATCH /list/:itemId` → update (toggle); `DELETE /list/:itemId` → update (item removed); `DELETE /:id` → soft_delete; `move`/`reorder` → move; `restore` → update |

Note on `DELETE /api/devtasks/:id` → the app's own task delete is a plain
`DELETE FROM dev_tasks` (hard) while MCP `delete_item` uses the
`project_archives` shelf — the WEB route hard-deletes, so its user row
journals kind `hard_delete` with the row snapshot (user rows are
not_undoable in v2, but the snapshot is still recorded for the timeline's
before→after). Same for vault `purge` and sadhana `/hard`.

Desktop writes ride these same handlers (outbox → same REST endpoints), so
they journal identically modulo the §12.2 label. Hono context carries the
request headers at each handler — no plumbing needed.

### 12.5 Load-bearing facts for Phases 1–6

- **`quick_notes` full row** (0010 + 0017 + 0020 + 0021 + 0028 + 0038):
  `id, user_id, kind, title, content, project_id, deleted_at, created_at,
  updated_at, sort_order, color, note_date, sticky, done` — the hard-delete
  snapshot/re-insert must use `SELECT *` + a column-name-built INSERT (never a
  fixed column list) so later migrations can't silently break re-insertion.
  Same pattern for every hard-deletable table.
- **Snapshot cap (T6):** `NOTE_BODY_LIMIT = 200_000` chars
  (`vault/helpers.ts:16`) — a full vault-note row fits under 256 KB; every
  other area's rows are tiny. Oversized future payloads degrade to
  `not_undoable` with the reason.
- **Sweep extension point:** `mcpSweep()` in `services/mcp/grants.ts` is the
  one retention home — v2 adds journal JSON pruning at `undo_expires_at` and
  the 90-day row delete there (same cron wiring: `sweepMcpDaily`/`sweepMcpLazy`).
- **Engine v2 shape (spec §10):** `McpActionKind` widens to
  `read|write|soft_delete|hard_delete|status_change`; new error code
  `HARD_DELETE_NOT_ALLOWED` joins `McpErrorCode`; `McpGrant` gains
  `verbs: Record<McpArea, VerbSet>` with the v1 `areas` kept in sync for old
  readers (T2's both-columns contract); `normalizeVerbs` must be pure and its
  output never more permissive than input.
- **Journal insert point (spec §11 "one place, the dispatch layer"):**
  `dispatchTool`'s post-run seam + the approve path in `approvals.ts`
  (approved writes journal at APPLY time) — the same seam the audit row uses
  in `tools.ts` registerWriteTools (the durable `waitUntil` lesson applies to
  journal writes too: never floating promises on Workers).
- **Migration 0073 must be additive-only SQL** reviewable by hand:
  `ALTER TABLE mcp_grants ADD COLUMN verbs_json TEXT;` + `CREATE TABLE
  mcp_actions …` + the four §9.2 indexes; no triggers, no data rewrites, and
  the dev D1 gets it first (`node scripts/d1-migrate.mjs --db pm-app-dev
  --name 0073_...`) — never prod by hand.

### 12.6 Verdict

No spec assumption is impossible or contradicted by the repo; the three
drift points are cosmetic and the two open interpretation points (desktop
attribution signal, desktop island surface) have recorded defaults. Proceeding
to Phase 1 (migration 0073 + engine v2 + full unit matrix).
