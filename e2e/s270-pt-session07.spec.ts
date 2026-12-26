// e2e/s270-pt-session07.spec.ts — P&T SESSION 07: the owner's refinement round's
// own acceptance arm — the check-in DISCLOSURE contract, live on the rendered
// dashboard (the unit battery pins the fragment bytes; this spec pins the
// interaction + the geometry the owner ordered):
//   1. COLLAPSED BY DEFAULT — the reminder is one compact strip; the due list
//      ships hidden (no inline top-3, no "+N more").
//   2. The Review toggle expands the COMPLETE due list — every due project
//      present, two-column at desktop.
//   3. Escape closes it and restores focus to the toggle.
//   4. The panel is capped (a large fleet scrolls inside, never a tall block).
//   5. The stage cards' neutral surfaces (the tinted-era regression guard).
import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USER = 'e2e-s270@test.local'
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
     VALUES ('${uid}', 'e2e-s270', '${USER}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${nowIso}', '${nowIso}')`,
  )
  const stages = ['planning', 'queued', 'developing', 'awaiting_dev', 'operational'] as const
  // SEVEN due projects (the owner's fleet shape): the never-checked pair leads,
  // then the oldest check-in; two fresh ones stay out of the reminder.
  const due: Array<[string, string, number | null, number]> = [
    ['S270 Never A', 'planning', null, 30],
    ['S270 Never B', 'developing', null, 21],
    ['S270 Old C', 'operational', 90, 120],
    ['S270 Old D', 'queued', 60, 100],
    ['S270 Old E', 'planning', 26, 80],
    ['S270 Old F', 'developing', 20, 75],
    ['S270 Old G', 'awaiting_dev', 17, 55],
  ]
  const now = Date.now()
  let i = 0
  for (const [title, status, checkedDays, createdDays] of due) {
    const checked = checkedDays == null ? 'NULL' : `'${new Date(now - checkedDays * DAY).toISOString()}'`
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
       VALUES ('s270-p${i}', '${uid}', '${title}', '', 'personal', '${status}', 0, '${new Date(now - createdDays * DAY).toISOString()}', '${new Date(now - 2 * DAY).toISOString()}', ${checked})`)
    i++
  }
  for (const [title, status] of [['S270 Fresh H', 'planning'], ['S270 Fresh I', 'operational']] as const) {
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
       VALUES ('s270-p${i}', '${uid}', '${title}', '', 'personal', '${status}', 0, '${new Date(now - 10 * DAY).toISOString()}', '${new Date(now - 1 * DAY).toISOString()}', '${new Date(now - 2 * DAY).toISOString()}')`)
    i++
  }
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
  await page.waitForSelector('.dash-pt-panel .checkin-wrap', { timeout: 15_000 })
  await page.waitForTimeout(500)
}

test.beforeAll(async () => { await seed() })

test('S07-1: the reminder ships COLLAPSED — one compact strip, the due list hidden, no "+N more"', async ({ page }) => {
  await login(page)
  const state = await page.evaluate(() => {
    const wrap = document.querySelector('.checkin-wrap') as HTMLElement
    const toggle = document.querySelector('[data-checkin-toggle]') as HTMLElement | null
    const panel = document.querySelector('[data-checkin-panel]') as HTMLElement | null
    const inline = document.querySelector('.checkin-inline')
    const more = document.querySelector('.checkin-more, .checkin-inline-more-row')
    const pill = document.querySelector('.checkin-count')
    return {
      stripH: wrap ? wrap.getBoundingClientRect().height : 0,
      expanded: toggle ? toggle.getAttribute('aria-expanded') : null,
      panelHidden: panel ? panel.hidden : null,
      inlineLegacy: !!inline,
      moreRow: !!more,
      pill: pill ? pill.textContent.trim() : null,
      review: !!document.querySelector('.checkin-review'),
      rows: document.querySelectorAll('.checkin-list .checkin-item').length,
    }
  })
  // the collapsed strip is COMPACT — one ~44-56px row, never the old ~250px block
  expect(state.stripH).toBeGreaterThan(38)
  expect(state.stripH).toBeLessThan(90)
  expect(state.expanded).toBe('false')
  expect(state.panelHidden).toBe(true) // the complete list ships hidden
  expect(state.inlineLegacy).toBe(false) // the top-3 inline list is retired
  expect(state.moreRow).toBe(false) // the ambiguous "+N more" is retired
  expect(state.pill).toBe('7 to check')
  expect(state.review).toBe(true) // the clearly identifiable Review control
  expect(state.rows).toBe(7) // every due row present in the panel's list
})

test('S07-2: Review expands the COMPLETE list — all 7 due projects, two columns on desktop, never-checked first', async ({ page }) => {
  await login(page)
  await page.click('[data-checkin-toggle]')
  await page.waitForSelector('[data-checkin-panel]:not([hidden])', { timeout: 5_000 })
  await page.waitForTimeout(250)
  const info = await page.evaluate(() => {
    const panel = document.querySelector('[data-checkin-panel]') as HTMLElement
    const list = panel.querySelector('.checkin-list') as HTMLElement
    const items = [...list.querySelectorAll('.checkin-item')] as HTMLElement[]
    const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length
    const titles = items.map((a) => (a.querySelector('.checkin-name') as HTMLElement).textContent.trim())
    const whens = items.map((a) => (a.querySelector('.checkin-when') as HTMLElement).textContent.trim())
    const toggle = document.querySelector('[data-checkin-toggle]') as HTMLElement
    return {
      open: toggle.getAttribute('aria-expanded'),
      count: items.length,
      cols,
      titles,
      whens,
      panelH: panel.getBoundingClientRect().height,
      cap: getComputedStyle(list).maxHeight,
      overflowY: getComputedStyle(list).overflowY,
      links: items.map((a) => a.getAttribute('href') ?? ''),
    }
  })
  expect(info.open).toBe('true')
  expect(info.count).toBe(7)
  expect(info.cols).toBe(2) // the two-column desktop arrangement
  expect(info.titles.slice(0, 2)).toEqual(['S270 Never A', 'S270 Never B']) // never-checked lead
  expect(info.whens[0]).toContain('Not checked yet')
  expect(info.whens[2]).toContain('Checked ') // the stamped rows follow
  for (const href of info.links) expect(href).toMatch(/^\/project\.html\?id=s270-p\d+$/)
  // compact even expanded: capped + internally scrollable, never a tall block
  expect(info.cap).not.toBe('none')
  expect(info.overflowY).toBe('auto')
  expect(info.panelH).toBeLessThan(420)
})

test('S07-3: Escape closes the panel and restores focus to the toggle', async ({ page }) => {
  await login(page)
  await page.click('[data-checkin-toggle]')
  await page.waitForSelector('[data-checkin-panel]:not([hidden])', { timeout: 5_000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  const state = await page.evaluate(() => ({
    hidden: (document.querySelector('[data-checkin-panel]') as HTMLElement).hidden,
    expanded: document.querySelector('[data-checkin-toggle]')?.getAttribute('aria-expanded'),
    focus: document.activeElement?.className ?? '',
  }))
  expect(state.hidden).toBe(true)
  expect(state.expanded).toBe('false')
  expect(state.focus).toContain('checkin-toggle') // the §4.3 focus-restore law
})

test('S07-4 (S08 re-pin): the stage cards are NEUTRAL surfaces with the .ov-box 1px hairline — six boxes now, the archived drawer last', async ({ page }) => {
  await login(page)
  const boxes = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.stat-carousel .stat-box')] as HTMLElement[]
    return boxes.map((b) => ({ status: b.getAttribute('data-status'), bg: getComputedStyle(b).backgroundColor, border: getComputedStyle(b).borderBottomWidth, shadow: getComputedStyle(b).boxShadow }))
  })
  // S08/F4: SIX boxes — the five active stages + the archived drawer (the true 6th
  // stage value; the fixture seeds no archived project, so the box rides the quiet
  // empty state — the S07-1 pill stays 7: the archived stage never nags).
  expect(boxes.length).toBe(6)
  expect(boxes.map((b) => b.status)).toEqual(['planning', 'queued', 'developing', 'awaiting_dev', 'operational', 'archived'])
  const first = boxes[0].bg
  for (const b of boxes) {
    // S08/F1 (the owner's order — border parity): the exact .ov-box surface — the
    // 1px var(--line) hairline the task category boxes wear, no ring, one neutral
    // recipe for every stage surface (the per-status tints stay retired).
    expect(b.border).toBe('1px')
    expect(b.shadow).toBe('none')
    expect(b.bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(b.bg).toBe(first)
  }
  // S08/F2: the identity-hue bar is gone from the carousel rows — the row is the
  // bold name alone (+ the bug bubble) on every box.
  expect(await page.evaluate(() => document.querySelectorAll('.stat-carousel .spr-bar').length)).toBe(0)
  // The indicator reads the six-box total ("1–3 of 6" at this 3-up viewport).
  await page.waitForTimeout(400)
  const range = await page.evaluate(() => document.querySelector('[data-stat-range]')?.textContent ?? '')
  expect(range).toContain('of 6')
})
