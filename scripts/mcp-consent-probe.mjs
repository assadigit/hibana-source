// scripts/mcp-consent-probe.mjs — MCP Phase 3: the consent screen in a real
// browser (the §7.3 ritual): render, defaults, the safety refusals, and the
// Allow → 302 code redirect. The redirect TARGET (claude.ai) is intercepted —
// this sandbox cannot reach it — the 302's Location is the assertion.
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 3147
const dir = mkdtempSync(join(tmpdir(), 'hibana-consent-'))
const db = join(dir, 'p.db')
const root = process.cwd()
writeFileSync(join(dir, 'seed.mts'), `import { applyMigrations } from ${JSON.stringify(join(root, 'src/db/migrate-node.ts'))}
import { hashPassword } from ${JSON.stringify(join(root, 'src/auth/password.ts'))}
import { setMcpEnabled } from ${JSON.stringify(join(root, 'src/services/mcp/grants.ts'))}
import { createSqliteDb } from ${JSON.stringify(join(root, 'src/db/sqlite.ts'))}
applyMigrations(${JSON.stringify(db)}, ${JSON.stringify(join(root, 'migrations'))})
const db2 = createSqliteDb(${JSON.stringify(db)})
const id = crypto.randomUUID()
const hash = await hashPassword('pw-12345678')
await db2.execute("INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, email_verified_at, created_at) VALUES (?, 'u', 'u@t.l', ?, 'owner', 'en', 'gregorian', 'UTC', ?, ?)", [id, hash, new Date().toISOString(), new Date().toISOString()])
await db2.execute("INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'My secret project', '', 'personal', 'developing', 0, '', ?, ?)", [crypto.randomUUID(), id, new Date().toISOString(), new Date().toISOString()])
await setMcpEnabled(db2, id, true)
db2.close()
`)
execFileSync('node', ['--import', 'tsx', join(dir, 'seed.mts')], { stdio: ['ignore', 'ignore', 'inherit'] })
const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], { env: { ...process.env, DB_PATH: db, PORT: String(PORT), NODE_ENV: 'production', RATE_LIMIT_DISABLE: '1' }, stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/health`); break } catch { await sleep(500) } }

let fails = 0
const ok = (n, c) => { console.log((c ? 'PASS' : 'FAIL') + '  ' + n); if (!c) fails++ }
try {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`http://127.0.0.1:${PORT}/login.html`)
  await page.fill('input[name="login"]', 'u@t.l')
  await page.fill('input[name="password"]', 'pw-12345678')
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app**', { timeout: 15_000 })

  const url = `http://127.0.0.1:${PORT}/oauth/authorize?` + new URLSearchParams({
    client_id: 'https://claude.ai/.well-known/oauth-client', redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    response_type: 'code', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', state: 's1',
  })
  await page.goto(url)
  await sleep(300)
  ok('the consent screen renders', await page.locator('form[action="/oauth/authorize"]').count() === 1)
  ok('the app identity + return host show', ((await page.textContent('body')) ?? '').includes('claude.ai'))
  ok('the project checkbox lists the project', ((await page.textContent('body')) ?? '').includes('My secret project'))
  ok('the area table renders 6 rows', await page.locator('.mcp-areas tbody tr').count() === 6)
  ok('defaults: projects+tasks read, everything else off', await page.locator('input[name="area_projects"][value="read"]').isChecked() && await page.locator('input[name="area_notes"][value="none"]').isChecked())

  // the safety refusal: allow with selected scope but nothing picked
  await page.click('button[name="choice"][value="allow"]')
  await sleep(400)
  ok('empty selected-scope is refused', ((await page.textContent('body')) ?? '').includes('Not connected'))

  // the happy path: pick the project → Allow. The browser produces the exact
  // consent POST (asserted below). The 302 → claude.ai redirect itself cannot be
  // FOLLOWED from this sandbox (claude.ai egress is region-blocked — the browser
  // aborts the cross-origin load), so the redirect's Location is pinned by the
  // vitest suite instead (mcp-oauth.test.ts: consent → 302 code+state+iss), and
  // CONNECT.md carries Ali's real claude.ai clicks.
  await page.goto(url)
  await page.check('input[name="projectIds"]')
  let consentPost = ''
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/oauth/authorize')) consentPost = r.postData() ?? ''
  })
  await page.click('button[name="choice"][value="allow"]')
  for (let i = 0; i < 20 && !consentPost; i++) await sleep(150)
  const params = new URLSearchParams(consentPost)
  ok('Allow posts the consent', params.get('choice') === 'allow')
  ok('the POST carries the picked project', (params.get('projectIds') ?? '').length > 30)
  ok('the POST keeps the safe defaults (read, direct, selected)', params.get('area_projects') === 'read' && params.get('approval') === 'direct' && params.get('scope') === 'selected')

  // the FA leg renders RTL
  await page.evaluate(() => fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'fa' }) }))
  await page.goto(url)
  await sleep(400)
  const dirAttr = await page.evaluate(() => document.documentElement.getAttribute('dir'))
  ok(`the FA consent renders RTL (${dirAttr})`, dirAttr === 'rtl')
  ok('the FA consent is Farsi', ((await page.textContent('body')) ?? '').includes('اجازه بده'))
  ok('zero page errors', errors.length === 0)
  await browser.close()
} catch (err) {
  fails++
  console.error('PROBE ERROR:', err)
} finally {
  server.kill('SIGTERM')
  await sleep(400)
  rmSync(dir, { recursive: true, force: true })
}
console.log(fails === 0 ? '\nCONSENT PROBE: ALL PASS' : `\nCONSENT PROBE: ${fails} FAILURE(S)`)
process.exit(fails ? 1 : 0)
