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
