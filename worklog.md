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

## Session S268 — the S267 implementation: invites polish (M1) + the evergreen AI catalog (M2) + desktop invites (M3) (2026-11-30)

**The round:** the owner pasted the S268 implementation prompt — one session,
M1 → M2 → M3 in order, each milestone fully verified before moving on. Baseline
recalibration found at session start (the repo moved past the spec's S267
baseline while the MCP Phase 2/3 sessions landed): migration 0069 is TAKEN
(mcp_oauth) → the evergreen table rides **0070**; package.json is already
0.4.1.56 → this session bumps **0.4.1.57**; sw.js is hibana-v467 → M1 bumps
**v468**, M2 bumps **v469**. Live DBs verified at schema 68 (= migrations
0001–0069 all applied; the health endpoint counts d1_migrations rows) — the
Phase 3 migration ritual was completed by that session; nothing half-done to
pick up. Recomputed carriers: i18n parity baseline 1805/1805 (post-Phase-2),
vitest baseline 1057/1057 (post-Phase-3).

**M1 — the invite polish (d0e2b1d6, LIVE both workers):** the email CTA
carries ?code= + signup-page.js v2 pre-fills the field (plain .value, trimmed
to maxlength=100); the Settings invite list rows carry copy buttons
(settings.html's Alpine template + settings-page.js v20 copyInvite) and BOTH
htmx fragments in registration.ts gained the button with the label riding
trFor (en 'Copy code' / fa «کپی کد» — the generated row was a hardcoded
'copy'); settings.copyCode shipped EN+FA (parity gate). LIVE: the pre-fill
verified on both workers via a real browser (livecheck123, zero page errors),
the copy buttons render + clipboard round-trip, and a REAL invite email went
to the owner's own address (201 + email_log; code f31c73874fa0 — left
available in the owner's invite list).

**M2 — the evergreen catalog (6688be6b + the trigger flip f990dc4e, LIVE both
workers):** the FIRST-STEP SMOKE passed (a temp wrangler dev worker through
the remote AI binding: models({task:'Text Generation',per_page:100}) returns
25 entries, the catalog shape, paid flagged, the dead qwen3 ABSENT — D2
holds, NO REST fallback). Migration 0070 (ai_models_cache, single-row,
backup-EXCLUDED) applied to both D1s with the full ritual (fresh dumps to
/home/z/hibana-backups/s268-pre0070-{dev,prod} + §9 bookmarks). The service:
filterCatalog (text-gen + free + non-niche by the named NICHE_MODEL_RE — the
regex tested against the live snapshot; the lora$ anchor required testing the
name and description SEPARATELY, a real finding from the test run), scoreModel
(fc +2, non-reasoning +3, recency ≤3 over 365d, ctx +1), pickDefault (Tier-A
families collect across ALL families now — a whole dead family walks the
ladder; live 8-token probes, max 3; all-fail → previous → static floor),
getRegistry (seed + the static-straggler merge: llama-fast stays listed),
refreshAiCatalog (never throws; keeps the old row byte-for-byte on failure).
THE TRIGGER FLIP: the specced dedicated "47 4 * * *" cron is IMPOSSIBLE — the
account is AT the Workers Free 5-trigger cap (hibana×2 + hibana-prod×2 +
telegram-reminder-bot×1; the CD failed at Deploy-to-DEV with error 10072,
live-verified via the schedules API) — the refresh rides the EXISTING
half-hourly tick through refreshIfStale's >24h gate instead (same daily
cadence, never on a backup tick, zero new triggers; the expression stays
recognized in classifyTick for a future account upgrade). LIVE on BOTH
workers: GET /api/ai/models → source 'binding', 15 filtered models, the
dead/paid/niche all excluded, the live-probed mistral-small default (with the
auto block), a REAL wand call on the default → 200 text, the DEAD qwen3 pick
→ the union fallback → 200 (no more 5028), the admin refresh POST → 200 +
probedDefault:true on dev (the seeded owner; on prod the test account is a
member and the owner gate correctly 403s). The stale aiHint lie replaced
EN+FA (landed with M2 per the spec's never-before rule). The dead-qwen3 DEBT
row CLOSED & struck.

**M3 — the desktop invite block (hibana-desktop b6ba8da → v0.1.57-desktop):**
the Invites group in the settings sheet's Account section (email + Send
invite; Generate + the <code> chip + Copy code) over hibanaFetch through the
existing bridge — NO Go change. Every label rides the pin's own dict keys;
the one missing key (settings.copyCode) is inserted into BOTH dict copies at
generation time (the sync-island.mjs patch — version-controlled,
drift-detectable, drops out at the next re-pin). THE ISLAND-NEUTRALITY PROOF:
the OLD sync script run against the web HEAD (M1+M2 landed) produced output
byte-identical to the committed pre-M3 checksums (NONE differing). ALL 14
PROBES GREEN incl. the NEW 16-check invite leg (121 settings-probe checks
total, EN + FA/RTL mirrors). go vet green on linux + GOOS=windows; go test
./internal/... green. The release: v0.1.57-desktop published (installer +
portable + checksums). Honest limit: this sandbox cannot boot the Windows
Wails app (DT-2) — the flow is proven at the browser-level Wails boundary;
the real endpoint was proven live on the web side.

**The interleave (a parallel MCP Phase 4/5 session landed mid-flight):** the
same-hour 0070 numbering race reconciled by them (ai_models_cache keeps 0070,
theirs 0071; the ledger verified on both DBs); their CI caught a fn-shape
miss my trigger flip introduced (index.ts scheduled 66 lines — fixed by them
in f457985c); the v470 sw merge left a DUPLICATE const VERSION (a P1
SyntaxError on main that would have broken every PWA install) — fixed by THIS
session (3deaf30f, the v469 line converted to its history-comment form). The
release v0.4.1.57 is shared (the tag carries both sessions' work); the MCP
session's own Changelogs close is still owed (its Phases 2-5 have no rows).

**The ladder (S268's own):** tsc · eslint 0 · vitest 1085/1085 at the M2
commit (+25 M2 + 3 M1; the shared tree moved past it) · build · portability ·
fn-shape (2 pins re-anchored) · boundaries · cache-bust · i18n 1812/1812 ·
escape-lint · bundle-size +1.0% · precache · css-bundles · workers smoke ·
e2e 525/525 as-run (8 sequential shards; board-filters' one full-run failure
= the known load flake, green in isolation). Carriers: sw hibana-v469 (the
shared tree's ladder moved to v470 after) + i18n-en v115/i18n.js v168/
i18n-fa v109/settings-page v21/signup-page v2 + the 7 tripwires re-pinned.

**Ritual:** the §1 rotation ran through the fixed rotate tool (the S264-fixed
same-version collision shape — this round had the S267/S266 both-v0.4.1.54
pair in the chain); row 268 prepended; this worklog entry completed; the zip
hibana.0.4.1.57.zip cut per the ritual (covers the shared release); the
healthcheck ping + the Telegram notify delivered with THIS session's block
credentials.

**THE CLOSE-OUT P0 — the leaked password, found + ROTATED (context-resume
round):** the session-resume audit found that f990dc4e had accidentally
committed the M2 live-probe script (live-m2-probe.mjs at the repo root) with
the test account's REAL password inside — and hibana-source is PUBLIC
(flipped S93-era, 041f656c), so the credential was publicly readable
(raw.githubusercontent.com + the v0.4.1.57 release zip) from 21:31 UTC until
the rotation. THE RESPONSE (the 041f656c precedent, upgraded for an account
credential): (1) the password ROTATED through the app's own REAL API
(PATCH /api/auth/password on hibana.ir — the S263 pattern; old login now 401,
new login 200, every other session of the account signed out by the endpoint's
own §5.8 kill); (2) dev verified NOT exposed (that account doesn't exist on
dev — the M2 probe rode the seed→probe→purge pattern); (3) the email_log
audited for the leak window — ZERO abuse (the only invite email is this
session's own M1 live check); (4) a full-history credential sweep — the
test-account password appears in exactly ONE commit (f990dc4e), and NO token
value (ghp_/cfut_/Telegram/healthcheck) was ever committed; (5) the file
DELETED at the tip (this commit) — the now-dead password stays visible in
git history + the release zip but is worthless; a history rewrite was
deliberately NOT done (it would break the shared v0.4.1.57 tag + the parallel
session's clone — the owner can order one if they want the bytes gone);
(6) the NEW password delivered to the owner through the PRIVATE Telegram
channel only (message 159) — never committed anywhere. The rotation script
+ the new password lived in /home/z (outside the repo) and were shredded
after use. The parallel MCP session's live probes, if they use the test
account, need the new password from the owner.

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
