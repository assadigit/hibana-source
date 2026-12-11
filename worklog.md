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

## Session S285 — password recovery, the 6-digit OTP channel (2026-12-06)

The approved password-recovery feature (decisions Q1–Q6, no re-litigation): a SECOND
recovery channel beside the untouched email-link flow — a 6-digit emailed code
(account-takeover tier, hence 6 not 4), ONE-STEP confirm (code + new password on one
form), 15-min TTL, 5-attempt cap, 60s resend cooldown, atomic single-use burn
(the SEC-5 conditional-UPDATE rowcount pattern), auto-login on success, one generic
confirm error, and zero account enumeration.

**Web (this repo, commits a518d42 + 1dc0b3a):** migration **0076** (the
`password_recovery_codes` table + idx + the email_log kind CHECK widened with
'recover' via the 0058 rebuild pattern) · `src/services/recover.ts`
(createRecoveryCode — the unbiased 6-digit generator, hash-at-rest, prior-pending
rows burned on mint; consumeRecoveryCode — 5-attempt cap, TTL, timing-safe compare,
the success burn as ONE atomic rowcount-decided UPDATE) · `src/routes/recover.ts`
(request: generic panel either way, cooldown measured from the last mint, provider
failure generic with the detail in email_log only; confirm: ONE generic message for
every failure, password swap + FULL session revoke in one tx, then createSession +
sessionCookieHeader — auto-login) · `recoveryCodeEmailHtml` (bilingual, branded) ·
recover.html (reset.html's twin; login.html's forgot-link retargets here; the
legacy /reset.html stays reachable, Q1) · auth.recover* i18n keys EN+FA · carriers
bumped (i18n-en v119, i18n.js v172 + the v113 lazy-FA injector, SW v473 +
/recover.html in SHELL) · parity: backup drift-guard TRANSIENT_STATE class,
runPurge sweeps expired rows · **tests**: src/tests/recover.test.ts (12 — uniform
shape, TTL, 5-cap, cooldown, atomic single-use, enumeration-identical panels,
session revocation, auto-login cookie, limiter, htmx retarget, Persian digits,
provider failure) + the email-log kinds pin · 8 carrier tripwires re-pinned (the
documented ladder re-anchor) + FN-ALLOWLIST entry (recoverRoutes, the reset twin) ·
precache budget 2390→2396 KB (written reason in the gate).

**Ladder:** tsc 0 · eslint 0 · vitest **134 files / 1375 tests** · build · portability
· fn-shape · boundaries · node --check · i18n parity 1909/1909 · cache-bust ·
css-bundles · CI green (the first run caught the precache budget — the raise was the
gate's own written-reason ritual) · CD green (dev → probe → prod → probe) · both
workers live at **schema 75**.

**Deploy ritual:** pre-migration Time-Travel bookmarks dev `000017d1…` + prod
`00002e0…` (§9) → migration applied to BOTH D1s AHEAD of the code push →
read-only verification (the kind CHECK probed with a synthetic row, deleted after).

**Live E2E (prod, real calls):** /recover.html 200 + the i18n keys · unknown-email
request ≡ real-email request ({ok:true}, no leak) · **two real recovery emails sent**
to the owner's address (email_log kind='recover' status='sent' — the branded
6-digit code email is in the owner's inbox; they can finish the flow in the browser)
· the confirm half on a sanctioned throwaway user: one-step confirm 200 → auto-login
cookie live (/me 200), the OLD session revoked (401), the replay + wrong code both
400 invalid_code, the password actually changed (old 401 / new 200), zero residue
after cleanup · legacy link flow regression (reset/request 200 + its email sent,
login.html links /recover.html) · rate limiter: the in-app buckets ARE incrementing
(verified in rate_limits), but a live 429 can't be shown from this sandbox — the
egress IP rotates per connection (buckets keyed by 47.57.232.232 / 47.57.242.119 /
8.212.10.159, each under 30); the 31st-request pin rides the vitest suite on a
stable IP instead. Visual pass: EN + FA/RTL (navigator.language overridden) — clean
cards, correct RTL, no layout defects, zero console errors.

**Desktop (hibana-desktop, commit a4fac73 + the repo's own autorelease → release
v0.1.68-desktop with installer + portable + checksums):** the house-rule twin —
`internal/ui/bindings.go` RecoverRequest + RecoverConfirm (the Login contract at the
OTP flow; confirm adopts the server-issued session through the shared
finalizeSignIn — Login's post-success path extracted — so the gate auto-login
reloads into the boards) · api.Client's two POSTs (paced, the 200-without-cookie
guard) · the login-gate recovery card generated ONLY through sync-island.mjs (the
island pin stays 53315f85; the forgot link swaps the login card to the recovery
card — email → the one-step form — EN/FA STR pairs per the desktop-logout
precedent, data-i18n for the pin-existing labels, a way back, the
Persian-digit normalizer, click-time bridge resolution) · 5 mirrored bindings tests
· go vet linux+windows + go test 12/12 + -race green · island sync --check
byte-reproducible · PROGRESS.md row PW-R (the desktop-port plan itself untouched —
S12 stays next). Not verified live: the Windows runtime (no Windows host in this
sandbox — the repo's own Windows CI lane built + released it green).

**Honest gaps:** the owner's test-account password was rejected on prod
(invalid_credentials — the same finding S06 recorded); the emailed code for the REAL
account is live-and-pending in the owner's inbox, so the last leg (typing the
emailed code at /recover.html) is the owner's one manual step. The desktop in-app
recovery round needs a real Windows machine.

## Session S281-desktop-split — the desktop-port spec lands in docs/desktop (2026-12-04)

Docs-only, zero product bytes. The repo split (HIBANA-DESKTOP-SPEC.md §12,
session S01) happened on the desktop side today: `assadigit/hibana-desktop`
(the Kanban-only app) was renamed to **`assadigit/hibana-kanban`** (the
maintenance line), and a new **`assadigit/hibana-desktop`** was seeded from its
final tip for the FULL desktop port. This repo's lane for the port: the spec
now lives at `docs/desktop/HIBANA-DESKTOP-SPEC.md` (30 sessions, gates R1–R4);
the server work is Phase 1 (sessions S04–S06: the tombstones, client-supplied
IDs, `updated_at` stamps, and `GET /api/sync/changes` per spec §8.2, all
additive per the D1/D4 rules). The session ledger lives in the new repo's
`docs/desktop/PROGRESS.md`.

## Session S282-desktop-port-S04 — sync tombstones, Kanban family (2026-12-04)

The desktop port's Phase 1 begins in this repo (spec §8.2.1, session S04 of
`docs/desktop/HIBANA-DESKTOP-SPEC.md`): migration **0074** creates
`sync_tombstones` (id, user_id, entity, entity_id, deleted_at + the
(user_id, deleted_at) index), and one helper — `writeTombstone(tx, userId,
entity, entityId, deletedAt?)` in `src/services/sync/tombstones.ts` — now rides
the SAME transaction as every Kanban-family delete: dev task delete +
clear-done + label unlink, the three tag flows (rename-collision merge,
explicit merge, force-delete), category delete, sprint delete, strategy
delete, archive-row delete, backlog doc delete, project soft delete +
spark force-delete, and the MCP surfaces (hard_delete_item task + idea,
deleteProjectCore, the undoSoftDelete task restore). The helper takes the
Tx, never the Db: D1's transaction() is a queued batch, and a db-shaped
helper would silently run OUTSIDE it — a separate transaction — exactly
what the exit check forbids. Soft deletes write the tombstone too (the
"single mechanism"); the [MOVE] flows (archive-done, /finish,
deleteTaskCore, restore) stay tombstone-free per the desktop PROGRESS
decision 10 — now pinned by a test, not just recorded. The undoSoftDelete
task restore also gained a FRESH updated_at stamp (the app's own restore
semantics — a byte-exact re-insert would be invisible to an
updated_at-keyed delta forever; a fresh RECON §7.1 find). runPurge owns the
30-day tombstone retention (the existing scheduler, per spec), and the
[verify] is answered: the 7-day trash purge and the settings trash routes
hard-delete only already-tombstoned rows — no new writes, no gap. 40 new
tests (`src/tests/sync-tombstones-s04.test.ts`) prove every path on BOTH
adapters (Node/SQLite + the new D1-style `makeTestD1Db` — the real
createD1Db path over a node:sqlite fake whose batch is all-or-nothing):
each test's positive phase asserts the tombstone row, and its rollback
phase drops the table and proves the delete rolls back WITH the failed
tombstone (the source row survives). The backup drift guard forced the
conscious exclusion of sync_tombstones from snapshots (sync machinery, not
user content). Branch `desktop/sync-tombstones` (b138e3bf + 57e02b3f),
pushed, NOT merged, NOT deployed — C3 is S06. `bun run verify` exit 0 at
the head (130 files / 1237 tests), localnode smoke 15/15 against the
branch. No product byte outside the tombstone wiring changed; every
existing response shape is untouched.

## Session S283-desktop-port-S05 — tombstones for To-do/Notes/Ideas + client ids + stamps (2026-12-05)

The desktop port's Phase 1 continues in this repo (spec §8.2.1–§8.2.3, session
S05 of `docs/desktop/HIBANA-DESKTOP-SPEC.md`), on the same branch
`desktop/sync-tombstones` (S04's unmerged work is the base). Three packages,
one session: **(1)** the tombstone ledger now covers EVERY remaining delete
path — the To-do family (sadhana soft/hard/archive-purge/recur-history-clear,
journal note+entry deletes, the quadrant restore-default), Notes (the shared
deleteStickyCore — web + MCP + the move path ride ONE core — vault soft/purge,
the note-folder subtree with chunked IN lists), Ideas (spark-folder delete),
the screenshots S04 deferred (decision 19), and the MCP surfaces RECON §6.6
names (deleteTodoCore/deleteNoteCore, harddelete todo/note/sticky, the undo of
agent-created folders). Every write rides the delete's OWN transaction (the
decision-18 Tx law); soft-delete tombstones mirror the row's deleted_at. **(2)**
client-supplied ids on every create the four offline areas + the Kanban use
(§8.2.2): same user + same id → 200 with the SAME body shape; another user's
id → 409 id_conflict (the projects-create precedent); absent id →
byte-identical. The check runs BEFORE the draft/name/sprint gates so a replay
answers the ORIGINAL create's success. **(3)** the §8.2.3 stamping fixes — all
11 RECON §6.7 gaps: labels (add/unlink/replace-set, quiet on no-ops), deps,
sprint-delete unassignment, category-delete nulls, journal create/edit/delete,
recur-history clear, vault reorder (the spec overrides the old "never touch"
note — MOVED rows only), spark-folder sweep, tag-merge rewrites, and the
per-user quadrant state marker — **migration 0075 sync_state_markers**
(user_id, marker, updated_at): every quadrant names/style/order write stamps
the 'sadhana_quadrants' marker in the same tx; S06 serves it as the
pseudo-collection that makes both the names table and the users-row order
delta-readable. Two batteries (90 tests, both adapters, the S04
positive-then-rollback shape) pin it all: `sync-tombstones-s05.test.ts` (52)
and `client-ids-stamps-s05.test.ts` (38). `bun run verify` exit 0 at the head
(132 files / 1327 tests), localnode smoke 15/15, migration 0075 fresh-DB
apply byte-verified. 7 FN-ALLOWLIST pins re-anchored (import-line/tx-wrap
shifts; devTaskReplay extracted so createDevTaskCore stays under the bar).
Branch pushed (4437412b + a94e208c + 3f450f45 + this docs commit), NOT
merged, NOT deployed — C3 is S06, exactly per the §15A order.

## Session S284-desktop-port-S06 — GET /api/sync/changes + the first server deploy (C3) (2026-12-05)

The desktop port's Phase 1 closes in this repo (spec §8.2.4–§8.2.5 + §15A
row S06, on branch `desktop/sync-tombstones` until the merge): **(1)** the
delta endpoint — `GET /api/sync/changes?since&cursor&scope=<csv>` answers
`{ server_time, upserts: {<table>: rows}, tombstones, next_cursor | null }`
for the signed-in user only. Five scopes (projects, kanban, todo, notes,
ideas) carry their delta-able tables keyed STRICTLY on updated_at (the
5-second overlap is CLIENT-side per §8.2.4 — pinned by a test that proves a
row stamped exactly at `since` is NOT served) plus the RECON §7.2
whole-table families riding the FIRST page of every pull (present even when
empty — the clear-set semantic) plus the tombstones array (user-scoped,
since-filtered, (deleted_at,id)-ordered) plus the sync_state_markers
pseudo-collection serving the quadrant family whole (the live
users.sadhana_quadrant_order VALUE travels through the pseudo-row — users
NEVER leaves the allow-list; a pre-0075 user with no marker row still gets
updated_at null + the live order). Paging caps 500 rows/page across the
walk + tombstones with stable id keysets; the opaque base64url cursor
carries the pull's fixed server_time; a cursor disagreeing with the
request's since/scope → 400. ETag/304 computed over the DATA payload (a
body-hash would never match — server_time is fresh per call). Rate-limited
60/60s per IP (RATE_RULES.sync). runPurge stays the sole owner of tombstone
retention. **project_tags** joined the whole-table families (the RECON
§7.1 "never needs a separate feed" note held only while the switcher's
chips were re-read live; local-first Lane B must rebuild the inline tags
offline — the S06 RECON addendum). The battery (35 tests, BOTH adapters)
covers the §8.2.6 list: user scoping incl. the cross-user deps belt,
since-paging + the strict-since pin, tombstone paging/merge/ordering,
ETag/304, the exact per-table allow-lists + the machinery deep key scan,
migration backward-compat via the real 0073→0075 upgrade runner, the
idempotent-create + tombstone round-trip incl. the trash row, the marker
family, the 400s, the 404 fallback surface, the 429. `bun run verify` EXIT
0 — 133 files / 1362 tests. **(2) THE C3 DEPLOY** (the house 0073 pattern —
additive tables ahead of the code, because the S04/S05 delete paths query
them unconditionally): bookmark dev + prod (both schema 72, bookmarks
0000178f…/00002e06… in §9) → migrations 0074+0075 applied to BOTH D1s
(both health ok at schema 74 with the old code) → the local merge to main
(5f3e9f14, no PR) → CI green (run 47428139155) → CD green (dev deploy →
probe → prod deploy → probe → zone purge; the release lane also cut
v0.4.1.65, the version the branch carried) → **dev verified with real
calls** (13/13 checks: the delta call incl. whole sets + the marker, 304 on
If-None-Match, a client-id create 201 + its replay 200 SAME body, the row
in the delta, a hard delete → the tombstone in the delta — via a
session-scoped seeded dev admin, cleaned up after) → bookmark-verified prod
migrations → **prod verified with real calls** (13/13 — the same three the
exit check names; the owner-provided test account's password was rejected
after 4 careful attempts so the verification rode the repo's OWN sanctioned
throwaway-user pattern — the MCP e2e prod-smoke direct-insert at the LEAST
privilege, role member, zero residue after cleanup). Both workers live at
schema 74 with the endpoint answering 401 unauth. Desktop side: PARITY
regenerated (253 rows, the walk re-validated 267/267 against the runtime
route table), RECON's project_tags addendum, SYNC.md's first draft (the
S13/S14 contract). Phase 1 (S04–S06) is DONE in code and deployed.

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
