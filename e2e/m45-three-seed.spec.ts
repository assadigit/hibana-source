// e2e/m45-three-seed.spec.ts — M45 THE THREE-SEED REFINEMENT ORDER (the owner's
// v0.4.1.89 feedback, one arm per seed):
//   A01 the compact sticky's Move-to… menu lifts past the sidebar (D-226)
//   B01 the grant Delete button — visible on EVERY status, deletes for real (D-227)
//   C01 the calendar refinement — layered board, integrated switcher, flat dots,
//       the weekday official-holiday label (D-228)
// Run: npx playwright test e2e/m45-three-seed.spec.ts
import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_EMAIL = 'e2e-m45acc@test.local'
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
     VALUES ('${id}', 'e2e-m45acc', '${TEST_EMAIL}', '${hash.replace(/'/g, "''")}', 'owner', 'fa', 'shamsi', 'UTC', '${now}', '${now}')`,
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

/* ── A01: the Move-to… menu lift (D-226) ─────────────────────────────────── */
test('A01 dashboard: the Move-to… pop lifts to <body> — never clipped, Escape docks it back', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await login(page)
  // five sticky notes so the LAST card sits deep in the column (the collision case)
  for (let i = 0; i < 5; i++) {
    await page.evaluate(async (n) => {
      await fetch('/api/notes?mode=note', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'note', content: `lift probe note ${n}` }) })
    }, i)
  }
  await page.goto('/app')
  await page.waitForSelector('.note-card-dash')
  const lastCard = page.locator('.note-card-dash').last()
  await lastCard.scrollIntoViewIfNeeded()
  await lastCard.locator('.dash-note-move summary').click()
  await page.waitForTimeout(300)
  const lift = await page.evaluate(() => {
    const pop = document.querySelector('body > .dash-note-move-pop')
    if (!pop) return { lifted: false as const }
    const r = pop.getBoundingClientRect()
    const cs = getComputedStyle(pop)
    return {
      lifted: true as const,
      fixed: cs.position === 'fixed',
      inViewport: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight,
      items: [...pop.querySelectorAll('button span')].map((s) => s.textContent),
      zAboveSidebar: Number(cs.zIndex) >= 30,
    }
  })
  expect(lift.lifted).toBe(true)
  expect(lift.fixed).toBe(true)
  expect(lift.inViewport).toBe(true)
  expect(lift.items).toEqual(['ایده', 'کار', 'یادداشت پروژه'])
  // the S180 keyboard roving reads the FLOATING seat — ArrowDown lands on the first option
  await page.keyboard.press('ArrowDown')
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() || '')
  expect(focused).toBe('ایده')
  // Escape folds the details AND docks the pop back inside it
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  const docked = await page.evaluate(() => !document.querySelector('body > .dash-note-move-pop') && !document.querySelector('details.dash-note-move[open]'))
  expect(docked).toBe(true)
})

/* ── B01: the grant Delete button (D-227) ────────────────────────────────── */
test('B01 settings mcp: Delete rides EVERY status (next to Edit access + Test) and really removes the grant', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await login(page)
  // three grants: one active, one expired (direct DB stamp), one revoked
  const ids = await page.evaluate(async () => {
    const mk = async (name: string) => {
      const r = await fetch('/api/mcp-settings/grants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, preset: 'readonly', scope: 'all', approval: 'direct', expiryDays: 0 }) })
      return ((await r.json()) as { id: string }).id
    }
    const a = await mk('m45 active check')
    const e = await mk('m45 expired check')
    const v = await mk('m45 revoked check')
    await fetch(`/api/mcp-settings/grants/${v}/revoke`, { method: 'POST' })
    await fetch(`/api/mcp-settings/grants/${a}/tokens`, { method: 'POST' })
    return { a, e, v }
  })
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  db.prepare('UPDATE mcp_grants SET expires_at = ? WHERE id = ?').run('2026-12-01T02:14:00.000Z', ids.e)
  db.close()

  await page.goto('/settings')
  await page.waitForSelector('.mcp-item')
  const cards = await page.evaluate(() => {
    return [...document.querySelectorAll('.mcp-item')].map((card) => {
      const acts = [...card.querySelectorAll('.mcp-item-actions button')].filter((x) => getComputedStyle(x).display !== 'none')
      return {
        name: card.querySelector('.mcp-item-name')?.textContent || '',
        delete: acts.some((x) => x.getAttribute('data-i18n') === 'mcp.delete'),
        order: acts.map((x) => x.getAttribute('data-i18n')).filter(Boolean),
      }
    })
  })
  const mine = cards.filter((c) => c.name.startsWith('m45 '))
  expect(mine.length).toBe(3)
  for (const c of mine) {
    // the owner's order: "completely visible (next to edit access and test)" — on
    // EVERY status, expired and revoked cards included (revoke only ever showed on
    // active ones — those cards had no way out of the list).
    expect(c.delete).toBe(true)
    expect(c.order.indexOf('mcp.delete')).toBe(c.order.indexOf('mcp.test') + 1)
  }
  // the delete round-trip: the REVOKED card leaves the list, its token rows with it
  const revokedCard = page.locator('.mcp-item', { hasText: 'm45 revoked check' })
  await revokedCard.locator('button[data-i18n="mcp.delete"]').click()
  await page.waitForTimeout(600)
  const gone = await page.evaluate(() => ![...document.querySelectorAll('.mcp-item-name')].some((n) => (n.textContent || '').includes('m5 revoked check') || (n.textContent || '').includes('m45 revoked check')))
  expect(gone).toBe(true)
  // the grant's token rows are gone too (the cascade deleted them with the grant)
  const toks = await page.evaluate(async (gid) => {
    const r = await fetch(`/api/mcp-settings/grants/${gid}/tokens`)
    const b = (await r.json()) as { tokens?: unknown[] }
    return { status: r.status, n: b.tokens?.length ?? -1 }
  }, ids.v)
  expect(toks.n).toBe(0)
})

/* ── C01: the calendar refinement (D-228) ────────────────────────────────── */
test('C01 calendar: the weekday official-holiday label + the flat dots + the integrated switcher (fa)', async ({ page }) => {
  await login(page)
  // deep-link into دی ۱۴۰۵ — its 1st (Dec 22 2026, a Tuesday) is a real weekday
  // holiday («شهادت امام موسی کاظم»), so the §6 label renders on a WEEKDAY and
  // never on the striped Fridays (the brief's own weekend exception).
  await page.goto('/calendar?date=2026-12-22')
  await page.waitForSelector('.cal-cell[data-date]')
  await page.waitForTimeout(800)
  const cal = await page.evaluate(() => {
    const day1 = document.querySelector('.cal-cell[data-date="2026-12-22"]')
    const dot = document.querySelector('.cal-dot')
    const sysBtns = [...document.querySelectorAll('.cal-sys button')]
    const on = sysBtns.find((x) => x.classList.contains('on'))
    const off = sysBtns.find((x) => !x.classList.contains('on'))
    // a Friday in the same month (2026-12-25) — weekend: NO off-label
    const friday = document.querySelector('.cal-cell[data-date="2026-12-25"]')
    const cells = [...document.querySelectorAll('.cal-cell')]
    const widths = new Set<number>(), heights = new Set<number>()
    cells.forEach((c) => { const r = c.getBoundingClientRect(); widths.add(Math.round(r.width)); heights.add(Math.round(r.height)) })
    return {
      title: document.getElementById('cal-title')?.textContent,
      day1Off: day1?.querySelector('.cal-hol-off')?.textContent?.trim() || null,
      day1Badge: day1?.querySelector('.cal-hol-badge')?.textContent?.trim() || null,
      day1IsHoliday: day1?.classList.contains('cal-holiday'),
      fridayOff: friday?.querySelector('.cal-hol-off')?.textContent?.trim() || null,
      fridayClass: friday?.className,
      dotFlat: dot ? { shadow: getComputedStyle(dot).boxShadow, w: getComputedStyle(dot).width, border: getComputedStyle(dot).borderTopWidth } : null,
      switchDivider: off ? getComputedStyle(off).borderInlineStartWidth : '?',
      switchOnBg: on ? getComputedStyle(on).backgroundColor : '',
      switchOnInk: on ? getComputedStyle(on).color : '',
      equalCells: widths.size === 1 && heights.size === 1,
      boardBg: getComputedStyle(document.querySelector('.cal-board')!).backgroundColor,
      pastMarked: cells.filter((c) => {
        const d = c.getAttribute('data-date')
        if (!d) return false
        const isPast = d < new Date().toISOString().slice(0, 10)
        return isPast === c.classList.contains('is-past')
      }).length === cells.filter((c) => c.getAttribute('data-date')).length,
    }
  })
  expect(cal.title).toBe('دی ۱۴۰۵')
  expect(cal.day1IsHoliday).toBe(true)
  expect(cal.day1Off).toBe('تعطیل رسمی')
  expect(cal.day1Badge).toContain('امام موسی کاظم')
  expect(cal.fridayOff).toBe(null) // the weekend exception: Friday keeps its stripes alone
  expect(cal.fridayClass).toContain('cal-weekend')
  expect(cal.dotFlat?.shadow).toBe('none')
  expect(cal.dotFlat?.w).toBe('12px')
  expect(cal.dotFlat?.border).toBe('0px')
  expect(cal.switchDivider).toBe('0px')
  expect(cal.switchOnInk).not.toBe(cal.switchOnBg)
  expect(cal.equalCells).toBe(true)
  expect(cal.boardBg).not.toBe('rgba(0, 0, 0, 0)')
  expect(cal.pastMarked).toBe(true)
})

test('C01b calendar dark: the board sits a shade below the day cells (the dark layer)', async ({ page }) => {
  await login(page)
  await page.evaluate(() => { localStorage.setItem('hibana-theme', 'claude-dark'); localStorage.setItem('hibana.calSys', 'jalali') })
  await page.goto('/calendar?date=2026-12-22')
  await page.waitForSelector('.cal-cell[data-date]')
  await page.waitForTimeout(600)
  const dark = await page.evaluate(() => {
    const board = getComputedStyle(document.querySelector('.cal-board')!).backgroundColor
    const cell = getComputedStyle(document.querySelector('.cal-cell[data-date="2026-12-24"]')!)
    return { board, cell: cell.backgroundColor, off: document.querySelector('.cal-cell[data-date="2026-12-22"] .cal-hol-off')?.textContent?.trim() || null }
  })
  // the dark board is a DISTINCT shade from the day cells (claude-dark's card and
  // bg-soft were the same #1f1e1c — the M44 board sat flush with its own cells)
  expect(dark.board).not.toBe(dark.cell)
  expect(dark.off).toBe('تعطیل رسمی')
  await page.evaluate(() => localStorage.setItem('hibana-theme', 'light'))
})
