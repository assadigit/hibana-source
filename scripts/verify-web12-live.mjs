// The WEB-12 live verification — the owner's fifth-polish round (the font pack
// + the moved read-later view + the placeholder fix + the quadrant defaults +
// the softened ruled lines), checked against a REAL deployment with the QA
// account (defaults to DEV: hibana.aliassadi.workers.dev; LIVE_BASE=https://hibana.ir
// for prod). The QA prefs are restored at the end; the quadrant custom names
// (if any) are reset to the NEW defaults via the board's own restore path.
import { chromium } from 'playwright'

const BASE = process.env.LIVE_BASE || 'https://hibana.aliassadi.workers.dev'
const QA_USER = 'qa-test@hibana.ir'
const QA_PASS = 'Hibana-QA-2026!'

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' — ' + detail : ''))
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const consoleErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('pageerror', (e) => consoleErrors.push(e.message))

try {
  // ── login ──────────────────────────────────────────────────────────────────
  await page.addInitScript(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch {} })
  await page.goto(BASE + '/login.html', { waitUntil: 'load' })
  await page.fill('[name="login"]', QA_USER)
  await page.fill('[name="password"]', QA_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 20000 })
  await page.waitForSelector('#scratchpaper', { timeout: 20000 })
  await page.waitForTimeout(1500)
  check('login + dashboard reachable', true, page.url())

  // ── the carrier + the SW ───────────────────────────────────────────────────
  const sw = await page.evaluate(async () => {
    const r = await fetch('/sw.js').then((x) => x.text())
    return r.match(/hibana-v(\d+)/)?.[1]
  })
  check('sw.js serves v505 (the WEB-12 round)', sw === '505', 'v' + sw)
  const css = await page.evaluate(async () => (await fetch('/css/quicknotes.css?v=66').then((r) => r.text())))
  check('quicknotes.css v66 serves the two-slot stack', css.includes('--nb-latin-face') && css.includes('--nb-fa-face'))
  check('quicknotes.css v66 pins the composer placeholder to the app font (#2)', /#notebook \.note-compose-text::placeholder \{ font-family: var\(--font-sans\); \}/.test(css) && css.includes("html[lang='fa'] #notebook .note-compose-text::placeholder { font-family: var(--font-fa); }"))

  // ── the FONT PACK files serve (a spot check of both scripts) ───────────────
  const fontServes = await page.evaluate(async () => {
    const out = []
    for (const f of ['AdabelleHandwriting-Regular.woff2', 'DigiPaeez-Regular.woff2', 'TentangNanti-Regular.woff2']) {
      const r = await fetch('/fonts/' + f)
      out.push({ f, ok: r.ok, len: +(r.headers.get('content-length') || 0) })
    }
    return out
  })
  check('the pack woff2 faces serve (latin + persian)', fontServes.every((x) => x.ok), fontServes.map((x) => x.f + (x.ok ? '✓' : '✗')).join(' '))

  // ── #1 the read-later view setting lives in the settings modal ONLY ────────
  await page.waitForSelector('[data-ld-section]', { timeout: 10000 })
  const headSegmentGone = await page.evaluate(() => document.querySelectorAll('.ld-views, [data-ld-view-btn]').length)
  check('the read-later head segment is GONE (#1)', headSegmentGone === 0, 'found ' + headSegmentGone)
  await page.locator('[data-nb-settings]').click()
  const modal = page.locator('[data-nb-modal]')
  await modal.waitFor({ state: 'visible', timeout: 5000 })
  const latinSel = modal.locator('[data-nb-font-latin-select]')
  const faSel = modal.locator('[data-nb-font-fa-select]')
  check('the settings modal carries the TWO font dropdowns (#3)', (await latinSel.count()) === 1 && (await faSel.count()) === 1)
  const latinLabels = await latinSel.locator('option').allTextContents()
  const faLabels = await faSel.locator('option').allTextContents()
  check('the Latin dropdown offers the legacy five + the pack\'s nine (#3)',
    ['Kalam', 'Patrick Hand', 'Indie Flower', 'Gloria Hallelujah', 'Shadows Into Light', 'Adabelle Handwriting', 'April', 'Baby Doll', 'Daily Diary', 'Handwriting', 'More Sugar Thin', 'Orange Squishy', 'Stanly Bread', 'Tentang Nanti'].every((l) => latinLabels.includes(l)),
    latinLabels.length + ' options')
  check('the Persian dropdown offers the pack\'s six (#3)',
    ['Digi Anil', 'Digi Asra', 'Digi Ein-Ghaf', 'Digi Ghasedak', 'Digi Ravi', 'Paeez'].every((l) => faLabels.includes(l)),
    faLabels.length + ' options')
  const viewSeg = await page.evaluate(() => document.querySelectorAll('[data-nb-modal] [data-nb-ld-view]').length)
  check('the modal carries the read-later VIEW segment (#1)', viewSeg === 3, viewSeg + ' buttons')

  // ── #3 the pair applies LIVE (the composed stack) ──────────────────────────
  await latinSel.selectOption('adabelle')
  await expectPoll(async () => (await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).fontFamily)))
  await faSel.selectOption('paeez')
  await expectPoll(async () => (await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).fontFamily)))
  const paperStack = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).fontFamily)
  check('the paper speaks the LATIN face (#3)', paperStack.includes('Adabelle Handwriting'), paperStack.slice(0, 90))
  check('the paper composes the PERSIAN face into the same stack (#3)', paperStack.includes('Digi Paeez'), paperStack.slice(0, 90))
  // the Persian woff2 actually LOADS (the face answers real Persian glyphs)
  const paeezLoaded = await page.evaluate(async () => {
    try {
      const faces = await document.fonts.load('400 16px "Digi Paeez"', 'سلام')
      return faces.length
    } catch { return 0 }
  })
  check('the Persian face downloads + loads (#3)', paeezLoaded > 0, faces(paeezLoaded))

  // ── #2 the composer's placeholder keeps the app face ───────────────────────
  const phFont = await page.evaluate(() => getComputedStyle(document.querySelector('#notebook .note-compose-text'), '::placeholder').fontFamily)
  check('the composer placeholder does NOT speak the handwriting font (#2)', !phFont.includes('Adabelle') && !phFont.includes('Kalam'), phFont.slice(0, 60))

  // ── #1 the view segment applies live ───────────────────────────────────────
  await modal.locator('[data-nb-ld-view="grid"]').click()
  await expectPoll(async () => (await page.evaluate(() => document.querySelector('[data-ld-section]')?.getAttribute('data-ld-view'))))
  const gridView = await page.evaluate(() => ({
    attr: document.querySelector('[data-ld-section]')?.getAttribute('data-ld-view'),
    display: getComputedStyle(document.querySelector('[data-ld-rows]')).display,
    stored: localStorage.getItem('hibana-ld-view'),
  }))
  check('grid applies live + persists (#1)', gridView.attr === 'grid' && gridView.display === 'grid' && gridView.stored === 'grid', JSON.stringify(gridView))
  await modal.locator('[data-nb-ld-view="list"]').click()
  await expectPoll(async () => (await page.evaluate(() => document.querySelector('[data-ld-section]')?.getAttribute('data-ld-view'))))

  // ── #6 the ruled lines softened ────────────────────────────────────────────
  await page.evaluate(async () => {
    await fetch('/api/scratchpaper', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: '', color: 'yellow', pattern: 'lines', updated_at: new Date().toISOString() }) })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-sp-paper]', { timeout: 15000 })
  await page.waitForTimeout(1200)
  const lines = await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    const cs = getComputedStyle(p)
    return { ink: cs.getPropertyValue('--sp-rule-ink').trim(), img: cs.backgroundImage, gap: cs.getPropertyValue('--sp-rule-gap').trim() }
  })
  check('the ruled lines\' ink softened to 0.15 (#6)', lines.ink === 'rgb(87 83 74 / 0.15)', lines.ink)
  // computed gradients RESOLVE calc(): the stroke width = the LAST px stop (the
  // rule gap) minus the MIDDLE stop (gap − stroke) — 1px now, 2px before.
  const stops = [...lines.img.matchAll(/([0-9.]+)px/g)].map((m) => parseFloat(m[1]))
  const strokePx = stops.length >= 3 ? stops[stops.length - 1] - stops[1] : null
  check('the ruled line is the 1px hairline (#6)', strokePx !== null && Math.abs(strokePx - 1) < 0.15, `stroke=${strokePx}px (stops ${stops.slice(0, 4).join('/')})`)

  // ── #4 the quadrant defaults (reset any custom names via the board's own restore path) ──
  await page.evaluate(async () => {
    for (const q of [1, 2, 3, 4]) {
      await fetch('/api/sadhana/quadrants/' + q, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: null, subtitle: null }) })
    }
  })
  await page.goto(BASE + '/app', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#dashboard-todo, .dash-todo', { timeout: 20000 })
  await page.waitForTimeout(1500)
  const quads = await page.evaluate(() => {
    const grab = (sel) => [...document.querySelectorAll(sel)].map((n) => (n.textContent || '').trim())
    return {
      names: grab('.dash-todo-name, .dash-todo-head .dash-todo-title, [class*="dash-todo"] h4, [class*="dash-todo"] .q-name').filter(Boolean),
      emojis: grab('.quadrant-emoji').filter(Boolean),
      body: document.body.innerText,
    }
  })
  const want = ['Today', 'Urgent', 'No deadline', 'Personal']
  const namesOk = want.every((n) => quads.body.includes(n))
  const emojisOk = ['☀️', '🔥', '♾️', '👤'].every((e) => quads.emojis.includes(e) || quads.body.includes(e))
  check('the to-do quadrant defaults are the four new titles (#4)', namesOk, want.filter((n) => !quads.body.includes(n)).join(',') + ' missing')
  check('the quadrant emojis render (☀️ 🔥 ♾️ 👤) (#4)', emojisOk, quads.emojis.slice(0, 6).join(' '))

  // ── #5 the canvas font menu carries the pack ───────────────────────────────
  await page.goto(BASE + '/canvas.html', { waitUntil: 'domcontentloaded' })
  // the font select sits in the toolbar's TEXT-PROPS cluster — hidden until a
  // text tool is picked (by design); 'attached' is the right wait, and
  // selectOption itself needs no visibility.
  await page.waitForSelector('#canvas-font', { state: 'attached', timeout: 15000 })
  await page.waitForTimeout(1000)
  const canvasMenu = await page.evaluate(() => {
    const sel = document.getElementById('canvas-font')
    const opts = [...sel.querySelectorAll('option')].map((o) => o.value)
    const groups = [...sel.querySelectorAll('optgroup')].map((g) => g.label)
    return { opts, groups, count: opts.length }
  })
  const packSlugs = ['adabelle', 'april', 'baby-doll', 'daily-diary', 'pen-script', 'more-sugar', 'orange-squishy', 'stanly-bread', 'tnanti', 'digi-anil', 'digi-asra', 'digi-ein-ghaf', 'digi-ghasedak', 'digi-ravi', 'paeez']
  check('the canvas font menu carries all 15 pack faces (#5)', packSlugs.every((s) => canvasMenu.opts.includes(s)) && canvasMenu.opts.includes('bebas') && canvasMenu.opts.includes('classic'), canvasMenu.count + ' options')
  check('the canvas menu groups Latin + Persian (#5)', canvasMenu.groups.length === 2, canvasMenu.groups.join(' | '))
  // the pick persists + the woff2 kicks — the select sits in the toolbar's
  // hidden text-props cluster, so the value is set through the DOM + a bubbled
  // change event (the SAME listener path selectOption would take).
  await page.evaluate(() => {
    const sel = document.getElementById('canvas-font')
    sel.value = 'orange-squishy'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForTimeout(400)
  const canvasPick = await page.evaluate(async () => {
    const stored = localStorage.getItem('hibana-font-canvas')
    let loaded = 0
    try { loaded = (await document.fonts.load('400 16px "Orange Squishy"', 'hello')).length } catch {}
    return { stored, loaded }
  })
  check('the canvas pick persists + the face loads (#5)', canvasPick.stored === 'orange-squishy' && canvasPick.loaded > 0, JSON.stringify(canvasPick))
  await page.evaluate(() => {
    const sel = document.getElementById('canvas-font')
    sel.value = 'bebas'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForTimeout(200)

  // ── console errors ─────────────────────────────────────────────────────────
  await page.waitForTimeout(600)
  const realErrors = consoleErrors.filter((e) => !/status of 401/.test(e))
  check('zero console errors across the sweep', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))

  // ── cleanup: the QA prefs restored ─────────────────────────────────────────
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nb_font_latin: 'default', nb_font_fa: 'default' }) })
    try { localStorage.setItem('hibana-ld-view', 'list') } catch {}
    try { localStorage.setItem('hibana-font-canvas', 'bebas') } catch {}
    await fetch('/api/scratchpaper', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: '', color: 'yellow', pattern: 'lines', updated_at: new Date().toISOString() }) })
  })
  check('cleanup: the QA font prefs + paper restored', true)
} catch (err) {
  check('the sweep completed without a fatal error', false, String(err).slice(0, 200))
} finally {
  await browser.close()
}

// tiny helpers (kept local so the script stays dependency-free)
function faces(n) { return n + ' FontFace loaded' }
async function expectPoll(fn) {
  for (let i = 0; i < 20; i++) {
    try {
      const v = await fn()
      if (v) return v
    } catch { /* retry */ }
    await page.waitForTimeout(250)
  }
  return null
}

const failed = results.filter((r) => !r.ok)
console.log('\n' + (failed.length === 0 ? 'ALL PASS' : `${failed.length} FAILED`) + ` (${results.length} checks)`)
process.exit(failed.length === 0 ? 0 : 1)
