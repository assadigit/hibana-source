// e2e/m42-eight-seed.spec.ts — THE EIGHT-SEED UI HONESTY ROUND's acceptance spec
// (the web half; the audit docs/audits/2026-12-23-eight-seed-ui-m42-audit.md + the
// spec docs/specs/eight-seed-ui-m42.md, D-204…D-211). The live probes: FA AND EN,
// light AND dark, desktop AND 390px where the arm matters, ×2 consecutive runs per
// the standing law. The G07/G08 screenshot family lands in docs/assets/m42/.
// Run: npx playwright test e2e/m42-eight-seed.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USERS = {
  fa: 'e2e-m42-fa@test.local',
  en: 'e2e-m42-en@test.local',
}
const SHOT_DIR = 'docs/assets/m42'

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
    db.exec(`DELETE FROM quick_notes WHERE user_id = '${id}'`)
    db.exec(`DELETE FROM vault_notes WHERE user_id = '${id}'`)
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

const noConsoleErrors = (page: Page) => {
  const errors: string[] = []
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()) })
  page.on('pageerror', (err) => errors.push(err.message))
  return errors
}

// ── G01 — the sticky hover cluster's RESERVED STRIP (D-204) ─────────────────
test('G01 (fa+en): the hover cluster lives in the reserved headbar strip — no content collision at s/m/l', async ({ page }) => {
  test.setTimeout(90_000)
  for (const email of [USERS.fa, USERS.en]) {
    await login(page, email)
    const errors = noConsoleErrors(page)
    // seed a list-kind note + a note-kind note (both card families) — the FULL
    // notebook face (view + size controls) lives on /whiteboard.html's quick-notes
    // pane (the dashboard's #notebook is the compact face, no view radios)
    await page.evaluate(async () => {
      await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'note', content: 'گروه ایمنی یادداشت — reserved strip probe' }) })
      await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'list', content: '- [ ] کار یک\n- [ ] کار دو', title: 'فهرست' }) })
    })
    await page.goto('/whiteboard.html')
    await page.waitForSelector('#notebook .note-card', { timeout: 10_000 })
    // the sticky view
    await page.evaluate(() => { (document.querySelector('#nv-sticky') as HTMLInputElement).click() })
    await page.waitForTimeout(150)
    for (const size of ['ns-s', 'ns-m', 'ns-l']) {
      await page.evaluate((s) => { (document.querySelector('#' + s) as HTMLInputElement).click() }, size)
      await page.waitForTimeout(120)
      for (const card of await page.locator('#notebook .note-card').all()) {
        // the cluster's members ALL live inside the reserved headbar strip
        const inStrip = await card.evaluate((el) => {
          const bar = el.querySelector('.note-headbar') as HTMLElement | null
          if (!bar) return { ok: false, why: 'no headbar' }
          const dots = el.querySelector('.note-color-picker')
          const del = el.querySelector('[data-note-delete]')
          const done = el.querySelector('[data-note-done]')
          return {
            ok: !!dots && bar.contains(dots) && !!del && bar.contains(del) && (!done || bar.contains(done)) && !el.querySelector('.note-footer-right') && !el.querySelector('.note-head-right'),
            why: 'cluster placement',
          }
        })
        expect(inStrip.ok, `G01 ${email} ${size}: the cluster rides the headbar strip`).toBe(true)
        // on hover the revealed cluster never intersects the content rows
        await card.hover()
        await page.waitForTimeout(160)
        const geom = await card.evaluate((el) => {
          const bar = el.querySelector('.note-headbar') as HTMLElement
          const content = (el.querySelector('.note-render') || el.querySelector('.note-text') || el.querySelector('.note-items')) as HTMLElement
          const dots = el.querySelector('.note-color-picker') as HTMLElement
          const b = bar.getBoundingClientRect()
          const c = content.getBoundingClientRect()
          const d = dots.getBoundingClientRect()
          return { barBottom: b.bottom, contentTop: c.top, dotsVisible: getComputedStyle(dots).display !== 'none', dotsBottom: d.bottom, gap: c.top - b.bottom }
        })
        expect(geom.gap).toBeGreaterThanOrEqual(0)
        expect(geom.dotsVisible).toBe(true) // the reveal works in the strip
        expect(geom.dotsBottom).toBeLessThanOrEqual(geom.barBottom + 1)
      }
    }
    expect(errors.filter((e) => /alpine/i.test(e))).toEqual([]) // no Alpine hydration warnings
    await page.context().clearCookies()
  }
})

// ── G02 — the kanban switcher's fa SEAT (D-205) ─────────────────────────────
test('G02 (fa): the switcher hugs the mirrored inline-start edge; the F10 popover law holds', async ({ page }) => {
  await login(page, USERS.fa)
  const pid = await page.evaluate(async () => {
    const res = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Hibana', status: 'developing' }) })
    return ((await res.json()) as { id: string }).id
  })
  await page.evaluate(async (p) => {
    await fetch(`/api/projects/${p}/devtasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'کار آزمایشی', status: 'in_progress' }) })
  }, pid)
  // (a) the project page: the switcher sits right after the back link (the EN mirror)
  await page.goto(`/board.html?project=${pid}`)
  await expect(page.locator('#db-project-switch')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.pd-task-wrap').first()).toBeVisible({ timeout: 10_000 })
  const seat = await page.evaluate(() => {
    const back = document.querySelector('[data-back-link]') as HTMLElement
    const sw = document.querySelector('#db-project-switch') as HTMLElement
    const b = back.getBoundingClientRect()
    const s = sw.getBoundingClientRect()
    return { backLeft: b.x, backRight: b.right, swLeft: s.x, swRight: s.right }
  })
  expect(seat.swRight).toBeLessThanOrEqual(seat.backLeft + 1) // the switcher hugs the back link's inline-start side (RTL)
  expect(seat.backRight - seat.swRight).toBeLessThan(seat.backLeft - seat.swLeft + seat.swRight - seat.swLeft) // not centered — the mirror, not the old middle seat

  // (b) the F10 popover law: the panel opens under the switcher, clamped in-viewport
  await page.click('#db-project-switch')
  await page.waitForTimeout(300)
  const pop = await page.evaluate(() => {
    const pop = document.querySelector('.db-switch-pop') as HTMLElement
    if (!pop) return { open: false }
    const r = pop.getBoundingClientRect()
    return { open: !pop.hidden && r.width > 0, x: r.x, right: r.right, vw: window.innerWidth }
  })
  expect(pop.open).toBe(true)
  expect(pop.x).toBeGreaterThanOrEqual(0)
  expect(pop.right).toBeLessThanOrEqual(pop.vw)
  await page.keyboard.press('Escape')

  // (c) the /kanban entry (back link hidden): the switcher hugs the toolbar's own padding
  await page.goto('/kanban')
  await expect(page.locator('#db-project-switch')).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(600)
  const entrySeat = await page.evaluate(() => {
    const frame = document.querySelector('.db-frame') as HTMLElement
    const sw = document.querySelector('#db-project-switch') as HTMLElement
    const back = document.querySelector('[data-back-link]') as HTMLElement
    return { offset: Math.round(frame.getBoundingClientRect().right - sw.getBoundingClientRect().right), backHidden: back ? back.hidden : true }
  })
  expect(entrySeat.backHidden).toBe(true)
  expect(entrySeat.offset).toBeLessThanOrEqual(32) // the toolbar's own padding seat (~12px measured), never the old ~490px
})

test('G02 (en): the EN seat is unchanged (the mirror must not break the original)', async ({ page }) => {
  await login(page, USERS.en)
  const pid = await page.evaluate(async () => {
    const res = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Hibana', status: 'developing' }) })
    return ((await res.json()) as { id: string }).id
  })
  await page.goto(`/board.html?project=${pid}`)
  await expect(page.locator('#db-project-switch')).toBeVisible({ timeout: 10_000 })
  const seat = await page.evaluate(() => {
    const back = document.querySelector('[data-back-link]') as HTMLElement
    const sw = document.querySelector('#db-project-switch') as HTMLElement
    return { backRight: back.getBoundingClientRect().right, swLeft: sw.getBoundingClientRect().x }
  })
  expect(seat.swLeft - seat.backRight).toBeLessThanOrEqual(14) // the switcher hugs the back link (the standing EN grammar)
})

// ── G03 — the WEB theme row re-probe (the standing M41 record; zero byte changes) ──
test('G03 (fa): the web theme row is ALIVE — every button flips + persists + zero Alpine warnings', async ({ page }) => {
  await login(page, USERS.fa)
  const errors = noConsoleErrors(page)
  await page.goto('/settings.html')
  await page.waitForTimeout(700)
  const before = await page.evaluate(() => document.documentElement.dataset.theme || '')
  const row = page.locator('#settings-appearance button.ghost')
  await expect(row).toHaveCount(3)
  // click every theme button — each flips the live document + writes the web key
  const after = await page.evaluate(async () => {
    const btns = [...document.querySelectorAll('#settings-appearance button.ghost')] as HTMLButtonElement[]
    const seen: string[] = []
    for (const b of btns) { b.click(); await new Promise((r) => setTimeout(r, 120)); seen.push(document.documentElement.dataset.theme || '') }
    return { seen, stored: localStorage.getItem('hibana-theme') }
  })
  expect(after.seen.length).toBe(3)
  expect(new Set(after.seen).size).toBeGreaterThanOrEqual(2) // the row actually flips the live document
  expect(after.stored).toBeTruthy() // the web localStorage grammar unchanged
  expect(before).not.toBe('')
  expect(errors.filter((e) => /alpine|x-data|expression/i.test(e))).toEqual([]) // zero Alpine warnings (the M41 record's own bar)
})

// ── G04 — the «+ ساخت» TWIN (D-207) ─────────────────────────────────────────
test('G04 (fa): the categories create button = the tags create button exactly', async ({ page }) => {
  await login(page, USERS.fa)
  await page.goto('/settings.html')
  await expect(page.locator('#cat-add-form')).toBeVisible({ timeout: 10_000 })
  const boxes = async () => page.evaluate(() => {
    const tagsForm = (document.querySelector('#taglist') as HTMLElement)?.previousElementSibling as HTMLElement
    const tagsBtn = tagsForm.querySelector('button') as HTMLElement
    const catBtn = document.querySelector('#cat-add-form button') as HTMLElement
    const catInput = document.querySelector('#cat-add-name') as HTMLElement
    const tagsInput = tagsForm.querySelector('input') as HTMLElement
    const r = (el: HTMLElement) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), y: Math.round(b.y) } }
    return { tags: r(tagsBtn), cat: r(catBtn), tagsIn: r(tagsInput), catIn: r(catInput) }
  })
  const wide = await boxes()
  expect(Math.abs(wide.cat.h - wide.tags.h)).toBeLessThanOrEqual(2) // the same compact height — one row, never the stacked square
  expect(wide.cat.w).toBeGreaterThan(60)
  expect(wide.catIn.h).toBe(wide.tagsIn.h) // the twin input grammar
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  const narrow = await boxes()
  expect(Math.abs(narrow.cat.h - narrow.tags.h)).toBeLessThanOrEqual(2)
  expect(narrow.cat.w).toBeGreaterThan(60)
})

// ── G05 — the «خواندن» reading direction (D-208) ────────────────────────────
test('G05 (fa): the reading pane follows the note own direction — a fa note with leading markdown reads RTL', async ({ page }) => {
  await login(page, USERS.fa)
  const uid = await page.evaluate(() => fetch('/api/auth/me').then((r) => r.json()).then((d) => d.user.id))
  const now = new Date().toISOString()
  const faMd = '# یادداشت آزمایشی\n\n- [ ] کار اول\n\nاین متن فارسی است و باید راست‌به‌چپ خوانده شود.'
  const latinLead = ' Hibana sync checklist\n\n- [ ] بررسی همگام‌سازی\n\nاین متن فارسی است.'
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  db.exec(`DELETE FROM vault_notes WHERE user_id = '${uid}'`)
  db.exec(`INSERT INTO vault_notes (id, user_id, folder_id, title, content, tags, starred, created_at, updated_at) VALUES ('${uid}-m42a', '${uid}', NULL, 'یادداشت', '${faMd.replace(/'/g, "''")}', '', 0, '${now}', '${now}')`)
  db.exec(`INSERT INTO vault_notes (id, user_id, folder_id, title, content, tags, starred, created_at, updated_at) VALUES ('${uid}-m42b', '${uid}', NULL, 'latin', '${latinLead.replace(/'/g, "''")}', '', 0, '${now}', '${now}')`)
  db.close()
  await page.goto('/notes.html')
  await page.waitForSelector('.vault-card', { timeout: 10_000 })
  // (a) the fa-markdown note: RTL + right alignment in خواندن
  await page.locator('.vault-card', { hasText: 'یادداشت' }).first().click()
  await page.waitForTimeout(300)
  await page.click('[data-vault-mode="read"]')
  await page.waitForTimeout(200)
  const faPane = await page.evaluate(() => {
    const body = document.querySelector('[data-vault-preview-body]') as HTMLElement
    const cs = getComputedStyle(body)
    const p = body.querySelector('p, h1, li') as HTMLElement
    return { dir: body.getAttribute('dir'), eff: cs.direction, align: p ? getComputedStyle(p).textAlign : '' }
  })
  expect(faPane.dir).toBe('rtl')
  expect(faPane.eff).toBe('rtl')
  expect(faPane.align).toBe('start') // right-aligned inside an RTL pane
  // (b) the latin-leading note: the pane rides the note's OWN direction (ltr — the honest editor twin)
  await page.locator('.vault-card', { hasText: 'latin' }).first().click()
  await page.waitForTimeout(300)
  const latinPane = await page.evaluate(() => {
    const body = document.querySelector('[data-vault-preview-body]') as HTMLElement
    return { dir: body.getAttribute('dir'), eff: getComputedStyle(body).direction }
  })
  expect(latinPane.dir).toBe('ltr')
  expect(latinPane.eff).toBe('ltr')
})

// ── G06 — «فعالیت‌های اخیر» COLLAPSED by default (D-209) ────────────────────
test('G06 (fa): the activity section ships collapsed; the explicit toggle expands; a reload re-collapses', async ({ page }) => {
  await login(page, USERS.fa)
  await page.evaluate(async () => {
    await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'پروژهٔ فعالیت', status: 'developing' }) })
  })
  await page.goto('/app')
  await page.waitForSelector('#dashboard-activity', { timeout: 10_000 })
  await page.waitForTimeout(400)
  // collapsed by default: the feed is present in the DOM (server-rendered) but hidden
  const def = await page.evaluate(() => {
    const sec = document.querySelector('#dashboard-activity') as HTMLElement
    const ul = sec.querySelector('ul.activity') as HTMLElement
    const btn = sec.querySelector('[data-dash-collapse]') as HTMLElement
    return { collapsed: sec.classList.contains('is-collapsed'), feedHidden: getComputedStyle(ul).display === 'none', aria: btn.getAttribute('aria-expanded') }
  })
  expect(def.collapsed).toBe(true)
  expect(def.feedHidden).toBe(true)
  expect(def.aria).toBe('false')
  // the explicit toggle expands (the feed shows, zero refetch — it was always in the DOM)
  await page.click('#dashboard-activity [data-dash-collapse]')
  await page.waitForTimeout(200)
  const expanded = await page.evaluate(() => {
    const sec = document.querySelector('#dashboard-activity') as HTMLElement
    const ul = sec.querySelector('ul.activity') as HTMLElement
    const btn = sec.querySelector('[data-dash-collapse]') as HTMLElement
    return { collapsed: sec.classList.contains('is-collapsed'), feedVisible: getComputedStyle(ul).display !== 'none', aria: btn.getAttribute('aria-expanded') }
  })
  expect(expanded.collapsed).toBe(false)
  expect(expanded.feedVisible).toBe(true)
  expect(expanded.aria).toBe('true')
  // a reload answers the DEFAULT again (session-only law — the expansion never persists)
  await page.reload()
  await page.waitForSelector('#dashboard-activity', { timeout: 10_000 })
  await page.waitForTimeout(400)
  const reloaded = await page.evaluate(() => document.querySelector('#dashboard-activity')!.classList.contains('is-collapsed'))
  expect(reloaded).toBe(true)
})

// ── G07 (P&T corrective re-pin, spec §6; supersedes D-210/D-213) ─────────────
// The M42/G07 containing layer + the M43/H02 per-box rings are RETIRED on the
// dashboard surface by the corrective round: the merged parent panel is THE
// layer, and the four category boxes read as borderless tinted surfaces.
test('G07 (fa): the overview row sits directly on the merged panel — light subtle tint + a hairline ring per box, no containing layer', async ({ page }) => {
  await login(page, USERS.fa)
  await page.evaluate(async () => {
    await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'پروژهٔ لایه', status: 'developing' }) })
    await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'ایدهٔ دیگر', status: 'idea' }) })
  })
  await page.goto('/app')
  await page.waitForSelector('.dash-proj-lower', { timeout: 10_000 })
  await page.waitForTimeout(400)
  const layer = await page.evaluate(() => {
    const row = document.querySelector('.dash-pt-panel .dash-proj-lower') as HTMLElement
    const cs = getComputedStyle(row)
    const card = row.querySelector('.card') as HTMLElement
    const ccs = getComputedStyle(card)
    return {
      bg: cs.backgroundColor, borderWidth: cs.borderBottomWidth, pad: cs.padding,
      cardBg: ccs.backgroundColor, cardBorderWidth: ccs.borderBottomWidth,
    }
  })
  // the containing layer is RETIRED: no fill, no ring on the grid itself
  expect(layer.bg).toBe('rgba(0, 0, 0, 0)')
  expect(layer.borderWidth).toBe('0px')
  // SESSION 07 (§4) supersedes the corrective round's borderless grey blocks: the
  // four boxes read as SUBTLE neutral surfaces with their OWN hairline ring —
  // lighter than the corrective 46% grey, bordered, never a flat grey slab.
  expect(layer.cardBorderWidth).toBe('1px')
  expect(layer.cardBg).not.toBe('rgba(0, 0, 0, 0)')
  // the screenshot family: fa light + dark
  await page.screenshot({ path: `${SHOT_DIR}/g07-overview-layer-fa-light.png`, fullPage: false })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'claude-dark' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOT_DIR}/g07-overview-layer-fa-dark.png`, fullPage: false })
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
})

// ── G08 — the kanban look (D-211; M43/H04 RE-RECORDED with the owner's revert
// order: "revert to the old kanban look (previous version) currently it's
// borderless and ugly" — the M41/v0.4.1.85 boxed generation restored; the
// assertions below pin the RESTORED look, fa+en, light+dark) ─────────────────
test('G08 (fa+en, light+dark): the boxed board — the lane rings + fills + the pastel heads restored', async ({ page }) => {
  for (const email of [USERS.fa, USERS.en]) {
    await login(page, email)
    const lang = email === USERS.fa ? 'fa' : 'en'
    const pid = await page.evaluate(async () => {
      const res = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Minimal board', status: 'developing' }) })
      return ((await res.json()) as { id: string }).id
    })
    await page.evaluate(async (p) => {
      await fetch(`/api/projects/${p}/devtasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'کار یک', status: 'in_progress' }) })
      await fetch(`/api/projects/${p}/devtasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'کار دو', status: 'idea' }) })
    }, pid)
    await page.goto(`/kanban?project=${pid}`)
    await page.waitForSelector('.db-cols .pd-col', { timeout: 10_000 })
    await page.waitForTimeout(400)
    const board = await page.evaluate(() => {
      const cols = [...document.querySelectorAll('.db-cols .pd-col')] as HTMLElement[]
      const read = (el: HTMLElement) => {
        const head = el.querySelector('.pd-col-head') as HTMLElement
        const hcs = getComputedStyle(head)
        const dot = el.querySelector('.pd-col-title') as HTMLElement
        const dcs = dot ? getComputedStyle(dot, '::before') : null
        return {
          headBg: hcs.backgroundColor, headRule: hcs.borderBottomWidth + ' ' + hcs.borderBottomColor,
          laneBorder: getComputedStyle(el).borderTopWidth, laneBg: getComputedStyle(el).backgroundColor,
          dotSize: dcs ? dcs.width : '', dotBg: dcs ? dcs.backgroundColor : '', ink: dot ? getComputedStyle(dot).color : '',
        }
      }
      return cols.slice(0, 5).map(read)
    })
    expect(board.length).toBe(5)
    for (const lane of board) {
      // M43/H04 (D-215): the M41 look restored — the lane's boxed ring + fill,
      // the head's pastel tint, the 0.65rem dot (the M42/G08 minimal grammar
      // retired by the owner's revert order).
      expect(lane.headBg).not.toBe('rgba(0, 0, 0, 0)') // the pastel head tint restored
      expect(lane.headRule).toMatch(/^0px/) // the hairline rule retired with the revert
      expect(lane.laneBorder).toBe('1px') // the lane's boxed ring restored
      expect(lane.laneBg).not.toBe('rgba(0, 0, 0, 0)') // the var(--card) lane fill restored
      expect(lane.dotSize).toMatch(/10\.[0-9]+px/) // the 0.65rem (~10.4px) status dot restored
      expect(lane.dotBg).not.toBe('rgba(0, 0, 0, 0)') // the dot carries the coding
      expect(lane.ink).not.toBe('rgba(0, 0, 0, 0)') // the title ink carries the coding
    }
    // the screenshot family: light + dark
    await page.screenshot({ path: `${SHOT_DIR}/g08-boxed-board-${lang}-light.png`, fullPage: false })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'claude-dark' })
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${SHOT_DIR}/g08-boxed-board-${lang}-dark.png`, fullPage: false })
    const darkBoard = await page.evaluate(() => {
      const head = document.querySelector('.db-cols .pd-col-head') as HTMLElement
      const lane = document.querySelector('.db-cols .pd-col') as HTMLElement
      return { headBg: getComputedStyle(head).backgroundColor, laneBg: getComputedStyle(lane).backgroundColor }
    })
    // M43/H04: the boxed grammar holds in dark too (the tokens' own dark values)
    expect(darkBoard.headBg).not.toBe('rgba(0, 0, 0, 0)')
    expect(darkBoard.laneBg).not.toBe('rgba(0, 0, 0, 0)')
    await page.evaluate(() => { delete document.documentElement.dataset.theme })
    await page.context().clearCookies()
  }
})
