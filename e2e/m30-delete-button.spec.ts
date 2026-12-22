// e2e/m30-delete-button.spec.ts — M30/S2 (the owner's M28 polish round, item 8):
// THE DELETE-BUTTON VISUAL REGRESSION — every danger TEXT button must cover its
// label. The root cause: base.css's 1.75rem (28px) icon-square rule clipped any
// text-carrying `ghost danger` button to a circle the label overflowed ("DELETE"
// read as "DEL…", "حذف" vanished). The fix: the shared confirm's OK + the smFoot
// pair + the settings pair carry .small (the auto-width exclusion), with the
// base.css + devboard.css belts behind them.
//
// This spec MEASURES the real rendered geometry on the two named surfaces, in
// BOTH languages (the "حذف" case the CSS comment itself names), at desktop AND
// mobile widths: the button's box must be ≥ its text's rendered width, and the
// computed inline-size must be auto (never the 28px square).
//
// Run: npx playwright test e2e/m30-delete-button.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const EN_EMAIL = 'e2e-m30-en@test.local'
const FA_EMAIL = 'e2e-m30-fa@test.local'
const TEST_PASS = 'e2e-password-123'

async function seedUser(email: string, lang: 'en' | 'fa') {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  const ITERATIONS = 100_000
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TEST_PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256)
  const toB64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$${ITERATIONS}$${toB64(salt)}$${toB64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try { db.exec(`DELETE FROM users WHERE email = '${email}'`) } catch { /* may not exist yet */ }
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${id}', '${lang === 'fa' ? 'e2e-m30-fa' : 'e2e-m30-en'}', '${email}', '${hash.replace(/'/g, "''")}', 'owner', '${lang}', 'gregorian', 'UTC', '${now}', '${now}')`,
  )
  db.close()
}

test.beforeAll(async () => {
  await seedUser(EN_EMAIL, 'en')
  await seedUser(FA_EMAIL, 'fa')
})

async function login(page: Page, email: string) {
  await page.goto('/login.html')
  await page.fill('[name="login"]', email)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.waitForLoadState('load').catch(() => {})
}

/** Measure a danger button: its box width vs its text's rendered width. */
async function measure(page: Page, selector: string): Promise<{ bw: number; tw: number; cls: string; inlineSize: string }> {
  return await page.evaluate((sel) => {
    const btn = document.querySelector(sel) as HTMLElement | null
    if (!btn) throw new Error(`missing ${sel}`)
    const bw = btn.getBoundingClientRect().width
    const range = document.createRange()
    range.selectNodeContents(btn)
    const tw = range.getBoundingClientRect().width
    return { bw, tw, cls: btn.className, inlineSize: getComputedStyle(btn).inlineSize }
  }, selector)
}

/** The measured assertion: the button covers its text + it is NOT the 28px square. */
function assertCovers(m: { bw: number; tw: number; cls: string; inlineSize: string }, where: string) {
  expect(m.cls, `${where}: the exclusion class rides the class set`).toMatch(/small|btn/)
  // the square rule was inline-size: 1.75rem = 28px; a computed width ≥ 40 AND ≥ the
  // text width is the auto-width padded shape (the used-value probe: getComputedStyle
  // resolves width:auto to the used px, so 'auto' itself is not observable here)
  expect(m.bw, `${where}: the button box (${m.bw}px) must cover its text (${m.tw}px)`).toBeGreaterThanOrEqual(m.tw)
  expect(m.bw, `${where}: past the 28px square, at least the 40px touch floor`).toBeGreaterThanOrEqual(40)
  expect(Number.isNaN(m.bw), `${where}: width must be a real measurement`).toBe(false)
}

/** Open the shared danger confirm (a used label's delete) and measure its OK button. */
async function openConfirmAndMeasure(page: Page, pid: string) {
  await page.goto(`/board.html?project=${pid}`)
  await expect(page.locator('.pd-task-wrap').first()).toBeVisible({ timeout: 10_000 })
  await page.click('#db-labels-btn')
  const labels = page.locator('.db-modal:not([hidden])')
  await expect(labels).toBeVisible({ timeout: 5_000 })
  await labels.locator('[data-lbl-del]').first().click()
  const overlay = page.locator('.hib-confirm-overlay')
  await expect(overlay).toBeVisible({ timeout: 5_000 })
  const ok = await measure(page, '.hib-confirm-overlay [data-hib-confirm="ok"]')
  const label = await page.evaluate(() => document.querySelector('.hib-confirm-overlay [data-hib-confirm="ok"]')?.textContent?.trim() ?? '')
  await overlay.locator('[data-hib-confirm="x"]').click() // cancel — nothing is deleted
  await expect(overlay).toHaveCount(0)
  return { m: ok, label }
}

/** Open the smFoot danger confirm (the draft sprint's delete modal) and measure. */
async function openSmFootAndMeasure(page: Page, pid: string) {
  await page.goto(`/sprint.html?project=${pid}`)
  await expect(page.locator('#sp-wrap')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('#sp-loading')).toBeHidden()
  await expect(page.locator('[data-sp-draft-card]')).toBeVisible({ timeout: 10_000 })
  await page.click('[data-sp-draft-del]')
  const modal = page.locator('.db-sprintmod-card')
  await expect(modal).toBeVisible({ timeout: 5_000 })
  const m = await measure(page, '.db-sprintmod-card [data-sm-del]')
  const label = await page.evaluate(() => document.querySelector('.db-sprintmod-card [data-sm-del]')?.textContent?.trim() ?? '')
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
  return { m, label }
}

async function seedLabeledProject(page: Page): Promise<string> {
  return await page.evaluate(async () => {
    const res = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: `e2e m30 ${Date.now()}`, status: 'developing' }) })
    const pid = ((await res.json()) as { id: string }).id
    await fetch(`/api/projects/${pid}/devtasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'm30 covered', status: 'idea', priority: 'medium', tags: ['Guarded'] }) })
    await fetch(`/api/projects/${pid}/sprints`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'm30 sprint' }) })
    return pid
  })
}

test('M30 item 8: the shared confirm\'s DELETE covers its text — EN desktop + mobile', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Desktop Chromium only')
  await login(page, EN_EMAIL)
  const pid = await seedLabeledProject(page)
  const { m, label } = await openConfirmAndMeasure(page, pid)
  expect(label).toBe('Delete')
  assertCovers(m, 'EN desktop confirm')

  await page.setViewportSize({ width: 390, height: 844 })
  const { m: mm } = await openConfirmAndMeasure(page, pid)
  assertCovers(mm, 'EN mobile confirm')
})

test('M30 item 8: the shared confirm\'s پاک کردن covers its text — FA desktop + mobile (RTL)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Desktop Chromium only')
  await login(page, FA_EMAIL)
  const pid = await seedLabeledProject(page)
  const { m, label } = await openConfirmAndMeasure(page, pid)
  // M41/F04 (D-198): the confirm-modal delete button in fa reads «پاک کردن» —
  // common.delete's «حذف» keeps its own sites elsewhere. The pin moves WITH the
  // intent (the ladder discipline).
  expect(label).toBe('پاک کردن')
  assertCovers(m, 'FA desktop confirm')

  await page.setViewportSize({ width: 390, height: 844 })
  const { m: mm } = await openConfirmAndMeasure(page, pid)
  assertCovers(mm, 'FA mobile confirm')
})

test('M30 item 8: the smFoot pair\'s Delete Sprint covers its text — EN + FA, desktop + mobile', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Desktop Chromium only')
  await login(page, EN_EMAIL)
  const pidEn = await seedLabeledProject(page)
  const en = await openSmFootAndMeasure(page, pidEn)
  expect(en.label).toBe('Delete Sprint')
  assertCovers(en.m, 'EN desktop smFoot')

  await page.setViewportSize({ width: 390, height: 844 })
  const enM = await openSmFootAndMeasure(page, pidEn)
  assertCovers(enM.m, 'EN mobile smFoot')

  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, FA_EMAIL)
  const pidFa = await seedLabeledProject(page)
  const fa = await openSmFootAndMeasure(page, pidFa)
  expect(fa.label).toBe('حذف اسپرینت')
  assertCovers(fa.m, 'FA desktop smFoot')

  await page.setViewportSize({ width: 390, height: 844 })
  const faM = await openSmFootAndMeasure(page, pidFa)
  assertCovers(faM.m, 'FA mobile smFoot')
})

test('M30 item 8: the settings page\'s Remove-avatar text pair carries the excluded shape (the sweep\'s static-HTML arm)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Desktop Chromium only')
  await login(page, EN_EMAIL)
  await page.goto('/settings.html')
  const cls = await page.evaluate(() => document.querySelector('button[x-show="pic"]')?.className ?? '')
  expect(cls).toContain('small') // the text-carrying danger ghost carries the exclusion
  expect(cls).toContain('ghost')
  expect(cls).toContain('danger')
})
