# CHANGELOG-IMPLEMENTATION — Projects & Tasks dashboard redesign (Web + Desktop)

Companion to `IMPLEMENTATION-STATUS.md` (read that first). One entry per session, newest
first. Product decisions come from the implementation pack
(`Hibana-Projects-and-Tasks-Implementation-Pack.zip`).

---

## Session D1b — the v0.1.114-desktop release close (2026-12-25; desktop full-port `ed73a7b` + the records tail `516c544`; web docs-only)

**Outcome: the round CLOSED — the release is out.**

- **The CI-red pair (`ed73a7b`, the one fix commit):** the pushed D1 records
  tail's first CI exposure failed exactly two lanes — the secrets scan (the
  records had written the owner-supplied healthchecks ping slug WHOLE into
  the desktop NEXT-SESSION-PROMPT — redacted to the masked form; the
  scanner's own pattern is one of the thirteen scanned shapes) + the m9
  chrome probe (the D1 island's project-add landing on /project.html now
  fires the page's own check-in POST — the REAL outbox counts FOUR ops
  where the probe pinned three; the count re-armed 3→4 + the honest
  comment; the previous session's half-applied edit had left a dangling
  `check(` opener — a syntax error caught by `node --check` before
  anything ran). The re-arm proven through the real harness ×2 consecutive
  (30 checks both runs; the SyncNow round answers uploaded:4; the outbox
  reaches zero after the drain).
- **CI at the pushed head (run 51789501451):** attempt 1 red ONCE on the S21
  airplane probe's outbox read (waiting:1 vs 2 mid-enqueue — the recorded
  probe load-flake class, first-ever hit on that arm; the same check green
  at the identical tree `52b62ec`; read live from the logs before any
  re-run) → the failed-job re-run GREEN → the full re-run ALL GREEN — the
  ×2 consecutive full attempts with the flake honestly told between.
- **The merge + the release:** the `--no-ff` merge `0fa74d7` carrying both
  versions (desktop 0.1.114 + island @ 69a6fcd0 / web v0.4.1.91; the
  message byte-verified by sha256 against the prepared file) → the
  autorelease cut the lockstep bump `b41d75f` + the annotated tag
  `v0.1.114-desktop` → the tag lane ALL SIX GREEN → the release PUBLISHED
  2026-12-25T13:48:21Z [Hibana 0.1.114 (island @ 69a6fcd0), 3 assets] —
  every asset downloaded, every digest re-checked against both the release
  API's own values AND checksums.txt's lines: MATCH ×4 (installer
  12,275,313 B `7607272e…` · zip 10,681,711 B `7b306d5b…` · checksums.txt
  `9edef72f…` · the zip's inner hibana.exe `5963cc06…`) →
  `/releases/latest` = v0.1.114-desktop → both workers re-probed ×2
  {ok, db:up, schema 79} (hibana.ir + dev).
- **What stands:** the owner's on-machine acceptance (the auto-updater
  delivers it within ~2h — the pack's §04 checklist) + the token rotation
  (the round is closed; the classic ghp_ token is already dead — 401).
  The desktop repo's RECON §82 + PROGRESS P&T D1 row + the release-close
  worklog entry + the rewritten NEXT-SESSION-PROMPT are the full record.

---

## Session D1 — The desktop half: the Go twins + the sync contract + the re-pin (2026-12-25, desktop full-port `3efc9fe`→`15d60e9`; web `69a6fcd0`)

**Outcome: Done in code, pushed — the release cuts at the merge (§4 of the status file).**

- **Web prerequisite (`69a6fcd0` = v0.4.1.91, LIVE):** `last_checked_at` joins the
  projects delta field list + the NEW `project_checkins` whole set (projects
  scope, one two-key row per live project on every pull's first page — the
  convergence channel for check-in-only moves that never touch `updated_at`).
  Two new S06 battery arms pin the convergence law; verify GREEN (1585 tests);
  CI #741 + CD #608 + release #155 green; live health schema 79.
- **Desktop store:** schema v16 (0079 ALTER verbatim) + the monotonic stamp
  laws (UpsertProject's guarded second statement — historical SQL shapes
  untouched) + `ProjectCheckIn` write core (only `last_checked_at` moves; the
  `project.checkin` outbox op drains to the server's route).
- **Desktop fragment twins (byte-exact, the FULL differential battery GREEN
  against the real localnode at the new pin):** the parent Projects & Tasks
  head, the check-in control + due popover (quiet zero state, count pill,
  NULL policy, oldest first), the position indicator span, the 5-preview cap
  (dashboard 5; home/ov-tasks 3), the `?task=` deep-links on all three
  surfaces, and the additive `last_checked_at` JSON key on every
  projects-row surface (list, detail, clients, search, dashboard JSON).
- **Desktop write arm:** `POST /api/projects/:id/check-in` at Lane B (the
  note-POST class) — the m11 difftest's write-parity arm proves the whole
  path: shape parity, the mirror stamp, the queued op, the drain, the
  converged re-pull.
- **The island re-pin:** `71fd8a56/v0.4.1.90` → `69a6fcd0/v0.4.1.91`, 74 anchor
  literals re-recorded, the count stays 129, the DT-1 twins moved together;
  the browser probe family green ×2 (the P&T arm added — 59 checks).
- Evidence detail: the status file §4b.

---

## Sessions 01–02 — Parent section + carousel indicator (2026-12-25, web `feeceb46`)

**Outcome: Done (web).**

- **S01 structure:** ONE parent `Projects & Tasks` head (h2) rides the section grid
  above the two sibling panels; the panel subsections became h3s one ladder rung
  down (`.dash-sub-title` — 16px/500); the panels keep the S183 head-inside-card
  grammar, their ids/classes, the shared `ov-tasks` collapse-store id and the
  Settings `dash_show_projects` visibility key. The `dashboard.html` skeleton mirrors
  the new structure.
- **S02 carousel:** the restrained position indicator `1–3 of 5`
  (`data-stat-range`, filled by `syncStatCarousel` from the track's real stride
  geometry — FA digits via the lang; `dashboard.stageRange` i18n key EN+FA) beside
  the dots; the 3/2/1 snap rail, real `disabled` ends, keyboard/touch/RTL behavior
  unchanged.
- Carriers bumped: app.js v230, i18n-en v126, i18n.js v180 + the lazy i18n-fa v120
  injector, dashboard.css v47 (bundles regenerated); the ladder tests re-pinned.
- Verify: GREEN (1566 tests). Live screenshot evidence captured in S06.

## Session 03 — Project check-in (2026-12-25, web `20f9ce59`)

**Outcome: Done (web).**

- `migrations/0079_project_checkin.sql`: `projects.last_checked_at TEXT` (UTC,
  nullable; no backfill — the documented policy: NULL reads `created_at` as the
  implicit first check-in, computed on read, so the column stays pure-DDL additive
  and the desktop twin mirrors ONE rule).
- `src/lib/checkin.ts`: the one due-rule definition — `CHECK_IN_INTERVAL_DAYS = 14`,
  `checkInDueCutoffIso()` (the SQL twin's cutoff), `isCheckInDue(last, created)`
  (timezone-safe UTC epoch math, boundary-tested).
- `POST /api/projects/:id/check-in`: stamps ONLY `last_checked_at` (never
  `updated_at` — a check-in is not a content change; no journal entry), 404s for
  foreign/missing projects. Fired by `project-page.js` ONCE per page entry (the
  afterSwap once-guard on the first successful `#project-body` swap — failed loads
  never swap, so they never stamp).
- Dashboard: the due query (all five stages, active scope, oldest-first, S57 belt
  for lagging D1s) + the `Project check-in · N` control beside the Projects h3 +
  the server-rendered due popover (FAB-menu recipe: `aria-expanded`, Escape with
  focus restore, outside click; "Not checked yet" for NULL; quiet zero state).
- Carriers: app.js v231, project-page.js v92, dashboard.css v48. Builders extracted
  (fn-shape). Verify GREEN (1577 tests).

## Session 04 — Five previews + the responsive grid (2026-12-25, web `69d9fb1f`)

**Outcome: Done (web).**

- `loadOverviewData(cfg, userId, cap = 3)`: per-surface preview cap — the dashboard
  asks for the pack's 5; the projects home + ov-tasks page keep S126's own 3 (one
  loader, one ordering, one scope).
- `.dash-proj-lower` is a true responsive grid now: 4 columns desktop / 2 tablet
  (980px) / stacked mobile (640px); the S126 horizontal swipe rail + snap retired
  (every category visible at every width). Counts stay full-scope; View all intact.
- The S126/reports-tasks pins moved to the new dashboard ceiling. dashboard.css v49.
  Verify GREEN (1580 tests).

## Session 05 — Task deep-link locate + flash (2026-12-25, web `f4371de6`)

**Outcome: Done (web).**

- Every task preview row (dashboard, projects home, tasks page) now carries the
  stable task id: `/project.html?id=…&task=…` (never the title as a key).
- `project-page.js` `pdLocateDeepTask()`: finds the card by `data-pd-task` +
  `CSS.escape`, expands over-cap columns through their own more-reveal, unfolds a
  folded column, scrolls the card into view and flashes `.pd-task-flash` (the
  q-arrived grammar one level down; reduced-motion keeps the tint, drops the
  pulse; auto-clears; zero data mutation). Missing task → the board still opens +
  the quiet `project.taskGone` toast (EN+FA dict keys).
- Carriers: project-page.js v93, project-header.css v54, i18n-en v127, i18n.js v181
  + lazy i18n-fa v121; the analytics e2e re-pinned (deep-link href regex + the new
  grid geometry). Verify GREEN (1583 tests).

## Session 06 — Web regression + live visual QA (2026-12-25, web — this checkpoint)

**Outcome: Done (web half; desktop half = D1, next session).**

- Full battery GREEN after every checkpoint (final: 149 files / 1583 tests), plus
  cache-bust, i18n parity (1973/1973), dist wiring.
- **Live QA on a real local server + seeded data (headless Chromium):** all
  breakpoints measured (carousel 3/2/1 at 1440/980/390; task grid 4/2/1), the
  indicator localized live ("۱–۳ از ۵" — the lazy-FA-dict race was found here and
  fixed: `hibana:i18n` now re-runs `initStatCarousel`, app.js v232), popover open/
  close + **focus restored on Escape** (asserted), check-in stamps verified in the
  DB (only opened projects), the deep-link flash verified on the exact card
  (in-viewport: true), zero console/page errors (EN + FA).
- Two live-QA defects found + fixed in-session: the double-"ago" copy
  ("Checked 1mo ago ago" → "Checked 1mo ago") and the FA indicator race above.
- Screenshots (8) delivered with the session handoff (not committed): desktop EN
  light/dark, check-in popover, desktop FA/RTL, tablet 980 FA ×2, mobile 390 FA,
  task deep-link flash — VLM-reviewed against the pack's written rules.
- **Remaining:** the desktop half (D1) — see `IMPLEMENTATION-STATUS.md` §4.

## Session 00 — Discovery & baseline (2026-12-25)

**Outcome: Done.** No product code changed.

- Read the implementation pack completely (README, docs 01–04, all six session specs,
  decision log, checklist) and both repos' agent rules (web `AGENTS.md`, desktop
  `AGENTS.md`).
- Mapped both architectures with file:line evidence (see `IMPLEMENTATION-STATUS.md` §1):
  dashboard fragment + section system, the five project stages (existing enum covers the
  pack's five states exactly), the four task categories (existing `OV_STATUSES`), the
  Kanban board DOM on the project detail page, localization/theme/responsive systems,
  the desktop island pipeline (pin `71fd8a56` @ v0.4.1.90, 129 files) and the Go localapi
  fragment twins.
- Confirmed the shared-frontend strategy: static frontend shared via the island;
  server-side fragment rendering is mirrored Go (difftest-enforced) — web-first, desktop
  half in the same round per the repo's twin law.
- Confirmed no existing check-in/last-viewed field anywhere (78 migrations searched) →
  migration 0079 required; policy recorded in the status file §3.
- **Baseline evidence (all green, pre-work):**
  - Web: `npm run verify` — tsc strict, eslint 0 warnings, vitest **148 files / 1566
    tests passed**, prod build, portability, fn-shape, import boundaries. Exit 0.
  - Desktop: `go vet ./...` (linux) exit 0; `GOOS=windows go vet ./...` exit 0;
    `go test ./...` 16 packages ok, 0 failures; `node scripts/sync-island.mjs
    --ref 71fd8a56 --check` — OK (129 files byte-identical).
- Files created: `IMPLEMENTATION-STATUS.md`, `CHANGELOG-IMPLEMENTATION.md` (this file).
- Commit: `feat(dashboard): session 00 — projects & tasks pack discovery, baseline + status files` (hash recorded below after push).

| Item | Status |
|---|---|
| Both app architectures mapped | Done (status file §1) |
| Shared frontend strategy confirmed with evidence | Done (status file §1.3) |
| Models/routes/components identified | Done (status file §1) |
| Baseline test/build status recorded | Done (this entry) |
| Status + changelog files exist | Done |
| Risks and migration needs identified | Done (status file §4) |

## Session 06b — the CI-green close-out + LIVE deploy (2026-12-25, web `0ec439fe`→`b25eb11d`)

**Outcome: Done + LIVE.**

- The earlier checkpoints' CI runs exposed what the sandbox-only battery could not:
  five e2e failure classes (the CI Playwright suite). All fixed: s184-2's title-rung
  pin (the pack's 16px subsection titles on the two P&T panels), s121's dashboard cap
  3→5 + the deep-link href regex (stable ids are not uuid-hex), analytics' grid
  geometry (landed in S5, confirmed), the dashboard visual baseline re-pin
  (1347→1399px, the house re-pin practice), and the a11y smallTouch FLOOR FIX (the
  check-in toggle grows to the 40px tap law — a primary control, not a ringed chip;
  the baseline stays 50).
- Full local verification the CI way: both shards, one worker each — **292 + 289
  passed, zero failures**.
- One follow-on catch: the post-CSS-bump bundle refresh (CI's dist-wiring shape
  check) — committed `24acc561`.
- **CI GREEN on `24acc561` → CD deployed the feature live.** Migration 0079 applied
  to BOTH databases with the repo's bookmark ritual (prod bookmark `00003971…`,
  dev `00001c1e…`; scripts/d1-migrate.mjs; Changelogs.md §9 records) — live health
  probes: **schema_version 79** on hibana.ir and on dev. The check-in belt resolves;
  the feature is fully live.
