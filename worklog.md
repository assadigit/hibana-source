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

## Session S286 — the visibility pair: the desktop maintenance round's two web fixes (2026-12-10)

The owner's desktop bug report (three items) root-caused across both repos. Two of the
three live in THE WEB'S OWN BYTES (both verified broken on live hibana.ir before the
fix — the desktop merely exposed them); the third (the task-emoji byte-vs-unit
rejections) is desktop-side and is fixed in hibana-desktop's own session (this session
recorded its context here so the pin move below has its why).

1. THE AUTH-PAGE THEME FLOATER'S INK — the base `button { color: var(--btn-text)=#fff }`
   rides currentColor into the floater's sun/moon SVG; on the LIGHT login card the sun
   computed white-on-white and vanished (live-verified on hibana.ir in light mode).
   Fix: components.css's `.theme-floater` carries `color: var(--text)` — both looks
   legible. (The web's own login page + every auth page + the desktop island's embedded
   login gates all ride this rule.)
2. THE COLORED-QUADRANT BOTTOM FADE — sadhana-board.css's `.more-indicator` faded to
   the plain `--surface`, painting a white strip under every accent quadrant
   (S93/S102's 20% pastel wash family). Fix: the accent rule fades into the
   quadrant's OWN wash — `color-mix(in srgb, var(--q-accent) 20%, var(--surface))`,
   the exact fill the box wears.
3. THE TASK EMOJI REJECTIONS (desktop-only, recorded for the pin context): the
   desktop's local validators ported Zod's `.max(N)` with Go byte-length — every
   multi-codepoint emoji (VS16 pairs, flags, keycaps, skin tones) and every Farsi
   limit halved byte-wise 400'd at Lane B while this repo's server accepted the same
   bodies. Fixed desktop-side with the JS-unit semantics (hibana-desktop's own
   session); no web change needed — the server was always right.

Carriers: components.css v11 (23 pages) + sadhana-board.css v28 (sadhana) +
board-bundle.css v4 / projects-bundle.css v4 (the parts moved; check-css-bundles
re-verified fresh) + the task-view-s238 pin moved with the bundle carrier. sw.js RIDES
THE SAME v473 SHELL (the v459b precedent — a CSS-only carrier needs no shell bump).
Tests: src/tests/s286-visibility-pair.test.ts (the rules' pins) + login.spec.ts's
light-mode computed-ink arm + s102-pale-quadrant.spec.ts's two fade arms (the
color(srgb r g b) serialization pinned numerically — rgb(246, 232, 228), the exact
coral 20% wash). Version 0.4.1.66 → 0.4.1.67.

Verification: `npm run verify` green (tsc + eslint + vitest 1377/1377 + the prod
build) + the portability/fn-shape/css-bundles/cache-bust/i18n-parity gates green +
the two e2e specs 6/6 (chromium, the local Node server, the seeded throwaway user).
The desktop island re-pin rides this ref next (the owner's standing law: every web
change flows to the desktop).

## Session S287 — the M3 warts round: the desktop offline-1to1 Phase 0's web half (2026-12-10)

The desktop M3 session's G16 package (the audit's four STILL-OPEN upstream warts),
run under this repo's protocol per the shared-feature law (web-first, the same-round
island re-pin + paired releases). Three one-line fixes + one evaluated waiver.

1. **`let undoTimer`** (sadhana-page.js:1043) — showUndoToast used the timer
   UNDECLARED: the ReferenceError fired on EVERY To-do delete (the live web too —
   the data path survived because softDel's api() call precedes the throw, but the
   toast's 5s timer never armed). Declared beside the undo block.
2. **The vault-boot catch tap** (notes.html:41-42) — the S84 parse-time preload
   stored the fetch promise with NO catch: an UNAUTHED /notes boot fired an
   unhandled rejection before notes-page.js's later await. A no-op
   `__boot.catch(...)` tap marks the rejection handled WITHOUT consuming it —
   the consumer's fallback contract is byte-identical.
3. **The `folder` icon case** (src/lib/html.ts) — helpers.ts's sparks-bar home
   chip calls icon('folder') and fell to the DEFAULT circle glyph. The registry's
   one-stroke grammar gained the folder silhouette.
4. **The fourth wart — the login-gate title rewrite (RECON §27.7b) — WAIVED,
   evaluated per the owner's want-it-all**: the observed "Sign in — Hibana" title
   is the DESKTOP router's own §6.4 sign-in card's static `<title>` (a Go-embedded
   desktop-native surface) — byte-parity with THIS repo's login.html `<title>`.
   Nothing in this repo rewrites a document.title at runtime on that flow; a
   web-side one-liner does not exist; a desktop-side change would fork the web's
   own behavior (the web's unauthed navigation lands on login.html with exactly
   this title). The explicit waiver is recorded in hibana-desktop's RECON §27.7.

Carriers: sadhana-page.js v16 (sadhana.html's one ref) + notes.html (a SHELL page —
the one body change driving the SW bump) + sw.js **v474** (the v459b CSS-only
precedent does NOT apply: a PRECACHED page's bytes changed — the shell re-fetch is
the only way existing PWA clients see the new notes.html) + the src/lib render
(dist-hashed, the manifest carries it). The seven v473 tripwires re-anchored to
v474 (the documented ladder re-anchor: acceptance-s247, focus-mode-s237,
sprint-ui-s243/244/245/246, task-view-s238).

Verification: `bun run verify` EXIT 0 — tsc · eslint 0 warnings · vitest **136
files / 1380 tests** (1377 + the 3 new pins) · prod build · portability · fn-shape
· boundaries · cache-bust · css-bundles · i18n-parity. E2E (chromium, the local
Node server): sadhana.spec 3/3 (the NEW delete arm — the undo toast paints, zero
page errors — the wart's computed truth) + notes-vault.spec 3/3 (the NEW
unauthed-boot arm — no unhandled rejection) + sparks.spec 10/10 (the NEW home-chip
glyph arm — a folder path, not the default circle). No migration (pure static +
src/lib) — the CD auto-deploy rides the CI on the main push; the desktop island
re-pin + the PARITY rows + v0.1.80 ride this ref in hibana-desktop's own session.

Credentials used, not stored.
## Session S288 — the third side of the SQLite belt: the M8 gate's forced web half (2026-12-11)

The desktop's M8 decision-gate session (hibana-desktop's OFFLINE-1TO1 D-06
gate) pushed its records and the probe lane went RED TWICE at the same stage
(stageDeadSession, 77/78 — "the sign-in card never rendered after the sessions
delete"; the recorded M4/M7 flake family, this time 2-for-2). The root-cause
chase (the repo's own law: never a third blind re-run) landed HERE, in this
repo's Node adapter:

1. THE MECHANISM (proven by the two-process repro, run in this session): the
   desktop probe's stageDeadSession DELETE (an external writer on the shared
   SQLite file, holding the WAL write lock briefly) races the JUST-REVIVED
   localnode CLI's boot-login INSERT. The CLI's own connection was belted
   (the desktop S30/decision 122 round), the probe's dbRun was belted (its
   S11) — but the SERVER's own connection (createSqliteDb) was the third,
   unbelted side: its login INSERT bounced INSTANTLY ("database is locked")
   → the boot's 500 → the CLI's boot catch SIGKILLs the just-revived server
   child → the gateway (correctly) answers the offline 503s → the stage's
   sign-in card never renders. Unbelted → instant bounce; belted → waits
   ~600ms for the external writer's commit and lands.
2. THE FIX (this repo, one PRAGMA ×2): `PRAGMA busy_timeout = 8000` in
   createSqliteDb (src/db/sqlite.ts) and applyMigrations
   (src/db/migrate-node.ts) — the third side of the discipline the desktop
   repo already holds on its two. Worker-path parity note: D1 serializes its
   writers, so PROD never had this class — the belt changes nothing on the
   deployed Worker's behavior; it makes the Node/local/self-hosted paths
   (tests, the desktop harness, plain-Node deploys) wait-and-land instead of
   bounce. ZERO public/ bytes changed (no carriers, no SW, no pages); no
   migration; no API surface.
3. THE TEST: src/tests/sqlite-belt.test.ts (2 tests) — the pragma-shape pin
   (`PRAGMA busy_timeout` answers {timeout: 8000} on the adapter's
   connection) + the two-process wait-and-land proof (a spawned child holds
   the WAL write lock 600ms; the adapter's write waits and lands — the
   desktop's decision-122 proof shape, ported to this repo's own battery so
   the class can never reopen silently).

The desktop island re-pin rides this ref (the pin REF moves; the island BYTES
are identical — a src-only change; the desktop's CI probe lanes boot this
repo's source AT THE PIN, which is why the pin must move for the belt to take
effect in their localnode boots) + the paired release v0.1.85 per the
shared-feature law. Version: package.json 0.4.1.68 → 0.4.1.69.

## Session S289 — the go-to hint-pill rAF race: the M9 chrome round's web twin (2026-12-12)

The desktop's M9 chrome-restoration round (hibana-desktop's OFFLINE-1TO1 Phase 4)
probe-caught a REAL web-side race and recorded it for this round (RECON §40.5):
the ONE open web ride under the shared-feature law, closed here in its own small
round, then the same-round desktop re-pin.

1. THE RACE (the probe's own find): pressing g + the follow-up key within ONE
   animation frame lets go-to.js's hint-pill rAF callback fire AFTER hideHint()
   nulled hintPill — `hintPill.classList` throws
   (TypeError: Cannot read properties of null, go-to.js:32), a page error on
   every fast g-key use. The same bytes race the live web (every page carrying
   go-to.js — 20 of them). The desktop seam-patched its island copy in M9;
   this round is the web twin.
2. THE FIX (one line, the seam's exact recorded shape): the pill element is
   captured in the closure —
   `const __pill = hintPill; requestAnimationFrame(() => __pill.classList.add('visible'))`
   — the frame callback addresses the ELEMENT, never the shared variable. No
   other behavior change: never triggers in inputs, the g-then-key flow and the
   1-second disarm are unchanged. Because the web now carries the seam's exact
   bytes, the desktop's go-to seam rule DELETES at the re-pin (the island's
   go-to.js becomes web-identical — the desktop-owned byte delta closes).
3. THE CARRIERS: go-to.js v3→v4 (the ?v= re-fetch on all 20 referencing pages —
   admin, archive, board, calendar, canvas, clients, dashboard, gallery, notes,
   notifications, project, projects, reports, sadhana, settings, spark, sparks,
   sprint, tasks, whiteboard) + sw.js hibana-v474→v475 (the shell re-fetch; the
   VERSION comment chain carries the round in the house style, PREVIOUS chain
   intact). check-cache-bust PASS; the precache budget re-measured at the new
   refs: 2394 KB raw @ the 2396 KB budget (+2 KB headroom).
4. THE TRIPWIRES: the 7 SW-ladder pins (task-view-s238, focus-mode-s237,
   sprint-ui-s243/244/245/246, acceptance-s247) re-keyed v474→v475 with the
   S289 carrier note — the carriers-move-with-the-bump house pattern (the pin
   intent preserved, the ladder moved), never a weakened test. No go-to.js ?v=
   assertions existed to re-key.

Verification: `npm run verify` green (tsc strict + eslint 0 warnings + vitest
137 files / 1382 tests + the prod build + portability + fn-shape +
import-boundaries + node --check on sw.js and go-to.js) + check-css-bundles +
i18n parity 1909/1909. The behavioral pin is the desktop chrome probe's g-keys
arm (the fix's own finder, re-run at the re-pin head) + the post-deploy live
check on hibana.ir (fast g-then-key press, 0 page errors).

NO migration, NO schema/API/sync-contract change — the desktop re-pin is
contract-identical and rides this ref in the SAME round (the shared-feature
law), paired with the desktop release. Version: package.json 0.4.1.69 →
0.4.1.70.

Housekeeping (this entry): the worklog tail's append order was REPAIRED before
the HLTH-27 rotation — S285/S286 had been inserted at the top and S288's
entry landed inside S287's section (two earlier sessions' insertion shapes),
so the positional rotation would have archived S286 while keeping the older
S284. The sections were MOVED verbatim to their chronological slots (content
untouched; git history retains the old order) and the rotation then ran,
keeping the true newest 4 (S286/S287/S288/S289 per the header's own law).
