# IMPLEMENTATION-STATUS — Projects & Tasks dashboard redesign (Web + Desktop)

Tracking file for the **Hibana Projects & Tasks Implementation Pack** (the ZIP at the repo
root: `Hibana-Projects-and-Tasks-Implementation-Pack.zip`). Product decisions are fixed in
the pack (`reference/DECISION-LOG.md` inside the ZIP); this file records what is DONE, with
evidence, and what remains. Update at the end of every session (pack §02 rule 7).

> Repo rule order: `AGENTS.md` (this repo) → the pack's session specs → this file.

## Current state — ONE LINE PER SESSION

| Session | Scope | Status |
|---|---|---|
| 00 | Discovery + baseline + this file + `CHANGELOG-IMPLEMENTATION.md` | **Done** (2026-12-25, web `62cb7b54`) |
| 01 | Parent Projects & Tasks section + data flow | **Done** (web, with 02 — `feeceb46`) |
| 02 | Five-state carousel (indicator, bounds, keyboard) | **Done** (web, with 01 — `feeceb46`) |
| 03 | Project check-in (migration 0079, control, due list, reset-on-open) | **Done** (web — `20f9ce59`) |
| 04 | Cross-project task aggregation (5 previews, 4/2/1 grid) | **Done** (web — `69d9fb1f`) |
| 05 | Task → Kanban deep-link locate + highlight + responsive polish | **Done** (web — `f4371de6`) |
| 06 | Regression + visual QA (web half) | **Done + LIVE** (web `0ec439fe`→`b25eb11d`: CI green on `24acc561`, deployed by CD; migration 0079 applied to BOTH D1s with the bookmark ritual — prod `00003971…`, dev `00001c1e…`; live health: schema 79 on hibana.ir + dev) |
| D1 | Desktop half: localapi Go twins + store/sync for check-in + island re-pin + release | **Not started** — the next session's rung (see §4) |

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

**The WEB half is DONE (Sessions 00–06).** The desktop half (D1) is the one remaining
rung — per the twin law it lands in the same feature round:

1. Mirror the new dashboard fragment HTML in Go (`internal/localapi/dashboard_render.go`
   + `dashboard_fragment.go`): the parent Projects & Tasks head, the check-in control
   + due list (same S3 policy: NULL → created_at fallback, 14 days, oldest first),
   the range indicator element, the 5-preview overview, the deep-link hrefs.
2. Check-in persistence on desktop: store DDL bump (projects.last_checked_at), the
   local write path (project page entry offline), the outbox + sync-contract extension
   (`internal/sync/convert.go` + sheet + `internal/store/outbox_v2.go`), the web sync
   side (`src/services/sync/delta-collections.ts` projects field list — add
   last_checked_at to the web sheet too, same round).
3. The project-detail deep-link handling is island JS (project-page.js) — rides the
   re-pin for free; record a transport seam for the new `fetch('/api/projects/:id/check-in')`
   call site in `scripts/sync-island.mjs` (offline: the localapi write twin).
4. Island re-pin: `PIN_REF`/`PIN_PACKAGE_VERSION` + `desktop.yml` `WEB_REF`/
   `WEB_VERSION`/`SYNC_REF` twins to the web HEAD of this feature round, re-run
   `sync-island.mjs`, regen `web-ref.json`, update PARITY.md + RECON.md rows.
5. Difftests: extend `difftest_dashboard_*` arms for the new fragment + payload fields
   (checkinRows-driven markup); add a check-in write-parity arm.
6. Gates: `go vet` (both targets), `go test ./...`, island `--check`, then the release
   ritual (autorelease rides the merge law). Verify against the same localnode harness
   (`HIBANA_S13_SRC=<this checkout>`).
7. Close-out: final report per pack §02 rule 9; rotate the chat-pasted tokens.

## 4a. Web-half acceptance evidence (Sessions 00–06)

- **Battery:** `npm run verify` GREEN after every checkpoint; final run 149 files /
  1583 tests (includes the new `src/tests/projects-tasks-dashboard.test.ts`: due-rule
  boundaries, NULL policy, reset-only-on-entry, no-reset-on-task-edit, due-list
  rendering + scope, 5-preview cap with full counts, per-row attribution, responsive
  grid pins, deep-link hrefs + locate-handler source pins).
- **Live (local Node server, real seeded data, headless Chromium):**
  - Carousel: 3 stage cards per page at 1440px, **2 at 980px, 1 at 390px**; indicator
    reads "1–3 of 5" (EN) and "۱–۳ از ۵" (FA — after the lazy-dict re-run fix,
    `hibana:i18n` → `initStatCarousel`); arrows genuinely `disabled` at the ends.
  - Check-in: control beside the Projects heading with the honest count
    ("3 projects to check"), popover opens/closes, **Escape restores focus to the
    toggle** (asserted via `document.activeElement`), "Not checked yet" for
    never-opened rows, "Checked 1mo ago" (the double-`ago` copy bug was caught in
    live QA and fixed). DB inspected after page opens: ONLY the opened project's
    `last_checked_at` moved — task edits and unopened projects untouched.
  - Tasks grid: 4 columns at 1440px, **2 at 980px, 1 at 390px**, `overflow-x: visible`
    (the old scroller retired); 5 preview rows per category with the FULL count in
    the pill; per-row project name + identity-hue dot under each title.
  - Deep link: `/project.html?id=…&task=…` flashes the exact task card
    (`.pd-task-flash`, in-viewport: true) without touching any data; the missing-task
    toast arm is unit-pinned.
  - Zero console/page errors across the tested flows (EN + FA).
- **Screenshots (8, delivered with the session handoff — not committed to the repo):**
  desktop EN light/dark, check-in popover, desktop FA/RTL light, tablet 980 FA,
  tablet 980 FA (breakpoint), mobile 390 FA, task deep-link flash. VLM-reviewed:
  hierarchy, placement, and attribution all confirmed; defects found (the double-`ago`
  copy) were fixed in the same session.

## 5. Environment notes (for the next session in THIS sandbox)

- Repos: `/home/z/my-project/hibana-source` and `/home/z/my-project/hibana-desktop`
  (clones from GitHub main; web HEAD after this round: `b25eb11d`).
- The web half is DEPLOYED LIVE (CI green `24acc561` → CD shipped it; both D1s at
  schema 79 via the bookmark ritual — see Changelogs.md §9).
- Go 1.27.5 installed at `/home/z/.local/go` (`export PATH=$PATH:/home/z/.local/go`,
  `GOTOOLCHAIN=local`).
- Web deps installed (bun.lock). `npm run verify` ≈ 3–4 min.
- Credentials: use the ones in the session prompt ONLY; never commit them. Rotate the
  chat-pasted GitHub token when the feature round closes (AGENTS.md secrets rule).
