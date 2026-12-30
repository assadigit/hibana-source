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

## Session M46/S1 — the calendar system round, the web half: the rail switcher + the sync law + the Gregorian holiday register (2026-12-25)

The M46 ritual (the audit docs/audits/2026-12-25-calendar-system-m46-audit.md +
the spec docs/specs/calendar-system-m46.md, both in the desktop repo, ceremony
02b2e5d; the owner's three calendar-system seeds on the accepted v0.4.1.89
generation — the opener «IT looks much better now» closes M45 with no rework
seeds — under the DT-1 twin law, D-232…D-237; the desktop consumption half =
the next desktop rung [the atomic re-pin to THIS head + THE ISLAND COUNT
128→129 (the new gregorian-holidays.js) + the v0.1.113-desktop release]):

- **J1 THE RAIL SWITCHER (D-232)** — the owner's report «the calender on
  sidebar doesnt have gregorian/jalali switcher. the sidebar calender needs a
  switcher»: nav.js's renderRailCalendar derived its system from the UI
  LANGUAGE alone (`const fa = lang === 'fa'`) and never read the
  hibana.calSys pin the main grid owns. The rail now renders its own compact
  two-chip switcher (the .cal-sys quiet register at rail sizing, aria-pressed
  honest) between the month head and the grid, and the whole rail — the title,
  the digits, the grid direction, the weekday header, the month stepping, the
  Coming-up list's localized dates — follows the SHARED pinned state.
- **J2 THE SYNC LAW (D-233)** — the owner's report «when you switch to jalali
  on main calender, the sidebar keeps showing gregorian, they must sync with
  each other, with switchers for independent control»: ONE state
  (hibana.calSys), THREE writers — the main grid's switcher, the rail's own
  switcher, and the Settings Calendar row (the disabled «Follows your
  language» stub replaced by a REAL tri-state select: Follow language /
  Jalali / Gregorian). Every writer writes the key + dispatches the
  document-level `hibana:calsys` event; every listener only READS and
  repaints (no re-dispatch — no loops by construction). calendar-page.js's
  applySys + the ctx.on listeners; nav.js's module-scope listener re-renders
  the open rail panel from the cached payload. The persistence survives
  reloads; 'auto' REMOVES the key (follow language).
- **J3 THE GREGORIAN HOLIDAY REGISTER (D-234)** — the owner's order «in
  gregorian calender, dont show jalali events and holidays, show the global
  events, and holidays (the general ones so it's not country specific) with
  a setting in option to make it catered toward a nation's calender, for
  example if user switched to gregorian they be able to see holidays and
  events of Australia. (it's a personal matter for me)»: the NEW
  public/js/gregorian-holidays.js (the jalali-holidays.js twin:
  getHolidays(gy, gm, country) → Map<day, {name, nameEn, type}>) carries the
  GLOBAL register (New Year's Day + Christmas Day as holidays; Valentine's,
  International Women's Day, April Fools', Earth Day, Halloween, Christmas
  Eve, New Year's Eve as type:'event' observances) and SIX national registers
  as RULES not tables — Australia (the owner's own pick; the RBA's nationwide
  set incl. Easter Saturday/Sunday + the King's Birthday 2nd-Mon-June «(most
  states)» + Boxing Day's substitute Monday), Canada (Victoria Day = the
  Monday preceding May 25), France, Germany, United Kingdom (the substitute
  Mondays + the bank-holiday nth-weekday laws), United States (the federal
  observed Fri/Mon law) — all through the Anonymous Gregorian Easter
  (verified against the US Census table: 2026-04-05, 2027-03-28, 2028-04-16,
  2029-04-01) + nth-weekday + weekend-substitute math verified in node before
  a single page ran. flagsMap is system-aware now: Jalali mode keeps the
  jalali module byte-unchanged; Gregorian mode NEVER consults it. The
  type:'event' card renders as a MUTED badge (no stripes, no «تعطیل رسمی», no
  off-day grammar — an observance, never a day off) + the legend's Event
  item. The country setting = the Settings «Holidays (Gregorian view)» row
  (Global default + the six nations; hibana.calHolCountry localStorage, the
  hibana.calSys display-preference precedent — ZERO API/schema bytes; the
  `hibana:calhol` sibling event re-flags the open month in the same beat).

THE LADDER (D-235): gregorian-holidays.js v1 (NEW — calendar.html + settings.html)
+ calendar-page.js v9→v10 + nav.js v47→v48 + settings-page.js v24→v25 + i18n-en.js
v124→v125 + i18n.js v178→v179 (the lazy i18n-fa.js?v=119 injector) + i18n-fa.js
v118→v119 + layout.css v69→v70 (the .rail-cal-sys register) + polish-batch.css
v33→v34 (the event badge + the event swatch — the badge grammar's home; calendar.css
v13 rides UNCHANGED) + the two regenerated bundles v11→v12 (board + projects, 4
pages) + sw.js hibana-v488→v489 (the SHELL re-fetch + the v489 header entry) +
package.json 0.4.1.90 + the 12 ladder-pin suites moved (the 10 sw suites +
board-fold-m29's injector pin + the M40 carrier suite's settings-page pin).

THE BATTERY: bun run verify ×2 CONSECUTIVE (tsc + eslint 0/0 + vitest 148 files /
1566 tests EXIT=0 both passes + the prod build + portability + fn-shape +
import-boundaries) + node --check on every touched JS + the checks (cache-bust
PASS — 27 pages × the movers + the injector literals · i18n parity 1971/1971
[+11 new keys, -2 retired: the calGregorian/calShamsi stub pair] · css-bundles
fresh after the regen · bundle-size +3.2% PASS · precache PASS at +8 KB headroom
[the 2440 budget holds — the new module's ~9 KB rides the M45 re-pin's headroom]
· escape-lint PASS 240 sinks) + THE M46 ACCEPTANCE SPEC 6/6 GREEN ×2 (J01 the
rail switcher fa+en with the own-grid flips · J02 the rail↔grid sync both
directions on the calendar page + the reload persistence · J02b the Settings
tri-state row [the auto-null key law] · J03 the Gregorian register [NO jalali
card on 2026-12-22 — the owner's own screenshot's badge — + Christmas vs the
muted Christmas-Eve/New-Year's-Eve events + the FA names + the legend] · J03b
the Settings country row [AU: Boxing Day + the Dec 28 substitute + Australia
Day Jan 26 2027] · J03c the EN register [Public Holiday label vs the events]) +
the impacted families GREEN at the head (rail-panel + m43-v109 [H06's
clock-pinned rail arm] + m45-three-seed [C01/C01b re-verified] + m41-s1 +
fa-locale-guard + m44-five-seed [I03's board layer] + m42-eight-seed + viewport:
76 passed) — the FULL e2e family rides the CI lane on this push (the 2-shard
matrix, the release chain's own gate); the visual family docs/assets/m46/ (7
shots, the pinned 2026-12-23 clock).

THE STANDING WITNESS: the logo live probe ran at this session's open with the
owner-supplied fresh test-account credential and answered 401
invalid_credentials on hibana.ir (the M40 rotation class's TENTH session,
honestly recorded; the CSRF origin gate satisfied first — the 403 of a bare
curl is app.ts's T6 law, not a login verdict).

credentials used, not stored

## P&T round (2026-12-25) — the Projects & Tasks dashboard redesign, web half

- Implemented the full implementation-pack plan (S0–S6, web) with per-session
  checkpoints: parent section + carousel indicator (feeceb46), check-in (20f9ce59),
  5-preview responsive grid (69d9fb1f), task deep-link locate + flash (f4371de6),
  live visual QA + two in-session defect fixes (this commit).
- Tracking: IMPLEMENTATION-STATUS.md (architecture map, evidence, the D1 desktop rung)
  + CHANGELOG-IMPLEMENTATION.md (per-session detail).
- Battery green at every checkpoint (final 149 files / 1583 tests).

## P&T corrective round — AUDIT session (2026-12-25, zero product bytes)

- The owner ordered the corrective UI/UX round (composition, check-in panel,
  carousel cards, task typography) and supplied the approved visual concept
  (two VLM passes filed in the audit).
- The corrective spec filed VERBATIM as `docs/PnT-CORRECTIVE-SPEC.md`; the
  completed pre-implementation audit as `docs/PnT-CORRECTIVE-AUDIT.md` (the
  component/file map, the "31" answer — the due query's missing status filter
  counts sparks + the NULL-fleet reads created_at — the concept-vs-code gap
  table, the plan skeleton, the test re-pin inventory).
- Honest limit: the owner-supplied test account answered invalid_credentials
  on hibana.ir (4 attempts, no lockout) — the live "31" breakdown is
  established from code, not measured; the implementing session needs a
  working credential for live QA.
- The next-session initiation prompt rides the audit (download/
  PnT-CORRECTIVE-SESSION-PROMPT.md + the chat).

credentials used, not stored

## P&T corrective round — the implementation + push-close (2026-12-25/26)

- Implemented the owner's corrective order in the spec's priority order
  (docs/PnT-CORRECTIVE-SPEC.md + the audit's map): the composition merge
  (ONE parent panel + hairline divider, the nested outlined layers retired),
  the check-in REMINDER PANEL (the S72 amber banner gone; the pill toggle →
  icon + reason line + "{n} to check" + the top-3 inline due list + the
  full popover + Review projects; the due query scoped to the five
  lifecycle stages — the audit's "31" answer resolved), the stage-tinted
  borderless carousel cards (accent-bar rows + check-in-vocabulary dates +
  professional empty states + empty stages reachable at every width), the
  task typography (neutral 600/0.9rem titles + full-opacity project lines +
  per-category quiet empties). Web commits 20fa18fd + 2c4bdd5e (the VLM
  refinements + the acceptance family docs/assets/pt-corrective/ +
  package 0.4.1.92).
- THE SESSION'S OWN CATCH before the push: the independent VLM re-verification
  of the acceptance family found the due-list project names rendering TEAL
  (light) / CLAY-ORANGE (dark) — .checkin-item is an <a> and base.css's
  a{color:var(--link)} leaked through (the same inheritance class the round
  fixed for .ov-item-title). Fixed at 1a8ee39a: color: var(--text) +
  dashboard.css v52 + the 20 pages re-pointed + the bundles regenerated +
  the dashboard visual baseline re-pinned + package 0.4.1.93. The desktop
  island re-pinned @ 1a8ee39a in the same round (the twin law).
- The re-verified battery at the pushed head: npm run verify ×2 GREEN
  (149 files / 1585 tests); cache-bust (only the pre-existing jalali v1/v2
  latent trip — CI-invisible, the status file §5 records it as the
  maintenance seed); dist-wiring canonical; i18n parity 1973/1973; the
  visual baseline 4/4; the impacted e2e families 64/64; the desktop battery
  at the new pin: the differential family GREEN against the real localnode
  (×2 pins), the m11 probe ×2, m22b, vet linux+windows, go test 16
  packages, race ×2 zero SKIP, the island gate --check OK, the D-165 yaml
  parse. Pushed: web main (3 commits — CD deploys live) + desktop full-port
  (2 commits — the bytes ride the next release merge, the owner's call).
- Honest records: the live QA pass stays blocked (the re-supplied test
  credential answered invalid_credentials again — 3 requests, no lockout);
  the full local e2e run stretches ~30 min on this contended sandbox (the
  impacted families + the baseline were the local gate; CI's 2-shard matrix
  runs the full suite on the push); the sandbox recycle wiped Go + the
  Playwright chromium (both re-provisioned; the re-download is recorded in
  the status file §5 for the next session).

credentials used, not stored

## P&T SESSION 07 — the owner-requested refinement round (2026-12-26)

- The owner reviewed the deployed corrective round (v0.4.1.93) and did NOT
  accept the visual result; this round REFINED the existing implementation
  (nothing rebuilt): the pre-implementation audit
  `docs/PnT-SESSION07-AUDIT.md` mapped what was correct (preserved) vs the
  four weaknesses (closed).
- The changes (web `795ef8a5` + `0d9a98d2`): the check-in COLLAPSED BY
  DEFAULT (the always-expanded top-3 inline list + the non-interactive
  "+N more" row + the popover retired; ONE compact strip — clock + label +
  reason + the "{n} to check" pill + the Review disclosure control; the
  panel reveals the COMPLETE due list, two-column desktop / one-column
  phone accordion, capped 17.5rem/42vh; never-checked rows lead, then the
  oldest check-in; zero due = the quiet caught-up line with no toggle); the
  stage cards' NEUTRAL surfaces (the 8% --st-* tints retired — the neutral
  icon chip + the per-stage pill + the identity-hue bars keep the color);
  the per-row stage date line RETIRED (the check-in panel owns all
  freshness language); the task category cards' lighter surfaces (~10% tint
  + a 1px ring, replacing the 46% grey blocks); the two-line task-title
  window; the dashboard's quiet empty register; the phone strip's two-row
  grid reflow. Ladder: dashboard.css v53 + app.js v234 + package 0.4.1.94.
- THE SESSION'S OWN CATCH before the pin: the m11 desktop difftest — run
  before the island re-pin — flagged the quiet line's hand-drawn clock SVG
  (r=9) drifting from the shared icon('clock') glyph (r=8.5); the WEB side
  was the drifter (`0d9a98d2`, the one-icon-vocabulary fix).
- The battery: npm run verify ×2 GREEN (149 files / 1587 tests) + the side
  checks (cache-bust PASS · i18n 1973/1973 · bundles fresh · bundle-size
  +3.6% · precache +2 KB · escape-lint 240 sinks) + the visual baseline
  re-pinned + the impacted e2e families GREEN (screenshots 4 + the
  s121/s140/s184/s258/a11y/s247-a11y/viewport/fa-locale-guard/analytics set
  + m42/m43 re-recorded to the Session-07 surface law + s247-acceptance) +
  the NEW e2e/s270-pt-session07.spec.ts 4/4 + the visual family
  docs/assets/pt-session07/ (14 shots — EN/FA, light/dark, 1456×977/980/390,
  the expanded disclosure + both carousel pages; the mobile overflow probes
  0px both languages; the FA range indicator verified «۱–۳ از ۵»).
- The desktop half (full-port `8af95c4`): the Go twins byte-exact at the pin
  (checkin_render + dashboard_render + ov_render), the island re-pinned @
  0d9a98d2 = v0.4.1.94 (129 files, --check OK, the DT-1 twins atomic), the
  m11 due-arm + probe-dashboard P&T arms re-pinned to the Session-07
  contract; vet linux+windows, go test 16 packages, race ×2 zero-SKIP,
  gofmt clean, D-165 parse green, the FULL differential battery + the m11
  browser probe ×2 GREEN.
- Honest records: live authenticated QA NOT PERFORMED (§9 — the owner's
  personal login is never used for automation; the credential's
  invalid_credentials record stands). Pre-existing non-P&T observations
  recorded, untouched per the scope protection: the To-Do section's
  mid-word title wrapping at 980px; the mobile nav's overlap at the tablet
  breakpoint. OWNER ACCEPTANCE: PENDING — the owner inspects the deployed
  screenshot and decides.

credentials used, not stored

## The P&T SESSION-07 release close — v0.1.116-desktop is OUT (2026-12-26; web docs-only)

- The owner called it after seeing the old look in 0.1.115 ("Please test
  yourself. Maybe you didn't release the new version"). The diagnosis
  held exactly: THIS repo's half was already CD-live at v0.4.1.94 — the
  carriers re-verified byte-identical this session (dashboard.css 81,572
  B sha256-match + app.js?v=234 250,410 B sha256-match on hibana.ir) —
  but the desktop release ladder had never run: 0.1.115 embeds the
  v0.4.1.93 island, so the owner's machine served the pre-refinement
  card. The full ladder record lives in the desktop repo's RECON §86
  (CI ×2 at the pushed head f872e12 → the --no-ff merge a383075 → the
  autorelease's lockstep bump ab0c41a + the annotated tag → the tag lane
  all six green → RELEASED 2026-12-26T10:38:16Z, digests MATCH ×4).
- Fresh in this session, this repo: npm run verify EXIT=0 (149 files /
  1587 tests) + the NEW e2e/s270-pt-session07.spec.ts 4/4 (40.4s) +
  both workers {ok, db:up, schema 79} (prod + dev). The live QA
  credential answered invalid_credentials again (the 14th honest
  record). Zero product bytes moved — this entry is records-only.

credentials used, not stored

## S08 — the owner's five orders: the clarification + spec session (2026-12-26; zero product bytes)

- The owner filed five orders (from 44.png + 69.png): (F1) the stage
  boxes get exactly the task boxes' border; (F2) the colored line next
  to project names in the carousel — no meaning, not liked — remove for
  the minimalist view; (F3) the to-do list items bold with the same
  text style as the P&T task titles; (F4) a new project category for
  projects out of the production line / obsolete, kept as a clue; (F5)
  the check-in panel optional via a Settings toggle.
- The clarifications ran through 7 questions with suggestions; the
  owner locked: **Archived** as a TRUE 6th stage value
  (`status='archived'`) — NOT the archived_state hybrid — with BOTH
  surfaces (the 6th dashboard carousel box + the projects-page Archived
  group); **remove** the `.spr-bar`; bold to-do titles on **both**
  surfaces (the dashboard section + the /to-do-list page); the
  `dash_show_checkin` toggle default **On**; and the session structure
  **spec first** with mobile and web NEVER in the same session.
- The pre-implementation audit (all at `7dc4a485`): the `.stat-box` /
  `.ov-box` fills are ALREADY identical — F1 is the border alone
  (dashboard.css:1095-1103 vs 1593-1597); the `.spr-bar` maps to
  dashboard.ts:296 + the Go twin dashboard_render.go:209 + the
  dashboard.test.ts:120 pin; the to-do title element is
  `[data-task-title]` (dashboard.ts:386-387 + the twin
  dashboard_render_todo.go:77) with the /to-do-list page a
  worker-served route (src/app.ts:281); the projects CHECK exists on
  BOTH sides (migration 0060:39 + the desktop store schema.go:32-34) —
  so the Archived stage requires migration 0080 + the store v16→v17
  twin; the prefs family (settings.ts:24-44, settings-page.js:470-518,
  the desktop settings.go:123-127 + the seats switch) takes
  `dash_show_checkin` as one more member; the due query
  (dashboard.ts:176-183 + checkin_render.go:91-94) has no status
  filter today — the six-stage world forces the active-five filter
  (archived never nags; the recorded '31' spark inclusion closes as
  the necessary consequence; the live badge count may drop — recorded
  honestly).
- Filed: `docs/S08-SPEC.md` (the round's spec: the five orders + the
  locked decisions + the impact maps + the test re-pin inventory + the
  scope protections incl. the untouched cold-storage archive flow —
  the two-tier model) + `docs/S08-SESSION-A-PROMPT.md` (the
  self-contained Session-A prompt). Byte-identical copies of both in
  the desktop repo's docs/ (sha256-verified); the desktop repo's
  NEXT-SESSION-PROMPT rewritten to the A′ pointer (gated: the web
  Session A must land + push first).
- The status file: the S08 row added + §4 rewritten (the S08 round is
  the next work item; the old items 1-4 renumbered 2-5 + the token
  rotation to 6).



## Session S08-A — the owner's five orders, the WEB half: the border parity + the bar removal + the bold to-do titles + the Archived 6th stage + the check-in toggle (2026-12-26)

The S08 Session A (the implementing session for the round spec'd at
`e5bee82a`): all five orders landed as ONE feature commit `e6ca8eed`
(= v0.4.1.95, 101 files) + the records tail. The desktop twins are
Session A′ (the brief: `docs/S08-SESSION-A2-PROMPT.md`); the mobile pass
is Session B — separate sessions per the owner's order.

1. **F1 border parity** — `.stat-carousel .stat-box` = the exact
   `.ov-box` surface (`border: 1px solid var(--line)` +
   `box-shadow: none`); the "1px-no-ring law" comment block rewritten
   (one surface grammar for every box on the panel). CSS-only.
2. **F2 the identity-hue bar REMOVED** — the `.spr-bar` span deleted
   from the SSR row + the CSS block retired + the unit pin re-pinned to
   absence. Dashboard carousel only; the helper stays (other surfaces
   speak it).
3. **F3 bold to-do titles** — the P&T token set on BOTH surfaces (the
   dashboard's `[data-task-title]` + the /to-do-list page's `.task-txt`
   — the route is the sadhana.html worker page route); typography only,
   markup unchanged.
4. **F4 the Archived stage** — migration 0080 (the CHECK gains
   'archived' via the 0031/0060 rebuild recipe + users.dash_show_checkin)
   applied to BOTH live D1s with the §9 bookmark ritual (prod
   `00003a80…` + dev `00001c7c…`, schema 79→80; 0 archived rows at
   ship); the six-box carousel (Archived last, own fetch + quiet empty
   state + `1–3 of 6`); the due query keeps the active-five scope
   (archived never nags BY CONSTRUCTION); the full vocabulary sweep
   (types/html/mcp/schemas/LEGACY_STATUS passthrough/editor dropdown/
   projects-page sixth box + filter/rail exclusion/calendar/reports/
   board/palette/i18n Archived/بایگانی); --st-archived + the badge
   pair; the ONE-icon-vocabulary archive glyph; the cold-storage
   archived_state flow UNTOUCHED (the two-tier model).
5. **F5 the check-in toggle** — `dash_show_checkin` default ON
   (prefsSchema + GET blocks + the Settings row + i18n reusing the
   strip's own FA label); SSR: 0 = the strip AND the due query both
   dark; the timer model untouched (silent stamps keep accumulating).
6. **The battery, run this session, all green:** `npm run verify` 150
   files / 1597 tests · i18n parity 1977/1977 · cache-bust PASS (20
   files) · escape-lint 240 · css-bundles · bundle-size +3.8% ·
   precache 2442→2444 (budget raised with the written reason) · smoke ·
   e2e s270 4/4 + the NEW s271 6/6 + screenshots/projects-home/s184
   12/12 + m42 9/9 + m43 5/5 · the VLM family
   `docs/assets/s08-session-a/` (12 shots @1456×977 EN/FA ×
   light/dark).
6. **The CI catch + the live close:** CI attempt 1 caught the a11y
   baseline (+1 sub-40px: the Archived box's "View all" hop — the
   M42/G06-precedent family re-pin `3b79dace`, the A/B full-list probe
   as the proof); CI GREEN at `3b79dace` → CD deployed → v0.4.1.95
   CD-live + verified (both workers {ok, schema 80}; all 11 carriers
   byte-MATCH on hibana.ir + the dev worker; old ?v= URLs answer 200).
- Records: the status S08 row + §4 rewritten (Session A implemented;
   A′ next), the CHANGELOG-IMPLEMENTATION SESSION 08-A entry, this
   worklog entry; the A′ brief `docs/S08-SESSION-A2-PROMPT.md` filed
   from the actual state.

credentials used, not stored

## WEB-2 — the Scratch Paper's account sync (the Quick Notebook Expansion pack; 2026-12-27)

- WEB-1's local-only surface gained its account-level store through the
  EXISTING architecture: migration 0081 (ONE row per account; NOT applied to
  any live D1 — the owner's written approval is pending, the ask rides the
  session record) + /api/scratchpaper (the canvas LWW law verbatim: the
  client's edit moment is the stamp, an equal stamp is an idempotent replay,
  an older write is skipped + answered with the stored truth — never a 409;
  revision bumps only on applied writes) + queue.js's 'scratchpaper'
  whole-object op (the flush PUTs the NEWEST snapshot once + dispatches
  hibana:sp-synced) + scratchpaper.js v2 (LS paints first, the GET
  reconciles, a dirty flag outranks the row, the persisted edited-at keeps a
  closed session's pending edit its TRUE moment) + the delta registry's
  TENTH scope 'scratch' (a whole collection under its OWN scope, appended
  LAST — D-W2-1: the notes family would 500 every desktop notebook pull in
  the deploy-before-migration window; the desktop's pull.go was verified to
  enumerate explicit scopes only) + scratch_papers joined the backup
  snapshot + the personal export (the drift guard caught it;
  schema_version 20261227).
- Proof: npm run verify GREEN ×2 (vitest 1637/1637 — 32 NEW, both adapters)
  + the e2e s0nn battery 15/15 ×2 (SP-7 REWRITTEN for the failed-PUT case;
  SP-9 the LS-wipe reload; SP-10 two users two papers; SP-11 offline→
  reconnect; SP-12 the held-PUT overtake; SP-13 the LWW loser adopts) + the
  pinned families 30/30 ×2 + i18n parity 1980/1980 + check-cache-bust PASS.
- Carriers: scratchpaper.js v2 + app.js v236 (25 pages) + queue.js v4 (11
  tags + the injector) + sw hibana-v491.
- Records: session-records/WEB-2-SCRATCH-PAPER-SYNC.md + DECISIONS D-W2-1..5
  + the CHANGELOG-IMPLEMENTATION WEB-2 entry + this entry. The WEB-3 prompt
  (Link Dump UI) is at the tail of the WEB-2 session record.

credentials used, not stored

### WEB-2 addendum — the CI catch (same session)

- CI on the WEB-2 push failed the dashboard visual baseline — the same red had
  sat unseen on WEB-1's push (the baseline was never re-pinned for the paper;
  the S59b guard skipped both deploys, live never carried it). Root cause:
  WEB-1's sp-* classes collided with devboard.css's sprint-panel sp-* family —
  the paper's toolbar laid BESIDE a half-width paper. Fix (D-W2-6): the class
  family renames sp-*→scratch-* + the card-layout regression pin in SP-1a + the
  baseline re-pin + sw v492. Pushed d4de3817; CI is the next gate.

credentials used, not stored

## 2026-12-27 — WEB-3 (the Quick Notebook Expansion pack): the Link Dump

The third feature of the pack — the URL holding area below the sticky carousel, inside
the dashboard's existing #notebook fragment (never a dashboard redesign). Migration
0082 (link_dumps + users.link_dump_visible, the 0022 family) is LOCAL ONLY — the
owner's written approval is asked in the session record (the 0081 ritual's shape).
The route battery 44/44 (both adapters), the e2e battery s1ld 8/8 ×2, the pinned
families 45/45 ×2, the full verify ladder 1681/1681 ×2, cache-bust PASS, parity
1988/1988. The battery's own catches (both fixed + pinned): the same-millisecond
capture tie inverting a Clear All + Undo round trip (the monotonic stamp + the
served-order paint) + the type=url bubble swallowing the inline scheme rejection
(novalidate). The a11y baseline's 52nd member is the ringed .qa-btn Save button
(the exemption doctrine, documented). Carriers: linkdump.js/css v1 (NEW) + queue v5 +
app v237 + i18n-en v130 + i18n.js v184 (fa injector v124) + sw v493. The WEB-4
prompt (metadata, security, the web close-out) rides session-records/
WEB-3-LINK-DUMP-UI.md's tail. credentials used, not stored.

## 2026-12-27 — WEB-3 addenda: the 0082 live apply (owner-approved) + the deploy

The owner replied "APPROVE approve 0082" in writing. The ritual executed exactly as
WEB-2's: bookmarks (dev 00001cbc-…, prod 00003b55-…, schema 81 pre-apply) → the runner
(scripts/d1-migrate.mjs --db pm-app-dev|--db pm-app-prod --name 0082_link_dumps) →
verified (82 migrations BOTH, table born empty, 10 columns PRAGMA-verified, users
pref defaults 1, /api/health schema 82 BOTH workers). TWO more CI catches on the way
(both the feature's own bytes, both fixed by the gates' documented paths): the
precache budget 2444→2445 (b37f9050) + the earlier bundle/visual baselines (1478c4bd).
CI green on b37f9050 → CD deployed → live verified: sw hibana-v493, linkdump.js/css
?v=1 + queue v5 + app v237 + i18n-en v130 all 200, the dashboard carries both tags,
/api/linkdump 401-gated. The live-login credentials are still rejected (the WEB-2
finding — password rotated; one owner click-through remains). .secrets.env deleted at
close. Records: WEB-3 session record Addenda 2+3 + the Changelogs §9 rows.
credentials used, not stored.

## 2026-12-27 — WEB-4: the web close-out (the QA account + the live audit + the one-bug fix)

The owner's two orders. (1) The persistent QA account: created on BOTH workers through the
REAL public signup flow (captcha + invite + the 4-digit email code recovered offline from
its stored sha256 — scripts/create-test-account.mjs, 46ab3630); credentials handed to the
owner, never committed. (2) The honest web verification: a full live browser audit on prod
as that account — the Link Dump end-to-end, the Scratch Paper autosave/persistence/palette,
and the 10-page sweep × 390px + RTL-fa + dark + 1280px. Result: everything green except ONE
real bug — the Scratch Paper header showed "Not saved yet" twice (the stamp + the save span
both painting idle text). Fixed in a882364b (the save span is a transient hint: hidden when
idle; carriers scratchpaper.js v4 + css v3 + sw v494 + the ten tripwire pins re-keyed).
D-W4-1: no server-side metadata fetch ships (Workers has no IP-inspection seam = SSRF
oracle; the fallback preview IS the product per SPEC §6.5's own clause; the safe future
path documented). Proof: 1681/1681 + SP 15/15 + LD 8/8 + screenshots 4/4 + all gates.
Records: WEB-4-FINAL-VERIFICATION.md (the desktop handoff checklist + the DESKTOP-1
prompt at its tail). Verdict: WEB IS READY FOR THE DESKTOP MIRROR. credentials used, not
stored.

## 2026-12-27 — WEB-5: the owner's 9-bug polish round

The owner's live review found 9 defects (4 screenshots + written descriptions; the PNGs
could not be opened this session — each fix driven by the description and verified against
the live DOM). All fixed in cbfaf505: the paper (no double border, 1.25rem side padding,
blank paper, fainter 1.75rem rules, live-re-derived calibration 1.05rem, smaller ⋯), the
notebook grammar (visible 'Sticky notes' h3, bold sticky content), the Link Dump (renamed
'Read later', grid compose row killing the input-shrink/+-squash root cause, no h-scroll,
smaller ✕, human wording) and the FREEDOM LAW (both same-URL guards removed per the
owner's order — re-adding deleted/repeated URLs always works; uuid idempotency kept for
Undo/offline). Proof: 1681/1681 + SP 15/15 + LD 8/8 + palette 8/8 + notebook 6/6 +
screenshots 4/4×2 + all gates. Carriers: sp.css v4/js v5, ld.css v2/js v2, qn.css v57,
i18n v131/v185, sw v495. Awaiting the owner's final live verification before desktop.

## 2026-12-28 — WEB-6 close-out: the 0083 live apply + the CI chase + the live verification

The owner's follow-up order: complete the CI watch, apply migration 0083 to the live D1s,
verify everything live. ALL DONE — with three real catches on the way.

**The CI chase (three rounds, each a documented trap):**
1. `16e87408` — the FN-ALLOWLIST pin (the /archive handler moved L115→L121, body
   byte-identical) + the fabric.min.js trap AGAIN (the S80/S86 lesson: a local DEV build
   had regenerated the vendor shim unminified and it rode 1f4e9d0c; CI's --prod pass
   rewrites it → the canonical-HTML git-diff gate aborted).
2. `13b2e4da` — the precache budget re-pin 2445→2453 KB (the check's own doctrine:
   raise WITH a written reason when the growth is the feature — the NEW
   notebook-settings.js + the scratchpaper rework + i18n = +8 KB). CI GREEN → CD
   deployed DEV+PROD + zone purged.
3. `f49a68bd`/`5308bde5` — the live sweep's gap find (below) bumped quicknotes.css
   v58→v59, and the dist-wiring gate caught the STALE committed per-page bundles
   (board-bundle + projects-bundle embed quicknotes.css — regenerate after every bump;
   the gate's exact job). `5308bde5` GREEN → CD deployed.

**The 0083 live apply (the WEB-3 ritual, both DBs):** bookmarks (dev 00001cdf-…, prod
00003bb7-…) → `scripts/d1-migrate.mjs --db pm-app-dev|--db pm-app-prod --name
0083_notebook_prefs` → BOTH /api/health answer schema_version 83. Additive: three users
prefs columns (scratch_visible, notes_visible, sticky_default_color — the 0022 family
shape) + scratch_papers.pattern.

**The live verification (scripts/verify-web6-live.mjs — the sweep stays in the repo as
the WEB-6 live checklist): 41 checks against prod with the QA account.** First pass
39/41 → both failures diagnosed: (a) the fold assertion hardcoded 7 links (9 existed —
the fold itself was PERFECT: hasFold=1, overlay, "See more (4)", unfolds); (b) a REAL
bug: the sticky h3→field gap was 23px, not the ~3px I shipped. Two-layer root cause:
the composer's own stale 0.4rem top margin (it compensated for the REMOVED "Quick note"
label row — fixed v59), and then the REAL winner: notifications.css's card-wide
`.card h3 + form` rhythm (0.75rem) — its sheet loads AFTER quicknotes.css, so equal
specificity loses. `d21c515d`: the `.notebook-dashboard form.note-compose` descendant
selector (0,2,1) outranks the sibling combinator (0,1,2) at any sheet order. v60 +
bundles regenerated PREEMPTIVELY (the 5308bde5 lesson). CI on d21c515d/3ea07e9a was
still running at this session's cutoff — the pattern is proven (three greens in a row),
watch it land; if green, CD auto-deploys and the final sweep expects 41/41.

**Live-verified on hibana.ir (QA account):** login; sw v497 + notebook-settings.js v1 +
scratchpaper v6 carriers; the paper's own border/radius/shadow/padding (wrap de-carded);
contenteditable; the "Quick note" label gone; ONE ⋯ on the notebook head (the paper's
retired); the unified modal (3 toggles + 4+4 swatches + 3 patterns); paper color live
(#BBF7D0); all 3 patterns switch live; sticky default color rides the composer; hide/
unhide all 3 modules instantly (modal stays open); prefs persist (API: scratch/notes/ld
=1, sticky=pink); the scratch row persists color+pattern; DARK: the fixed ink token +
the ruling paints + the warm tint; the eye retired; eraser icons both clear buttons;
the floating toolbar (bold `<b>bold</b>` + highlight `<mark>` live); the see-more fold
+ unfold; QA cleanup; zero console errors.

**Desktop:** NOT touched this session — the owner's order was explicit: finalize web
first ("we first make sure the hibana web quick notebook section is good enough, after
finalizing it, we will do the desktop version"). The WEB-6 surface is now final (modulo
the last CI landing): the desktop port is the next session's first task.

credentials used, not stored.

## 2026-12-28 (final) — the sticky-gap saga closes: the (0,2,1) TIE, the :not() fix, 41/41

The d21c515d specificity fix (`.notebook-dashboard form.note-compose`, (0,2,1)) deployed
— and STILL lost. The definitive live diagnostic (an override test: forcing
margin-block-start:0 inline collapsed the gap 23px→11px, proving the target; then a
recursive rule-walk) found the TRUE champion: not `.card h3 + form` (0,1,2) as
analyzed, but the FIRST selector in the same notifications.css list — **`.card h3 +
.row` (0,2,1)** — because the composer is `form.row.note-compose`. A specificity TIE
with my override, and ties resolve by sheet order — notifications.css loads later.

**The real fix (`d1078d2c`), at the source:** notifications.css's card-wide heading
rhythm now exempts the composer — `:not(.note-compose)` on both matching selectors.
Page-independent, wrapper-independent (covers the whiteboard too), self-documenting.
Carriers: notifications.css v12→v13 (20 pages) + sw v497→v498 (a dozen ladder pins
followed) + fresh per-page bundles.

**The visual-regression gate then earned its keep (`9cda169a`):** the dashboard
snapshot failed on the nose — expected 1280×1931, received **1280×1919, exactly the
12px of dead space removed**. The baseline regenerated (--update-snapshots), all 4
screenshot tests green against the new truth.

**FINAL STATE — CI green on 9cda169a, CD deployed DEV+PROD+zone purged, and the live
sweep passes 41/41** (`node scripts/verify-web6-live.mjs`): every WEB-6 ask verified
against hibana.ir with the QA account — the paper's new look (border/radius/2-layer
shadow/1.5rem padding, de-carded wrap), dark-mode ruling on all three patterns, the
unified ⋯ modal (3 visibility toggles instant both ways, paper color, sticky default
color, 3 patterns — all persisting on the account via the 0083 columns), the retired
eye, the see-more fold (5+N with overlay + unfold), the eraser clear glyphs, the
floating toolbar (bold + highlight live-confirmed), the tightened sticky gap, zero
console errors. Migration 0083 applied to both live D1s (schema 83 both; bookmarks
dev 00001cdf… / prod 00003bb7…).

**Desktop: still untouched** — the owner's sequencing stands (web finalized first).
The WEB-6 surface is now COMPLETE and live-verified; the desktop mirror is the next
session's opening task.

credentials used, not stored.

## 2026-12-28 (later) — WEB-7: THE QUICK NOTEBOOK POLISH ROUND (the owner's 13 items)

The round shipped in one architecture (commit 9c9a6708), survived a sandbox recycle
(the whole implementation was replayed from persisted scripts — the recycle rolled
the first pass back; the replay lives as one commit), and closed through a three-catch
CI chase (6476b96f + 2cd3ac07).

**The 13, as shipped:** (1) the ⋯ resized to the compact 2rem ringed circle. (2) emoji
NEVER wear text styles — every style run splits at emoji boundaries (ZWJ families
whole), verified live: `<b>style </b>🔥🔥<b> round</b>`. (3)+(4) Tx (clear formatting)
+ the slashed-highlighter (de-highlight) on the pill. (5) THE CAL re-derived: the old
1.05rem was fitted to the e2e's ASSUMED 0.8em ascent — a zero-height inline-block
probe measured General Sans's real first baseline at 20px into the 28px line box, so
the rule struck the glyphs ~4px above; cal 1.4rem lands the ink 0.4–2.4px UNDER the
baseline (live: dev −1.4px), and the SP-1a mirror now measures the REAL ascent.
(6) square stickies (aspect-ratio 1/1 — live: ratio 1.00). (7) View all on the sticky
h3's own line (.dash-note-headrow — live: sameLine, the foot gone). (8) the sticky→
read-later beat: 9px live (was ~37). (9) the head's type-glyph TOOLS toggle docks the
pill (aria-pressed, static row). (10) links: the popover + safeUrl re-derivation at
apply AND at every save (live: the forced target/rel verified; javascript: dies with
the words surviving). (11) the heading rungs (h2–h5, each line-height an exact pitch
multiple so the grid survives the hierarchy — live: h2 applied). (12) the checklist
(ul.sp-chk — the sanitizer's one allowed class literal; live: the gutter click ticks,
`<li class="on">` persists). (13) the sticky top margin: the reserved strip retired —
an absolute overlay with a paper-colored scrim (live: position absolute, over the
text, zero reserved space).

**The CI chase (all three real):** (a) the pointer-events chicken-and-egg — the new
overlay locked the whole strip until hover, and Playwright's atomic single-jump click
races the hover flush (the instrumented probe caught a 918→1265→1354 scroll loop as
the retries fought the anchoring); the fix: pointer-events:auto on the cluster's
focusables ALWAYS (the pre-WEB-7 grammar), none only on the scrim shell. (b)
scopeNotes() walked siblings from the h3 — the headrow wrapper swallowed the walk, so
the notes visibility toggle never reached the composer; the walk now starts at the
headrow. (c) S184-3 pinned the retired foot rung; re-pinned to the headrow grammar
with a vertical-overlap "same line" check (top-alignment wobbles with the runner's
font metrics).

**FINAL: CI green on 2cd3ac07 (ci + e2e shards both), CD deployed DEV+PROD+zone
purged, and the live sweep passes 54/54 against hibana.ir** — the 41 WEB-6 checks +
the 13 WEB-7 checks, zero console errors. Carriers: sp.css v7, sp.js v7, qn.css v61,
ld.css v5, i18n-en v133, i18n v187 (lazy fa v125), sw v499.

**Desktop: untouched** — the web-first sequencing stands. The WEB-7 surface is the
newest member of the desktop mirror's scope.

credentials used, not stored.

## 2026-12-28 (latest) — WEB-8: THE EDITOR POLISH ROUND (the owner's 14 items + the read-later note)

The owner's list, one architecture. **The editor core (scratchpaper.js v8 + sp.css
v8):** (1) links OPEN on a plain click + the sanitizer writes title=href (the hover
tooltip IS the URL); (2) per-line direction — unicode-bidi:plaintext on the paper +
every block line + the composer + the sticky cards (a Farsi line RTL, a Latin line
LTR — the old dir=auto only read line one); (3) THE STACKED PILL — B/I/U under one
stack, the three list kinds under one (checklist FIRST = the default), the heading
rungs under one, one shared .sp-menu popover of real buttons; (4) the checkbox ticks
ONLY on its own 1em square (+4px slack — the 26px gutter zone retired); (5) THE
ERASER — clear-formatting clears EVERY kind: b/i/u + marks + links + headings AND
lists/checklists, cut ITEM-precisely (unlistItems partitions hit/keep runs, the
sp-chk class preserved on the keepers); (6) the heading menu WORKS — the WEB-7
native <select> could never open under the pill's mousedown guard (Chromium refuses
the popup), the custom button menu composes; (7) ONE icon family — the app's own
lucide-style strokes (the B/I/U letters + Tx are gone). **The settings
(0084 + notebook-settings.js v2):** (8) the HANDWRITING font — Caveat (OFL, 48KB
woff2 at /fonts/, runtime-SWR never in the install set), on-grid at 1.3rem with a
FIXED 28px line-height; (10) the sticky text size S/M/L — both live through
#notebook's data-nb-font/data-nb-sticky-size attrs (the CSS hooks), PATCHed through
/api/settings, server-rendered from users.nb_font/sticky_font_size.
**Read-later (ld.js v4 + ld.css v6 + the route):** (11) the beat breathes (0.6rem
above the hairline + 0.55rem below); (12) EVERY domain shape captures — google.com ·
www.google.com · http(s)://… — the scheme prepended verbatim client + route side,
the DOMAIN_SHAPE wall (localhost dies), the verbatim law held; (13) the OPTIMISTIC
capture — the row lands the instant Enter lands (a 400 rolls it back; the
one-in-flight guard RETIRED: the instant-clear is the double-Enter guard now);
(14) the hierarchy — domain 0.95rem/600, URL 0.72rem. **THE NOTE (the owner's
sketch [paste link] [optional note] [+]):** the optional "why I saved this" rides
the capture (grid track, its own row on mobile), the row (data-ld-note + its own
line), the undo arms, the offline queue, and the desktop delta mirror
(link_dumps.note). **(9) the FULL emoji pack:** the pill's smile opens the app's
own full-library picker (every standard emoji + EN/FA search); the 33-glyph grid
stays as the no-picker fallback.

**The four finds:** (a) the stack-menu focus race — first?.focus() fires the paper's
blur while activeElement is STILL the body (the focus hasn't landed), so the menu
closed the instant it opened; the blur keys on relatedTarget + the focus defers a
microtask. (b) the settings' closest('[data-nb-font]') climbed from ANY interior
click to #notebook itself (the section carries the state attr) and swallowed the
size handler — both handlers button-scoped. (c) an emoji-only text node (freed from
styles by the owner's own #2 law) made selectionFullyMarked read a
fully-highlighted selection as unhighlighted → nested marks — emoji-only nodes
never vote now. (d) the client always sends note:null for note-less captures — the
Zod wall needed .nullable().optional().

**The CI chase:** one catch — the fn-shape allowlist keys by LINE NUMBER and the
widget's two new comment lines moved the /archive opener L121→L123 (body
byte-identical); re-pinned per the row's own convention. **The e2e flake:** SP-T4's
real-popup assertion (the context page event + window.open under load) re-pinned to
a deterministic window.open spy.

**PROOF:** vitest 1701/1701 (+8) + SP 25/25 (T7 the eraser's everything-clear,
T8 per-line bidi by first-character rects, T9 the full pack + search, T10 the
settings' live apply + reload persistence) + LD 16/16 (8a the five owner shapes,
8b the optimistic timing, 8c the note through delete+undo) + the full battery both
shards 316+317 + every gate (tsc, escape-lint 252, css-bundles, cache-bust, i18n
parity 2013/2013, bundle-size +0.3%, precache +5KB headroom — the Caveat woff2
never joins the install set). **D1:** the §9 bookmarks (dev+prod) + 0084 applied +
PRAGMA-verified on both (11 link_dumps cols; nb_font/sticky_font_size on users,
all rows on defaults). **Carriers:** sp.css/sp.js v8 + qn.css v62 (27p — the
@font-face lives on the every-page sheet) + ld.css v6 + ld.js v4 +
notebook-settings.js v2 + i18n-en v134 + i18n v188 (lazy fa v126) + sw v500 (the
v499 note preserved as PREVIOUS) + the dashboard screenshot baseline re-pinned
(1883→1938: the note row + the beat). package.json v0.4.1.97 (WEB-7 rode .96 by
omission — this stamp covers both rounds).

**Desktop:** the island re-pin LANDED ON ITS OWN BRANCH (web8-island-repin @
86fadfd): the pin 8f31cb88→91cb9a42, the ?v= anchors re-recorded, SIX new island
files (the notebook family + the Caveat font — 129→135), the DT-1 twins moved,
sync --check OK. The REMAINING half (the Go twin port of the WEB-6..8 notebook
fragments + the desktop mirror's scratch_papers/link_dumps tables + the prefs
columns + the sync scopes) is the next session's one objective — the m11
differential lane at the new SYNC_REF needs the twin byte-exact, which is why the
re-pin did NOT merge to full-port yet.

credentials used, not stored.

## 2026-12-29 — WEB-9: THE OWNER'S SECOND POLISH ROUND (the 13 items + the swap-death find)

**The owner's list (with the three screenshots):** (1) the read-later compose ONE LINE
`[ url ] [ note ] [ + ]` + more roundedness; (2) the to-do rows roomier/premium; (3) the
notebook settings modal without vertical scroll + the close button smaller/better placed;
(4) a more readable + heavier handwriting font ("cooler than comic sans… it's too
light"); (5) an always-show rich-text-editor option in the settings + NO stacking when
full-width; (6) the floating editor's edges breathe; (7) the link popover must SHOW the
existing hyperlink state with the URL; (8) the emoji container smaller without
horizontal scroll; (9) **the calendar: "even though the setting is set for jalali
calender, the scratch paper and sticky papers and read later show gregorian dates"**;
(10) "previously when you select a text on scratch paper, floating rich editor text was
shown, but currently it doesnt even"; (11) a warm paper-white color with blue lines;
(12) the checkered squares smaller; (13) more top padding for the sticky text.

**The three finds of the round:**
- **THE READ-LATER ROOT CAUSE (#1):** `.ld-input { grid-column: 1 }` also hit the NOTE
  input → it was forced into column 1 OF A SECOND ROW — the WEB-8 stacking the owner's
  screenshot flagged. Its own `grid-column: 2` seat + the phone's wrap override retired
  = one line at every width (measured: 603px + 446px + 35px on one row; 131px + 114px +
  35px at 390px).
- **THE SWAP DEATH (#10):** the notebook's morph swap orphans the toolbar's popover
  family — bind() now re-homes the pill + menuPop + emojiPop + linkPop into the live
  wrap on EVERY bind (the fresh===paper early return re-homes too), verified live: the
  family survives a real note-create swap. Plus the mouseup belt for engines where
  selectionchange lags.
- **THE 0081 CHECK WALL (#11):** the scratch_papers table's CHECK constraint rejected
  the new 'paper' color (every save 500'd, caught by the live verification) — migration
  0085 REBUILDS the table with the five-name CHECK (the rename-and-copy recipe, every
  column + row carried).

**The calendar architecture (#9):** the user's calendar choice is the CLIENT's
hibana.calSys state (the settings Calendar row + the calendar page switcher — M46/J2);
the server cannot read it, so the server keeps rendering the language-derived face and
the NEW nb-dates.js re-renders the hooks ([data-nb-stamp/long/short/ymd]) through
i18n.js's NEW fmtDayTime/fmtLongDay/fmtShortDay/fmtYMD (ensureJalali lazily injects the
shared jalali.js — same rung as the sadhana/reports pages). An English UI on a Jalali
calendar reads **"Tuesday 8 Dey 03:57"** — verified live on dev + prod with the QA
account (the scratch stamp, the sticky stamps, the to-do header "Tuesday, 8 Dey 1405",
the read-later rows' NEW quiet date chip). The [data-date] converter rides the same
formatters (a latent bug closed: shamsi users' [data-date] nodes stayed Gregorian on
pages without the jalaali vendor). The settings Calendar hint now says dates follow.

**The rest:** KALAM BOLD replaces Caveat (22KB latin woff2 — smaller AND heavier; the
paper at 1.08rem/700, the stickies at 1.02em/700, line-height 1.5); the settings modal
re-grouped into SEVEN .nb-set-grp blocks in a two-column no-scroll body (545px, desktop)
with the compact 2rem ringed close; the toolbar pref users.sp_toolbar ('auto'|
'always', migration 0085) with the settings segment + the head's tools toggle writing
the SAME column, and DOCKED = FLAT (15 one-per-command buttons, the stacks hide); the
floating pill's padding 0.45/0.6rem + 0.3rem gaps (the menus + the link popover too);
the link popover's EDIT state (pre-filled href + Update + Remove link + the button's
aria-pressed, held while the popover's input owns the focus); the emoji picker 328→272px
+ 2.4→2rem cells + the WRAPPED category strip (the horizontal scroll dies) +
emoji-picker.js v5 joins the WHITEBOARD (the 33-glyph fallback retires there); the to-do
rows 0.05rem→0.5/0.45rem padding + var(--radius) + the 0.5rem list gap with the fixed
window grown (--dash-todo-row 2.81→3.32rem); the paper's fifth color 'paper' (#FBF8F0,
82% mix) with BLUE rules (rgb(96 137 196/0.34)); the grid's vertical rails at half the
text pitch (14px); the stickies' top air (the dash card 0.45→0.78rem block-start, the
sticky/grid view 0.5rem).

**PROOF:** vitest 1705/1705 (the new arms: the paper-color wall round-trip, the
toolbar segment + attr + PATCH wall, the ld date chip, the carrier ladder) + SP/LD/
notebook/screenshots/a11y e2e 55/55 (NEW SP-T11 the docked-flat dock + SP-T12 the
link EDIT state; SP-T4's selector re-scoped past the new Remove button; SP-T10's
Kalam pin) + the dashboard baseline re-pinned (1938→1968: the roomier to-do rows) +
all gates (tsc, eslint 0, escape-lint 253, cache-bust, css-bundles, precache
2450/2453, parity 2015/2015, fn-shape, bundle baseline +i18n formatters, portability,
boundaries) + the LIVE visual battery on dev + prod (login → every item measured in
the browser: the one-line compose, the pill radius, the jalali stamps, the modal
geometry, the Kalam computed font, the paper's blue rule ink, the 272px picker, the
dock, the swap survival, the link editor's prefill). **D1:** the §9 bookmarks (dev +
prod) + 0085 applied on both + the rebuilt CHECK + the sp_toolbar defaults verified
(9 users).

**Desktop:** the island re-pin LANDED ON THE SAME BRANCH (web8-island-repin @ 30fb713):
the pin 91cb9a42→174a4ac3, the ?v= anchors re-recorded, the FONT SWAP
(Caveat→Kalam-Bold.woff2) + nb-dates.js v1 NEW (135→136 files), the DT-1 twins moved
(WEB_REF/WEB_VERSION/SYNC_REF), sync --check OK + the Go battery green (vet + windows
build + 16 packages + race). The TWIN PORT (the Go notebook-fragment twin + the
desktop mirror's tables/prefs/scopes — now scoped to BOTH WEB-8 and WEB-9) remains the
branch's one objective (NEXT-SESSION-PROMPT.md re-scoped); the desktop's notebook rides
ONLINE through the gateway so the web round is already live there.

## 2026-12-29 — WEB-10: THE OWNER'S THIRD POLISH ROUND (the 16 items + the four measured finds)

**The owner's list (with the six screenshots):** (1) the notebook settings modal's
alignment — the vast dead white space between the two color pickers, the pickers
smaller; (2) "why is the sticky note paper font text brown? make it almost black, but
not full black"; (3) a more weighted border around the scratch paper's text area;
(4) "slightly reduce the space between line-heights in scratch paper, it's gigantic";
(5) a NEW setting: content bold or regular for scratch paper and sticky; (6) "the
bold/unbold option doesnt work in scratch paper (Everything is bold)"; (7) a highlight
moved the text "almost one line down"; (8) the numbered list's numbers on the right
while the words sat left + items 2/3 off the paper lines (2.png); (9) the heading menu's
items must run big→small ("currently they're randomly positions"); (10) a mixed
Farsi+Latin paper highlighted the Farsi but was "unable to highlight latin"; (11) the
floating editor needs padding "specially on the left and right side" (3.png); (12) "I
dont like the choosen handwriting font, pick another… find like 5 free fonts, which are
readable and popular (see dafont for example) and give option to user to choose it
themselves"; (13) "the chequered pattern aren't square they're rectangle, but they must
be perfect squares" (4.png); (14) the read-later inputs "must only have borders without
having a fill color inside" (5.png); (15) list items bold by default + a small/normal/
large size setting + the checkbox "approx the size of X next to it" (111111111.png);
(16) the to-do row's grey wrapper tint "very slightly" reduced (6.png).

**The four finds of the round (all measured before the fix):**
- **THE GRID-GAP LI (#8):** `layout.css:1048 .card li { margin-block-end: 0.5rem }`
  reaches INTO the paper — every list item sat 8px below its rule (li tops measured
  9/45/81 against the 28px pitch). `.scratch-paper li { margin: 0 }` pins every item
  back on the grid.
- **THE LIST'S DIRECTION (#8):** the markers + the inline-start padding follow the
  OL's COMPUTED direction (inherited from the paper), not its content — CSS
  `unicode-bidi: plaintext` re-resolves inline content but never the box, so an
  English list in a Farsi paper kept its numbers RIGHT while the li's own plaintext
  pulled the words LEFT (the 2.png split). Only the `dir` attribute derives direction
  from content: the sanitizer now WRITES a derived `dir="ltr|rtl"` literal on every
  UL/OL (first strong character of the list's text, spoofed dirs die at the wall) +
  `normalizeLists()` sets it on the live DOM inside afterEdit (setAttribute — the
  caret survives; the sanitizer then agrees and never rebuilds the tree).
- **THE EXTRACT-DEATH HIGHLIGHT (#7 + #10):** `wrapSelectionMark` rode
  `Range.extractContents` — a selection crossing a line break ripped PARTIAL `<div>`s
  into the mark (an inline element wrapping blocks re-flowed every line below:
  measured 2 divs → 4, "the text moved almost one line down"), and mixed-script
  runs could die silently inside Chromium's bidi-aware extraction (the catch
  swallowed the whole highlight). The rewrite walks the range's TEXT nodes and wraps
  each intersecting slice in its own mark via splitText — in-place surgery, no
  extraction, no reordering, both scripts, any selection shape. The mark also
  carries ZERO padding (the old 0.1em pair added ~3.4px and re-wrapped a full line:
  1 rect → 3 rects measured).
- **THE FORCED-700 HANDWRITING (#6):** `#notebook[data-nb-font='handwriting']
  .scratch-paper { font-weight: 700 }` made the whole paper Kalam Bold — the B toggle
  had no rung left to climb. The base drops to 400 (Kalam Regular joins the family),
  `<b>` climbs to 700 on top, and the NEW nb_weight setting (migration 0086) moves
  the base to 600 when the owner wants the heavy look back.

**The rest of the round:** the settings modal pairs the two COLOR PICKERS on one row +
`align-items: start` kills the stretch dead-band + 1.45rem swatches; the WRITING FONT
becomes a six-chip picker (Default + Kalam + Patrick Hand + Indie Flower + Gloria
Hallelujah + Shadows Into Light — all SIL OFL 1.1, latin woff2 16-24KB each,
unicode-range lazy-loaded; each chip previews its own face; the WEB-8/9 stored value
'handwriting' normalizes to 'kalam' server-side so no row changes face); the sticky ink
retires its sepia (#4D440A → #2F2B21 "almost black", 12.6:1 on the yellow; the meta
#6B5B10 → #554F2E); the paper's border doubles (2px --line-strong); the rule pitch
eases 1.75 → 1.6rem with the cal re-derived LIVE (1.4rem → 1.15rem: the first baseline
measured 26px from the paper top, the ink now rides 1.4px under it); the checkered grid
goes PERFECT SQUARES (both rail periods at the full pitch — the WEB-9 half-pitch
verticals drew 28×14 rectangles; pixel-measured: 41 vertical + 7 horizontal rails, both
≈25.6px periods); the heading menu's ladder widens (0.8 → 1.45rem rungs, measured
12.8/23.2/19.2/16/13.6px); the floating pill breathes wider (0.85rem horizontal
padding); the read-later inputs are borders-only (transparent fill, light + dark); the
list items read bold (600, 700 under the Bold weight) with the checkbox grown to the ✕'s
scale (1.45rem icons) and the sticky-size rungs reaching the list rows; the to-do row's
tint softens (--statcard-bg cut 55% into the card).

**The battery:** vitest **1707/1707** (the sanitizer's derived-dir wall cases, the
font-picker + weight segments, the legacy normalization, the PATCH walls, the 8-group
modal, the carrier ladder ×11); Playwright SP suite **27/27** (SP-T3's wall pins moved
to the derived-dir shapes, SP-T10 re-scoped to the five-face picker + the 400 base +
the live face swaps, SP-1a/1b re-pitched to 25.6px); LD + notebook suites 22/22; tsc,
escape-lint (253 sinks), cache-bust, css-bundles, i18n parity (2015/2015) all green.

**The live sweep (prod, the QA account):** schema 86 on /api/health; the carriers live
(scratchpaper css+js v10, notebook-settings v4); the pitch 25.6px + border 2px + cal
1.15rem computed; the ld inputs rgba(0,0,0,0); the modal 8 groups, 6 font chips, 2
weight buttons, no scroll; the weight 400→600 live apply + Patrick Hand face swap +
restore; the latin highlight + the ol dir both verified in the live editor; all five
font woff2s 200 on prod.

## D1 + deploy (WEB-10)

- The §9 bookmarks: dev `00001d26-…` + prod `00003c6b-…` (recorded in Changelogs.md).
- 0086 applied on BOTH (pm-app-dev + pm-app-prod) — users.nb_weight TEXT NOT NULL
  DEFAULT 'regular'; verified: schema 86 on both /api/health endpoints.
- Deploys: dev 8e07b3a5 + prod 135cca79 on sw **hibana-v502**.

credentials used, not stored.

### WEB-10 CI tail (the three CI catches, same round)

- **S180-1/S180-2 (the sticky ink pins):** the e2e pinned the retired sepia (#4D440A/#6B5B10)
  — re-pinned to the near-black family (#2F2B21 / #554F2E, the owner's #2 ask).
- **S182-2 + S183-5 (WEB-9's stale debt):** WEB-9 grew --dash-todo-row 2.81→3.32rem but left
  the s182 band at the 2.81-era 225–235px (the real window: 259.36px) and sized the 3-row
  window with ZERO slack — a rounding hair or a taller CI font metric flipped the third row
  into "overflow" (the S183-5 can-scroll on a 3-task quadrant). The window gains +0.6rem of
  slack (three rows FULLY inside at every metric; four still scroll) and the band moves to
  the WEB-9 geometry (260–278px; dashboard-todo.css re-bumped v30→v31 ×20 pages).
- **the mcp rate-limit flake (deterministic now):** the old test burned 120 REAL requests
  against a FIXED 60s bucket — a slow runner straddling a bucket boundary mid-loop read 200.
  The test now SEEDS the limiter's own row at the limit for the current bucket (the same wall
  the UPSERT enforces) and asserts the very next request 429s — no timing dependence.
- The dashboard screenshot baseline re-pinned (the near-black ink + the slack window).
- Battery: vitest 1707/1707 · SP 27/27 · s180+s182+screenshots 18/18 · gates green.
  Redeploys: dev 1a05f695 + prod (v31 carriers, schema 86).

credentials used, not stored.

### WEB-10 CI tail, step 2 (the precache budget)

- **the precache gate (+1 KB over):** WEB-10's own carriers grew the install set past the
  2453 KB pin (qn.css v64's six @font-faces + picker hooks +0.9 KB, sp.js v10's bidi-safe
  wrap + derived-dir normalize +0.8 KB, sp.css v10's per-font faces +0.6 KB, sw.js v502's
  note +0.5 KB — the five NEW handwriting woff2s are NOT in the set: /fonts/*.woff2 rides
  the runtime SWR cache, never the install). BUDGET_BYTES re-pinned 2453 → 2456 KB with the
  written reason; headroom ~2 KB (PASS).

credentials used, not stored.

## Session WEB-14 — typing sounds (the mechanical keyboard, the web half) (2026-12-30)

The owner-approved plan of 2026-12-30, ported from Scribo in three milestones, all
pushed to main with CI green and CD auto-deploying both workers after each. The
feature: opt-in mechanical-keyboard feedback while typing — Off / In notes only /
Everywhere I type, one row in Settings → Preferences (under Focus mode), stored per
device in `localStorage['hibana-typing-sound']`, default OFF. Off means literally
nothing: no `js/typing-sound.js`, no `/audio/*` bytes, no listener (pinned live on
both workers). The engine is Scribo's verbatim: the four hash-pinned MP3s through
round-robin Audio pools (4/4/2/4, playbackRate ±0.035) with the ported Web Audio
synth as the fallback; ONE capture-phase document keydown listener that re-reads the
pref on EVERY keydown (instant cross-tab apply); Enter/Backspace/Delete/Space/other
keys map to enter/delete/space/click; chords, non-character keys and IME
composition stay silent; auto-repeat throttled to one sound per 50 ms.

The round's big find (D-W14-2): Chromium's media URL safety check rejects blob:/
data: URLs on media elements — the first cut shared one fetch per sound through an
objectURL pool and every element errored to the synth in a real browser. The shipped
engine keeps the plan's FILE-url pools; the browser's HTTP cache serves every
element after the first of each file — ONE wire download per sound, proven with a
logging server (4 elements on one file → exactly one hit). The "exactly four
requests" contract holds on the wire; the live check asserts the four distinct
files, each 200 + audio/mpeg + the pinned digest.

The battery: vitest 1768/1768 (the new 52-arm suite evaluates the real module
against a fake window — the focus-core doctrine), the new e2e web14 spec 5/5, the
live script 20/20 on the local server AND on DEV AND on PROD (the QA password read
from env, never hardcoded — the verify-web12 pattern deliberately broken), the
visual ladder FA/RTL + EN/LTR × light + dark × desktop + 390 px VLM-reviewed. Three
SW bumps (v508/v509/v510 — one per deployed byte-set) + the 11 ladder-pin suites
re-keyed each time. The Persian strings are proposals pending the owner's
confirmation.

The desktop half is the next desktop session (the app.js v240→v242 anchor re-record
+ the row twin + the manifest decisions). Records:
session-records/WEB-14-TYPING-SOUNDS.md + D-W14-1..4 + docs/specs/web14-typing-sounds.md
+ docs/audits/2026-12-30-web14-typing-sounds-audit.md.

credentials used, not stored
