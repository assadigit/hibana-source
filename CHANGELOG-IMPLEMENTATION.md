# CHANGELOG-IMPLEMENTATION — Projects & Tasks dashboard redesign (Web + Desktop)

Companion to `IMPLEMENTATION-STATUS.md` (read that first). One entry per session, newest
first. Product decisions come from the implementation pack
(`Hibana-Projects-and-Tasks-Implementation-Pack.zip`).

---

## WEB-3 — the Quick Notebook Expansion: the Link Dump (2026-12-27)

**Outcome: the Link Dump's surface + the account-level store are IMPLEMENTED + VERIFIED
locally ×2 consecutive (verify 1681/1681, the s1ld battery 8/8, the pinned families
45/45); migration 0082 NOT applied to any live D1 — the owner's written approval is asked
in the session record. The push rides CI→CD for the worker deploy.**

- The full-width URL holding area rides LAST inside the dashboard's `#notebook` fragment
  (below the sticky carousel — SPEC §3's fixed order; the dashboard NOT redesigned). One
  row per link (migration 0082 `link_dumps`: uuid id, user_id FK CASCADE, url VERBATIM,
  domain, the WEB-4 metadata columns born 'pending', created_at the newest-first key,
  updated_at the delta watermark) + `users.link_dump_visible` (the migration-0022 family
  shape — the account-level visibility pref).
- The `/api/linkdump` route: GET newest-first bounded (`created_at DESC, rowid DESC`);
  POST capture with http(s)-ONLY validation at the route level (the createLinkSchema law)
  + the DOUBLE idempotency key (D-W3-2: the client uuid — a replay answers the existing
  row, an Undo re-POST never duplicates — + the same-URL-same-user 5-minute window for
  the accidental double-Enter); DELETE one + POST /clear — hard DELETEs with the NEW
  `link_dump` tombstone entity; the clear's `{restore}` arm re-inserts every row with its
  OWN id + created_at (INSERT OR IGNORE — the exact collection, exact order).
- The visibility toggle REMOVES the section from the dashboard layout entirely (SPEC §6.2
  option B) and renders only the quiet restore chip inside the notebook card; the pref
  PATCHes `/api/settings` (the 0022 family's PATCH arm) and the fragment re-render carries
  the truth. Hiding never touches the rows.
- Offline: queue.js's three per-row ops (`linkdump_add`/`linkdump_del`/`linkdump_clear`)
  with the inherited 401-keep/400-drop/5xx-retry laws; the client uuid is the row's
  identity on both sides (undo + sync never duplicate, SPEC §6.7). The ELEVENTH delta
  scope `linkdump` (appended LAST — D-W3-3): every pre-WEB-3 desktop's ten-scope pulls
  stay valid verbatim in the deploy-ahead-of-live-D1 window.
- The two e2e finds the battery caught (both fixed + re-pinned): same-millisecond captures
  tied on created_at and a Clear All + Undo round trip INVERTED the order (the fix: the
  monotonic client stamp D-W3-4 + the served-order undo paint D-W3-5); the browser's
  type=url validation bubble swallowed the inline scheme rejection (the fix: `novalidate`
  — the client check + the route's Zod wall are the real validators).
- The a11y audit's catch: the capture Save button is the 52nd sub-40px visual box — the
  exact `.qa-btn` ringed class the note composer's + carries (the ::after hit ring makes
  it ~48.8px effective); the baseline 51→52 is the ringed-family exemption doctrine
  (D-W3-6), probe-diffed + documented in the spec's BASELINE comment.
- Carriers: linkdump.js v1 + linkdump.css v1 (NEW, dashboard + whiteboard) + queue.js
  v4→v5 (11 direct tags + the app.js injector) + app.js v236→v237 (25 pages) + i18n-en
  v129→v130 + i18n.js v183→v184 (26 pages — the lazy i18n-fa.js?v=124 injector) + sw
  hibana-v492→v493 + the 13 ladder-pin re-keys. Records: session-records/
  WEB-3-LINK-DUMP-UI.md + DECISIONS D-W3-1..D-W3-6. The WEB-4 prompt rides the record's
  tail.

## S08-B — the owner's first test pass: the carousel rows get their own place (2026-12-27; web `8f31cb88` = v0.4.1.96)

**Outcome: the row-chip + rhythm fix is IMPLEMENTED + VERIFIED on the web as v0.4.1.96; the
badge-alignment half is diagnosed as the DESKTOP twin's own defect (the Go iconBody's
missing 'bug' glyph) and is fixed + released from the desktop repo this same round. OWNER
ACCEPTANCE: PENDING — the owner re-inspects the live carousel + the desktop release.**

- **The trigger (the owner's three reports on v0.4.1.95/v0.1.117):** "The space between
  project names is too much (see space between hibana and elixir), also they're looking
  floating, and not have a proper place, they need a border (like tasks) to separate them
  from each other... see the gitcurator and number '1' near it, the 1 is not in middle
  aligned... for example for project items, you can set a border around them (very low
  opacity)."
- **The row chips (CSS-only, `public/css/dashboard.css`):** every `.stat-proj-row` carries
  `border: 1px solid color-mix(in srgb, var(--line) 45%, transparent)` — the task family's
  OWN separator recipe (the `.ov-item` separators' exact ink), so the boxed rows and the
  task rows speak one hairline vocabulary — and the rhythm tightens to the tap-law floor
  exactly: `min-block-size` 2.75rem → 2.5rem (44px → 40px, the "≥40px rows" law's own
  floor), the `.stat-kanban` beat 0.15rem → 0.25rem (chip-to-chip separation). Measured
  post-fix: row 40px · border 1px · pitch 4px — down from the owner-measured 44px rows
  + 2.4px gap with 11px ink floating in them. ZERO markup/SSR bytes — the m11 twin stays
  green with zero Go edits; the island re-pin carries the bytes to the desktop.
- **The badge alignment (the DESKTOP half of the report):** pixel-forensics on the owner's
  own screenshot (the pill spans x637-664/y142-163; the lone "1" ink at x655-658 — 6px
  right of pill center, 1px low) proved the pill's LEFT half was EMPTY: the desktop's
  Go `iconBody()` switch has **no `case "bug"`** — `dashBugBubble` emits an EMPTY
  `<svg>` that still eats 0.9em of flex space, so the visible count hangs off-center
  (the web renders the glyph + count centered — measured ink-center vs pill-center at
  0.01px). The desktop fix (the missing icon cases + the default-branch mirror + the
  v0.1.118-desktop release) rides the desktop repo this round. The WEB pins its own law
  so the class can never regress here: the new arm asserts the bubble's SVG body renders
  + the bubble rides the row's centerline (±1px).
- **The battery (run THIS session, green):** `npm run verify` (150 files / 1597 tests,
  EXIT=0) · check-i18n-parity 1977/1977 · check-cache-bust PASS (3 movers: dashboard.css,
  the 2 regenerated bundles) · css-bundles fresh · the NEW `e2e/s272-s08b-row-chips.spec.ts`
  2/2 (S08b-1: every row boxed — 1px on all four sides, non-transparent color, radius —
  40px heights, the 4px pitch on the owner's own "Hibana"/"Elixir" pair; S08b-2: the
  bubble's glyph renders + the centerline law) · s270 4/4 · s271 6/6 · s184 8/8 · a11y
  touch 51/51 (unchanged — the rows sit AT the floor, never under) · screenshots 4/4
  (the dashboard baseline byte-IDENTICAL — that spec's fleet has no project rows; the
  round's visual evidence is the VLM family) · the VLM family `docs/assets/s08b-row-chips/`
  (5 shots @1456×977, EN/FA × light/dark + the carousel crop; VLM-verified: boxed, even,
  centered, RTL-mirrored, dark-visible).
- **Ladder:** dashboard.css v54→v55 (25 pages) + board-bundle/projects-bundle v12→v13 (the
  two regenerated bundles, 4 pages) + package.json 0.4.1.96 + the 3 ladder-pin suites
  moved to v13 (task-view-s238 + board-fold-m29 + delete-sweep-m30). No sw.js change (the
  S08 precedent — CSS-only rounds don't touch the SW logic; the precached HTML re-fetches
  its ?v= anchors on the next SW activation).

---

## P&T SESSION 08-A — the owner's five orders, the WEB HALF (2026-12-26; web `e6ca8eed` = v0.4.1.95; migration 0080 on BOTH D1s, schema 79→80)

**Outcome: the five orders are IMPLEMENTED + VERIFIED + PUSHED as v0.4.1.95 (the web half of the S08 round, desktop-viewport scope; the desktop twins are Session A′, the mobile pass is Session B — both separate sessions per the owner's order). The round's spec: `docs/S08-SPEC.md`; the A′ brief: `docs/S08-SESSION-A2-PROMPT.md`. OWNER ACCEPTANCE: PENDING — implemented ≠ accepted; the owner inspects the deployed v0.4.1.95 on hibana.ir and decides.**

- **F1 — border parity (CSS-only).** `.stat-carousel .stat-box` carries the EXACT `.ov-box`
  surface: `border: 1px solid var(--line)` + `box-shadow: none` (the fill + radius already
  matched — the spec's verified one-rule delta). The S07 "1px-no-ring law" comment block is
  rewritten: one surface grammar for every box on the panel — the stage boxes and the task
  category boxes read as ONE family. No markup change → no Go twin change (A′ rides the
  island re-pin).
- **F2 — the identity-hue bar removed (dashboard carousel only).** The `.spr-bar` span is
  deleted from the SSR row (`src/routes/dashboard.ts`), the CSS block retired, the
  `projectHueVar` import dropped from the dashboard builder (the helper itself stays — the
  overview's project dots + other surfaces still speak it). The unit pin re-pinned to
  ABSENCE (`expect(strip).not.toContain('spr-bar')`) + the e2e DOM pin
  (`querySelectorAll('.spr-bar').length === 0`). Scope: dashboard carousel rows ONLY; the
  projects home / rail / project page keep what they render (the owner's screenshots were
  the dashboard).
- **F3 — bold to-do titles, BOTH surfaces.** The P&T task-title token set
  (`color: var(--text); font-weight: 600; font-size: 0.9rem; line-height: 1.4` + the S07
  two-line window `-webkit-line-clamp: 2`) applied to the dashboard rows
  (`[data-task-title]` in dashboard-todo.css) AND the /to-do-list page (`.task-txt` in
  sadhana-board.css — the /to-do-list route IS the sadhana.html worker page route,
  `src/app.ts:281`). Typography ONLY — the row layout, the checkbox island, the edit form,
  the quadrant headings untouched (NOT a to-do redesign). Markup UNCHANGED → the m11 todo
  arm stays green with zero twin edits.
- **F4 — the Archived stage (the round's weight).** The TRUE 6th stage value
  `status='archived'` with BOTH surfaces (the owner's locked answer):
  - **Migration 0080** (the 0031/0060 rebuild recipe: stash → drop → recreate with the
    CHECK gaining `'archived'` → copy back with ZERO row mapping [the stage is born EMPTY:
    0 archived rows on BOTH live D1s at ship, verified] → indexes + FTS triggers + the FTS
    rebuild; M10 foreign_keys guard) + `users.dash_show_checkin INTEGER NOT NULL DEFAULT 1`
    (F5's column, the migration-0022 family pattern). Applied to BOTH live D1s with the
    full §9 bookmark ritual (prod `00003a80…` + dev `00001c7c…`, schema 79→80 — the
    Changelogs §9 log).
  - **The SIX-box carousel** (dashboard.ts): Archived LAST, its own fetch
    (`status='archived'`, updated_at DESC, LIMIT 8 — the stage-box window), its own quiet
    empty state («No archived projects yet.» / «هنوز پروژه‌ای بایگانی نشده.»), and the
    position indicator reads `1–3 of 6` (it counts boxes.length — honest by construction).
  - **The due query keeps the corrective round's ACTIVE-five scope** — archived rides out
    BY CONSTRUCTION (zero query change; the 6th-stage case now documented in the comment).
    Archived NEVER nags; the archived-stage project with a stale stamp stays out of the
    check-in list (e2e S08-2's own fleet). No live-count change at ship (0 archived rows);
    a future move to Archived leaves the count BY DESIGN — recorded honestly.
  - **The vocabulary sweep** (`grep awaiting_dev` was the map): `src/types.ts`
    (`PROJECT_STAGES_ALL` + `ProjectStatus` gains 'archived' — `PROJECT_STAGES` stays the
    ACTIVE five for the due query + the active fetch), `src/lib/html.ts`
    (STATUS_LABEL/STATUS_LABEL_FA + `STATUS_ICON.archived = 'archive'` — the ONE icon
    vocabulary, never a hand-drawn SVG; the S07 law, pinned byte-verbatim in
    status-taxonomy.test.ts + project-page.js's stage icon map), mcp tools/dispatch/writes
    (the z.enums + the `set` action's StatusAction union gain the stage; the
    archive/unarchive/revive cold-storage actions UNTOUCHED),
    `src/validation/schemas.ts` + `public/js/projects-page.js` **LEGACY_STATUS: 'archived'
    now maps to itself** (the fold into awaiting_dev RETIRED — leaving it would silently
    convert every archived-stage write back to On Hold; 'halted' keeps its fold), the
    editor dropdown gains Archived (last), projects.html's filter bar gains the option, the
    glanceStrip gains the SIXTH box (after Operational, the same .is-empty empty-stage
    behavior — the projects-page Archived group), the RAIL excludes the stage
    (`status NOT IN ('spark','archived')` — planned ACTIVE work only; no nav.js group
    needed, pinned by the taxonomy test), calendar/reports/board/command-palette label
    maps, i18n EN/FA: `status.archived` = Archived / بایگانی + `cmdk.statusArchived`
    (echo-law, parity 1977/1977).
  - **Stage visuals:** `--st-archived: #8A8A8A` + `--badge-archived-bg/-fg: #E9E9E9/#4A4A4A`
    (the quiet neutral gray — deliberately the ONLY achromatic stage hue) in
    variables.css + themes.css + claude-dark-theme.css + both bundles.
  - **The two-tier model stands:** the cold-storage archive flow (archived_state, the
    project-page Archive button, archive.html, MCP archive/unarchive/revive) is UNTOUCHED
    — the Archived STAGE is the visible clue; archived_state is the hidden storage.
- **F5 — the check-in toggle (`dash_show_checkin`, default ON).** `src/routes/settings.ts`
  (prefsSchema + BOTH GET prefs blocks), the SSR skip (`dashboard.ts`: 0 = the strip NEVER
  renders — not even the quiet caught-up line — AND the due query never runs, a
  non-promise empty array riding the conditional so the fetch never fires), the Settings
  UI row (settings.html + settings-page.js shownMap/toggleCheckin — the Dashboard section's
  first sub-feature toggle, not an orderable section) + i18n `settings.checkin`/
  `checkinHint` (the FA reuses the strip's own established label «بررسی پروژه‌ها» — never
  a fresh translation). The TIMER model is untouched: project-page visits keep stamping
  `last_checked_at` silently; re-enabling shows the TRUE accumulated due list.
- **The battery (run THIS session, green):** `npm run verify` (150 files / 1597 tests —
  +1 file +10 arms: the new `src/tests/s08-archived-stage.test.ts` [the 0079→0080 upgrade
  path on the real runner + the API round-trip + the LEGACY passthrough + the rail
  exclusion + the two-tier separation] + the dashboard.test.ts re-pins [the spr-bar
  absence, the six-box counts, the view-all count, the archived row/empty state, the JSON
  counts map] + the projects-tasks-dashboard.test.ts toggle arm [default ON → PATCH 0 →
  the whole strip absent → re-enable → the true accumulated list] + the S06 sync battery's
  stage-value arm [the archived value rides the whole-set + delta pulls — an existing
  synced column, no allow-list change] + the status-taxonomy arms) · `check-i18n-parity`
  1977/1977 · `check-cache-bust` PASS (20 moved files, every HTML ?v= anchor:
  dashboard.css v53→54, dashboard-todo v27→28, layout v70→71, variables v27→28, themes
  v9→10, claude-dark v34→35, sadhana-board + the regenerated bundles, app.js v234→235,
  i18n-en/fa + i18n.js, command-palette v20→21, projects-page v8→9, settings-page
  v25→26, project-page) · escape-lint 240 sinks · css-bundles fresh · bundle-size +3.8%
  PASS · precache 2442 KB → budget 2444 with the written reason (the round's own bytes) ·
  smoke ALL PASS · e2e: s270 4/4 (re-pinned: six boxes + the 1px hairline) + the NEW
  `e2e/s271-s08-five-orders.spec.ts` 6/6 + screenshots/projects-home/s184 12/12 (the
  visual baseline re-pinned) + m42 9/9 + m43 5/5 (the G07/G08/H02 families regenerated) ·
  the VLM evidence family `docs/assets/s08-session-a/` (12 shots @1456×977, EN/FA ×
  light/dark — the owner-shaped fleet: six boxes with 2 archived clues, the expanded due
  list, the toggle-OFF dashboard, the bold to-do, the Archived group + cards view, the
  Settings row; VLM-verified on the key shots).
- **The live-count honesty:** the due query's scope is unchanged from the corrective round
  (active five); the archived stage is excluded by construction and there are 0 archived
  rows at ship — the live badge count does NOT change with this deploy. When the owner
  moves projects to Archived, those leave the count BY DESIGN (out of the production line
  = never nagged) — the necessary consequence of the 6th stage, recorded here.
- **The CI record (the S277 protocol — recorded, not silenced):** CI attempt 1 at
  `a5ccc3aa` failed on `e2e/a11y.spec.ts` (the dashboard's sub-40px touch count 51 vs
  the baseline 50, deterministic on both attempts). The triage: a full-list A/B probe
  (the audit-fn run against the current tree vs the pre-round tree, the exact empty
  dashboard the spec audits) — the ONE new member is the Archived box's own "View all"
  hop (`a.muted 49x30`), the same `.muted.small.stat-viewall` family the five sibling
  boxes carry verbatim; the sixth box replicates the five's exact anatomy (no new
  control class, no regression). The M42/G06-precedent re-pin: touch 50 → 51 with the
  written reason + the A/B proof (`3b79dace`); the spec re-runs 2/2 green locally and
  **CI GREEN at `3b79dace`** (the ci job + both e2e shards).
- **The live verification (this session, post-CD):** **v0.4.1.95 is CD-live and
  verified on BOTH workers** — prod + dev health {ok:true, db:up, schema_version:80}
  re-probed; all 11 round carriers byte-MATCH on hibana.ir (dashboard.css?v=54
  82,641 B sha256-match, app.js?v=235 250,480 B, dashboard-todo.css?v=28,
  variables.css?v=28, themes.css?v=10, i18n-en.js?v=128, i18n-fa.js?v=122,
  settings-page.js?v=26, projects-page.js?v=9, project-page.js?v=90,
  command-palette.js?v=21); the dev worker's dashboard.css byte-matches too; the old
  ?v= URLs still answer 200 (the immutable law — a stale precache never breaks). The
  release lane published v0.4.1.95 (2026-12-26T14:14:37Z, re-cut at the amendment
  head). Not verified, recorded honestly: the live authed UI probe — the
  owner-supplied QA credential has answered invalid_credentials through 14 honest
  records (this session did not retry it); the deployed-bytes evidence + the local
  e2e/VLM battery stand as the verification basis.
- **The A′ brief:** `docs/S08-SESSION-A2-PROMPT.md` — written from the ACTUAL state with
  the real commit hash(es): the Go twins map for every SSR/markup change, the store
  v16→v17 + the migration twin + the S14 ladder rung, the island re-pin D-170 @
  `e6ca8eed`, the m11/m22b/m25c/s22 probe re-pins, the full desktop battery. Session B
  (the mobile pass) is a SEPARATE session per the owner's order: the six boxes at 390px,
  the check-in strip hidden/off on mobile, the bold to-do rows at small widths, the mobile
  screenshot families. NO mobile-view work was done this session beyond what the
  responsive CSS already carries.

---

## P&T SESSION 07 — the owner-requested refinement round (2026-12-26; web `795ef8a5`→`0d9a98d2` = v0.4.1.94; desktop `8af95c4`, island @ `0d9a98d2`)

**Outcome: the refinement is CLOSED END TO END — the web half CD-live at v0.4.1.94 (re-verified at the release close: the carriers serve byte-identical on hibana.ir — dashboard.css 81,572 B + app.js?v=234 250,410 B sha256-match); the desktop half RELEASED as v0.1.116-desktop (published 2026-12-26T10:38:16Z [Hibana 0.1.116 (island @ `0d9a98d2` / web v0.4.1.94)], every digest re-checked MATCH ×4, the tag lane all six green, `/releases/latest` answers — the release-close record: the desktop repo's RECON §86). The owner's VISUAL ACCEPTANCE still PENDING — the round is not closed until the owner decides (web live now; the machine rides the ~2h auto-updater).**

- **The order** (the SESSION 07 prompt): refine — do NOT rebuild — the deployed
  corrective round. The four weaknesses the owner named: the always-expanded
  check-in list pushing the carousel down; the large yellow/blue/pink stage
  surfaces; the heavy grey task cards; the truncated task titles. The
  pre-implementation audit: `docs/PnT-SESSION07-AUDIT.md` (what was correct
  and preserved vs the deficiencies, the web/desktop sharing verdict, the
  plan).
- **§2 check-in (`795ef8a5`)** — COLLAPSED BY DEFAULT: the top-3 inline list +
  the non-interactive "+N more" row + the popover RETIRE; ONE compact strip
  (clock + "Project check-in" + the reason + the "{n} to check" pill + the
  Review disclosure control) + the inline `.checkin-panel` disclosure carrying
  the COMPLETE due list (every due project, name + last-checked line, each row
  → the project's page) in a two-column desktop grid / one-column phone
  accordion, capped (17.5rem/42vh) + scrollable. NEVER-CHECKED rows lead the
  list, then the oldest check-in. Zero due = the quiet caught-up line, no
  toggle at all. app.js's popover machinery becomes the disclosure
  (`data-checkin-panel`; Escape closes + restores focus — the pack §4.3 law
  kept). All check-in data rules untouched (14-day threshold, reset only on
  project-page entry, NULL = "Not checked yet", five-stage scope).
- **§3 carousel** — predominantly NEUTRAL surfaces (the 8% `--st-*` washes
  retire for ONE quiet neutral recipe; the neutral icon chip + the per-stage
  `--badge-fg` pill + the identity-hue rows keep the stage color); the
  per-row date line RETIRES (the "Checked/Updated" vocabulary mix never shares
  the stage surface again; the check-in panel owns all freshness language).
- **§4 tasks** — the category cards step down from the 46% grey blocks to a
  ~10% tint + a 1px hairline ring; the titles gain a TWO-LINE window
  (`-webkit-line-clamp: 2`, the title attr + the data-full focus tooltip keep
  the full text reachable); the dashboard's empty register reads the
  category's own quiet fact alone ("No tasks in progress" — the shared helper
  sentence stays on the projects home + the tasks page). Counts, attribution,
  View all, deep links: untouched.
- **§5 composition** — the compact strip returns the carousel to a natural
  distance under the Projects head; the phone strip reflows into two tidy
  grid rows.
- **The web ladder** — dashboard.css v52→v53 + app.js v233→v234 (20 + 25
  pages) + the regenerated bundles + package 0.4.1.94. **The battery** —
  `npm run verify` ×2 GREEN (149 files / 1587 tests) · cache-bust PASS ·
  i18n 1973/1973 · bundles fresh · bundle-size +3.6% PASS · precache +2 KB
  PASS · escape-lint 240 sinks PASS · the dashboard visual baseline re-pinned
  (4/4) · the impacted e2e families GREEN (screenshots 4 + the
  s121/s140/s184/s258/a11y/s247-a11y/viewport/fa-locale-guard/analytics set +
  m42/m43 re-recorded to the Session-07 surface law [subtle tint + 1px ring]
  + s247-acceptance 4) + the NEW `e2e/s270-pt-session07.spec.ts` 4/4
  (collapsed <90px strip + the complete 7-row two-column list + Escape
  focus-restore + the five neutral surfaces).
- **The visual family** `docs/assets/pt-session07/` — 14 shots (EN/FA ×
  light/dark × 1456×977/980/390; the expanded disclosure + both carousel
  pages; captured by `qa/s07-capture.mjs` on the owner-shaped fleet: 7 due
  check-in projects, 18/2/14/0 tasks, long titles). The VLM passes confirmed
  the §11 checklist (compact-by-default, all-seven-on-expansion, natural
  carousel distance, restrained stage color, readable titles + attribution,
  cohesive hierarchy, no clipping/overflow — the mobile overflow probes: 0px
  both languages; the FA range indicator verified «۱–۳ از ۵»).
- **The desktop half (`8af95c4`)** — the Go twins byte-exact at the pin
  (`checkin_render.go` + `dashboard_render.go` + `ov_render.go`; the m11
  differential battery's own catch: the web's quiet line hand-drew its clock
  SVG — fixed at `0d9a98d2`); the island re-pinned @ `0d9a98d2` = v0.4.1.94
  (129 files, `--check` OK, the DT-1 twins `WEB_REF`/`WEB_VERSION`/`SYNC_REF`
  atomic in desktop.yml, the D-165 parse-check green); vet linux+windows,
  `go test` 16 packages, race ×2 zero-SKIP, gofmt clean, the FULL differential
  battery + the m11 browser probe ×2 + m22b GREEN.
- **Honest limits** — live authenticated QA NOT PERFORMED (§9: the owner's
  personal login is never used for automation; the credential's
  invalid_credentials record stands). Pre-existing non-P&T observations
  recorded, untouched per the scope protection: the To-Do section's mid-word
  title wrapping at 980px; the mobile nav's overlap at the tablet breakpoint.

**OWNER ACCEPTANCE: PENDING.**

---

## P&T corrective round — the composition + presentation correction (2026-12-25/26; web `20fa18fd`→`1a8ee39a` = v0.4.1.93; desktop `06e7422`→`ba846fc`, island @ `1a8ee39a`)

**Outcome: the correction is CLOSED END TO END — the web half CD-live at v0.4.1.93 (re-verified: the carriers serve byte-count-identical on hibana.ir); the desktop half RELEASED as v0.1.115-desktop (published 2026-12-25T23:00:06Z [Hibana 0.1.115 (island @ 1a8ee39a)], every digest re-checked MATCH ×4, the tag lane all six green, `/releases/latest` answers — the release-close record: the desktop repo's RECON §84).**

- **The order** (the owner's corrective spec, filed verbatim at
  `docs/PnT-CORRECTIVE-SPEC.md`): not a redesign — correct the composition,
  the check-in presentation, the carousel cards and the task typography to the
  approved concept. The pre-implementation audit (`docs/PnT-CORRECTIVE-AUDIT.md`)
  mapped every item to code, answered the "31" (the due query's missing status
  filter counted sparks + the NULL fleet read `created_at`), verified the task
  aggregation (18/2/14/0 = 34 — preserved), and set the plan.
- **§2+§6 composition (`20fa18fd`)** — ONE `.dash-pt-panel` parent workspace
  card (head strip + Projects body + hairline `.dash-pt-divider` + Tasks body);
  the nested outlined layers retire (the Tasks containing ring, the stage
  boxes' card chrome, the per-project bordered mini-cards → plain
  accent-bar rows); the `ov-tasks` collapse-store id + the Settings hide
  keys + the section-order entry + the pre-swap skeletons all survive the
  merge; the ≤640px empty-stage hide retires (empty stages stay reachable).
- **§3 check-in (`20fa18fd`)** — the S72 "Untouched for 2+ weeks" amber
  banner is GONE (render + query + CSS; `projects.html?stale=1` keeps its own
  path); the pill toggle becomes the concept's compact REMINDER PANEL (icon +
  "Project check-in" + the reason line + the "{n} to check" pill + chevron +
  the top-3 inline due list with last-checked dates, oldest first, "Not
  checked yet" for NULL); the popover keeps the full list + "Review
  projects"; the zero state stays quiet; **the due query + its Go twin
  scope to `status IN (the five lifecycle stages)`** — sparks out, the panel
  counts exactly the population the Projects subsection displays; the
  business rules are UNTOUCHED (14d, once-guard reset, NULL→created_at,
  sync monotonic law).
- **§4 carousel + §5 tasks (`20fa18fd`)** — stage-tinted borderless cards
  (the one canonical `--st-*` token per stage at 8% over the panel); equal
  heights; professional per-stage empty states; project rows = accent bar +
  bold name + the check-in-vocabulary date; task titles → neutral primary ink
  `var(--text)`, 600, 0.9rem (the inherited teal link color was the root
  defect); the project line → full-opacity 0.75rem with the hue dot; subtle
  row separators; per-category quiet empty states ("No tasks in progress.");
  5 previews + live counts + View all + deep-links + the fixed category
  order all preserved.
- **The VLM refinement pass (`2c4bdd5e`)** — over the live capture family
  (`docs/assets/pt-corrective/` — desktop EN light/dark, the popover, the
  five-stage pagination, tablet + mobile EN/FA): the inline due list becomes
  the concept's compact VERTICAL list (34rem single column), the four Tasks
  surfaces step one strength up (visible soft-gray tints), the panel→carousel
  beat gains breathing room; the acceptance record: the P&T card passes the
  concept-anatomy audit on all seven checks at desktop light + dark, FA RTL,
  tablet, mobile.
- **The neutral-ink catch (`1a8ee39a`, this session's own re-verification
  before the push)** — the independent VLM pass over the acceptance family
  caught what the round's typography sweep missed: `.checkin-item` is an
  `<a>` and `base.css`'s `a{color:var(--link)}` leaked through — the due-list
  project names rendered TEAL in light / CLAY-ORANGE in dark (six orange names
  = the warning register §3 forbids). The fix rides the same neutral-ink
  treatment as `.spr-title`/`.ov-item-title` (`color: var(--text)`), the
  "Review projects" action keeps its link color; carriers: dashboard.css
  v51→v52 (20 pages re-pointed), the bundles regenerated, the dashboard
  visual baseline re-pinned, package 0.4.1.93.
- **The re-pinned battery at the final head (`1a8ee39a`):** `npm run verify`
  GREEN ×2 (149 files / 1585 tests); cache-bust — only the pre-existing
  `jalali.js` v1/v2 latent trip (CI-invisible, documented at the status file
  §5); dist-wiring canonical; i18n parity 1973/1973; the visual baseline
  4/4; the impacted e2e families 64/64 (m42/m43/s247 + a11y/analytics/
  viewport/s121/s140/s184/s258/fa-locale-guard); the FULL suite rides CI's
  2-shard matrix on the push.
- **The desktop half (`06e7422` + `07753b9`)** — the byte-exact Go twins
  (`dashboard_render.go`'s merged panel + plain rows + per-stage empties,
  `checkin_render.go`'s reminder panel + the scoped due query,
  `dashboard_fragment.go`'s 21-column read, `ov_render.go`'s quiet empty
  copy) + the island re-pin @ `1a8ee39a`/v0.4.1.93 (129 files, `--check` OK
  idempotent, the D-170 atomic triple moved together); the battery at the
  final pin: the FULL differential family GREEN against the real localnode
  (×2 pins), the m11 browser probe ×2 (the new P&T CORRECTIVE arm — 60
  checks), the m22b probe, `go vet` linux+windows, `go test ./...` 16
  packages, race ×2 with ZERO SKIP, gofmt honest record, the D-165 yaml
  parse-check. The desktop repo's worklog + PROGRESS carry the full record.
- **Honest limits:** (1) the live QA pass stays blocked — the owner's
  re-supplied test credential answered `invalid_credentials` again (3
  requests, no lockout); the visual acceptance basis is the local e2e + VLM
  record until a working credential arrives. (2) The remaining VLM notes are
  the honest viewport crops (some acceptance shots are viewport-cropped — the
  full-page variants are committed beside them) + the pre-existing
  resume-chip rail (scope-protected, not this round's). (3) The full e2e
  suite's local single-worker run stretches ~30 min on a contended sandbox —
  the impacted families + the baseline were the local gate, CI runs the full
  matrix on the push.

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

## WEB-1 (2026-12-27) — Scratch Paper UI + local behavior (the Quick Notebook Expansion pack)

Full-width ruled-paper Scratch Paper as the FIRST element of the dashboard's #notebook (above the composer; dash_order/ALL untouched). ONE geometric system (SP_TOKENS + --sp-* twins: pitch 2rem === line-height 2, first-baseline 0.5625rem, cal 1.25rem, 6 visible lines, internal scroll). Compact toolbar (title EN/FA + honest last-updated stamp + ⋯ settings + Clear). Settings modal = the ONLY color surface (the four exact NOTE_COLOR_HEX by NAME, immediate apply, focus-trapped). Clear+Undo via toast() with generation guards. Debounced 800ms localStorage autosave + queue.js save-status vocabulary (stamp only advances on success). Local-only: no migrations, no /api, no sync — WEB-2 owns those. Proof: vitest 1605/1605 ×2 (verify GREEN ×2) + the NEW e2e/s0nn-scratchpaper.spec.ts 10/10 ×2 (baseline-on-rule MEASURED by mirror: 0.2px/line LTR+RTL; wrapped 8/8; 390px dark) + the pinned families (notebook + qn-archive + palette-quicknotes + s115 + a11y + s247) ×2 green. Carriers: scratchpaper.js/css v1 (NEW) + i18n-en v129 + i18n.js v183 [i18n-fa?v=123] + sw hibana-v490. Records: session-records/WEB-0-RECONNAISSANCE.md (the missing recon, done first) + session-records/WEB-1-SCRATCH-PAPER.md.

## WEB-2 (2026-12-27) — Scratch Paper persistence, account sync, offline behavior (the Quick Notebook Expansion pack)

WEB-1's localStorage-only surface gains its account-level store through the repo's EXISTING architecture (no second sync system): migration **0081_scratch_papers** (ONE row per account: user_id PK/FK ON DELETE CASCADE, content, color CHECK the four sticky names, updated_at, revision — additive, zero backfill; **NOT applied to any live D1 this session**, the owner's written approval per AGENTS.md §14 rule 4 is pending, the pre-migration bookmark ritual governs the apply) + the **/api/scratchpaper** route (GET answers {content,color,updated_at,revision} with honest defaults for a never-wrote account; PUT/PATCH the whole-row upsert, Zod at the route level, ownership from the authed user ONLY — a client-supplied user_id is Zod-stripped, the T6 origin gate inherited globally) riding the **canvas_elements LWW law verbatim (D-W2-2)**: the CLIENT's edit moment is the stamp the server stores, an equal stamp is an idempotent replay (the queue's double-drain), an older write is SKIPPED and answered 200 with the stored newer truth (never a 409 — the queue's drop rules depend on it), revision bumps only on applied writes (the same-moment tiebreak) + **queue.js's 'scratchpaper' whole-object op** (offline writes: the flush PUTs only the NEWEST queued snapshot — IndexedDB order is random uuids — and dispatches **hibana:sp-synced** with the server row so the controller advances its stamp without a refetch; 401-keep / 400-drop / 5xx-retry laws inherited) + **scratchpaper.js v2** (localStorage paints first, the GET reconciles — a dirty flag makes pending local edits outrank the server row, a clean boot ADOPTS the account truth; the debounced save PUTs {content,color,updated_at}; a failed write falls to the outbox while LS mirrors the text; the persisted edited-at keeps a closed session's pending edit its TRUE moment so a newer server row keeps its LWW win on the boot re-send; the sp-synced reconcile + the saveGen guard both never let an older response overwrite newer local content) + the delta registry's **TENTH sync scope 'scratch' (D-W2-1, appended LAST per the decision-149b law): scratch_papers rides as a WHOLE collection under its own scope — never the notes family — so every pre-WEB-2 desktop's nine-scope pulls + cursors stay valid verbatim AND the deploy-ahead-of-live-D1 window cannot 500 their notebook pulls** (verified in hibana-desktop's pull.go this session: the desktop sends one explicit scope per pull, never scope-less) + the backup coverage (SNAPSHOT_TABLES + the personal export gain scratch_papers — the drift guard caught it; snapshot schema_version 20261107→20261227). Proof: vitest **1637/1637** (32 NEW in src/tests/scratchpaper-sync.test.ts — the route battery [defaults, whole-row upsert, client-stamp LWW, the older/equal skip, PATCH parity, Zod 400s, the stripped user_id, the field-less no-op, account isolation, 401/403] + the registry battery [the exact 5-field allow-list, the empty-set serve, scope=notes NEVER serves the family, the nine-scope pull verbatim, absent=all ten, user scoping], BOTH adapters) + **npm run verify GREEN ×2** + the e2e/s0nn battery **15/15 ×2** (WEB-2's: SP-7 REWRITTEN for the server age — the failed-PUT case: a 500 never advances the stamp, the op falls to the queue (never lost), recovery drains + advances; SP-9 the LS-wipe reload hydrates from the account row alone; SP-10 two users two papers; SP-11 offline→reconnect through the outbox; SP-12 the held-PUT overtake — the late-landing older write LOSES the server's LWW compare; SP-13 the losing stale write ADOPTS the server truth) + the pinned families (notebook + qn-archive + palette-quicknotes + s115 + a11y + s247) **30/30 ×2** + check-i18n-parity 1980/1980. Carriers: scratchpaper.js v1→v2 (dashboard + whiteboard) + app.js v235→v236 (25 pages — the queue.js?v=4 injector literal) + queue.js v3→v4 (11 tags + the injector) + sw hibana-v490→v491. Records: session-records/WEB-2-SCRATCH-PAPER-SYNC.md + DECISIONS D-W2-1..D-W2-5.

## WEB-2b (2026-12-27, same session) — the CI-catch: the sp-* class-collision fix + the dashboard baseline re-pin

The WEB-2 push (e18d221d) went red on CI — the dashboard visual baseline (1468px expected vs 1903px received); the SAME red had sat unseen on WEB-1's 30f92d18 (the baseline was never re-pinned for the paper, and the S59b guard correctly SKIPPED both deploys — live never carried it). Root cause: WEB-1's `sp-*` class family COLLIDED with devboard.css's own `sp-*` sprint-panel family (a 22-page carrier): devboard's `.sp-wrap` grid laid the paper's toolbar BESIDE a 798px half-width paper (the geometry suite couldn't see it — the baselines measure inside the box and the >500px width pin passed). Fix (D-W2-6): the whole CLASS family renames `sp-*`→`scratch-*` (devboard untouched; data-sp-* attrs + --sp-* tokens keep their names), a NEW card-layout regression pin in s0nn SP-1a (headAbove + paper ≥90% card width + insets ≤20px), the wrap constant 60→90 (calibrated to the broken width), the dashboard baseline re-pinned to the true render. Proof: the DOM probe (paper 1054px, insets 17/17, cardDisplay block) + VLM-confirmed + vitest 40/40 + s0nn 15/15 + screenshots 4/4 ×2 + tsc + cache-bust + parity. Carriers: scratchpaper.css v2 + scratchpaper.js v3 (dashboard + whiteboard) + sw hibana-v492. The WEB-3 prompt (Link Dump UI) rides the WEB-2 session record's tail.
