# SPEC — Invites polish (M1) · Evergreen AI model catalog (M2) · Desktop invites (M3)

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Initiative folder: `docs/invites-ai-evergreen/` (this spec + `AUDIT-S267.md`, the evidence base)
Baseline version: v0.4.1.54 · schema 67 (next migration: **0069**) · sw.js hibana-v466
One implementation session, three milestones in order. If the session runs long, close after any fully-verified milestone and hand the rest on — never half-verify a milestone.

---

## Goal

1. **M1 — the invite funnel gets friction-free:** the invite email and the Settings list make using an invite code one click + zero typing, and every invite surface is bilingual.
2. **M2 — the AI model list becomes evergreen:** the app always knows the CURRENT free Cloudflare text-generation models, auto-refreshes them daily, and always has a working default — never a deprecated ghost, never a paid model, never a niche model behind the wand.
3. **M3 — desktop parity:** a Hibana Desktop user can invite a friend from the desktop settings sheet, same as on web.

## Out of scope (deliberate)

- The wand's prompts, S77/S88 translate guards, wrapper stripping — untouched.
- Invite expiry / quotas / owner-only invites — the every-member-can-invite decision (2026-09-10) stands.
- Streaming AI responses, new AI actions, per-user model overrides server-side.
- Any MCP Phase 2 work (separate initiative; don't touch the mcp modules).
- Node self-host gaining AI (portability contract: Node keeps the 503 + static list degradation).

---

## M1 — Web invite polish

### M1.1 `?code=` pre-fill on /signup

- `src/services/email.ts` `inviteEmailHtml()`: the CTA link becomes `${origin}/signup?code=${encodeURIComponent(code)}` (keep the visible label `host/signup`; the code stays shown big in the email body for copy-paste).
- `public/js/signup-page.js`: inside the existing DOMContentLoaded scope, read `new URLSearchParams(location.search).get('code')`; if present and non-empty, set `document.querySelector('input[name="inviteCode"]').value` to it (string `.value` assignment only — NEVER innerHTML; the input has `maxlength=100`). Trim to 100 chars max. No i18n needed (no visible text).
- Note: `signup.html` already renders the field with `required` — correct while registration is invite-only on both workers (verified live).

### M1.2 Copy buttons on the invite list rows + i18n the hardcoded "copy"

- `src/routes/registration.ts` `GET /invites` htmx fragment (line ~287): each row gains a copy button, same pattern as the generated-row button (line ~302): `<button class="ghost" data-copy="${inv.code}">${t('settings.copyCode')}</button>`. The fragment is server-rendered — the button label must ride `localeOf(c)` + the i18n dictionary (see `src/lib/i18n.ts` for the server-side t() used by other htmx fragments; follow that exact pattern — never hardcode copy).
- Replace the hardcoded English `copy` label on the generated-row button (line ~302) with the same i18n call.
- The `onclick="navigator.clipboard.writeText('${code}')"` inline handler: `inv.code` is server-generated (`uuid().replace(/-/g,'').slice(0,12)` — hex only, no escaping risk), but migrate BOTH buttons to a delegated listener if the existing escape-lint/onclick conventions require it — check `eslint` + the escape-lint gate result and match the repo's current pattern for identical existing handlers (the generated-row button already ships this exact inline onclick; keeping it is consistent, changing it is fine only if ALL such handlers change).

### M1.3 Fix the stale AI hint (rides M1 because it's one i18n line, content lands with M2)

- `i18n-en.js` / `i18n-fa.js` `settings.aiHint`: replace the "Default is Qwen3 30B (best Persian)" lie with: EN `"Free-tier models only — the best free model is auto-picked as the default and refreshed daily."` FA equivalent (keep the existing style of the FA dictionary).
- **This key's new text is only true after M2 deploys — land it in the SAME commit as M2's UI change or after M2's deploy, never before.**

### M1.4 i18n + carriers

- New keys EN+FA: `settings.copyCode` ("Copy code" / «کپی کد») — reuse `settings.inviteCopied` ("Copied invite code") for the toast (already exists). If any other visible string is added, add EN+FA both — the parity gate runs on both files.
- Cache-bust carriers: `signup-page.js` (bumped ?v=) wherever it is `<link>`/`<script src>`-referenced — check `grep -rn "signup-page.js?v=" public/`; `settings` pages if touched. Bump `sw.js` VERSION (hibana-v467) + the vitest sw-tripwire pins that assert it. Run `node scripts/check-cache-bust.mjs`.

### M1 verification (done = all green)

- [ ] Vitest: registration fragment tests updated/pinned (the list row now includes the copy button; i18n label rendered for `en` + `fa` locals).
- [ ] The E2E signup spec family (captcha/verify/reset specs) still green; add one Playwright leg: `/signup?code=abc123def456` → the invite input holds `abc123def456`.
- [ ] `npm run lint:escape` green (new markup is server-rendered from DB-derived `inv.code` — escape via the existing fragment-escaping conventions where the code is interpolated).
- [ ] Cache-bust + i18n parity + bundle-size gates green.
- [ ] Deployed to dev+prod (the full ladder per AGENTS.md), then live-checked: `/signup?code=test` shows the pre-fill; Settings → Invites shows copy buttons; the invite email (send one to the owner's own address) links with `?code=`.

---

## M2 — Evergreen AI model catalog (the core feature)

### M2.1 Migration 0069 (additive)

`migrations/0069_ai_models_cache.sql`:

```sql
-- 0069: evergreen Workers AI model catalog (S267 spec M2).
-- Single-row global cache: the auto-refreshed free text-gen model registry.
CREATE TABLE ai_models_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  models_json TEXT NOT NULL,            -- the registry array (shape below)
  default_model TEXT NOT NULL,          -- the live-probed default model id
  fetched_at TEXT NOT NULL,             -- ISO timestamp of the last successful refresh
  source TEXT NOT NULL DEFAULT 'seed'   -- 'binding' | 'seed' (static fallback served)
                                          -- 'seed' rows are written at boot if the table is empty
);
```

Registry entry shape inside `models_json` (superset of today's `FREE_TIER_MODELS` entry — existing keys keep their meaning so `settings-page.js` compatibility holds):

```ts
interface AiModelInfo {
  model: string            // '@cf/…' id
  label: string            // human label derived from the name
  note: string             // honest auto-note (see M2.4) or curated note
  fa: 'strong' | 'weak' | 'unknown'   // 'unknown' for auto-discovered models
  inPerM: number | null    // measured neurons — null for auto models
  outPerM: number | null
  auto?: {                 // present on auto-discovered entries
    createdAt: string      // catalog created_at (recency, shown in Settings)
    ctx: number | null     // context window
    fc: boolean            // function calling
    reasoning: boolean
  }
}
```

- Backup classification (`src/services/backup.ts`): **excluded** — a self-healing derived cache (the mcp_tokens/mcp_audit_log excluded-class precedent). The backup classification test gains the row.
- Seed: if the table is empty at boot, insert the static registry (M2.3's `STATIC_REGISTRY`) with `source='seed'`.

### M2.2 New service `src/services/ai-catalog.ts` (the brain — pure + unit-tested)

Exports (suggested shapes; keep every function < the fn-shape limits):

- `filterCatalog(models: CatalogModel[]): CatalogModel[]` — gates: `task.name === 'Text Generation'`; free (NOT `require_workers_paid === 'true'`); NOT niche: description/name regex `/(voice|decision|extract|compute|forecast|rerank|embedding|guard|moderation|classifier|lora$)/i` (test each gate against the AUDIT's live snapshot; keep the regex a named export for tests).
- `scoreModel(m: CatalogModel): number` — deterministic: `+2` function calling; `+3` NOT reasoning (pure instruct — the neuron-budget decision, AUDIT D5); `+ up to 3` recency (linear, `created_at` within 365 days, newest = 3); `+1` context window ≥ 131072; curated-family presence handled BEFORE scoring (M2.3).
- `pickDefault(filtered, probe: (id) => Promise<boolean>): Promise<{ model: string; probed: boolean }>` — ordered candidates: Tier A curated-family matches (families, in order: `@cf/mistralai/mistral-small-*instruct*` (non-reasoning), `@cf/qwen/qwen*` instruct non-reasoning, `@cf/meta/llama*instruct*`, `@cf/openai/gpt-oss*`), else Tier B top-3 by score; probe each with ONE live inference (`messages: [{role:'user',content:'Reply with: ok'}], max_tokens: 8` — a few neurons); first candidate that returns non-empty text wins; none pass → previous default (if it still probes) → static default.
- `buildRegistry(filtered, defaultModel)` — maps catalog entries to `AiModelInfo` (label from name: strip `@cf/`, title-case; note: see M2.4; `fa: 'unknown'`, `inPerM/outPerM: null`, `auto: {...}`).
- `refreshAiCatalog(cfg)` — the orchestrator (used by cron + boot + admin): reads `cfg.ai.models({ task: 'Text Generation', per_page: 100 })` (the binding — AUDIT D2; wrap in a structural type like `AiRunner` so Node/tests stay importable), filters, picks, writes the row in ONE upsert; on ANY failure: keep the old row, write `fetched_at` untouched, log via `log.warn`, return the stale row (NEVER throw — a refresh failure must not take down a cron tick or a boot).
  - FIRST MILESTONE SMOKE TEST (before writing this service's internals): a live `env.AI.models()` probe on the dev worker (e.g. a temporary wrangler dev script or the workers-smoke harness) — confirm the binding method exists at runtime and returns the catalog shape. If it does NOT: flip D2 to the REST fallback (a `CF_AI_CATALOG_TOKEN` Worker secret + REST URL), and record the flip in the commit message + Changelogs. The rest of the design is source-agnostic.

### M2.3 `src/services/ai.ts` changes (compat-preserving)

- `FREE_TIER_MODELS` → rename internally to `STATIC_REGISTRY` (keep exporting `FREE_TIER_MODELS` as an alias if tests/importers reference it — check with grep; the settings.ts:179 + routes/ai.ts:63 imports move to the cache reader).
- NEW `getRegistry(db): Promise<{ models: AiModelInfo[]; default: string; fetchedAt: string; source: 'binding'|'seed' }>` — reads the cache row; NEVER hits the network (the route stays fast).
- `resolveModel(model, registry)` — whitelist = registry ids (cached) ∪ static ids (D6: a catalog hiccup never shrinks the working whitelist); unknown → registry default. `runAiTransform` gains the registry parameter (threaded from the route) — the fn-shape/boundaries gates must stay green.
- `DEFAULT_AI_MODEL` stays as the static floor (Tier C) — no behavioral change for existing users.

### M2.4 Routes

- `GET /api/ai/models` (routes/ai.ts): response becomes `{ models, default, fetchedAt, source }` — `models` + `default` keep their exact shape/meaning (settings-page.js compat); `fetchedAt`/`source` are additive. Reads via `getRegistry` (no network).
- `POST /api/ai/text`: pass the registry to `runAiTransform`. **This is what kills the dead-qwen3 class:** a cached catalog that no longer lists qwen3-30b + the union whitelist means a user's stale localStorage qwen3 pick falls back to the default (remove the qwen3-30b entry from the STATIC registry in the same commit — it is dead live, AUDIT 2.2).
- `GET /api/settings` overview (settings.ts:179): `ai:` becomes `await getRegistry(cfg.db)` output (models + default + fetchedAt + source) — additive keys.
- `POST /api/admin/ai-models/refresh` (owner-scoped, in admin.ts, rate-limited like other admin writes): calls `refreshAiCatalog` ON demand, returns the new registry + a `probedDefault` field; on refresh failure returns 503 with the kept-row state (ops can see `source`).

### M2.5 Refresh triggers

- **Cron:** wrangler.toml `[triggers]` gains `"47 4 * * *"` (daily 04:47 UTC — off the backup :17/:23 grid and the 30-min reminder grid; add to BOTH top-level and `[env.prod.triggers]`). `src/lib/cron.ts` recognizes the new expression → `refreshAiCatalog(cfg)` (best-effort; a failed refresh logs + keeps the old row).
- **Boot:** `src/index.ts` (Workers entry ONLY — never server.ts): after app init, `ctx.waitUntil(refreshIfStale(cfg))` where `refreshIfStale` refreshes only when `fetched_at` is >24h old — zero request latency.
- **Admin:** the M2.4 POST endpoint.

### M2.6 Settings UI (settings-page.js + settings.html)

- The model `<select>` keeps working unchanged (compat shape). New/changed paint:
  - The **note line** handles `inPerM === null`: show `"${label} — free tier · auto-discovered · added ${shortDate}"` (or FA) instead of the neuron numbers; `fa === 'unknown'` shows `"Persian: unverified"` (new i18n key).
  - A **"Default (auto-picked)" badge** on the default option's label text (i18n key) — appended in the option's label, e.g. `Mistral Small 3.1 24B Instruct — Default (auto-picked)`.
  - **Dead-pick notice:** if the saved `localStorage` model is NOT in the registry, paint a small notice under the select: "Your saved model is no longer available — the auto-picked default is used." (i18n EN+FA) and select the default in the UI. Do NOT rewrite localStorage from the painter (the server-side resolveModel is the enforcer; the notice explains).
  - A muted line: "Model list auto-refreshed: {date}" from `fetchedAt` (i18n).
- `settings.html` copy: update ONLY if the section copy references the static list (check; the hint fix is M1.3's key).
- The AI section stays available only when the registry is non-empty (existing "Cloudflare Workers only" fallback branch stays for Node/offline).

### M2.7 i18n

New keys (EN + FA, parity gate): `settings.aiAutoBadge` ("Default (auto-picked)"), `settings.aiFaUnknown` ("Persian: unverified"), `settings.aiAutoNote` ("free tier · auto-discovered"), `settings.aiAddedAt` ("added {date}"), `settings.aiRefreshed` ("Model list auto-refreshed: {date}"), `settings.aiDeadPick` ("Your saved model is no longer available — the auto-picked default is used."), `settings.aiRefreshNow` (admin surface if added — skip if not surfaced in UI). Bump `i18n-en.js` + `i18n-fa.js` ?v= refs + the lazy-fa injector literal per the cache-bust choreography, and the parity gate count.

### M2.8 Tests (vitest)

- `ai-catalog.test.ts`: filterCatalog gates (niche names rejected — use the AUDIT's live names: clairic, clef, phonellm; paid flagged; non-text-gen tasks out); scoreModel ordering (pure-instruct beats reasoning at same recency; newer beats older; fc + ctx bonuses); pickDefault with a fake probe (first-pass, fallthrough-on-fail ×3, all-fail → previous default, previous-dead → static); refreshAiCatalog (happy path upserts; catalog throw → keeps old row, no throw; empty catalog → keeps old row); getRegistry seed path (empty table → static seed row).
- `ai.test.ts` updates: resolveModel against a cache registry + union whitelist (stale qwen3 pick → default); the models route shape; the settings overview `ai` embed; the admin refresh route (owner-only, failure 503 with kept row).
- Backup classification test: `ai_models_cache` excluded.
- Pin the sw VERSION tripwire + any settings-page carrier pins the suite already asserts (grep the failing test names on first run and re-pin per the documented re-pin ritual).

### M2.9 E2E (Playwright)

- Settings page: the model select renders the LIVE registry (dev), the default option carries the badge, the note line paints (no fabricated numbers), and a forced-dead saved pick (`localStorage 'hibana-ai-model' = '@cf/qwen/qwen3-30b-a3b-fp8'`) shows the dead-pick notice + the default selected.
- (The wand round itself is already covered — do not duplicate.)

### M2.10 M2 verification (done = all green)

- [ ] `npm run verify` (tsc · eslint 0 · vitest · prod build · portability · fn-shape · boundaries) green.
- [ ] Cache-bust · i18n parity (new count) · precache · bundle-size · css-bundles · escape-lint · workers smoke — all green.
- [ ] e2e fleet green (sequential shards, zero flakes; re-pin documented carriers).
- [ ] Migration ritual: §12.1 fresh D1 backups dev+prod → migration 0069 applied dev → prod (bookmark first), `schema_version` 68 live on both.
- [ ] Deployed dev → live: `GET /api/ai/models` (authed) returns the live catalog with `source:'binding'`, `fetchedAt` fresh, a FREE default that is NOT `qwen3-30b-a3b-fp8` and NOT a paid/niche id; the admin refresh POST re-probes and 200s.
- [ ] Live wand check on dev: one polish call through the real UI on the auto default (a few neurons) returns text.
- [ ] The dead-qwen3 DEBT row is CLOSED in `docs/autopilot/DEBT.md` (its removal path was this milestone).

---

## M3 — Desktop invites (hibana-desktop repo)

### M3.1 The invite section in the settings sheet

- `frontend/dist/js/desktop-settings.js` (+ `desktop-settings.css` if needed): a new **"Invite a friend"** block inside the existing Account section (after the identity line, before Sign out):
  - An email input + a primary "Send invite" button → `hibanaFetch('/api/auth/invites/email', { method:'POST', body: JSON.stringify({ email }) })`; on `{ok:true}` toast/inline success (reuse the `settings.inviteSent` key + pattern), on error show `body.detail || body.error` (the endpoint's JSON errors — incl. the Resend-unconfigured 503 — are already honest).
  - Below it: "Generate invite code" (ghost) → `POST /api/auth/invites`; the returned code renders as a `<code>` + a copy button (clipboard via the existing patterns in desktop-owned JS; check desktop-sync.js for the copy/toast conventions) + a one-line status. Keep the list rendering minimal (last generated code + "shared to X" history is NOT needed v1).
  - All strings through the desktop i18n dictionaries — the keys already exist (verified: i18n-en.js:226-230 + `auth.inviteCode`); only a "Copy code" label may be missing → add EN+FA to BOTH desktop dicts if absent.
- The bridge needs NO Go change (any `/api/` path passes; verified bindings.go:488-490). `hibanaFetch` is already the sheet's transport.

### M3.2 Desktop verification (done = all green)

- [ ] `node scripts/sync-island.mjs --check` unchanged/OK (M1/M2 touched NO island files — the check proves it byte-exact).
- [ ] A new probe (extend `probe-settings.mjs` — follow its existing leg structure): the gear opens the sheet → the invite block renders EN+FA → "Generate invite code" against the mock bridge returns a code + copy works → the invite-by-email path returns the mock's `{ok:true}` + error-path paint (mock the 503).
- [ ] `go vet` (linux + GOOS=windows) + `go test ./internal/...` green (no Go change — must stay green untouched).
- [ ] The release choreography per repo convention (autorelease: version bump lands via the release flow; `web-ref.json` twins stay pointing at the SAME web pin — no island move).
- [ ] Live smoke on a real account (the owner's test account in the probe harness): a real invite email arrives (send to the owner's own address).

---

## Carrier + choreography summary (the full ladder, both repos)

Web: migration 0069 · services/ai-catalog.ts (new) · services/ai.ts · services/backup.ts · routes/ai.ts · routes/settings.ts · routes/admin.ts · routes/registration.ts · lib/cron.ts · index.ts · public/js/signup-page.js · public/js/settings-page.js · public/js/i18n-en.js · public/js/i18n-fa.js · public/settings.html (only if copy changes) · sw.js VERSION bump + test re-pins · package.json version bump (0.4.1.55) · Changelogs row + §1 rotation (the fixed rotate tool) · worklog S268 entry.
Desktop: desktop-settings.js (+css) · i18n dicts (if a key is added) · probe-settings.mjs · release bump.
Rituals: D1 backup → migrate dev → migrate prod · deploy dev → probe → deploy prod → probe · healthcheck ping + Telegram notify (real URLs from the session block) · the zip ritual per AGENTS.md.

## Done-criteria (the whole initiative)

- [ ] M1 all boxes checked + live-verified on both workers.
- [ ] M2 all boxes checked + live-verified on both workers (incl. a real wand call on the auto default).
- [ ] M3 all boxes checked (probes green, release out).
- [ ] Dead-qwen3 DEBT row closed; no new DEBT rows unless discovered and recorded.
- [ ] Changelogs + worklog + §1 rotation done; next-session prompt handed on for anything not finished.
