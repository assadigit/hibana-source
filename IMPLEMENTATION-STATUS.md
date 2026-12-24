# IMPLEMENTATION-STATUS — Projects & Tasks dashboard redesign (Web + Desktop)

Tracking file for the **Hibana Projects & Tasks Implementation Pack** (the ZIP at the repo
root: `Hibana-Projects-and-Tasks-Implementation-Pack.zip`). Product decisions are fixed in
the pack (`reference/DECISION-LOG.md` inside the ZIP); this file records what is DONE, with
evidence, and what remains. Update at the end of every session (pack §02 rule 7).

> Repo rule order: `AGENTS.md` (this repo) → the pack's session specs → this file.

## Current state — ONE LINE PER SESSION

| Session | Scope | Status |
|---|---|---|
| 00 | Discovery + baseline + this file + `CHANGELOG-IMPLEMENTATION.md` | **Done** (2026-12-25, web — checkpoint commit, see changelog) |
| 01 | Parent Projects & Tasks section + data flow | Not started (web) |
| 02 | Five-state carousel (indicator, bounds, keyboard) | Not started (web) |
| 03 | Project check-in (migration, control, due list, reset-on-open) | Not started (web) |
| 04 | Cross-project task aggregation (5 previews, 4/2/1 grid) | Not started (web) |
| 05 | Task → Kanban deep-link locate + highlight + responsive polish | Not started (web) |
| 06 | Regression + visual QA + release | Not started |
| D1 | Desktop half: localapi Go twins + store/sync for check-in + island re-pin + release | Not started (the twin-law rung after the web half — see §4) |

Per-session evidence lands in `CHANGELOG-IMPLEMENTATION.md` as each session closes.

---

## 1. Architecture map (verified 2026-12-25, web @ `b80ee790` / v0.4.1.90, desktop @ pin `71fd8a56` / v0.4.1.90)

### 1.1 Web (hibana-source)

- **Stack:** Hono (TypeScript) on Cloudflare Workers (D1) or Node 24+ (`node:sqlite`); static
  HTML + htmx + Alpine.js frontend; no React; plain CSS modules + IIFE JS globals.
  Build = `scripts/build.mjs` (esbuild → content-hashed `/dist/` + HTML wiring).
- **Dashboard page shell:** `public/dashboard.html` → `<main class="shell-dash">` with
  `hx-get="/api/dashboard"` (htmx swaps the fragment). Skeleton block mirrors the real
  section structure (must stay in sync with the server fragment).
- **Dashboard fragment:** `src/routes/dashboard.ts` (`GET /api/dashboard`, htmx branch).
  Sections: `todo` / `projects` / `notebook` / `activity`, user-ordered via
  `user.dash_order`, visibility via `dash_show_*` columns; the `projects` section contains
  BOTH panels today: the projects panel (stage carousel) and the `ov-tasks` overview panel
  (`dashboard.ts:569-643`).
- **Project stages (existing, canonical):** `PROJECT_STAGES = ['planning','queued',
  'developing','awaiting_dev','operational']` (`src/types.ts:166`); dashboard carousel order
  `CAROUSEL` (`dashboard.ts:31`). Labels via `statusLabel()` (`src/lib/html.ts`) — EN:
  Planning / Up Next / Developing / On Hold / Operational; FA: برنامه‌ریزی / در نوبت /
  در حال توسعه / توقف توسعه / عملیاتی. `spark` stays a Sparks-page concept.
  **Pack mapping: Planning→planning, Up Next→queued, Developing→developing,
  On-Hold→awaiting_dev, Operational→operational. No new enum values needed.**
- **Stage carousel (existing):** `.stat-carousel` scroll-snap rail; 3 visible desktop /
  2 ≤980px / 1 ≤640px (`public/css/dashboard.css:188-198`); driver `syncStatCarousel` in
  `public/js/app.js:2263-2316` (dots, prev/next `disabled` at ends, RTL-aware scrollBy,
  reduced-motion aware). Empty stages marked `.is-empty` (hidden ≤640px when siblings have
  projects).
- **Task categories (existing, canonical):** `OV_STATUSES = ['idea','bug','planned',
  'in_progress']` (`src/routes/projects/helpers.ts:401`); labels `ovLabel()` — EN: Ideas /
  Problems / Plans / In Progress; FA: ایده‌ها / مشکلات / برنامه‌ها / در حال انجام.
  **Pack mapping: Ideas→idea, Problems→bug, Plans→planned, In Progress→in_progress.**
- **Task aggregation (existing):** `loadOverviewData()` (`helpers.ts:412-459`) — counts
  (full scope: user's active projects, `deleted_at IS NULL`, `archived_state != 'offline'`)
  + 3 most-recently-updated previews per status; consumed by the dashboard
  (`dashboardOverviewRowHtml`, `helpers.ts:576`) AND the tasks page
  (`overallTasksHtml`, `helpers.ts:553`, destination `/tasks.html?status=…`).
- **Task preview rows (existing):** `.ov-item` = title (primary) + project name below +
  project identity hue dot `projectHueVar()` (`helpers.ts:512`, the S179 12-token
  `--ident-*` family) — already per-row, no shared footer.
- **Kanban board:** the project detail page `public/project.html` loads
  `GET /api/projects/:id` (route mounted at `src/app.ts:268`); the board =
  `.pd-board-grid` with columns `COLS = idea/bug/planned/in_progress/done`
  (`src/routes/projects/detail-helpers.ts:211-217`); task cards =
  `.pd-task-wrap[data-pd-task="<id>"]` in `.pd-tasks[data-pd-tasks="<col>"]`
  (`detail-helpers.ts:662-663`). Client logic: `public/js/project-page.js`.
- **Project check-in semantics:** NONE existed (`last_check*`/`last_view*` absent from all
  78 migrations) → new column required, migration `0079` (see §3).
- **i18n:** server fragments use inline pairs `t(en, fa)`; client dictionaries
  `public/js/i18n-en.js` / `i18n-fa.js` (parity gate `npm run check-i18n-parity`).
- **Cache-bust discipline:** any CSS/JS edit bumps `?v=` on EVERY referencing HTML page
  (CI gate `npm run check-cache-bust`). SW bump only on `sw.js` logic changes (none needed).
- **Verify battery:** `npm run verify` = sw syntax + tsc + eslint + vitest + prod build +
  portability + fn-shape + import boundaries. Baseline (pre-work): **GREEN — 148 files /
  1566 tests**.

### 1.2 Desktop (hibana-desktop)

- **Stack:** Go + Wails v2 + WebView2 + `modernc.org/sqlite`; same account/cloud data.
- **Shared frontend = THE ISLAND:** `frontend/dist/` is a checksum-pinned snapshot of the
  web's `public/` surface, generated by `scripts/sync-island.mjs` (`PIN_REF`/
  `PIN_PACKAGE_VERSION` — NEVER hand-edit; recorded seams only). Pin at session start:
  `71fd8a56` @ v0.4.1.90, 129 files, `--check` gate **GREEN**. Island moves by bumping the
  pin + re-running the pipeline; `frontend/dist/web-ref.json` + `desktop.yml`
  `WEB_REF`/`WEB_VERSION`/`SYNC_REF` twins move together (the DT-1 twin law).
- **Server-fragment twins (NOT shared code — mirrored Go):** `internal/localapi/`
  renders the same htmx fragments offline. Dashboard twins:
  `dashboard.go` + `dashboard_render.go` (`dashProjectsSectionHTML`, `dashStatBox`,
  `dashActivity`…) + `dashboard_fragment.go`; overview twins: `ovtasks.go` +
  `ovtasks_render.go`; projects page: `projects_fragment.go`/`projects_render.go`; project
  detail: `detail.go`/`detail_render.go`/`detail_board.go`; kanban writes:
  `kanban_write.go`. Differential parity is enforced by the `difftest_*_test.go` battery
  against the real web checkout (localnode harness, `HIBANA_S13_SCENARIOS` gate).
- **Store:** `internal/store/schema.go` + `schema_v7…v15.go` mirror the server DDL; sync
  engine `internal/sync/` (scopes/collections, outbox, tombstones) +
  `internal/store/outbox_v2.go`. The projects sync sheet carries a fixed field list
  (`internal/sync/convert.go`).
- **Desktop baseline (pre-work):** `go vet ./...` (linux+windows) **clean**;
  `go test ./...` **16 packages OK**; island `--check` **OK**. (Toolchain installed at
  `/home/z/.local/go` in this sandbox; race battery not run in S0.)

### 1.3 Shared-implementation verdict (pack §03 requirement)

The shared frontend exists and is real: every HTML/CSS/JS file lives once in
`hibana-source/public/` and is copied verbatim into the desktop island by
`sync-island.mjs`. **What cannot be shared is the server-side fragment rendering**
(web = TypeScript/Hono, desktop = Go/localapi mirror kept honest by difftests) and the
persistence path (D1/SQLite server DB vs the desktop's local mirror + outbox sync).
This is the repo's own standing architecture (desktop README "the shared-feature law");
per pack §02 rule 3 the web half lands first, then the desktop half in the SAME feature
round (Go twins + island re-pin + sync-contract extension for `last_checked_at`).

## 2. Product mapping (no new vocabularies)

| Pack term | Existing identifier | Where |
|---|---|---|
| Planning | `planning` | types.ts:166 |
| Up Next | `queued` | types.ts:166 |
| Developing | `developing` | types.ts:166 |
| On-Hold | `awaiting_dev` | types.ts:166 |
| Operational | `operational` | types.ts:166 |
| Ideas | `idea` (dev_tasks.status) | helpers.ts:401 |
| Problems | `bug` | helpers.ts:401 |
| Plans | `planned` | helpers.ts:401 |
| In Progress | `in_progress` | helpers.ts:401 |
| Project color | `projectHueVar(id)` — S179 12-token identity hue | helpers.ts:512 |

## 3. Check-in design decisions (planned; pack §03.4 compliant)

- **Field:** `projects.last_checked_at TEXT` (UTC ISO, nullable) — migration
  `0079_project_checkin.sql` (next number; 0078 is the current head).
  **Legacy policy:** NULL = never checked → due immediately, but rendered with a
  "Not checked yet" line instead of a fabricated date. Rationale: an empty timestamp is
  genuinely unknown; backfilling `updated_at` would hide exactly the projects the owner
  stopped opening (the reminder's purpose). To be tested explicitly.
- **Scope:** all five `PROJECT_STAGES`, active projects only (same scope as the
  dashboard's projects section: `deleted_at IS NULL AND archived_state != 'offline'`).
- **Reset trigger:** `POST /api/projects/:id/check-in` called by `project-page.js` ONLY
  on the page's initial successful detail load (not on htmx refreshes, task edits, board
  moves, notes, or background refetches). Server updates only the timestamp column
  (never `updated_at` — a check-in is not a content change, so it must not reorder
  activity/recent lists or bump the project in sync content fields).
- **Due rule:** `isDue = now >= last_checked_at + 14 days` (`CHECK_IN_INTERVAL_DAYS = 14`,
  shared pure utility, UTC epoch math — timezone-safe; unit-tested at the 14-day
  boundary).
- **Sync/desktop:** `last_checked_at` rides the projects sync sheet (web
  `src/services/sync/delta-collections.ts` field list + desktop
  `internal/sync/convert.go` + store DDL bump) — lands with the desktop half (D1).

## 4. Remaining work & order

1. **S01–S05 (web)** per the pack session files, one checkpoint commit each, verify green.
2. **S06 (web)**: full verify + i18n parity + cache-bust + dist wiring + the screenshot
   matrix (needs a browser-capable environment; fall back to recording the gap).
3. **D1 (desktop)**: Go fragment twins for the new dashboard (parent structure, range
   indicator, check-in control + due list, 5-preview overview, deep links), store +
   outbox + sync contract for `last_checked_at`, difftest arm updates, island re-pin to
   the web HEAD (`PIN_REF`/`PIN_PACKAGE_VERSION` + `desktop.yml` twins + `web-ref.json`),
   PARITY/RECON rows, gates, release ritual.
4. Close-out: final report per pack §02 rule 9; rotate the chat-pasted tokens.

## 5. Environment notes (for the next session in THIS sandbox)

- Repos: `/home/z/my-project/hibana-source` and `/home/z/my-project/hibana-desktop`
  (clones from GitHub main, remote URLs sanitized; push with the session-provided token,
  which is stored OUTSIDE the repos — never commit it).
- Go 1.27.5 installed at `/home/z/.local/go` (`export PATH=$PATH:/home/z/.local/go`,
  `GOTOOLCHAIN=local`).
- Web deps installed (bun.lock). `npm run verify` ≈ 3–4 min.
- Credentials: use the ones in the session prompt ONLY; never commit them. Rotate the
  chat-pasted GitHub token when the feature round closes (AGENTS.md secrets rule).
