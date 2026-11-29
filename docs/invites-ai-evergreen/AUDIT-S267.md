# AUDIT S267 — Invite codes (verification) + the evergreen AI model catalog (recon)

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Date: 2026-11-29 · Session: S267 (planning only — no runtime code was changed this session)
Owner ask: (1) "Make sure invite codes are working and users can invite. and it work. (it's really important)" (2) "For AI-assistant model… an intelligent ever-green feature that automatically update and fetches free cloudflare models, and pick the best one as default… BEST AND FREE AND MOST RECENT. Auto updated."
This audit is the evidence base for `SPEC.md` in the same folder. The implementation prompt lives in the session report (per AGENTS.md §3.4, no building happens in the planning session).

---

## Part 1 — Invite codes: VERIFIED WORKING (live evidence)

**Verdict: the invite system works end-to-end today, on both workers. Nothing is broken.** What follows is everything that was actually run (not inferred), so the implementation session can treat Part 1 as a baseline and spend its budget on the polish list + Part 2.

### 1.1 What was tested live — DEV (hibana.aliassadi.workers.dev), full E2E

Probe pattern: the repo's established seed → probe → purge (the S259/S263 precedent). A probe user A was seeded via the D1 REST API with the app's exact PBKDF2 hash shape (`pbkdf2$100000$saltB64$hashB64`), a second account B was then registered through the REAL public API, and every row was purged after — final D1 state re-verified **users back to the 6 baseline · 0 orphan invites**.

| # | Step | Result |
|---|------|--------|
| 1 | Seed probe user A (verified, known password) via D1 REST | PASS |
| 2 | `POST /api/auth/login` as A | PASS (200, session) |
| 3 | `GET /api/auth/captcha` → math question issued | PASS (HMAC token round-trips) |
| 4 | `POST /api/auth/register` with a BOGUS invite code (captcha solved) | PASS — rejected `invalid_invite` (HTTP 403) |
| 5 | `POST /api/auth/register` with NO invite code | PASS — rejected `invalid_invite` (HTTP 403) |
| 6 | `POST /api/auth/register` with a REAL generated code | PASS — 201, account created |
| 7 | D1: invite row burned | PASS — `used_at` + `used_by` both set |
| 8 | `POST /api/auth/register` reusing the SAME code (double-spend) | PASS — rejected `invalid_invite` |
| 9 | 4-digit code recovered from `email_verifications.code_hash` (SHA-256, brute-forced 10k space) → `POST /api/auth/verify` | PASS — 200, session cookie issued |
| 10 | `GET /api/auth/me` with B's session | PASS — the invited friend is fully IN |
| 11 | B's `email_verified_at` set | PASS |
| 12 | `POST /api/auth/invites/email` (invite-by-email, authenticated) | PASS — 201, code persisted, Resend accepted (email_log row: `kind=invite, status=sent`) |
| 13 | `email_log` evidence for the register's verification mail | PASS — `kind=verify, status=sent` (register rolls the account back if this send fails, so the 201 in step 6 proves the send) |
| 14 | Purge + baseline verification | PASS — 6 users, 0 orphans |

Notes from the probe: the atomic burn-first invite UPDATE (P1-b IO-2) is live and correct; the `invalid_invite` JSON status is **403** (errors.ts:143), which is why htmx surfaces it as a fragment — not a bug, recorded here so tests don't assume 400.

### 1.2 What was tested live — PROD (hibana.ir), owner test account

| # | Step | Result |
|---|------|--------|
| 1 | `POST /api/auth/login` (field is `login`, not `email`) | PASS |
| 2 | `GET /api/auth/invites` | PASS (list renders) |
| 3 | `POST /api/auth/invites` ×2 | PASS — codes `af51c78032c9`, `e2fbf44e2822` generated (left available; visible in Settings → Invites; harmless — noted for the owner) |
| 4 | `GET /signup` HTML | PASS — the invite-code field is present and `required` (correct: registration is invite-only on both workers — `OPEN_REGISTRATION` unset in both wrangler envs) |
| 5 | `/api/health` both workers | PASS — ok · db up · schema 67 |

Admin surface (read in code, not exercised): `/api/admin` carries an invite-count stat (admin.ts:481) and user deletes cascade invite ownership correctly (admin.ts:164-168).

### 1.3 Invite polish candidates (small, user-visible; none are bugs)

These ride into the spec as **M1** — ranked by value:

1. **`?code=` pre-fill on /signup.** The invite email links to bare `/signup`; the recipient must hand-type a 12-char code. Fix: link `${origin}/signup?code=${code}` + signup-page.js pre-fills the field from the URL param (value assignment — no new innerHTML sink). This measurably protects the "users can invite" funnel (typos = `invalid_invite` = a bounce).
2. **Copy buttons on the invite LIST rows.** The freshly-generated row has a copy button (registration.ts:302) but the Settings list rows (the `/api/auth/invites` GET fragment, registration.ts:287) have none — a code older than one page-load can only be re-typed from the screen.
3. **That generated-row copy button label is hardcoded English** ("copy", registration.ts:302) — should ride the i18n dictionary (EN+FA parity gate).
4. **Stale hint text:** `settings.aiHint` (i18n-en.js:106) still says "Default is Qwen3 30B (best Persian)" — the code default has been mistral-small-3.1-24b-instruct for months, and after M2 the default auto-updates anyway. The hint must say what M2 makes true.
5. **Desktop:** the desktop settings sheet (Account section) has no invite surface. The bridge already allow-lists any `/api/` path (bindings.go:488-490) and `hibanaFetch` is the settings sheet's transport, so an "Invite a friend" row is a contained desktop-frontend change — no Go change needed. All invite i18n keys already exist in the desktop dictionaries (copied wholesale). This is **M3** (web parity per the owner's standing rule).

Out of scope (deliberate): invite expiry, per-user invite quotas, owner-only gating — the 2026-09-10 decision ("every member can bring people they vouch for") stands; no evidence of abuse (rate limits: auth bucket 30/60s, invite-email 5/60s per IP).

---

## Part 2 — AI model selection: the registry is ALREADY ROTTING (recon for the evergreen feature)

### 2.1 Current architecture (what exists today)

- `src/services/ai.ts` — `FREE_TIER_MODELS` (a **hardcoded** 3-entry registry: mistral-small-3.1-24b-instruct · qwen3-30b-a3b-fp8 · llama-3.1-8b-instruct-fp8-fast) + `DEFAULT_AI_MODEL` (mistral-small-3.1-24b-instruct) + `resolveModel()` (unknown ids silently fall back to the default).
- `src/routes/ai.ts` — `GET /api/ai/models` serves the static registry; `POST /api/ai/text` validates `model` against it.
- `src/routes/settings.ts:179` — the settings overview embeds `ai: { models, default }` (same static list).
- Client: `settings-page.js` renders the `<select>` from that response, persists the pick in `localStorage 'hibana-ai-model'`; `magic-wand.js` + `ai-autopolish.js` send it per-request.
- The wand itself (prompts, S77 translate direction, S88 slop guard, wrapper stripping) is **not** in scope — only model discovery/default/whitelist plumbing.

### 2.2 Live findings (probed against the real account + catalog, 2026-11-29)

The Workers AI account catalog (`GET /client/v4/accounts/{id}/ai/models/search?task=Text Generation&per_page=100`, 337 models total · 25 Text-Generation today):

| Finding | Evidence | Impact |
|---|---|---|
| **A whitelist model is DEAD.** `@cf/qwen/qwen3-30b-a3b-fp8` was deprecated **2026-11-20** | live inference returns `"Model has been deprecated"`, error 5028; absent from the catalog | Any user who picked Qwen3 in Settings gets a hard failure on every wand click TODAY. `resolveModel` only falls back for UNKNOWN ids — a whitelisted-but-dead id passes validation and dies at the binding |
| A second whitelist model left the catalog but still runs | `@cf/meta/llama-3.1-8b-instruct-fp8-fast` absent from catalog; live run still works (silently mapped to a `-v2` variant) | Catalog absence ≠ death; and whitelist presence ≠ life — only a live probe decides |
| The default still works | mistral-small-3.1-24b-instruct in catalog + live run OK (mapped to v2) | The Magic Button itself is healthy for default users |
| Paid models are cleanly flagged | 3 today (`@cf/thinkingmachines/inkling-2-small`, `@cf/zai-org/glm-5.3`, `@cf/deepseek-ai/deepseek-v4.1-flash-1017`) carry `require_workers_paid: "true"` | Free/paid is a machine-readable property — no price parsing needed |
| **Newest ≠ best: the newest free models are NICHE** | The 7 newest free text-gen models include value-extraction (`clairic`/`clairic-flash`), decision models (`clef`/`clef-flash`/`clef-omni`), and a voice-agent model (`phonellm-mini-alpha-2`) | A naive "newest free" default would put a decision model behind the polish/translate wand. The pick must be "best for the wand's jobs," not "newest" |
| Good general-purpose free models exist and rotate | e.g. `@cf/qwen/qwen3.8-27b` (2026-08-17, fc+reasoning, 262k ctx), `@cf/google/gemma-4-26b-a4b-it` (2026-04-02), `@cf/swiss-ai/apertus-v1.5-8b` (2025-09-30), `@cf/utter-project/eurollm-9b-it` (2025-09-30), plus current default mistral-small-3.1 | There is always a sane free pick available |
| **The `Ai` binding can list models itself** | `@cloudflare/workers-types` (installed): `Ai.models(params?: AiModelsSearchParams): Promise<AiModelsSearchObject[]>` with `{ task, per_page, page, search, author, source, hide_experimental }`; returns the SAME shape as the REST catalog (`name`, `description`, `task.name`, `properties[]`) | **No new API-token secret is needed.** The deployed workers already carry the `[ai]` binding in both envs (wrangler.toml) — the evergreen source is `env.AI.models()`. A REST-with-token path is only a fallback if the binding proves broken on a live worker (first milestone smoke-tests it) |

### 2.3 Constraints that shape the design

- **Cost discipline:** Workers Free = 10,000 neurons/day; the wand is non-streaming, temp 0.2, `max_tokens` 2048. The repo's own analysis (ai.ts header): pure-instruct ≈ 3-5 neurons/call vs reasoning ≈ 10-32 — the default should stay a pure-instruct model; reasoning models remain user-selectable.
- **Portability:** the Node self-host path has no `Ai` binding → the AI route already degrades to 503; the evergreen cache must equally degrade to the static seed list (never crash the settings page).
- **Bilingual:** the wand translates EN↔FA; curated entries carry a `fa: strong|weak` flag. Auto-discovered models can't be FA-rated honestly — the UI needs a third, honest state.
- **Neuron pricing is NOT in the catalog** (only REST USD prices). Curated entries keep their measured in/out per-M neurons; auto entries show honest "auto · free" copy instead of fabricated numbers.
- **Desktop:** the island carries ONLY the kanban/sprint surfaces + desktop-owned layers. `settings-page.js`, `signup-page.js`, `magic-wand.js` are NOT island files; the desktop has no AI surface. **Zero desktop delta for M2** — the desktop settings sheet's Account section is where the M3 invite rows go.
- **Backup classification:** every new table must be classified (the S266 drift guard) — the cache table is a self-healing derived cache → EXCLUDED from backup (the mcp_tokens/audit_log precedent).
- **Schema ladder:** migrations are numbered (next: **0069**); the full D1 backup→dev→prod ritual applies.

### 2.4 Decisions (picked per AGENTS.md §1 — cheap, reversible, recorded)

| # | Decision | Options considered | Why |
|---|---|---|---|
| D1 | Verify invites, then polish (M1) — no rewrite | Rewriting the invite system | The E2E is green; the risk is UX friction (typing codes), not correctness |
| D2 | Catalog source = the `Ai` binding's `models()`; REST-token only as a fallback flag | REST + a new Worker secret; hardcoded refresh | No secret to rotate/leak; both workers already have the binding; binding failure degrades to the static list |
| D3 | Cache in D1, single-row table `ai_models_cache` (migration 0069) | KV; in-memory; per-user rows | D1-first repo pattern; global config (not user data); queryable by tests; KV stays screenshots-only |
| D4 | Refresh = daily cron + boot-if-stale (>24h) + owner POST /api/admin/ai-models/refresh | Request-time refresh; hourly | Models change daily, not hourly; request-time adds user latency; the boot path covers a missed cron |
| D5 | Default = Tier A curated-family match (mistral-small-instruct → qwen non-reasoning instruct → llama instruct → gpt-oss), else Tier B scored discovery (free + text-gen + non-niche + prefer pure-instruct + newest), else Tier C static default; **the pick must pass a live 1-token smoke probe** (max 3 candidates) | Newest-free-wins; price-weighted scoring | Protects against niche models (2.2), deprecated-but-cataloged ghosts, and dead whitelist entries alike; pure-instruct preference preserves the neuron budget; live probe is the only truth (2.2 finding 2) |
| D6 | Whitelist for `POST /api/ai/text` = cached catalog free text-gen ids ∪ static list (union) | Cache-only | A catalog API hiccup must never shrink the working whitelist; the static list is the floor |

### 2.5 DEBT row (recorded, not fixed — planning session red line)

The dead `@cf/qwen3-30b-a3b-fp8` whitelist entry is user-visible TODAY (anyone who selected it gets `ai_failed` on every wand call). It is recorded in `docs/autopilot/DEBT.md` with removal path = this spec's M2 (the evergreen list replaces the static registry wholesale). Not hotfixed in this session per AGENTS.md §3.4 (planning sessions don't build).

---

## Part 3 — Desktop impact summary

| Milestone | Web repo | Desktop repo |
|---|---|---|
| M1 invite polish | signup.html + signup-page.js + registration.ts fragment + settings list fragment + i18n-en/fa | **None** — neither file is an island file; no island re-pin (verify with `sync-island.mjs --check`) |
| M2 evergreen AI | services/ai-catalog.ts (new) + services/ai.ts + routes/ai.ts + routes/settings.ts + routes/admin.ts + migration 0069 + cron.ts + index.ts + settings-page.js + i18n ×2 + sw.js | **None** — no AI surface on the island; response shape stays backward-compatible (`models` + `default` keys unchanged) |
| M3 desktop invites | None | desktop-settings.js (+css) — an "Invite a friend" row in the Account section riding `hibanaFetch` through the existing bridge; i18n keys already shipped; new probe leg + release |
