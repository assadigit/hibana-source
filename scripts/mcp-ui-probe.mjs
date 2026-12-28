// scripts/mcp-ui-probe.mjs — MCP Phase 2: a real-browser check of the Settings →
// AI Access surface (the repo's browser-check.mjs pattern: boot the Node server
// on a scratch DB, drive the page with Playwright, print a PASS/FAIL verdict).
//
// Covers: the tab exists and scrolls, the master switch toggles, the token
// editor opens, a grant + token can be created end-to-end, the once-only secret
// reveal shows with the connection snippets, and the page carries zero console
// errors in EN and FA (RTL). NOT part of CI — the one-shot probe for the phase
// milestone (kept for re-runs: node scripts/mcp-ui-probe.mjs).

import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

// Seed a verified user into the scratch DB with the app's own hashing (the
// live-s259-devseed pattern) — the site is invite-only, so self-registering is
// not a probe option.
function seedUser(dbPath, email, password) {
  const seedSrc = `
import { DatabaseSync } from 'node:sqlite'
import { applyMigrations } from ${JSON.stringify(join(process.cwd(), 'src/db/migrate-node.ts'))}
import { hashPassword } from ${JSON.stringify(join(process.cwd(), 'src/auth/password.ts'))}
applyMigrations(${JSON.stringify(dbPath)}, ${JSON.stringify(join(process.cwd(), 'migrations'))})
const db = new DatabaseSync(${JSON.stringify(dbPath)})
const id = crypto.randomUUID()
const hash = await hashPassword(${JSON.stringify(password)})
db.prepare('INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .run(id, 'probepro', ${JSON.stringify(email)}, hash, 'owner', 'en', 'gregorian', 'UTC', new Date().toISOString(), new Date().toISOString())
`
  const seedFile = join(dir, 'seed.mts')
  writeFileSync(seedFile, seedSrc)
  execFileSync('node', ['--import', 'tsx', seedFile], { stdio: ['ignore', 'ignore', 'inherit'] })
}

const PORT = 3129
const BASE = `http://127.0.0.1:${PORT}`
const EMAIL = 'mcp-probe@test.local'
const PASSWORD = 'probe-password-123'

const dir = mkdtempSync(join(tmpdir(), 'hibana-mcp-probe-'))
const env = {
  ...process.env,
  DB_PATH: join(dir, 'probe.db'),
  HIBANA_SHOTS_DIR: join(dir, 'shots'),
  PORT: String(PORT),
  NODE_ENV: 'production',
  OPEN_REGISTRATION: 'true',
  RATE_LIMIT_DISABLE: '1',
}

const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
server.stdout.on('data', () => {})
server.stderr.on('data', (d) => process.stderr.write(d))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`)
      if (r.ok) return
    } catch { /* not up yet */ }
    await sleep(500)
  }
  throw new Error('server did not come up')
}

const consoleErrors = []
const netLog = []
let failures = 0
const ok = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
  if (!cond) failures++
}

try {
  seedUser(join(dir, 'probe.db'), EMAIL, PASSWORD)
  await waitUp()
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('response', (r) => { if (r.status() >= 400) netLog.push(r.status() + ' ' + r.request().method() + ' ' + r.url()) })

  // log in as the seeded user
  await page.goto(`${BASE}/login.html`)
  await page.fill('input[name="login"]', EMAIL)
  await page.fill('input[name="password"]', PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app**', { timeout: 15_000 })
  // the login page's own pre-auth /api/auth/me probe 401s by design — only
  // console errors from here on (the actual AI Access session) count.
  consoleErrors.length = 0
  netLog.length = 0

  // the AI Access tab
  await page.goto(`${BASE}/settings.html`)
  await page.waitForSelector('#settings-mcp', { timeout: 10_000 })
  const tab = page.locator('[data-settings-tab="mcp"]')
  ok('the AI Access tab exists', await tab.count() === 1)
  await tab.click()
  await sleep(400)
  ok('the section renders with the master switch', await page.locator('#settings-mcp .mcp-switch').count() === 1)
  ok('the overview tiles loaded (server URL)', (await page.locator('#settings-mcp .mcp-status-tile').count()) >= 3)

  // toggle the master switch ON
  await page.click('#settings-mcp .mcp-switch')
  await sleep(600)
  const checked = await page.getAttribute('#settings-mcp .mcp-switch', 'aria-checked')
  ok('the master switch toggles on', checked === 'true')

  // open the editor and create a token
  await page.click('#settings-mcp button:has-text("New access")')
  await page.waitForSelector('.mcp-modal', { timeout: 5_000 })
  await page.fill('.mcp-modal input[type="text"]', 'Probe agent')
  await page.selectOption('.mcp-modal select >> nth=0', 'readonly')
  await page.click('.mcp-modal button[type="submit"]')
  await page.waitForSelector('.mcp-secret', { timeout: 8_000 })
  const secret = (await page.textContent('.mcp-secret code'))?.trim() ?? ''
  ok('the once-only secret reveals (hib_…)', secret.startsWith('hib_') && secret.length === 47)
  const snippetCount = await page.locator('.mcp-snippet').count()
  ok(`the connection snippets render (${snippetCount})`, snippetCount === 3)
  const snippetText = await page.textContent('.mcp-snippet pre')
  ok('the Claude Code snippet carries the URL + token', snippetText.includes('/mcp') && snippetText.includes('Bearer'))

  // done → the list shows the grant
  await page.click('.mcp-secret button:has-text("Done")')
  await sleep(600)
  const items = await page.locator('.mcp-item').count()
  ok('the access list shows the new token', items === 1)
  const summary = await page.textContent('.mcp-item-summary')
  ok('the plain-language summary reads back', (summary ?? '').includes('read projects'))

  // the connectivity test
  await page.click('.mcp-item button:has-text("Test")')
  try {
    await page.waitForSelector('.mcp-check', { timeout: 20_000 })
  } catch {
    const state = await page.evaluate(() => {
      const el = document.querySelector('#settings-mcp')
      const data = el && el._x_dataStack && el._x_dataStack[0]
      return data ? { testing: JSON.stringify(data.testing).slice(0, 400), grants: data.grants.length } : 'no alpine data'
    })
    console.log('testing state:', state)
    console.log('net log:', netLog.slice(-8))
    console.log('console errors:', consoleErrors.slice(0, 6))
    throw new Error('test checklist never rendered')
  }
  await sleep(600)
  const checks = await page.locator('.mcp-check').count()
  const passed = await page.locator('.mcp-check.is-pass').count()
  const failed = await page.locator('.mcp-check.is-fail').count()
  ok(`the connectivity checklist renders (${checks} checks, ${passed} pass, ${failed} fail)`, checks >= 7)
  if (failed > 0) {
    const bad = await page.locator('.mcp-check.is-fail').textContent()
    console.log('FAILING CHECK:', (bad ?? '').slice(0, 220))
  }
  ok('no failing connectivity checks', failed === 0)

  // the activity log
  await page.click('button:has-text("Activity")')
  await sleep(800)
  const auditRows = await page.locator('.mcp-audit tbody tr').count()
  ok(`the activity log lists calls (${auditRows})`, auditRows >= 1)

  // FA / RTL pass
  await page.goto(`${BASE}/settings.html`)
  await page.evaluate(() => {
    // switch language the way the app does (the prefs select + save)
    const sel = document.querySelector('#settings-prefs select')
    if (sel) {
      sel.value = 'fa'
      sel.dispatchEvent(new Event('change'))
    }
  })
  await sleep(300)
  await page.reload()
  await sleep(600)
  const faDir = await page.evaluate(() => document.documentElement.getAttribute('dir') || document.body.getAttribute('dir') || getComputedStyle(document.documentElement).direction)
  ok(`the FA leg renders RTL (${faDir})`, faDir === 'rtl' || faDir.includes('rtl'))
  await page.click('[data-settings-tab="mcp"]').catch(() => {})
  await sleep(300)
  const faHeading = await page.textContent('#settings-mcp h3').catch(() => '')
  ok('the FA heading localized', (faHeading ?? '').includes('دسترسی'))

  ok(`zero console/page errors (got ${consoleErrors.length})`, consoleErrors.length === 0)
  if (consoleErrors.length) console.log(consoleErrors.slice(0, 5))
  if (netLog.length) console.log('4xx/5xx seen:', netLog)

  await browser.close()
} catch (err) {
  failures++
  console.error('PROBE ERROR:', err)
  if (consoleErrors.length) console.log('console errors seen:', consoleErrors.slice(0, 8))
} finally {
  server.kill('SIGTERM')
  await sleep(800)
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* best effort */ }
}

console.log(failures === 0 ? '\nMCP UI probe: ALL PASS' : `\nMCP UI probe: ${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
