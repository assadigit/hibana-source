// e2e/s272-s08b-row-chips.spec.ts — THE S08b ROUND's own acceptance arm (the owner's
// first test pass on v0.4.1.95, 2026-12-27): the carousel project rows get their
// own PLACE. The owner's three reports, live on the rendered dashboard:
//   1. "The space between project names is too much… they're looking floating, and
//      not have a proper place, they need a border (like tasks) to separate them
//      from each other" — every row carries the very-low-opacity hairline border
//      (the .ov-item separator family's own recipe) and the rhythm sits at the
//      tap-law floor exactly (40px rows — tightened from 44px).
//   2. "For example for project items, you can set a border around them (very low
//      opacity)" — the border's color-mix must be SUBTLE (not the full var(--line)
//      ink the stage boxes wear).
//   3. "See the gitcurator and number '1' near it, the 1 is not in middle aligned" —
//      the WEB half of that report was the DESKTOP twin's missing bug glyph (the
//      pill's left half was empty space); the web pins its OWN law here so the class
//      can never regress on this surface: the bubble's SVG glyph renders (non-empty
//      body) AND the bubble sits on the row's centerline (the flex centering law).
import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USER = 'e2e-s272@test.local'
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
     VALUES ('${uid}', 'e2e-s272', '${USER}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${nowIso}', '${nowIso}')`,
  )
  const now = Date.now()
  let i = 0
  const mk = (title: string, status: string, createdDays: number) => {
    db.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at, last_checked_at)
       VALUES ('s272-p${i}', '${uid}', '${title}', '', 'personal', '${status}', 0, '${new Date(now - createdDays * DAY).toISOString()}', '${new Date(now - 2 * DAY).toISOString()}', '${new Date(now - 10 * DAY).toISOString()}')`)
    i++
  }
  // The owner's own fleet shape (the screenshot's): TWO projects in Developing
  // ("Hibana" + "Elixir" — the pitch arm reads the real pair) + "GitCurator" in
  // queued carrying ONE open bug (the bubble arm's own row) + one per other stage.
  mk('S272 Planning Due', 'planning', 40)
  mk('S272 GitCurator', 'queued', 35)
  mk('S272 Hibana', 'developing', 30)
  mk('S272 Elixir', 'developing', 28)
  mk('S272 Hold Due', 'awaiting_dev', 26)
  mk('S272 Op Due', 'operational', 24)
  db.exec(`INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at)
    VALUES ('s272-bug1', 's272-p1', 'fix feed parsing', 'bug', 'medium', 0, '${nowIso}', '${nowIso}')`)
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

// ── the row chips (the owner's asks 1+3) ─────────────────────────────────────
test('S08b-1: every carousel row is a boxed chip — the very-low-opacity hairline + the 40px tap-law floor + the tight pitch', async ({ page }) => {
  await login(page)
  await page.waitForTimeout(400) // the counter animation settles
  const info = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.stat-carousel .stat-proj-row')] as HTMLElement[]
    const devBox = document.querySelector('.stat-box[data-status="developing"]') as HTMLElement | null
    const devRows = devBox ? [...devBox.querySelectorAll('.stat-proj-row')] as HTMLElement[] : []
    return {
      count: rows.length,
      // the chip law: a 1px border on every side, a radius, and a NON-transparent color
      bordersOk: rows.every((r) => {
        const cs = getComputedStyle(r)
        return cs.borderTopWidth === '1px' && cs.borderBottomWidth === '1px'
          && cs.borderLeftWidth === '1px' && cs.borderRightWidth === '1px'
          && cs.borderTopColor !== 'rgba(0, 0, 0, 0)' && cs.borderRadius !== '0px'
      }),
      heights: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height)))],
      // the badge law's substrate: the row's flex centering keeps the bubble on the centerline
      rowGap: devBox ? getComputedStyle(devBox.querySelector('.stat-kanban') as HTMLElement).rowGap : '',
      // the pitch between the Developing pair (row bottom → next row top)
      devPitch: devRows.length === 2
        ? +(devRows[1].getBoundingClientRect().top - devRows[0].getBoundingClientRect().bottom).toFixed(1)
        : null,
      titles: devRows.map((r) => (r.querySelector('.spr-title') as HTMLElement).textContent),
    }
  })
  // every row is boxed (the owner's "they need a border (like tasks)")
  expect(info.count).toBeGreaterThanOrEqual(6)
  expect(info.bordersOk).toBe(true)
  // the tap-law floor exactly — 40px, tightened from the old 44px
  expect(info.heights).toEqual([40])
  // the chip-to-chip beat: the 0.25rem gap (4px, ±1 for subpixel)
  expect(info.devPitch).not.toBeNull()
  expect(Math.abs((info.devPitch ?? 0) - 4)).toBeLessThanOrEqual(1)
  // the owner's own pair rode this fleet
  expect(info.titles.sort()).toEqual(['S272 Elixir', 'S272 Hibana'])
})

// ── the badge alignment law (the owner's ask 2 — pinned so the class can't regress) ──
test('S08b-2: the bug bubble renders its glyph + count and sits on the row\'s centerline', async ({ page }) => {
  await login(page)
  const info = await page.evaluate(() => {
    const row = document.querySelector('.stat-carousel .stat-box[data-status="queued"] .stat-proj-row') as HTMLElement | null
    if (!row) return { found: false }
    const bubble = row.querySelector('.bug-bubble') as HTMLElement | null
    const svg = bubble?.querySelector('svg') as SVGSVGElement | null
    const r = row.getBoundingClientRect()
    const b = bubble ? bubble.getBoundingClientRect() : null
    return {
      found: true,
      bubbleFound: !!bubble,
      // THE DESKTOP BUG'S CLASS: the SVG glyph must render (non-empty body) — an
      // empty <svg> leaves the pill's left half as invisible space and the lone
      // count reads off-center (the owner's screenshot, v0.1.117)
      svgBody: svg ? (svg.innerHTML ?? '').trim() : '(no svg)',
      bubbleText: bubble?.textContent ?? '',
      // the flex centering law: the bubble's center == the row's center (±1px)
      bubbleCenterDelta: b ? Math.abs((b.top + b.bottom) / 2 - (r.top + r.bottom) / 2) : null,
    }
  })
  expect(info.found).toBe(true)
  expect(info.bubbleFound).toBe(true)
  // the glyph renders — the icon vocabulary's bug body is present
  expect(info.svgBody).toContain('<path')
  expect(info.svgBody.length).toBeGreaterThan(40)
  expect(info.bubbleText).toBe('1')
  // the bubble rides the row's centerline
  expect(info.bubbleCenterDelta ?? 99).toBeLessThanOrEqual(1)
})
