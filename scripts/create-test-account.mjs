// create-test-account.mjs — creates the persistent Hibana test account on a worker via
// the REAL public flow (the same path a browser takes), using operator D1 read access
// only to recover the 6-digit email code (hashed at rest; 4-digit space, offline
// recovery — the owner-ordered test account, this session).
//
// Usage: node scripts/create-test-account.mjs <origin> <label>
//   origin: https://hibana.ir | https://hibana.aliassadi.workers.dev
//   label:  prod | dev  (which D1 to read the code hash from + which invite to burn)
//
// Credentials ride .secrets.env / process env (never printed).
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const secrets = {}
if (existsSync('.secrets.env')) {
  for (const line of readFileSync('.secrets.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (m && !line.startsWith('#')) secrets[m[1]] = m[2]
  }
}

const ORIGIN = process.argv[2]
const LABEL = process.argv[3]
if (!ORIGIN || !LABEL) { console.error('usage: node scripts/create-test-account.mjs <origin> <label>'); process.exit(1) }

// The persistent test account (the owner asked for the credentials back — stable values).
const TEST = {
  username: 'qa-test',
  email: 'qa-test@hibana.ir',
  password: 'Hibana-QA-2026!',
}

const api = async (path, opts = {}) => {
  const res = await fetch(`${ORIGIN}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(opts.headers ?? {}) },
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* html fragment */ }
  return { status: res.status, json, text, headers: res.headers }
}

// ---- 1. math captcha ----
const cap = await api('/api/auth/captcha')
if (cap.status !== 200) { console.error('captcha failed', cap.status, cap.text.slice(0, 200)); process.exit(1) }
const q = cap.json.q // "15 + 9 ="
const m = q.match(/^(\d+)\s*([+-])\s*(\d+)\s*=/)
const answer = m[2] === '+' ? Number(m[1]) + Number(m[3]) : Number(m[1]) - Number(m[3])
console.log(`captcha: "${q}" → ${answer}`)

// ---- 2. an unused invite (registration is closed; operator picks one from D1) ----
const db = LABEL === 'prod' ? 'pm-app-prod' : 'pm-app-dev'
const wr = (cmd) => execFileSync('npx', ['wrangler', ...cmd], {
  env: { ...process.env, CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID },
  timeout: 120_000,
}).toString()
const rowsJson = (raw) => {
  const start = raw.indexOf('[')
  const parsed = JSON.parse(raw.slice(start))
  const rows = []
  for (const batch of Array.isArray(parsed) ? parsed : [parsed]) rows.push(...(batch.results ?? []))
  return rows
}
const invites = rowsJson(wr(['d1', 'execute', db, '--remote', '--command', 'SELECT code FROM invites WHERE used_at IS NULL ORDER BY created_at DESC LIMIT 1', '--json', '-y']))
if (!invites.length) { console.error('no unused invites'); process.exit(1) }
const inviteCode = invites[0].code
console.log(`invite: ${inviteCode.slice(0, 4)}… (unused, oldest-first pick)`)

// ---- 3. register ----
const reg = await api('/api/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    email: TEST.email, username: TEST.username, password: TEST.password,
    inviteCode, captcha: String(answer), captcha_token: cap.json.token,
  }),
})
console.log('register:', reg.status, (reg.json?.ok ?? reg.text.slice(0, 120)))
if (reg.status !== 201) process.exit(1)

// ---- 4. recover the 4-digit code from the hash (offline, unsalted sha256) ----
await new Promise(r => setTimeout(r, 4000)) // D1 read-your-writes
const ev = rowsJson(wr(['d1', 'execute', db, '--remote', '--command', `SELECT v.code_hash FROM email_verifications v JOIN users u ON u.id = v.user_id WHERE u.email = '${TEST.email}' AND v.used_at IS NULL ORDER BY v.created_at DESC LIMIT 1`, '--json', '-y']))
if (!ev.length) { console.error('no pending verification row'); process.exit(1) }
const target = ev[0].code_hash
let code = null
for (let i = 0; i <= 9999; i++) {
  const cand = String(i).padStart(4, '0')
  if (createHash('sha256').update(cand).digest('hex') === target) { code = cand; break }
}
if (!code) { console.error('code not recovered'); process.exit(1) }
console.log('email code recovered (offline, from the stored hash)')

// ---- 5. verify ----
const ver = await api('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email: TEST.email, code }) })
console.log('verify:', ver.status, (ver.json?.ok ?? ver.text.slice(0, 120)))
if (ver.status !== 200) process.exit(1)

// ---- 6. login (the real check) ----
const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ login: TEST.email, password: TEST.password }) })
const cookie = login.headers.get('set-cookie') ?? ''
console.log('login:', login.status, login.json?.ok ? 'ok' : login.text.slice(0, 120))
if (login.status !== 200) process.exit(1)

// ---- 7. authenticated /api/auth/me with the session ----
const me = await fetch(`${ORIGIN}/api/auth/me`, { headers: { Cookie: cookie.split(';')[0] } })
console.log('me:', me.status, (await me.text()).slice(0, 160))
console.log('RESULT: account live on', ORIGIN)
