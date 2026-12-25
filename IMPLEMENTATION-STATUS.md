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
| D1 | Desktop half: localapi Go twins + store/sync for check-in + island re-pin + release | **Done + RELEASED — `v0.1.114-desktop` PUBLISHED 2026-12-25T13:48:21Z** (the D1 head `3efc9fe`+`3ad0beb`+`15d60e9`+`52b62ec` + the CI-red pair fix `ed73a7b`: the m9 probe's FAB outbox count re-armed to four [the check-in stamp op] + the records' healthchecks slug redacted the secrets scan demanded; CI ×2 consecutive full attempts green at the pushed head after the recorded S21 load-flake was honestly told between; the `--no-ff` merge `0fa74d7` carrying both versions; the tag lane ALL SIX GREEN; every asset digest MATCH ×4; both workers {ok, schema 79} ×2 — the desktop repo's RECON §82 is the full record) |
| C-audit | Corrective round pre-implementation audit (owner's corrective spec + concept filed; zero product bytes) | **Done** (2026-12-25 — `docs/PnT-CORRECTIVE-SPEC.md` + `docs/PnT-CORRECTIVE-AUDIT.md`; the implementing session follows `docs/PnT-CORRECTIVE-SESSION-PROMPT.md`) |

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

**THE WHOLE FEATURE ROUND IS BUILT, MERGED AND RELEASED.** The desktop half
(D1) shipped through the merge law on 2026-12-25 (the full record: the
desktop repo's RECON §82): the CI-red pair fix (`ed73a7b` — the m9 probe's
FAB outbox count re-armed to four for the new check-in stamp op + the
records' healthchecks ping slug redacted to the masked form the secrets
scan demanded) → CI ×2 consecutive full attempts green at the pushed head
`ed73a7b` (run 51789501451: attempt 1 the recorded S21 airplane outbox
load-flake, FIRST-EVER hit on that arm — read live from the logs, the same
check green at the identical tree; the failed-job re-run + the full re-run
both all-green) → the `--no-ff` merge `0fa74d7` carrying both versions →
the autorelease's lockstep bump `b41d75f` + the annotated tag
`v0.1.114-desktop` → THE TAG LANE ALL SIX GREEN → the release PUBLISHED
2026-12-25T13:48:21Z [Hibana 0.1.114 (island @ 69a6fcd0), 3 assets] with
every asset digest re-checked and MATCHING (installer `7607272e…48ef` ·
zip `7b306d5b…24d3` · checksums.txt `9edef72f…48c1` · the inner
`hibana.exe` `5963cc06…ba1f`) → `/releases/latest` answers v0.1.114-desktop
→ both workers re-probed ×2 {ok, db:up, schema 79}. What remains is the
owner's, not engineering:

1. The owner's acceptance on the real machine (the auto-updater delivers
   v0.1.114 within ~2h of publish) — the pack's §04 acceptance checklist
   against the real desktop app. Any regression = the next round's seeds.
2. Rotate the chat-pasted tokens (the round is closed; the classic ghp_
   token already answered 401 at the last session's open — dead).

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

## 4b. Desktop-half acceptance evidence (D1)

- **The web head this round pinned to:** `69a6fcd0` = v0.4.1.91 (the sync-contract
  commit: `last_checked_at` joins the projects delta field list — the additive
  JSON-key class — + the NEW `project_checkins` whole set, one two-key row per
  live project riding every projects-scope pull's first page; the convergence
  channel for check-in-only moves, which never touch `updated_at` by design).
  Web CI #741 + CD #608 + release #155 + uptime #433 ALL GREEN; live health:
  `{ok, db:up, schema_version:79}` on hibana.ir.
- **Store:** schema v16 (the server's 0079 ALTER verbatim) + the S06/S14 ladder
  batteries re-pinned to 16; the v4/v5 snapshot-upgrade arms stay green (the
  stamp's write is deliberately a SEPARATE guarded statement so historical-era
  SQL keeps its shape).
- **Byte-parity:** the FULL differential battery GREEN against the real localnode
  at the new pin — the m11 dashboard fragment (quiet + DUE states, EN + FA),
  M6/M7/M14/M16/M22/M22b/M25b/M25c/M26/S15…S25 — every family, one run, zero
  failures. The due-state arm seeds two aged projects at the DB level (a checked
  30d-ago row + a never-opened 24d-ago row) and compares the count pill, both
  rows, the oldest-first order and the NULL policy byte-exact in both languages.
- **Write parity:** the m11 difftest's own check-in arm — the live POST vs the
  local POST answer the same JSON shape; the mirror stamps ONLY last_checked_at
  (updated_at untouched), queues exactly one `project.checkin` op; the drain
  ships it; the pull converges the server's re-stamp; the op clears.
- **The real chain:** the m11 browser probe GREEN ×2 (59 checks — the P&T arm:
  the parent head, the two subsections, the quiet control, the popover's
  zero state, the `1–3 of 5` indicator filled client-side, the four-box grid
  order, the `?task=` deep-links) + the m22b project-detail probe (the page
  boots with the check-in POST firing through the router) + the m25c + s22
  probes. Screenshots: `docs/assets/pt-d1/` (desktop repo).
- **Gates:** `go vet` (linux + windows) EXIT=0; `go test ./...` GREEN;
  `go test -race ./...` ×2 consecutive GREEN, SKIP-grep empty; the island regen
  BYTE-IDENTICAL idempotent + `--check` OK (129 files); the D-165 yaml
  parse-check (6 jobs). The honest gofmt record: the legacy unformatted set
  moves 34→32 (api/types.go + store/dao_delta.go were touched and formatted).
- **Honest limits (this sandbox):** the Windows exe build + the installer ride
  the CI's tag lane (the canonical build host — windows-latest), and the
  owner's on-machine acceptance is the standing next step; this Linux sandbox
  proved everything provable (the byte-parity, the browser chain through the
  real localnode + the real island, the sync drain/pull convergence) but
  cannot launch the Windows app itself.

## 5. Environment notes (for the next session in THIS sandbox)

- Repos: `/home/z/my-project/hibana-source` and `/home/z/my-project/hibana-desktop`
  (clones from GitHub main; web HEAD after this round: `69a6fcd0` = v0.4.1.91,
  LIVE on hibana.ir; desktop work on `full-port`).
- The web half is DEPLOYED LIVE (CI green `24acc561` → CD shipped it; both D1s at
  schema 79 via the bookmark ritual — see Changelogs.md §9).
- Go 1.27.5 installed at `/home/z/.local/go` (`export PATH=$PATH:/home/z/.local/go`,
  `GOTOOLCHAIN=local`).
- Web deps installed (bun.lock). `npm run verify` ≈ 3–4 min.
- Credentials: use the ones in the session prompt ONLY; never commit them. Rotate the
  chat-pasted GitHub token when the feature round closes (AGENTS.md secrets rule).
