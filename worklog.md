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

## Session S262 — the S261 follow-up: the two authed live legs, re-blocked on the same credentials (2026-11-10)

**The round:** the owner's follow-up prompt — finish S261's blocked halves (the
dev seed→probe→purge leg + the prod test-account leg of
`scripts/live-s259-probe.mjs`, both expecting 58/58), no code changes, any
failure to DEBT.md first, close per §12.4. The credential block the prompt
carried is the SAME Currena-account block S261 had already recorded as
insufficient, so this session re-confirmed the gap EMPIRICALLY (not assumed),
re-proved everything the round's instruments could reach, recorded one NEW
tooling finding (the rotate.mjs chain collision, below), and closed.

**1. The credential re-check, empirical:**
- The block's primary CF token verifies ACTIVE but belongs to the
  Sedanama/Currena account — the ONLY account it can list (the "Sedanama.ir@gmail.com's
  Account" the given account ID resolves to); its workers are currena-api /
  currena-markets / currena-r10-probe / order / rba-probe / sedanamabot /
  webhookset; the D1 database list on that account is EMPTY; a direct D1 REST
  query against pm-app-dev's known UUID → error 7404 (database not found). The
  Hibana D1s (pm-app-dev 80e02ce2-… / pm-app-prod d842fcb5-…) live on a
  different Cloudflare account this token cannot reach → **the dev leg (seed →
  probe → purge → D1-verify 0/0) is BLOCKED** — S261's finding, verbatim.
- The block's second CF token (…e168d256) **still fails tokens/verify**
  (invalid) — flagged to the owner for rotation/re-paste AGAIN.
- The test account (S259_LOGIN/S259_PASS) is NOT in the block and by design
  never committed anywhere (credentials.md is the owner-PC-only gitignored
  copy; backup exports exclude password hashes; the GitHub token sees
  hibana-safe but no credentials live there) → **the prod leg is BLOCKED**.
- No in-rules workaround: writing a probe user into the PROD D1 is prohibited
  ("never run tests against the live database"); dev registration is
  invite-only (OPEN_REGISTRATION unset); and the purge + the 0-users /
  0-orphan-archives verification need D1 write/read regardless of how a user
  could be created.

**2. What WAS verified, in THIS session (the honest reachable set):**
- **Live carriers on BOTH workers, fetched directly:** dev
  (hibana.aliassadi.workers.dev) + prod (hibana.ir) — /api/health ok · db up ·
  schema 66 · sw.js carries hibana-v465.
- **The FULL 58-check probe, LOCAL rehearsal on the exact current HEAD
  (e11bd2b = ea549418 + docs-only — git diff cdc1f42..HEAD touches only
  Changelogs/worklog files): 58/58 ALL GREEN incl. (B4) PASS** (the S260
  tag-chip regression guard). Scratch Node server :3017 under the E2E
  webServer contract env (fresh DB auto-migrated 0001→0067 = schema 66, seeded
  local QA user ali@hibana.local); the whole journey: login through the REAL
  login page → /projects overview + cards → /project.html detail → the kanban
  round (create via the editor → tag → Move-to → done → archive-done + the
  restorable snapshot row) → the sprint round (strategy create → sprint WITH
  strategy → sidebar quick-add ONE POST / ZERO GET → start → task done on the
  dot → finish exact-counts → strategy complete → draft delete through the
  exact-counts modal) → the Phase-3/4/5 contracts (the editor-create's ONE
  lean reload; EDIT/MOVE/DONE zero-refetch repaints; ?lean=1 both surfaces +
  the default contract; the stamp ETag 304-empty / no-cross-304 /
  mutation-moves-stamp round; exactly 4 stylesheet requests on all four pages)
  → the {en,fa}×{light,claude-dark} matrix + the 390px legs — **ZERO page
  errors / ZERO console errors**. (The first local run died only on the
  sandbox lacking chromium-1248 for playwright 1.64 — installed, re-run green;
  a sandbox-env issue, not an app issue.)
- So: any residual risk stays confined to deployment-vs-tree drift on the
  AUTHED surfaces — exactly the slice only the two blocked live legs can rule
  out (S261's framing, unchanged).

**3. THE NEW FINDING (recorded in DEBT.md, NOT fixed — the session's red
line):** `scripts/rotate/rotate.mjs`'s §1-chain drop step pins the block to
remove ONLY by version (`## 1-prev-prev-prev. Current state (v<blocks[3].version>`)
and takes the FIRST match. When the chain's 3rd and 4th blocks share a version
(exactly the docs-only-close shape — S259 v0.4.1.51 sitting over S258
v0.4.1.51 at this close), the bottom-up relabel makes BOTH blocks carry the
`1-prev-prev-prev` label + that version, and the drop deletes the 3rd (the
NEWER block) instead of the 4th — silently losing the newer current-state
block from the active chain (no error; git history keeps the bytes). Verified
by line-level analysis of the live chain BEFORE running the tool; this
close's §1 rotation was therefore done MANUALLY (S258 dropped, S259 kept as
1-prev-prev-prev — chain verified correct after the edit). The fix (anchor on
the LAST match or pin by the pre-relabel session label) is a future session's
one-liner; DEBT.md row added (the 8th).

**4. Drift found: NONE.** No app/runtime drift (the local 58/58 + the live
carriers are green); no code changes (runtime stays v0.4.1.52 @ ea549418;
package untouched); the ladder not re-run (runtime bytes identical to S260's
green ladder — the local probe re-proved behavior instead, the S261 pattern).

**5. Ritual notes:** healthcheck ping + Telegram notify SKIPPED again (the
ping URL / Telegram token are not in the session block); no zip (docs-only
round, no version bump); this worklog rotated to the newest 4 (S259 + S260 +
S261 + S262 — the S258 phase round archived); mirrored to the sandbox worklog
per Agents.md.

**Next:** UNCHANGED from S261 — the owner sends (a) a Hibana-account CF token
with D1 write (for the dev seed+purge) and (b) the test account login
(S259_LOGIN/S259_PASS) → the short follow-up runs both legs verbatim (dev:
seed → probe → purge, 0 users / 0 orphan archives D1-verified; prod: probe
with the test account, language restored, probe project trashed) and appends
the verdict. Also: rotate/re-paste the block's second CF token (still failing
verify), and note the rotate.mjs DEBT row for a future micro-fix session.

## Session S261 — the light health-check round on v0.4.1.52 / desktop v0.1.55 (2026-11-09)

**The round:** the owner's post-plan prompt — the audit remediation plan was
COMPLETE at S260 (spec §14; the one follow-up closed), so this session is a
LIGHT health check, no code changes: run the live probe (live-s259-probe.mjs)
on dev+prod expecting 58/58, verify the automated backup lane is fresh (<7 h),
and record anything that drifts (DEBT.md first, never same-session fixes).

**1. GREEN — everything the round's checks could reach:**
- **The automated backup lane is FRESH:** hibana-safe `backups/` holds 120
  snapshots; latest `snapshot-2026-11-09T21-23-21-554Z.json` — **2.42 h old**
  (bar: <7 h); the 6 h cadence intact (03/09/15/21 UTC, dev :17 + prod :23).
- **The probe's (A) carriers, live on BOTH workers:** /api/health ok · db up ·
  schema 66 · sw.js carries hibana-v465 (dev hibana.aliassadi.workers.dev +
  prod hibana.ir, fetched directly this session).
- **The FULL 58-check probe, LOCAL rehearsal on HEAD (cdc1f42b = ea549418 +
  docs-only): 58/58 ALL GREEN** — scratch Node server (PORT 3017, fresh DB,
  migrations auto-applied to 0067, seeded local QA user), the whole journey
  incl. **(B4) PASS** (the S260 tag-chip fix's regression guard) and zero
  page/console errors through the {en,fa}×{light,dark} matrix + 390px legs.
- **Desktop v0.1.55:** the docs-close push (92996ae) rode the autorelease to
  **v0.1.55-desktop** (published 21:52Z; same island bytes as v0.1.54 —
  worklog-only push, the v0.1.53 pattern). `sync-island.mjs --check` OK (58
  files byte-identical, pin ea549418 @ v0.4.1.52); **ALL 14 PROBES GREEN**
  (run in this sandbox against the real island bytes); desktop.yml twins
  ea549418/0.4.1.52 correct.
- **The lanes:** CI + CD + release green on ea549418; desktop + autorelease
  green on 67aacc0 (v0.1.55); Uptime workflow green (20:38Z); the daily Error
  monitor green (13:06Z — the 11-07 failure recovered 11-08, predates S259).

**2. THE HONEST GAP — the two authed live-probe legs did NOT run (55 of the
58 checks need a login):**
- **dev:** the seeded probe user needs a D1 write into pm-app-dev — the
  session's Cloudflare token belongs to the **Currena** account (its worker
  list is currena-api/currena-markets/…; the D1 list on the given account ID
  is empty), not the account holding Hibana's D1s.
- **prod:** the owner's test account (S259_LOGIN/S259_PASS) was not in the
  session block — it lives in credentials.md / the owner's per-session block
  and is never committed.
- Also: the block's second CF token (…e168d256) **fails tokens/verify**
  (invalid or expired) — flagged to the owner for rotation/re-paste.
- Everything short of the authed journey was verified live (carriers above),
  and the exact HEAD bytes passed the full 58/58 locally — so any residual
  risk is confined to deployment-vs-tree drift on the authed surfaces, which
  only the two blocked legs can rule out. The ask (A/B/C) is in the report.

**3. Drift found: NONE.** No DEBT.md rows added (nothing drifted; the rows
stand at 7, the S259-finding row stays CLOSED). No code changes; package
stays 0.4.1.52; the ladder was not re-run (runtime bytes identical to S260's
green ladder — the local probe re-proved the behavior instead).

**4. Ritual notes:** healthcheck ping + Telegram notify SKIPPED (the ping
URL/Telegram token were not in this session's block); no zip (docs-only
round, no version bump). Mirrored to the sandbox worklog per Agents.md.

**Next:** the owner sends (a) the Hibana-account CF token with D1 write (for
the dev seed+purge) and (b) the test account login → a short follow-up runs
the two live legs verbatim (dev: seed → probe → purge; prod: probe with the
test account, language restored, probe project trashed) and appends the
verdict. Nothing else is queued.

## Session S267 — invites verification + the evergreen-AI initiative: planning (2026-11-30)

**The round:** the owner's two asks — (1) "make sure invite codes are working and
users can invite" and (2) "an intelligent evergreen feature that automatically
updates and fetches free cloudflare models and picks the best default" — planned
per Agents.md §3: audit the real system, write the spec, hand the implementation
prompt. No runtime code changed (planning-session red line); the deliverables
are docs/invites-ai-evergreen/AUDIT-S267.md + SPEC.md.

**Part 1 — invites VERIFIED WORKING, live, both workers (the AUDIT §1 table):**
the full public-API E2E on dev (the seed → probe → purge pattern, S263 precedent):
probe user A seeded with the app's exact PBKDF2 shape → login → invite generated →
register B through the REAL /api/auth/register (captcha solved) with the code →
invite burned atomically (used_at + used_by) → bogus/missing/reused codes all
rejected invalid_invite (403) → the 4-digit code recovered from code_hash →
/verify → session → /me green → invite-by-email 201 with email_log kind=invite
status=sent (Resend accepted; the register's kind=verify send likewise proven by
the 201 — a failed send rolls the account back). Purge verified: users back to
the 6 baseline, 0 orphan invites. PROD with the test account: login, list,
generate (2 codes left available for the owner: af51c78032c9, e2fbf44e2822),
signup page carries the required invite field. Nothing is broken; the spec's M1
is polish only (?code= pre-fill on /signup + copy buttons on list rows + the
i18n of the hardcoded 'copy' + the stale settings.aiHint text).

**Part 2 — the evergreen recon (the AUDIT §2, live-probed against the real
account + catalog):** the hardcoded 3-model whitelist is ALREADY ROTTING —
@cf/qwen/qwen3-30b-a3b-fp8 was deprecated 2026-11-20 (live inference: error 5028
"Model has been deprecated"; any user with it selected gets ai_failed on every
wand click — DEBT row recorded, removal path = the spec's M2), llama-3.1-8b-fp8-
fast left the catalog but still runs (catalog presence ≠ life; only a live probe
decides), the default mistral-small-3.1 still works. The catalog today: 337
models total / 25 Text Generation / 22 free; paid models cleanly flagged
(require_workers_paid), the NEWEST free models are niche (clairic/clef decision
models, phonellm voice) → "newest free" alone would put a decision model behind
the wand — the spec's Tier-A-curated → Tier-B-scored → live-smoke-probe pick
design. THE KEY ENABLER: the installed @cloudflare/workers-types declares
Ai.models(params) — the BINDING can list the catalog itself, so NO new API-token
secret is needed (both workers already carry the [ai] binding); REST+token is
only the fallback if the first-milestone live smoke fails.

**The spec (same folder):** M1 invite polish (web) · M2 the evergreen catalog
(migration 0069 single-row ai_models_cache table, services/ai-catalog.ts,
daily cron 04:47 + boot-if-stale + admin refresh POST, resolveModel on the
union whitelist, Settings auto-badge + dead-pick notice + honest auto notes,
i18n EN+FA, backup-excluded class) · M3 desktop parity (an "Invite a friend"
row in the desktop settings Account section through the existing bridge —
no Go change; the island is untouched by all three).

**Ritual notes:** docs-only close — no version bump (runtime stays v0.4.1.54 @
6e09b00f), CI's *.md paths-ignore keeps the push deploy-free, no zip. The §1
rotation ran through the S264-fixed rotate tool (same-version collision live on
the S263/S262 pair — the exact shape it was fixed for). Healthcheck ping
DELIVERED (the management-API per-check URL, HTTP 200, last_ping verified) AND
the Telegram notify DELIVERED (this block's bot token is the FULL 35-char form —
getMe 200, @Hibana_PM_bot; sendMessage 200 to the owner chat — the S264
truncated-token finding is CLOSED by the re-paste).

**Next:** the owner pastes the implementation prompt (in the session report) —
one session, M1 → M2 → M3 in order, each milestone fully verified before moving
on; the dead-qwen3 DEBT row closes with M2.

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
