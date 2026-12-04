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
