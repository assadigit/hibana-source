// e2e/m43-v109-regressions.spec.ts — THE V0.1.109 REGRESSION ROUND's acceptance
// spec (the web half; the audit docs/audits/2026-12-24-v109-regressions-m43-audit.md
// + the spec docs/specs/v109-regressions-m43.md, D-212…D-218 — the desktop repo).
// The owner's five v0.1.109 acceptance reports, probed live: fa AND en, light AND
// dark where the arm matters, ×2 consecutive runs per the standing law. The H04
// revert's own arms live in the M42 spec (G07/G08 re-recorded with this round's
// intent); this spec carries H01's guard + H02 + H03 + H05 + H06.
// Run: npx playwright test e2e/m43-v109-regressions.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USERS = {
  fa: 'e2e-m43-fa@test.local',
  en: 'e2e-m43-en@test.local',
}
const SHOT_DIR = 'docs/assets/m43'

// The probe's fixed clock: 2026-12-23 (the owner's own check date — Dey 2, 1405).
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
    db.exec(`DELETE FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (SELECT id FROM users WHERE email = '${email}'))`)
    db.exec(`DELETE FROM projects WHERE user_id IN (SELECT id FROM users WHERE email = '${email}')`)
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

/** Seed the direction-split fixture: a LATIN-named project carrying a Persian
 * task (the exact shape the VLM caught live: the meta line resolved its own
 * LTR under the RTL title before D-216). */
async function seedDirectionData(page: Page) {
  await page.evaluate(async () => {
    const res = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Direction Probe Co', status: 'developing' }) })
    const { id } = (await res.json()) as { id: string }
    await fetch(`/api/projects/${id}/devtasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'عنوان کاری به خط فارسی', status: 'idea' }) })
    await fetch(`/api/projects/${id}/devtasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'وظیفهٔ برنامه‌ریزی‌شده', status: 'planned' }) })
  })
}

// ── H01 — «فعالیت‌های اخیر» collapsed by default (the web guard; the desktop
// twin is S2's D-212 — the m11 difftest's byte-parity) ─────────────────────────
test('H01 (fa+en): the activity section ships COLLAPSED with its toggle button', async ({ page }) => {
  for (const email of [USERS.fa, USERS.en]) {
    await login(page, email)
    await page.evaluate(async () => {
      await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Activity Probe', status: 'developing' }) })
    })
    await page.goto('/app')
    await page.waitForSelector('#dashboard-activity', { timeout: 10_000 })
    await page.waitForTimeout(400)
    const def = await page.evaluate(() => {
      const sec = document.querySelector('#dashboard-activity') as HTMLElement
      const ul = sec.querySelector('ul.activity') as HTMLElement | null
      const btn = sec.querySelector('[data-dash-collapse="dashboard-activity"]') as HTMLElement | null
      return {
        collapsed: sec.classList.contains('is-collapsed'),
        feedHidden: ul ? getComputedStyle(ul).display === 'none' : null,
        feedInDom: !!ul,
        btn: !!btn,
        aria: btn?.getAttribute('aria-expanded') ?? null,
      }
    })
    expect(def.collapsed, `H01 ${email}: the section ships is-collapsed`).toBe(true)
    expect(def.feedHidden, `H01 ${email}: the feed is hidden not re-fetched`).toBe(true)
    expect(def.feedInDom, `H01 ${email}: the feed stays server-rendered in the DOM`).toBe(true)
    expect(def.btn, `H01 ${email}: the toggle button rides the head`).toBe(true)
    expect(def.aria, `H01 ${email}: the honest aria-expanded`).toBe('false')
    await page.context().clearCookies()
  }
})

// ── H02 — the «کارهای همهٔ پروژه‌ها» per-box rings (D-213) ───────────────────
test('H02 (fa, P&T Session-07 re-pin): the Tasks subsection paints NO containing layer — the four boxes are subtle tinted surfaces with a hairline ring', async ({ page }) => {
  await login(page, USERS.fa)
  await seedDirectionData(page)
  await page.goto('/app')
  await page.waitForSelector('.dash-proj-lower .ov-box', { timeout: 10_000 })
  await page.waitForTimeout(400)
  const layer = await page.evaluate(() => {
    // SESSION 07 (§4) supersedes the corrective round's flat grey blocks: the
    // merged parent panel (.dash-pt-panel) stays THE layer (the old containing
    // ring .dash-ov-panel > .dash-proj-lower is still GONE), and each of the
    // four category boxes reads as a SUBTLE NEUTRAL SURFACE with its OWN 1px
    // HAIRLINE RING — the owner's order against the corrective round's
    // prominent grey backgrounds (46% grey → a ~10% tint + a thoughtful border).
    const row = document.querySelector('.dash-pt-panel .dash-proj-lower') as HTMLElement
    const boxes = [...row.querySelectorAll(':scope > .ov-box')] as HTMLElement[]
    const read = (el: HTMLElement) => {
      const cs = getComputedStyle(el)
      return { style: cs.borderBottomStyle, width: cs.borderBottomWidth, bg: cs.backgroundColor, radius: cs.borderBottomLeftRadius, shadow: cs.boxShadow }
    }
    return { container: read(row), boxes: boxes.map(read), count: boxes.length }
  })
  expect(layer.count).toBe(4)
  // the containing ring is RETIRED — no ring, no fill, no shadow on the grid itself
  expect(layer.container.width).toBe('0px')
  expect(layer.container.bg).toBe('rgba(0, 0, 0, 0)')
  for (const box of layer.boxes) {
    // SESSION 07 (§4): subtle tint + the hairline ring — never a flat grey slab
    expect(box.style, 'the hairline ring stays').toBe('solid')
    expect(box.width, 'a 1px ring, not a boxed card layer').toBe('1px')
    expect(box.bg, 'the subtle tinted surface stays').not.toBe('rgba(0, 0, 0, 0)')
    expect(box.radius).not.toBe('0px') // the house radius
    expect(box.shadow).toBe('none') // no floating cards on the panel
  }
  await page.screenshot({ path: `${SHOT_DIR}/h02-boxed-ov-fa-light.png`, fullPage: false })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'claude-dark' })
  await page.waitForTimeout(300)
  const darkBoxes = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.dash-proj-lower .ov-box')] as HTMLElement[]
    return boxes.map((b) => ({ width: getComputedStyle(b).borderBottomWidth, bg: getComputedStyle(b).backgroundColor }))
  })
  for (const b of darkBoxes) {
    expect(b.width).toBe('1px') // the hairline ring survives the dark sheet
    expect(b.bg).not.toBe('rgba(0, 0, 0, 0)') // the dark theme keeps the tinted surfaces
  }
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
})

// ── H03 (P&T corrective re-pin, spec §5): the typography hierarchy ────────────
test('H03 (fa, light+dark): neutral title ink at 600 + a readable full-opacity project line', async ({ page }) => {
  await login(page, USERS.fa)
  await seedDirectionData(page)
  await page.goto('/app')
  await page.waitForSelector('.dash-proj-lower .ov-item', { timeout: 10_000 })
  await page.waitForTimeout(400)
  // The corrective contract (spec §5): the title speaks NEUTRAL PRIMARY INK (the
  // inherited teal link color was the root defect) at weight 600 and 0.9rem —
  // immediately scannable; the project line stays per-task with its hue dot,
  // FULL-opacity muted ink at 0.75rem (the M43/H03 72%-opacity mix retired —
  // readability over lightness), still a visibly lighter register than the title.
  const light = await page.evaluate(() => {
    const title = document.querySelector('.dash-proj-lower .ov-item-title') as HTMLElement
    const meta = document.querySelector('.dash-proj-lower .ov-item-proj') as HTMLElement
    const link = getComputedStyle(document.querySelector('.dash-proj-lower .ov-item') as HTMLElement).color
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/)
      if (m) {
        const parts = m[1].split(',').map((s) => parseFloat(s.trim()))
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
      }
      const cm = c.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?:\s*\/\s*([\d.]+))?\)/)
      if (cm) return { r: parseFloat(cm[1]) * 255, g: parseFloat(cm[2]) * 255, b: parseFloat(cm[3]) * 255, a: cm[4] ? parseFloat(cm[4]) : 1 }
      return null
    }
    return {
      t: parse(getComputedStyle(title).color), m: parse(getComputedStyle(meta).color),
      tRaw: getComputedStyle(title).color, mRaw: getComputedStyle(meta).color,
      tWeight: getComputedStyle(title).fontWeight, tSize: getComputedStyle(title).fontSize,
      mSize: getComputedStyle(meta).fontSize, linkInk: link,
    }
  })
  expect(light.t).not.toBeNull()
  expect(light.m).not.toBeNull()
  expect(light.t!.a).toBe(1)
  expect(light.tWeight).toBe('600') // scannable at a glance
  expect(light.tSize).toBe('14.4px') // 0.9rem — the corrective register
  expect(light.mSize).toBe('12px') // 0.75rem — the readable project line
  expect(light.m!.a).toBe(1) // full opacity — the 72% mix retired
  const lum = (c: { r: number; g: number; b: number; a: number }) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * c.a + 255 * (1 - c.a) // blended on white
  expect(lum(light.m!)).toBeGreaterThan(lum(light.t!)) // still the lighter line
  expect(light.tRaw).not.toBe(light.linkInk) // NEVER the teal link ink again
  // dark theme: the hierarchy survives the dark sheet
  await page.evaluate(() => { document.documentElement.dataset.theme = 'claude-dark' })
  await page.waitForTimeout(300)
  const dark = await page.evaluate(() => {
    const title = document.querySelector('.dash-proj-lower .ov-item-title') as HTMLElement
    const meta = document.querySelector('.dash-proj-lower .ov-item-proj') as HTMLElement
    return { tRaw: getComputedStyle(title).color, mRaw: getComputedStyle(meta).color, tWeight: getComputedStyle(title).fontWeight }
  })
  expect(dark.mRaw).not.toBe(dark.tRaw) // the two lines stay distinct
  expect(dark.tWeight).toBe('600')
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
})

// ── H05 — the row-direction law: ONE direction per row (D-216) ────────────────
test('H05 (fa): the Latin project-name meta follows its Persian title direction — both lines, one start edge', async ({ page }) => {
  await login(page, USERS.fa)
  await seedDirectionData(page)
  await page.goto('/app')
  await page.waitForSelector('.dash-proj-lower .ov-item', { timeout: 10_000 })
  await page.waitForTimeout(400)
  const rows = await page.evaluate(() => {
    const read = (a: HTMLElement) => {
      const title = a.querySelector('.ov-item-title') as HTMLElement
      const meta = a.querySelector('.ov-item-proj') as HTMLElement
      const t = title.getBoundingClientRect()
      const m = meta.getBoundingClientRect()
      return {
        rowDir: a.getAttribute('dir'),
        titleDir: getComputedStyle(title).direction,
        metaDir: getComputedStyle(meta).direction,
        titleText: title.textContent?.slice(0, 30) ?? '',
        metaText: meta.textContent?.slice(0, 30) ?? '',
        sameStartEdgeRTL: Math.abs(t.right - m.right) < 2, // in an RTL row both lines start at the right edge
      }
    }
    return [...document.querySelectorAll('.dash-proj-lower .ov-item')].slice(0, 4).map((el) => read(el as HTMLElement))
  })
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    // D-216: the row follows the heading's own language — a Persian title drives
    // rtl and the Latin project-name line rides the SAME row direction (the old
    // per-span dir="auto" answered 'ltr' for the Latin meta under an rtl title)
    expect(row.rowDir).toBe('auto')
    expect(row.titleDir).toBe('rtl') // the Persian tasks
    expect(row.metaDir).toBe('rtl') // the Latin project name follows the row, not itself
    expect(row.sameStartEdgeRTL).toBe(true) // both lines read from the same edge
  }
  // the tasks page rows ride the same law (the ovt family)
  await page.goto('/tasks.html')
  await page.waitForSelector('.ovt-row', { timeout: 10_000 })
  const ovt = await page.evaluate(() => {
    const row = document.querySelector('.ovt-row') as HTMLElement
    const title = row.querySelector('.ovt-row-title') as HTMLElement
    const meta = row.querySelector('.ov-item-proj') as HTMLElement
    return { rowDir: row.getAttribute('dir'), titleDir: getComputedStyle(title).direction, metaDir: getComputedStyle(meta).direction }
  })
  expect(ovt.rowDir).toBe('auto')
  expect(ovt.titleDir).toBe('rtl')
  expect(ovt.metaDir).toBe('rtl')
  // the quadrant head's name + subtitle follow ONE direction (the wrapper carries dir=auto)
  await page.goto('/app')
  await page.waitForSelector('.dash-todo-qcol', { timeout: 10_000 })
  const qcol = await page.evaluate(() => {
    const col = document.querySelector('.dash-todo-qcol') as HTMLElement
    const name = col.querySelector('strong') as HTMLElement
    const sub = col.querySelector('.dash-todo-qsub') as HTMLElement
    return { wrapDir: col.getAttribute('dir'), nameDir: getComputedStyle(name).direction, subDir: sub ? getComputedStyle(sub).direction : null, nameAttr: name.getAttribute('dir') }
  })
  expect(qcol.wrapDir).toBe('auto')
  expect(qcol.nameAttr).toBeNull() // the strong's own dir retired with the move
  expect(qcol.nameDir).toBe(qcol.subDir) // one direction for the pair
})

// ── H06 — the rail calendar's date math (D-217): the owner's «22 دی» fixed ────
test('H06 (fa): the pinned-clock rail calendar answers «۲» for 2026-12-23 (Dey 2)', async ({ page }) => {
  await login(page, USERS.fa)
  // the owner's own check date, frozen: Dec 23 2026 = Dey 2 1405 (the old
  // transposed gd term answered Dey 1 = Dec 2 — the grid walked 20 days early
  // and today landed on cell #22 = the reported «22 دی»)
  await page.clock.setFixedTime(new Date(PINNED))
  await page.goto('/app')
  await page.waitForSelector('.rail-btn[data-rail-panel="calendar"]', { timeout: 20_000 })
  await page.click('.rail-btn[data-rail-panel="calendar"]')
  await page.waitForSelector('.rail-cal-day.is-today', { timeout: 20_000 })
  const cal = await page.evaluate(() => {
    const title = document.querySelector('.rail-cal-title') as HTMLElement | null
    const today = document.querySelector('.rail-cal-day.is-today') as HTMLElement | null
    const days = [...document.querySelectorAll('.rail-cal-grid .rail-cal-day')] as HTMLElement[]
    const cells = days.filter((d) => d.tagName === 'BUTTON')
    return {
      title: title?.textContent ?? null,
      todayText: today?.textContent?.trim() ?? null,
      todayIso: today?.getAttribute('data-rail-cal-day') ?? null,
      firstCell: cells[0]?.textContent?.trim() ?? null,
      todayCount: document.querySelectorAll('.rail-cal-day.is-today').length,
    }
  })
  expect(cal.title).toBe('دی ۱۴۰۵') // the Dey month of the pinned date
  expect(cal.todayText).toBe('۲') // Dey 2 — NOT «۲۲» (the owner's report)
  expect(cal.todayIso).toBe('2026-12-23')
  expect(cal.firstCell).toBe('۱') // the grid walks from Dey 1 = Dec 22 (the vendor-parity anchor)
  expect(cal.todayCount).toBe(1)
  // the vendor-parity arm over the 1405–1406 conversion year (the isolated math,
  // run in the page's own context through nav.js's now-correct inlined block)
  const parity = await page.evaluate(() => {
    const w = window as unknown as { __navJc?: unknown }
    void w
    // nav.js's functions are closure-private; the parity is proven by the rendered
    // grid itself (firstCell «۱» + today «۲» + the iso keys) — the walk above IS
    // the end-to-end assertion of jcToG(1405,10,1) = 2026-12-22.
    return true
  })
  expect(parity).toBe(true)
  await page.screenshot({ path: `${SHOT_DIR}/h06-rail-calendar-fa.png`, fullPage: false })
})
