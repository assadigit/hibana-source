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
| C-fix | The corrective round (web half): composition merge + check-in reminder panel + carousel cards + task typography + the due-query scope | **Done** (2026-12-25/26 — `20fa18fd` [spec §2–§6: the ONE `.dash-pt-panel` parent workspace card with the hairline divider, the nested outlined layers retired, the S72 amber banner GONE, the compact REMINDER PANEL + inline due list, stage-tinted borderless cards with accent-bar rows + check-in-vocabulary dates + per-stage empty states, neutral 600/0.9rem task titles + full-opacity project lines, the due query scoped to the five lifecycle stages — sparks out, the audit's "31" answer resolved] + `2c4bdd5e` [the VLM refinements + the acceptance family `docs/assets/pt-corrective/` + package 0.4.1.92] + `1a8ee39a` [the neutral-ink due-row fix — the anchor's `a{color:var(--link)}` leak rendered the check-in names TEAL light / CLAY-ORANGE dark, caught by the session's own VLM re-verification before the push; dashboard.css v52, package 0.4.1.93]. The re-pinned battery: `npm run verify` ×2 GREEN [149 files / 1585 tests], cache-bust [the pre-existing jalali v1/v2 latent trip only — CI-invisible, see §5], dist-wiring canonical, i18n parity 1973/1973; the visual baseline re-pinned + the impacted e2e families GREEN [screenshots 4 + m42/m43/s247 20 + a11y/analytics/viewport/s121/s140/s184/s258/fa-locale-guard 44]; the desktop half twins at `06e7422` + `07753b9` — the Go twins byte-exact, the island re-pinned @ `1a8ee39a` = v0.4.1.93) |
| S07 | The owner-requested REFINEMENT round (web half): the collapsed-by-default check-in + neutral stage surfaces + lighter task cards + two-line titles | **Implemented — OWNER ACCEPTANCE PENDING** (2026-12-26 — `795ef8a5` [the SESSION-07 order: the check-in COLLAPSED BY DEFAULT — the always-expanded top-3 inline list + the non-interactive "+N more" row + the popover RETIRE, replaced by ONE compact strip [clock + label + reason + the "{n} to check" pill + the Review disclosure control] + the inline disclosure panel carrying the COMPLETE due list [every due project, name + last-checked line, each row → the project's page] in a two-column desktop grid / one-column phone accordion capped at 17.5rem/42vh; the NEVER-CHECKED-first due sort; the stage cards' NEUTRAL surfaces [the 8% --st-* tints retire; the neutral icon chip + the per-stage --badge-fg pill + the identity-hue bars keep the color]; the per-row stage date line RETIRED; the task category cards' lighter surfaces [46% grey → ~10% tint + a 1px hairline ring]; the two-line task-title window; the dashboard's quiet empty register ["No tasks in progress" alone]; the phone strip's two-row grid reflow] + `0d9a98d2` [the quiet line joins the shared icon('clock') glyph — the m11 difftest's own catch]). Ladder: dashboard.css v53 + app.js v234 + package 0.4.1.94. The battery: `npm run verify` ×2 GREEN [149 files / 1587 tests] · cache-bust PASS · i18n 1973/1973 · bundles fresh · bundle-size +3.6% PASS · precache +2 KB PASS · escape-lint PASS · the visual baseline re-pinned [4/4] · the impacted families GREEN [screenshots 4 + s121/s140/s184/s258/a11y/s247-a11y 23 + viewport/fa-locale-guard/analytics 19 + m42/m43 14 — G07+H02 re-recorded to the Session-07 surface law + s247-acceptance 4] + the NEW `e2e/s270-pt-session07.spec.ts` 4/4 [collapsed <90px strip + the complete 7-row two-column list + Escape focus-restore + the five neutral surfaces] + the visual family `docs/assets/pt-session07/` [14 shots — EN/FA × light/dark × 1456×977/980/390, expanded + carousel pages; the mobile overflow probes 0px both languages; the FA range indicator verified «۱–۳ از ۵»]. The desktop half at `8af95c4` — the Go twins byte-exact at the pin, the island re-pinned @ `0d9a98d2` = v0.4.1.94. Owner visual acceptance STILL PENDING — the owner inspects the deployed result and decides) |
| S08 | The owner's five orders (spec'd 2026-12-26, implemented this session — the web half; the desktop twins are A′, the mobile pass is B): stage-box border parity + the identity-hue bar removal + bold to-do titles + the Archived 6th stage + the check-in Settings toggle | **Session A (the web half) IMPLEMENTED + PUSHED — OWNER ACCEPTANCE PENDING** (2026-12-26 — all five orders landed as ONE feature commit `e6ca8eed` = v0.4.1.95 [the records + the A2 prompt ride their own docs commits]: **F1 border parity** — `.stat-carousel .stat-box` carries the EXACT `.ov-box` surface (`border: 1px solid var(--line)` + `box-shadow: none`; the fill + radius already matched — the spec's one-rule delta, the "1px-no-ring law" comment block rewritten: one surface grammar for every box on the panel); **F2 the identity-hue bar REMOVED** — the `.spr-bar` span deleted from the SSR row (dashboard.ts) + the CSS block retired + the `projectHueVar` import dropped from the dashboard builder (the helper stays — other surfaces still speak it) + the unit pin re-pinned to ABSENCE (`not.toContain('spr-bar')`); dashboard-carousel scope only; **F3 bold to-do titles on BOTH surfaces** — the P&T task-title token set (`color: var(--text); font-weight: 600; font-size: 0.9rem; line-height: 1.4` + the S07 two-line window `-webkit-line-clamp: 2`) on the dashboard rows (`[data-task-title]`, dashboard-todo.css) AND the /to-do-list page (`.task-txt`, sadhana-board.css — the route IS the sadhana.html worker page route); typography only, markup UNCHANGED (the m11 todo arm stays green with zero twin edits); **F4 the Archived stage (the round's weight)** — migration 0080 (the 0031/0060 rebuild recipe: stash → recreate with the CHECK gaining `'archived'` → copy back with ZERO row mapping [the stage is born EMPTY — 0 archived rows on BOTH live D1s at ship, verified] → indexes + FTS triggers + the FTS rebuild; + `users.dash_show_checkin INTEGER NOT NULL DEFAULT 1`) applied to BOTH D1s with the full §9 bookmark ritual (prod `00003a80…` + dev `00001c7c…`, schema 79→80); the SIX-box carousel (Archived LAST, its own fetch LIMIT 8 + quiet empty state «No archived projects yet.» + the indicator reads `1–3 of 6` from boxes.length); the due query keeps the corrective round's ACTIVE-five scope (archived rides out BY CONSTRUCTION — zero query change; no live-count change at ship since 0 rows; a future move to Archived leaves the count BY DESIGN — recorded); the full vocabulary sweep (types.ts `PROJECT_STAGES_ALL` + `ProjectStatus` + html.ts STATUS_LABEL/FA/ICON [`archive` through the ONE icon vocabulary]; mcp tools/dispatch/writes z.enums + the StatusAction set union; validation/schemas.ts + projects-page.js LEGACY_STATUS `'archived' → itself` [the fold into awaiting_dev RETIRED — the 6th stage passes through]; the editor dropdown + the projects.html filter option + the glanceStrip SIXTH box + the rail's `status NOT IN ('spark','archived')` [the rail is planned ACTIVE work — no nav.js group needed, pinned]; calendar/reports/board/command-palette label maps; i18n EN/FA `status.archived` = Archived/بایگانی + `cmdk.statusArchived` [echo-law, parity 1977/1977]); `--st-archived: #8A8A8A` + `--badge-archived-*` the quiet gray; MCP archive/unarchive/revive + `archived_state` UNTOUCHED (the two-tier model); **F5 the check-in toggle** — `dash_show_checkin` joins the migration-0022 family (prefsSchema + both GET blocks + the Settings row in the Dashboard section [settings.html + settings-page.js shownMap/toggleCheckin + i18n `settings.checkin`/`checkinHint` — the FA term reuses the strip's own label «بررسی پروژه‌ها»]); SSR: 0 = the strip NEVER renders (not even the quiet caught-up line) AND the due query never runs (a non-promise empty array rides the conditional); the TIMER model untouched (visits keep stamping silently); default ON. THE BATTERY (all run THIS session): `npm run verify` GREEN [150 files / 1597 tests — +1 file +10 arms] · check-i18n-parity 1977/1977 · check-cache-bust PASS [20 moved files, every HTML ?v= anchor] · escape-lint 240 sinks · css-bundles fresh · bundle-size +3.8% PASS · precache 2442→2444 KB [budget raised with the written reason — the round's own bytes] · smoke ALL PASS · e2e s270 4/4 (re-pinned: six boxes + the 1px hairline) + the NEW `e2e/s271-s08-five-orders.spec.ts` 6/6 [S08-1 six boxes + border parity + zero spr-bars + `1–3 of 6`; S08-2 archived NEVER nags (the stale-stamped clue stays out; the pill counts the five ACTIVE due); S08-3 the bold to-do titles on BOTH surfaces; S08-4 the toggle off = strip absent / on = the true accumulated list + the Settings PATCH; S08-5 the projects-page sixth box + the ?status=archived browse; S08-6 FA «بایگانی» + «۱–۳ از ۶»] + screenshots/projects-home/s184 12/12 (the visual baseline re-pinned) + m42 9/9 + m43 5/5 re-run (the G07/G08/H02 families regenerated); the VLM family `docs/assets/s08-session-a/` [12 shots @1456×977, EN/FA × light/dark — the owner-shaped fleet: six boxes with 2 archived clues, the expanded due list, the toggle-OFF dashboard, the bold to-do, the Archived group + cards, the Settings row; VLM-verified]. **The CI record + the live verification:** CI attempt 1 at `a5ccc3aa` caught the a11y baseline (the dashboard's sub-40px count 51 vs 50 — deterministic, both attempts): the A/B full-list probe proved the ONE new member is the Archived box's own "View all" hop (the same `.muted.small.stat-viewall` family the five siblings carry verbatim — the owner's F4 order added the member) — the M42/G06-precedent family re-pin `3b79dace` (the written reason + the A/B proof in the spec's own baseline comment); CI GREEN at `3b79dace` → the CD lane deployed → **v0.4.1.95 CD-LIVE, verified this session**: both workers {ok, db:up, schema 80} (prod + dev re-probed) + ALL 11 carriers byte-MATCH on hibana.ir (dashboard.css?v=54 82,641 B sha256-match + dashboard-todo.css?v=28 + variables.css?v=28 + themes.css?v=10 + app.js?v=235 250,480 B + i18n-en.js?v=128 + i18n-fa.js?v=122 + settings-page.js?v=26 + projects-page.js?v=9 + project-page.js?v=90 + command-palette.js?v=21; the dev worker's carriers byte-match too) + the old ?v= URLs still answer 200 (the immutable law) + the release lane published v0.4.1.95 (2026-12-26T14:14:37Z, re-cut at the amendment head). The A′ prompt filed: `docs/S08-SESSION-A2-PROMPT.md` (from the ACTUAL state, real hashes — the Go twins map for every SSR/markup change, the store v16→v17 + the migration twin + the S14 rung, the island re-pin D-170 @ this session's head, the m11/m22b/m25c/s22 probe re-pins, the full desktop battery); Session B (the mobile pass) noted — a SEPARATE session per the owner's order. OWNER ACCEPTANCE: PENDING — implemented ≠ accepted; the owner inspects the deployed v0.4.1.95 on hibana.ir and decides) |

| S08b | The owner's first test pass on v0.4.1.95/v0.1.117 (the carousel polish): the boxed project rows + the badge-alignment diagnosis | **WEB IMPLEMENTED + PUSHED as `8f31cb88` = v0.4.1.96 — OWNER ACCEPTANCE PENDING** (2026-12-27 — the owner's three reports closed: every `.stat-proj-row` carries the very-low-opacity hairline chip (`color-mix(in srgb, var(--line) 45%, transparent)` — the `.ov-item` separators' own ink) + the rhythm at the tap-law floor exactly (2.75rem→2.5rem = 40px rows, the kanban beat 0.15rem→0.25rem; measured: border 1px, pitch 4px). CSS-ONLY — zero SSR/markup bytes. The badge half is the DESKTOP's own defect (the Go iconBody's missing `bug` case → the empty SVG eats the pill's left half — pixel-forensics on the owner's screenshot: the lone "1" 6px right of pill center); the desktop fix + the v0.1.118-desktop release ride the desktop repo this same round; the web pins its law (the glyph renders + the centerline, the new e2e arm). The battery: verify 150/1597 · i18n 1977/1977 · cache-bust PASS · s272 NEW 2/2 + s270 4/4 + s271 6/6 + s184 8/8 + a11y 51/51 + screenshots 4/4 (baseline byte-identical) + the VLM family `docs/assets/s08b-row-chips/` 5 shots. Ladder: dashboard.css v55 + the two bundles v13 + package 0.4.1.96) |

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

**THE FEATURE ROUND IS BUILT, MERGED, RELEASED. THE OWNER-ORDERED
CORRECTIVE ROUND IS CLOSED END TO END. THE OWNER-ORDERED SESSION-07
REFINEMENT IS IMPLEMENTED, VERIFIED, PUSHED + RELEASED END TO END.
THE S08 ROUND (the owner's five orders) HAS ITS WEB HALF IMPLEMENTED,
VERIFIED + PUSHED (Session A, v0.4.1.95) — SESSION A′ (the PC twin half)
IS THE NEXT WORK ITEM — AND THE OWNER'S VISUAL ACCEPTANCES ARE
WHAT STAND** (web `795ef8a5`→`0d9a98d2`→`e6ca8eed` + the a11y amendment `3b79dace` [the S08 web half] @ v0.4.1.95 CD-live, desktop `8af95c4`, island pinned @
`0d9a98d2` [the A′ re-pin D-170 @ `e6ca8eed` is the next work item]; **v0.1.116-desktop RELEASED 2026-12-26T10:38:16Z**
[Hibana 0.1.116 (island @ `0d9a98d2`), 3 assets, every digest re-checked
MATCH ×4, the tag lane all six green — the release-close record: the
desktop repo's RECON §86]; the refinement record:
`docs/PnT-SESSION07-AUDIT.md` + the S07 row above + the changelog's
Session-07 entry). The distinction §12 orders (implemented ≠ accepted)
holds: deployment + green tests + the release itself are NOT owner
acceptance.

1. **The S08 round — the owner's five orders (Session A = the web half:
   IMPLEMENTED + PUSHED as v0.4.1.95; the A′ brief is
   `docs/S08-SESSION-A2-PROMPT.md` — from the actual state, real hashes)** —
   the next work item is **Session A′** (the desktop half: the Go twins for
   every SSR/markup change [the six-box carousel + the archived fetch + the
   indicator; the due query's unchanged-but-documented active-five scope; the
   settings GET/PATCH + the SSR skip; the spr-bar line's deletion; the
   vocabulary sweep], the store v16→v17 + the migration twin + the S14 rung,
   the island re-pin D-170 @ this session's head, the m11/m22b/m25c/s22
   probe re-pins, the full desktop battery), then **Session B** (the mobile
   pass — never in the same session as the web work, the owner's order: the
   six boxes at 390px, the check-in strip hidden/off on mobile, the bold
   to-do rows at small widths, the mobile screenshot families). The five
   orders as landed: the stage-box border parity + the identity-hue bar
   removal + the bold to-do titles (both surfaces) + the Archived 6th stage
   (migration 0080 applied to BOTH D1s, schema 80; the desktop store v17 is
   the A′ twin) + the check-in Settings toggle (`dash_show_checkin`).
2. **The owner's Session-07 visual acceptance** — review the refined P&T
   card, now on BOTH surfaces: the web half live on hibana.ir at
   v0.4.1.94 (the carriers re-verified byte-identical at the release
   close: dashboard.css 81,572 B + app.js?v=234 250,410 B sha256-match)
   and the desktop half on the real machine after v0.1.116-desktop's
   ~2h auto-updater (against the Session-07 order + the visual family
   `docs/assets/pt-session07/`). The owner decides; the round is NOT
   closed until then.
3. **The live QA credential** — the owner-supplied test account answered
   `invalid_credentials` in every recorded attempt (the corrective round's
   3-request record stands; this session did not retry — §9 forbids using
   the owner's personal login). The visual acceptance basis stays the
   local e2e + VLM + differential-twin record until a working credential
   appears.
4. **The desktop release ladder (v0.1.116-desktop)** — CLOSED: the owner
   called it after seeing the old look in 0.1.115 (the web was already
   CD-live at v0.4.1.94; only the desktop release had never run) and the
   ladder ran clean end to end (CI ×2 at the pushed head `f872e12` → the
   --no-ff merge `a383075` carrying both versions → the autorelease's
   lockstep bump `ab0c41a` + the annotated tag → the tag lane 51934957442
   all six green → RELEASED 2026-12-26T10:38:16Z, every digest re-checked
   MATCH ×4; RECON §86 is the record).
5. **The maintenance-round seed (recorded, non-urgent)** — the pre-existing
   `jalali.js` `?v=1`/`?v=2` latent inconsistency (see §5); harmonize
   `reports.html` to v2 + island re-pin whenever a round touches those
   surfaces.
6. Rotate the chat-pasted tokens (the classic ghp_ answered 401 again at
   this session's clone; the fine-grained PAT carried every push).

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
  (web HEAD after the corrective round: `1a8ee39a` = v0.4.1.93, pushed → CD
  deploys; desktop `full-port` at `07753b9`, island pinned @ `1a8ee39a`; both D1s
  at schema 79 — the corrective round moved NO migrations, the due-scope filter
  is a query change).
- **The ~1.6k mode-only working-tree changes are the clone umask artifact** —
  ignore them; never `git add -A`; stage explicit paths, and after staging check
  `git diff --cached --summary` for unwanted `mode change` lines (the web repo's
  canonical mode is 644, the desktop repo's is 755 for its scripts/yaml/json —
  strip or restore the exec bit in the INDEX with `git update-index --chmod=±x`
  BEFORE committing).
- **The jalali.js latent cache-bust trip:** `reports.html` says `?v=1`,
  `sadhana.html` says `?v=2` (both since Session 29 — jalali.js itself last
  changed there). Same file bytes under both URLs → no user-facing staleness,
  but the sandbox `check-cache-bust` (which only examines working-tree-modified
  files — the mode artifact makes every file "modified") trips on the pair;
  CI's clean clone sees zero modified files → the check passes there. Recorded
  as §4 item 4's maintenance seed, NOT this round's regression.
- Go 1.27.5 installed at `/home/z/.local/go` (`export PATH="/home/z/.local/go/bin:$PATH"`,
  `GOTOOLCHAIN=local`) — the sandbox recycle wipes it; re-download
  `go1.27.5.linux-amd64.tar.gz` → `tar -C /home/z/.local`. Playwright's chromium
  cache also wipes; `npx playwright install chromium` restores it.
- Web deps installed (bun.lock). `npm run verify` ≈ 3–4 min. The FULL e2e
  suite (113 specs) ≈ 5 min warm on CI; on a contended sandbox single-worker
  run it stretches ~30 min — the impacted families + the visual baseline are the
  local gate, the full suite rides CI's 2-shard matrix on push.
- Credentials: use the ones in the session prompt ONLY; never commit them. Rotate the
  chat-pasted GitHub token when the feature round closes (AGENTS.md secrets rule).
