// e2e/m44-five-seed.spec.ts — M44 THE FIVE-SEED ACCEPTANCE ORDER (the owner's
// v0.4.1.88 feedback, one spec per seed):
//   I01 the note item menu (right-click + the card's own ⋯: rename / remove)
//   I02 the access-token delete register (a trash icon on every active token)
//   I03 the calendar board layer (container bg + equal boxes + wrapped text + muted passed days)
//   I04 the language register (FA chrome total + EN chrome total)
//   I05 the account column (stacked labels, one width)
// Run: npx playwright test e2e/m44-five-seed.spec.ts
import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_EMAIL = 'e2e-m44acc@test.local'
const TEST_PASS = 'e2e-password-123'

test.beforeAll(async () => {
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
  try { db.exec(`DELETE FROM users WHERE email = '${TEST_EMAIL}'`) } catch { /* ok */ }
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${id}', 'e2e-m44acc', '${TEST_EMAIL}', '${hash.replace(/'/g, "''")}', 'owner', 'fa', 'shamsi', 'UTC', '${now}', '${now}')`,
  )
  db.close()
})

async function login(page: Page) {
  await page.goto('/login.html')
  await page.fill('[name="login"]', TEST_EMAIL)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.evaluate(() => window.hibanaI18n?.ready).catch(() => {})
  await page.waitForTimeout(500)
}

/* ── I03: the calendar board layer ───────────────────────────────────────── */
test('I03 calendar: container bg + equal boxes + muted passed days (fa)', async ({ page }) => {
  await login(page)
  await page.goto('/calendar')
  await page.waitForSelector('.cal-cell[data-date]')
  await page.waitForTimeout(800)
  const cal = await page.evaluate(() => {
    const board = document.querySelector('.cal-board') as HTMLElement | null
    const cs = getComputedStyle(board!)
    const cells = Array.from(document.querySelectorAll('.cal-cell'))
    const widths = new Set<number>(), heights = new Set<number>()
    cells.forEach((c) => { const r = c.getBoundingClientRect(); widths.add(Math.round(r.width)); heights.add(Math.round(r.height)) })
    const other = document.querySelectorAll('.cal-cell.other-month')
    const badge = document.querySelector('.cal-hol-badge')
    return {
      board: !!board,
      boardBg: cs.backgroundColor,
      boardBorder: `${cs.borderTopWidth} ${cs.borderTopColor}`,
      cellCount: cells.length,
      widths: [...widths], heights: [...heights],
      otherCount: other.length,
      otherPast: document.querySelectorAll('.cal-cell.other-month.is-past').length,
      otherBorder: other.length ? getComputedStyle(other[0]).borderTopWidth : '0',
      otherBgAlpha: other.length ? getComputedStyle(other[0]).backgroundColor : '',
      badgeWrap: badge ? getComputedStyle(badge).whiteSpace : '',
      badgeClamp: badge ? getComputedStyle(badge as HTMLElement).webkitLineClamp : '',
      todayNum: document.querySelector('.cal-cell.today .cal-day-num')?.textContent,
    }
  })
  // the container layer (the owner's "container bg, so it has layering")
  expect(cal.board).toBe(true)
  expect(cal.boardBg).not.toBe('rgba(0, 0, 0, 0)')
  expect(cal.boardBorder).toMatch(/1px/)
  // all boxes one size (the owner's "all boxes of calender must have same size")
  expect(cal.cellCount).toBeGreaterThanOrEqual(35)
  expect(cal.widths).toHaveLength(1)
  expect(cal.heights).toHaveLength(1)
  // the passed days (the leading 28/29/30): muted box + border, is-past marked
  expect(cal.otherPast).toBe(cal.otherCount)
  expect(cal.otherPast).toBeGreaterThan(0)
  expect(cal.otherBorder).toBe('1px')
  // the text wraps instead of resizing the box
  expect(cal.badgeWrap).toBe('normal')
  expect(cal.badgeClamp).toBe('3')
  // the shamsi today still renders Persian digits (H06's law stands)
  expect(cal.todayNum).toMatch(/[۰-۹]/)
})

/* ── I05: the account column ─────────────────────────────────────────────── */
test('I05 settings account: stacked labels, one aligned column (fa)', async ({ page }) => {
  await login(page)
  await page.goto('/settings')
  await page.waitForTimeout(1500)
  const fields = await page.evaluate(() => {
    const sec = document.querySelector('#settings-account')!
    return Array.from(sec.querySelectorAll('label'))
      .filter((l) => l.querySelector('input'))
      .map((l) => {
        const r = (l.querySelector('input') as HTMLElement).getBoundingClientRect()
        return { display: getComputedStyle(l).display, x: Math.round(r.x), w: Math.round(r.width) }
      })
  })
  expect(fields.length).toBeGreaterThanOrEqual(4)
  for (const f of fields) expect(f.display).toBe('grid')
  const xs = new Set(fields.map((f) => f.x))
  const ws = new Set(fields.map((f) => f.w))
  expect(xs.size).toBe(1) // one shared column edge
  expect(ws.size).toBe(1) // one shared width
})

/* ── I01: the note item menu ─────────────────────────────────────────────── */
test('I01 notes: card ⋯ + right-click menu + rename + remove (fa)', async ({ page }) => {
  await login(page)
  const note = await page.evaluate(async () => {
    const r = await fetch('/api/vault/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'M44 accept note', content: 'x' }) })
    return (await r.json()).note
  })
  await page.goto('/notes')
  await page.waitForSelector(`[data-vault-card="${note.id}"]`)
  const card = page.locator(`[data-vault-card="${note.id}"]`)
  // the card's own ⋯ (the delete path never depends on the mouse button)
  await card.locator('[data-vault-card-kebab]').click()
  await page.waitForSelector('.vault-pop')
  const kebabItems = await page.evaluate(() => Array.from(document.querySelectorAll('.vault-pop-item span')).map((x) => x.textContent))
  expect(kebabItems).toContain('انتقال به زباله') // Move to Trash — the remove arm
  expect(kebabItems).toContain('تغییر نام…') // Rename…
  // right-click opens the same grammar at the cursor
  await page.keyboard.press('Escape')
  await page.click(`[data-vault-card="${note.id}"]`, { button: 'right' })
  await page.waitForSelector('.vault-pop')
  const ctxItems = await page.evaluate(() => Array.from(document.querySelectorAll('.vault-pop-item span')).map((x) => x.textContent))
  expect(ctxItems).toEqual(kebabItems)
  // rename in place (the sidebar rename the owner ordered)
  await page.click('.vault-pop-item:has-text("تغییر نام")')
  await page.waitForTimeout(300)
  const box = await page.evaluate(() => {
    const b = document.querySelector('[data-vault-newfolder]') as HTMLElement | null
    const i = document.querySelector('[data-vault-newfolder-input]') as HTMLInputElement | null
    return { open: b ? !b.hidden : false, noteRename: b?.dataset.noteRename, value: i?.value }
  })
  expect(box.open).toBe(true)
  expect(box.noteRename).toBe(note.id)
  expect(box.value).toBe('M44 accept note')
  await page.evaluate(() => { (document.querySelector('[data-vault-newfolder-input]') as HTMLInputElement).value = 'M44 renamed' })
  await page.evaluate(() => (document.querySelector('[data-vault-newfolder-ok]') as HTMLElement).click())
  await page.waitForTimeout(900)
  const title = await page.evaluate(async (id) => (await (await fetch('/api/vault/notes/' + id)).json()).note?.title, note.id)
  expect(title).toBe('M44 renamed')
  // remove via the right-click menu
  await page.click(`[data-vault-card="${note.id}"]`, { button: 'right' })
  await page.waitForSelector('.vault-pop')
  await page.click('.vault-pop-item:has-text("زباله")')
  await page.waitForTimeout(900)
  const after = await page.evaluate(async (id) => (await (await fetch('/api/vault/notes/' + id)).json()).note?.deleted_at, note.id)
  expect(after).toBeTruthy()
  await page.evaluate(async (id) => { await fetch('/api/vault/notes/' + id + '/purge', { method: 'POST' }) }, note.id)
})

/* ── I02: the token delete register ──────────────────────────────────────── */
test('I02 settings mcp: every token row carries its delete icon (fa)', async ({ page }) => {
  await login(page)
  const setup = await page.evaluate(async () => {
    const mk = await fetch('/api/mcp-settings/grants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'm44 accept agent', verbs: { projects: { read: true } }, areas: {}, scope: 'all', expiryDays: 90 }) })
    const g = await mk.json()
    await fetch('/api/mcp-settings/grants/' + g.id + '/tokens', { method: 'POST' })
    return g.id as string
  })
  await page.goto('/settings')
  await page.waitForTimeout(1500)
  await page.evaluate(() => { (document.querySelector('[data-settings-tab="ai"]') || document.querySelector('[data-settings-tab="mcp"]'))?.click() })
  await page.waitForTimeout(1800)
  const rows = await page.evaluate((gid) => {
    const item = Array.from(document.querySelectorAll('.mcp-item')).find((el) => el.textContent?.includes('m44 accept agent'))
    if (!item) return { found: false as const }
    return {
      found: true as const,
      tokens: Array.from(item.querySelectorAll('.mcp-token')).map((t) => ({
        masked: t.querySelector('.mcp-token-secret')?.textContent || '',
        deleteVisible: (() => { const b = t.querySelector('.mcp-token-delete'); return b ? getComputedStyle(b).display !== 'none' : false })(),
        deleteTitle: t.querySelector('.mcp-token-delete')?.getAttribute('title') || '',
      })),
    }
  }, setup)
  expect(rows.found).toBe(true)
  expect(rows.tokens!.length).toBeGreaterThan(0)
  for (const t of rows.tokens!) {
    expect(t.masked).toMatch(/^hib_.+…/) // the masked secret shape
    expect(t.deleteVisible).toBe(true) // the owner's delete icon on every active token
    expect(t.deleteTitle).toBe('حذف این توکن') // localized (the I04 law)
  }
  // the delete flow: confirm → the row flips to its revoked state
  page.once('dialog', (d) => d.accept())
  await page.click('.mcp-item:has-text("m44 accept agent") .mcp-token-delete')
  await page.waitForTimeout(1800)
  const after = await page.evaluate((gid) => {
    const item = Array.from(document.querySelectorAll('.mcp-item')).find((el) => el.textContent?.includes('m44 accept agent'))
    return Array.from(item?.querySelectorAll('.mcp-token') || []).map((t) => ({
      revoked: t.classList.contains('is-revoked'),
      deleteVisible: (() => { const b = t.querySelector('.mcp-token-delete'); return b ? getComputedStyle(b).display !== 'none' : false })(),
    }))
  }, setup)
  expect(after.length).toBeGreaterThan(0)
  expect(after[0].revoked).toBe(true)
  expect(after[0].deleteVisible).toBe(false)
  await page.evaluate(async (gid) => { await fetch('/api/mcp-settings/grants/' + gid + '/revoke', { method: 'POST' }) }, setup)
})

/* ── I04: the language register ──────────────────────────────────────────── */
test('I04 fa: the chrome speaks Farsi on every swept surface (fa)', async ({ page }) => {
  await login(page)
  // calendar chrome (the owner's screenshot family)
  await page.goto('/calendar')
  await page.waitForTimeout(1500)
  const cal = await page.evaluate(() => ({
    today: document.querySelector('#cal-today')?.textContent?.trim(),
    nextWeek: document.querySelector('#cal-next-week')?.textContent?.trim(),
    jalali: document.querySelector('[data-cal-sys="jalali"]')?.textContent?.trim(),
    legendHint: document.querySelector('.cal-legend-hint')?.textContent?.trim(),
    legend: document.querySelector('.cal-legend-item [data-i18n="calendar.project"]')?.textContent?.trim(),
  }))
  expect(cal.today).toBe('امروز')
  expect(cal.nextWeek).toBe('هفته بعد')
  expect(cal.jalali).toBe('شمسی')
  expect(cal.legend).toBe('پروژه')
  expect(cal.legendHint).toContain('بکش')

  // the sadhana static chrome (the sweep's biggest family)
  await page.goto('/sadhana')
  await page.waitForTimeout(2200)
  const sad = await page.evaluate(() => {
    const g = (id: string) => document.getElementById(id)?.textContent?.trim()
    return { mTitle: g('mTitle'), mSubmit: g('mSubmit'), archTitle: g('archTitle'), dlTabFuz: g('dlTabFuz'), qeSwatchLbl: g('qeSwatchLbl'), undo: g('undoBtn') }
  })
  expect(sad.mTitle).toBe('افزودن سریع وظیفه')
  expect(sad.mSubmit).toBe('افزودن وظیفه')
  expect(sad.archTitle).toBe('🗄️ آرشیو')
  expect(sad.dlTabFuz).toBe('انتخاب سریع')
  expect(sad.qeSwatchLbl).toBe('رنگ پاستلی')
  expect(sad.undo).toBe('↩ بازگردانی')

  // the FAB aria-labels + the projects toolbar aria-labels localize
  await page.goto('/projects')
  await page.waitForTimeout(1800)
  const prj = await page.evaluate(() => {
    const fab = (document.querySelector('[data-fab-toggle]') as HTMLElement)?.getAttribute('aria-label')
    const view = (document.querySelector('.view-select') as HTMLElement)?.getAttribute('aria-label')
    const search = (document.querySelector('input[name="q"]') as HTMLElement)?.getAttribute('aria-label')
    return { fab, view, search }
  })
  expect(prj.fab).toBe('جدید')
  expect(prj.view).toBe('نما')
  expect(prj.search).toBe('جست‌وجو')

  // the clients hint lost its dev reference
  await page.goto('/clients')
  await page.waitForTimeout(1500)
  const clients = await page.evaluate(() => document.querySelector('[data-i18n="clients.hint"]')?.textContent || '')
  expect(clients).not.toContain('spec')

  // the settings account card stays Farsi (the lazy dict + its retry hold)
  await page.goto('/settings')
  await page.waitForTimeout(1500)
  const st = await page.evaluate(() => ({
    h3: document.querySelector('#settings-account h3')?.textContent?.trim(),
    email: document.querySelector('#settings-account [data-i18n="settings.account.email"]')?.textContent?.trim(),
  }))
  expect(st.h3).toBe('حساب کاربری')
  expect(st.email).toBe('ایمیل')
})

test('I04 en: the chrome stays English (en)', async ({ page }) => {
  // flip the sweep user to EN
  await page.evaluate(() => {}) // noop — login as the FA user then switch via the API
  await page.goto('/login.html')
  await page.fill('[name="login"]', TEST_EMAIL)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app')
  await page.evaluate(async () => { await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'en' }) }) })
  await page.goto('/calendar')
  await page.waitForTimeout(1800)
  const cal = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    today: document.querySelector('#cal-today')?.textContent?.trim(),
    legend: document.querySelector('.cal-legend-item [data-i18n="calendar.project"]')?.textContent?.trim(),
  }))
  expect(cal.lang).toBe('en')
  expect(cal.today).toBe('Today')
  expect(cal.legend).toBe('Project')
  // restore FA for the account (leave the fixture as found)
  await page.evaluate(async () => { await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'fa' }) }) })
})
