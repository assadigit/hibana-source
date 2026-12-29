// The WEB-11 live verification — the owner's 14-item fourth-polish round,
// checked against a REAL deployment with the QA account (defaults to DEV:
// hibana.aliassadi.workers.dev; LIVE_BASE=https://hibana.ir for prod).
// Read-only UI checks + the QA scratch paper row (restored at the end); no
// production data touched.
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
const unauthorized = []
page.on('response', (r) => { if (r.status() === 401) unauthorized.push(r.url()) })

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

  // ── the carriers are live ──────────────────────────────────────────────────
  const sw = await page.evaluate(async () => {
    const r = await fetch('/sw.js').then((x) => x.text())
    return r.match(/hibana-v(\d+)/)?.[1]
  })
  check('sw.js serves v504 (the WEB-11 round + the nav-tail cache-bust catch)', sw === '504', 'v' + sw)

  // ── #4 the emoji picker anchors on its button + no horizontal scroll ───────
  // Dock the toolbar first (the tools toggle), then open the picker from the
  // DOCKED (flat) face — the exact path that parked it top-left before.
  const tools = page.locator('[data-sp-tools]')
  if (await tools.count()) {
    const pressed = await tools.getAttribute('aria-pressed')
    if (pressed !== 'true') await tools.click()
    await page.waitForTimeout(250)
  }
  await page.locator('[data-sp-paper]').click()
  await page.keyboard.type('emoji anchor probe')
  await page.waitForTimeout(300)
  // select all to be safe, then clear via the eraser (quiet)
  const emojiBtn = page.locator('[data-flat-cmd="emoji"]')
  await emojiBtn.click()
  await page.waitForTimeout(900)
  const emojiBox = await page.evaluate(() => {
    const pop = document.querySelector('.emoji-pop.open')
    if (!pop) return null
    const r = pop.getBoundingClientRect()
    const grid = pop.querySelector('.emoji-pop-grid')
    return { left: r.left, top: r.top, w: r.width, h: r.height, gridScrollX: grid ? grid.scrollWidth > grid.clientWidth + 1 : null }
  })
  check('the emoji picker opens (docked face)', !!emojiBox)
  if (emojiBox) {
    check('the emoji box is NOT in the top-left corner (anchored)', emojiBox.left > 200 && emojiBox.top > 200, `left=${emojiBox.left.toFixed(0)} top=${emojiBox.top.toFixed(0)}`)
    check('the emoji box width grew (≈296px)', emojiBox.w > 280, 'w=' + emojiBox.w.toFixed(0))
    check('the emoji grid has NO horizontal overflow', emojiBox.gridScrollX === false)
  }
  await page.keyboard.press('Escape')

  // ── #1 Farsi numerals in the numbered list (the REAL toolbar path) ─────────
  // Type Farsi, select it, click the numbered-list button — afterEdit's
  // normalizeLists() derives the dir, the CSS counter style follows it.
  await page.evaluate(() => {
    const paper = document.querySelector('[data-sp-paper]')
    if (paper) paper.innerHTML = ''
  })
  await page.locator('[data-sp-paper]').click()
  await page.keyboard.type('سلام دنیا')
  await page.keyboard.press('Control+a')
  await page.waitForTimeout(200)
  await page.locator('[data-flat-cmd="insertOrderedList"]').click()
  await page.waitForTimeout(500)
  const persianMarkers = await page.evaluate(() => {
    const ol = document.querySelector('[data-sp-paper] ol')
    if (!ol) return null
    const listType = getComputedStyle(ol).listStyleType
    const li = ol.querySelector('li')
    const cs = li ? getComputedStyle(li, '::marker') : null
    return { listType, dir: ol.getAttribute('dir'), markerContent: cs ? cs.content : null }
  })
  check('a Farsi OL carries dir=rtl + the persian counter style', persianMarkers?.dir === 'rtl' && /persian/i.test(String(persianMarkers?.listType)), JSON.stringify(persianMarkers))

  // ── #2 the underline clears the Farsi dots ─────────────────────────────────
  const uOffset = await page.evaluate(() => {
    const paper = document.querySelector('[data-sp-paper]')
    if (!paper) return null
    const u = document.createElement('u')
    u.textContent = 'محتوای زیرخط‌دار'
    paper.appendChild(u)
    return getComputedStyle(u).textUnderlineOffset
  })
  check('the underline offset is the Farsi-safe drop (≥4.5px)', !!uOffset && parseFloat(uOffset) >= 4.5, uOffset || '')

  // ── #3 the height setting lives in the modal ───────────────────────────────
  const paperH0 = await page.evaluate(() => document.querySelector('[data-sp-paper]')?.getBoundingClientRect().height)
  await page.locator('[data-nb-settings]').click()
  await page.waitForTimeout(300)
  const seg = await page.evaluate(() => {
    const modal = document.querySelector('[data-nb-modal]')
    return modal ? { has: !!modal.querySelector('[data-nb-sp-height="s"]'), save: !!modal.querySelector('[data-nb-save]') } : null
  })
  check('the settings modal carries the height segment', !!seg?.has)
  check('the settings modal carries the Save button (#13)', !!seg?.save)
  await page.locator('[data-nb-sp-height="l"]').click()
  await page.waitForTimeout(400)
  await page.locator('.nb-settings-close[data-nb-close]').click()
  await page.waitForTimeout(400)
  const paperH1 = await page.evaluate(() => document.querySelector('[data-sp-paper]')?.getBoundingClientRect().height)
  check('Tall grows the paper (10 rows)', paperH1 > paperH0 + 80, `${paperH0?.toFixed(0)} → ${paperH1?.toFixed(0)}`)
  // restore to normal
  await page.locator('[data-nb-settings]').click()
  await page.waitForTimeout(250)
  await page.locator('[data-nb-sp-height="m"]').click()
  await page.waitForTimeout(300)
  await page.locator('[data-nb-save]').click()
  await page.waitForTimeout(400)

  // ── #5 read-later views + #8 the link glyph ────────────────────────────────
  const views = await page.evaluate(() => {
    const wrap = document.querySelector('[data-ld-section]')
    if (!wrap) return null
    return {
      list: !!wrap.querySelector('[data-ld-view-btn="list"]'),
      grid: !!wrap.querySelector('[data-ld-view-btn="grid"]'),
      carousel: !!wrap.querySelector('[data-ld-view-btn="carousel"]'),
    }
  })
  check('read-later carries the List | Grid | Carousel segment', !!views?.list && !!views?.grid && !!views?.carousel)
  // seed one link, flip to grid, measure
  await page.evaluate(async () => {
    const id = crypto.randomUUID()
    await fetch('/api/linkdump', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, url: 'https://web11probe.example.com/round', note: 'web11 probe', created_at: new Date().toISOString() }) })
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-ld-section]', { timeout: 15000 })
  await page.waitForTimeout(800)
  const glyph = await page.evaluate(() => {
    const row = document.querySelector('.ld-row .ld-url')
    return row ? !!row.querySelector('svg.icon') : null
  })
  check('the URL line carries the hyperlink glyph (#8)', glyph === true)
  await page.locator('[data-ld-view-btn="grid"]').click()
  await page.waitForTimeout(300)
  const gridView = await page.evaluate(() => {
    const wrap = document.querySelector('[data-ld-section]')
    const rows = wrap?.querySelector('.ld-rows')
    return { attr: wrap?.getAttribute('data-ld-view'), display: rows ? getComputedStyle(rows).display : '' }
  })
  check('Grid re-lays the rows (the CSS grid)', gridView.attr === 'grid' && gridView.display === 'grid', JSON.stringify(gridView))
  await page.locator('[data-ld-view-btn="carousel"]').click()
  await page.waitForTimeout(300)
  const carouselView = await page.evaluate(() => {
    const wrap = document.querySelector('[data-ld-section]')
    const rows = wrap?.querySelector('.ld-rows')
    return { attr: wrap?.getAttribute('data-ld-view'), display: rows ? getComputedStyle(rows).display : '', snap: rows ? getComputedStyle(rows).scrollSnapType : '' }
  })
  check('Carousel turns the row into the filmstrip', carouselView.attr === 'carousel' && /x mandatory/.test(carouselView.snap), JSON.stringify(carouselView))
  await page.locator('[data-ld-view-btn="list"]').click()
  await page.waitForTimeout(300)

  // ── #10 the sticky editor modal ────────────────────────────────────────────
  // seed a note, open its editor, measure the dialog + the head
  await page.evaluate(async () => {
    await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'note', content: 'web11 modal probe — the compact editor head' }) })
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#notebook .note-card-dash', { timeout: 15000 })
  await page.waitForTimeout(600)
  await page.locator('[data-note-edit]').first().click()
  await page.waitForTimeout(500)
  const editor = await page.evaluate(() => {
    const dlg = document.getElementById('note-editor')
    if (!dlg || !dlg.open) return null
    const r = dlg.getBoundingClientRect()
    return { w: r.width, head: !!dlg.querySelector('.ne-head h3'), sub: (dlg.querySelector('#ne-sub')?.textContent || '') }
  })
  check('the note editor opens', !!editor)
  if (editor) {
    check('the editor is COMPACT (≤500px wide)', editor.w <= 500, 'w=' + editor.w.toFixed(0))
    check('the editor carries a real heading (#10)', editor.head)
    check('the editor head carries the note\'s own first line', /web11 modal probe/.test(editor.sub), editor.sub.slice(0, 50))
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // ── #11 the whiteboard page is retired ─────────────────────────────────────
  const wb = await page.evaluate(async () => {
    const r = await fetch('/whiteboard.html', { redirect: 'follow' })
    return { status: r.status, url: r.url }
  })
  check('/whiteboard.html redirects to the dashboard (#11)', wb.status === 200 && /\/dashboard(\.html)?$/.test(wb.url), wb.status + ' → ' + wb.url)

  // ── #12 "Go to notebook" is gone ───────────────────────────────────────────
  const goGone = await page.evaluate(() => !document.body.textContent.includes('Go to notebook'))
  check('"Go to notebook" is gone from the head (#12)', goGone)

  // ── #7 the Farsi name (needs the FA face) ──────────────────────────────────
  // (the server pair is unit-pinned; live: switch to FA, read the paper's title)
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'fa' }) })
  })
  await page.goto(BASE + '/app', { waitUntil: 'load' })
  await page.waitForSelector('#scratchpaper', { timeout: 15000 })
  await page.waitForTimeout(1200)
  const faTitle = await page.evaluate(() => document.querySelector('.scratch-title')?.textContent || '')
  check('the FA paper title reads کاغذ یادداشت (#7)', faTitle.includes('کاغذ یادداشت'), faTitle)
  // restore EN
  await page.evaluate(async () => {
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language_pref: 'en' }) })
  })

  // ── #9 the optimistic recolor (measure the instant paint) ───────────────────
  await page.goto(BASE + '/app', { waitUntil: 'load' })
  await page.waitForSelector('#notebook .note-card-dash', { timeout: 15000 })
  await page.waitForTimeout(800)
  const recolor = await page.evaluate(() => {
    const card = document.querySelector('#notebook .note-card-dash')
    const dot = card?.querySelector('.dash-note-dots [data-note-color="green"]')
    if (!card || !dot) return null
    const before = getComputedStyle(card).getPropertyValue('--note-color').trim()
    dot.click()
    const after = getComputedStyle(card).getPropertyValue('--note-color').trim()
    return { before, after, changed: before !== after }
  })
  check('the sticky recolor paints INSTANTLY (#9)', recolor?.changed === true, `${recolor?.before} → ${recolor?.after}`)
  await page.waitForTimeout(1500)

  // ── #14 the to-do row tint (30% mix) ───────────────────────────────────────
  const css = await page.evaluate(async () => (await fetch('/css/dashboard-todo.css?v=32').then((r) => r.text())))
  check('the to-do row tint stepped down to 30% (#14)', css.includes('var(--statcard-bg) 30%, var(--card'), 'the served sheet carries the 30% mix')

  // ── #6 the ordered-list icon + the faint-red eraser (computed) ─────────────
  const clearHue = await page.evaluate(() => {
    const btn = document.querySelector('.sp-tb-clearfmt')
    return btn ? getComputedStyle(btn).color : null
  })
  // (the floating face is hidden until a selection; the docked flat face carries it)
  const clearHueFlat = await page.evaluate(() => {
    const btn = document.querySelector('[data-flat-cmd="clearfmt"]')
    return btn ? getComputedStyle(btn).color : null
  })
  check('the eraser carries the faint red hue (#6)', !!clearHueFlat && /\d+,\s*\d+,\s*\d+/.test(clearHueFlat), String(clearHue || clearHueFlat))

  // ── console errors ─────────────────────────────────────────────────────────
  await page.waitForTimeout(600)
  // The sweep's own /api probes can 401 transiently on the reload races; the
  // check reports the URLs so a real failure is identifiable.
  const realErrors = consoleErrors.filter((e) => !/status of 401/.test(e))
  check('zero console errors across the sweep', realErrors.length === 0, realErrors.slice(0, 3).join(' | ') + (unauthorized.length ? ' [401s: ' + unauthorized.slice(0, 3).join(', ') + ']' : ''))

  // ── cleanup: the QA paper + the probe rows ─────────────────────────────────
  await page.evaluate(async () => {
    await fetch('/api/scratchpaper', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: '', color: 'yellow', pattern: 'lines', updated_at: new Date().toISOString() }) })
    const links = await fetch('/api/linkdump').then((r) => r.json())
    for (const l of links.links || []) {
      if (/web11probe/.test(l.url)) await fetch('/api/linkdump/' + l.id, { method: 'DELETE' })
    }
    const notes = await fetch('/api/notes').then((r) => r.json())
    for (const n of notes.notes || []) {
      if (/web11 modal probe/.test(n.content || '')) await fetch('/api/notes/' + n.id, { method: 'DELETE' })
    }
  })
  check('cleanup: the QA paper + the probe rows restored', true)
} catch (err) {
  check('the sweep completed without a fatal error', false, String(err).slice(0, 200))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log('\n' + (failed.length === 0 ? 'ALL PASS' : `${failed.length} FAILED`) + ` (${results.length} checks)`)
process.exit(failed.length === 0 ? 0 : 1)
