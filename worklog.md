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

## Session S269 — MCP Phases 4-7: writes, the approval inbox, the remaining areas, the local bridge, the docs (2026-11-30)

**The round:** the continuation of the MCP build (HIBANA-MCP-SPEC.md §14) — Phase 2/3 had
landed in the interrupted session; this session picked up its uncommitted Phase 4 WIP,
reconciled a THREE-WAY version/migration race with the parallel S268 evergreen session, and
carried the feature to the Definition of Done.

**The race, reconciled:** the parallel session and this one both took migration 0070, sw
v469-ish, i18n v115/168/109 and package .57 within the same hour (both additive, disjoint
objects, both applied to both D1s). The evergreen 0070 pushed first and keeps the number; the
MCP migration renumbered to **0071_mcp_writes** with the d1_migrations ledger rows reconciled
by a bookkeeping-only UPDATE on pm-app-dev + pm-app-prod (name only, applied_at preserved,
zero user data; both DBs verified 70 rows = a fresh Node build's 70-file ledger). My own
third-round sw.js resolution also left a duplicate `const VERSION` — a real SyntaxError the
parallel session caught and fixed live (3deaf30f); the lesson is now a GATE: `npm run verify`
opens with `node --check public/sw.js`.

**Phase 4 (migration 0071 + ec8c1207/a17b70f2):** ONE dispatcher (authorize → approval
queue | apply) behind the same /mcp, riding the same domain cores the UI and the desktop
outbox use; the write tools (progress notes, hurdles, update_project, set_project_status
under the S3 flag, create/update/move/complete task, the to-do family, delete_item under
the D8 flag with S4 lifecycle + per-type area routing, get_change_status); expected_updated_at
concurrency, dry_run (NEVER queues — approval grants get would_be_sent_to_approval),
idempotency keys (the 0071 memo table); §7.6 attribution — project_history_log gained an
additive actor column, agent entries carry the grant's name, the project page's history feed
shows the Agent chip (EN+FA), get_project exposes it; the Approval inbox (admin API +
Settings UI + the conflict surfacing); the §7.7 write check now a REAL wire-level dry-run.

**Phase 5 (18786ccd):** the notes (vault), ideas (sparks) and calendar areas — the vault
cores with the app's own caps/normalization, sparks through the projects grammar (folder by
NAME, unknown → root; only sparks answer), the calendar as the DERIVED read-only view
(RECON §4.5: the four real sources, 400-day bound, project dues scope-filtered);
list/read/create/update per area with the same dispatcher rules.

**Phase 6 (5a10b036):** `mcp/bridge/hibana-mcp.mjs` — a zero-dependency stdio→HTTPS proxy
(config at the top, plain-language failures, token never printed) + `doctor` (the §7.7
checklist in the terminal). Verified against hibana.ir (7/7) AND a fresh local Node Hibana
(all 71 migrations on node:sqlite, 7/7, 144ms); the stdio protocol proven by hand-fed
JSON-RPC AND by the real MCP Inspector over stdio (16 tools for a kanban grant).

**Phase 7 (2338d581):** the docs/mcp/ set (README owner guide + permission matrix, CONNECT
copy-paste setups, AGENT-RULES-SNIPPET, the AGENTS.md doc-map pointer) + the sw gate +
the hardening pass (get_change_status now approval-mode-only even when named by hand;
secrets scan clean; scope lookups verified indexed — the mcp_grant_projects PK covers the
grant_id path; the CI npm-audit lane covers deps; zero new dependencies).

**Live verification (prod, the S263 probe pattern, full cleanup each time):** the Phase 4
milestone — a PAT moves a card in_progress → done through /mcp (the UI's exact stamps:
done_at + updated_at + the project touch), the board ETag moves (the §10.3 desktop-sync
signal), an approval-mode token's identical move queues → the inbox lists it → approve
applies it, the Agent chip renders in the served HTMX fragment, isolation holds (foreign
ids NOT_FOUND, read-only scoped grants see no write tools), 18/20 then 6/7 then 7/7 with
the probe's own bugs fixed (the kanban-preset grant had projects:read — correctly denied;
the chip check needed the HTMX fragment not the static shell). Real clients: Claude Code
2.1.332 `mcp add --transport http` → **✔ Connected** (no OAuth fallback quirk — /mcp/token
not needed, §6.3 resolved); the MCP Inspector over HTTPS (tools/list filtered exactly by
grant) and over the stdio bridge. A full grant sees 29 tools live; list_notes reads the
owner's real notes; list_events answers the derived view. MCP left OFF on the account
(switch restored after every probe); probe projects trashed, probe grants revoked.

**Desktop parity (hibana-desktop fdccde6):** the island re-pin to web 5a10b036 @ v0.4.1.57
on top of the M3 invite block — the pinned i18n trio now carries the invites + evergreen +
MCP keys wholesale (the M3 copyCode generation-patch retired), the M3 block survives
(probe-settings ALL GREEN incl. the invite leg), --check byte-identical idempotent. The
MCP feature itself needs NO island surface by design: AI Access lives in the unpinned
settings.html, and agent writes reach the desktop through its existing board sync.

**Ladder (each phase):** vitest 1102→1110/1102 · tsc · eslint 0 · build · portability ·
fn-shape (per-area splits; the FN-ALLOWLIST row for the S268 trigger-flip's 66-line
scheduled handler — their CI had gone red on main and was blocking every deploy behind it)
· boundaries · cache-bust · i18n 1823/1823 · escape-lint · bundle-size · precache ·
css-bundles · workers smoke · node --check sw (new). CI green on every pushed code commit;
CD deployed dev → prod each time (both workers at schema 70, sw v470, health ok).

**Honest limits:** the sandbox cannot boot the Windows desktop app (the §10.3 desktop
arrival is proven by the ETag/board-payload contract + the automated sync test, not by
watching the exe repaint); claude.ai's own connector page needs the owner's browser session
(the OAuth flow itself was HTTP-verified in Phase 3; the exact clicks live in CONNECT.md);
the dev worker's test-account copy has a stale password hash (prod is the live-probe
surface; the S268 close rotated the password — future probes need the new one from the
owner). The e2e suite is CI's lane (7/7 on the pushed commits' lanes as reported by CI).

---

## Session S270 — the MCP E2E test round: Stage A green twice, eleven bugs fixed (2026-11-30)

**The round:** the owner's TESTER pass over the finished MCP feature
(HIBANA-MCP-E2E-TEST-SPEC.md — build the one command, run Stages A/B/C, report
in plain language). This entry covers the SUITE + Stage A; Stages B/C and
REPORT.md ride their own commits.

**1. The one command** — `npm run e2e:mcp` (E2E_TARGET=local|dev|prod-smoke),
config block at e2e/mcp/run.mjs's head: throwaway e2e- users (direct insert
with the app's exact PBKDF2 shape — real signup needs a real email, which the
no-outbound-messages rule forbids; login itself fully tested), the seed through
the app's own API (unicode + secret/injection/other-user canaries), grants
T1-T12, groups A-M, per-scenario evidence (tokens REDACTED — L4 scans clean),
screenshots, per-user row-count snapshots before/after, the tolerant purge
sweep, non-zero exit on failure. Stage A: **97 PASS / 0 FAIL / 5 justified
NOT RUN, twice in a row** (G9 rides G8's family-revocation proof; J1-J4 need a
claude/codex CLI this sandbox does not have — exact reasons recorded).

**2. Eleven product bugs found + fixed** (regression-pinned in
src/tests/mcp-e2e-regression.test.ts, R1-R11; suite 1119 → 1121 with the
R10/R11 additions after the last full run):
- whoami/search FORBIDDEN_AREA for grants without projects/tasks (§8.2
  "always available" — the gate is liveness-only now)
- list_todos needed WRITE to be LISTED (the README matrix says read tool)
- **list_tasks' project filter never worked** (project_id vs projectId key
  mismatch — silent for every caller until the E2E)
- move_task columns case-insensitive per §8.2 (unknown ones still VALIDATION
  with the valid list)
- get_project's `truncated` flag (§8.2) — true exactly when history > window
- cursor pagination for all five list tools (§8.1 keyset; garbage → VALIDATION)
- delete_item note+idea types (area-routed, trash, restorable)
- §7.5 stale-approval conflict without agent-sent versions (server-side capture)
- pending items carry the target title ("Move task 'Fix login'…")
- create_project (§8.2 — spec'd, never built; all-projects write grants only)
- §10.1 refresh-reuse family revocation (migration 0072 prev_refresh_hash +
  the issueTokenPair row-id fix that had silently broken the family copy; old
  access tokens retire at rotation)
- plus the invites-row mobile overflow (the canary invite exposed it)

**3. Ritual:** version 0.4.1.58; migration 0072 (additive column + index);
verify green end-to-end (tsc · eslint 0 · vitest 1121 · build · portability ·
fn-shape with two new allowlisted endpoint-flow rows · boundaries · sw parse).

**Next:** deploy to dev (bookmark + 0072) → Stage B → Stage C (backup ritual) →
REPORT.md → the desktop island check.

---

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
