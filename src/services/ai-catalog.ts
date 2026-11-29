// src/services/ai-catalog.ts — the evergreen Workers AI model catalog (S267 spec M2).
//
// The static 3-model whitelist was rotting (AUDIT-S267 §2.2: qwen3-30b-a3b-fp8
// deprecated 2026-11-20, hard-failing every wand call for users who picked it; catalog
// presence ≠ life — only a live probe decides). This module keeps the app's model
// list CURRENT: the `Ai` binding lists the account's real catalog (verified live on
// the dev worker this session — 25 text-gen models, paid cleanly flagged, the shape
// below), we filter it to the wand-safe subset, pick a working default through a
// curated→scored→live-probe ladder, and cache the result in ONE D1 row
// (ai_models_cache, migration 0070 — backup-EXCLUDED: a self-healing derived cache).
//
// Refresh triggers (spec M2.5): the daily cron (04:47 UTC, off the backup :17/:23
// grid and the */30 reminder grid), a boot-if-stale waitUntil (>24h), and the
// owner's POST /api/admin/ai-models/refresh. A refresh NEVER throws — on any
// failure the old row stands and the caller serves it (a catalog hiccup must never
// shrink the working whitelist or take down a cron tick).
//
// Portability: everything here is structural (no workers-types import) — Node and
// unit tests import freely; without a binding the registry degrades to the static
// seed (services/ai.ts STATIC_REGISTRY), same as the AI route's 503 degradation.

import type { Config } from '../types'
import { log } from '../lib/log'
import {
  DEFAULT_AI_MODEL,
  STATIC_REGISTRY,
  type AiModelInfo,
  type AiRunner,
} from './ai'

// ---------------------------------------------------------------------------
// The catalog shape (the live binding probe, 2026-11-29: keys id/source/name/
// description/task{name}/created_at/tags/properties[{property_id,value}]).
// ---------------------------------------------------------------------------

/** One entry of the `Ai.models()` catalog listing (structural — kept loose where
 *  the catalog is rich: unknown keys are simply ignored by the readers below). */
export interface CatalogModel {
  name: string
  description?: string
  created_at?: string
  task?: { name?: string } | Array<{ name?: string }>
  properties?: Array<{ property_id?: string; value?: unknown }>
}

/** The binding slice refreshAiCatalog needs: the wand's `run` (the default's live
 *  smoke probe) + the catalog `models()` listing (verified at runtime on the dev
 *  worker this session — the AUDIT D2 decision holds; REST+token is the fallback
 *  path only if the binding ever breaks, which it has not). */
export interface AiCatalogBinding extends AiRunner {
  models(params: { task?: string; per_page?: number }): Promise<CatalogModel[]>
}

/** The cached registry row + the derived fields every reader serves. */
export interface AiRegistry {
  models: AiModelInfo[]
  default: string
  fetchedAt: string
  source: 'binding' | 'seed'
}

/** How the registry row is stored in ai_models_cache (models_json stringified). */
interface CacheRow {
  models_json: string
  default_model: string
  fetched_at: string
  source: string
}

// ---------------------------------------------------------------------------
// filterCatalog — the wand-safe subset (spec M2.2 gates, each pinned by tests)
// ---------------------------------------------------------------------------

/** Niche-model regex (a NAMED export so tests pin it): voice agents, decision
 *  models, value extraction, compute/forecast, rerankers, embeddings, guards/
 *  moderation, classifiers, fine-tune adapters. The AUDIT's live catalog named
 *  clairic/clairic-flash (extract/compute/forecast), clef/clef-flash/clef-omni
 *  (decision), phonellm-mini-alpha-2 (voice) — a naive "newest free" default would
 *  have put one of these behind the polish/translate wand. Tested against name AND
 *  description. */
export const NICHE_MODEL_RE = /(voice|decision|extract|compute|forecast|rerank|embedding|guard|moderation|classifier|lora$)/i

/** A model's property value by id ("require_workers_paid", "function_calling",
 *  "reasoning", "context_window") — the catalog's properties[] is a KV array. */
function prop(m: CatalogModel, id: string): unknown {
  return m.properties?.find((p) => p.property_id === id)?.value
}

function isPaid(m: CatalogModel): boolean {
  return prop(m, 'require_workers_paid') === 'true'
}

function isReasoning(m: CatalogModel): boolean {
  return prop(m, 'reasoning') === 'true'
}

function hasFunctionCalling(m: CatalogModel): boolean {
  return prop(m, 'function_calling') === 'true'
}

function contextWindow(m: CatalogModel): number | null {
  const v = prop(m, 'context_window')
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

function taskName(m: CatalogModel): string {
  const t = m.task
  if (Array.isArray(t)) return t[0]?.name ?? ''
  return t?.name ?? ''
}

/** Gates: Text Generation task; free (NOT require_workers_paid); NOT niche by the
 *  regex on name + description. The regex is tested against the name and the
 *  description SEPARATELY — the `lora$` anchor is a name-suffix contract (a
 *  concatenated hay would end with the description and the anchor could never
 *  fire). Deterministic + pure — the unit tests pin each gate against the AUDIT's
 *  live catalog snapshot. */
export function filterCatalog(models: CatalogModel[]): CatalogModel[] {
  return models.filter((m) => {
    if (taskName(m) !== 'Text Generation') return false
    if (isPaid(m)) return false
    if (NICHE_MODEL_RE.test(m.name ?? '') || NICHE_MODEL_RE.test(m.description ?? '')) return false
    return true
  })
}

// ---------------------------------------------------------------------------
// scoreModel — deterministic Tier-B ranking (spec M2.2)
// ---------------------------------------------------------------------------

/** +2 function calling; +3 NOT reasoning (the neuron-budget decision — a reasoning
 *  pass costs ~10-32 neurons vs ~3-5 for pure instruct, AUDIT D5); + up to 3
 *  recency (linear over a 365-day window, brand-new = 3); +1 context >= 131072.
 *  Pure + deterministic (the `now` parameter exists so tests can pin the recency
 *  math); curated-family presence is handled BEFORE scoring by pickDefault. */
export function scoreModel(m: CatalogModel, now: Date = new Date()): number {
  let score = 0
  if (hasFunctionCalling(m)) score += 2
  if (!isReasoning(m)) score += 3
  const created = m.created_at ? Date.parse(m.created_at.replace(' ', 'T') + 'Z') : NaN
  if (Number.isFinite(created)) {
    const ageDays = (now.getTime() - created) / 86_400_000
    if (ageDays <= 0) score += 3
    else if (ageDays < 365) score += 3 * (1 - ageDays / 365)
  }
  const ctx = contextWindow(m)
  if (ctx !== null && ctx >= 131_072) score += 1
  return score
}

// ---------------------------------------------------------------------------
// pickDefault — curated families first, then scored, then a LIVE probe (spec M2.2)
// ---------------------------------------------------------------------------

/** Tier A curated families, in priority order (AUDIT D5): the mistral-small
 *  instruct line (today's default — pure instruct, strong FA), then qwen
 *  non-reasoning instruct, then llama instruct, then gpt-oss. Family matches are
 *  candidates BEFORE any scoring — the curated picks are the known-good wand
 *  models; scoring only ranks the unknowns. */
const TIER_A_FAMILIES: Array<{ re: RegExp; nonReasoningOnly: boolean }> = [
  { re: /^@cf\/mistralai\/mistral-small-[^/]*instruct/, nonReasoningOnly: true },
  { re: /^@cf\/qwen\/qwen[^/]*instruct/, nonReasoningOnly: true },
  { re: /^@cf\/meta\/llama[^/]*instruct/, nonReasoningOnly: false },
  { re: /^@cf\/openai\/gpt-oss/, nonReasoningOnly: false },
]

/** Tier A candidates: EVERY curated-family match, ordered by family priority (all
 *  mistral-small instruct matches first, then qwen non-reasoning instruct, then
 *  llama instruct, then gpt-oss) — a whole family can be dead and the ladder still
 *  walks down the list. If NO family matches, pickDefault falls to Tier B scoring. */
function tierACandidates(filtered: CatalogModel[]): CatalogModel[] {
  const out: CatalogModel[] = []
  const seen = new Set<string>()
  for (const family of TIER_A_FAMILIES) {
    for (const m of filtered) {
      if (seen.has(m.name) || !family.re.test(m.name)) continue
      if (family.nonReasoningOnly && isReasoning(m)) continue
      seen.add(m.name)
      out.push(m)
    }
  }
  return out
}

export interface PickedDefault {
  model: string
  probed: boolean
}

/** Probe one candidate with a single 8-token inference (a few neurons — the ONLY
 *  live truth: catalog presence ≠ life, AUDIT 2.2 finding 2). Never throws. */
async function probeModel(ai: AiRunner, model: string): Promise<boolean> {
  try {
    const res = await ai.run(model, {
      messages: [{ role: 'user', content: 'Reply with: ok' }],
      max_tokens: 8,
    })
    const r = res as { response?: string; choices?: Array<{ message?: { content?: string } }> }
    const text = typeof r.response === 'string' ? r.response : r.choices?.[0]?.message?.content
    return typeof text === 'string' && text.trim() !== ''
  } catch {
    return false
  }
}

/** The default-pick ladder (max 3 candidates live-probed, AUDIT D5): Tier A
 *  curated-family matches in order, else the Tier B top-3 by score; the first
 *  candidate whose probe returns text wins. None pass → the previous default
 *  (probed once more if it was not already tried) → the static floor. */
export async function pickDefault(
  filtered: CatalogModel[],
  probe: (id: string) => Promise<boolean>,
  previousDefault?: string,
): Promise<PickedDefault> {
  const tierA = tierACandidates(filtered)
  const candidates = (tierA.length ? tierA : [...filtered].sort((a, b) => scoreModel(b) - scoreModel(a)))
    .slice(0, 3)
    .map((m) => m.name)
  const tried = new Set<string>()
  for (const id of candidates) {
    tried.add(id)
    if (await probe(id)) return { model: id, probed: true }
  }
  if (previousDefault && previousDefault !== DEFAULT_AI_MODEL && !tried.has(previousDefault)) {
    if (await probe(previousDefault)) return { model: previousDefault, probed: true }
  }
  return { model: DEFAULT_AI_MODEL, probed: false }
}

// ---------------------------------------------------------------------------
// buildRegistry — catalog entries → AiModelInfo (curated knowledge preserved)
// ---------------------------------------------------------------------------

/** Human label from the model id: strip `@cf/…/`, split the last segment on `-`,
 *  capitalize each token's first letter. "mistral-small-3.1-24b-instruct" →
 *  "Mistral Small 3.1 24b Instruct". */
function labelFromName(name: string): string {
  const last = name.split('/').pop() ?? name
  return last
    .split('-')
    .map((tok) => (tok ? tok[0].toUpperCase() + tok.slice(1) : tok))
    .join(' ')
}

/** Map the filtered catalog to the registry shape. Curated STATIC_REGISTRY entries
 *  keep their hand-written label/note, their measured neurons and their FA rating
 *  (the audit's "curated note" clause); auto-discovered models get an honest
 *  marker note and `fa: 'unknown'` — never a fabricated rating. */
export function buildRegistry(filtered: CatalogModel[]): AiModelInfo[] {
  const curated = new Map(STATIC_REGISTRY.map((m) => [m.model, m]))
  const out: AiModelInfo[] = []
  for (const m of filtered) {
    const known = curated.get(m.name)
    const ctx = contextWindow(m)
    const auto = { createdAt: m.created_at ?? '', ctx, fc: hasFunctionCalling(m), reasoning: isReasoning(m) }
    out.push(
      known
        ? { ...known, auto }
        : {
            model: m.name,
            label: labelFromName(m.name),
            note: 'auto',
            fa: 'unknown',
            inPerM: null,
            outPerM: null,
            auto,
          },
    )
  }
  return out
}

// ---------------------------------------------------------------------------
// The D1 row (single-row upsert; readers never write)
// ---------------------------------------------------------------------------

const SEED_EPOCH = '1970-01-01T00:00:00.000Z'

/** Seed the row if the table is empty (spec M2.1): the static registry with
 *  source='seed' and fetched_at=epoch — "never fetched", so the boot-if-stale
 *  refresh (and the fetchedAt-older-than-24h rule) fires on the next request. */
export async function seedIfEmpty(db: Config['db']): Promise<void> {
  const rows = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM ai_models_cache')
  if ((rows[0]?.n ?? 0) > 0) return
  await db.execute(
    'INSERT INTO ai_models_cache (id, models_json, default_model, fetched_at, source) VALUES (1, ?, ?, ?, ?)',
    [JSON.stringify(STATIC_REGISTRY), DEFAULT_AI_MODEL, SEED_EPOCH, 'seed'],
  )
}

/** Read the cached registry. NEVER hits the network (the route stays fast). The
 *  served list is the cached catalog registry MERGED with any static entry the
 *  catalog no longer lists (e.g. llama-3.1-8b-fast: out of the catalog but still
 *  running — the union whitelist keeps it working, so the Settings list keeps
 *  showing it; a hidden-but-valid pick is a lie the dead-pick notice would tell).
 *  On ANY read error (pre-migration DB, Node path) degrade to the static seed —
 *  the settings page must never crash over a cache miss. */
export async function getRegistry(db: Config['db']): Promise<AiRegistry> {
  try {
    await seedIfEmpty(db)
    const rows = await db.query<CacheRow>('SELECT models_json, default_model, fetched_at, source FROM ai_models_cache WHERE id = 1')
    const row = rows[0]
    if (!row) throw new Error('empty')
    let models: AiModelInfo[] = []
    try {
      const parsed: unknown = JSON.parse(row.models_json)
      if (Array.isArray(parsed)) models = parsed as AiModelInfo[]
    } catch {
      models = []
    }
    if (models.length === 0) models = [...STATIC_REGISTRY]
    // Merge the static stragglers (in the whitelist, missing from the catalog list).
    const present = new Set(models.map((m) => m.model))
    for (const m of STATIC_REGISTRY) if (!present.has(m.model)) models.push(m)
    const source = row.source === 'binding' ? 'binding' : 'seed'
    const fallbackDefault = STATIC_REGISTRY.some((m) => m.model === row.default_model) || models.some((m) => m.model === row.default_model)
      ? row.default_model
      : DEFAULT_AI_MODEL
    return { models, default: fallbackDefault, fetchedAt: row.fetched_at, source }
  } catch {
    return { models: [...STATIC_REGISTRY], default: DEFAULT_AI_MODEL, fetchedAt: SEED_EPOCH, source: 'seed' }
  }
}

// ---------------------------------------------------------------------------
// refreshAiCatalog — the orchestrator (cron + boot + admin; NEVER throws)
// ---------------------------------------------------------------------------

export interface RefreshResult {
  ok: boolean
  probedDefault: boolean
  registry: AiRegistry
}

/** Refresh the catalog and upsert the row in ONE write. On ANY failure (binding
 *  missing, catalog call threw, empty catalog, pick found nothing): keep the old
 *  row byte-for-byte, log a warning, and return the STALE registry — a refresh
 *  failure must not take down a cron tick, a boot, or the admin route (the route
 *  reports ok:false so ops can see it). */
export async function refreshAiCatalog(cfg: Config): Promise<RefreshResult> {
  const ai = cfg.ai as AiCatalogBinding | undefined
  try {
    if (!ai?.models) throw new Error('AI binding unavailable (Node path or binding missing)')
    const catalog = await ai.models({ task: 'Text Generation', per_page: 100 })
    if (!Array.isArray(catalog) || catalog.length === 0) throw new Error('catalog listing empty')
    const filtered = filterCatalog(catalog)
    if (filtered.length === 0) throw new Error('no wand-safe free models in the catalog')

    const previous = await getRegistry(cfg.db)
    const pick = await pickDefault(filtered, (id) => probeModel(ai, id), previous.default)
    const models = buildRegistry(filtered)

    await cfg.db.execute(
      `INSERT INTO ai_models_cache (id, models_json, default_model, fetched_at, source) VALUES (1, ?, ?, ?, 'binding')
       ON CONFLICT(id) DO UPDATE SET models_json = excluded.models_json, default_model = excluded.default_model, fetched_at = excluded.fetched_at, source = 'binding'`,
      [JSON.stringify(models), pick.model, new Date().toISOString()],
    )
    log.info('ai_catalog_refreshed', { models: models.length, default: pick.model, probed: pick.probed })
    return { ok: true, probedDefault: pick.probed, registry: { models, default: pick.model, fetchedAt: new Date().toISOString(), source: 'binding' } }
  } catch (err) {
    log.warn('ai_catalog_refresh_failed', { err: err instanceof Error ? err.message : String(err) })
    const stale = await getRegistry(cfg.db)
    return { ok: false, probedDefault: false, registry: stale }
  }
}

/** Boot-if-stale (spec M2.5): refresh only when the cached row is >24h old (or a
 *  seed). Called via ctx.waitUntil from the Workers fetch entry — zero request
 *  latency; a missed cron self-heals on the next request. Never throws. */
export async function refreshIfStale(cfg: Config, maxAgeMs = 24 * 3600 * 1000): Promise<void> {
  try {
    const rows = await cfg.db.query<CacheRow>('SELECT fetched_at, source FROM ai_models_cache WHERE id = 1')
    const row = rows[0]
    if (!row) {
      await seedIfEmpty(cfg.db)
      return
    }
    const age = Date.now() - Date.parse(row.fetched_at)
    if (!Number.isFinite(age) || age > maxAgeMs) await refreshAiCatalog(cfg)
  } catch {
    // A boot-path failure is never fatal — the cron/admin paths still work.
  }
}
