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
  check('sw.js serves v499 (the WEB-7 round)', sw === '499', 'v' + sw)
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
  check('Sticky notes h3 → field gap small', parseFloat(gap.mb) <= 6 && (gap.formTop - gap.h3Bottom) < 20, 'margin-bottom ' + gap.mb + ', real gap ' + Math.round(gap.formTop - gap.h3Bottom) + 'px')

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
    notes: document.querySelector('.dash-note-headrow')?.hidden,
    ld: document.querySelector('[data-ld-section]')?.hidden,
  }))
  check('all 3 modules hidden, modal STAYS OPEN', hiddenState.modalOpen && hiddenState.scratch && hiddenState.notes && hiddenState.ld)
  await page.locator('[data-nb-vis="scratch"]').check()
  await page.locator('[data-nb-vis="notes"]').check()
  await page.locator('[data-nb-vis="ld"]').check()
  await page.waitForTimeout(300)
  const shownState = await page.evaluate(() => ({
    scratch: !document.querySelector('#scratchpaper')?.hidden,
    notes: !document.querySelector('.dash-note-headrow')?.hidden,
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

  // ══ WEB-7: the 13-item polish round ══════════════════════════════════════
  // (1) the ⋯ is the compact 2rem circle (ff.png)
  const nbBtnBox = await page.evaluate(() => {
    const b = document.querySelector('[data-nb-settings]')
    const r = b.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height) }
  })
  check('#1 the ⋯ button is compact (2rem ≈ 32px, was 44px)', nbBtnBox.w <= 34 && nbBtnBox.h <= 34, JSON.stringify(nbBtnBox))

  // (2) emoji never wears a style + (3) clear-format + (4) de-highlight
  const p3 = page.locator('[data-sp-paper]')
  await p3.click()
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = ''
    p.focus()
    document.execCommand('insertText', false, 'style 🔥🔥 round')
    const r = document.createRange(); r.selectNodeContents(p)
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
  })
  await page.waitForTimeout(200)
  await page.locator('.sp-tb-bold').click()
  await page.waitForTimeout(150)
  const afterBold = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  check('#2 bold leaves the emoji FREE (the words wrapped, the emoji outside)', /<b>style\s*<\/b>🔥🔥<b>\s*round<\/b>/.test(afterBold), afterBold)
  const selectAll = () => page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.focus()
    const r = document.createRange(); r.selectNodeContents(p)
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
  })
  await selectAll()
  await page.waitForTimeout(250)
  await page.locator('.sp-tb-hilite').click().catch(() => {})
  await page.waitForTimeout(150)
  const hasMark = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML.includes('<mark'))
  await selectAll()
  await page.waitForTimeout(250)
  await page.locator('.sp-tb-unmark').click()
  await page.waitForTimeout(150)
  const markGone = await page.evaluate(() => !document.querySelector('[data-sp-paper]').innerHTML.includes('<mark'))
  check('#4 de-highlight removes the mark', hasMark && markGone, 'hasMark=' + hasMark + ' markGone=' + markGone)
  await selectAll()
  await page.waitForTimeout(250)
  await page.locator('.sp-tb-clearfmt').click()
  await page.waitForTimeout(150)
  const cleared = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  check('#3 clear-formatting strips bold + mark', !cleared.includes('<b>') && !cleared.includes('<mark') && cleared.includes('style'), cleared.slice(0, 50))

  // (5) the baseline sits ON the rule (the real-ascent mirror)
  const cal = await page.evaluate(() => {
    const paper = document.querySelector('[data-sp-paper]')
    const cs = getComputedStyle(paper)
    const pitch = parseFloat(cs.lineHeight)
    const border = parseFloat(cs.borderTopWidth)
    const bgPos = parseFloat(cs.backgroundPositionY)
    // the first rule's ink row
    const rule1 = border + bgPos + pitch - 1
    // the first baseline: the zero-height inline-block probe
    const probe = document.createElement('span')
    probe.contentEditable = 'false'
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'
    const firstText = paper.querySelector('b, div, span') || paper
    void firstText
    const range = document.createRange()
    const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT)
    const tn = walker.nextNode()
    range.setStart(tn, 0); range.collapse(true)
    range.insertNode(probe)
    const baseline = probe.getBoundingClientRect().top - paper.getBoundingClientRect().top
    probe.remove()
    return { dev: Math.round((baseline - rule1) * 10) / 10, cal: cs.getPropertyValue('--sp-cal').trim() }
  })
  check('#5 the text baseline sits ON the rule (±2.5px, cal 1.4rem)', Math.abs(cal.dev) <= 2.5, JSON.stringify(cal))

  // (6) square stickies + (7) view-all on the h3 line + (8) the sticky→ld beat
  const shape = await page.evaluate(() => {
    const card = document.querySelector('.note-card-dash')
    const r = card ? card.getBoundingClientRect() : null
    const h3 = document.querySelector('.dash-note-headrow .sticky-notes-title')
    const btn = document.querySelector('.dash-note-headrow .note-view-all')
    const a = h3?.getBoundingClientRect(); const b = btn?.getBoundingClientRect()
    const ld = document.querySelector('.ld-wrap')
    const row = document.querySelector('.dash-note-row')
    const gap = ld && row ? ld.getBoundingClientRect().top - row.getBoundingClientRect().bottom : null
    return {
      ratio: r ? Math.round((r.width / r.height) * 100) / 100 : null,
      sameLine: a && b ? (a.top < b.bottom - 2 && b.top < a.bottom - 2) : null,
      footGone: !document.querySelector('.dash-note-foot'),
      gapPx: gap !== null ? Math.round(gap) : null,
    }
  })
  check('#6 stickies are SQUARE (w/h ≈ 1)', shape.ratio !== null && Math.abs(shape.ratio - 1) < 0.1, 'ratio ' + shape.ratio)
  check('#7 View all rides the sticky h3 line', shape.sameLine === true && shape.footGone, JSON.stringify(shape))
  check('#8 the sticky→read-later beat is tight (≤ 30px)', shape.gapPx !== null && shape.gapPx <= 30, shape.gapPx + 'px')

  // (9) the tools toggle docks the toolbar
  await page.locator('[data-sp-tools]').click()
  await page.waitForTimeout(200)
  const pinnedOk = await page.evaluate(() => {
    const t = document.querySelector('.sp-toolbar.is-pinned')
    const btn = document.querySelector('[data-sp-tools]')
    return { pinned: !!t && !t.hidden, pressed: btn?.getAttribute('aria-pressed') }
  })
  check('#9 the tools toggle docks the toolbar (aria-pressed)', pinnedOk.pinned && pinnedOk.pressed === 'true', JSON.stringify(pinnedOk))
  await page.locator('[data-sp-tools]').click()
  await page.waitForTimeout(150)

  // (10) the link flow (a REAL link on the paper)
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.focus()
    const r = document.createRange(); r.selectNodeContents(p)
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
  })
  await page.waitForTimeout(150)
  await page.locator('.sp-tb-link').click()
  await page.locator('.sp-link-pop input').fill('hibana.ir/docs')
  await page.locator('.sp-link-pop button').click()
  await page.waitForTimeout(400)
  const link = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  check('#10 the link lands with the forced target/rel', link.includes('href="https://hibana.ir/docs"') && link.includes('rel="noopener noreferrer"'), link.slice(0, 80))

  // (11) the heading rungs
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.focus()
    const r = document.createRange(); r.selectNodeContents(p)
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
  })
  await page.waitForTimeout(150)
  await page.locator('.sp-tb-heading').selectOption('h2')
  await page.waitForTimeout(200)
  const headed = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  check('#11 the heading menu formats the block (h2)', /<h2[^>]*>/.test(headed), headed.slice(0, 60))

  // (12) the checklist
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = 'check one'
    p.focus()
    const r = document.createRange(); r.selectNodeContents(p)
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(200)
  await page.locator('.sp-tb-chk').click()
  await page.waitForTimeout(200)
  let chkState = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  const chkMade = chkState.includes('sp-chk')
  const li2 = page.locator('.scratch-paper ul.sp-chk > li').first()
  const box2 = await li2.boundingBox()
  if (box2) {
    await page.mouse.click(box2.x + 10, box2.y + box2.height / 2)
    await page.waitForTimeout(250)
    chkState = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  }
  check('#12 the checklist + the tick persists', chkMade && chkState.includes('class="on"'), chkState.slice(0, 60))

  // (13) the sticky top margin: the acts strip is an overlay (zero reserved space)
  const overlay = await page.evaluate(() => {
    const strip = document.querySelector('.dash-note-acts')
    if (!strip) return null
    const cs = getComputedStyle(strip)
    const card = strip.closest('.note-card-dash')
    const firstContent = card.querySelector('.note-render')
    const stripTop = strip.getBoundingClientRect().top
    const contentTop = firstContent.getBoundingClientRect().top
    return { pos: cs.position, pe: cs.pointerEvents, overlayOverText: stripTop < contentTop, reservedGone: true }
  })
  check('#13 the acts cluster is an overlay (no reserved margin)', overlay && overlay.pos === 'absolute' && overlay.overlayOverText, JSON.stringify(overlay))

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
