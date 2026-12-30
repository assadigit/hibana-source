// e2e/s271-s08-five-orders.spec.ts — THE S08 ROUND's own acceptance arm (the web
// half, Session A): the owner's five orders, live on the rendered dashboard +
// the projects page + the settings page. The unit battery pins the fragment
// bytes; this spec pins the INTERACTION + the geometry the owner ordered:
//   F1 — the stage boxes wear the .ov-box border parity (1px var(--line), no ring).
//   F2 — the identity-hue bar is GONE from the carousel rows (the minimalist view).
//   F3 — the to-do item titles carry the P&T token set (bold 600, 0.9rem, the ink)
//         on BOTH surfaces (the dashboard's To-Do section + the /to-do-list page).
//   F4 — the SIX-box carousel (the archived drawer last) + its "1–3 of 6" indicator
//         + the projects-page Archived group + ARCHIVED NEVER NAGS (the active-five
//         due filter — the archived project with a 30-day-stale stamp stays out).
//   F5 — the check-in toggle: Settings row PATCH → off = the strip NEVER renders
//         (not even the quiet line); on = the true accumulated list returns.
import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USER = 'e2e-s271@test.local'
const DAY = 24 * 3600 * 1000

async function seed() {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TEST_PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const b64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$100000$${b64(salt)}$${b64(Buffer.from(bits))}`
  const nowIso = new Date().toISOString()
  const uid = randomBytes(16).toString('hex')
  try {
    db.exec(`DELETE FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (SELECT id FROM users WHERE email = '${USER}'))`)
    db.exec(`DELETE FROM projects WHERE user_id IN (SELECT id FROM users WHERE email = '${USER}')`)
    db.exec(`DELETE FROM users WHERE email = '${USER}'`)
  } catch { /* may not exist yet */ }
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${uid}', 'e2e-s271', '${USER}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${nowIso}', '${nowIso}')`,
  )
  const now = Date.now()
  let i = 0
  const mk = (title: string, status: string, checkedDays: number | null, createdDays: number) => {
    const checked = checkedDays == null ? 'NULL' : `'${new Date(now - checkedDays * DAY).toISOString()}'`
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
       VALUES ('s271-p${i}', '${uid}', '${title}', '', 'personal', '${status}', 0, '${new Date(now - createdDays * DAY).toISOString()}', '${new Date(now - 2 * DAY).toISOString()}', ${checked})`)
    i++
  }
  // The owner-shaped fleet: one due project per ACTIVE stage (5 due) + TWO archived
  // projects (the 6th box's population — one stale-stamped so the never-nags law is
  // exercised by the same fleet) + two to-do tasks for the bold-title arm.
  mk('S271 Planning Due', 'planning', 30, 40)
  mk('S271 Queued Due', 'queued', 25, 35)
  mk('S271 Dev Due', 'developing', 20, 30)
  mk('S271 Hold Due', 'awaiting_dev', 18, 28)
  mk('S271 Op Due', 'operational', 15, 26)
  mk('S271 Kept Clue A', 'archived', 30, 90) // stale stamp — must NEVER nag
  mk('S271 Kept Clue B', 'archived', null, 80) // never opened — same law
  db.exec(`INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, progress, pinned, done, created_at, updated_at)
    VALUES ('s271-t1', '${uid}', 1, 'S271 bold dashboard task title', '📌', '', 'untouched', 0, 0, '${nowIso}', '${nowIso}')`)
  db.exec(`INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, progress, pinned, done, created_at, updated_at)
    VALUES ('s271-t2', '${uid}', 3, 'S271 second quadrant task', '📌', '', 'untouched', 0, 0, '${nowIso}', '${nowIso}')`)
  db.close()
}

async function login(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('hibana-tour-done', '1')
      localStorage.setItem('hibana-ln-done', '1')
    } catch { /* storage blocked */ }
  })
  await page.goto('/login.html')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 8_000 }).catch(() => {})
  await page.fill('[name="login"]', USER)
  await page.fill('input[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 15_000 })
  await page.waitForSelector('.dash-pt-panel .stat-carousel', { timeout: 15_000 })
  await page.waitForTimeout(500)
}

test.beforeAll(async () => { await seed() })

// ── F1 + F2 + F4 (the carousel) ──────────────────────────────────────────────
test('S08-1 (F1+F2+F4): SIX boxes with the .ov-box border parity, the archived drawer last, the "1–3 of 6" indicator, and ZERO spr-bars', async ({ page }) => {
  await login(page)
  // tour.js's animateCounters counts every .stat-count up over 600ms (starting
  // afterSwap+50ms) — let the counter settle before reading the pills.
  await page.waitForTimeout(900)
  const info = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.stat-carousel .stat-box')] as HTMLElement[]
    const firstBg = boxes[0] ? getComputedStyle(boxes[0]).backgroundColor : ''
    return {
      statuses: boxes.map((b) => b.getAttribute('data-status')),
      borders: boxes.map((b) => getComputedStyle(b).borderBottomWidth),
      shadows: boxes.map((b) => getComputedStyle(b).boxShadow),
      bgsSame: boxes.every((b) => getComputedStyle(b).backgroundColor === firstBg),
      sprBars: document.querySelectorAll('.stat-carousel .spr-bar').length,
      range: (document.querySelector('[data-stat-range]') as HTMLElement | null)?.textContent ?? '',
      archivedLabel: (document.querySelector('.stat-box[data-status="archived"] .board-col-label') as HTMLElement | null)?.textContent ?? '',
      archivedCount: (document.querySelector('.stat-box[data-status="archived"] .board-count') as HTMLElement | null)?.textContent ?? '',
      archivedEmpty: !!document.querySelector('.stat-box[data-status="archived"] .stat-stage-empty'),
      archivedViewall: (document.querySelector('.stat-box[data-status="archived"] .stat-viewall') as HTMLElement | null)?.getAttribute('href'),
      clueA: !![...document.querySelectorAll('.stat-box[data-status="archived"] .spr-title')].find((t) => t.textContent === 'S271 Kept Clue A'),
    }
  })
  // F4: the six-box order — the archived drawer LAST.
  expect(info.statuses).toEqual(['planning', 'queued', 'developing', 'awaiting_dev', 'operational', 'archived'])
  expect(info.archivedLabel).toBe('Archived')
  expect(info.archivedCount).toBe('2')
  expect(info.clueA).toBe(true) // the 6th box lists its projects like every sibling
  // F1: the exact .ov-box surface — 1px hairline + no ring, one neutral recipe.
  for (const b of info.borders) expect(b).toBe('1px')
  for (const s of info.shadows) expect(s).toBe('none')
  expect(info.bgsSame).toBe(true)
  // F2: the identity-hue bar is gone — zero .spr-bar nodes in the carousel.
  expect(info.sprBars).toBe(0)
  // The indicator reads the six-box total (3-up viewport → "1–3 of 6").
  expect(info.range).toContain('1–3 of 6')
  // The archived box's hop + empty register (no archived projects here? there ARE two —
  // the empty state is for an EMPTY drawer; with 2 seeded the rows render instead).
  expect(info.archivedViewall).toBe('/projects.html?status=archived&view=cards')
  expect(info.archivedEmpty).toBe(false)
})

// ── F4 (archived never nags — the active-five due filter) ────────────────────
test('S08-2 (F4): ARCHIVED NEVER NAGS — the stale-stamped archived projects stay out of the check-in list; the pill counts the five ACTIVE due only', async ({ page }) => {
  await login(page)
  const state = await page.evaluate(() => {
    const pill = document.querySelector('.checkin-count') as HTMLElement | null
    const panel = document.querySelector('[data-checkin-panel]') as HTMLElement | null
    return {
      pill: pill ? pill.textContent.trim() : null,
      rows: panel ? [...panel.querySelectorAll('.checkin-item .checkin-name')].map((n) => n.textContent) : [],
    }
  })
  expect(state.pill).toBe('5 to check')
  expect(state.rows).toHaveLength(5)
  expect(state.rows).not.toContain('S271 Kept Clue A')
  expect(state.rows).not.toContain('S271 Kept Clue B')
  expect(state.rows).toContain('S271 Planning Due')
  expect(state.rows).toContain('S271 Op Due')
})

// ── F3 (the bold to-do titles — both surfaces) ───────────────────────────────
test('S08-3 (F3): the to-do item titles carry the P&T token set on BOTH surfaces — the dashboard rows AND the /to-do-list page', async ({ page }) => {
  await login(page)
  const dash = await page.evaluate(() => {
    const el = document.querySelector('.dash-todo-check span[data-task-title="s271-t1"]') as HTMLElement | null
    if (!el) return null
    const cs = getComputedStyle(el)
    return { weight: cs.fontWeight, size: cs.fontSize, color: cs.color, clamp: cs.webkitLineClamp, display: cs.display }
  })
  expect(dash).not.toBeNull()
  expect(dash!.weight).toBe('600')
  expect(dash!.size).toBe('14.4px') // 0.9rem at the 16px root
  expect(dash!.clamp).toBe('2')
  // The ink is the full TEXT token, not the muted step down (both resolved in the
  // SAME page context so the comparison is token-vs-token, not literal-vs-token).
  const ink = await page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--text)'
    document.body.appendChild(probe)
    const resolved = getComputedStyle(probe).color
    probe.remove()
    return { token: resolved, title: getComputedStyle(document.querySelector('.dash-todo-check span[data-task-title="s271-t1"]') as HTMLElement).color }
  })
  expect(ink.title).toBe(ink.token)

  // The /to-do-list page surface (the board family's task-txt).
  await page.goto('/to-do-list')
  await page.waitForSelector('.task-card', { timeout: 15_000 })
  await page.waitForTimeout(400)
  const board = await page.evaluate(() => {
    const el = document.querySelector('#tt-s271-t1') as HTMLElement | null
    if (!el) return null
    const cs = getComputedStyle(el)
    return { weight: cs.fontWeight, size: cs.fontSize, clamp: cs.webkitLineClamp, done: false }
  })
  expect(board).not.toBeNull()
  expect(board!.weight).toBe('600')
  expect(board!.size).toBe('14.4px')
  expect(board!.clamp).toBe('2')
})

// ── F5 (the check-in toggle) ─────────────────────────────────────────────────
test('S08-4 (F5): the check-in toggle — off hides the WHOLE strip (not even the quiet line); on restores the true accumulated list; the Settings row PATCHes the same pref', async ({ page }) => {
  await login(page)
  // ON by default (migration 0080's DEFAULT 1): the strip renders.
  expect(await page.evaluate(() => !!document.querySelector('.checkin-wrap'))).toBe(true)

  // The Settings row exists in the views family's register (settings.html's own arm).
  // WEB-13 (the owner's #12): the views section IS the Dashboard tab now
  // (#settings-views → #settings-dashboard — every module + submodule row
  // under one drag-order surface).
  await page.goto('/settings.html')
  await page.waitForSelector('#settings-dashboard', { timeout: 15_000 })
  const settingsRow = await page.evaluate(() => {
    const row = document.querySelector('[data-view-feature="checkin"]') as HTMLElement | null
    return { present: !!row, label: row?.querySelector('.view-sort-name')?.textContent ?? '' }
  })
  expect(settingsRow.present).toBe(true)
  expect(settingsRow.label).toBe('Project check-in')

  // PATCH the pref off through the API (the settings-page's own write arm).
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dash_show_checkin: 0 }) })
  })
  await page.goto('/app')
  await page.waitForSelector('.dash-pt-panel .stat-carousel', { timeout: 15_000 })
  await page.waitForTimeout(400)
  const off = await page.evaluate(() => ({
    strip: !!document.querySelector('.checkin-wrap'),
    quiet: !!document.querySelector('.checkin-wrap.is-quiet'),
    toggle: !!document.querySelector('[data-checkin-toggle]'),
    panel: !!document.querySelector('[data-checkin-panel]'),
    carousel: !!document.querySelector('.stat-carousel'),
  }))
  // OFF = NEVER SEE IT: no strip at all — not even the caught-up quiet line.
  expect(off.strip).toBe(false)
  expect(off.quiet).toBe(false)
  expect(off.toggle).toBe(false)
  expect(off.panel).toBe(false)
  expect(off.carousel).toBe(true) // the rest of the dashboard renders as always

  // ON again: the TRUE accumulated list returns (the timers kept recording —
  // the five due projects never went away while the strip was hidden).
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dash_show_checkin: 1 }) })
  })
  await page.goto('/app')
  await page.waitForSelector('.dash-pt-panel .checkin-wrap', { timeout: 15_000 })
  const pill = await page.evaluate(() => (document.querySelector('.checkin-count') as HTMLElement | null)?.textContent?.trim())
  expect(pill).toBe('5 to check')
})

// ── F4 (the projects-page Archived group) ─────────────────────────────────────
test('S08-5 (F4): the projects page glance rail carries the SIXTH Archived box + the ?status=archived browse flow', async ({ page }) => {
  await login(page)
  await page.goto('/projects.html?view=grid')
  await page.waitForSelector('.pglance', { timeout: 15_000 })
  await page.waitForTimeout(400)
  const glance = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.pglance-box')] as HTMLElement[]
    return {
      keys: boxes.map((b) => b.getAttribute('data-pglance')),
      archivedCount: (document.querySelector('.pglance-box[data-pglance="archived"] .pglance-count') as HTMLElement | null)?.textContent ?? '',
      archivedHref: document.querySelector('.pglance-box[data-pglance="archived"]')?.getAttribute('href'),
    }
  })
  expect(glance.keys.slice(0, 6)).toEqual(['planning', 'queued', 'developing', 'awaiting_dev', 'operational', 'archived'])
  expect(glance.archivedCount).toBe('2')
  expect(glance.archivedHref).toBe('/projects.html?status=archived&view=cards')

  // The browse flow: the archived cards list.
  await page.goto('/projects.html?status=archived&view=cards')
  await page.waitForTimeout(400)
  const body = await page.evaluate(() => document.body.textContent ?? '')
  expect(body).toContain('S271 Kept Clue A')
  expect(body).toContain('S271 Kept Clue B')
})

// ── FA (the FA vocabulary — the archived label + the FA indicator) ────────────
test('S08-6 (FA): the archived box reads «بایگانی» and the indicator reads «۱–۳ از ۶» in Farsi', async ({ page }) => {
  await login(page)
  // Switch the language to FA through the settings API, then reload.
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'fa' }) })
  })
  await page.goto('/app')
  await page.waitForSelector('.dash-pt-panel .stat-carousel', { timeout: 15_000 })
  await page.waitForTimeout(600)
  const fa = await page.evaluate(() => ({
    archivedLabel: (document.querySelector('.stat-box[data-status="archived"] .board-col-label') as HTMLElement | null)?.textContent ?? '',
    range: (document.querySelector('[data-stat-range]') as HTMLElement | null)?.textContent ?? '',
    empty: (document.querySelector('.stat-box[data-status="archived"] .stat-viewall') as HTMLElement | null)?.textContent ?? '',
  }))
  expect(fa.archivedLabel).toBe('بایگانی')
  expect(fa.range).toContain('از ۶')
  // Back to EN for the other specs' seeds (this fixture is per-user; keep it honest
  // by restoring the original language).
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'en' }) })
  })
})
