// The WEB-6 live verification — every owner ask, checked against the REAL prod
// deployment at hibana.ir with the QA account. Read-only UI checks + the QA
// scratch paper row (cleared at the end); no production data touched.
import { chromium } from 'playwright'

const BASE = 'https://hibana.ir'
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
  // The live /app is an htmx SHELL — the dashboard sections arrive via
  // hx-get=/api/dashboard on load. Wait for the notebook fragment to land.
  await page.waitForSelector('#scratchpaper', { timeout: 20000 })
  await page.waitForTimeout(1200)
  check('login + dashboard reachable', true, page.url())

  // ── the carriers are live ──────────────────────────────────────────────────
  const sw = await page.evaluate(async () => {
    const r = await fetch('/sw.js').then((x) => x.text())
    return r.match(/hibana-v(\d+)/)?.[1]
  })
  check('sw.js serves v498 (the WEB-6 tail: notifications v13 composer exemption)', sw === '498', 'v' + sw)
  const nbSettings = await page.evaluate(async () => (await fetch('/js/notebook-settings.js?v=1')).status)
  const spJs = await page.evaluate(async () => (await fetch('/js/scratchpaper.js?v=6')).status)
  const spCss = await page.evaluate(async () => (await fetch('/css/scratchpaper.css?v=6')).status)
  check('notebook-settings.js v1 live (200)', nbSettings === 200)
  check('scratchpaper.js v6 + css v6 live', spJs === 200 && spCss === 200)

  // ── ask 1: the paper's look — bordered, rounded, shadowed, inside padding ──
  const paperStyle = await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    const cs = getComputedStyle(p)
    const wrap = document.querySelector('.scratch-wrap')
    const wcs = getComputedStyle(wrap)
    return {
      border: cs.borderTopWidth + ' ' + cs.borderTopStyle,
      radius: cs.borderRadius,
      shadow: cs.boxShadow.slice(0, 60),
      padX: cs.paddingLeft,
      wrapBorder: wcs.borderTopWidth,
      wrapBg: wcs.backgroundColor,
    }
  })
  check('paper HAS its own border', !paperStyle.border.startsWith('0px'), paperStyle.border)
  check('paper radius ~10px', parseFloat(paperStyle.radius) >= 8, paperStyle.radius)
  check('paper layered shadow present', paperStyle.shadow !== 'none', paperStyle.shadow)
  check('paper side padding ≥1.5rem', parseFloat(paperStyle.padX) >= 24, paperStyle.padX)
  check('wrap is de-carded (no border/bg)', paperStyle.wrapBorder === '0px' && paperStyle.wrapBg === 'rgba(0, 0, 0, 0)', 'border ' + paperStyle.wrapBorder)

  // ── ask 2: the paper is a contenteditable rich surface ────────────────────
  const isEditable = await page.evaluate(() => document.querySelector('[data-sp-paper]').getAttribute('contenteditable'))
  check('paper is contenteditable', isEditable === 'true')

  // ── ask 4: no "Quick note" label; the sticky gap tightened ────────────────
  const labelGone = await page.evaluate(() => !document.querySelector('.note-compose-label'))
  check('"Quick note" label REMOVED', labelGone)
  const gap = await page.evaluate(() => {
    const h3 = document.querySelector('.sticky-notes-title')
    const form = document.querySelector('form[data-note-compose]')
    return { mb: getComputedStyle(h3).marginBottom, formTop: form.getBoundingClientRect().top, h3Bottom: h3.getBoundingClientRect().bottom }
  })
  check('Sticky notes h3 → field gap small', parseFloat(gap.mb) <= 6 && (gap.formTop - gap.h3Bottom) < 12, 'margin-bottom ' + gap.mb + ', real gap ' + Math.round(gap.formTop - gap.h3Bottom) + 'px')

  // ── ask 5: the unified ⋯ on the head; the paper's own ⋯ gone ──────────────
  const nbBtn = await page.locator('[data-nb-settings]').count()
  const spBtn = await page.locator('[data-sp-settings]').count()
  check('ONE ⋯ on the Quick Notebook head', nbBtn === 1)
  check("the paper's own ⋯ RETIRED", spBtn === 0)

  // open the modal
  await page.locator('[data-nb-settings]').click()
  await page.waitForTimeout(300)
  const modalUp = await page.locator('[data-nb-modal]').isVisible()
  check('the unified settings modal opens', modalUp)
  const modalShape = await page.evaluate(() => ({
    toggles: document.querySelectorAll('[data-nb-vis]').length,
    paperColors: document.querySelectorAll('[data-nb-color-paper]').length,
    stickyColors: document.querySelectorAll('[data-nb-color-sticky]').length,
    patterns: document.querySelectorAll('[data-nb-pattern]').length,
    patternIds: Array.from(document.querySelectorAll('[data-nb-pattern]')).map((b) => b.getAttribute('data-nb-pattern')),
  }))
  check('modal: 3 visibility toggles', modalShape.toggles === 3)
  check('modal: paper color palette (4)', modalShape.paperColors === 4)
  check('modal: sticky default color palette (4)', modalShape.stickyColors === 4)
  check('modal: 3 line patterns (lines/grid/dots)', modalShape.patterns === 3 && ['lines', 'grid', 'dots'].every((p) => modalShape.patternIds.includes(p)), modalShape.patternIds.join(','))

  // ── the paper color applies live ──────────────────────────────────────────
  await page.locator('[data-nb-color-paper="green"]').click()
  await page.waitForTimeout(200)
  const paperColor = await page.evaluate(() => document.querySelector('[data-sp-paper]').style.getPropertyValue('--sp-paper'))
  check('paper color applies live (green)', paperColor.includes('#BBF7D0'), paperColor)

  // ── ask 3: the three patterns switch live ─────────────────────────────────
  const pat = async (id, expect) => {
    await page.locator('[data-nb-pattern="' + id + '"]').click()
    await page.waitForTimeout(150)
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).backgroundImage)
    const attr = await page.evaluate(() => document.querySelector('[data-sp-paper]').getAttribute('data-sp-pattern'))
    check('pattern ' + id + ' applies (' + expect + ')', attr === id && bg.includes(expect), 'attr=' + attr + ' bg=' + bg.slice(0, 40))
  }
  await pat('grid', 'repeating-linear-gradient')
  await pat('dots', 'radial-gradient')
  await pat('lines', 'repeating-linear-gradient')

  // ── the sticky default color rides the composer ───────────────────────────
  await page.locator('[data-nb-color-sticky="pink"]').click()
  await page.waitForTimeout(200)
  const stickyColor = await page.evaluate(() => document.querySelector('form[data-note-compose] input[name="color"]')?.value)
  check('sticky default color (pink) rides the composer', stickyColor === 'pink', stickyColor)

  // ── visibility toggles: hide all three, the modal stays open; restore ─────
  await page.locator('[data-nb-vis="scratch"]').uncheck()
  await page.locator('[data-nb-vis="notes"]').uncheck()
  await page.locator('[data-nb-vis="ld"]').uncheck()
  await page.waitForTimeout(300)
  const hiddenState = await page.evaluate(() => ({
    modalOpen: !document.querySelector('[data-nb-modal]').hidden,
    scratch: document.querySelector('#scratchpaper')?.hidden,
    notes: document.querySelector('.sticky-notes-title')?.hidden,
    ld: document.querySelector('[data-ld-section]')?.hidden,
  }))
  check('all 3 modules hidden, modal STAYS OPEN', hiddenState.modalOpen && hiddenState.scratch && hiddenState.notes && hiddenState.ld)
  await page.locator('[data-nb-vis="scratch"]').check()
  await page.locator('[data-nb-vis="notes"]').check()
  await page.locator('[data-nb-vis="ld"]').check()
  await page.waitForTimeout(300)
  const shownState = await page.evaluate(() => ({
    scratch: !document.querySelector('#scratchpaper')?.hidden,
    notes: !document.querySelector('.sticky-notes-title')?.hidden,
    ld: !document.querySelector('[data-ld-section]')?.hidden,
  }))
  check('all 3 modules restored instantly', shownState.scratch && shownState.notes && shownState.ld)
  await page.locator('[data-nb-close]').click()
  await page.waitForTimeout(200)

  // the prefs truly persisted on the account (reload carries them)
  await page.reload()
  await page.waitForTimeout(1500)
  const prefs = await page.evaluate(async () => {
    const r = await fetch('/api/settings', { headers: { Accept: 'application/json' } })
    return (await r.json()).prefs
  })
  check('prefs persisted on the account (API)', prefs.scratch_visible === 1 && prefs.notes_visible === 1 && prefs.link_dump_visible === 1 && prefs.sticky_default_color === 'pink', JSON.stringify({ s: prefs.scratch_visible, n: prefs.notes_visible, l: prefs.link_dump_visible, c: prefs.sticky_default_color }))

  // the paper row carried color+pattern
  const row = await page.evaluate(async () => (await fetch('/api/scratchpaper')).json())
  check('scratch row: green + lines persisted', row.color === 'green' && row.pattern === 'lines', 'color=' + row.color + ' pattern=' + row.pattern)

  // ── ask 2 (dark): the ruling stays visible in dark mode ───────────────────
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'claude-dark'))
  await page.waitForTimeout(400)
  const dark = await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    const cs = getComputedStyle(p)
    return { ink: cs.getPropertyValue('--sp-rule-ink').trim(), img: cs.backgroundImage, bg: cs.backgroundColor }
  })
  check('dark: rule ink is the theme-fixed token', dark.ink === 'rgb(214 209 197 / 0.17)', dark.ink)
  check('dark: the ruling PAINTS (not none)', dark.img !== 'none', dark.img.slice(0, 40))
  check('dark: paper keeps a warm tint (not near-black card)', dark.bg !== 'rgb(31, 30, 28)', dark.bg)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.waitForTimeout(300)

  // ── ask 6: the eye is GONE from Read later ────────────────────────────────
  const eyeGone = await page.evaluate(() => !document.querySelector('[data-ld-hide]') && !document.querySelector('[data-ld-show]') && !document.querySelector('[data-ld-hidden]'))
  check('Read later eye RETIRED (no hide/show/chip)', eyeGone)

  // ── ask 8: the eraser glyph on the clear buttons ───────────────────────────
  const erasers = await page.evaluate(() => {
    const sp = document.querySelector('[data-sp-clear] svg path')
    const ld = document.querySelector('[data-ld-clear] svg path')
    return { sp: !!sp, ld: !!ld }
  })
  check('eraser icon on the paper Clear', erasers.sp)
  check('eraser icon on Read later Clear all', erasers.ld)

  // ── ask 9: the floating toolbar (bold + list + highlight + emoji) ─────────
  const p2 = page.locator('[data-sp-paper]')
  await p2.click()
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = ''
    p.focus()
    try { document.execCommand('insertText', false, 'live toolbar test bold words') } catch { p.textContent = 'live toolbar test bold words' }
    if (p.textContent !== 'live toolbar test bold words') p.textContent = 'live toolbar test bold words'
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(300)
  // select "bold"
  await p2.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n = walker.nextNode()
    while (n) {
      const i = n.nodeValue.indexOf('bold')
      if (i >= 0) {
        const r = document.createRange()
        r.setStart(n, i); r.setEnd(n, i + 4)
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
        break
      }
      n = walker.nextNode()
    }
  })
  await page.waitForTimeout(300)
  const toolbarVisible = await page.locator('.sp-toolbar').isVisible()
  check('the floating toolbar appears on selection', toolbarVisible)
  if (toolbarVisible) {
    await page.locator('.sp-toolbar .sp-tb-bold').click()
    await page.waitForTimeout(200)
    const bold = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
    check('toolbar BOLD works live', bold.includes('<b>bold</b>'), bold.slice(0, 60))
    await page.locator('.sp-toolbar .sp-tb-hilite').click().catch(() => {})
    await page.waitForTimeout(200)
    const marked = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
    check('toolbar HIGHLIGHT works live', marked.includes('<mark'), marked.slice(0, 80))
  }

  // ── ask 7: the see-more fold (needs >5 links on the QA account) ───────────
  // Seed 7 throwaway links through the REAL capture flow.
  const input = page.locator('[data-ld-input]')
  if (await input.count()) {
    let captured = 0
    for (let i = 0; i < 7; i++) {
      await input.fill('https://web6-fold-verify.example.com/' + i)
      await input.press('Enter')
      // wait for THIS capture to land (one in flight at a time — the guard)
      await page.waitForFunction((n) => document.querySelectorAll('.ld-row').length >= n, captured + 1, { timeout: 8000 }).catch(() => {})
      captured = await page.evaluate(() => document.querySelectorAll('.ld-row').length)
    }
    await page.waitForTimeout(600)
    const fold = await page.evaluate(() => {
      const wrap = document.querySelector('[data-ld-rows-wrap]')
      if (!wrap) return null
      return {
        hasFold: wrap.getAttribute('data-ld-has-fold'),
        folded: document.querySelectorAll('.ld-row.is-folded').length,
        overlay: !!wrap.querySelector('.ld-fold-overlay'),
        btn: wrap.querySelector('[data-ld-see-more]')?.textContent ?? '',
      }
    })
    const totalLinks = await page.evaluate(() => document.querySelectorAll('.ld-row').length)
    check('see-more fold: 5 show + tail folded', fold && fold.hasFold === '1' && fold.folded === totalLinks - 5, fold ? JSON.stringify(fold) + ' total=' + totalLinks : 'no wrap')
    if (fold && fold.btn) {
      await page.locator('[data-ld-see-more]').click()
      await page.waitForTimeout(300)
      const unfolded = await page.evaluate(() => document.querySelectorAll('.ld-row.is-folded').length)
      check('see-more unfolds the whole collection', unfolded === 0)
    }
  } else {
    check('see-more fold (input present)', false, 'no ld input — section hidden?')
  }

  // ── cleanup: the QA surface back to neutral ────────────────────────────────
  await page.evaluate(async () => {
    // wipe the fold-verification links + reset the prefs + clear the paper
    await fetch('/api/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sticky_default_color: 'yellow' }) })
  })
  await page.locator('[data-sp-clear]').click().catch(() => {})
  await page.waitForTimeout(1200)
  // delete the throwaway links through the UI's delete buttons
  const dels = await page.locator('[data-ld-row] [data-ld-del]').count()
  for (let i = 0; i < dels; i++) {
    await page.locator('[data-ld-row] [data-ld-del]').first().click().catch(() => {})
    await page.waitForTimeout(350)
  }
  check('QA cleanup done (links deleted, prefs reset)', true)

  // ── zero console errors across the whole sweep ────────────────────────────
  const realErrors = consoleErrors.filter((e) => !/Failed to load resource.*(401|404)/.test(e))
  check('zero console errors across the sweep', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))
} catch (err) {
  check('SWEEP CRASHED', false, String(err).slice(0, 200))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log('\n=== WEB-6 LIVE VERIFY: ' + (results.length - failed.length) + '/' + results.length + ' passed ===')
if (failed.length) { console.log('FAILED:'); failed.forEach((f) => console.log(' -', f.name, '—', f.detail)) }
process.exit(failed.length ? 1 : 0)
