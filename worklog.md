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

## Session S274 — MCP v2 Phase 2: the JOURNAL — writers, undo cores, hard_delete_item, sticky + folder tools (2026-12-01)

**The round:** Phase 2 of HIBANA-MCP-TOKENS-SPEC.md §16 (baseline re-verified first:
clean tree at 86b072ea, tsc 0, eslint 0, vitest 1149/1149 — the S273 pin). The
session delivered the whole Phase-2 slate: the mcp_actions writers, the undo cores,
the V8 hard-delete tool, the sticky area, the folder tools, the whoami/inbox/sweep
additions, and the 20-test matrix that pins it all.

**The journal service (src/services/mcp/journal.ts):** `journalAgent` (one row per
mutating agent action: born undo_state='open' with the hard 7-day window stamped
T3; failures swallowed — the auditMcp precedent), `journalAgentTx` (the
transactional form so hard delete journals INSIDE its delete transaction — V8's
"the snapshot IS the recovery, it can never lag the delete"), `journalUser` (V10:
actor 'user', born not_undoable per T7, "You (web)" / "You (desktop)" labels with
the §12.2 X-Hibana-Client + Go-http-client UA attribution helper), the T6 cap
(256KB/entry → not_undoable with the reason in the summary), and `pruneJournal`
(the T3 window flip + JSON prune + the 90-day row delete).

**The dispatch-layer hook (src/routes/mcp/journal.ts):** spec §11's "one place" —
dispatchTool snapshots the target BEFORE the run, re-reads it after, DIFFS, and
journals. Creates carry the full new row; the task soft-delete (row gone to the
archive shelf) carries the full BEFORE row (the re-insert recovery); updates/moves/
status changes carry exactly the changed fields' old+new values + after_version
(T4). Skips: dry-runs, idempotent replays (journalSkip — no double journaling),
self-journaled tools, denials/errors, empty diffs. Approval-applied writes journal
at APPLY time for free — the approve path re-dispatches through the same seam.
add_hurdle journals ONE create row carrying every id (journalNote) so its undo
removes all the lines.

**The undo cores (src/routes/mcp/undo.ts):** version-checked (after_version vs the
live row → 409-shaped conflict WITH what changed + current version), force flow
(the undo row's before_json IS the current state captured pre-apply — so even a
force-undo is itself undoable, T4), undo-of-undo chains (undoing a kind='undo' row
restores its before_json), per-kind restores through the app's own semantics:
create → the module delete cores (task → the archive shelf), update/move/status →
field restore + the project history row, soft_delete → the trash restore (the task
case: full-row re-insert + DELETE the project_archives row in one tx — the shelf's
own restore, byte-exact), hard_delete → re-insert from the full snapshot (V8).
User rows refused (T7); the window gate flips stale rows to 'expired'.

**hard_delete_item (V8, src/routes/mcp/harddelete.ts):** immediate on ANY grant
mode (the engine pins it; the test proves it never pends even on approval-mode
grants), gated by the per-area hard_delete verb (a sticky-only grant gets
HARD_DELETE_NOT_ALLOWED on a task — the live smoke proved the routing), projects
refused (V9), and the full-row snapshot journaled in the SAME transaction as the
DELETE. Per-type semantics mirror the app's own erase paths exactly (RECON §12.4):
task = the web delete minus the shelf (tags cascade, usage refreshed, history
logged), todo = the sadhana /hard satellites purge, idea = the sparks force-delete
(bytes best-effort, archives swept), note/sticky = the row, gone.

**The sticky area (V7):** quicknotes-cores.ts — the /api/notes write cores
extracted behavior-neutrally (the S257 precedent) so the widget AND the MCP tools
write through ONE data path; the web routes rewired onto them.
list_sticky_notes/get_sticky_note (cursor-paginated, parsed list items) +
create_sticky_note (note/list modes)/update_sticky_note as write tools; delete
rides delete_item with the new target_type 'sticky' (V8: pends → approve → the
quick-notebook trash).

**The folder tools (V11 — the recorded v1 gap):** create_folder/rename_folder for
notes (note_folders, the POST/PATCH /api/vault/folders shapes) and ideas
(spark_folders), area routed per call; visible with notes OR ideas write. Undo
restores renames; undoing a create removes the folder the app's way (unfile, never
destroy).

**The rest of the slate:** whoami's additive `verbs` key (the full normalized
matrix — RECON §12.1's pin: legacy keys stay); the inbox markings (§12 — every
proposal now carries grant_name + approval_mode, so Ali always knows which token
is asking, direct-mode soft deletes included); mcpSweep's journal pruning rides
the existing cron/lazy wiring (additive result fields); toolVisible gained the
'folders' kind; MCP_SERVER_VERSION + package → 0.4.1.61.

**The matrix (src/tests/mcp-journal.test.ts, 20 tests):** record-on-every-mutating-
path (attribution, before/after, the ~7d window, the DIFF shape); no journal on
reads/denials/dry-runs/replays; per-kind undo round-trips (create→trash,
update→fields, move→column, status→back+history, soft_delete→restored incl. the
task shelf re-insert, hard_delete→byte-exact re-insert); conflict + force +
the force-undo-is-undoable chain; expiry sweep (window flip, JSON prune, 90-day
delete); user rows born not_undoable + refused; the 256KB cap; V8 pins (immediate
on direct AND approval modes, tool hidden without the verb, delete_item pends on
direct grants); sticky round-trip + isolation; folder round-trips + undo; whoami's
verbs key; the inbox markings. vitest 1149 → **1169**.

**The live smoke (the Phase-2 milestone):** the real Node server booted on a temp
DB (schema 72), the real /mcp endpoint over the wire — whoami's verbs key,
create_sticky_note, hard_delete_item (deleted=true + the 7-day recovery window),
delete_item pends (V8), folder create/rename, and the undo round-trip through the
service. The smoke CAUGHT A REAL BUG: spark_folders has no updated_at column and
the undo restore stamped one → SQLite error. Fixed (NO_VERSION_TABLES guards both
versionOf and restoreFields) + pinned by a new regression assertion. Also caught
make-zip.mjs breaking on the em-dash evidence filenames (git ls-files quote-display
→ literal-quote paths): fixed with the NUL-terminated `git ls-files -z` form.

**Phase 2 ritual:** node --check sw · tsc 0 · eslint 0 · vitest **1169/1169** ·
build · portability · fn-shape (the sticky/folder/harddelete/journal containers
split into ≤60-line run bodies; the quicknotes /archive allowlist entry re-pinned
at its shifted line — body byte-identical) · boundaries · escape-lint · i18n
parity 1823/1823 · cache-bust (no public/ change) · css-bundles — all green;
secrets scan clean over the staged diff; commit 2d728711 + push (CD auto-deploys
both workers onto the already-migrated schema 72 — no window); the zip ritual
(hibana.0.4.1.61.zip → the upload/download folders, integrity OK).

**Next (session 3):** Phase 3 — user-action instrumentation of the six areas' web
routes (V10, journalUser after success, the §12.4 inventory) + the admin API v2
(the matrix editor endpoints, GET /activity merged timeline, POST /activity/:id/
undo, /overview's reversibleNow) + their unit tests.

---

## Session S275 — MCP v2 Phase 3: user-action instrumentation + the admin API v2 (2026-12-01)

**The round:** Phase 3 of HIBANA-MCP-TOKENS-SPEC.md §16 (baseline re-verified first:
clean tree at 97d18732, tsc 0, eslint 0, vitest 1169/1169 — the S274 pin). The
session delivered the whole Phase-3 slate: the V10 user-action instrumentation of
the six areas' web routes (the RECON §12.4 inventory) + the admin API v2 (the
verb-matrix grant endpoints, the merged /activity timeline, the undo endpoint,
/overview's reversibleNow) + the 28-test matrix.

**1. The V10 hook (src/routes/userjournal.ts):** journalWebAction — ONE
journal.user() call per mutating web handler, fired after success, before the
response branch. Attribution per §12.2: the X-Hibana-Client header wins, the
Go-http-client UA fallback covers the currently-deployed desktop build, else
"You (web)". Durable per the tools.ts precedent (ctx.waitUntil on Workers,
awaited on Node — no floating promises, and the response never waits on the
journal on Workers). journalUser's own swallow covers the failure contract; the
test proves it with a DROP TABLE mcp_actions mid-harness (the route's exact
response shape unchanged).

**2. The inventory (all 55 mutating handlers, kinds per RECON §12.4):**
projects/index.ts ×16 (spark creates journal into the ideas area as targetType
'idea'; the force-delete arm journals kind hard_delete with the FULL row
snapshot per the RECON note's principle — the table's one-cell "soft_delete"
could not honestly cover the force arm; revive/archive/unarchive →
status_change; the sparks folder/banner + logo ops → update), devboard/tasks.ts
×10 (the WEB task delete is a plain DELETE FROM — kind hard_delete with the
snapshot), sadhana/tasks.ts ×10 (incl. /hard with the snapshot; the restore +
recur-history SELECTs gained `title` for the summaries — additive columns on
the same row read), vault/notes.ts ×7 (purge with the snapshot),
vault/folders.ts ×3 (folder ops → notes-area updates per RECON), quicknotes.ts
×9 (list-item add/toggle/remove carry the item text in the summary — already
parsed). Response shapes byte-identical everywhere; failures/no-ops (404/400,
empty PATCHes, the offline-replay duplicate answer) journal nothing — pinned.

**3. The admin API v2 (§12):** POST/PATCH /grants accept the sparse verb matrix
(zod record<record<boolean>> — a non-boolean verb is a 400; unknown areas
dropped; T1 dependencies, §7.3 availability and the V9 projects guard enforced
by normalizeVerbs) and POST/PATCH + the list rows + /grants/:id/detail RETURN
the full normalized matrix (the checkbox-grid shape); the legacy
levels+preset input still derives (T2's both-columns contract — until the
Phase-4 editor ships). GET /activity — the MERGED timeline: journal rows
(agent + user, actor badges, undo state, parsed before/after) + audit rows
(reads/denials, the grant name LEFT-JOINed), newest-first, 'createdAt|id'
cursor pagination, filters actor/grantId/area/kind/result/from/to. A mutating
tool's ok-audit-row NEVER double-counts: its journal row IS its timeline entry
(the audit side keeps non-ok rows + read-tool ok rows; MUTATING_TOOLS =
writeToolNames() minus list_todos/get_change_status). The denial test CAUGHT A
REAL BUG here: the unfiltered audit side originally missed the
`(a.result != 'ok' OR …)` wrapper, hiding every denial — fixed + pinned.
POST /activity/:id/undo {force?} rides the Phase-2 undoAction core: 200
restored (+undoActionId, the chained kind=undo row) · 409 conflict
(+currentVersion +changed) or already-undone · 410 expired / not_undoable
(user rows land here — T7's rejection) · 404 gone. GET /overview gains
reversibleNow (open+conflicted rows inside their window — the undo badge;
owner undo rows count too, they chain).

**4. The matrix (28 tests, vitest 1169 → 1197):** mcp-user-actions.test.ts (17)
— every inventory row per area with kinds + before/after + areas + target
types, the desktop attribution (both signals), the swallow proof, the
no-journal-on-failures pins; mcp-activity.test.ts (11) — the normalized matrix
round-trip (V9/§7.3/T1 drops + the invalid-verb 400 + the legacy derivation),
the merged timeline (dedup, badges, newest-first), the filters, the cursor
walk, the undo statuses (the 200 round-trip through the core incl. the row
flip + the chain row, the 409 + force, the 410 user/expired, the 404), and
reversibleNow's counting.

**Phase 3 ritual:** node --check sw · tsc 0 · eslint 0 · vitest **1197/1197** ·
build · portability · fn-shape (5 pins re-keyed: quicknotes L101→L102 +
vault folders L23→L24 (import shifts, bodies byte-identical), projects
L413→L414 + L679→L721 (the journal blocks grew them 64→74 / 63→74), devboard
archive-done @L330 NEW (57→63 by the mandated 6-line journal block — the
recorded reason carries it)) · boundaries · escape-lint · i18n parity
1823/1823 · cache-bust (no public/ change) · css-bundles — all green; secrets
scan clean over the staged diff; MCP_SERVER_VERSION + package → 0.4.1.62; the
zip ritual (hibana.0.4.1.62.zip → the upload folder, integrity OK).

**Desktop island:** needs NOTHING this phase (RECON §12.3): desktop writes ride
these same routes and journal as "You (desktop)" via the UA fallback; Phase 6
adds the explicit X-Hibana-Client header to client.go + the i18n trio
re-pin + the hard-delete-never-arrives probe.

**Honest limits:** the /activity merged timeline's kind/area filters exclude
audit rows by construction (audit rows carry no area/kind columns — the spec
§12 filter surface is honored, the honest emptiness is by design); the Phase-2
undo core's WHAT-CHANGED diff covers the action's own fields only (pinned, not
re-litigated — the 409 test expects updated_at, the field the action itself
stamps); e2e group N rides stay Phase 5's lane (D1 write budget — after the
UTC-midnight reset, the v1 lesson).

**Next (session 4):** Phase 4 — the web UI: the token-editor matrix (§13:
animated T1 dependencies, the Protected-areas card, the live plain-language
permission sentence, presets) + the Activity tab (filter chips, actor badges,
the undo confirm sheet with the conflict flow, reversibleNow badge) + i18n
EN/FA + RTL + mobile — public/js/mcp-settings.js + settings.html + mcp.css +
the ?v= cache-bust ritual.

## Session S276 — MCP v2 Phase 4: the WEB UI — the verb-matrix editor + the Activity timeline (2026-12-01)

**The round:** Phase 4 of HIBANA-MCP-TOKENS-SPEC.md §16 (baseline re-verified first:
clean tree at f0cabe33, tsc 0, eslint 0, vitest 1197/1197 — the S275 pin). The
session delivered the whole Phase-4 slate per §13: the token editor becomes the
per-area verb matrix, and the Activity tab replaces the flat audit list — plus the
desktop island trio re-pin (the standing rule; the desktop repo's own session).

**The editor matrix (§13):** 8 areas (projects/tasks/todo/ideas/notes/sticky/
calendar/tags — sticky + tags NEW to the UI, V7/V11) × read/write/soft-delete/
hard-delete checkboxes with the animated T1 cascade in setVerb (checking write
auto-checks read; checking a delete auto-checks write→read; unchecking read
clears the whole row's dependents; the flipped cells pulse — the .is-flash
keyframe), the V9 Protected-areas card above the grid (the exact spec copy: never
hard-delete projects + the keep-it-off-everywhere recommendation), the projects
hard-delete cell DISABLED with its protected title, every ENABLED hard-delete
checkbox in the amber .is-hard tone + the hover/tap nudge, the two delete
columns explaining themselves in one line each (hintSoft/hintHard on the column
headers), the projects row's extra status_change checkbox (S3's separate flag),
the live plain-language permission sentence under the grid (GitHub-style: "This
token can: read X, change Y, permanently delete Z. It cannot change project
status." + the amber warning line whenever any hard-delete box is on), the T9
presets incl. Nothing (readonly = ALL 8 areas read, kanban = projects+tasks
read+write, full = everything except hard-delete+status per T9), and any manual
change flips the preset to custom. The editor rides ONLY the §12 endpoints:
load = /grants/:id/detail's normalized matrix, save = the sparse verbs map to
POST/PATCH /grants (the legacy areas/flags columns stay in sync server-side per
T2; the UI derives allowDelete/allowStatusChange from the matrix), edit
re-anchors a live grant's remaining expiry (never-expiring stays never).

**The Activity tab (§13, riding the §12 merged timeline):** replaces the old
50-row audit table (the /audit endpoint stays for compatibility). The filter
bar = who chips (Everyone/Agents/You) + token/app + area + kind + result
selects + the dual-calendar date filter (Gregorian/Shamsi select; Shamsi input
accepts Persian digits, converts via the vendored jalaali; a bare date reads in
the active calendar's face; the to-side stamps 23:59 for inclusive days) +
clear-filters. Rows = the per-kind SVG icon (create/update/move/soft_delete/
hard_delete/status_change/undo + read for audit rows; hard-delete red, soft
amber, the rest green) · the plain T8 sentence · the actor badge (agent ·
<grant name> vs you · web/desktop — V10, the stored "You (web)" label
surface-translated) · the result badge · relative + absolute time in BOTH
calendars (the row shows the locale's primary, the other calendar rides the
title) · the undo button on agent rows with undoState open|conflicted inside
their 7-day window · the undo-state labels on agent rows (undone/expired/not
undoable — user rows stay quiet: their trash views cover recovery, T7). The
list rides the house max-height + custom-scrollbar dialect; Load-more walks
the cursor. The undo confirm sheet = the before→after diff (12 field pairs,
values truncated at 160 chars) + the per-kind provenance lines (soft deletes
name the approval they rode on; hard deletes say "this log is the only
recovery, for 7 days") + the conflict flow: Restore → 409 surfaces the
conflict block (detail + what changed + the force note) and the primary
button becomes Force restore (T4's force-journals-current stays honest in
the note); 410/404 toast + refresh. The reversibleNow badge on the AI
Access tab (imperative DOM update — the tab bar sits outside the component's
x-data).

**The honest fixes the manual pass caught:** (a) api() nulled the body on
non-OK responses so the 409/410 branches crashed — the body now parses on
every status; (b) the v1 latent bug — the editor's static data-i18n labels
never localized in FA (Alpine renders template x-if content AFTER i18n's
static pass; window.__hibanaLang never existed, so v1's fmtDate was always
Gregorian too) — fixed with localizeDialog() (a guarded re-localize walk on
every dialog open) + document.documentElement.lang as the language signal;
(c) the undo sheet's inner bindings crashed on teardown (null reads of
undoSheet.*) — the sheet now scopes `s = undoSheet` once at creation and
openUndo nulls-then-assigns through a timeout so the x-if subtree re-creates
with a fresh alias; (d) the undo-state labels showed on user rows — now
agent rows only. All four re-proven green in the browser after the fixes.

**The proof:** the local Node-server manual pass with agent-browser (EN+FA,
desktop 1440px + 390px + dark): the matrix render + T1 cascade + amber line +
protected card + the live sentence updates; a real grant created with the
matrix (wire round-trip verified in the DB); the Activity timeline with a real
agent row (a live MCP create_sticky_note through a minted token) + a real
"You (web)" row; the undo round-trip (200 → row 'done' → the note in trash →
the chained kind=undo row); the CONFLICT round-trip (a user edit after the
agent create → 409 → the conflict block + Force restore → 200); the filters
(who, area, the Shamsi date range); the FA pass (RTL, translated labels, the
dual-calendar times "۱۰ آذر ۱۴۰۵، ۱۶:۴۷"); zero console errors/warnings in the
final flows. The full ladder green: tsc 0 · eslint 0 · vitest 1197/1197 ·
build · portability · fn-shape · boundaries · node --check · cache-bust ·
i18n parity 1904/1904. The 9 test re-keys: the SW-version/carrier pins
(v470→v471, i18n-en v116→v118, i18n.js v169→v171, the injector v110→v112 —
the round's own post-bump edits re-bumped the carriers; the pins follow the
final refs). The zip ritual: hibana.0.4.1.63.zip. The desktop island re-pin:
PIN 5a10b036/0.4.1.57 → 47e70cf2/0.4.1.63, the trio + the carrier tags +
needles re-recorded, --check green 58 files (its own commit in the desktop
repo, worklog S276-desktop). E2e group N stays Phase 5's lane.

**Next: Phase 5 — the e2e group N (N1-N7) + the full dev ride + prod smoke
(after the UTC-midnight D1 reset, the v1 lesson), then Phase 6 (desktop
X-Hibana-Client header + the hard-delete-never-arrives probe + docs +
REPORT.md v2).**

**The deploy story (the S276 close-out):** the first CI round on the Phase-4
commit (47e70cf2) FAILED on the SW precache budget gate — the round's own
measured +14 KB (mcp-settings v2→v9 +~9 KB, mcp.css v1→v2 +~4 KB, the ~90
i18n keys × both dictionaries +~12 KB = 2389 KB vs the 2375 KB ceiling) — a
gate the LOCAL verify chain does not run (it lives in ci.yml only; the honest
gap now recorded here). Fixed per the gate's own instruction + the S266
precedent: BUDGET_BYTES 2375 → 2390 with the written reason (ce734cd2). The
CD queue's stale-CI guard then skipped two deploy rounds (a32f68da's chain
stepped aside for the newer in-flight CI; the first CI attempt on ce734cd2
was cancelled by the queue) — recovered by re-running CI (the documented
"CI re-run ⇒ CD redeploys the same SHA" path): CI attempt-2 green, CD's
deploy job green on ce734cd2, both workers live-probed healthy at schema 72,
and the deployed settings surface byte-verified (mcp-settings.js?v=9 +
mcp.css?v=2 wired as the content-hashed /dist refs, the mcp-tab-badge + the
verb-matrix markup present in the served HTML, the i18n.js?v=171 injector
literal reading i18n-fa.js?v=112). The logged-in functional rides stay
Phase 5's e2e lane (throwaway users; the owner's real account was NOT
touched on prod — invalid-credentials observed once, no rows created).

## Session S277 — MCP v2 Phase 5: the E2E group N + the full dev ride + the prod smoke (2026-12-01)

**The round:** Phase 5 of HIBANA-MCP-TOKENS-SPEC.md §16 (baseline re-verified
first: clean tree at a60a0ee3, tsc 0, eslint 0, vitest 1197/1197 — the S276
pin). The deliverable per §15: e2e group N (N1–N7) + the full dev ride + the
prod smoke, throwaway e2e- users only.

**The D1 budget decision (the honest deviation from the standing plan):** the
plan said "scheduled after the UTC-midnight D1 write-budget reset (the v1
lesson)" — but the account's live analytics (the GraphQL d1 dataset) showed
only 16,082/100,000 rows written for the day at session start, so the rides
started immediately. The math held through three dev rides + the prod smoke
(~82K); the FOURTH dev ride (the final green re-ride after the last harness
fix) crossed the line on paper (~103K projected) and waited for the reset —
the lesson re-learned forward: one full dev ride costs ~21K rows written
(the seed's ~600 mutations now each journal a V10 user row too).

**Group N (e2e/mcp/groups/n.mjs, wired after Group M on local+dev; prod-smoke
gains PS-N1/PS-N4):**
- **N1 the matrix round-trip**: a least-privilege kanban-read matrix saves
  through the §12 endpoints (POST /grants with the sparse verbs map), every
  response (create/detail/list) carries the normalized 8×5 matrix, tools/list
  matches EXACTLY (8 tools), write-without-read is dropped (T1 fail-closed),
  projects hard_delete always false (V9).
- **N2 V8 both directions**: hidden+denied without the verb (T1); with it on a
  DIRECT grant the hard delete applies immediately (deleted=true, no
  change_id), the journal row carries the FULL snapshot + open undo, the task
  is gone from dev_tasks + list_tasks + the web board, and the §12 undo
  re-inserts it byte-exact with the chain closed; delete_item on the SAME
  grant PENDS (approve → archive shelf; reject → nothing); an approval-mode
  grant's hard delete is STILL immediate.
- **N3 the sticky area**: create/list/get/update/delete through a
  sticky-scoped token; the delete pends → approves → quick_notes trash; the
  notes token can't see sticky (and back).
- **N4 the timeline on the wire**: the merged agent+user+audit feed, all six
  filters exact (who/area+kind/grantId/result/date), cursor pagination clean,
  reversibleNow ≥ 1, the user row → 410. **N4-ui in a real browser**: badges
  render, the Agents/You chips filter, the token filter isolates (row
  targeting rides two DEDICATED grants — the create summaries carry no
  title, so text-matching is impossible by design), the undo sheet's 200
  round-trip, the 409 conflict block + Force restore → trashed, user rows
  carry no undo, zero console errors (the browser's expected 401/409
  resource-load messages filtered; its API failures captured as evidence).
- **N5 the legacy derivation**: a v1-shaped grant derives write→read+write,
  allow_delete→soft_delete, the status flag → projects-only; whoami keeps the
  v1 keys + gains the verbs matrix; tools/list = 18 incl. delete_item +
  set_project_status + the folder pair + the widened get_change_status.
- **N6 the sweep**: two fresh journal rows fixture-stamped (one expiry-only,
  one expiry + 92-days-old created_at) + the lazy-sweep stamp reset, then one
  real overview read triggers it: the open row flips expired + its JSONs
  prune (summary kept) + undo → 410; the 92-day row is deleted. App-level
  time-travel — the documented deviation (D1 Time-Travel cannot rewind app
  tables).
- **N7 attribution**: the same sticky mutation through the web UI →
  actor_type user "You (web)" not_undoable; through a token → agent, open,
  grant-attributed; X-Hibana-Client: desktop → "You (desktop)"; all badge
  correctly on the timeline.

**The v1 suite re-baselined onto the V8 wire** (the rides had not run since
Phases 1–4 deployed): E2/E3/H2 deletes now pend → approve/reject explicitly
(approveDel + the proposal sweeps); E4's type confusion accepts queued-then-
rejected (both todo→project and task→todo pend under V8 — the ids resolve at
apply time); A1/PS-A1 expected lists gain the V11 folder tools (notes/ideas
write) + the get_change_status widening (T1 30→32, T5 +1, T7 +2); I2's
editor selectors scope to aria-label="Access editor" (the Phase-4 undo modal
is a second .mcp-modal sitting FIRST in the DOM); I6 reads the new .mcp-act
timeline; M-1 retries one transient transport blip; the L2 purge sweeps
mcp_actions.

**The honest journey (what the rides caught):** local ride 1 — the repo's
Playwright wanted browser build 1248 (installed), and a group label with "/"
broke the evidence filename; ride 2 — four real harness gaps (the V8
re-baseline above + N1's detail areas check reading 'none' as undefined);
ride 3 green (105/0/5, K1's full verify 1197 inside the ride, zero residue).
Dev ride 1 (3xw9a3kpx, 102/1) — the house toast sits dead-center and ERROR
toasts persist: after a transient API hiccup it intercepted every click
(fixed: dismiss standing toasts through their real Dismiss button + capture
the browser's 4xx/5xx). Dev ride 2 (5uprgxq5i, 102/1) — the filter-reload
race: a row-COUNT poll passes on the stale list while the filtered fetch is
in flight, so the clean-undo clicked the conflict's row ("already" 409) and
the open sheet's backdrop blocked everything (a live throwaway repro proved
the diagnosis + the fix: wait for the row whose agent BADGE names the grant).
Dev ride 3 (8e8poc5ko, 99/2) — the undo flows green; the final You-chip
check hit the same race class one more way (the unfiltered stale list also
carries user badges — fixed by waiting for the agent rows to disappear) +
one transient wrangler upload hiccup during the purge (the last-resort purge
covered it; residue verified zero by hand; L2 now retries once). **The final
dev re-ride (with both fixes) waits for the UTC-midnight D1 reset — its
result lands in the REPORT's v2 journey table + this worklog's addendum.**

**Prod smoke (a9takkgse): 19 PASS · 0 FAIL · 0 NOT RUN** — the v1 minimal
set + PS-N1 (the matrix round-trip) + PS-N4 (the merged timeline live, the
who filter exact, the user row 410, one agent move undone → the column
restored); PS-R zero probe residue; L1–L4 clean; the 9 real users
byte-identical; the pre-ride Time-Travel bookmark 00002d25 in Changelogs §9.

**The ritual:** docs/mcp/README.md re-written for the v2 surface (the
checkbox matrix + the Activity/undo + the delete semantics match the wire
exactly — the Phase-5 DoD item); REPORT.md gained the v2 section (verdict
first, the honest journey, the wire numbers, the undo evidence, the
deviations); MCP runtime files UNTOUCHED (test + docs only — no version bump
needed for the runtime; the zip ritual rides the package bump below).

**S277 addendum — the mid-session CI catch (the ws advisory):** the pushes
after the prod smoke tripped the CI npm-audit gate on 82d5024a — a FRESH
advisory (GHSA-37g9-w4hg-h9qr, ws 8.0.0–8.22.2 memory-exhaustion DoS via
unbounded automatic pong responses) hit the repo's PROD dependency path
(fabric→jsdom→ws, resolved 8.21.0) — a dependency-tree event, not a code
change. `bun update ws` alone was NOT enough (it bumped only the hoisted
lock entry; the nested jsdom copy — the audited prod path — stayed 8.21.0);
the house fix per the tar/cross-spawn precedent: the package.json overrides
block gains "ws": "^8.23.1", which dedupes every ws resolution (jsdom's
nested copy AND miniflare's exact pin) onto 8.23.1. The audit reproduction
(rm package-lock; npm install --package-lock-only; npm audit --omit=dev
--audit-level=high) reads 0 vulnerabilities; the full verify ladder green
(vitest 1197/1197 with the override — jsdom/fabric tests and the workers
pool unaffected); committed + pushed as 3827ceb1.

**S277 final addendum — the post-reset rides, the platform storm, and the
honest close of the day (2026-12-02):** the D1 reset verified first (the
GraphQL d1 analytics read 0 rows written for 2026-12-02 at 00:10 UTC;
yesterday closed at 80,421 — the worklog math held). Then the day taught
three more lessons:

**Ride dff6nlb9d (00:11, 3077s): 102 PASS · 1 FAIL · 8 NOT RUN** — green
through everything (L1–L4 clean, zero residue) except N4-ui's final You-chip
check: "user rows carry visible undo buttons (10)". Root cause — the third
and final expression of the filter-reload race, this time at the PRODUCT
layer: `loadActivity` (public/js/mcp-settings.js) had no stale-response
guard, and the check's two back-to-back filter changes (the token-select
reset's `@change` fetch + the You-chip's `@click` fetch, ~200ms apart)
raced — on worker latency the EARLIER (unfiltered, agent-carrying) response
landed LAST, and the last-write-wins overwrite re-rendered agent rows onto
the freshly-filtered user-only list. Undo buttons render only for agent rows
(`undoable()` gates on `actorType === 'agent'`), so 10 visible buttons = a
stale agent-side list had won. Fixed in the product, not a third harness
wait: the `actSeq` guard (every request tagged; a superseded response is
dropped, never rendered) — mcp-settings.js v9→v10 + settings.html `?v=10` +
sw.js v472 (the one SHELL re-fetch) + the 7 SW ladder pins re-pinned (the
pin intent preserved, the ladder moved with the carrier). Full verify green
(tsc 0 · eslint 0 · vitest 1197/1197 · build · portability · fn-shape ·
boundaries); deployed BOTH workers through CI→CD (7a19f57f — CI green, CD
green, dev + prod probed live: /settings serves v10, sw.js v472, both
healthy at schema 72). The ride's evidence dir was lost with the sandbox
wipe below — the numbers live here; the fix is pinned by the deployed code
and the ladder.

**Ride h39htwm4a (01:54, 2754s): 82 PASS · 13 FAIL · 8 NOT RUN** — ONE
Cloudflare 1102 ("Worker exceeded resource limits" — a free-plan 503, the
M-2 deviation's platform-noise class) hit N2's fresh-session connect at
02:35:20; the unhandled SdkHttpError killed the whole group (every remaining
N row died with it). The same request class had passed 90 minutes earlier.
Fix (27dc5863): the session-layer retry — `_withOneRetry` wraps ensure()'s
connect + listTools + call; a transient blip logs `session-retry`, closes
the poisoned client, reconnects fresh, retries ONCE (the M-1/L2 precedent:
"the way a real agent would").

**The sandbox wipe (between ~03:00 and 12:08 UTC):** the sandbox VM was
recycled mid-ride-3 (iwh972ogc, launched 02:45) — its log, evidence, and the
entire checkout were lost. Its result is UNKNOWABLE and is NOT claimed. The
dev D1 verified clean afterward (0 e2e users — its L2 cleanup had completed;
a full ride's worth of writes ~21.5K had landed), and recovery was clean:
re-clone (HEAD 27dc5863), bun install, .secrets.env restored (gitignored),
the detached launcher + the budget-check script recreated under /home/z/tmp/.

**Ride 33nzlbzur (12:10, 3242s): 69 PASS · 12 FAIL · 8 NOT RUN** — a 1102
STORM: four bursts inside 16 minutes (C at 12:43:24, D ~12:45, E at 12:47:32,
N at 12:59:11). The 1.2s single retry RESCUED seven individual calls (A1,
C8, D1, E1, E2, E5, F1 all green after a logged session-retry) but was
outlasted twice — and each group crash poisoned the shared fixtures,
cascading FAILs through D/E/F assertions (one crash mid-group leaves the
seed state the next group expects mangled — the 12 FAILs are 4 CRASH rows +
8 state-cascade rows). Cleanup green; zero residue verified again. Hardened
(the session's second retry fix): the backoff ladder — 3 retries at
2s/8s/20s (~30s total window, each logged; a genuine outage still fails
through honestly); smoke-tested three ways (fail-x2-then-pass recovers on
attempt 3; fail-all throws through after 4 attempts; no-blip fires zero
retries).

**The honest close:** the day's write budget closed at 82,859/100,000
(82.9%) — no room for another full ride today (one ride ≈ 21K). The FINAL
final dev ride is scheduled after the 2026-12-03 UTC-midnight reset (the
cron-launched turn at 00:05 UTC); its number lands in the REPORT's v2
journey table + this addendum. The two placeholders stay unfilled until
that ride is green — never claim a ride that did not run.

**The 2026-12-03 close — the final ride is GREEN.** The day opened at 1
row written (budget verified 00:57 UTC before launch). Ride 8
(`ui12p3vmp`, 00:57–02:18, 4828s): **101 PASS · 2 FAIL · 8 NOT RUN** —
the 1102 storm struck a THIRD time, a ~35 s burst (02:10:56–02:11:31,
seven "Worker exceeded resource limits" 503s) that the session ladder
shrugged off twice (both `session-retry` entries recovered in the
evidence) but the plain-HTTP side couldn't: N4's timeline GETs + the
user-row undo POST and N4-ui's grant-create PATCH/POST all died on
uncovered `WebClient` calls. Fix (`be8486d8`, test tooling only — never
in the prod bundle): the **web-side ladder** — WebClient GETs retry
2s/8s/20s on CF 1xxx noise (`web-retry`, the session-retry twin); writes
retry only through provably-safe call sites (`retrySafeWrite`: the
user-row + expired-row undo POSTs answer 410 BEFORE any write per V10,
the language PATCH is an idempotent set, the token mint's orphaned
secret is swept by L1) or verify-then-retry (`mkGrant` reuses a killed
attempt's grant by its run-unique name — a 1102 kill leaves the
apply-state ambiguous, so no blind re-POST could double-create);
smoke-tested 17 proofs (in-memory stubs: recover / fail-through /
no-blip / app-vs-CF discrimination / the name-reuse path). The push's CI
hit the e2e-shard 15-min runner timeout once (the `ci` gate job itself
green — infra flake; rerun green, CD redeployed, dev probed). Ride 9 —
the FINAL final (`z74g0ui1d`, 03:09–04:29, 4805s): **103 PASS · 0 FAIL ·
8 NOT RUN.** L1–L4 cleanup green, zero residue, non-test users
identical, and zero retries even needed to fire. The 8 NOT RUN are the
justified set (G9 + J1–J4 needing Ali's machine + K1–K3 being Stage A's
lane). One arithmetic note: the scheduled task's brief expected
"102/0/8" — that estimate subtracted dff6nlb9d's single FAIL from its
own pass count; the suite's true total is 111 scenarios, and all 103
that ran are green. The day's write budget closed at 44,489/100,000
(44.5%) — two full rides plus the storm record, honestly spent. The two
placeholders are now filled (the REPORT's v2 journey table row +
this paragraph); MCP v2 Phase 5 is CLOSED — local 105/0/5, dev
103/0/8, prod 19/0/0. The desktop island stays untouched (Phase 6's
lane). Evidence hygiene this close: the final green ride + dev-8e8poc5ko
+ dev-33nzlbzur (the storm record) + dev-ui12p3vmp (the second strike —
its journey row cites it) are kept; the eight v1-era dev evidence dirs
and their screenshots/seed-manifests are deleted (their v1 REPORT
references stay intact in text).

## Session S278 — MCP v2 Phase 6 CLOSED: desktop sync + the final ritual (2026-12-03)

**The round:** the last phase (spec §16 Phase 6: "Desktop sync + docs +
deploy + final ritual — both islands live"). The web side needed NO runtime
change (the v2 surface was proven end-to-end in Phase 5 — local 105/0/5, dev
103/0/8, prod 19/0/0); the desktop half + the docs were the whole ask, and
the desktop repo carried the code (its worklog's S278-desktop entry records
the full round):

1. **The explicit attribution landed on the desktop wire:** the desktop's Go
   client now sends `X-Hibana-Client: desktop` on every round-trip (one line
   in internal/api/client.go's do() builder — the builder the bridge, the
   engine, and every island fetch ride), pinned by
   TestXHibanaClientHeader; the journal's "You (desktop)" attribution now
   reads the header first (userActorFromSignals), the Go-http-client UA
   fallback stays as the belt for the earlier deployed builds.
2. **The hard-delete-never-arrives probe pair (spec §12.3's deferred
   verification, §18's proof item):** the engine lane
   (TestPullAgentHardDeleteLosesRow — the agent's V8 hard delete never
   arrives as an event; the next conditional pull answers the live 200 on
   the rolled validator and the mirror's full-replace simply drops the row,
   the 304 skip contract stable on both sides) + the island lane
   (scripts/probe-harddelete.mjs, the 15th probe — the owner's exact
   scenario on the real island bytes, 20/20 ALL PASS, zero page errors: the
   board keeps the deleted card until the sync round lands the loss, then
   the row is simply gone with the owner's card byte-intact; the settled
   304 round claims nothing; the second delete empties the board cleanly;
   the row-in direction lands on the FA/RTL dark board).
3. **The Phase-6-close re-pin ritual:** the desktop island's pin moved
   47e70cf2/v0.4.1.63 → 53315f85/v0.4.1.65 (this repo's Phase-5 close) — a
   key-additive-zero move, mechanically proven: this repo's commits since
   the S276 pin touched public/js/mcp-settings.js + public/settings.html +
   public/sw.js ONLY (none island-pinned, RECON §12.3), and the desktop's
   sync at the tip regenerated its island with all 56 web-copied files
   BYTE-IDENTICAL (only the generated pin-carriers web-ref.json + the
   settings sheet's version stamp changed); --check green twice; the desktop
   probe family re-run green (harddelete, refresh, settings, login,
   logout).
4. **Both islands live + the deploy healed:** both repos went PUBLIC (the
   owner's standing ask — Actions minutes are free for public repos),
   ending the account-wide minutes exhaustion that had killed the uptime
   prober, the error monitor, and every desktop build since Dec 1. Re-ran
   green: uptime #369 + error monitor #54 (the healthchecks.io "Hibana
   uptime" check recovered through the workflow's own ping, never a manual
   green), the desktop lane cut + SHIPPED v0.1.60-desktop, and the Phase-6
   push rode the autorelease lane to v0.1.61-desktop — the release carrying
   the explicit header, the probe pair, and the re-pinned island.
5. **The final ritual:** REPORT.md's v2 section gains the desktop sync
   proof (§18's last item — the probe pair, the re-pin, the shipped
   release), the "do not rely on yet" desktop-attribution caveat flips to
   the shipped state, Ali's step 2 now names the live release; this entry +
   the Changelogs row 278 close the phase.

**Ali's one step (his machine, the live confirmation):** open the desktop
app (v0.1.61-desktop), let its board sync run while an agent deletes a
task, and confirm the task simply disappears from the desktop board — the
automated pair proves both halves; his run is the live confirmation.

**MCP v2 is CLOSED:** all six phases shipped — the spec'd surface live on
both workers, proven local 105/0/5 · dev 103/0/8 · prod 19/0/0, the desktop
half shipped and proven, both islands live at the same web truth. The
remaining NOT RUN set is unchanged (G9 + J1–J4 need Ali's machine — run J
by pointing a real claude/codex CLI at the MCP endpoint with the
AGENT-RULES-SNIPPET; K1–K3 are Stage A's local-only lane, passed locally).

**The same session's housekeeping (the gap audit's G5 close):** (1) Dependabot
PR #16 (actions/cache 4.3.0 → 6.1.0, SHA-pinned per the S204 convention)
merged at 88e98bebe after the branch was brought up to the current main —
its stale Oct-26 e2e (2) failure was the s207 kanban-frame flake (fixed in
the Autopilot Phase 2 close), and the fresh CI on the updated branch was
fully green (ci + both e2e shards). (2) The merge exposed the honest
cap-flake twice: the e2e shards' `playwright install --with-deps` apt round
crawled ~7-10 min (a slow Ubuntu-mirror window — the 280MB browser cache
itself HIT fine both times), and shard 1 (~8-12 min of measured tests) died
at the 15-min job cap mid-tests, cancelled, twice (run #698 + rerun; shard 2
green the second time — the same flake class S277 already recorded once).
The cap moved 15 → 25 min (de0cd36, with the measured budget documented
in-workflow): no check weakened — the same suite runs to completion; only
the infra cap stopped killing it. CI #699 green end-to-end on the final
main, CD #556 deployed, release #113 a version-guard no-op as designed.
(3) The real-account password check FAILED (401 invalid_credentials for
aliassadi@live.com on hibana.ir — one clean attempt, no retries): the
recorded password is stale or mistyped; the owner's own login is the truth
(this is recorded here so the next session does not re-verify blind).

## Session S280 — the REAL-CLIENTS benchmark spec + the CONNECT.md user recipe (2026-12-04)

**The round (planning, docs-only — the AGENTS.md §3 ritual: spec written, committed,
pushed; the execution session follows):** the owner's ask — "create a dummy user, connect
it through ChatGPT / Z.ai / Claude, make sure MCP really works, and turn it into the way
ANY user connects their chosen AI (ChatGPT, Grok, whatever)". Two deliverables shipped.

**(1) HIBANA-MCP-REAL-CLIENTS-TEST-SPEC.md (repo root, beside the three spec
siblings):** the real-client benchmark — the last mile the scripted suite cannot drive
(the chat apps live on Ali's own accounts). The shape: the **bench operator** role (the
agent preps/verifies/scores; Ali gets exact copy-paste for his halves); the **bench
user** (`rc-<runid>-bench@hibana.test`, harness-factory seeded, password delivered in
the session report only, never committed) + **bench data** (RC Bench Alpha with 8 tasks
across every real column incl. the `RC-LITMUS` marker + a Farsi title, the **RC Decoy
Delta** out-of-scope project, the **injection-canary note**, globals for the reader
lane — all `RC `-prefixed, all in a manifest with the grants' RECORDED tools/list, never
predicted); **two grants** (G-RC1 `RC Bench Kanban` — the realistic one-project Kanban
worker created through the REAL consent screen; G-RC2 `RC Bench Reader` — the PAT
read-everything lane for header clients + the deterministic twin); the **litmus prompt**
(EN+FA — whoami → projects → the project in full → columns+counts → the marker task →
create one task → one progress note → "Hibana connection: healthy/broken"); the
**move/scope/injection probes**; the **13 scenarios RC-00..RC-12** (capability probe →
OAuth connect → PAT-header connect → tool exposure → litmus → read correctness → the
move → scope+canary → the desktop witness → disconnect/revoke → the CONNECT.md
copy-paste verdict — Ali connects using ONLY the doc, no help — cross-client
consistency → the scorecard); **two stages** (RC-A full matrix on the dev worker, RC-B
the acceptance litmus on hibana.ir with the prod-smoke discipline + the desktop
witness); the **twin rule** (green twin + red client = client-side finding; red twin =
BLOCKED-PRODUCT, stop and fix); the **verdict vocabulary** (CONNECTED-OAuth /
CONNECTED-PAT / NOT AVAILABLE / BLOCKED-PRODUCT — the only blocking one); the
future-client recipe (one matrix row + one RC-00 probe = any new AI, Grok first when
its MCP surface is verified); the product deltas it may produce (D-RC1 pre-approve
ChatGPT's exact callback once recorded — Ali's decision; D-RC2 the CONNECT.md verified
sections — required; D-RC3 the Settings copy-the-health-check button — backlog).

**(2) docs/mcp/CONNECT.md — the user-facing recipe (the final objective's surface):**
the ChatGPT section (Apps & Connectors / developer mode, the honest NOT-AVAILABLE
answer if the plan lacks custom connectors, the chatgpt.com consent-host note — read it
the same careful way), the **Other chat apps** section (Z.ai, Grok, anything that
speaks MCP — Recipe A the sign-in flow, Recipe B the PAT header, honest note that a
given app's verified click-path lands after its first green ride), and **After
connecting — the one-message health check** (the user-facing litmus, PROJECT NAME and
KEYWORD templated for a real user's own project; healthy/broken as the final line —
exactly what the benchmark runs, with its own test project).

**Grounding (never invented):** endpoint + auth paths from the shipped code
(/mcp Streamable HTTP, OAuth DCR+PKCE per src/routes/mcp/oauth.ts, PREAPPROVED_REDIRECTS
= claude.ai/claude.com/cursor.com + loopback — chatgpt.com deliberately NOT in it, the
consent screen spells it out by design); the tool matrix from docs/mcp/README.md + the
real tool names from src/routes/mcp/tools.ts; the bench-user seed path from
e2e/mcp/lib/target.mjs's factory (the L2-proven insert); the runner rides e2e/mcp/lib
as `e2e/mcp/rc.mjs` (prep|twin|verify|score|cleanup) and touches the existing suite
never; the desktop witness rides the v0.1.61-desktop sign-out/sign-in + sync (its own
worklog S278-desktop notes the lane).

**Docs-only round: zero product bytes touched** (no public/, no src/, no schema) —
no deploy needed, the release lane version-guards to a no-op, no island re-pin (the
desktop half is a one-note worklog entry below). Secrets scan clean over the staged
diff (credentials used, not stored — none of the session's tokens appear in any file).
**Next: the execution session** — read AGENTS.md, then the new spec end to end, then
`prep` the dev bench, run the twin, and hand Ali the §15 copy-paste pack.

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
