// e2e/m46-calendar-sys.spec.ts — M46 THE CALENDAR SYSTEM ROUND's acceptance
// spec (the web half; the audit docs/audits/2026-12-25-calendar-system-m46-audit.md
// + the spec docs/specs/calendar-system-m46.md, D-232…D-237 — the desktop repo).
// The owner's three calendar-system seeds, probed live on the pinned clock
// (2026-12-23, the M43 convention — Dey 2, 1405; December 2026 is the displayed
// month for every register assertion), fa AND en, ×2 consecutive runs per the
// standing law:
//   J01 the rail mini-calendar's own Jalali/Gregorian switcher (D-232)
//   J02 the sync law — one state, three writers, every surface moves (D-233)
//   J03 the Gregorian holiday register — global + the nation setting (D-234):
//       NO jalali card in the Gregorian grid; Christmas/holiday vs the muted
//       event badge; Australia's register through the Settings row; the
//       jalali register's own regression arm.
// Run: npx playwright test e2e/m46-calendar-sys.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USERS = {
  fa: 'e2e-m46-fa@test.local',
  en: 'e2e-m46-en@test.local',
}
const SHOT_DIR = 'docs/assets/m46'

// The probe's fixed clock: 2026-12-23 (the M43 convention — Dey 2, 1405; the
// jalali register's 25 Rajab lands Dec 22 2026, the owner's own screenshot's
// red badge, and December 2026 carries the whole global + AU register story).
const PINNED = '2026-12-23T10:00:00.000Z'

async function seedUser(email: string, lang: string) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TEST_PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const b64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$100000$${b64(salt)}$${b64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try {
    db.exec(`DELETE FROM users WHERE email = '${email}'`)
  } catch { /* may not exist yet */ }
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${id}', '${email.split('@')[0]}', '${email}', '${hash.replace(/'/g, "''")}', 'owner', '${lang}', '${lang === 'fa' ? 'shamsi' : 'gregorian'}', 'UTC', '${now}', '${now}')`,
  )
  db.close()
  return id
}

test.beforeAll(async () => {
  await seedUser(USERS.fa, 'fa')
  await seedUser(USERS.en, 'en')
  mkdirSync(SHOT_DIR, { recursive: true })
})

async function login(page: Page, email: string) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('hibana-tour-done', '1')
      localStorage.setItem('hibana-ln-done', '1')
    } catch { /* storage blocked */ }
  })
  await page.goto('/login.html')
  await page.fill('[name="login"]', email)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.waitForTimeout(300)
}

/** The rail calendar panel's current shape (title + direction + the chips). */
async function railShape(page: Page) {
  return page.evaluate(() => {
    const title = document.querySelector('.rail-cal-title') as HTMLElement | null
    const grid = document.querySelector('.rail-cal-grid') as HTMLElement | null
    const chips = [...document.querySelectorAll('.rail-cal-sys-btn')] as HTMLElement[]
    return {
      title: title?.textContent?.trim() ?? null,
      gridDir: grid?.getAttribute('dir') ?? null,
      chipCount: chips.length,
      onChip: chips.find((c) => c.classList.contains('on'))?.textContent?.trim() ?? null,
      jalaliPressed: chips.find((c) => c.getAttribute('data-rail-cal-sys') === 'jalali')?.getAttribute('aria-pressed') ?? null,
      gregPressed: chips.find((c) => c.getAttribute('data-rail-cal-sys') === 'gregorian')?.getAttribute('aria-pressed') ?? null,
    }
  })
}

/** The main grid's current shape (title + the active system button). */
async function gridShape(page: Page) {
  return page.evaluate(() => {
    const title = document.getElementById('cal-title') as HTMLElement | null
    const grid = document.getElementById('cal-grid') as HTMLElement | null
    const on = document.querySelector('[data-cal-sys].on') as HTMLElement | null
    return { title: title?.textContent?.trim() ?? null, gridDir: grid?.getAttribute('dir') ?? null, onSys: on?.getAttribute('data-cal-sys') ?? null }
  })
}

/* ── J01: the rail switcher exists and flips the rail itself (D-232) ───────── */
test('J01 (fa→en users): the rail mini-calendar carries its own switcher and flips its own grid', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.fa)
  await page.goto('/app')
  await page.waitForSelector('.rail-btn[data-rail-panel="calendar"]', { timeout: 20_000 })
  await page.click('.rail-btn[data-rail-panel="calendar"]')
  await page.waitForSelector('.rail-cal-day.is-today', { timeout: 20_000 })
  // The fa default: the rail renders the Jalali register with its switcher ON.
  let shape = await railShape(page)
  expect(shape.chipCount).toBe(2)
  expect(shape.title).toBe('دی ۱۴۰۵')
  expect(shape.gridDir).toBe('rtl')
  expect(shape.onChip).toBe('شمسی')
  expect(shape.jalaliPressed).toBe('true')
  expect(shape.gregPressed).toBe('false')
  // The owner's own complaint: flipping the RAIL's own switcher re-renders the
  // rail to the other system in the same beat — the shared state, not the lang.
  await page.click('.rail-cal-sys-btn[data-rail-cal-sys="gregorian"]')
  await page.waitForTimeout(250)
  shape = await railShape(page)
  expect(shape.title).toBe('December 2026')
  expect(shape.gridDir).toBe('ltr')
  expect(shape.onChip).toBe('میلادی')
  expect(shape.jalaliPressed).toBe('false')
  expect(shape.gregPressed).toBe('true')
  await page.screenshot({ path: `${SHOT_DIR}/j01-rail-switcher-fa-gregorian.png`, fullPage: false })
  // The EN user's labels localize the same chips (Jalali/Gregorian).
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.en)
  await page.evaluate(() => { try { localStorage.removeItem('hibana.calSys') } catch { /* blocked */ } })
  await page.goto('/app')
  await page.waitForSelector('.rail-btn[data-rail-panel="calendar"]', { timeout: 20_000 })
  await page.click('.rail-btn[data-rail-panel="calendar"]')
  await page.waitForSelector('.rail-cal-day.is-today', { timeout: 20_000 })
  shape = await railShape(page)
  expect(shape.title).toBe('December 2026') // en → the Gregorian default
  expect(shape.onChip).toBe('Gregorian')
  await page.click('.rail-cal-sys-btn[data-rail-cal-sys="jalali"]')
  await page.waitForTimeout(250)
  shape = await railShape(page)
  expect(shape.title).toBe('دی ۱۴۰۵') // the EN user CAN pin the rail to Jalali
  expect(shape.onChip).toBe('Jalali')
  await page.screenshot({ path: `${SHOT_DIR}/j01-rail-switcher-en-jalali.png`, fullPage: false })
})

/* ── J02: the sync law — one state, every surface moves (D-233) ───────────── */
test('J02 (fa): flipping EITHER switcher moves BOTH the rail and the main grid, and it persists', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.fa)
  await page.evaluate(() => { try { localStorage.removeItem('hibana.calSys') } catch { /* blocked */ } })
  await page.goto('/calendar')
  await page.waitForSelector('#cal-grid .cal-cell', { timeout: 20_000 })
  await page.waitForSelector('.rail-btn[data-rail-panel="calendar"]', { timeout: 20_000 })
  await page.click('.rail-btn[data-rail-panel="calendar"]')
  await page.waitForSelector('.rail-cal-day.is-today', { timeout: 20_000 })
  // The owner's exact report, reversed: the fa default renders both surfaces
  // Jalali… (the rail previously IGNORED the main grid's pin under an EN UI —
  // now one state drives both).
  let grid = await gridShape(page)
  let rail = await railShape(page)
  expect(grid.title).toBe('دی ۱۴۰۵')
  expect(rail.title).toBe('دی ۱۴۰۵')
  // …flipping the RAIL's switcher moves the MAIN grid in the same beat.
  await page.click('.rail-cal-sys-btn[data-rail-cal-sys="gregorian"]')
  await page.waitForTimeout(400)
  grid = await gridShape(page)
  rail = await railShape(page)
  expect(grid.title).toBe('December 2026')
  expect(grid.onSys).toBe('gregorian')
  expect(rail.title).toBe('December 2026')
  expect(rail.onChip).toBe('میلادی')
  await page.screenshot({ path: `${SHOT_DIR}/j02-sync-rail-to-grid.png`, fullPage: false })
  // …and flipping the MAIN grid's switcher moves the RAIL in the same beat.
  await page.click('[data-cal-sys="jalali"]')
  await page.waitForTimeout(400)
  grid = await gridShape(page)
  rail = await railShape(page)
  expect(grid.title).toBe('دی ۱۴۰۵')
  expect(grid.onSys).toBe('jalali')
  expect(rail.title).toBe('دی ۱۴۰۵')
  expect(rail.onChip).toBe('شمسی')
  // The pin persists across a reload (localStorage 'hibana.calSys').
  await page.reload()
  await page.waitForSelector('#cal-grid .cal-cell', { timeout: 20_000 })
  grid = await gridShape(page)
  expect(grid.title).toBe('دی ۱۴۰۵')
  const stored = await page.evaluate(() => localStorage.getItem('hibana.calSys'))
  expect(stored).toBe('jalali')
})

test('J02b (fa): the Settings Calendar row is a real tri-state writer of the same state', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.fa)
  await page.goto('/settings')
  await page.waitForSelector('#settings-prefs select', { timeout: 20_000 })
  const sel = page.locator('#settings-prefs select').nth(1) // Language=0, Calendar=1
  // A fresh fa profile answers the auto default (the key absent).
  let stored = await page.evaluate(() => localStorage.getItem('hibana.calSys'))
  expect(stored).toBeNull()
  await expect(sel).toHaveValue('auto')
  // Pinning gregorian through the Settings row writes the shared key…
  await sel.selectOption('gregorian')
  await page.waitForTimeout(250)
  stored = await page.evaluate(() => localStorage.getItem('hibana.calSys'))
  expect(stored).toBe('gregorian')
  // …and the calendar page follows the pinned state on the next open.
  await page.goto('/calendar')
  await page.waitForSelector('#cal-grid .cal-cell', { timeout: 20_000 })
  const grid = await gridShape(page)
  expect(grid.title).toBe('December 2026')
  expect(grid.onSys).toBe('gregorian')
  // …and 'auto' (follow language) REMOVES the key — the fa profile flips back.
  await page.goto('/settings')
  await page.waitForSelector('#settings-prefs select', { timeout: 20_000 })
  await sel.selectOption('auto')
  await page.waitForTimeout(250)
  stored = await page.evaluate(() => localStorage.getItem('hibana.calSys'))
  expect(stored).toBeNull()
  await page.goto('/calendar')
  await page.waitForSelector('#cal-grid .cal-cell', { timeout: 20_000 })
  const grid2 = await gridShape(page)
  expect(grid2.title).toBe('دی ۱۴۰۵') // fa + auto → Jalali again
})

/* ── J03: the Gregorian holiday register (D-234) ──────────────────────────── */
test('J03 (fa): the Gregorian grid shows the GLOBAL register — NO jalali card, holiday vs event', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.fa)
  await page.evaluate(() => { try { localStorage.setItem('hibana.calSys', 'jalali') } catch { /* blocked */ } })
  await page.goto('/calendar')
  await page.waitForSelector('#cal-grid .cal-cell[data-date]', { timeout: 20_000 })
  // (a) THE JALALI REGRESSION ARM — the jalali register still renders in
  // Jalali mode: 25 Rajab = 2026-12-22 = the owner's screenshot's red badge.
  let cell = await page.evaluate(() => {
    const c = document.querySelector('.cal-cell[data-date="2026-12-22"]') as HTMLElement | null
    return { hol: !!c?.classList.contains('cal-holiday'), badge: c?.querySelector('.cal-hol-badge')?.textContent?.trim() ?? null }
  })
  expect(cell.hol).toBe(true)
  expect(cell.badge).toContain('امام موسی')
  // (b) Flip to Gregorian: the SAME day carries NO card at all — the owner's
  // order («in gregorian calender, dont show jalali events and holidays»).
  await page.click('[data-cal-sys="gregorian"]')
  await page.waitForSelector('.cal-cell[data-date="2026-12-25"]', { timeout: 10_000 })
  cell = await page.evaluate(() => {
    const c = document.querySelector('.cal-cell[data-date="2026-12-22"]') as HTMLElement | null
    return { hol: !!c?.classList.contains('cal-holiday'), ev: !!c?.classList.contains('cal-event'), badge: c?.querySelector('.cal-hol-badge')?.textContent ?? null }
  })
  expect(cell.hol).toBe(false)
  expect(cell.ev).toBe(false)
  expect(cell.badge).toBeNull()
  // (c) The GLOBAL register renders instead — the holidays (Christmas) with
  // the full holiday grammar, the events with the MUTED badge (Christmas Eve,
  // New Year's Eve), in the fa UI's own language (the names ride the module).
  const cards = await page.evaluate(() => {
    const at = (iso: string) => {
      const c = document.querySelector(`.cal-cell[data-date="${iso}"]`) as HTMLElement | null
      return {
        hol: !!c?.classList.contains('cal-holiday'),
        ev: !!c?.classList.contains('cal-event'),
        badge: c?.querySelector('.cal-hol-badge')?.textContent?.trim() ?? null,
        off: c?.querySelector('.cal-hol-off')?.textContent?.trim() ?? null,
      }
    }
    return { d24: at('2026-12-24'), d25: at('2026-12-25'), d31: at('2026-12-31'), d14: at('2026-02-14') }
  })
  expect(cards.d24.ev).toBe(true)
  expect(cards.d24.badge).toBe('آستانهٔ کریسمس') // an EVENT: muted, no holiday grammar
  expect(cards.d24.hol).toBe(false)
  expect(cards.d24.off).toBeNull()
  expect(cards.d25.hol).toBe(true)
  expect(cards.d25.badge).toBe('کریسمس') // a HOLIDAY: the full grammar
  expect(cards.d25.off).toBe('تعطیل رسمی') // the weekday official-holiday label
  expect(cards.d31.ev).toBe(true)
  expect(cards.d31.badge).toBe('شب سال نو میلادی')
  expect(cards.d14).toMatchObject({ hol: false, ev: false, badge: null }) // February is one nav away
  // (d) The legend decodes both card types (the Event item joined Holiday).
  const legend = await page.evaluate(() => [...document.querySelectorAll('.cal-legend-item')].map((i) => i.textContent?.trim() ?? ''))
  expect(legend.some((l) => l.includes('مناسبت'))).toBe(true)
  expect(legend.some((l) => l.includes('تعطیل رسمی'))).toBe(true)
  await page.screenshot({ path: `${SHOT_DIR}/j03-gregorian-global-fa.png`, fullPage: false })
})

test('J03b (fa): the Settings nation row — Australia’s register joins the Gregorian view', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.fa)
  await page.evaluate(() => { try { localStorage.setItem('hibana.calSys', 'gregorian') } catch { /* blocked */ } })
  await page.goto('/settings')
  await page.waitForSelector('#settings-prefs select', { timeout: 20_000 })
  const countrySel = page.locator('#settings-prefs select').nth(2) // Language, Calendar, Holidays
  await expect(countrySel).toHaveValue('global')
  // The owner's own pick: Australia («it's a personal matter for me»).
  await countrySel.selectOption('AU')
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => localStorage.getItem('hibana.calHolCountry'))).toBe('AU')
  // December 2026 through the AU register: Boxing Day + its substitute
  // Monday (Dec 28 2026 — the RBA's own table), Christmas stays.
  await page.goto('/calendar')
  await page.waitForSelector('.cal-cell[data-date="2026-12-25"]', { timeout: 20_000 })
  const dec = await page.evaluate(() => {
    const at = (iso: string) => {
      const c = document.querySelector(`.cal-cell[data-date="${iso}"]`) as HTMLElement | null
      return { hol: !!c?.classList.contains('cal-holiday'), badge: c?.querySelector('.cal-hol-badge')?.textContent?.trim() ?? null }
    }
    return { d25: at('2026-12-25'), d26: at('2026-12-26'), d28: at('2026-12-28') }
  })
  expect(dec.d25.badge).toBe('کریسمس')
  expect(dec.d26.hol).toBe(true)
  expect(dec.d26.badge).toBe('باکسینگ دی')
  expect(dec.d28.hol).toBe(true)
  expect(dec.d28.badge).toBe('باکسینگ دی (تعطیل جبرانی)')
  await page.screenshot({ path: `${SHOT_DIR}/j03b-gregorian-australia-fa.png`, fullPage: false })
  // January 2027 + AU: Australia Day lands on Jan 26 (a Tuesday, no substitute).
  await page.click('#cal-next')
  await page.waitForSelector('.cal-cell[data-date="2027-01-26"]', { timeout: 10_000 })
  const jan = await page.evaluate(() => {
    const c = document.querySelector('.cal-cell[data-date="2027-01-26"]') as HTMLElement | null
    return { hol: !!c?.classList.contains('cal-holiday'), badge: c?.querySelector('.cal-hol-badge')?.textContent?.trim() ?? null }
  })
  expect(jan.hol).toBe(true)
  expect(jan.badge).toBe('روز استرالیا')
  await page.screenshot({ path: `${SHOT_DIR}/j03b-australia-day-jan2027-fa.png`, fullPage: false })
})

test('J03c (en): the EN register + the jalali-free December in the EN UI', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PINNED))
  await login(page, USERS.en)
  await page.evaluate(() => { try { localStorage.setItem('hibana.calSys', 'gregorian') } catch { /* blocked */ } })
  await page.goto('/calendar')
  await page.waitForSelector('.cal-cell[data-date="2026-12-25"]', { timeout: 20_000 })
  const dec = await page.evaluate(() => {
    const at = (iso: string) => {
      const c = document.querySelector(`.cal-cell[data-date="${iso}"]`) as HTMLElement | null
      return { hol: !!c?.classList.contains('cal-holiday'), ev: !!c?.classList.contains('cal-event'), badge: c?.querySelector('.cal-hol-badge')?.textContent?.trim() ?? null, off: c?.querySelector('.cal-hol-off')?.textContent?.trim() ?? null }
    }
    return { d22: at('2026-12-22'), d24: at('2026-12-24'), d25: at('2026-12-25') }
  })
  expect(dec.d22.badge).toBeNull() // the jalali register never renders here
  expect(dec.d24.badge).toBe('Christmas Eve')
  expect(dec.d24.off).toBeNull() // events carry no official-holiday label
  expect(dec.d25.badge).toBe('Christmas Day')
  expect(dec.d25.off).toBe('Public Holiday')
  await page.screenshot({ path: `${SHOT_DIR}/j03c-gregorian-global-en.png`, fullPage: false })
})
