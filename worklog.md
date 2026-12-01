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

## Session S272 — the MCP v2 spec: written, clarified with Ali, cemented (2026-12-01)

**Context:** the e2e job (S270/S271) closed green and pushed (ba6fcfc); Ali's
next ask arrived the same day: a spec for the MCP token panel with per-module
read/write + soft/hard-delete checkboxes and a clear, reversible agent action
log — fine-grained like Cloudflare API tokens or GitHub PATs, implemented over
multiple sessions, synced to both islands.

**Done this session:**
1. Fresh clone recon of the shipped v1 (the sandbox recycles; only my-project
   persists): the grant model (0068), the pure engine, the delete cores (every
   v1 delete already recoverable), the audit log (read-only, no undo), the
   presets, the settings UI, quick_notes (the sticky module), the recorded
   deviations (calendar derived, no folders).
2. `HIBANA-MCP-TOKENS-SPEC.md` written against those facts (root, next to the
   v1 spec; v1 stays valid, v2 wins where they disagree).
3. All six clarifying questions answered by Ali and folded in as decisions
   V7–V12: sticky = quick-notebook with full verbs; hard delete is
   IMMEDIATE + 7-day log recovery while soft delete is approval-gated
   (corrected below);
   projects never hard-deleted + the Protected-areas card + amber nudges; the
   journal records BOTH agents and the user's own web/desktop actions
   (attributed); folders yes / tags read-only / calendar stays derived; IP
   allowlist deferred to v3. §4 keeps the Q&A record.

**Honest limits:** the spec is the deliverable — no code this session (runtime
stays at d42278b); the verb counts per preset and the undo round-trips are
design targets until Phase 5's rides pin them; user-action journaling means
daily-use journal rows (D1 math noted in §9).

**Next:** Phase 0 RECON v2 (spec-vs-repo drift, desktop-request
identification, the web-route inventory for user-action journaling), then
Phase 1 (migration 0073 + engine v2).

**Correction (same session, Ali's second message):** V8 was initially recorded
backwards — I had hard delete approval-gated. Ali's correction, verbatim:
"Hard delete means it will be deleted, but recoverable if went wrong. only
soft delete needs approval." The spec (§3 V8, §4 Q2, T5, §6, §7.3, §7.4, §7.5,
§10, §11, §12, §13, §15 N2, §16 Phase 2), Changelogs row 272 + the §1 body,
the AGENTS.md doc-map line, and this entry now record it the right way round:
**hard delete applies immediately on ANY grant mode and journals the full-row
snapshot — that 7-day log snapshot is the recovery, not approval; soft delete
(delete_item → trash) ALWAYS pends for Ali's approval, even on direct-mode
grants** (the one deliberate v1 behavior change; the approval inbox gains
direct-mode soft-delete proposals, and get_change_status widens its
visibility). No code existed yet — the correction landed before Phase 0, so
nothing had to be rebuilt.

---

## Session S273 — MCP v2 Phase 0: RECON v2 shipped (2026-12-01)

**The round:** the first build session of the v2 pass (HIBANA-MCP-TOKENS-SPEC.md
@ 7484fdc, CEMENTED). Phase 0 only, exactly per §16: no product code, the
spec-to-repo recon + the four deliverables (drift, desktop-request
identification, desktop island state, the user-journaling route inventory).

**Done this session:**

1. **Baseline re-verified before any v2 code:** clean tree at 7484fdc8, node
   --check sw.js clean, tsc 0, eslint 0, vitest **1124/1124** (matches the
   Changelogs §1 pin). Migration 0072 is the last on disk → 0073 free, named
   exactly as the spec requires. Both live workers untouched (schema 71,
   runtime d42278b — no deploy in Phase 0).
2. **docs/mcp/RECON.md §12 (the RECON v2 section):**
   - §12.1 the §2-baseline drift list — all v1 facts hold; three cosmetic
     points pinned (the Kanban enum is FIVE lanes incl. 'bug' — the v1 RECON's
     "four" was stale; MCP_SERVER_VERSION lagged at 0.4.1.57 and rides the
     first v2 code commit; whoami's v1 keys stay, v2 keys join additively).
   - §12.2 desktop-request identification: the desktop's Go client sends NO
     identifying header today (only Go's default UA + the T6 Origin). Decision:
     journal attribution reads `X-Hibana-Client: desktop` (Phase 6 adds the
     one-line header to client.go) with a `^Go-http-client/` UA fallback for
     the interim deployed build.
   - §12.3 desktop island state: NO settings.html exists in the island and v1
     shipped AI Access web-only on purpose; the honest reading of spec §14 is
     the v1 sync pattern (pinned i18n trio gains the v2 keys via one re-pin in
     Phase 6; the X-Hibana-Client header is the functional desktop change; the
     hard-deleted-task-never-arrives probe rides Phase 6). A desktop-native
     matrix editor would be a NEW surface — not built unless Ali asks.
   - §12.4 the six areas' mutating-handler inventory (projects+ideas,
     devboard tasks, sadhana, vault notes+folders, quicknotes) with the
     journal kind per route — including the honest asymmetry: the WEB task
     delete / vault purge / sadhana hard-delete are real hard deletes, so
     their user rows journal kind hard_delete with a row snapshot.
   - §12.5 the load-bearing facts for Phases 1–6 (quick_notes' full column
     set; SELECT *-based snapshot/re-insert rule; the 256KB cap vs
     NOTE_BODY_LIMIT; the mcpSweep extension point; the engine v2 shape; the
     dispatch-layer journal seam; the dev-D1-first migration discipline).
3. **Ritual:** worklog S273 + Changelogs row 273 + §1 rotation (S269's block
   rotated out), commit + push. No code change — docs only; runtime stays at
   d42278b; the desktop island untouched.

**Next:** Phase 1 — migration 0073_mcp_verbs_actions.sql + engine v2 (verb
matrix, normalizeVerbs, HARD_DELETE_NOT_ALLOWED, toolVisible v2) + the full
unit matrix, vitest/tsc/eslint green, commit+push.

**Honest limits:** the desktop claims in §12.2/§12.3 come from reading
hibana-desktop @ main's client.go + island script (not from booting the
Windows app — the documented sandbox limit); the D1-write-budget e2e rides
are Phase 5's lane, scheduled after the UTC-midnight reset per the v1 lesson.

**Phase 1 (same session, the migration + engine round):**

1. **Migration 0073_mcp_verbs_actions.sql** (additive-only, reviewed line by
   line): `mcp_grants.verbs_json TEXT` (NULL = legacy shape) + the
   `mcp_actions` journal table per §7.4 (actor_type/actor_label,
   grant_id NO-FK, kind CHECK with the 7-value journal grammar,
   before/after/after_version, undo_state CHECK, undone_by_action,
   created_at/undo_expires_at) + the four §9.2 indexes. Applied to BOTH
   D1s through the full ritual: pre-migration Time-Travel bookmarks
   (dev 000016b8-…, prod 00002ce5-… — Changelogs §9 rows) +
   `d1-migrate.mjs` (registered, both sides now schema 72) + read-only
   probes (0073 registered, mcp_actions present, verbs_json column
   answers NULL on the legacy rows). The journal table joins the backup
   SNAPSHOT set (its snapshots ARE user content — the undo recovery
   state; the backup-audit drift guard forced the conscious call and
   the test now passes).
2. **Engine v2 (src/services/mcp/engine.ts):** `McpActionKind` =
   read|write|soft_delete|hard_delete|status_change; `normalizeVerbs`
   (pure: unknowns dropped, T1 dependencies DOWN never up, §7.3
   availability incl. V9 projects-hard-delete guard, corrupt →
   all-closed); `deriveVerbsFromLegacy` (T2: read→read, write→read+write,
   allow_delete→soft_delete on write-areas only — the v1 read-level
   delete quirk deliberately dropped; calendar write degrades to read);
   `serializeVerbs` (sparse, only-true shape); `authorize()` with the
   V8 semantics pinned exactly (soft_delete → needsApproval ALWAYS, any
   mode; hard_delete → needsApproval NEVER, any mode) and the honest
   separate error codes (DELETE_NOT_ALLOWED vs HARD_DELETE_NOT_ALLOWED);
   verb-gated `toolVisible()` (delete_item needs a soft_delete verb
   anywhere, hard_delete_item needs hard_delete, get_change_status
   widened to approval-mode OR any delete verb).
3. **Types + grant service:** MCP_AREAS grows sticky+tags (8 areas);
   PRESET_VERBS (T9: full access never carries hard delete or
   project-status); `McpGrant.verbs` is the truth with the v1 `areas`
   view derived in sync (both-columns contract — every grant WRITE,
   create included, stores both); GrantInput accepts the verb matrix OR
   the legacy levels+flags path; grantSummary speaks hard delete.
4. **Call sites migrated, V8 live on the wire:** delete_item's wire kind
   → soft_delete with its description updated ("the request goes to the
   owner for approval FIRST"); dispatchTool routes delete_item's AREA per
   §7.3 (task→tasks now — v1 checked the projects area; sticky→sticky
   ready for Phase 2); get_change_status's dispatch refusal widened to
   match its new visibility; HARD_DELETE_NOT_ALLOWED joined PLAIN_ERRORS;
   MCP_SERVER_VERSION 0.4.1.57→0.4.1.60 with the package bump.
5. **The v1 behavior change Ali ordered is now LIVE and pinned by
   tests:** delete_item on a DIRECT-mode grant answers
   `{ status: "pending_approval", change_id }` — approve applies the
   v1 module path (task→archive shelf, project/todo/note/idea→trash),
   reject leaves everything untouched (mcp-writes' two delete tests +
   R6 rewritten to pin both directions; the old v1 instant-delete
   assertions were superseded exactly as the spec demands).
6. **The full unit matrix (src/tests/mcp-verbs-engine.test.ts, 25
   tests):** normalizeVerbs' whole table incl. the
   never-more-permissive property; the legacy derivation table; corrupt
   verbs_json → legacy fallback; storage round-trips through the real
   migrations (createGrant writes both columns, updateGrant rewrites
   both, parseGrant overrides a stale areas view with the stored
   matrix); authorize's area×kind×verb×scope sweep with the V8 pins;
   toolVisible's verb gating incl. the widened approvals; the §7.2
   example matrix round-trips exactly.

**Phase 1 ritual:** node --check sw · tsc 0 · eslint 0 · vitest
**1149/1149** (1124 + 25 new) · build · portability · fn-shape ·
boundaries · escape-lint · i18n parity · cache-bust (no public/ change)
· css-bundles — all green; secrets scan clean over the staged diff;
Changelogs row 273 + §1 updated to the session's full scope; commit +
push (CD deploys both workers onto schema 72 — the D1s were migrated
BEFORE the push, so there is no window).

**Next (session 2):** Phase 2 — the journal service + undo cores +
agent instrumentation of every mutating tool + sticky tools + folder
tools + hard_delete_item (immediate + full-row snapshot) + the
inbox/get_change_status V8 inbox markings, local e2e smoke.

**Session close-out (the deploy + the CI catch):** the first Phase-1 push's CI
went red on ONE lane — the npm-audit gate caught a fresh upstream advisory
(cross-spawn 7.0.0–7.0.6, GHSA-ghv9-86vm-4v8m, critical — command injection
on Windows; pulled transitively through @modelcontextprotocol/client). Fixed
through the repo's own precedent channel: package.json `overrides` →
`cross-spawn@^7.1.2` (the tar override's pattern), bun.lock re-resolved, the
generated-lock audit now clean, vitest 1149/1149 re-run (02a0ce3d). CD deployed
the round to BOTH workers (dev then prod, health-probed inside the workflow);
live probes after: dev + prod both `ok:true`, **schema 72** — the v2 engine +
the V8 wire change (delete_item answers pending_approval on ANY grant mode)
are LIVE. E2E prod rides stay Phase 5's lane (D1 write budget — after the
UTC-midnight reset, the v1 lesson).

---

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
