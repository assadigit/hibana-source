# Hibana — Session Worklog (durable handover)

> Purpose: the sandbox-local session journal, **committed to git** so a fresh clone
> inherits the handover (S156 was lost to a sandbox reset once — never again).
> Append per session; never overwrite. NEVER put credentials/tokens in this file —
> the owner supplies them per-session; `credentials.md` is gitignored.
> The durable per-release record lives in `Changelogs.md` (§1 = the 4-block chain,
> §2 = the full session index). This file is the working memory between sessions.

---

> **Rotation (HLTH-27):** sessions older than the newest 4 live in
> `worklog-archive.md` (and verbatim in git history) — this file is the ACTIVE
> tail only. Rotate with `node scripts/rotate/rotate.mjs --worklog`.

## Session M30/S2 — the M28 polish round's web shared-chrome round: the DELETE-button sweep + the activity de-chip (2026-12-19)

The M28 ritual's second build slice (the spec docs/specs/polish-round-m28.md §S2,
the audit docs/audits/2026-12-18-polish-round-audit.md, the round's record RECON
§63 — the web-first law: the shared-chrome bytes land HERE, the desktop consumes
them through S3's re-pin). The open-of-session verification: web main d06d951a
(the M29/S1 docs tail on the pin e66cf294 = v0.4.1.79), the pin-vs-main src/+public/
diff re-verified EMPTY at the open.

1. ITEM 8 — THE DELETE-BUTTON SWEEP: the audit's byte-verified root cause
   (base.css:519's 1.75rem [28px] icon-square rule hit app.js's plain
   'ghost danger' confirm OK — the rule's own comment already EXCLUDED text-wide
   danger buttons) closed three ways. (a) THE SOURCE FIXES: every TEXT-carrying
   ghost-danger button gains .small — app.js's shared confirm OK
   ('ghost small danger') + devboard.js's smFoot danger confirm
   ("Delete Sprint"/"حذف اسپرینت") + settings.html's Remove-avatar + Unlink pair;
   the task editor's footer Delete keeps its pre-existing .btn exclusion. (b) THE
   BELT: base.css's square-shape selector narrows with :not([data-hib-confirm="ok"])
   on BOTH rules (the shape + the hit ring — a text confirm can never take the 28px
   square even if a future edit strips its .small) + devboard.css pins the
   .db-modal-foot danger confirms' auto-width (the smFoot family's own belt).
   (c) THE SWEEP, census-pinned: every ghost-danger hit in the tree classified —
   the four text buttons above (fixed); every remaining bare 'ghost danger' is an
   ICON-only ✕/glyph/SVG square (toast dismiss, DRAFT_X, tag chips, emoji clear,
   problem-del, the server-side ✕ rows, the quicknotes .icon-btn family) and STAYS
   square per the owner's own "make sure similar problem doesn't appear somewhere
   else" order — the battery pins the exact per-controller counts (a new bare hit
   OR a mis-swept lawful square both fail).
2. ITEM 10-WEB — THE ACTIVITY LOG DE-CHIP: dashboard.ts's activityItemHtml DROPS
   STATUS_BADGE — the row becomes the quiet log entry (the muted title link + the
   note · time sub-line; the LINK stays, the row stays a list item); the stage
   information is not lost (the projects section's boxes on the same dashboard);
   the STATUS_BADGE import retired from dashboard.ts (the helper stays in
   lib/html.ts — the archive/search/timeline surfaces keep it); layout.css's
   .activity-main sheds the dead title↔badge gap + the stale badge comment. THE FA
   RENDER CHECKED LIVE (RTL): lang=fa, dir=rtl, the activity row chip-less
   ("فعالیت … · همین حالا", the link + sub-line present, badge count ZERO)
   through the REAL route + a real browser. The desktop's Go twin
   (dashboard_render.go's dashActivityItem) mirrors the shape in S3 — ZERO Go
   bytes this round.
3. THE VISUAL REGRESSION (item 8(d)): e2e/m30-delete-button.spec.ts (4 tests) —
   the DELETE button MEASURED ≥ its text on the shared confirm + the smFoot pair,
   EN + FA (the "حذف" case), desktop + 390px — all green against the real Node
   server + a real browser. The used-value lesson recorded: getComputedStyle
   resolves width:auto to the used px, so the honest assertion is box ≥ text +
   ≥ 40px (never the 28px sliver), not a literal 'auto'.
4. THE PROOF: the M30 battery (src/tests/delete-sweep-m30.test.ts, 16 tests) +
   the FN-ALLOWLIST re-anchor (dashboard.ts's overdue-chip anon L565→L569 — the
   de-chip's net +4 line shift, the body untouched) + the SW-ladder re-key
   (task-view-s238 + focus-mode-s237 + sprint-ui-s242/243/244/245/246 +
   acceptance-s247 + board-fold-m29 — the carriers-move-with-the-bump pattern) +
   verify 146 files / 1542 tests GREEN ×2 CONSECUTIVE + every gate green
   (precache 2398/2404 KB — no raise owed; i18n 1911/1911; cache-bust;
   css-bundles; escape-lint; bundle-size +2.0%) + the LOCAL pre-push e2e sweep
   (94 tests: the modal/dashboard/CTA families + the board family — the M29
   CI-catch lesson applied).
5. THE CARRIERS: app.js v222→v223 (25 pages) + devboard.js v41→v42
   (board/project/sprint + the 3 injector literals) + board-page.js v39→v40 +
   sprint-page.js v31→v32 + project-page.js v89→v90 + base.css v14→v15 (24) +
   layout.css v67→v68 (23) + devboard.css v49→v50 (20) + board-bundle.css v5→v6 +
   projects-bundle.css v5→v6 (regenerated) + sw.js hibana-v477→v478 (PREVIOUS
   chain intact). Version 0.4.1.80 riding the code commit (the M17 shape).
6. CI AT THE PUSHED HEAD 49e8a366 (run 50378112226): attempt 1's ci job died AT
   actions/checkout (infra flake — ZERO code steps ran; both e2e shards checked
   out the same head fine and passed) — honestly recorded; the re-run: attempt 2
   ALL GREEN + attempt 3 ALL GREEN = CI GREEN ×2 CONSECUTIVE (the S277 flake
   protocol: recorded not silenced). THE RELEASE v0.4.1.80 CUT (the release lane
   green — published 2026-12-18T20:05:42Z, tag at 49e8a366). THE CD LANE through
   the NORMAL path (3 runs at the head, ALL SUCCESS: Deploy DEV + Deploy PROD +
   the zone purge; the recorded wrangler-4.149.0 deferred-POST fallback NOT
   needed). BOTH WORKERS health {ok, db:"up", schema 78} re-probed (prod + dev,
   2026-12-18T20:51Z) + every new carrier byte verified live on BOTH (app.js?v=223
   ×1, base.css?v=15 ×2, devboard.js?v=42 ×4, layout.css?v=68 ×1, sw.js v478) +
   the old ?v= URLs still answer 200 (the immutable-law direction).
7. NOT VERIFIED, honestly: the LIVE UI LOGIN probe — the session's provided test
   credentials were rejected ("Wrong email/username or password") on BOTH
   workers (the credential-rotation class, the M17/M19/M20/M21/M23 finding
   verbatim); the live authed verify rides the local battery + the CI lanes. The
   owner may want to update the test password.
8. ZERO migration, ZERO schema bytes, ZERO wire changes, ZERO desktop bytes (the
   consumption rides S3's re-pin; the pin stays at e66cf294 until then).

The next slice: S3/M31 — THE DESKTOP HOME ROUND (the desktop repo, behind the
M31 opener: the fresh-sandbox ritual + the re-pin FIRST consuming S1+S2 + item
10's Go twin + items 1/2/11 + the desktop teeth); then S4/M32 the desktop polish +
the v0.1.102-desktop release through the merge law.

Credentials used, not stored.

## Session M34/S1 — the quick-notes' edit + recolor round: the dots + the modal twin + the 0040 close (2026-12-19)

The M33 ritual's first build slice (the spec docs/specs/quicknotes-edit-recolor-m33.md
§S1, the audit docs/audits/2026-12-19-quicknotes-edit-recolor-audit.md — both in the
desktop repo; the owner's three answers D-177=A/D-178=A/D-179=A; the round's record
RECON §66 — the web-first law: the notebook family's bytes land HERE, the desktop
consumes them through S2/M35's re-pin, ZERO desktop bytes this session).

THE OPEN (the fresh-sandbox ritual, RECON §61's own law): both repos re-cloned
token-less · Go 1.27.5 at $HOME/.local/go · the pin 49e8a366 @ v0.4.1.80 verified
(the island gate --check OK 126 files; the desktop.yml DT-1 twins; /releases/latest =
v0.1.102-desktop; both workers {ok, schema 78} prod+dev; the pin-vs-main src/+public/
diff EMPTY — main a0840405 docs-only) · the web worktree at main + bun install +
Playwright 1.64.0/chromium-1248.

THE THREE DELIVERABLES:
1. THE RECOLOR DOTS (D-178=A): dashNoteCard's hover acts cluster gains the four-dot
   picker of the NOTE_COLORS family in the DELEGATED fetch shape — data-note-color +
   data-note-id on each dot (the compound selector keeps the CARD root's own
   data-note-color paint out of the handler's match), ONE app.js handler: fetch PATCH
   {color} → the notesWidgetUrl() re-GET (the flag + the composer-mode echo are live
   client state the baked htmx attrs cannot carry — the two-faces law; the dormant
   full-card colorPickerHtml's baked attrs stay unmounted on the compact face). The
   active dot paints the note's own color; the FA labels are real pairs
   (زرد/سبز/صورتی/آبی — not the transliterated names the dormant family carries).
2. THE EDIT TWIN (D-177=A): the compact card grows the data-raw carrier (the archive
   rows' own esc'd-attribute pattern) — notes: the raw markdown; lists: the title as
   the OPTIONAL H1 line (an empty title renders no H1 — the modal's title field
   opens empty, never prefilled with a fallback label; a recorded micro-decision) +
   the `- [x] item` lines (the reader's copy grammar; one carrier serves the copy
   source AND the modal's content). app.js: the acts cluster's PENCIL + the reader's
   Edit button open openNoteEditor FILLED from the carrier (NOT enterNoteEdit — the
   S179 "no inline editors" design STANDS; enterNoteEdit's compact fallback + the
   short-note click land on the modal too — the audit's §3 no-op class dead
   everywhere); openNoteReader prefers the carrier for Copy-as-Markdown (the
   empty-copy fix); the modal's save: notes → PATCH {content}; lists → PATCH
   {title, content} with the items rebuilt from the checkbox-line grammar (done state
   from the [x] markers, fresh ids for every rebuilt line — the carrier carries no
   ids so every line is a new item record, the create path's line-splitting law, bare
   lines become open items) shipped as the items JSON string (the exact shape
   patchStickyCore stores verbatim — zero wire changes, the desktop offline twin
   consumes the same client bytes). THE DATA-LOSS GUARD: the save never patches
   content unless a real source existed (hadSource — the carrier or .note-text); the
   dormant face's list cards (no .note-text) save title-only — the audit's §3 latent
   wipe class closed everywhere.
3. THE 0040 FLAG CLOSE (D-178=A): the compact face's detach (attachWidget's
   hx-patch) + the attach-picker's option buttons + the picker's cancel + the
   move-pop's picker trigger render face-aware URLs (?dashboard=1 echoed when the
   render is flagged; the picker GET + the /attach fragment read the flag off their
   own query, plus a mode echo when the request carries one) — the register's row-13
   named future web fix, closed end to end; the unflagged renders keep the
   historical bytes exactly (battery-pinned byte-for-byte).

THE LIVE PROBE'S OWN FIND (the reproduce-first law): the DETACH arm 400'd through the
form bridge — htmx hx-vals='{"project_id":null}' form-encodes null as the LITERAL
STRING 'null', and patchNoteSchema's project_id (uuid|null) rejected it — the detach
button has 400'd on the web since the attach feature shipped (the audit named the
missing flag on this button, not the body class). Fixed with a schema-level
preprocess (the 'null'/'' form strings bridge to real null; the JSON path + the uuid
path untouched) + battery-pinned (the form-encoded detach through the real app, both
the 'null' and '' arms).

THE LAYOUT HONESTY: the 7-target cluster (move + pencil + 4 dots + delete) on the
FIXED 180px paper — measured 235px at the coarse 2.5rem law (overflowing the paper +
the viewport edge at 390px). The final design: the ONE-LINE cluster — 3×1.6rem
icons + 4×1rem dots + gaps = 164px, inside the paper's 170px inset budget — with the
S180 coarse 2.5rem bump RETIRED for this cluster (7 targets cannot ride 4×40px; the
25.6px ≥ 24px WCAG floor stands at every pointer — recorded in the sheet's own
comment). The reader-hop surface below the one-line cluster stays clickable (the
S179 design's own read path) — geometry-measured at desktop 1680 + touch 390
(within=true, readerHopClear=true) + VLM-checked on both shots.

THE PROOF: the M34 battery (quicknotes.test.ts +8 arms: the dots/pencil/carrier
render EN+FA; the list carrier grammar + the empty-title edge; the 0040 call sites +
the picker/attach fragments + the null-bridge; the PATCH answer keeps the compact
face under ?dashboard=1; the list grammar round-trip through the real PATCH with the
done state preserved) + verify 146 files / 1550 tests GREEN ×2 CONSECUTIVE + every
gate green (tsc · eslint · vitest · prod build · portability · fn-shape · boundaries
· escape-lint 243 · cache-bust · css-bundles · i18n parity 1911/1911 · precache
2398/2404 +4KB headroom — no raise owed · smoke) + the e2e family (notebook +
qn-archive + palette-quicknotes: 18 green, no anchors moved) + the pre-push sweep
(43 green: dashboard/login/m30-delete/palette-entry/rail-panel/resume-continue/
notes-vault/a11y) + THE LIVE PROBE (scripts/probe-quicknotes-m34.mjs — the committed
reusable artifact): 24 checks ×2 CONSECUTIVE green against the real localnode + a
real browser — the dots paint (EN+FA), a recolor persists + keeps the compact face +
the composer mode, the pencil + the reader's Edit open the modal FILLED (notes +
lists), a save re-renders, Copy-as-Markdown copies the real raw, the guard's
open-side, the 0040 attach/detach arms answer the compact widget, zero page errors.

THE CI RECORD (honestly told, the S277 flake protocol): the feature push 47706ad
cut the release v0.4.1.81 (published 2026-12-19T16:25:54Z, the release lane green)
+ the CD lane green (dev + prod + the zone purge) — but CI attempt 1's e2e shard 1
caught a REAL pin: s115-sticky-headbar's S179 geometry arm asserts the Move-to/delete
pair sits together ≤4px — the round's pencil+dots insertion moved the pair-gap to
108.7px (the audit's "no absence pins break" list missed this geometry pin; the CI
lane caught it exactly as designed). THE RE-POINT (the amendment 60d5bd4, the M29
precedent shape): the pin's INTENT preserved — the four members sit together at the
inline-end corner in DOM order, consecutive pairs ≤8px, the whole one-line cluster
inside the paper (≤32px corner law kept), the four dots counted, the hover +
keyboard reveal unchanged — green locally against the real localnode. AT 60d5bd4:
CI attempt 1's ci job failed on the obsidian-export flake (the CI-runner's GitHub
secondary rate-limit window — the log shows "GitHub push failed (403): rate limited"
inside the healthcheck backup arm; the test passes locally ×2 — the M32 CI-margin
class) — re-run: **attempts 2+3 ALL GREEN = CI GREEN ×2 CONSECUTIVE** at the pushed
head 60d5bd4 (the ci + both e2e shards). The release + CD lanes green at both heads
(the version unchanged 0.4.1.81 — the amendment ride).

THE LIVE VERIFICATION at the close: both workers {ok, db up, schema 78} re-probed
(prod hibana.ir + dev hibana.aliassadi.workers.dev) + every new carrier byte verified
live on BOTH (app.js?v=224 — the delegated dots handler bytes present ×1 ·
quicknotes.css?v=52 — the dash-note-dots rules ×3 · sw.js hibana-v479) + the old
?v= URLs still answer 200 (app.js?v=223 + quicknotes.css?v=51 — the immutable law).
NOT VERIFIED, recorded honestly: the live UI login with the session's provided test
credentials rejected 401 on BOTH workers (the credential-rotation class the M30/
M32 sessions recorded; the authed live verify rides the local probe + the battery +
the CI lanes).

THE SW-LADDER re-key (the carriers-move-with-the-bump pattern, pin intents
preserved): task-view-s238 + focus-mode-s237 + sprint-ui-s243/244/245/246 +
acceptance-s247 + board-fold-m29 + delete-sweep-m30 all re-pointed to hibana-v479
with the M34 carrier note; delete-sweep-m30's board.html app.js pin → v224 + the
stale set gains the pre-round versions.

Carriers: app.js v223→v224 (25 pages) + quicknotes.css v51→v52 (22 pages) + sw.js
hibana-v478→v479 + package.json 0.4.1.80→0.4.1.81 riding the feature commit. ZERO
migration, ZERO schema bytes (the zod preprocess is a parse bridge on the existing
wire, not a schema change), ZERO desktop bytes (the consumption + the Go twin + the
re-pin + the probe re-points ride S2/M35 per the spec's slicing).

credentials used, not stored

## Session M36/S1 — the owner's all-candidates order, the web half: the composer's two-faces law + the full-card revival (2026-12-20)

The M35 close left the next round to the owner's own call; the owner ordered
ALL the candidates. This session is the spec's web half
(docs/specs/all-candidates-m36.md §S1, in the desktop repo; the audit
docs/audits/2026-12-20-all-candidates-audit.md).

1. **THE COMPOSER'S TWO-FACES LAW CLOSED (the audit's live find — the class
   was THREE call sites, not the one recorded)**: all three client-side
   composer arms posted UNFLAGGED at the pin — the note-mode Enter
   (`POST /api/notes?mode=note` — PROVEN LIVE through the real localnode +
   Playwright: the compact `#notebook.notebook-dash-wrap` was replaced by the
   FULL notebook `{dash:false, radios:3, controls:true}` after every Enter —
   the most common action), the list-mode fresh create, and the list-mode
   append to the last existing list (the M35 probe's recorded arm). The fix
   is ONE client-side builder — `notesComposeUrl(base)`, `notesWidgetUrl()`'s
   exact POST twin — carried by all three arms; the full face keeps the
   unflagged defaults (its URL bytes unchanged); ZERO server bytes
   (`widget()` already reads both flags off the query).
2. **THE DORMANT FULL-CARD FAMILY REVIVED (D-180=A)**: whiteboard.html's own
   notes pane below the fabric sheet — a "Quick notes" section whose
   placeholder div carries `hx-get="/api/notes"` (the unflagged widget arm —
   the full face's own grammar, the two-faces law verbatim) +
   `hx-trigger="load"` + `hx-swap="outerHTML"`, so the answer IS the
   `#notebook` section and every dormant arm comes alive on the spot (the
   inline textarea, the title input, the ⋯ menu's attach widget, the
   four-dot picker, the item toggles/add/remove, the view/size controls, the
   sticky carousel). The sheet above is untouched (its own height law; the
   pane purely additive in the page's scroll); the pane's title/sub are real
   i18n pairs (`wb.notesTitle`/`wb.notesSub` EN+FA); the pane's wrapper
   styles ride quicknotes.css's own sheet.

THE PROOF: the M36 battery (`src/tests/all-candidates-m36.test.ts` — 6 arms:
the flagged create/list-add POSTs answer the COMPACT face + the composer
modes echo; the unflagged htmx create answers the FULL face; the pane's
markup + the builder + the three unflagged literals retired; the i18n pairs
+ the pane styles) + the standing carrier pins re-pointed to the M36 ladder
(the intent-preserved law) + the e2e family (qn-archive's three M36 arms —
the note-mode Enter keeps the COMPACT face; the list append keeps the COMPACT
face + appends to the last list + the server truth lands; the whiteboard page
mounts the full family below the sheet — the title input + the item toggles +
the inline add form all work — plus notebook + s184 + s115 + s180 +
palette-quicknotes + fa-locale-guard + mobile-nav, 39 tests green) + the
verify ladder GREEN (tsc · eslint · vitest 147 files · the prod build ·
portability · fn-shape · boundaries) + check-cache-bust PASS + i18n parity
1913/1913 + the css bundles fresh.

THE RELEASE: v0.4.1.82 — the feature commit 6741cc05; CI green (attempt 1);
the release lane green (published 2026-12-19T22:00:29Z); the CD lane green
(dev + prod deployed). The live verification at the close: both workers {ok,
schema 78} + every new carrier byte verified live on BOTH (app.js?v=225 ·
quicknotes.css?v=53 · sw.js hibana-v480) + the old ?v= still 200. NOT
VERIFIED honestly: the live UI login (the credentials rejected 401 on both —
the rotation class, the M34 precedent) — the pane's live auth'd render rides
the desktop consumption round's probes against the same release ref.

Carriers: app.js v224→v225 (25 pages) + quicknotes.css v52→v53 (22 pages) +
i18n-en.js v120→v121 + i18n.js v173→v174 (27 pages — the lazy
i18n-fa.js?v=115 injector) + i18n-fa.js v114→v115 (lazy) + whiteboard.html
(the pane + the re-bumped tags) + sw.js v479→v480 + package.json 0.4.1.82.
ZERO migration/schema/wire bytes. The desktop consumption (the re-pin + the
Lane B item-add arm + the probe arms + the release) rides S2/M36 in the
desktop repo per the spec's slicing.

credentials used, not stored

## Session M40/S1 — the identity caching + page-width round, the web half: the version-stamped identity family + the project-page flush (2026-12-22)

The M40 ritual (the audit docs/audits/2026-12-22-logo-cache-kanban-width-m40-audit.md
+ the spec docs/specs/logo-cache-page-width-m40.md, both in the desktop repo at the
ceremony commit c1796a2 — PUSHED FIRST this session after the §70 dry-run proof: the
classic token answers 401 = the SIXTH dead classic in a row; the fine-grained PAT is
alive through the login-username form and carried the push + this session's own) —
this session builds the web half per the web-first law, arms A0-A5.

1. THE IDENTITY CACHING LAW (the owner's "project logos and identities must be
   cached" order; D-193 the version = the basename of the stored path, guard
   [A-Za-z0-9._-]+ else no param): ONE home in src/lib/http.ts
   (identityVersion/identityFileUrl/identityCacheControl) + the three byte routes
   answer the two-way Cache-Control (?v matching the row's current basename →
   private, max-age=31536000, immutable — the bytes at that path never change;
   absent/mismatch → today's 1h law; the P1-a-2/S69 never-public law kept; the
   S116 + github_not_configured guards untouched): logo index.ts:1079, avatar
   settings.ts:233, banner index.ts:710 (D-192 the banner joins the family) + every
   identity img site version-stamped (detail-helpers.ts:707 the logo <img> +
   projects/helpers.ts:718 the banner <img> + hib-init.js + settings-page.js the
   avatar sites — the Date.now() cache-busters RETIRED: a fresh URL on every render
   meant a fresh worker→GitHub fetch on EVERY page load; the S171 sync propagates
   the freshly loaded version).
2. THE PROJECT-PAGE FLUSH (D-191, the owner's 27-inch order): project.html's main
   goes shell-flush + pd-shell. THE BUILD'S OWN FIND (the e2e catch, honestly
   recorded): the audit missed the html[data-page-width="standard"] 1366px
   page-width cap — the fresh-context flush arm measured max-inline-size 1366px —
   so misc.css gains the M40/S1 exemption (main.shell.pd-shell, the board's S207
   exemption extended to the project page; this page KEEPS its clamp gutters,
   board-shell's padding:0 shape does not fit). The measured live geometry: main
   starts exactly at the nav rail's gutter (88px @1280) and reaches the far edge,
   maxInline none under the exercised 'standard' default — no grey dead band.
3. THE PROOF: the M40 battery (src/tests/identity-cache-m40.test.ts, 8 arms — the
   grammar + the guard + the two-way law; the version-stamped src + the swap
   changes the src + the odd-basename no-param; the Date.now() grep-pin; the flush
   markup + the exemption bytes in misc.css + both bundles; the carrier ladder) +
   the re-pointed three-way header pins (isolation-fixes:195-198 the logo ·
   avatar.test.ts · sparks-redesign the banner + its versioned src) + the 9
   sw-ladder pins re-pointed v480→v481 with the PREVIOUS: v480 anchor + the
   FN-ALLOWLIST pin re-anchor L777→L779 (the PATCH anon; the banner comment's
   2-line shift, the body untouched) + the NEW e2e flush arm (viewport.spec @1280/
   1920, the 'standard' preference exercised) + verify GREEN ×2 CONSECUTIVE
   (tsc · eslint · vitest 148 files / 1564 tests · prod build · portability ·
   fn-shape · boundaries) + every gate green (cache-bust [hib-init v14 +
   settings-page v22 + misc v25] · css-bundles fresh [both bundles regenerated
   with the exemption] · i18n parity 1913/1913 · escape-lint 243 · bundle-size
   +2.1% · precache +1KB headroom · smoke) + THE E2E FAMILY ×2 CONSECUTIVE
   (viewport + s209-kanban-parity + s207-kanban-frame + rail-panel + fa-locale-guard
   + mobile-nav-active + a11y + m30-delete-button — 59 tests both passes) + the
   probe-user purge (9→1, the standing fixture kept).
4. THE RELEASE: v0.4.1.83 — the feature commit 1290937b (54 files); CI GREEN ×2
   CONSECUTIVE at the pushed head (attempt 1 ALL GREEN + the FULL re-run attempt 2
   ALL GREEN, zero flakes — runs 50890533281 both attempts); the release lane
   green (published 2026-12-21T20:21:44Z, tag fd154b0b); the CD lane green ×2
   (runs 50892748108 + 50894980173 — one per CI completion; dev + prod deployed +
   probed + the zone purge). THE LIVE VERIFICATION at the close: both workers
   {ok:true, db:up, schema 78} probed ×2 (prod hibana.ir + dev
   hibana.aliassadi.workers.dev) + every new carrier byte verified live on BOTH
   (hib-init.js?v=14 the versioned-avatar grammar ×1 · settings-page.js?v=22 ·
   misc.css?v=25 the pd-shell exemption ×1 · sw.js hibana-v481) + the old ?v=
   URLs still answer 200 (hib-init?v=13 + misc?v=24 — the immutable law).
   NOT VERIFIED, recorded honestly: THE LOGO LIVE PROBE through a real session —
   the test account aliassadi@live.com answers 401 invalid_credentials on BOTH
   workers with the block's password (the credential-rotation class the M30/M32/
   M34/M36 sessions recorded; the owner's one open input: the current password, or
   the owner's own eyeball — "does the SportSignal logo load in your plain browser
   at hibana.ir?"). The workers' GITHUB_TOKEN rotation arm did NOT fire (conditional
   on the probe proving the web side broken — it stays unproven either way; the
   desktop root cause is proven and rides S2).

Carriers: hib-init.js v13→v14 (25 pages) + settings-page.js v21→v22 (settings) +
misc.css v24→v25 (21 pages) + board/projects-bundle.css regenerated + sw.js
v480→v481 + package.json 0.4.1.82→0.4.1.83. ZERO migration/schema bytes, ZERO
wire changes (the ?v is a query param the existing routes read). The desktop
consumption half (the re-pin to 1290937b ATOMIC per D-170 + the Go twins +
the serveLogoFile wire arm + the four-way serve law + the v0.1.106-desktop rung
through the merge law) rides the desktop repo's S2 per the spec's slicing.

credentials used, not stored
