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

## Session S263 — the S261/S262 follow-up: BOTH authed live legs RUN AND GREEN (2026-11-10)

**The round:** the owner's follow-up with the credential gap finally closed —
the block carried a genuine HIBANA-account CF token + the test account login.
Objective verbatim from the prompt: run `scripts/live-s259-probe.mjs` against
dev and prod expecting 58/58 each; dev seed → probe → purge with the 0-users /
0-orphan-archives D1 verification; prod with the test account, language
restored, probe project trashed. No code changes; failures would go to DEBT.md
first. **Verdict: dev 58/58 + prod 58/58 — (B4) PASS both — drift NONE.**

**1. The credential self-check (the prompt's own gate) — PASSED:** the CF
token verifies ACTIVE and sees exactly ONE account, `Aliassadi@live.com's
Account` (6ff25b58…), whose D1 list carries **pm-app-prod (d842fcb5-…) +
pm-app-dev (80e02ce2-…)** — the exact UUIDs S262 recorded as the Hibana D1s
(the Currena block's empty-list/7404 failure mode re-checked and ABSENT). D1
REST read + write both proven live on pm-app-dev this session.

**2. THE DEV LEG — seed → probe → purge → D1-verify, ALL GREEN:**
`live-s259-devseed.mjs seed` (probe-s259-dev@hibana.local, the app's exact
PBKDF2 shape) → **58/58 ALL GREEN incl. (B4) PASS** (the S260 tag-chip
regression guard) — carriers (health ok / schema 66 / sw v465), the whole
login → projects → detail → kanban → sprint journey, the Phase-3/4/5
contracts, the {en,fa}×{light,dark} matrix + 390px legs, zero page/console
errors → `purge` → D1 REST verified: **probe users 0 · orphan archives 0 ·
users back to the 6 baseline** (projects 7, the pre-session count; the purge
cascade removed the probe project whole).

**3. THE PROD LEG — 58/58, with one honest ops incident (operator error,
remediated + verified in-session):** the FIRST run was killed mid-journey at
check 29 by the session's own `| head` output pipe (SIGPIPE) — the finally
block never ran, leaving the account language flipped to `en` + one un-trashed
probe project (b269a3c4…). Remediation, all through the app's REAL API (the
probe's own mechanism — login → PATCH /api/settings → DELETE /api/projects/:id,
no direct D1 writes): language restored to the account's ORIGINAL `fa` (the
S256-supplement record: "the loop ends on 'fa' and prod is the owner's real
account"), orphan project trashed — then the CLEAN re-run completed:
**58/58 ALL GREEN incl. (B4) PASS**, the probe restoring the language to `fa`
and trashing its own project in the finally block. Final state D1-verified:
**lang_now fa · 0 alive probe projects · 0 orphan archives** (5 trashed
S259-regression projects in total — 3 from earlier sessions + this session's
two; trash is the designed flow, the 7-day cron purges).

**4. Drift found: NONE.** No DEBT.md rows added (the 8 stand, incl. row 8);
no code changes (runtime stays v0.4.1.52 @ ea549418; package untouched); the
ladder not re-run (runtime bytes identical to S260's green ladder — the two
live legs re-proved the behavior on the REAL deployed workers, which was
exactly the slice S261/S262 could not reach). The counts stand CURRENT from
S260: vitest 1003/1003 · i18n 1711/1711 · e2e 518/518 · sw hibana-v465 ·
schema 66/0067.

**5. Ritual notes:** DEBT row 8 (rotate.mjs §1-drop) stays QUEUED for a
ladder-capable session per the prompt — this close rotated the §1 chain
MANUALLY again (S259 dropped, S260 kept; the tool's same-version collision
now LOAD-BEARING: all four chain blocks share v0.4.1.52 after this close, so
the NEXT docs-only close without the fix would hit the bug). Healthcheck ping
(via the REAL management-API per-check URL, the S253/S256 doctrine — the
block's `…/hibana` slug path stays unused) + Telegram notify (owner chat)
DELIVERED this time. No zip (docs-only round, no version bump). Mirrored to
the sandbox worklog per Agents.md.

**Next:** the queue is EMPTY — dogfood v0.4.1.52 + desktop v0.1.55. The one
named follow-up is DEBT row 8's micro-fix session (the rotate.mjs one-liner +
the fixture-chain verify + the ladder); a candidate hardening noted in chat:
the probe could guard its cleanup on abnormal termination (this session's
pipe-kill incident is the case study).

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

## Session S268 — the S267 implementation: invites polish (M1) + the evergreen AI catalog (M2) + desktop invites (M3) (2026-11-30, IN PROGRESS)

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

*(This entry is appended at session start per the repo's append-per-session
convention; the full record lands at close.)*
