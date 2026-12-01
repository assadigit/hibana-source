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

## Session S271 — the E2E final rides after the D1 write-limit reset: Stage B 95/0/8, Stage C 17/0/0, REPORT.md shipped (2026-12-01)

**The round:** the close of the MCP E2E tester's pass. The two final rides had been
killed mid-run by the D1 free-tier daily row-write limit (the seed alone writes 900+
rows); they relaunched after the midnight-UTC reset and both went GREEN first try —
no code change needed between the fix rounds and these rides, which is itself the
signal the earlier rounds did their job.

**1. The final rides.** Orphans from the two dead rides purged first
(cleanup-orphans dev + prod: e2e-te6pir4vu-* on dev, e2e-te6q27qnh-* on prod,
residue ZERO both sides), then both rides in parallel through daemon-launch (the
sandbox reaper kills plain background processes — the double-forked daemons
survive). Stage B (dev worker, run z70rylqrg, 2635s): **95 PASS · 0 FAIL ·
8 justified NOT RUN, exit 0** — every group A-M green including the once-flaky
I9 (FA switch) and the full F-block security set. Stage C (prod smoke, run
z70su8guq, 382s): **17 PASS · 0 FAIL · 0 NOT RUN, exit 0** — the §15 minimal
set with the Time-Travel bookmark taken first, PS-R residue zero, and L1-L4
cleanup green (both workers swept again after the rides: 0 orphans, ZERO
residue). Per-grant tool counts pinned on the wire: T1=30, T2=14, T3=17, T4=18,
T5=31, T6=10, T7=6, T10=2, T11=17, T12=8; T8/T9 rejected. Latency: local
p50 6-8ms, worker p50 1.7-2.2s. Concurrency 50 parallel: zero cross-talk;
local 50/50, worker 47/50 (three Cloudflare-edge 503s on the free plan —
recorded honestly in the report's deviations, the app's own limiter answers
429 not 503).

**2. REPORT.md** (docs/mcp/e2e/REPORT.md, the spec §16 deliverable): plain
language, verdict-first — safe-to-use list vs do-not-rely-yet list, the honest
journey table (all rides with what each taught), the eleven Stage-A + three
Stage-B product bugs with their regression pins, the harness-bug list, ten
recorded deviations (calendar read-only, folder creation, the volume-pack
notes/ideas half implemented at base-set size with the justification, the M-2
edge 503s, G9-rides-G8, J1-J4 needing Ali's machine, K1-K3 being Stage A's
lane), real numbers, Ali's two copy-paste manual steps (the H5 desktop sync
check on his own account; the claude.ai connector walkthrough), and the full
per-scenario tables for all three final rides generated straight from the
runs' results.json (237 table rows).

**3. No code change this session** — docs + evidence + the report only; the
runtime stays at d42278b (deployed on both workers before the rides; both
probed healthy, schema 71). The e2e lane is dev-only tooling (never in the
production bundle). The desktop island needs nothing: AI Access lives in the
unpinned settings.html and agent writes arrive through the board-sync ETag
contract the rides re-proved (H1-H4).

**Honest limits:** the Windows exe still cannot boot here (H5 stays Ali's
manual step); no agent CLI exists in the sandbox (J1-J4 stay NOT RUN with the
reason recorded); the M-2 edge 503s are a free-plan property, not fixable in
the app.

---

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
