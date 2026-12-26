// qa/s07-mobile-probe.mjs — mobile (390px) P&T-section-anchored captures: the
// section scrolled into view + the expanded accordion.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'
const REPO = new URL('..', import.meta.url).pathname
const PORT = 3119
const DB = '/tmp/hibana-s07-mob.db'
const PASS = 's07-capture-pass'
const NOW = Date.now()
const DAY = 24 * 3600 * 1000
const iso = (ms) => new Date(ms).toISOString()
const U_EN = { id: randomBytes(16).toString('hex'), email: 's07-owner@test.local', username: 's07owner', lang: 'en' }
const U_FA = { id: randomBytes(16).toString('hex'), email: 's07-fa@test.local', username: 's07fa', lang: 'fa' }

async function main() {
  rmSync(DB, { force: true })
  const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], {
    cwd: REPO,
    env: { ...process.env, DB_PATH: DB, PORT: String(PORT), NODE_ENV: 'development', RATE_LIMIT_DISABLE: '1', OPEN_REGISTRATION: 'true', GITHUB_OWNER: 'x', GITHUB_REPO: 'y', GITHUB_TOKEN: 'x', OWNER_EMAIL: 'test@test.local', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_SECRET: 'x' },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  server.stderr.on('data', () => {})
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try { const r = await fetch(`http://localhost:${PORT}/login.html`); if (r.ok) break } catch {}
    await sleep(400)
  }
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(DB)
  for (const u of [U_EN, U_FA]) {
    const salt = randomBytes(16)
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASS), 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
    const hash = `pbkdf2$100000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`
    db.exec(`INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
       VALUES ('${u.id}', '${u.username}', '${u.email}', '${hash}', 'owner', '${u.lang}', 'gregorian', 'UTC', '${iso(NOW - 200 * DAY)}', '${iso(NOW - 200 * DAY)}')`)
    const stages = ['planning', 'queued', 'developing', 'awaiting_dev', 'operational']
    const titles = fa_names(u.lang)
    stages.forEach((st, i) => {
      const checked = i < 3 ? 'NULL' : `'${iso(NOW - 30 * DAY)}'`
      db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
         VALUES ('mob-${u.lang}-${i}', '${u.id}', '${titles[i]}', '', 'personal', '${st}', 0, '${iso(NOW - 40 * DAY)}', '${iso(NOW - 25 * DAY)}', ${checked})`)
    })
    db.exec(`INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at)
       VALUES ('mob-${u.lang}-t1', 'mob-${u.lang}-0', 'A long mobile task title that should wrap onto two lines rather than being truncated to a short fragment', 'idea', 'medium', 0, '${iso(NOW - 3 * DAY)}'),
              ('mob-${u.lang}-t2', 'mob-${u.lang}-1', 'Second idea', 'idea', 'medium', 0, '${iso(NOW - 2 * DAY)}')`)
  }
  db.close()

  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  const OUT = `${REPO}docs/assets/pt-session07`
  for (const u of [U_EN, U_FA]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.goto(`http://localhost:${PORT}/login.html`)
    await page.fill('[name="login"]', u.email)
    await page.fill('input[name="password"]', PASS)
    await page.click('button[type="submit"]')
    await page.waitForURL('**/app', { timeout: 15_000 })
    await page.waitForSelector('.dash-pt-panel .checkin-wrap', { timeout: 15_000 })
    await page.waitForTimeout(700)
    // scroll the P&T panel into view, centered
    await page.evaluate(() => { document.querySelector('.dash-pt-panel').scrollIntoView({ block: 'start' }) })
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${OUT}/11-mobile-${u.lang}-pt-collapsed.png` })
    // expand the check-in accordion
    await page.click('[data-checkin-toggle]')
    await page.waitForSelector('[data-checkin-panel]:not([hidden])', { timeout: 5_000 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${OUT}/12-mobile-${u.lang}-pt-checkin-expanded.png` })
    // overflow check: the section never h-scrolls the page
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    console.log(`${u.lang} mobile overflow px:`, overflow)
    await page.close()
  }
  await browser.close()
  server.kill('SIGTERM')
}
function fa_names(lang) {
  if (lang === 'fa') return ['پروژهٔ الف', 'پروژهٔ ب', 'پروژهٔ ج', 'پروژهٔ د', 'پروژهٔ ه']
  return ['Planning One', 'Up Next One', 'Developing One', 'On Hold One', 'Operational One']
}
main().catch((e) => { console.error(e); process.exit(1) })
