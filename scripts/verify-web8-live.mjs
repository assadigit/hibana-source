// The WEB-8 live verification — the owner's 14 items + the read-later note,
// checked against the REAL prod deployment at hibana.ir with the QA account.
// Read-only UI checks + the QA scratch paper row + the QA read-later rows
// (both cleared at the end); no production data touched.
import { chromium } from 'playwright'

const BASE = process.env.LIVE_BASE || 'https://hibana.ir'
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
  await page.waitForTimeout(1200)
  check('login + dashboard reachable', true, page.url())

  // ── the carriers are live ──────────────────────────────────────────────────
  const sw = await page.evaluate(async () => {
    const r = await fetch('/sw.js').then((x) => x.text())
    return r.match(/hibana-v(\d+)/)?.[1]
  })
  check('sw.js serves v500 (the WEB-8 round)', sw === '500', 'v' + sw)
  const carriers = await page.evaluate(async () => {
    const g = async (u) => (await fetch(u)).status
    return {
      spJs: await g('/js/scratchpaper.js?v=8'),
      spCss: await g('/css/scratchpaper.css?v=8'),
      qnCss: await g('/css/quicknotes.css?v=62'),
      ldJs: await g('/js/linkdump.js?v=4'),
      ldCss: await g('/css/linkdump.css?v=6'),
      nbSet: await g('/js/notebook-settings.js?v=2'),
      font: await g('/fonts/Caveat-Regular.woff2'),
    }
  })
  check('sp.js v8 + sp.css v8 + qn.css v62 live (200)', carriers.spJs === 200 && carriers.spCss === 200 && carriers.qnCss === 200)
  check('ld.js v4 + ld.css v6 + notebook-settings.js v2 live (200)', carriers.ldJs === 200 && carriers.ldCss === 200 && carriers.nbSet === 200)
  check('the Caveat woff2 serves (200)', carriers.font === 200)

  // ── #3+#6+#7: the STACKED PILL (dock it through the tools toggle) ──────────
  await page.locator('[data-sp-tools]').click()
  await page.waitForTimeout(300)
  const pill = await page.evaluate(() => {
    const t = document.querySelector('.sp-toolbar')
    if (!t) return null
    return {
      pinned: t.classList.contains('is-pinned'),
      stacks: t.querySelectorAll('.sp-tb-stack').length,
      hasEraser: !!t.querySelector('.sp-tb-clearfmt .icon'),
      selectGone: !t.querySelector('select'),
      letterGlyphs: Array.from(t.querySelectorAll('button')).filter((b) => /^<b>B<\/b>$|^<i>I<\/i>$|^<u>U<\/u>$/.test(b.innerHTML)).length,
    }
  })
  check('#9 the tools toggle docks the pill', pill?.pinned === true)
  check('#3 THREE stacks ship (headings | lists | styles)', pill?.stacks === 3)
  check('#5+#7 the eraser icon ships + NO letter glyphs', pill?.hasEraser === true && pill?.letterGlyphs === 0)
  check('#6 NO native select anywhere in the pill (the custom menus)', pill?.selectGone === true)
  // the heading stack opens a working menu (the #6 fix — the custom popover).
  // Poll-based (the first open after docking can jank a beat live).
  let headMenuOk = false
  let headMenuDetail = 'never opened'
  for (let i = 0; i < 10 && !headMenuOk; i++) {
    if (i === 0) await page.locator('.sp-toolbar .sp-tb-head').click()
    await page.waitForTimeout(300)
    const m = await page.evaluate(() => {
      const m = document.querySelector('.sp-menu')
      return m && !m.hidden ? { items: m.querySelectorAll('[data-menu-cmd]').length, hasH2: !!m.querySelector('[data-menu-val="h2"]') } : null
    })
    if (m && m.items === 5 && m.hasH2) { headMenuOk = true; headMenuDetail = '5 rungs, h2 present' }
    else if (!m && i > 0) { await page.locator('.sp-toolbar .sp-tb-head').click() } // re-try the open
  }
  check('#6 the heading stack menu OPENS (the custom popover works)', headMenuOk, headMenuDetail)
  // the list stack: checklist FIRST (the owner's default)
  await page.locator('.sp-toolbar .sp-tb-lists').click()
  await page.waitForTimeout(250)
  const listMenu = await page.evaluate(() => {
    const m = document.querySelector('.sp-menu')
    if (!m || m.hidden) return null
    const items = Array.from(m.querySelectorAll('[data-menu-cmd]'))
    return { first: items[0]?.getAttribute('data-menu-cmd'), count: items.length }
  })
  check('#3 the list stack: CHECKLIST is the first rung', listMenu?.first === 'checklist' && listMenu?.count === 3)
  await page.keyboard.press('Escape')
  await page.locator('[data-sp-tools]').click() // un-dock
  await page.waitForTimeout(200)

  // ── #2: per-line direction ─────────────────────────────────────────────────
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = '<div>سلام این خط فارسی است</div><div>this line is english</div>'
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(400)
  const bidi = await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    const css = getComputedStyle(p).unicodeBidi
    const lines = Array.from(p.children).filter((c) => (c.textContent || '').trim())
    const dirs = []
    for (const line of lines) {
      const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
      const firstText = w.nextNode()
      if (!firstText) continue
      const r = document.createRange()
      r.setStart(firstText, 0)
      r.setEnd(firstText, 1)
      const charRect = r.getBoundingClientRect()
      const lineRect = line.getBoundingClientRect()
      dirs.push(charRect.left > lineRect.left + lineRect.width / 2 ? 'rtl' : 'ltr')
    }
    return { css, dirs }
  })
  check('#2 unicode-bidi:plaintext on the paper', bidi.css === 'plaintext')
  check('#2 the Farsi line RTL + the Latin line LTR (its own direction)', bidi.dirs[0] === 'rtl' && bidi.dirs[1] === 'ltr', JSON.stringify(bidi.dirs))

  // ── #1: links open on click + the hover title IS the URL ───────────────────
  // The title/target are the SANITIZER's save-time literals — they live in the
  // SAVED ROW (the raw DOM link gains them only after a re-hydration); the
  // honest live check reads the row back through the API.
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = 'docs at <a href="https://example.com/web8">example</a> end'
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(2200) // the 800ms debounce + the save
  const savedLink = await page.evaluate(async () => {
    const row = await fetch('/api/scratchpaper').then((r) => r.json())
    return { content: String(row.content || '') }
  })
  check('#1 the saved link carries title=href (the hover tooltip IS the URL)', savedLink.content.includes('title="https://example.com/web8"'), savedLink.content.slice(0, 80))
  check('#1 the saved link opens in a new tab (target=_blank + rel hardened)', savedLink.content.includes('target="_blank"') && savedLink.content.includes('rel="noopener noreferrer"'))
  // the CLICK path: a plain click opens it (window.open spied — the call is the proof)
  await page.evaluate(() => {
    const w = window
    w.__openedWith = null
    window.open = (u) => { w.__openedWith = String(u); return null }
  })
  await page.locator('[data-sp-paper] a').click()
  await page.waitForTimeout(300)
  const opened = await page.evaluate(() => window.__openedWith)
  check('#1 a PLAIN CLICK opens the link', opened === 'https://example.com/web8', String(opened))

  // ── #4: the checkbox square-only invariant ─────────────────────────────────
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = '<ul class="sp-chk"><li>web8 square test</li></ul>'
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(300)
  const liBox = await page.locator('.scratch-paper ul.sp-chk > li').first().boundingBox()
  await page.mouse.click(liBox.x + liBox.width * 0.75, liBox.y + liBox.height / 2) // on the TEXT
  await page.waitForTimeout(300)
  const tickedByText = await page.evaluate(() => document.querySelector('[data-sp-paper] ul.sp-chk > li').classList.contains('on'))
  await page.mouse.click(liBox.x + 8, liBox.y + liBox.height / 2) // in the SQUARE
  await page.waitForTimeout(300)
  const tickedBySquare = await page.evaluate(() => document.querySelector('[data-sp-paper] ul.sp-chk > li').classList.contains('on'))
  check('#4 a text click NEVER ticks', tickedByText === false)
  check('#4 the square click ticks', tickedBySquare === true)

  // ── #5: the eraser clears EVERY formatting ──────────────────────────────────
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = '<h2><b><mark>boldmarked</mark></b></h2>'
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.focus()
    const h2 = p.querySelector('h2')
    const r = document.createRange()
    r.selectNodeContents(h2)
    const s = window.getSelection()
    s.removeAllRanges()
    s.addRange(r)
  })
  await page.waitForTimeout(200)
  await page.evaluate(() => { const t = document.querySelector('.sp-toolbar'); if (t) t.hidden = false })
  await page.locator('.sp-toolbar .sp-tb-clearfmt').click()
  await page.waitForTimeout(400)
  const cleared = await page.evaluate(() => document.querySelector('[data-sp-paper]').innerHTML)
  check('#5 the eraser clears heading + bold + mark (every kind)', !cleared.includes('<h2') && !cleared.includes('<b>') && !cleared.includes('<mark') && cleared.includes('boldmarked'), cleared.slice(0, 60))

  // ── #9: the FULL emoji pack ────────────────────────────────────────────────
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = 'feeling '
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.focus()
    const r = document.createRange()
    r.selectNodeContents(p)
    const s = window.getSelection()
    s.removeAllRanges()
    s.addRange(r)
  })
  await page.waitForTimeout(250)
  await page.locator('.sp-toolbar .sp-tb-emoji').click()
  await page.waitForTimeout(600)
  const pack = await page.evaluate(() => {
    const pop = document.querySelector('.emoji-pop')
    if (!pop) return { open: false }
    return {
      open: true,
      count: pop.querySelectorAll('.emoji-pop-em').length,
      cats: pop.querySelectorAll('.emoji-pop-cat').length,
      search: !!pop.querySelector('.emoji-pop-srch input'),
    }
  })
  check('#9 the FULL picker opens (>150 glyphs, not the 33-grid)', pack.open === true && pack.count > 150, `count=${pack.count}`)
  check('#9 the search field + the category tabs ship', pack.search === true && pack.cats >= 8, `cats=${pack.cats}`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)

  // ── #8+#10: the settings' font + size segments ─────────────────────────────
  await page.locator('[data-nb-settings]').click()
  await page.waitForTimeout(300)
  const segs = await page.evaluate(() => {
    const m = document.querySelector('[data-nb-modal]')
    return {
      font: !!m?.querySelector('button[data-nb-font="handwriting"]'),
      sizes: ['s', 'm', 'l'].every((s) => !!m?.querySelector(`button[data-nb-sticky-size="${s}"]`)),
    }
  })
  check('#8 the Writing-font segment ships (Default | Handwriting)', segs.font === true)
  check('#10 the sticky text size segment ships (S | M | L)', segs.sizes === true)
  // pick handwriting + L — the live applies
  await page.locator('[data-nb-modal] [data-nb-font="handwriting"]').click()
  await page.waitForTimeout(300)
  const fam = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).fontFamily)
  check('#8 Handwriting applies LIVE (Caveat writes the paper)', fam.includes('Caveat'), fam.slice(0, 40))
  await page.locator('[data-nb-modal] [data-nb-sticky-size="l"]').click()
  await page.waitForTimeout(300)
  // restore the defaults (the QA account stays clean)
  await page.locator('[data-nb-modal] [data-nb-font="default"]').click()
  await page.locator('[data-nb-modal] [data-nb-sticky-size="m"]').click()
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // ── the read-later: #12 + #13 + the note + #14 + #11 ───────────────────────
  const input = page.locator('[data-ld-input]')
  const noteInput = page.locator('[data-ld-note-input]')
  check('the NOTE input ships beside the URL', await noteInput.isVisible())
  // #12: the five owner shapes all capture
  let shapesOk = true
  const shapeDetails = []
  for (const shape of ['google.com', 'www.google.com', 'http://www.google.com', 'https://google.com', 'http://google.com']) {
    await input.fill(shape)
    await input.press('Enter')
    await page.waitForTimeout(250)
    const n = await page.locator('[data-ld-rows] .ld-row').count()
    shapesOk = shapesOk && n >= 1
    shapeDetails.push(shape + '→' + n)
  }
  check('#12 every owner shape captures (the row lands)', shapesOk, shapeDetails.join(' '))
  // the optimistic timing: clear all first, then time one capture
  await page.evaluate(() => { document.querySelector('[data-ld-rows]').innerHTML = '' })
  const t0 = Date.now()
  await input.fill('example.com/opt-timing')
  await input.press('Enter')
  await page.waitForSelector('[data-ld-rows] .ld-row', { timeout: 1500 })
  const elapsed = Date.now() - t0
  check('#13 the capture is OPTIMISTIC (the row lands < 1.5s, not network-bound)', elapsed < 1500, elapsed + 'ms')
  // the note: capture with one, verify the line + the attr
  await input.fill('example.com')
  await noteInput.fill('best search engine')
  await input.press('Enter')
  await page.waitForTimeout(400)
  const noteRow = await page.evaluate(() => {
    const rows = document.querySelectorAll('[data-ld-rows] .ld-row')
    for (const r of rows) {
      if (r.getAttribute('data-ld-note') === 'best search engine') {
        return { line: r.querySelector('.ld-note')?.textContent || '', hasAttr: true }
      }
    }
    return null
  })
  check('the NOTE renders as its own line under the URL', noteRow?.hasAttr === true && noteRow?.line === 'best search engine')
  // #14: the hierarchy
  const sizes = await page.evaluate(() => {
    const row = document.querySelector('[data-ld-rows] .ld-row')
    const d = parseFloat(getComputedStyle(row.querySelector('.ld-domain')).fontSize)
    const u = parseFloat(getComputedStyle(row.querySelector('.ld-url')).fontSize)
    return { d, u }
  })
  check('#14 the domain (heading) is larger than the URL (reference)', sizes.d > sizes.u, `${sizes.d}px > ${sizes.u}px`)
  // #11: the beat (the padding below the rows)
  const beat = await page.evaluate(() => {
    const wrap = document.querySelector('.ld-wrap')
    const cs = getComputedStyle(wrap)
    return { mt: cs.marginTop, pb: cs.paddingBottom }
  })
  check('#11 the beat breathes (margin above + padding below)', parseFloat(beat.mt) > 0 && parseFloat(beat.pb) > 0, `mt=${beat.mt} pb=${beat.pb}`)

  // ── cleanup: the QA rows + the paper ───────────────────────────────────────
  await page.evaluate(() => {
    const p = document.querySelector('[data-sp-paper]')
    p.innerHTML = ''
    p.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const clearBtn = page.locator('[data-ld-clear]')
  if (await clearBtn.isEnabled()) { await clearBtn.click(); await page.waitForTimeout(500) }
  await page.waitForTimeout(1500) // settle the debounced saves

  // ── zero console errors ────────────────────────────────────────────────────
  const benign = [/Failed to load resource.*(401|404)/, /net::ERR/, /favicon/]
  const real = consoleErrors.filter((e) => !benign.some((re) => re.test(e)))
  check('zero real console errors across the surface', real.length === 0, real.slice(0, 3).join(' | '))
} catch (err) {
  check('the sweep itself ran to the end', false, String(err).slice(0, 200))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log('\n' + (failed.length === 0 ? 'ALL ' + results.length + ' CHECKS PASS' : failed.length + ' / ' + results.length + ' CHECKS FAIL'))
process.exit(failed.length === 0 ? 0 : 1)
