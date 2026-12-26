// scripts/s08-shots.mjs — the S08 Session A evidence family (the owner's five orders,
// the S07 evidence pattern): the owner-shaped fleet — one due project per ACTIVE stage
// (5 due) + TWO archived projects (the 6th box) + two to-do tasks — captured at the
// desktop viewport 1456×977, EN/FA × light/dark:
//   01-05 EN light: the dashboard (six boxes + the collapsed check-in + the bold to-do),
//     the archived drawer page (4–6 of 6), the expanded due list, the toggle-OFF
//     dashboard (the strip gone), the projects page's Archived group.
//   06-08 EN dark: the dashboard, the archived drawer, the settings row.
//   09-12 FA RTL: the dashboard light + dark, the archived drawer, the expanded list.
// Usage: node scripts/s08-shots.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const OUT = path.resolve(import.meta.dirname, '../docs/assets/s08-session-a')
mkdirSync(OUT, { recursive: true })
const PORT = 3319
const DB = '/tmp/hibana-s08-shots.db'
const SHOTS = '/tmp/hibana-s08-shots-store'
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

// The owner-shaped fleet (the s271 spec's recipe): one due project per ACTIVE stage +
// two archived clues (one stale-stamped — never nags) + two to-do tasks.
const mkFleet = (uid, prefix) => {
  const db = new DatabaseSync(DB)
  const now = Date.now()
  const nowIso = new Date().toISOString()
  const DAY = 24 * 3600 * 1000
  const rows = [
    [`${prefix} Planning Due`, 'planning', 30, 40],
    [`${prefix} Queued Due`, 'queued', 25, 35],
    [`${prefix} Dev Due`, 'developing', 20, 30],
    [`${prefix} Hold Due`, 'awaiting_dev', 18, 28],
    [`${prefix} Op Due`, 'operational', 15, 26],
    [`${prefix} Kept Clue A`, 'archived', 30, 90],
    [`${prefix} Kept Clue B`, 'archived', null, 80],
  ]
  let i = 0
  for (const [title, status, checkedDays, createdDays] of rows) {
    const checked = checkedDays == null ? 'NULL' : `'${new Date(now - checkedDays * DAY).toISOString()}'`
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
      VALUES ('${prefix.replace(/\W/g, '')}-p${i}', '${uid}', '${title}', '', 'personal', '${status}', 0, '${new Date(now - createdDays * DAY).toISOString()}', '${new Date(now - 2 * DAY).toISOString()}', ${checked})`)
    i++
  }
  db.exec(`INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, progress, pinned, done, created_at, updated_at)
    VALUES ('${prefix.replace(/\W/g, '')}-t1', '${uid}', 1, '${prefix} bold dashboard task title', '📌', '', 'untouched', 0, 0, '${nowIso}', '${nowIso}')`)
  db.exec(`INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, progress, pinned, done, created_at, updated_at)
    VALUES ('${prefix.replace(/\W/g, '')}-t2', '${uid}', 3, '${prefix} second quadrant task', '📌', '', 'untouched', 0, 0, '${nowIso}', '${nowIso}')`)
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
const EN_USER = 's08-shots@test.local'
const FA_USER = 's08-shots-fa@test.local'
mkUser(EN_USER, 's08shots', 'en', 'S08 EN')
mkUser(FA_USER, 's08shotsfa', 'fa', 'S08 FA')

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
    await sleep(900) // the counter animation settles (tour.js's 600ms count-up)
  }
  const setTheme = async (page, theme) => {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await sleep(400)
  }
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), fullPage: false })

  // ── EN light ──
  {
    const page = await mkPage('light')
    await login(page, EN_USER)
    await shot(page, '01-desktop-en-light-six-boxes.png')
    // the archived drawer: page the carousel to the last three boxes.
    await page.click('[data-stat-next]')
    await sleep(700)
    await shot(page, '02-desktop-en-archived-drawer.png')
    // the expanded due list (F4: the archived clues never ride it).
    await page.click('[data-checkin-toggle]')
    await page.waitForSelector('[data-checkin-panel]:not([hidden])', { timeout: 5000 })
    await sleep(300)
    await shot(page, '03-desktop-en-checkin-expanded.png')
    // F5: the toggle OFF — the strip never renders.
    await page.evaluate(async () => {
      await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dash_show_checkin: 0 }) })
    })
    await page.goto(`${BASE}/app`)
    await page.waitForSelector('.dash-pt-panel .stat-carousel', { timeout: 15_000 })
    await sleep(900)
    await shot(page, '04-desktop-en-toggle-off.png')
    // restore ON for the record (the fleet's true state).
    await page.evaluate(async () => {
      await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dash_show_checkin: 1 }) })
    })
    // F3: the bold to-do — clip to the To-Do section.
    const todo = await page.$('.dash-todo-section')
    if (todo) await todo.screenshot({ path: path.join(OUT, '05-desktop-en-bold-todo.png') })
    // F4: the projects page's Archived group.
    await page.goto(`${BASE}/projects.html`)
    await page.waitForSelector('.pglance', { timeout: 15_000 })
    await sleep(700)
    await shot(page, '06-projects-en-archived-group.png')
    // the archived cards view.
    await page.goto(`${BASE}/projects.html?status=archived&view=cards`)
    await sleep(700)
    await shot(page, '07-projects-en-archived-cards.png')
    // F5: the settings row.
    await page.goto(`${BASE}/settings.html`)
    await page.waitForSelector('#settings-views', { timeout: 15_000 })
    await sleep(400)
    const views = await page.$('#settings-views')
    if (views) await views.screenshot({ path: path.join(OUT, '08-settings-en-checkin-row.png') })
    await page.close()
  }

  // ── EN dark ──
  {
    const page = await mkPage('claude-dark')
    await login(page, EN_USER)
    await setTheme(page, 'claude-dark')
    await shot(page, '09-desktop-en-dark-six-boxes.png')
    await page.close()
  }

  // ── FA RTL light + dark ──
  {
    const page = await mkPage('light')
    await login(page, FA_USER)
    await sleep(600)
    await shot(page, '10-desktop-fa-rtl-light-six-boxes.png')
    // the archived drawer page + FA indicator «۴–۶ از ۶» — in RTL the LATER boxes live
    // at LOWER scrollLeft, so the app.js driver's "next" pages toward the archived
    // box (scrollBy is direction-relative; the arrows flip for RTL).
    await page.click('[data-stat-next]')
    await sleep(700)
    await shot(page, '11-desktop-fa-rtl-archived-drawer.png')
    await setTheme(page, 'claude-dark')
    await shot(page, '12-desktop-fa-rtl-dark-six-boxes.png')
    await page.close()
  }

  await browser.close()
}
await run()
server.kill()
console.log(`S08 SHOTS: written to ${OUT}`)
process.exit(0)
