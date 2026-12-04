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
