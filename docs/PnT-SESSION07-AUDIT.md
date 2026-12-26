# P&T Session 07 — Pre-implementation audit (owner refinement order)

> Filed 2026-12-26 before any product bytes changed. The order: the SESSION 07
> prompt in the chat (owner-supplied). Baseline inspected: web `main` @
> `80b7fa3a` (v0.4.1.93, the deployed corrective round) + desktop `full-port` @
> `a0e5b36` (island pinned @ `1a8ee39a` = v0.4.1.93, released as
> v0.1.115-desktop). Visual baseline: `docs/assets/pt-corrective/` (the
> corrective round's own acceptance family, re-read with the house VLM against
> the Session 07 order).

## 1. What is already correct — PRESERVED, not rebuilt

| Item | Evidence |
|---|---|
| Parent `Projects & Tasks` heading exists | `dashboard.ts:698-716` — `.dash-pt-panel` (h2 + subtext) → Projects body → hairline `.dash-pt-divider` → Tasks body. No restoration needed. |
| Five-stage carousel, one rail | `CAROUSEL` (`dashboard.ts:32`) = planning/queued/developing/awaiting_dev/operational; 3/2/1 visible (`dashboard.css:360-370`); prev/next + dots + `1–3 of 5` (`syncStatCarousel`, app.js); RTL-aware scrollBy; empty stages stay reachable (`.stat-stage-empty`). |
| Tasks IA + live counts | `loadOverviewData` (helpers.ts:412) + `dashboardOverviewRowHtml` — Ideas → Problems → Plans → In Progress fixed order, 5 previews + FULL count pills, `View all` → `/tasks.html?status=…`, overall "{n} open" in the Tasks head. |
| Per-task project attribution | `.ov-item` = title + identity-hue dot + project name under its own title (helpers.ts:556-559). |
| Task deep links | every preview row → `/project.html?id=…&task=…`; project-page.js locates + flashes. |
| Check-in data integrity | 14-day rule (`lib/checkin.ts` + the SQL twin, one cutoff); reset ONLY on dedicated project-page entry (project-page.js once-guard → `POST /api/projects/:id/check-in`, stamps only `last_checked_at`); NULL → "Not checked yet" (never fabricated); five-stage scope; task edits/board moves/preview opens never reset. All pinned by `src/tests/projects-tasks-dashboard.test.ts`. |
| Check-in/updated distinction | `last_checked_at` ≠ `updated_at` by construction (the stamp op never touches `updated_at`). |
| EN/FA + LTR/RTL + themes | inline `t(en,fa)` pairs, logical CSS properties, token-driven colors. |

## 2. What is visibly incorrect — the Session 07 deficiencies

1. **Project check-in is NOT collapsed by default.** `checkInControlHtml`
   (dashboard.ts:610-631) ALWAYS renders the top-3 inline due list
   (`.checkin-inline`, `CHECKIN_INLINE = 3`) plus a non-interactive `+{n} more`
   row when due > 3. On the owner's fleet (7 due) that is an always-expanded
   ~250px block pushing the carousel down — the exact defect §2 orders closed.
   The owner's requirement: collapsed compact row by default; the FULL list
   (all 7) on explicit expansion; no "+4 more" ambiguity; two-column desktop,
   accordion mobile.
2. **Stage cards paint large tinted surfaces.** `dashboard.css:1089-1101` —
   each card is an 8% wash of its `--st-*` token (yellow/blue/pink/orange/green
   over the whole card area). §3 orders: predominantly neutral surfaces, muted
   accents. The muted accents already exist elsewhere in the row: neutral icon
   chip (S105) + the per-stage colored count pill (`--badge-fg` wash,
   board-bundle.css) — so the surface is the thing to neutralize.
3. **Stage rows carry the "Updated {x}" meta line.** `statBox`
   (dashboard.ts:291-304) renders `.spr-when` = "Checked {x}" for stamped rows,
   "Updated {x}" for never-checked ones. §3's metadata review: prefer removing
   if it adds clutter; never confuse with "Last checked". The line mixes the
   two vocabularies on one surface → REMOVE the visible date line (the drag
   tooltip keeps its own instruction); the check-in panel owns all freshness
   language.
4. **Task category cards are heavy grey.** `dashboard.css:1585-1589` —
   `color-mix(in srgb, var(--line) 46%, var(--card))`, borderless. §4 orders
   lighter surfaces: subtle neutral tint + a thoughtful hairline border.
5. **Task titles truncate to one line.** `.ov-item-title` (misc.css:1195) is
   `white-space: nowrap; text-overflow: ellipsis`. §4 orders up to two lines
   where space allows (dashboard surface), full title on hover/focus (the
   title attr + `data-full` focus tooltip already exist — keep).
6. **Empty-category helper is too long on the dashboard.** `OV_EMPTY` +
   `ov-empty-sub` ("Capture and organize work from your projects — it will
   gather here.") renders on all three surfaces. §4: the dashboard reads
   "No tasks in progress" alone (optionally one short helper).
7. **Due-list sort.** Current `ORDER BY COALESCE(last_checked_at, created_at)
   ASC` interleaves never-checked rows by created_at. §2: never-checked
   projects FIRST, then oldest check-in.
8. **Vertical composition** — follows from (1): once the reminder is one
   compact row, the carousel returns to a natural distance under the Projects
   head; the panel paddings get a review pass (spec §5).

## 3. Web/Desktop sharing verdict (unchanged architecture)

- Shared frontend = the island (checksum-pinned snapshot of `public/` via
  `sync-island.mjs`; pin `1a8ee39a` @ v0.4.1.93, 129 files, `--check` green at
  the open).
- Server fragments: Go twins in `internal/localapi/` mirror the web renderers
  byte-exact and are proven by the differential battery against the real
  localnode: `checkin_render.go` (the reminder panel twin), `dashboard_render.go`
  (`dashStatBox` + `dashProjectsSectionHTML`), `dashboard_fragment.go` (the
  read set). The Session 07 changes touch ALL THREE surfaces (the check-in
  shape, the stage rows, the ov-box empty/quiet register rides
  `ovtasks_render.go`), so the twins move in the SAME round with the island
  re-pin (D-170: `PIN_REF`/`PIN_PACKAGE_VERSION` + `desktop.yml`
  `WEB_REF`/`WEB_VERSION`/`SYNC_REF` + regenerated `web-ref.json`, atomically).
- The desktop probes that pin the current shape and must move with it:
  `scripts/probe-dashboard.mjs` (the P&T arm — the popover selector, the
  `spr-when` anatomy pin) and `internal/localapi/difftest_m11_test.go` (the
  due-arm pins: the `+N more`-era popover, `checkin-review`, the COALESCE
  order).

## 4. The plan (in the spec's priority order)

1. Check-in: collapsed-by-default compact row (icon + "Project check-in" +
   reason + "{n} to check" pill + a `Review` disclosure control with chevron);
   expansion reveals the FULL due list (every project, name + last-checked
   line + row → project page) in a two-column grid on desktop / one column on
   mobile, capped + internally scrollable for large fleets; never-checked
   first, then oldest check-in; the "+N more" line and the popover retire; the
   quiet zero-due register stays (a plain caught-up line, no pill, no panel).
2. Carousel: neutral card surfaces (one `--line` wash recipe for all five
   stages); the per-stage pill remains the one color key; icon chips stay
   neutral; rows lose the date line; spacing pass so the strip sits naturally
   under the reminder.
3. Tasks: lighter category surface + hairline; two-line title clamp on the
   dashboard scope; the empty category reads its quiet fact alone; per-row
   attribution + counts + View all untouched.
4. Vertical composition review of the whole panel (spec §5), themes + RTL +
   responsive verification, then the visual family + the impacted e2e/unit
   batteries, then the desktop twins + the island re-pin + the release ladder.

## 5. Honest limits at the open

- The owner-supplied live test credential answered `invalid_credentials` in
  every prior recorded attempt (thirteen honest records); this session will
  NOT use the owner's personal login for automation (§9). Live authenticated
  QA stays NOT PERFORMED unless a working credential appears; local E2E + VLM
  + differential twins are the acceptance basis recorded instead.
- The maintenance seed (jalali.js v1/v2), the Kanban redesign workstream and
  token rotation are OUT OF SCOPE per §9.

credentials used, not stored
