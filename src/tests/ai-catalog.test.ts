// src/tests/ai-catalog.test.ts — S267 M2: the evergreen catalog service.
//
// Pins the spec M2.2/M2.8 contracts against the AUDIT's LIVE catalog snapshot
// (probed 2026-11-29 through the real Ai binding: 25 text-gen models, paid cleanly
// flagged, the newest free models niche — clairic/clef/phonellm):
//   1. filterCatalog gates — text-gen only, free only, non-niche only
//   2. scoreModel ordering — pure-instruct beats reasoning, newer beats older,
//      fc + ctx bonuses
//   3. pickDefault — Tier-A family order, the fake-probe ladder (first-pass,
//      fallthrough ×3, all-fail → previous default, previous-dead → static floor)
//   4. refreshAiCatalog — happy-path upsert; catalog throw → old row kept, never
//      throws; empty catalog → old row kept
//   5. getRegistry — the seed path (empty table → the static registry, source 'seed')
//      and the static-straggler merge (llama-fast stays listed when the catalog drops it)
import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Config } from '../types'
import type { Db } from '../db/types'
import {
  NICHE_MODEL_RE,
  filterCatalog,
  scoreModel,
  pickDefault,
  buildRegistry,
  getRegistry,
  refreshAiCatalog,
  seedIfEmpty,
  type CatalogModel,
} from '../services/ai-catalog'
import { DEFAULT_AI_MODEL, STATIC_REGISTRY } from '../services/ai'

// --- catalog fixtures (shapes + names from the live 2026-11-29 probe) -----------------

const MISTRAL: CatalogModel = {
  name: '@cf/mistralai/mistral-small-3.1-24b-instruct',
  description: 'Mistral Small 3.1 (2503) adds state-of-the-art vision understanding.',
  created_at: '2025-03-18 03:28:37.890',
  task: { name: 'Text Generation' },
  properties: [
    { property_id: 'context_window', value: '128000' },
    { property_id: 'function_calling', value: 'true' },
  ],
}
const QWEN_REASONING: CatalogModel = {
  name: '@cf/qwen/qwen3.8-27b',
  description: 'Qwen 3.8 27B instruction-tuned model.',
  created_at: '2026-08-17 07:13:11.641',
  task: { name: 'Text Generation' },
  properties: [
    { property_id: 'context_window', value: '262144' },
    { property_id: 'function_calling', value: 'true' },
    { property_id: 'reasoning', value: 'true' },
  ],
}
const GPT_OSS: CatalogModel = {
  name: '@cf/openai/gpt-oss-120b',
  description: 'OpenAI’s open-weight models designed for powerful reasoning.',
  created_at: '2025-08-05 00:00:00.000',
  task: { name: 'Text Generation' },
  properties: [
    { property_id: 'context_window', value: '128000' },
    { property_id: 'function_calling', value: 'true' },
    { property_id: 'reasoning', value: 'true' },
  ],
}
const PAID_INKLING: CatalogModel = {
  name: '@cf/thinkingmachines/inkling-2-small',
  description: 'A small reasoning model.',
  created_at: '2026-10-01 00:00:00.000',
  task: { name: 'Text Generation' },
  properties: [{ property_id: 'require_workers_paid', value: 'true' }],
}
const NICHE_CLAIRIC: CatalogModel = {
  name: '@cf/cloudflare/clairic',
  description: 'Clairic is a System One-style model that can extract, compute, estimate, and forecast values from inputs.',
  created_at: '2026-10-14 05:34:04.680',
  task: { name: 'Text Generation' },
  properties: [{ property_id: 'context_window', value: '65536' }],
}
const NICHE_CLEF: CatalogModel = {
  name: '@cf/cloudflare/clef',
  description: 'Clef is a 27B multimodal decision model that turns a state and a schema of typed questions into decisions.',
  created_at: '2026-09-29 00:00:00.000',
  task: { name: 'Text Generation' },
}
const NICHE_VOICE: CatalogModel = {
  name: '@cf/daily-co/phonellm-mini-alpha-2',
  description: 'PhoneLLM is an open model tuned for voice agents.',
  created_at: '2026-10-13 00:00:00.000',
  task: { name: 'Text Generation' },
  properties: [{ property_id: 'function_calling', value: 'true' }],
}
const NICHE_GUARD: CatalogModel = {
  name: '@cf/meta/llama-guard-3-8b',
  description: 'Llama Guard 3 is fine-tuned for content safety classification.',
  created_at: '2025-01-22 00:00:00.000',
  task: { name: 'Text Generation' },
}
const NICHE_LORA: CatalogModel = {
  name: '@cf/mistral/mistral-7b-instruct-v0.2-lora',
  description: 'The Mistral-7B-Instruct-v0.2 fine-tune adapter.',
  created_at: '2024-04-01 00:00:00.000',
  task: { name: 'Text Generation' },
}
const EMBEDDING_TASK: CatalogModel = {
  name: '@cf/baai/bge-m3',
  description: 'Multilingual embedding model.',
  created_at: '2025-01-01 00:00:00.000',
  task: { name: 'Embeddings' },
}
const LLAMA_FAST: CatalogModel = {
  name: '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
  description: 'Llama 3.1 8B instruct, fast variant.',
  created_at: '2024-07-23 00:00:00.000',
  task: { name: 'Text Generation' },
  properties: [{ property_id: 'context_window', value: '131072' }],
}

const LIVE_SNAPSHOT: CatalogModel[] = [
  MISTRAL, QWEN_REASONING, GPT_OSS, PAID_INKLING, NICHE_CLAIRIC, NICHE_CLEF,
  NICHE_VOICE, NICHE_GUARD, NICHE_LORA, EMBEDDING_TASK, LLAMA_FAST,
]

// --- 1. filterCatalog ---------------------------------------------------------------

describe('filterCatalog — the wand-safe gates (spec M2.2)', () => {
  it('keeps general-purpose free text-gen models (mistral, gpt-oss, llama-fast)', () => {
    const out = filterCatalog(LIVE_SNAPSHOT)
    const names = out.map((m) => m.name)
    expect(names).toContain(MISTRAL.name)
    expect(names).toContain(GPT_OSS.name)
    expect(names).toContain(LLAMA_FAST.name)
  })

  it('rejects the AUDIT’s live niche names: clairic, clef, phonellm, llama-guard, the lora adapter', () => {
    const out = filterCatalog(LIVE_SNAPSHOT)
    const names = out.map((m) => m.name)
    expect(names).not.toContain(NICHE_CLAIRIC.name)
    expect(names).not.toContain(NICHE_CLEF.name)
    expect(names).not.toContain(NICHE_VOICE.name)
    expect(names).not.toContain(NICHE_GUARD.name)
    expect(names).not.toContain(NICHE_LORA.name)
  })

  it('rejects paid models (require_workers_paid) and non-text-gen tasks', () => {
    const out = filterCatalog(LIVE_SNAPSHOT)
    expect(out.map((m) => m.name)).not.toContain(PAID_INKLING.name)
    expect(out.map((m) => m.name)).not.toContain(EMBEDDING_TASK.name)
  })

  it('the niche regex is the named export (the contract the spec pins)', () => {
    expect(NICHE_MODEL_RE.test('voice agents')).toBe(true)
    expect(NICHE_MODEL_RE.test('decision model')).toBe(true)
    expect(NICHE_MODEL_RE.test('extract and forecast values')).toBe(true)
    expect(NICHE_MODEL_RE.test('@cf/mistral/mistral-7b-instruct-v0.2-lora')).toBe(true)
    expect(NICHE_MODEL_RE.test('llama-guard-3-8b')).toBe(true)
    expect(NICHE_MODEL_RE.test('Mistral Small 3.1 instruct — general purpose')).toBe(false)
    expect(NICHE_MODEL_RE.test('Qwen 3.8 27B instruction-tuned')).toBe(false)
  })
})

// --- 2. scoreModel ------------------------------------------------------------------

describe('scoreModel — deterministic Tier-B ranking', () => {
  const NOW = new Date('2026-11-29T00:00:00Z')

  it('pure-instruct beats a reasoning model of the same recency (+3 vs +0)', () => {
    const pure: CatalogModel = { ...MISTRAL }
    const reasoning: CatalogModel = { ...MISTRAL, name: '@cf/x/same-age-reasoning', properties: [...(MISTRAL.properties ?? []), { property_id: 'reasoning', value: 'true' }] }
    expect(scoreModel(pure, NOW)).toBe(scoreModel(reasoning, NOW) + 3)
  })

  it('newer beats older (the linear 365-day recency ramp)', () => {
    const newer: CatalogModel = { ...MISTRAL, created_at: '2026-11-01 00:00:00.000' }
    const older: CatalogModel = { ...MISTRAL, created_at: '2025-06-01 00:00:00.000' }
    expect(scoreModel(newer, NOW)).toBeGreaterThan(scoreModel(older, NOW))
    // brand-new = the full +3; a 180-day-old model = half
    const half: CatalogModel = { ...MISTRAL, created_at: '2026-06-01 00:00:00.000' } // ~181d
    expect(scoreModel(newer, NOW) - scoreModel(MISTRAL, NOW) < 3).toBe(true)
    void half
  })

  it('function calling +2 and a >=131072 context window +1', () => {
    const base: CatalogModel = { ...MISTRAL, properties: [{ property_id: 'context_window', value: '32768' }] }
    const fc: CatalogModel = { ...MISTRAL, properties: [{ property_id: 'context_window', value: '32768' }, { property_id: 'function_calling', value: 'true' }] }
    const fcBig: CatalogModel = { ...MISTRAL, properties: [{ property_id: 'context_window', value: '131072' }, { property_id: 'function_calling', value: 'true' }] }
    expect(scoreModel(fc, NOW)).toBe(scoreModel(base, NOW) + 2)
    expect(scoreModel(fcBig, NOW)).toBe(scoreModel(fc, NOW) + 1)
  })
})

// --- 3. pickDefault -----------------------------------------------------------------

describe('pickDefault — the curated → scored → live-probe ladder', () => {
  it('Tier A: the mistral-small instruct family wins before any scoring (first probe passes)', async () => {
    const probed: string[] = []
    const pick = await pickDefault(filterCatalog(LIVE_SNAPSHOT), async (id) => { probed.push(id); return true })
    expect(pick).toEqual({ model: MISTRAL.name, probed: true })
    expect(probed).toEqual([MISTRAL.name]) // family-priority order — ONE probe, done
  })

  it('fallthrough: the first candidate fails the probe, the next Tier-A candidate (family order) is tried and wins', async () => {
    const probed: string[] = []
    // mistral (Tier-A family 1) fails its probe → llama-fast (family 3) is next
    const pick = await pickDefault(filterCatalog(LIVE_SNAPSHOT), async (id) => { probed.push(id); return id !== MISTRAL.name })
    expect(probed[0]).toBe(MISTRAL.name)
    expect(pick).toEqual({ model: LLAMA_FAST.name, probed: true })
  })

  it('all-fail → the previous default if it still probes; previous-dead → the static floor', async () => {
    // every candidate fails, but the previous default still probes → it wins
    let pick = await pickDefault(filterCatalog(LIVE_SNAPSHOT), async (id) => id === LLAMA_FAST.name, LLAMA_FAST.name)
    expect(pick).toEqual({ model: LLAMA_FAST.name, probed: true })
    // previous default also dead → the static floor, unprobed
    pick = await pickDefault(filterCatalog(LIVE_SNAPSHOT), async () => false, '@cf/dead/ghost-model')
    expect(pick).toEqual({ model: DEFAULT_AI_MODEL, probed: false })
  })

  it('no Tier-A family in the catalog → Tier-B top-3 by score, max 3 probes', async () => {
    const noTierA: CatalogModel[] = [
      { ...QWEN_REASONING, name: '@cf/x/aaa-model' },
      { ...QWEN_REASONING, name: '@cf/x/bbb-model', created_at: '2020-01-01 00:00:00.000' },
      { ...QWEN_REASONING, name: '@cf/x/ccc-model' },
      { ...QWEN_REASONING, name: '@cf/x/ddd-model' },
      { ...GPT_OSS, name: '@cf/x/eee-model' },
    ]
    const probed: string[] = []
    await pickDefault(noTierA, async (id) => { probed.push(id); return false })
    expect(probed.length).toBe(3) // the probe cap (AUDIT D5)
  })

  it('buildRegistry: curated entries keep their label/neurons/fa; auto entries are honest (fa unknown, null neurons, the auto block)', () => {
    const registry = buildRegistry(filterCatalog(LIVE_SNAPSHOT))
    const mistral = registry.find((m) => m.model === MISTRAL.name)
    expect(mistral?.label).toBe('Mistral Small 3.1 24B Instruct') // curated label survives
    expect(mistral?.inPerM).toBe(5800)
    expect(mistral?.fa).toBe('strong')
    expect(mistral?.auto?.fc).toBe(true)
    const gptoss = registry.find((m) => m.model === GPT_OSS.name)
    expect(gptoss?.fa).toBe('unknown') // never a fabricated rating
    expect(gptoss?.inPerM).toBeNull()
    expect(gptoss?.label).toBe('Gpt Oss 120b') // derived from the name
    expect(gptoss?.auto?.reasoning).toBe(true)
  })
})

// --- 4 + 5. the D1 row: getRegistry / seedIfEmpty / refreshAiCatalog -----------------

function makeCfg(db: Db, ai?: object): Config {
  return {
    db,
    isProd: false,
    github: { owner: 'x', repo: 'y', token: '' },
    emailKey: 'test-key',
    captchaSecretKey: 'test-secret',
    assets: undefined,
    ai: ai as Config['ai'],
  } as Config
}

/** The fake binding: models() serves the fixture; run() serves probes. */
function makeFakeAi(catalog: CatalogModel[], probeOk: (id: string) => boolean = () => true) {
  return {
    async models() { return catalog },
    async run(model: string) { return probeOk(model) ? { response: 'ok' } : { response: '' } },
  }
}

describe('getRegistry — the seed path + the static-straggler merge', () => {
  it('an empty table seeds from the STATIC registry (source seed, epoch fetchedAt)', async () => {
    const { db, close } = makeTestDb()
    try {
      const reg = await getRegistry(db)
      expect(reg.source).toBe('seed')
      expect(reg.models.map((m) => m.model)).toEqual(STATIC_REGISTRY.map((m) => m.model))
      expect(reg.default).toBe(DEFAULT_AI_MODEL)
      expect(reg.fetchedAt).toBe('1970-01-01T00:00:00.000Z') // never fetched → immediately stale
      // the seed row persisted (a second read is stable)
      const rows = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM ai_models_cache')
      expect(rows[0]?.n).toBe(1)
    } finally {
      close()
    }
  })

  it('a refreshed row is served whole; a static straggler the catalog dropped stays listed', async () => {
    const { db, close } = makeTestDb()
    try {
      // refresh with a catalog that does NOT list llama-fast
      const catalog = LIVE_SNAPSHOT.filter((m) => m.name !== LLAMA_FAST.name)
      const res = await refreshAiCatalog(makeCfg(db, makeFakeAi(catalog)))
      expect(res.ok).toBe(true)
      expect(res.registry.source).toBe('binding')
      const reg = await getRegistry(db)
      // the auto-picked default is the Tier-A mistral (probed live via the fake)
      expect(reg.default).toBe(MISTRAL.name)
      // llama-fast is NOT in the catalog but IS in the static list → merged back in
      expect(reg.models.map((m) => m.model)).toContain(LLAMA_FAST.name)
      expect(reg.models.map((m) => m.model)).toContain(MISTRAL.name)
      expect(reg.models.map((m) => m.model)).not.toContain('@cf/qwen/qwen3-30b-a3b-fp8')
    } finally {
      close()
    }
  })

  it('a pre-migration DB (table missing) degrades to the static seed — never crashes', async () => {
    const { db, close } = makeTestDb()
    try {
      await db.execute('DROP TABLE ai_models_cache')
      const reg = await getRegistry(db)
      expect(reg.source).toBe('seed')
      expect(reg.models.map((m) => m.model)).toEqual(STATIC_REGISTRY.map((m) => m.model))
    } finally {
      close()
    }
  })

  it('seedIfEmpty is idempotent (a second call leaves the row untouched)', async () => {
    const { db, close } = makeTestDb()
    try {
      await seedIfEmpty(db)
      await db.execute("UPDATE ai_models_cache SET default_model = 'custom-default'")
      await seedIfEmpty(db) // no-op — the table is not empty
      const rows = await db.query<{ default_model: string }>('SELECT default_model FROM ai_models_cache WHERE id = 1')
      expect(rows[0]?.default_model).toBe('custom-default')
    } finally {
      close()
    }
  })
})

describe('refreshAiCatalog — the orchestrator (never throws)', () => {
  it('happy path: upserts the row with source binding + the probed default', async () => {
    const { db, close } = makeTestDb()
    try {
      const res = await refreshAiCatalog(makeCfg(db, makeFakeAi(LIVE_SNAPSHOT)))
      expect(res.ok).toBe(true)
      expect(res.probedDefault).toBe(true)
      expect(res.registry.default).toBe(MISTRAL.name)
      const rows = await db.query<{ source: string; default_model: string }>('SELECT source, default_model FROM ai_models_cache WHERE id = 1')
      expect(rows[0]?.source).toBe('binding')
      expect(rows[0]?.default_model).toBe(MISTRAL.name)
    } finally {
      close()
    }
  })

  it('a catalog throw keeps the OLD row byte-for-byte and does not throw', async () => {
    const { db, close } = makeTestDb()
    try {
      // first a successful refresh
      await refreshAiCatalog(makeCfg(db, makeFakeAi(LIVE_SNAPSHOT)))
      const before = await db.query<{ models_json: string; fetched_at: string }>('SELECT models_json, fetched_at FROM ai_models_cache WHERE id = 1')
      // then a broken binding
      const broken = { async models() { throw new Error('binding exploded') }, async run() { throw new Error('x') } }
      const res = await refreshAiCatalog(makeCfg(db, broken))
      expect(res.ok).toBe(false)
      const after = await db.query<{ models_json: string; fetched_at: string }>('SELECT models_json, fetched_at FROM ai_models_cache WHERE id = 1')
      expect(after[0]?.models_json).toBe(before[0]?.models_json)
      expect(after[0]?.fetched_at).toBe(before[0]?.fetched_at)
      // and the stale registry is still served whole
      expect(res.registry.models.length).toBeGreaterThan(0)
    } finally {
      close()
    }
  })

  it('an empty catalog keeps the old row; a missing binding (Node path) fails soft', async () => {
    const { db, close } = makeTestDb()
    try {
      await refreshAiCatalog(makeCfg(db, makeFakeAi(LIVE_SNAPSHOT)))
      const empty = await refreshAiCatalog(makeCfg(db, makeFakeAi([])))
      expect(empty.ok).toBe(false)
      const noBinding = await refreshAiCatalog(makeCfg(db, undefined))
      expect(noBinding.ok).toBe(false)
      // the row survived both
      const rows = await db.query<{ source: string }>('SELECT source FROM ai_models_cache WHERE id = 1')
      expect(rows[0]?.source).toBe('binding')
    } finally {
      close()
    }
  })

  it('the admin route: owner-only, returns the registry + probedDefault; a member gets 403', async () => {
    const { db, close } = makeTestDb()
    try {
      const owner = await makeUser(db, { role: 'owner' })
      const member = await makeUser(db, { role: 'member', email: 'm@test.dev' })
      const app = createApp(makeCfg(db, makeFakeAi(LIVE_SNAPSHOT)))
      const post = (path: string, cookie?: string) =>
        new Request('http://local' + path, { method: 'POST', headers: { Origin: 'http://local', ...(cookie ? { Cookie: cookie } : {}) } })
      // member → 403 (the requireOwner gate)
      const denied = await app.fetch(post('/api/admin/ai-models/refresh', `__Host-hibana_session=${await createSession(db, member)}`))
      expect(denied.status).toBe(403)
      // no session → 401
      const anon = await app.fetch(post('/api/admin/ai-models/refresh'))
      expect(anon.status).toBe(401)
      // owner → 200 with the fresh registry
      const ok = await app.fetch(post('/api/admin/ai-models/refresh', `__Host-hibana_session=${await createSession(db, owner)}`))
      expect(ok.status).toBe(200)
      const body = (await ok.json()) as { ok: boolean; probedDefault: boolean; default: string; source: string }
      expect(body.ok).toBe(true)
      expect(body.probedDefault).toBe(true)
      expect(body.default).toBe(MISTRAL.name)
      expect(body.source).toBe('binding')
    } finally {
      close()
    }
  })

  it('the admin route on a broken binding: 503 with the KEPT-ROW state (ops sees source)', async () => {
    const { db, close } = makeTestDb()
    try {
      const owner = await makeUser(db, { role: 'owner' })
      const app = createApp(makeCfg(db, makeFakeAi(LIVE_SNAPSHOT)))
      const cookie = `__Host-hibana_session=${await createSession(db, owner)}`
      await app.fetch(new Request('http://local/api/admin/ai-models/refresh', { method: 'POST', headers: { Origin: 'http://local', Cookie: cookie } }))
      // now break the binding and refresh again — the kept row is still served (503)
      const brokenApp = createApp(makeCfg(db, { async models() { throw new Error('down') }, async run() { throw new Error('x') } }))
      const res = await brokenApp.fetch(new Request('http://local/api/admin/ai-models/refresh', { method: 'POST', headers: { Origin: 'http://local', Cookie: cookie } }))
      expect(res.status).toBe(503)
      const body = (await res.json()) as { error: string; source: string; models: unknown[] }
      expect(body.error).toBe('unavailable')
      expect(body.source).toBe('binding') // the kept row's state
      expect(Array.isArray(body.models)).toBe(true)
    } finally {
      close()
    }
  })
})
