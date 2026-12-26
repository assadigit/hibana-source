// scripts/s08b-shots.mjs — the S08b round's evidence family (the owner's first test
// pass: the carousel rows get their own place — the boxed chips + the 40px floor):
// the owner-shaped fleet (one project per ACTIVE stage + TWO in developing [the
// "Hibana"/"Elixir" pitch pair the owner measured] + one bug on the queued project
// [the badge-alignment case] + an archived clue) captured at 1456×977, EN/FA ×
// light/dark:
//   01 EN light · 02 EN dark · 03 FA RTL light · 04 FA RTL dark (full dashboards)
//   05 the EN light carousel crop (the boxed rows close-up)
// Usage: node scripts/s08b-shots.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const OUT = path.resolve(import.meta.dirname, '../docs/assets/s08b-row-chips')
mkdirSync(OUT, { recursive: true })
const PORT = 3323
const DB = '/tmp/hibana-s08b-shots.db'
const SHOTS = '/tmp/hibana-s08b-shots-store'
const BASE = `http://localhost:${PORT}`
try { rmSync(DB) } catch {}

const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, DB_PATH: DB, PORT: String(PORT), NODE_ENV: 'development', RATE_LIMIT_DISABLE: '1', OPEN_REGISTRATION: 'true', GITHUB_OWNER: 'x', GITHUB_REPO: 'y', GITHUB_TOKEN: 'x', OWNER_EMAIL: 't@t.local', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_SECRET: 'x', HIBANA_SHOTS_DIR: SHOTS, CAPTCHA_SECRET_KEY: 'test-secret' },
  stdio: 'ignore',
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
await sleep(2500)

const PASS = 'e2e-password-123'
const { randomBytes } = await import('node:crypto')
const { DatabaseSync } = await import('node:sqlite')
const ITER = 100_000
const salt = randomBytes(16)
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASS), 'PBKDF2', false, ['deriveBits'])
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256)
const hash = `pbkdf2$${ITER}$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`

// The owner-shaped fleet: one due project per ACTIVE stage (Hibana + Elixir BOTH in
// developing — the pair the owner's screenshot measured) + one open BUG on the queued
// project (the badge case) + an archived clue (the 6th box).
const mkFleet = (uid, prefix) => {
  const db = new DatabaseSync(DB)
  const now = Date.now()
  const nowIso = new Date().toISOString()
  const DAY = 24 * 3600 * 1000
  const rows = [
    [`${prefix} Planning Due`, 'planning', 30, 40],
    [`${prefix} GitCurator`, 'queued', 25, 35],
    [`${prefix} Hibana`, 'developing', 20, 30],
    [`${prefix} Elixir`, 'developing', 18, 28],
    [`${prefix} Hold Due`, 'awaiting_dev', 18, 28],
    [`${prefix} Op Due`, 'operational', 15, 26],
    [`${prefix} Kept Clue A`, 'archived', 30, 90],
  ]
  let i = 0
  for (const [title, status, checkedDays, createdDays] of rows) {
    const checked = checkedDays == null ? 'NULL' : `'${new Date(now - checkedDays * DAY).toISOString()}'`
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
      VALUES ('${prefix.replace(/\W/g, '')}-p${i}', '${uid}', '${title}', '', 'personal', '${status}', 0, '${new Date(now - createdDays * DAY).toISOString()}', '${new Date(now - 2 * DAY).toISOString()}', ${checked})`)
    i++
  }
  db.exec(`INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at)
    VALUES ('${prefix.replace(/\W/g, '')}-bug1', '${prefix.replace(/\W/g, '')}-p1', 'fix feed parsing', 'bug', 'medium', 0, '${nowIso}', '${nowIso}')`)
  db.close()
}

const mkUser = (email, username, lang, prefix) => {
  const id = randomBytes(16).toString('hex')
  const db = new DatabaseSync(DB)
  const now = new Date().toISOString()
  try { db.exec(`DELETE FROM users WHERE email = '${email}'`) } catch {}
  db.exec(`INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
    VALUES ('${id}', '${username}', '${email}', '${hash}', 'owner', '${lang}', '${lang === 'fa' ? 'shamsi' : 'gregorian'}', 'UTC', '${now}', '${now}')`)
  db.close()
  mkFleet(id, prefix)
  return id
}
const EN_USER = 's08b-shots@test.local'
const FA_USER = 's08b-shots-fa@test.local'
mkUser(EN_USER, 's08bshots', 'en', 'S08b EN')
mkUser(FA_USER, 's08bshotsfa', 'fa', 'S08b FA')

const run = async () => {
  const browser = await chromium.launch()
  const mkPage = async (theme) => {
    const ctx = await browser.newContext({ viewport: { width: 1456, height: 977 }, deviceScaleFactor: 1 })
    await ctx.addInitScript((t) => {
      try {
        localStorage.setItem('hibana-tour-done', '1')
        localStorage.setItem('hibana-ln-done', '1')
        localStorage.setItem('hibana-theme', t)
      } catch {}
    }, theme)
    return ctx.newPage()
  }
  const login = async (page, email) => {
    await page.goto(`${BASE}/login.html`)
    await page.fill('[name="login"]', email)
    await page.fill('input[name="password"]', PASS)
    await page.click('button[type="submit"]')
    await page.waitForURL('**/app', { timeout: 15_000 })
    await page.waitForSelector('.dash-pt-panel .stat-carousel', { timeout: 15_000 })
    await sleep(900) // the counter animation settles
  }
  const setTheme = async (page, theme) => {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await sleep(400)
  }

  // ── EN light ──
  {
    const page = await mkPage('light')
    await login(page, EN_USER)
    await page.screenshot({ path: path.join(OUT, '01-desktop-en-light-row-chips.png'), fullPage: false })
    const strip = await page.$('.dash-pt-panel .stat-carousel')
    if (strip) await strip.screenshot({ path: path.join(OUT, '05-desktop-en-light-carousel-crop.png') })
    await page.close()
  }
  // ── EN dark ──
  {
    const page = await mkPage('claude-dark')
    await login(page, EN_USER)
    await setTheme(page, 'claude-dark')
    await page.screenshot({ path: path.join(OUT, '02-desktop-en-dark-row-chips.png'), fullPage: false })
    await page.close()
  }
  // ── FA RTL light + dark ──
  {
    const page = await mkPage('light')
    await login(page, FA_USER)
    await sleep(600)
    await page.screenshot({ path: path.join(OUT, '03-desktop-fa-rtl-light-row-chips.png'), fullPage: false })
    await setTheme(page, 'claude-dark')
    await page.screenshot({ path: path.join(OUT, '04-desktop-fa-rtl-dark-row-chips.png'), fullPage: false })
    await page.close()
  }

  await browser.close()
}
await run()
server.kill()
console.log(`S08b SHOTS: written to ${OUT}`)
process.exit(0)
