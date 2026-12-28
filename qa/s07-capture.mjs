// qa/s07-capture.mjs — P&T SESSION 07 acceptance capture family.
//
// Boots the local Node server on a FRESH isolated DB (port 3117), seeds the
// owner-shaped fleet (7 due check-in projects — the never-checked pair leading,
// then checked oldest-first; 18 ideas / 2 problems / 14 plans / 0 in-progress =
// 34 open tasks, several LONG titles for the two-line window), then Playwright
// captures the visual family into docs/assets/pt-session07/:
//   01 desktop EN light (1456×977 — the owner's reference viewport)
//   01b desktop EN light FULL PAGE
//   02 desktop EN dark
//   03 desktop EN light — check-in EXPANDED (the disclosure's full 7-row list)
//   04/05 desktop EN light — carousel pages 1-3 / 4-5
//   06 tablet EN 980
//   07 mobile EN 390 (+ full)
//   08 tablet FA 980 (RTL)
//   09 desktop FA light
//   10 mobile FA 390 (RTL)
//
// Run: node qa/s07-capture.mjs   (from the repo root; leaves no state behind)
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const REPO = new URL('..', import.meta.url).pathname
const PORT = 3117
const DB = '/tmp/hibana-s07.db'
const OUT = `${REPO}docs/assets/pt-session07`
const PASS = 's07-capture-pass'
const NOW = Date.now()
const DAY = 24 * 3600 * 1000
const MIN = 60 * 1000
const iso = (ms) => new Date(ms).toISOString()

const U_EN = { id: randomBytes(16).toString('hex'), email: 's07-owner@test.local', username: 's07owner', lang: 'en' }
const U_FA = { id: randomBytes(16).toString('hex'), email: 's07-fa@test.local', username: 's07fa', lang: 'fa' }

async function main() {
  rmSync(DB, { force: true })
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })

  // 1) boot the server
  const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], {
    cwd: REPO,
    env: {
      ...process.env,
      DB_PATH: DB, PORT: String(PORT), NODE_ENV: 'development', RATE_LIMIT_DISABLE: '1',
      OPEN_REGISTRATION: 'true', GITHUB_OWNER: 'x', GITHUB_REPO: 'y', GITHUB_TOKEN: 'x',
      OWNER_EMAIL: 'test@test.local', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_SECRET: 'x',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout.on('data', () => {})
  server.stderr.on('data', (d) => process.stderr.write(d))
  await waitForPort(PORT, 30_000)

  // 2) seed both users + the owner-shaped fleet
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(DB)
  for (const u of [U_EN, U_FA]) await seedUser(db, u)
  seedFleet(db, U_EN.id, false)
  seedFleet(db, U_FA.id, true)
  db.close()

  // 3) capture
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    await shootEn(browser)
    await shootFa(browser)
  } finally {
    await browser.close()
    server.kill('SIGTERM')
  }
  console.log(`CAPTURED → ${OUT}`)
}

async function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://localhost:${port}/login.html`)
      if (res.ok) return
    } catch {}
    await sleep(400)
  }
  throw new Error(`server on :${port} never answered`)
}

async function seedUser(db, u) {
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const hash = `pbkdf2$100000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`
  db.exec(`INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${u.id}', '${u.username}', '${u.email}', '${hash.replace(/'/g, "''")}', 'owner', '${u.lang}', 'gregorian', 'UTC', '${iso(NOW - 200 * DAY)}', '${iso(NOW - 200 * DAY)}')`)
}

// The owner-shaped fleet: 10 projects across the five stages, 7 DUE for check-in
// (the never-checked pair leads, then the oldest check-in) + the task census
// 18 ideas / 2 problems / 14 plans / 0 in-progress = 34 open.
function seedFleet(db, uid, fa) {
  const N = fa ? '‌' : ''
  const names = fa ? {
    bsb: 'مغز دوم', git: 'گیت‌کیوریتور', eli: 'اکسیر', off: 'یادداشت‌های آفلاین',
    fin: 'مالی شخصی', mob: 'هیبانا موبایل', swi: 'سوییفت‌دی‌ال+', spo: 'اسپورت‌سیگنال', cli: 'پورتال مشتری',
  } : {
    bsb: 'Building Second Brain', git: 'GitCurator', eli: 'Elixir', off: 'Offline Notes',
    fin: 'Personal Finance', mob: 'Hibana Mobile', swi: 'SwiftDL+', spo: 'SportSignal', cli: 'Client Portal',
  }
  const projs = [
    // id-key, title, status, lastCheckedDaysAgo (null = never), createdDaysAgo
    ['bsb', names.bsb, 'developing', 90, 120],
    ['git', names.git, 'planning', 60, 100],
    ['eli', names.eli, 'queued', 26, 80],
    ['off', names.off, 'operational', 20, 150],
    ['fin', names.fin, 'operational', 17, 95],
    ['mob', names.mob, 'queued', null, 30],
    ['swi', names.swi, 'developing', null, 21],
    ['spo', names.spo, 'planning', 2, 40],
    ['cli', names.cli, 'awaiting_dev', 4, 55],
  ]
  const ids = {}
  for (const [key, title, status, checkedDays, createdDays] of projs) {
    const id = `s07-${fa ? 'fa' : 'en'}-${key}`
    ids[key] = id
    const checked = checkedDays == null ? 'NULL' : `'${iso(NOW - checkedDays * DAY)}'`
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
       VALUES ('${id}', '${uid}', '${title.replace(/'/g, "''")}', '', 'personal', '${status}', 0, '${iso(NOW - createdDays * DAY)}', '${iso(NOW - (checkedDays ?? createdDays) * DAY + 3600_000)}', ${checked})`)
  }
  // Tasks: 18 ideas / 2 problems / 14 plans / 0 in-progress — long titles on
  // some rows so the two-line window is visible.
  const ideaTitles = [
    'Explore onboarding flow for first-week retention',
    'New dashboard widgets with per-project freshness cards',
    'Offline notes concept — a local-first sync experiment',
    'Weekly digest with a per-project freshness summary before the next release cycle begins',
    'Keyboard-first task editor',
    'Import highlights from Readwise',
    'Voice capture on mobile',
    'Public sharing links for curated lists',
    'Auto-tag ideas by project vocabulary',
    'Chart the yearly note-taking rhythm',
    'Canvas templates for weekly planning',
    'Bulk-export the vault to Markdown',
    'Smart inbox triage rules',
    'Kanban swimlanes by client',
    'Recurring task scaffolding',
    'Search inside attached images',
    'Per-project RSS digest',
    'Follow-up reminders on shared notes',
  ]
  const problemTitles = [
    'Sync retry is inconsistent after overnight suspend',
    'Resume sometimes stalls halfway through a download',
  ]
  const planTitles = [
    'Prepare the next release checklist',
    'Review the download scheduler for pause/resume edge cases',
    'Draft the privacy-policy update before the store resubmission window closes next month',
    'Refactor the sync queue into one module',
    'Design the settings IA pass',
    'Write the migration guide for v0.5',
    'Audit the cache-bust ladder',
    'Schedule the onboarding interviews',
    'Prototype the rail mini-calendar on Gregorian weeks',
    'Document the island pinning ritual',
    'Plan the desktop beta channel',
    'Add telemetry for carousel usage',
    'Rehearse the demo flow',
    'Budget the Q1 infra review',
  ]
  const carriers = [ids.bsb, ids.git, ids.eli, ids.off, ids.fin, ids.mob, ids.swi, ids.spo]
  const add = (title, status, i) => {
    const pid = carriers[i % carriers.length]
    db.exec(`INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at)
       VALUES ('s07t-${fa ? 'fa' : 'en'}-${status}-${i}', '${pid}', '${title.replace(/'/g, "''")}', '${status}', 'medium', 0, '${iso(NOW - (i + 1) * 37 * MIN)}')`)
  }
  ideaTitles.forEach((t, i) => add(t, 'idea', i))
  problemTitles.forEach((t, i) => add(t, 'bug', i))
  planTitles.forEach((t, i) => add(t, 'planned', i))
}

async function login(page, email) {
  await page.goto(`http://localhost:${PORT}/login.html`)
  await page.waitForLoadState('load')
  await page.fill('[name="login"]', email)
  await page.fill('input[name="password"]', PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 15_000 })
  await page.waitForSelector('.dash-pt-panel .checkin-wrap', { timeout: 15_000 })
  await page.waitForTimeout(600) // fonts + carousel init settle
}

async function ptClip(page) {
  const el = page.locator('.dash-pt-panel')
  return el.screenshot()
}

async function shootEn(browser) {
  const page = await browser.newPage({ viewport: { width: 1456, height: 977 } })
  await login(page, U_EN.email)
  // 01 — the section, light, collapsed by default (the Session-07 contract)
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/01-desktop-en-light.png`, b))
  // 01b — the full page
  await page.screenshot({ path: `${OUT}/01b-desktop-en-light-full.png`, fullPage: true })
  // 02 — dark
  await page.evaluate(() => { document.documentElement.dataset.theme = 'claude-dark' })
  await page.waitForTimeout(350)
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/02-desktop-en-dark.png`, b))
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
  await page.waitForTimeout(250)
  // 03 — check-in EXPANDED: the full due list (all 7)
  await page.click('[data-checkin-toggle]')
  await page.waitForSelector('[data-checkin-panel]:not([hidden])', { timeout: 5_000 })
  await page.waitForTimeout(250)
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/03-desktop-en-checkin-expanded.png`, b))
  await page.click('[data-checkin-toggle]')
  await page.waitForTimeout(250)
  // 04/05 — carousel pages
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/04-desktop-en-stages-1-3.png`, b))
  await page.click('[data-stat-next]')
  await page.waitForTimeout(650)
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/05-desktop-en-stages-4-5.png`, b))
  // 06 — tablet
  const tab = await browser.newPage({ viewport: { width: 980, height: 900 } })
  await login(tab, U_EN.email)
  await tab.screenshot({ path: `${OUT}/06-tablet-en-980.png`, fullPage: true })
  // 07 — mobile
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await login(mob, U_EN.email)
  await mob.screenshot({ path: `${OUT}/07-mobile-en-390.png` })
  await mob.screenshot({ path: `${OUT}/07b-mobile-en-390-full.png`, fullPage: true })
  for (const p of [page, tab, mob]) await p.close()
}

async function shootFa(browser) {
  const page = await browser.newPage({ viewport: { width: 1456, height: 977 } })
  await login(page, U_FA.email)
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/08-desktop-fa-rtl-light.png`, b))
  // the FA expanded panel (RTL two-column)
  await page.click('[data-checkin-toggle]')
  await page.waitForSelector('[data-checkin-panel]:not([hidden])', { timeout: 5_000 })
  await page.waitForTimeout(250)
  await ptClip(page).then((b) => require_fs().writeFileSync(`${OUT}/09-desktop-fa-rtl-checkin-expanded.png`, b))
  await page.click('[data-checkin-toggle]')
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}/08b-desktop-fa-rtl-full.png`, fullPage: true })
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await login(mob, U_FA.email)
  await mob.screenshot({ path: `${OUT}/10-mobile-fa-390.png` })
  await mob.screenshot({ path: `${OUT}/10b-mobile-fa-390-full.png`, fullPage: true })
  for (const p of [page, mob]) await p.close()
}

function require_fs() {
  // tiny local import shim so the top-level await stays clean
  return fsMod
}
import * as fsMod from 'node:fs'

main().catch((e) => { console.error(e); process.exit(1) })
