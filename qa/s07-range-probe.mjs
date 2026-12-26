// qa/s07-range-probe.mjs — verify the carousel range indicator text (EN + FA)
// on the isolated capture DB (re-seeded like s07-capture.mjs).
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const REPO = new URL('..', import.meta.url).pathname
const PORT = 3118
const DB = '/tmp/hibana-s07-probe.db'
const PASS = 's07-capture-pass'
const DAY = 24 * 3600 * 1000
const NOW = Date.now()
const iso = (ms) => new Date(ms).toISOString()
const U_EN = { id: randomBytes(16).toString('hex'), email: 's07-owner@test.local', username: 's07owner', lang: 'en' }
const U_FA = { id: randomBytes(16).toString('hex'), email: 's07-fa@test.local', username: 's07fa', lang: 'fa' }

async function main() {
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
    stages.forEach((st, i) => {
      db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
         VALUES ('probe-${u.lang}-${i}', '${u.id}', 'P${i}', '', 'personal', '${st}', 0, '${iso(NOW - 40 * DAY)}', '${iso(NOW - 30 * DAY)}', '${iso(NOW - 30 * DAY)}')`)
    })
  }
  db.close()

  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  for (const u of [U_EN, U_FA]) {
    const page = await browser.newPage({ viewport: { width: 1456, height: 977 } })
    await page.goto(`http://localhost:${PORT}/login.html`)
    await page.fill('[name="login"]', u.email)
    await page.fill('input[name="password"]', PASS)
    await page.click('button[type="submit"]')
    await page.waitForURL('**/app', { timeout: 15_000 })
    await page.waitForSelector('[data-stat-range]', { timeout: 15_000 })
    await page.waitForTimeout(800)
    const info = await page.evaluate(() => {
      const range = document.querySelector('[data-stat-range]')
      const track = document.querySelector('[data-stat-track]')
      const boxes = [...track.children]
      const vis = boxes.filter((b) => b.offsetWidth > 0)
      const stride = vis.length > 1 ? Math.abs(vis[1].offsetLeft - vis[0].offsetLeft) : 0
      return {
        range: range ? range.textContent.trim() : null,
        boxes: boxes.length,
        clientWidth: track.clientWidth,
        scrollWidth: track.scrollWidth,
        stride,
        boxWidth: vis[0] ? vis[0].offsetWidth : null,
        dir: getComputedStyle(track).direction,
      }
    })
    console.log(u.lang.toUpperCase(), JSON.stringify(info))
    await page.close()
  }
  await browser.close()
  server.kill('SIGTERM')
}
main().catch((e) => { console.error(e); process.exit(1) })
