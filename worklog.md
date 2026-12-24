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

## Session M40/S1b — the audit-drift hotfix: the parse5 override (2026-12-22)

A one-file supply-chain round, fired by the DESKTOP M40/S2 session's security
lane (run 50937892174): the same npm audit (--omit=dev --audit-level=high)
that answered GREEN on THIS repo's CI at the v0.4.1.83 head (1290937b, runs
50890533281 attempt 1 + attempt 2, 2026-12-21T20:21Z) answered RED four hours
later on the desktop lane at the SAME package.json bytes — the advisory DB
flipped overnight with ZERO repo bytes between (GHSA-wp8c-jm64-5g84, parse5
7.0.0-8.1.0 denial-of-service through incorrect low-surrogate pairing, HIGH;
the chain: fabric@7.4.0 [the latest — nothing to bump] -> jsdom ^26 -> 26.1.0
-> parse5 ^7.2.1 -> 7.3.0). The local reproduction confirmed the finding
deterministic (a fresh npm install --package-lock-only + audit answers 3
high); the M40 round added ZERO vulnerable bytes — the world moved, the tree
did not.

THE FIX — the house OWN overrides pattern (the tar / cross-spawn / ws
precedents — the fourth entry in an existing block, established for exactly
this class): package.json overrides gains parse5 ^8.1.1 (the fixed line;
jsdom@31 own parse5 pin is ^8.1.1 — the same generation jsdom itself ships).
THE RISK, ASSESSED AND RECORDED: the vulnerable path never executes anywhere
in the shipped artifacts — vitest runs environment node (zero jsdom), the
worker never loads jsdom, and the browser canvas pages ride the VENDORED
public/vendor/fabric.min.js (the shim bundle — whose bytes this change does
not touch: the override moves one lock resolution, zero src/ and zero
public/ bytes). THE LADDER: bun install (the lock carries parse5@8.1.1, 2
packages moved) + the audit re-run at the patched package.json — found 0
vulnerabilities, EXIT=0 + bun run verify GREEN x2 CONSECUTIVE (tsc · eslint
· vitest 148 files / 1564 tests · the prod build · portability · fn-shape ·
import-boundaries — EXIT=0 both passes). The version rides the house
pattern: 0.4.1.83 -> 0.4.1.84.

THE RELEASE: v0.4.1.84 (the release lane + the CD lane ride the push; both
workers re-probed at the close). THE DESKTOP SEAM: the M40/S2 round security
lane audits THIS repo package.json at WEB_REF — the desktop re-pin moves to
this head (the island byte-delta vs 1290937b is package.json-only: zero
island files move except web-ref.json + the pin own interpolations).

credentials used, not stored

## Session M41/S1 — the UI / i18n consistency round, the web half: the 22 seeds + the precache find (2026-12-22)

The owner's 22-seed order under the DT-1 twin mandate + the SEVEN gate
answers. The full story: the 22 seeds (F01-F22; F18 CLOSED
not-reproduced at DPR-2 per D-201's law — the dedicated probe spec
stands as the geometry pin; F03 probe-verified CLEAN on the web), the
carrier ladder (23 movers + i18n.js's lazy injector + the regenerated
bundles + sw hibana-v481→v482), verify ×2 (148 files / 1565 tests),
the M41 acceptance spec 14/14, the full e2e family (108 specs / 550
tests), THE PRECACHE FIND (the 2404 KB budget tripped at 2409 → the
re-pin 9ed6a71c [2404→2410, the written reason]), THE RELEASE
v0.4.1.85 (CI ×2 + the release lane + the CD ×2), both workers live
on the v482 generation. THE RECORD: Changelogs row 298 + the desktop
repo's RECON §75.

Credentials used, not stored.

## Session M42/S1 — the eight-seed UI honesty round, the web half: the eight fixes + the plaintext root cause (2026-12-23)

The owner's eight-fix order under the honesty mandate. The full story:
G01 the reserved strip (the cluster moves to the headbar in every view
+ the dash card's acts strip) · G02 the fa seat (THE ROOT CAUSE:
polish-batch's plaintext family on .db-title made the h2 follow the
project name's language — a Latin name seated the switcher ~490px off
the edge; .db-title left the family, #db-title + #sp-title keep it;
measured: 12px @ the /kanban entry, 167px @ the project page, EN
unchanged) · G03 the web row re-probed alive ×2 (zero bytes — the
bridge is S2) · G04 the twin (the settings-section input rule's 100%
width was the culprit; measured twins 107×42 + 93×67) · G05 the
reading direction (noteDir: the note's own first-strong + the locale
fallback; the rendered dir=auto retires) · G06 the collapsed activity
(the data-dash-collapse family + the session-only expansion) · G07
the containing layer (the house card grammar on the row; the four
cards ringless inside) · G08 the minimal kanban (the tints + the
rings retire; the 6px dot + the ink carry the coding). THE LADDER:
verify ×2 (148/1565) + the acceptance spec 9/9 ×2 + the full e2e
family in the 5 chunks (109 specs / 561 tests; the three moved pins:
a11y 49→50, s184-2's layer measure, the dashboard visual re-pin) +
every gate green (precache +1 KB headroom — no re-pin owed). THE
STANDING WITNESS: the logo live probe ran with the owner-supplied
credential and answered 401 on BOTH workers — the rotation class
persists, honestly recorded. THE RELEASE v0.4.1.86 + the CD ×2. THE
RECORD: Changelogs row 299 + the desktop repo's RECON §76 (the S2
half).

Credentials used, not stored.
## Session M43/S1 — the v0.1.109 regression round, the web half: the kanban revert + the rail calendar's transposed term (2026-12-24)

The owner's v0.1.109 acceptance feedback opened M43 (the standing NEXT-SESSION-PROMPT's
own law: the release's regressions are the next round's seeds). This session is the
spec's web half (docs/specs/v109-regressions-m43.md + the audit
docs/audits/2026-12-24-v109-regressions-m43-audit.md, both in the desktop repo;
the ceremony commit 2ad6863 on full-port; D-212…D-218).

1. **H04 THE KANBAN REVERT (D-215)** — the owner's verdict on M42/G08's minimal
   board ("currently it's borderless and ugly… revert to the old kanban look
   (previous version)"): the M41/v0.4.1.85 boxed generation restored VERBATIM —
   project-header.css reverted whole (the per-status colored ring + the 3px
   inline-start lead edge + the pastel head strip + the rounded corners + the
   0.55rem dot + the drag-over edge + the q-arrived accent border), devboard.css's
   three G08 hunks reverted (the /kanban lanes' var(--card) fill + 1px ring + 14px
   radius + the head's corner rounding + the 0.65rem dot) while the G02 fa-seat
   comment stays (the owner's fixed switcher seat is untouched), the .db-frame
   wrapper background stands (never removed — the "wrapp background that contain
   all of them"), the bundles regenerated (board v9 + projects v9). The M42
   acceptance spec's G07/G08 arms re-recorded with the round's intent.
2. **H02 the per-box rings (D-213)** — the «کارهای همهٔ پروژه‌ها» boxes keep their
   OWN boxed rings inside the M42 container layer (G07's ring-retirement retired;
   BOTH of the owner's orders live together: the bg layer behind them + a border
   box on each box).
3. **H03 the meta register (D-214)** — the project-name line drops to the
   72%-muted mix (the "less opacity and brighter" register; the identity-hue dot
   keeps its full strength — it's a background).
4. **H05 the row-direction law (D-216)** — `dir="auto"` moves to the ROW (the
   ov-item anchor + the quadrant-head wrapper): the title + the project-name meta
   follow ONE direction, the heading's own language. The old per-span split
   (measured live with the house VLM: a Latin project name rendered LTR under its
   RTL Persian task title — the owner's "the subheading keeps ltr" report).
5. **H06 THE RAIL CALENDAR'S «22 دی» (D-217)** — nav.js's inlined jalaali jcD2G
   carried a TRANSPOSED gd term (`jcMod(jcDiv(i,153),5)` instead of
   `jcDiv(jcMod(i,153),5)` — every other inlined copy and the vendor carry the
   correct order): toG(1405,10,1) answered Dec 2 instead of Dec 22, the fa grid
   walked 20 days early, and today (Dec 23) landed on cell #22 — the owner's exact
   report, reproduced in isolation before the fix and green after (the clock-pinned
   probe: «۲» under «دی ۱۴۰۵»).

The ladder: bun run verify ×2 CONSECUTIVE + the M43 acceptance spec 5/5 ×2 + the
M42 spec 9/9 ×2 (re-recorded) + the FULL e2e family (the two shards) + every gate
green (cache-bust · i18n parity 1931/1931 · escape-lint 243 · bundle-size ·
precache 2410 holds · css-bundles fresh). THE ONE FAMILY RED honestly diagnosed:
the s120 recording-tile arm failed twice in the first shard run — the baseline
check at the clean HEAD answered the SAME red, and the root was THIS SESSION's
environment (the manual server's HIBANA_SHOTS_DIR ≠ the specs' E2E_SHOTS — the
fixture path contract, the S199 note's own law); re-aligned, the arm is green.

The standing witness: the logo live probe NOT RUN (no fresh test-account
credential supplied this session — the M40 rotation class stands as recorded).

Carriers: misc.css v25→v26 (21) + dashboard.css v44→v45 (20) + project-header.css
v52→v53 (20) + devboard.css v51→v52 (20) + nav.js v46→v47 (18) + board-bundle.css
v8→v9 + projects-bundle.css v8→v9 + sw.js hibana-v483→v484 + package 0.4.1.87.
ZERO migration/schema/wire/dictionary bytes. The desktop consumption half (the
re-pin + H01's Go twin + H05's Go twins + the m11 difftest GREEN ×2 +
v0.1.110-desktop through the merge law) rides the desktop repo's S2.
## Session M44/S1 — the five-seed acceptance round, the web half: the note item menu + the token delete register + the calendar board layer + the total language register + the account column (2026-12-24)

The owner's five-seed order (the v0.4.1.88 acceptance: the notes sidebar's
right-click remove/rename + the '...' delete path; the access tokens'
per-token delete icon; the calendar's container layer + equal boxes +
multi-line text + the muted passed days; the total Farsi/English register;
the account card's aligned column). This record closes the round's web half
— the two commits 00f424df (S1, D-219…D-225) + 15faa4a2 (S1b, THE tL
FOLLOW-UP) = v0.4.1.88 (the spec docs/specs/five-seed-m44.md + the audit
docs/audits/2026-12-24-five-seed-m44-audit.md, both in the desktop repo;
the ceremony commit af37430 on full-port).

1. **I01 THE NOTE ITEM MENU (D-219)** — ONE menu grammar for the sidebar's
   note items: right-click on a list card OR a tree row opens the note's own
   floating menu AT the cursor (Open / Rename… / Move to folder… / Duplicate
   / — / Move to Trash; the trash view answers Restore / Delete forever);
   EVERY card carries a visible ⋯ (data-vault-card-kebab, notes.css's
   quiet-ghost grammar) so the delete path never depends on the mouse
   button; the rename commits IN PLACE through the tree's inline composer
   (box.dataset.noteRename → PATCH {title} → the open editor + the note
   index + the cards refresh); openMenu gains the optional rect override —
   the cursor seat.
2. **I02 THE TOKEN DELETE REGISTER (D-220)** — each grant's REAL token rows
   render under its card (refresh() loads them through the masked
   GET /grants/:id/tokens — the hib_xxxx…xxxx shape + created/last-used
   meta); every ACTIVE row carries the unmistakable TRASH button (title/aria
   localized); the confirm → POST /tokens/:id/revoke — the EXISTING endpoint
   is the delete; the row re-renders muted at 55% with its Revoked badge.
   ZERO wire bytes.
3. **I03 THE CALENDAR BOARD LAYER (D-221)** — calendar.html wraps the month
   head + grid + legend in ONE .cal-board containing surface (the .db-frame
   grammar the owner ordered for the kanban: bg-soft + the hairline ring +
   the house radius); calendar.css: minmax(0,1fr) columns +
   grid-auto-rows:1fr — the measured pre-state: day 1's nowrap holiday
   badge blew its column past the equal 1/7 share ("some of them are
   different sizes"); the badge wraps multi-line, clamped at 3 (the full
   name rides the tooltip); calendar-page.js marks is-past DATE-WISE (any
   cell whose date < today — the leading 28/29/30 AND current-month days
   already gone) and the other-month cells carry the muted box grammar
   (border + quiet surface); today/selected/has-items keep their own looks.
4. **I04 THE LANGUAGE REGISTER (D-222)** — the one-pass FA/EN DOM sweep is
   the instrument: [a] the SADHANA page booted HALF-ENGLISH for an FA
   account (the sweep's biggest find) — its whole static family repaints
   through paintStaticLang (the Quick Add modal's labels/buttons, the
   deadline picker's tabs/foot, the quadrant editor, the archive shell, the
   undo toast's resting fallback, the carousel hint, the header
   aria-labels) + the page follows the GLOBAL hibana:i18n event; [b] the
   FAB stack's aria-labels (5 pages) + the projects/sparks toolbar's
   View/Search/Status/Tag + the notes page's folders/list/editor chrome +
   the settings statics + the gallery Filter + the sparks Loading ideas
   localize through data-i18n-aria-label; [c] the Alpine early-eval class
   (the moveUp/moveDown titles, the reports export titles, the mcp $t
   filter arias, the AI model note) rides the components' i18nTick law;
   [d] hib-init's password-toggle aria re-localizes on hibana:i18n; [e]
   ensureFaDict RETRIES once before the EN fallback + a failed
   /api/auth/me falls back to the LAST-SUCCESSFUL language memo
   (localStorage hibana-lang) — a transient blip no longer flips an FA
   user's whole page English; [f] the dev references retire from the UI
   strings + the bilingual fallbacks go plain; +27 EN+FA dictionary keys,
   parity 1958/1958.
5. **I05 THE ACCOUNT COLUMN (D-223)** — the ROOT measured with CDP's
   CSS.getMatchedStylesForNode: canvas.css:827's .shell.narrow label
   { display: block } beat polish-ui.css's .settings-section label
   { display: grid } on specificity (0,2,1 > 0,1,1) and forced the account
   card's email/password rows into inline label→input flow (the owner's
   sawtooth: four inputs at four offsets, 228-254px content widths); the
   display:block half RETIRES (the margin rhythm stays); polish-ui.css's
   field grammar extends to input[type=email] + input[type=password] — one
   column, one width; the #cat-add-form exemption (M42/G04) untouched.
6. **THE S1b tL FOLLOW-UP (15faa4a2)** — the mcp $t bindings' comma-operator
   prefix REPLACED by the house METHOD idiom: the component gains
   tL(k, f) { void this.i18n; return t(k, f) } — the reactive tick read —
   and the 12 touched bindings (the token rows' delete title/aria +
   created/last-used/revoked labels, the fWho/fDate/fFrom/fTo filter
   arias, the undo-modal + access-editor statics) ride it: a plain $t call
   has NO reactive dep — the rows rendered EN on a cold first boot and
   never re-evaluated once the lazy FA dict landed (the m44 acceptance
   spec's I02 caught it live on a fresh server; reproduced + verified
   fixed on the cold path ×2).

The ladder: bun run verify ×2 CONSECUTIVE + node --check on every touched
JS + every gate green (cache-bust [the injector literals cross-checked] ·
i18n parity 1958/1958 · css-bundles · escape-lint 238 sinks · bundle-size ·
**precache 2422/2424 — the budget re-pinned 2410→2424 with the written M44
reason**) + THE M44 ACCEPTANCE SPEC 6/6 GREEN ×2 (warm + cold) + THE FULL
e2e family in the two shards + the ladder pins in 10 suites moved with the
carriers. THE RELEASE v0.4.1.88: CI + the release lane + the CD ×2 green;
both workers live on sw hibana-v486 (re-probed at the records tail:
{ok:true, db:up, schema_version:78} ×2 on prod + dev).

The standing witness: the logo live probe ran with the owner-supplied
test-account credential at the records tail and answered 401
invalid_credentials on BOTH workers (prod + dev) — the M40
credential-rotation class's NINTH session; the owner's one open input
stays (the current password or the eyeball answer).

Carriers: calendar.css v11→v12 (20p) + polish-batch.css v31→v32 +
polish-ui.css v40→v41 + canvas.css v12→v13 + notes.css v22→v23 + mcp.css
v2→v3 + board-bundle.css v9→v10 (board+sprint) + projects-bundle.css
v9→v10 + calendar-page.js v7→v8 + notes-page.js v25→v26 + sadhana-page.js
v17→v18 + mcp-settings.js v10→v12 (S1 + the S1b byte change) +
hib-init.js v14→v15 (25p) + i18n.js v175→v177 (27p — the lazy
i18n-fa.js?v=117 injector) + i18n-en.js v122→v123 (27p) + i18n-fa.js
v116→v117 (lazy) + settings-page.js v23→v24 + reports-page.js v11→v12 +
sw.js hibana-v484→v486 + package.json 0.4.1.88. ZERO migration/schema/wire
bytes. The desktop consumption half CLOSED at the 92eab34 --no-ff merge +
the v0.1.111-desktop tag (island @ 15faa4a2 / web v0.4.1.88, the tag lane
ALL SIX green, every digest match, /releases/latest answered
2026-12-24T00:15:30Z).

credentials used, not stored

## Session M45/S1 — the three-seed refinement round, the web half: the move-menu lift + the grant delete + the calendar polish (2026-12-24)

The M45 ritual (the audit docs/audits/2026-12-24-three-seed-m45-audit.md + the spec
docs/specs/three-seed-m45.md, both in the desktop repo; the owner's three-seed order
on the M44 generation, D-226…D-231, under the DT-1 twin law; the desktop consumption
half = the next desktop rung [the atomic re-pin to THIS head + the v0.1.112-desktop
release]):

1. THE MOVE-MENU LIFT (D-226, the owner's report "when tried to use arrow icon to
   open up it's menu the menu went below the sidebar and collided"): the compact
   sticky's Move-to… details pop joins the S186 lift law — while open it is a
   body-level portal (position:fixed, body > .dash-note-move-pop) anchored to its
   summary through the shared hibanaMenu.floatPop geometry (clamp + flip); closing
   docks it back; outside-click/scroll/resize/Escape fold it (the Escape closer owns
   the floating-roving seat too — e.target.closest('.dash-note-move') misses a
   body-level button, the acceptance probe's own find); the S180 roving reads the
   floating seat through menu.__movePop.
2. THE GRANT DELETE (D-227, "it needs a delete button for each token created
   completely visible [next to edit access and test]"): the NEW DELETE
   /api/mcp-settings/grants/:id + the deleteGrant service transaction (grant +
   tokens + scope rows + pending + oauth rows; the audit trail outlives it —
   mcp_audit_log.grant_id carries no FK by 0068's own design) + the unconditional
   Delete button on EVERY status card (expired/revoked included — revoke only ever
   showed on active ones) + the tL-reactive confirm/toast + i18n EN+FA.
3. THE CALENDAR REFINEMENT (D-228, the owner's nine-section brief): the dark board
   layer (claude-dark's card==bg-soft made the M44 board flush with the cells — the
   new mix sits a shade between the page bg and the card), the integrated quiet
   switcher (no divider, the selected option a restrained accent-soft fill + the AA
   --link ink), the 22-a pin era RETIRES (flat 12px circles everywhere, legend rides
   the same grammar, many/lots rescale 10/9px), the weekday «تعطیل رسمی»/"Public
   Holiday" label (weekend-exempt by the brief's own rule). Zero functionality
   bytes touched (the switch, the nav, the deep links, the drag dots, the
   composers all preserved).
4. THE LADDER: app.js v227→228 + quicknotes v55→56 + calendar v12→13 + polish-batch
   v32→33 + claude-dark-theme v33→34 + the two bundles v10→11 + calendar-page v8→9
   + mcp-settings v12→13 + the i18n trio (en v123→124, fa v117→118, i18n.js v177→178
   with the lazy i18n-fa.js?v=118 injector) + sw hibana-v486→v487 + package.json
   0.4.1.89 + the 10 ladder-pin suites + the M44-pair pins moved. The precache
   budget re-pinned 2424→2440 KB with the written M45 reason (measured 2424.6 KB).
5. THE LADDER'S OWN FINDS (the probe caught both, both fixed the same session): the
   dock-step race (the toggle listener's in-details querySelector misses the lifted
   pop — Escape stranded the portal; the __movePop-first resolution) + the
   floating-roving Escape gap (the S180 closer matches .dash-note-move only — the
   new closer owns the body-level seat).

THE BATTERY (re-run fresh at the commit session's head — the prior session died
before the commit, every claim re-earned): bun run verify ×2 CONSECUTIVE (tsc +
eslint 0/0 + vitest 148 files / 1566 tests EXIT=0 both passes + the prod build +
portability + fn-shape + import-boundaries) + node --check on every touched file +
check-cache-bust PASS (injector literals cross-checked) + check-i18n-parity PASS
1962/1962 (+4 keys) + check-css-bundles PASS + bundle-size PASS (+2.9%) + the
precache re-pin (2425 raw / 2440 budget, +15 KB headroom) + escape-lint PASS 238
sinks + the M45 acceptance spec (e2e/m45-three-seed.spec.ts: A01 the lift + B01
the delete + C01/C01b the calendar) 4/4 GREEN ×2 + the impacted families
(m44-five-seed + m42-eight-seed + fa-locale-guard: 16 passed; viewport +
m43-v109-regressions + m30-delete-button + m41-s1-ui-i18n: 39 passed, 1 skipped)
GREEN at the head — the FULL e2e family rides the CI lane on the push (the
2-shard matrix, the release chain's own gate). The screenshot family:
docs/assets/m45/ (the isolated /tmp/m45.db probe, port 3117 — never the shared
e2e DB, so no test-data drift rides the pins; the m42/m43 families stay pinned
at their own rounds — the M44 precedent, the h06 dashboard content is e2e-DB
state-dependent and re-records only as noise).

credentials used, not stored


## Session M45/S1b — the CI gate's catch: the lifted-seat roving hole (2026-12-24)

The first push's CI caught a real M45 bug (the gate doing exactly its job): the S180
roving's SECOND arrow press dead-ended once the focus rode the BODY-LEVEL lifted
Move-to… pop — e.target.closest('.dash-note-move') misses a body-level button (the
pop's own seat), the same class the M45/A Escape closer already owned; the first
arrow landed (focus still on the summary, inside the details), the second never
moved (the S180-5 arm's exact assertion, red on both CI shards' retries + reproduced
locally). The S179/S105 arm failed on the same lift's spec drift (it still asserted
the docked position:absolute contract).

1. THE FIX (app.js, the S180 keydown handler): the menu resolution now falls
   through to the lifted seat when the target sits inside the body-level portal —
   the owning <details> resolves through __movePop (Array.find over the open move
   menus). Escape keeps its two-closer cooperation: the S180 branch (now reachable
   from the portal) folds + refocuses the summary, and the M45 body-level closer's
   docked-pop guard steps aside (the pop is home before it runs).
2. THE S179/S105 ARM RE-RECORDED to the lift law: the pop resolves through
   body > .dash-note-move-pop, position:fixed, z >= 30 (the body rule is 60),
   positioned below the trigger, closing DOCKS it home (no body-level orphans) —
   the old position:absolute-at-the-cluster's-foot contract is the superseded
   S179 era, re-recorded with the round's intent (the M43 H02/H04 precedent).
3. THE LADDER: app.js v228→v229 (25 pages) + sw hibana-v487→v488 (the inline
   PREVIOUS chain carrying the S1b story) + the 11 ladder-pin suites moved
   (the 10 + the M36 suite the sweep caught) — the byte-addressed ?v= law.

THE BATTERY (S1b, at the new head): vitest 148 files / 1566 tests EXIT=0 +
node --check (sw.js + app.js) + check-cache-bust PASS + check-i18n-parity PASS
+ check-css-bundles PASS + bundle-size PASS + precache PASS (+15 KB headroom,
2425/2440) + escape-lint PASS 238 sinks + THE TWO CI REDS GREEN (s180-sticky-restore
18/18 incl. the S180-5 roving + the re-recorded S179/S105 arm) + the M45 acceptance
spec 4/4 ×2 + s115-sticky-headbar GREEN. The full family rides the CI lane again on
this push (the same gate that caught it).

credentials used, not stored
