# S08 SESSION A′ — THE PC TWIN HALF (the owner's five orders, the Go twins + the store v17 + the island re-pin)

You are the implementing session for Hibana S08 Session A′ (the desktop half of the
S08 round). **Read AGENTS.md in the desktop repo root first and follow it for the whole
session.** The round's spec is `docs/S08-SPEC.md` + the web half's brief
`docs/S08-SESSION-A-PROMPT.md` (byte-identical copies in the desktop repo's docs/ —
read them; the locked decisions and the scope protections bind A′ exactly as they
bound A). **Session A (the web half) is LANDED AND PUSHED** — this brief is written
from its actual state with its real hashes.

**Session law (the owner's order): mobile and web are NEVER in the same session.
Session A′ is the PC twin half ONLY — no mobile-view work, no web-repo edits beyond
your own records.**

## THE STATE AT THE OPEN (verify, never assume)

- **Web repo** `assadigit/hibana-source`, branch `main`, **v0.4.1.95
  CD-LIVE and verified** (both workers {ok, db:up, schema 80}; all 11 round carriers
  byte-match on hibana.ir — Session A's closing probes). The session's four commits:
  - `e6ca8eed` — THE FEATURE COMMIT (= **v0.4.1.95**, 101 files: all five orders,
    migration 0080, the new unit arms `src/tests/s08-archived-stage.test.ts`, the NEW
    e2e `e2e/s271-s08-five-orders.spec.ts` 6/6, the re-pinned s270/screenshots/m42/m43,
    the cache-bust ladder, the VLM family `docs/assets/s08-session-a/`).
  - `a5ccc3aa` — the records commit (the status S08 row + §4 + the
    CHANGELOG-IMPLEMENTATION SESSION 08-A entry + the worklog entry).
  - `6566250f` — the A′ brief itself (this file).
  - `3b79dace` — the CI-catch amendment: the a11y baseline touch 50 → 51 (the sixth
    box's "View all" hop joins the five siblings' own family — the M42/G06 precedent,
    the A/B full-list proof; the a11y spec's baseline comment carries the record).
  - **The island re-pin D-170 target = `e6ca8eed`** (the feature commit that carries
    the round's web bytes; `a5ccc3aa`/`6566250f`/`3b79dace` are docs/test-only — none
    touches an island asset; the a11y re-pin touches only `e2e/a11y.spec.ts`). Confirm
    with `git log --oneline -5` + a clean tree at your own pin — any commits on top of
    the four listed are Session A's own records/docs commits (docs-only, never island
    bytes); the last island-relevant commits are exactly `e6ca8eed` + `3b79dace`.
- **Desktop repo** `assadigit/hibana-desktop`, branch `full-port`, v0.1.116-desktop
  released (published 2026-12-26T10:38:16Z; island @ `0d9a98d2` = web v0.4.1.94).
  Verify the actual full-port HEAD + a clean tree yourself at the open.
- **The live D1s are ALREADY at schema 80** (migration 0080 applied to BOTH prod +
  dev by Session A, with the full bookmark ritual: prod `00003a80…` + dev `00001c7c…`
  — the web repo's Changelogs §9 log). The desktop store is at v16 — the v17 twin is
  YOUR work. **0 archived rows exist anywhere (the stage is born empty).**
- The web half's verified battery (the contract you are mirroring): `npm run verify`
  150 files / 1597 tests · i18n parity 1977/1977 · cache-bust PASS (20 files) · the
  e2e s271 6/6 + s270 4/4. The exact HTML the web SSR now emits is A′'s contract —
  the m11 difftest is your teeth.

## THE WEB CHANGES TO MIRROR (the actual map, from `e6ca8eed`)

### F1 — the stage-box border parity (CSS-only — NO Go twin edit)
`public/css/dashboard.css` `.stat-carousel .stat-box`: `border: none` →
`border: 1px solid var(--line)` + `box-shadow: none` (the exact `.ov-box` set; the
"1px-no-ring law" comment block rewritten). No markup change → **the island re-pin
carries it** (dashboard.css is an island file).

### F2 — the `.spr-bar` removal (the SSR line twin)
Web `src/routes/dashboard.ts`: the `<span class="spr-bar" …>` line DELETED from the
carousel row (was :296 at the spec's pin; the row is now `sr-only` + `spr-main` +
the bug bubble — see dashboard.ts:333's shape). The Go twin: **delete the identical
line** (`internal/localapi/dashboard_render.go:209` at the spec's pin — re-verify at
your pin). The m11 byte-compare is the proof.

### F3 — the bold to-do titles (markup UNCHANGED, CSS-only)
`public/css/dashboard-todo.css:487` (`.dash-todo-check span`) + `public/css/
sadhana-board.css:348` (`.task-txt`): the P&T token set (`color: var(--text);
font-weight: 600; font-size: 0.9rem; line-height: 1.4` + the two-line
`-webkit-line-clamp: 2` window). Markup unchanged (dashboard.ts:386-387 +
dashboard_render_todo.go:77) → **zero twin edits; the m11 todo arm must stay green
unchanged.** The CSS rides the island re-pin.

### F4 — the Archived stage (the round's weight — the Go twins)
The web's actual anchors (all in `e6ca8eed`):
- `src/types.ts:168-178`: `PROJECT_STAGES_ALL = [...PROJECT_STAGES, 'archived']`,
  `STATUS_ORDER` gains 'archived' last, `ProjectStatus` gains 'archived'.
- `src/routes/dashboard.ts`: :39 `CAROUSEL = [...PROJECT_STAGES_ALL]`; :76 the
  fifteenth Promise.all slot `archivedProjects`; :218 its own fetch
  (`status='archived' AND archived_state != 'offline'`, `updated_at DESC LIMIT 8`);
  :231 the counts map gains `archived: 0`; :269 `recentBox` routes 'archived' to the
  own fetch; :323-327 the empty state («No archived projects yet.» /
  «هنوز پروژه‌ای بایگانی نشده.»); the JSON `counts` covers all 7 statuses and
  `recents` stays the ACTIVE five (sparks AND archived excluded).
- The due query (:194-208): **the SQL is UNCHANGED** — the active-five scope
  (`status IN (PROJECT_STAGES)`) was already the corrective round's law; archived
  rides out BY CONSTRUCTION. The Go twin `checkin_render.go` keeps its query; verify
  the status-IN filter exists at your pin (it mirrors the web's — do not "fix" it).
- The Go twins to build: `dashboard_fragment.go` (the six-box carousel + the archived
  fetch + the counts + the empty state + the "1–3 of 6" indicator's box-count),
  `projects_fragment.go` (the glanceStrip twin — the SIXTH Archived box after
  Operational, the same `.is-empty` behavior), `rail` twin if the desktop rail
  renders its own project list (`status NOT IN ('spark','archived')` — web
  rail.ts:83), the localapi settings/nav vocabulary surfaces as the desktop
  exposes them.
- `src/lib/html.ts:22,32,55`: STATUS_LABEL/STATUS_LABEL_FA/STATUS_ICON gains
  'Archived' / «بایگانی» / **'archive'** (the ONE icon vocabulary — the m11
  byte-compare is the teeth).
- MCP tools/dispatch/writes z.enums + the StatusAction `set` union gain 'archived'
  (the desktop's MCP mirror twins if it carries the vocabulary).
- LEGACY_STATUS: `'archived'` now maps to ITSELF (web validation/schemas.ts +
  projects-page.js:42-44 — the fold into awaiting_dev is RETIRED; 'halted' keeps its
  fold). Check the desktop's own legacy-map twin at your pin.
- The rail/nav: no Archived group in the sidebar rail (the rail excludes the stage —
  planned ACTIVE work only).
- Stage visuals: `--st-archived: #8A8A8A` + `--badge-archived-bg/-fg: #E9E9E9/#4A4A4A`
  (variables.css + themes.css + claude-dark-theme.css + both bundles) — CSS-only,
  rides the island.
- i18n: `status.archived` = Archived / «بایگانی», `cmdk.statusArchived` — echo-law
  the FA bytes (the web's exact glyphs; i18n-en.js/i18n-fa.js in the island).

**Migration twin — the store v16 → v17:** `internal/store/schema.go:32-34` (the
projects CHECK gains 'archived') + the warm-mirror upgrade arm + the **S14 ladder
rung count re-pin**. The web's migration 0080 recipe (the 0031/0060 rebuild: stash →
recreate → copy back with ZERO row mapping → indexes + FTS triggers) is the
reference; the desktop store's own upgrade mechanism owns the implementation. A
stage move to Archived = a normal `set` (status + updated_at + history);
archived_state is NEVER touched by stage moves. **The cold-storage archive flow
(project-page Archive button, archive.html, MCP archive/unarchive/revive,
archived_state) is UNTOUCHED — the two-tier model.**

### F5 — the check-in toggle twin (`dash_show_checkin`, default ON)
Web: `src/routes/settings.ts:37,131,164` (prefsSchema + both GET blocks) +
`src/routes/dashboard.ts:194-208` (0 = the due query never runs — a non-promise
empty array rides the conditional) + `:741` (0 = the strip NEVER renders, not even
the quiet caught-up line) + settings.html/settings-page.js:475,516-530 + i18n
`settings.checkin`/`checkinHint` (FA reuses the strip's own label «بررسی پروژه‌ها»).
Go twins: `internal/localapi/settings.go` (the UserPrefs struct :123-127 area +
the seats switch ~:207-215 + the local PATCH + the GET) + the dashboard render's
strip + due-query gating (the m11 dashboard arms: strip-present by default;
strip-absent when off) + `difftest_settings` re-pin + the **m25c probe**. The timer
model untouched: project-page visits keep stamping `last_checked_at` silently.

## THE ISLAND RE-PIN (D-170, atomic)

WEB_REF → `e6ca8eed`, WEB_VERSION → `0.4.1.95`, SYNC_REF + desktop.yml — all four
move together, atomic per D-170. **Island count verify: 129 files expected — no new
island files this round** (every changed asset is an existing file; the round's new
files — migration 0080, the s271 spec, the s08 unit test, the VLM family, the s08
scripts — are server/docs bytes outside the island's public/ scope; verify against
the island's own manifest at your pin). The `?v=` ladder moved: dashboard.css v54,
dashboard-todo.css v28, app.js v235, i18n-en.js v128, i18n.js v182, command-palette
v21, projects-page v9, settings-page v26 — verify the island's HTML anchors carry
the new versions after the re-pin.

## THE TEETH (the desktop battery — the standing law)

Island gate `--check` (129) · `go vet` linux + `GOOS=windows` · `go test ./...` ·
race ×2 (SKIP-grep empty) · gofmt (the 33 legacy files exactly) · **the m11
differential family vs the real localnode at the pin** (re-pinned for: the six-box
carousel + the archived fetch + the indicator "1–3 of 6" + the seeded archived
fixture row + the due list excluding it + the spr-bar absence + the strip-present/
absent arms) · **m22b** (the editor dropdown gains Archived, last) · **m25c** (the
settings probe gains dash_show_checkin) · **s22** (the sync probe — status is an
existing synced column; the archived VALUE rides the sync with no allow-list change;
the web's S06 battery already added the stage-value arm: sync-changes-s06.test.ts) ·
the D-165 parse-check · the store v17 arms + the S14 ladder rung · the desktop smoke.
**The release ladder (v0.1.117-desktop) runs ONLY when the owner calls it** — A′
implements + verifies + records; the owner decides the release.

## SCOPE PROTECTIONS (do NOT — the round's law binds A′ too)

Touch the cold-storage archive flow (archived_state / the Archive button /
archive.html / MCP archive+unarchive+revive) · redesign the to-do list beyond the
item-title typography · Kanban / Continue / Quick notebook / Recent activity /
project detail work · "fix" anything about the check-in count beyond the active-five
scope (the count does NOT change at ship — 0 archived rows; future Archived moves
leave the count BY DESIGN) · the jalali.js `?v=` seeds · the two non-P&T
observations · the owner's personal login for automation · the web repo (beyond
reading it) · any mobile-view work (Session B's own session, later).

## SESSION-END PROTOCOL (A′)

1. Records tail (the desktop repo): the RECON entry + the status/parity rows as the
   desktop house pattern holds them + the worklog — citing the real hashes. Push
   `full-port`.
2. The web repo's `docs/S08-SESSION-A2-PROMPT.md` is THIS brief — the desktop repo's
   NEXT-SESSION-PROMPT already points here; update the desktop repo's pointer to
   A′'s own closing state (the next-session pointer for Session B's opener lives in
   the desktop repo's records per its house pattern).
3. Verify the local twin against the pinned web bytes (the m11 family is the proof —
   run it against `e6ca8eed`'s SSR output).
4. Note for Session B (the mobile pass — a SEPARATE session per the owner's order,
   never in the same session as A′): the six boxes at 390px, the check-in strip
   hidden/off on mobile, the bold to-do rows at small widths, the mobile screenshot
   families (EN/FA × light/dark at 390px/980px).
5. OWNER ACCEPTANCE: PENDING — never declare it. Implemented ≠ accepted. The owner
   inspects the desktop build (after the eventual v0.1.117-desktop release) + the
   live web at v0.4.1.95 on hibana.ir.

Environment facts: the classic GitHub token (ghp_…) answers 401 on push — the
fine-grained PAT is the one that pushes; `core.fileMode` may flip false on a sandbox
recycle (run `git diff --cached --summary` before every commit — no mode noise);
explicit file staging only (never `git add -A`); the staged-diff secrets scan before
every push; Playwright's chromium rides the repo's npm (web-side checks only); the
owner-supplied live QA credential has answered invalid_credentials through 14 honest
records — do not burn attempts on it (Session A did not retry it). Credentials used,
not stored.
