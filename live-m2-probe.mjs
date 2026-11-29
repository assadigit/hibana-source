// The S268 M2 live probe: authed against BOTH workers —
// 1. GET /api/ai/models → the live catalog (source 'binding', fresh fetchedAt,
//    a FREE non-niche default that is NOT the dead qwen3-30b, mistral present)
// 2. POST /api/admin/ai-models/refresh (owner) → re-probes + 200
// 3. ONE real wand call on the auto default (a few neurons) → text returns
const BASE = process.argv[2] === 'dev' ? 'https://hibana.aliassadi.workers.dev' : 'https://hibana.ir'
const ORIGIN = BASE
const login = async () => {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ login: 'aliassadi@live.com', password: '0lo#U61fI3SQ$MqetDzb' }),
  })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  console.log('login:', r.status)
  return cookie
}
const cookie = await login()
const H = { Cookie: cookie, 'Content-Type': 'application/json', Origin: ORIGIN }

// 1. the registry
const modelsRes = await fetch(BASE + '/api/ai/models', { headers: H })
const reg = await modelsRes.json()
console.log('GET /api/ai/models:', modelsRes.status, '| source:', reg.source, '| fetchedAt:', reg.fetchedAt, '| count:', reg.models?.length, '| default:', reg.default)
const dead = '@cf/qwen/qwen3-30b-a3b-fp8'
const paidSample = ['@cf/thinkingmachines/inkling-2-small', '@cf/zai-org/glm-5.3', '@cf/deepseek-ai/deepseek-v4.1-flash-1017']
const nicheSample = ['@cf/cloudflare/clairic', '@cf/cloudflare/clef', '@cf/daily-co/phonellm-mini-alpha-2']
const ids = reg.models.map((m) => m.model)
console.log('checks: dead-qwen3 listed?', ids.includes(dead), '| paid listed?', paidSample.some((p) => ids.includes(p)), '| niche listed?', nicheSample.some((p) => ids.includes(p)), '| mistral listed?', ids.includes('@cf/mistralai/mistral-small-3.1-24b-instruct'))
const defEntry = reg.models.find((m) => m.model === reg.default)
console.log('default entry:', JSON.stringify({ label: defEntry?.label, fa: defEntry?.fa, inPerM: defEntry?.inPerM, auto: defEntry?.auto }))

// 2. the admin refresh (owner account)
const refreshRes = await fetch(BASE + '/api/admin/ai-models/refresh', { method: 'POST', headers: H })
const refreshed = await refreshRes.json()
console.log('POST /api/admin/ai-models/refresh:', refreshRes.status, '| probedDefault:', refreshed.probedDefault, '| default:', refreshed.default, '| source:', refreshed.source)

// 3. ONE real wand call on the auto default (a few neurons)
const wandRes = await fetch(BASE + '/api/ai/text', {
  method: 'POST', headers: H,
  body: JSON.stringify({ text: 'the qwick brown fox jumps', action: 'polish', model: reg.default }),
})
const wand = await wandRes.json()
console.log('POST /api/ai/text (the auto default):', wandRes.status, '→', JSON.stringify(wand).slice(0, 140))

// 4. a stale qwen3 pick resolves to the default (the union whitelist proof)
const staleRes = await fetch(BASE + '/api/ai/text', {
  method: 'POST', headers: H,
  body: JSON.stringify({ text: 'fix this note', action: 'polish', model: dead }),
})
const stale = await staleRes.json()
console.log('POST /api/ai/text (the DEAD qwen3 pick → the union fallback):', staleRes.status, '→', JSON.stringify(stale).slice(0, 100))
