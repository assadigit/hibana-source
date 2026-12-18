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
## Session S290 — the command palette's Alt guard: the M10 certification round's CI-red web half (2026-12-12)

The desktop's M10 certification round re-gained CI observation (this session's
token answers the REST API — the M9-era limit lifted) and the lanes surfaced
TWO latent reds that had been unobservable at the M9 heads (the M9 docs tail
0dfde92 carried the same two reds; that session's record honestly noted the
lanes were unwatchable). This round is one of the two root-causes — a REAL
web-side keyboard-discipline bug the desktop's S28 settings probe caught
through the M9-restored chrome:

1. THE FIND: command-palette.js:742's global arm — `if ((e.ctrlKey ||
   e.metaKey) && (e.key === 'k' || e.key === 'K'))` — matched ANY Ctrl/Cmd+K
   combination with NO Alt exclusion. The hotkey editor's REAL combos are
   Ctrl+Alt+letter (the Windows hotkey namespace — and AltGr is Ctrl+Alt, the
   classic false-trigger class); the probe's conflict arm (pressing
   Ctrl+Alt+K to test the never-silent conflict line) opened the palette over
   the settings sheet, and the palette's dialog intercepted the next click —
   the lane's 1 failing assertion. The same bytes opened the palette on the
   live web for any user pressing an Alt-combo with K.
2. THE FIX (one token, the go-to.js discipline): `!e.altKey` joins the guard —
   single-key chrome never fires on multi-modifier combos; the palette opens
   on plain Ctrl+K / Cmd+K exactly as documented. Carriers:
   command-palette.js v19→v20 (19 pages) + sw.js hibana-v475→v476 (the
   comment chain carries the round; PREVIOUS chain intact).
3. THE PROOF: a real-browser local check against the real tree (a localnode
   boot + the web's own login): Ctrl+Alt+K does NOT open the palette, plain
   Ctrl+K DOES, 0 page errors — GREEN; the desktop's S28 settings probe
   re-runs at the re-pin head as the recorded behavioral pin. The 7
   SW-ladder tripwires re-keyed v475→v476 (the carriers-move-with-the-bump
   house pattern); verify 137 files / 1382 tests + the gates green
   (cache-bust, precache, css-bundles, i18n 1909/1909).

NO migration, NO schema/API/sync-contract change. The desktop same-round
re-pin (the pin moves to this ref — the island's command-palette.js + the
pages' ?v=20 tags the round's byte-delta) + the paired desktop release ride
this ref under the shared-feature law. Version: package.json 0.4.1.70 →
0.4.1.71. (The second latent red — the M7 dashboard battery's stale /api/rail
twin gate, missed by M9's own amendment — is desktop test-side and is fixed in
hibana-desktop's own session with the recorded M9 decision's own shape.)

## Session M12 — the Tier-3 clients round part 1: the S05-class stamping migration (2026-12-12)

The desktop program's first real sync-contract round (decision 138's ladder,
RECON §39.2's recorded three-session shape — this is the SOURCE half):

1. THE MIGRATION (migrations/0007_tasks_payments_stamps.sql — the 0007 gap is
   ORIGINAL and this round fills it deliberately, re-uniting the client
   family's stamps with the migration that created the family in 0006):
   `ALTER TABLE tasks/payments ADD COLUMN updated_at TEXT` (additive + nullable,
   the 0061 law — safe in both deploy orders) + the COALESCE backfills
   (completed_at→created_at / paid_at→created_at, never a fabricated clock) +
   the rule-9 indexes (idx_tasks_updated, idx_payments_updated).
2. THE S05 SEAMS (src/routes/module.ts): every visible mutation now stamps —
   task create (updated_at == created_at), PATCH done, PATCH title, payment
   create, PATCH status; and the two hard-DELETE routes (RECON §39.2's SYNC
   FACT: they were bare) gain the tombstone seams in the dev_task precedent's
   shape (pre-read gates the ledger to real rows — the {ok:true} contract for a
   missing row is UNCHANGED, no phantom tombstones; DELETE + writeTombstone in
   ONE cfg.db.transaction; TombstoneEntity gains 'task' | 'payment').
3. THE `clients` SCOPE (delta.ts + delta-collections.ts + sync.ts): the sixth
   scope, appended LAST so every pre-M12 desktop's explicit five-scope pulls
   and cursors stay valid verbatim; two DELTA collections (tasks + payments,
   the dev_tasks precedent — project-joined user scoping, explicit column
   allow-lists, no deleted_at filter); absent scope = all six (the desktop
   never sends absent; its Go engine iterates only known collections and
   ignores unknown tombstone entities — verified in the desktop repo before
   this round shipped). No whole-table collections ride the scope.
4. THE PROOF: the new battery src/tests/sync-clients-stamps-m12.test.ts — 23
   tests both adapters (the stamp moves on every arm, the missing-row DELETE
   stays quiet, the in-tx tombstones, the scope serve + allow-lists + the
   strict-since cut + the omission law + the six-scope absent answer + user
   isolation both ways + the tombstones-not-scope-filtered law + the 400
   vocabulary guard + THE UPGRADE ARM: a real 0006-era DB with legacy rows
   upgraded by the real runner — the backfill fills the rows' own moments and
   the endpoint serves the family) — 23/23 green. Full verify: 138 files /
   1405 tests + the gates (escape-lint, bundle-size, precache, cache-bust
   [no JS/CSS touched — the gate's own skip], css-bundles, i18n 1909/1909,
   portability, fn-shape [the module.ts L26→L27 allowlist re-anchor — the
   import line moved the pinned handler, the body untouched], boundaries,
   smoke).

Deploy ritual (the 0074 shape, executed 2026-12-12): pre-migration Time-Travel
bookmarks dev `0000193b…` + prod `0000327e…` (§9, both at schema 75) → 0007
applied + registered on BOTH D1s AHEAD of the code push (both DBs schema 76;
the read-only verify GREEN: the columns live, the backfills complete [both
families zero rows — the client-work family is young; drift 0], both rule-9
indexes present) → the fresh-sandbox continuation re-ran the full ladder green
first (verify 138 files / 1405 tests + all eight gates: cache-bust skip-PASS,
precache, css-bundles, i18n 1909/1909, escape-lint, bundle-size, portability,
fn-shape, boundaries) → push dae2fc6..ec1df37d → CI 48999537374 GREEN (the ci
job + both e2e shards) → CD 49000757326 GREEN (dev deploy → dev probe → prod
deploy → prod probe) → the release lane cut v0.4.1.72 (run 48999537393). NO
public JS/CSS/HTML byte changed; the only wire deltas are the additive JSON
keys (updated_at on client rows), the two new tombstone kinds, and the new
scope — all invisible to the pre-M12 desktop (verified live below).

Live real-call verify (BOTH workers, 19/19 each, zero residue): the health
probe {ok:true, schema_version:"76"}; the absent-scope six-family answer +
the pre-M12 five-scope pull verbatim + the clients scope; the client-supplied-
id creates (project + task + payment, 201s) + the {ok:true,duplicate:true}
replay (the projects route's own recorded contract); the delta serving the task
stamp == created_at (one JS `now` for both columns) + the payment's
birth-moment updated_at (created_at keeps its 0006 SQL-default clock — the
same moment, its own ms); PATCH moving the stamp past the pre-patch watermark;
the two hard-DELETEs writing the task/payment tombstones that ride the delta
— and NOT scope-filtered: the five-scope pull sees them too. Verify accounts:
sanctioned throwaway members (email-stamped m12-verify-*), seeded + deleted by
the script (tasks=0 payments=0 project=0 tombstones=0 user=0 sessions=0 on
both DBs). The owner test account answers 401 invalid_credentials on both
workers (one careful attempt each — the recorded credential-rotation class,
the S06 C3 finding verbatim: the prompt's password is stale, the owner's own
login is the truth).

The desktop same-round ride (the re-pin to this ref + the paired release
through the merge law) is hibana-desktop's own half, recorded there. Version:
package.json 0.4.1.71 → 0.4.1.72.

## Session M16 — the reports/hurdles family's S05-class stamping half (2026-12-13)

The desktop program's second sync-contract round (decision 138's ladder, rung
2 — RECON §48's evaluation verdict: hurdles was the family's ONE unstamped
table; backlog_docs was born stamped in 0033 with its S04 tombstone already
riding the delete, needing only the scope registry entry):

1. THE MIGRATION (migrations/0077_hurdles_stamps.sql — the additive-only twin
   of the approved 0007 round, under Ali's explicit written approval per rule
   4): `ALTER TABLE hurdles ADD COLUMN updated_at TEXT` (additive + nullable,
   the 0061/0007 law — safe in both deploy orders) + the COALESCE(solved_at,
   created_at) backfill (a row's last real moment, never a fabricated clock) +
   the rule-9 index idx_hurdles_updated (the "moved since the watermark" scan's
   hot filter).
2. THE S05 SEAMS (core/hurdles.ts + the MCP twins + journal.ts): every visible
   mutation stamps — the create (updated_at == created_at, the birth moment),
   the drag-reorder, both PATCH arms (status + text); the hard-DELETE gains the
   tombstone seam in the dev_task precedent's shape (pre-read-gated, same-tx
   writeTombstone, the {ok:true} contract kept); the MCP twins (addHurdleCore
   + setHurdleStatusCore) stamp identically; the MCP undo of add_hurdle writes
   a hurdle tombstone for EVERY created id in one tx; journal.ts's
   NO_VERSION_TABLES drops 'hurdles' — the undo RESTORE now stamps (a restore
   IS a visible mutation).
3. THE `reports` SCOPE (delta.ts + delta-collections.ts + sync.ts): the
   seventh sync scope, appended LAST (decision 149b's contract — every
   pre-M16 desktop's explicit six-scope pulls + cursors stay valid verbatim);
   two DELTA collections — hurdles + backlog_docs, explicit allow-lists, the
   clients project-join scoping precedent, no whole-table sets.
4. THE PROOF: the M16 battery src/tests/sync-reports-stamps-m16.test.ts (547
   lines, the M12 battery's shape) — verify 139 files / 1434 tests + every
   gate green (re-run green in this session at the push).

Deploy ritual (the 0074/M12 shape, executed 2026-12-13 under Ali's written
approval — option A, the entire round): pre-migration Time-Travel bookmarks
dev `0000196d…` + prod `000032e7…` (§9, both at schema 76) → 0077 applied +
registered on BOTH D1s AHEAD of the code push (both DBs schema 77; the
read-only verify GREEN: the column live + nullable, the backfill complete
[zero NULLs — the family measured ZERO rows on both DBs, the young-family
class M12 recorded], the rule-9 index present, 86 tables byte-identical, zero
transient drift) → the full ladder re-run green (139 files / 1434 tests) →
push 1ecdcb9c..3a99f7dd → CI 49122400172 GREEN → CD 49123668747 GREEN (dev
deploy → dev probe → prod deploy → prod probe) → the release lane cut v0.4.1.73
(run 49122400156, published 2026-12-13T14:36:06Z). NO public JS/CSS/HTML byte
changed — the only wire deltas are the additive JSON keys (updated_at on
hurdle rows), the hurdle tombstone kind, and the new scope — all invisible to
the pre-M16 desktop.

Live real-call verify (BOTH workers, 22/22 each, zero residue): the health
probe {ok:true, schema_version:"77"}; the absent-scope seven-family answer
(hurdles + backlog_docs serve alongside the whole-table families) + the
pre-M16 six-scope pull verbatim (hurdles/backlog_docs NOT served —
append-last proven live) + the reports scope; the hurdles composer's
client-supplied birth stamp (updated_at == created_at, a two-line batch);
the backlog doc create serving with its stamp; the strict-since cut (the doc
served after its watermark, no hurdle drift); the PATCH (solve) moving the
stamp past the pre-patch watermark; the hurdle DELETE + the backlog-doc
DELETE writing their tombstones that ride the delta — and NOT scope-filtered
(the six-scope pull sees them too); zero residue (hurdles=0, tombstones=0,
user=0, sessions=0, project=0 on both DBs — the user delete cascades the
family). The owner test account's 401 is the M12 recorded rotation class,
carried forward.

The desktop same-round ride (the re-pin to this ref + the mirror + the
reports page + the paired release through the merge law) is hibana-desktop's
own half, recorded there. Version: package.json 0.4.1.72 → 0.4.1.73.

## Session M17 — the canvas/whiteboard family's code-only stamping round (2026-12-14)

The desktop port's canvas/whiteboard rung (hibana-desktop RECON §49), run
web-first under this repo's own protocol: the family was evaluated BORN
STAMPED (0005's own updated_at is the LWW key — no migration, no approval
ritual), so the round is CODE-ONLY: the eighth sync scope 'canvas' (ONE
delta collection over canvas_elements — the 19-field allow-list, direct
user_id scoping, both boards riding the one table, appended LAST per
decision 149b) + the 7-day sweep's S04-class tombstone seam
(sweepDeletedElements: pre-read-gated, same-tx, deletedAt = the row's own
soft-delete moment, 200-row chunks) + the 28-test both-adapter battery
(sync-canvas-stamps-m17.test.ts). verify 140 files / 1462 tests + every
gate green (fn-shape's canvas pin re-anchored L82→L83 — the M12
precedent's class; the seam lives in its own 15-line helper under the
bar). Deployed: CI 49176798286 + CD 49177995584 + the release lane cut
v0.4.1.74 — all green; both workers health {ok:true, schema_version:"77"};
the owner test account answers 401 invalid_credentials (the recorded
rotation class — the auth'd live arms ride the desktop battery's localnode
at the same pin the CD deployed). ZERO public JS/CSS/HTML bytes changed.

The desktop same-round ride (the re-pin to this ref + the mirror v11 +
the conflict model + the Lane B arms; the page embeds split to the
desktop's M17b) is hibana-desktop's own half, recorded there. Version:
package.json 0.4.1.73 → 0.4.1.74.

## Session M21 — the project-detail family's S05-class stamping half: the mirror-v12 round, web-first (2026-12-14)

The named revisit of the certified mandate (decision 66's fold — links +
screenshots + project_history_log), opened under AGENTS.md §3's ritual: the
audit written first (the desktop repo's docs/audits/2026-12-15-mirror-v12-
audit.md), the owner's three answers at the ask-clarify ritual recorded as
the desktop's decisions 158/159 (the migration's written approval, the M16
slicing, the 'detail' scope name), the spec docs/specs/mirror-v12.md, then
the build.

1. THE VERDICT (the audit's): links + screenshots are the S05 class
   (unstamped with update arms — 0078); history is born-stamped append-only
   (code-only); links' bare delete gets the tombstone seam (the hurdles
   pattern); screenshots' deletes already tombstone (S25-era).
2. THE ROUND: migration 0078 + the seams (links create/PATCH, screenshots
   upload/caption/resolved/task-pin/self-heal through the fn-shape helper) +
   the 'link' entity + the ninth scope 'detail' (three delta collections,
   JOIN-scoped, history's watermark = created_at) + THE DUAL-SERVE FINDING:
   screenshots already rides the kanban whole set — the set's allow-list
   gains the additive updated_at key so both serves agree on the LWW key.
3. THE RITUAL: bookmarks dev 000019bb + prod 00003367 at schema 77 → 0078
   to both D1s ahead of the code (the wrangler CLI's migrations-apply proved
   unusable — the ledger's 0067-0077-era entries record without the .sql
   suffix so the CLI re-applies them and dies on the duplicate-column;
   the owner's own d1-migrate.mjs remains the one path) → the read-only
   verify GREEN (zero NULLs; dev 0/0/1 rows the young-family; prod 1/20/806
   all stamped; both indexes; 93 tables unchanged) → the push dedc5394 (the
   version bump riding the code commit, the M17 shape) → the release lane
   green → THE RELEASE v0.4.1.75 CUT.
4. THE PROOF: the M21 battery (31 tests, both adapters) + verify 141 files
   / 1493 tests + every gate green; CI 49392493771 + CD 49394950528 +
   the release lane 49392493752 all green at dedc5394; both workers
   health {ok, schema 78}; the live login 401 — the recorded rotation
   class, ONE attempt.

The desktop half rides M22 behind the desktop repo's NEXT-SESSION-PROMPT
(the re-pin to this ref, the mirror v12, the page, the PARITY flips, the
v0.1.97 release).

Credentials used, not stored.

## Session M23 — the create-dedupe round, web half: the 409-on-client-id contract reaches the detail family (2026-12-15)

The owner's four-part order at the standing-state prompt (A the dedupe → B
the canvasPromos fix → C the settings family → D the notifications page,
one by one, split across sessions per the session-size law). Part A this
session, web-first under the shared-feature law; the desktop consumption
half is M24 behind a start prompt. The audit + spec + D-161/D-162 landed in
the desktop repo first (docs/audits/2026-12-15-create-dedupe-audit.md +
docs/specs/create-dedupe-409.md, full-port c45d8f3).

1. THE CLASS (the audit's): the detail family's three creates carry the
   transport-unknown risk — hurdles (the schema's id the route IGNORED,
   server-minted per line: a replay mints a SECOND visible row) +
   backlog docs (id-less grammar, server-minted: same) + links (the
   grammar carried the id but rode UNGUARDED: a replay answered 500 on
   the PK — the stuck-badge form, D-161's close).
2. THE CONTRACT (the S05 §8.2.2 law, the existing idempotencyVerdict
   service, project scope): 'mine' → 200 with the create's SAME body
   shape + duplicate:true (never a second row, no phantom project
   re-stamp); 'foreign' → 409 id_conflict (never confirms existence);
   'absent' → byte-identical, the client id canonical. Route grammar:
   the id-bearing hurdles create is SINGLE-LINE (D-162 — id + multi-line
   answers invalid_input; the htmx replay arm re-renders the list at
   200); the replay arm rides a module-level helper (hurdleReplayArm,
   the devTaskReplay fn-shape-bar shape).
3. THE PROOF: the M23 battery (detail-create-dedupe-m23.test.ts, 6 tests
   both adapters, green ×2) + verify 142 files / 1499 tests + every gate
   green (tsc · eslint · vitest · prod build · portability · fn-shape ·
   boundaries).
4. THE RIDE: the push 9fae0e31 (the version bump 0.4.1.76 riding the
   code commit, the M17/M21 shape) → CI 49465917788 + CD 49467389934 +
   the release lane 49465917809 ALL GREEN → THE RELEASE v0.4.1.76 CUT
   (published 2026-12-15T04:48:32Z) → THE LIVE PROBES: both workers
   health {ok:true, schema 78} (prod hibana.ir + dev
   hibana.aliassadi.workers.dev); the three routes route-live on both
   workers (unauth + Origin → 401, the auth gate intact; without Origin →
   403 the T6 gate); the login arm 401 invalid_credentials — the
   recorded credential-rotation class, ONE attempt (the M17/M19/M20/M21
   finding verbatim: the live authed verify of the 409 arms rides the
   local battery + the CI lane — the honest shape).

The desktop half (M24): the re-pin to this ref (the twins together),
the backlog-doc create payload's id key, the localapi guard arms for
byte-parity, the differential + probe arms, the release through the
merge law.

Credentials used, not stored.

## Session B — the canvasPromos [object Object] fix, web half: the detail fragment's backlinks block renders the real rows (2026-12-15)

The owner's four-part order, part B — landed ahead of M24's single re-pin
per the owner's own call at the M24 open (one re-pin carries both the
create-dedupe consumption and this fix; the M24 prompt's own question,
answered by the owner before the work began).

1. THE BUG (the M22b differential battery's own find, mirrored verbatim
   under the byte-parity law): detail-helpers.ts interpolated the htmlx
   html tag's SafeHtml OBJECT into the page's PLAIN template literal —
   String(SafeHtml) renders '[object Object]', so the whole
   promoted-from-canvas block was literally that 15-byte token whenever
   promos existed (the backlinks' HTML never reached the wire; the empty
   arm rendered empty, so the bug only showed on projects WITH promoted
   canvas notes).
2. THE FIX (the file's own idiom — every sibling block is a plain
   template literal): the block drops the html tag for a plain backtick
   template, the map gains .join('') (a plain template interpolates
   arrays with commas; the html tag joined them recursively), icons pass
   through raw + user text esc()ed exactly as
   tagChips/boardPreview/shots/history do, and the now-unused htmlx
   import goes with it (its only use in this file — dashboard.ts's own
   htmlx use is the correct end-to-end compose + toString shape,
   untouched).
3. THE PROOF: the B battery (src/tests/canvaspromos-backlinks-b.test.ts,
   3 arms × both adapters = 6 tests, green ×2 CONSECUTIVE — the real
   backlinks block with the raw pencil icon + the escaped 60-char slice +
   both rows JOINED, the notebook board's /whiteboard.html href, the
   empty arm stays empty, and never '[object Object]') + verify 143
   files / 1505 tests + every gate green (tsc · eslint · vitest · prod
   build · portability · fn-shape · boundaries).
4. THE RIDE: the push 77dc7084 (the version bump 0.4.1.77 riding the
   code commit, the M17/M21/M23 shape) → CI 49554451230 + CD 49556675263
   + the release lane 49554451275 ALL GREEN → THE RELEASE v0.4.1.77 CUT
   (published 2026-12-15T13:45:25Z) → both workers health {ok:true,
   schema 78} (re-probed 2026-12-15T14:11Z). ZERO public JS/CSS/HTML
   bytes (the fragment is server-rendered); the served GET
   /api/projects/:id fragment bytes CHANGE for projects with promoted
   canvas notes — the desktop's byte-exact canvasPromosBlock mirror
   updates in M24's same round.

The desktop half (the canvasPromosBlock Go mirror at the same re-pin)
rides M24's own round, behind the desktop's NEXT-SESSION-PROMPT.

Credentials used, not stored.

## Session M25b — the D-06 settings family's web half: the AP-32 trash-sweep stamps (2026-12-15)

The owner's four-part order, part C's first build slice — the M25 ritual
(the audit + the spec + the owner's four answers D-166…D-169) closed in
the desktop repo; this session executes the spec's web half, the smallest
seam the offline story needs.

1. THE SEAMS (the audit's §3 find — the tree's ONLY unstamped
   null-outs): settings.ts's two trash arms swept attached quick_notes
   without stamping them — the purge arm's `UPDATE quick_notes SET
   project_id = NULL WHERE project_id = ?` (:291) and the empty arm's
   user-scoped twin (:316). Every sibling null-out in the tree stamps
   (categories.ts:192, projects/index.ts:659, vault/folders.ts:188,
   mcp/undo.ts:247/:264), and quick_notes is a DELTA family — a desktop
   holding an attached note never learned the attach was gone: the
   note's attach chip pointed at a purged project forever, until the
   note's own next edit. Both sweeps gain `updated_at = ?` (the S05 seam
   class, one statement covering every affected row — the v0.4.1.78
   bytes the desktop half's local truth mirrors byte-for-byte).
2. THE PROOF: the M25b battery (src/tests/sync-trash-stamps-m25b.test.ts,
   2 arms × both adapters = 4 tests, green ×2 CONSECUTIVE — the purge
   arm: a trash purge of a soft-deleted project with attached notes
   moves the swept notes' updated_at past a pre-pull watermark AND the
   strict-since delta re-serves them with project_id null while a
   live-project attach stays quiet, the answer keeping the wire's own
   {ok,kind,id} shape; the empty arm: every purged project's attached
   notes sweep + stamp in ONE transaction, the delta re-serves them all,
   the answer keeping the {ok,purgedProjects,purgedNotes,purgedTodos}
   counts shape) + verify 144 files / 1509 tests + every gate green
   (tsc · eslint · vitest · prod build · portability · fn-shape ·
   boundaries).
3. THE RIDE: the push 7f6e8fe3 (the version bump 0.4.1.78 riding the
   code commit) → CI 49609341626 GREEN + the release lane 49609341538
   GREEN → THE RELEASE v0.4.1.78 CUT (published 2026-12-15T17:59:57Z).
   THE CD FIND (recorded for every future round): the CD run 49613302613
   died at "Deploy to DEV" — wrangler 4.149.0's deployments POST
   carries `code_update_strategy:{mode:"deferred",max_delay:300}` and
   the Cloudflare API answered an intermittent 500 (code 10013,
   reproduced 5× against BOTH scripts while the platform's status page
   read "Partially Degraded Service" — the Workers event-subscription
   incident window; the SAME payload WITHOUT the deferred field
   succeeds). The deploys completed MANUALLY: dev via `npm run deploy`
   (version 5c3ca199), prod via the manual CF API deployments POST over
   wrangler's uploaded version 74bfe913 (deployment 5c3e4ce9 at 100%) +
   the zone purge → both workers health {ok:true, schema 78} re-probed
   (hibana.ir + the dev worker, 2026-12-15T18:35Z).
4. ZERO public JS/CSS/HTML bytes; NO migration (the audit's rule-4
   ritual not triggered); no wire delta beyond the stamps — invisible
   to every pre-M25b client.

The desktop consumption half (the re-pin to this ref + the 4th chrome
entry + the composing trash arm with the age-out filter + the queued
PATCH/purge/empty/avatar arms + the differential battery + the F-7 lane
line; NO release) rides the desktop repo's own M25b session; then M25c
(the page embed + the probes + the PARITY flips + the v0.1.99 release),
then the owner's order part D (decision 133's notifications page).

Credentials used, not stored.

## Session M29/S1 — the M28 polish round's web board round: the lane fold + the head "+" + the syncing glyph swap (2026-12-19)

The M28 ritual's first build slice (the spec docs/specs/polish-round-m28.md §S1,
the audit docs/audits/2026-12-18-polish-round-audit.md, the round's record RECON
§63 — the web-first law: the board family's bytes land HERE, the desktop consumes
them through S3's re-pin). The open-of-session verification: web main 6fede563
(the docs tail on the pin 7f6e8fe3 = v0.4.1.78), the pin-vs-main diff re-verified
EMPTY at the open.

1. THE LANE FOLD (item 4 — the owner's ask: folding Ideas "to have more
   space"): every standalone-board lane head gains a [data-db-col-fold] chevron
   (the project board's S175/S176 grammar VERBATIM — leading the head, ▼ open /
   ▲ flipped, aria-expanded + aria-controls="db-tasks-<st>"); folding hides the
   cards + the bottom add row + the head action cluster and shrinks the lane to
   a 2.6rem vertical rail (rotated bottom→top title, count at the foot), the
   freed width going to the open lanes through the .db-cols[data-any-folded]
   FLEX SWITCH (the grid's equal tracks cannot shrink per-lane; flex 1 1 11rem
   distributes the same geometry — live-verified: 238px → 288px open lanes with
   one folded, back to 5×238 unfolded — the grid path stays byte-identical when
   nothing is folded). Persistence: the board-scoped 'hibana-db-cols-collapsed'
   store (the hibana-pd-cols-collapsed pattern — a JSON lane-key array,
   try/catch-guarded; the db- prefix keeps the two boards' folds independent),
   re-applied at render's + renderColumn's tails (the focus dim's own law —
   survives reloads, creates, moves, filter re-renders) + the drop-unfold law
   (a card dropped on a folded lane unfolds it — the S175 rule).
2. THE HEAD "+" (item 7): every lane head gains a ghost + icon-button
   (db-col-add) on the SAME delegated data-add → openEditor path the bottom add
   uses — zero new seams, zero new fetches. Renders with focus mode on AND off
   (outside the focus.enabled ternary — battery-pinned). i18n EN + FA
   (db.addTaskHead + db.foldLane, parity 1911/1911).
3. THE SYNCING GLYPH SWAP (item 6's web half): chip-render.js's
   SYNC_ICONS.syncing is now the EXCHANGE shape (the up/down arrow pair —
   push+pull), retiring the double-arrow refresh glyph that read as a refresh
   (the M28 audit's find: the desktop toolbar's Sync + Refresh carried
   BYTE-IDENTICAL glyphs; the desktop Sync CTA's own swap rides S4). The badge
   family stays four-distinct — battery-pinned.
4. ITEM 3'S WEB REPRODUCE (the reproduce-first law): run live on the local Node
   server (schema 78, a seeded user + project) + a real browser session — the
   three add paths (bottom data-add, the new head +, the enlarge sheet's
   quick-add) NEVER auto-enter focus (each arm verified: the editor opens, the
   task lands, focusState.focusedStatus unchanged); the ONLY auto-entry is the
   DESIGNED S237 §1.5 load auto-restore when the owner's own toggle is ON
   (live-verified) — the honest classification: the owner's toggle state + the
   stay-open sheet, NOT an add-path bug. D-174's default A (the sheet STAYS OPEN
   after an Enter quick-add — the batch-capture grammar) re-verified live; the
   reproduce does NOT fork, so no question is owed; the desktop verify rides
   S3/S4.
5. ITEM 5'S WEB CHECK (D-176 — reproduce-decides): NO web collision of the
   owner-named class. The web /kanban's edge rail is the compact ICON form
   (64px, labels display:none — no hover label growth), off-canvas by default
   (z 38 under the popover's z 80), display:none below 1025px. The collision
   the owner named is the DESKTOP's label-growing rail — the offset is S3/S4's
   desktop amendment per the spec's own slicing. Recorded, zero web bytes.
6. THE VISUAL PROOF: FA/RTL + EN/LTR, light + dark, desktop + 390px — the chevron
   + the + render on every head at every width (the <800px rule hides only the
   focus pair); the folded rail 42px with the count + flipped chevron visible;
   the mobile .db-board scroll intact; ZERO page errors + ZERO console errors.
7. THE CARRIERS + THE GATES: board-page.js v39 + devboard.css v49 (20 pages) +
   board-bundle v5 + projects-bundle v5 (regenerated, check-css-bundles green) +
   chip-render.js v15 (2 pages + 2 injector literals) + i18n-en v120 + i18n.js
   v173 (27 pages) + i18n-fa v114 (lazy) + sw.js hibana-v477 (PREVIOUS chain
   intact). check-cache-bust green (all 9 modified files consistent). THE
   PRECACHE BUDGET RAISED 2396→2404 KB per the gate's own written-reason
   instruction (the fold grammar + the head markup + the 2 i18n keys measured
   2398 KB — deliberate feature growth, the owner's named frictions).
8. THE PROOF: the M29 battery (src/tests/board-fold-m29.test.ts, 17 tests —
   the fold module, the store separation, the markup, the both-tails re-apply,
   the drop-unfold, the CSS shapes + the flex switch + the unchanged grid path,
   the head + on the same data-add contract, the exchange glyph + the
   four-distinct family, the i18n pair, the uniform carrier bumps, the sw
   chain, AND item 3's no-auto-enter record pinned byte-wise) + the re-pointed
   ladder (task-view-s238 + focus-mode-s237 + sprint-ui-s243/244/245/246 +
   acceptance-s247 — the carriers-move-with-the-bump pattern) + verify 145
   files / 1526 tests GREEN ×2 CONSECUTIVE + every gate green (tsc · eslint ·
   vitest · prod build · portability · fn-shape · boundaries · escape-lint ·
   bundle-size · precache · cache-bust · css-bundles · i18n parity 1911/1911 ·
   smoke).
9. ZERO migration, ZERO schema bytes, ZERO wire changes — the fold is
   client-owned localStorage; the glyph + the markup are pure render bytes.
   ZERO desktop bytes (the desktop consumption rides S3's re-pin).

The next slice: S2/M30 — THE WEB SHARED-CHROME ROUND (item 8 the
DELETE-button sweep + the base.css belt + the EN/FA visual regression; item
10-web the dashboard activity de-chip), behind the desktop repo's M30 opener;
then S3/M31 the desktop home round (the re-pin + items 1/2/10-Go-twin/11);
then S4/M32 the desktop polish + the v0.1.102-desktop release.

Credentials used, not stored.
