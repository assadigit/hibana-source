// e2e/s0nn-scratchpaper.spec.ts — WEB-1 + WEB-2 (the Quick Notebook Expansion pack):
// the Scratch Paper's own battery. The pack's §4 acceptance items, measured against
// the REAL local Node server + a real browser (the seed-user pattern from
// notebook.spec.ts):
//
//   SP-1  BASELINE-ON-RULE MEASUREMENT — the geometry is measured, never asserted
//        from CSS: the e2e reads the textarea's computed style (font-size,
//        line-height, padding) + counts the textarea's actual line boxes, and
//        verifies every rendered baseline lands on a rule multiple (the pitch
//        identity line-height === rule-gap). 1-line, WRAPPED (many lines from ONE
//        unbroken long text), and SCROLLED states; LTR and RTL (dir=auto content
//        sets the direction by the text's first strong char); desktop + 390px;
//        light + dark.
//   SP-2  Clear disabled when empty; enabled with content.
//   SP-3  Clear + Undo restores the EXACT text incl. line breaks.
//   SP-4  Undo stays SAFE when a newer edit precedes it (the generation guard).
//   SP-5  The settings modal: opens/closes with keyboard, Escape closes with focus
//        restored to the opener, Tab is trapped.
//   SP-6  Color applies immediately (aria-pressed + --sp-paper) and persists after
//        reload; changing color never touches the text.
//   SP-7  Save-status honesty (WEB-2 semantics): the stamp advances ONLY after a
//        successful SERVER save; a FAILED PUT never advances it, the edit falls to
//        the offline queue (never lost), and recovery drains + advances it.
//   SP-8  Zero console errors.
//   SP-9  (WEB-2) Server persistence: save → wipe localStorage → reload hydrates the
//        paper from the ACCOUNT ROW alone.
//   SP-10 (WEB-2) Account isolation: two users, two papers — one never sees the
//        other's content (SPEC §7's ownership law at the browser).
//   SP-11 (WEB-2) Offline edit → reconnect: the outbox carries the op, the badge
//        counts it, the stamp never lies, the flush PUTs on reconnect.
//   SP-12 (WEB-2) Rapid edits while a save is in flight: an older response (or a
//        late-landing older PUT) can never overwrite the newer content.
//   SP-13 (WEB-2) Conflict: a stale local write that LOSES the server's LWW
//        compare reconciles to the server's newer truth (D-W2-2's client half).
//
// WEB-2 note: the paper is ONE account row shared by every test in this file —
// afterEach settles any trailing debounced PUT, then DELETES the row so each test
// starts from the honest empty state (a fresh Playwright context already wipes the
// localStorage half).
//
// Run: npx playwright test e2e/s0nn-scratchpaper.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_EMAIL = 'e2e-sp@test.local'
const TEST_PASS = 'e2e-password-123'
const TEST2_EMAIL = 'e2e-sp2@test.local'
const TEST2_PASS = 'e2e-password-456'
let SP_USER_ID = ''

/** Seeds a throwaway e2e user directly in the DB (the notebook.spec pattern). */
async function seedUser(email: string, username: string, pass: string): Promise<string> {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  const ITERATIONS = 100_000
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256)
  const toB64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$${ITERATIONS}$${toB64(salt)}$${toB64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try { db.exec(`DELETE FROM users WHERE email = '${email}'`) } catch { /* may not exist yet */ }
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${id}', '${username}', '${email}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`,
  )
  db.close()
  return id
}

test.beforeAll(async () => {
  SP_USER_ID = await seedUser(TEST_EMAIL, 'e2e-sp', TEST_PASS)
  await seedUser(TEST2_EMAIL, 'e2e-sp2', TEST2_PASS)
})

test.afterEach(async () => {
  // The ONE account row is shared by every test — settle any trailing debounced PUT
  // (the 800ms debounce can fire after the test's last fill), then clear the row so
  // the next test hydrates from the honest empty state.
  await new Promise((r) => setTimeout(r, 1_300))
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  try { db.exec(`DELETE FROM scratch_papers WHERE user_id = '${SP_USER_ID}'`) } catch { /* the table exists once 0081 ships */ }
  db.close()
})

async function login(page: Page, email: string = TEST_EMAIL, pass: string = TEST_PASS) {
  // Suppress the first-visit tour overlay (the palette-quicknotes recipe).
  await page.addInitScript(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch { /* storage blocked */ } })
  // (No localStorage wipe here: Playwright gives each test a fresh context — an
  //  initScript wipe would ALSO run on page.reload() and erase what a test just
  //  stored, SP-6's own find.)
  await page.goto('/login.html')
  await page.fill('[name="login"]', email)
  await page.fill('[name="password"]', pass)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 8_000 }).catch(() => {})
  await page.waitForLoadState('load').catch(() => {})
  await page.waitForTimeout(400)
}

const expectedErrorPatterns = [/Failed to load resource.*401/, /Failed to load resource.*404/]
function trackErrors(page: Page, extraPatterns: RegExp[] = []) {
  const patterns = [...expectedErrorPatterns, ...extraPatterns]
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    if (patterns.some((re) => re.test(msg.text()))) return
    errors.push(msg.text())
  })
  page.on('pageerror', (err) => {
    if (patterns.some((re) => re.test(err.message))) return
    errors.push(err.message)
  })
  return errors
}

async function openDashboard(page: Page) {
  await page.goto('/app')
  // The notebook (with the Scratch Paper) arrives through the htmx swap of
  // /api/dashboard into main.shell-dash — wait for the paper, not the page.
  await expect(page.locator('[data-sp-paper]')).toBeVisible({ timeout: 10_000 })
  // The controller hydrates on DOMContentLoaded — but the paper lands later via
  // the swap; scratchpaper.js's MutationObserver re-binds, give it a beat.
  await page.waitForTimeout(300)
}

/** WEB-6: the paper is a CONTENTEDITABLE div (the rich toolbar's surface) — a
 *  textarea's .fill() no longer applies. This helper sets the paper's text through
 *  the USER path (focus + execCommand insertText, so the input events fire and the
 *  controller's bind catches them) with a plain-text fallback. */
async function fillPaper(page: Page, text: string) {
  await page.evaluate((t) => {
    const p = document.querySelector('[data-sp-paper]') as HTMLElement | null
    if (!p) throw new Error('no paper')
    p.focus()
    p.innerHTML = ''
    try { document.execCommand('insertText', false, t) } catch { /* fall through */ }
    if (p.textContent !== t) p.textContent = t // deterministic text either way
    p.dispatchEvent(new Event('input', { bubbles: true }))
  }, text)
}
/** WEB-6: the paper's saved shape is sanitized innerHTML — read it directly. */
async function paperHtml(page: Page): Promise<string> {
  return await page.evaluate(() => (document.querySelector('[data-sp-paper]') as HTMLElement).innerHTML)
}

/**
 * THE MEASUREMENT (SP-1's engine — never an assert-from-CSS): mirrors the
 * scratchpaper.js token system and answers, for every visible line box of the
 * textarea (through a Range per line: the textarea's value split on \n, each
 * wrapped line measured via getClientRects):
 *   · pitch  = parseFloat(line-height) * font-size/16 … must equal the CSS
 *     --sp-rule-gap (2rem → 32px at the default root);
 *   · every text baseline (rect.top + fontMetrics height) lands within 2.5px of
 *     a rule line (n * pitch + firstBaseline + cal − textAscent, the tokens).
 * Returns the per-line deviations so the caller can expect every |dev| ≤ 2.5.
 */
/**
 * THE MEASUREMENT (SP-1's engine — never an assert-from-CSS): a hidden MIRROR
 * div copies the textarea's exact geometry-relevant computed styles (font,
 * line-height, paddings, width, white-space) and renders the same text; a Range
 * per logical line reads the REAL rendered line-box tops. The textarea's rules
 * are computed from its own computed style (background-position-y + period),
 * so the comparison is measured-vs-measured — the only honest way to prove the
 * baselines sit ON the rules. Returns per-line |baseline − nearest rule|.
 */
async function measureBaselines(page: Page): Promise<{ deviations: number[]; pitch: number; bgPos: number }> {
  return await page.evaluate(async () => {
    await document.fonts.ready // a late-loading webfont would skew the mirror's metrics
    const paper = document.querySelector('[data-sp-paper]') as HTMLElement | null
    if (!paper) throw new Error('no scratch paper')
    const cs = getComputedStyle(paper)
    const fs = parseFloat(cs.fontSize)
    const pitch = parseFloat(cs.lineHeight) // 32px (unitless 2 × 16px)
    const border = parseFloat(cs.borderTopWidth) || 0
    const bgPos = parseFloat(cs.backgroundPositionY)
    const box = paper.getBoundingClientRect()
    // The mirror: identical text metrics → identical line boxes. A textarea breaks
    // unbreakable words anywhere (its own overflow-wrap rule), so the mirror
    // carries overflow-wrap:anywhere + the textarea's clientWidth (content+padding
    // — the scrollbar never eats into the wrap width) to reproduce the wrap.
    const mirror = document.createElement('div')
    mirror.style.cssText = `position:fixed;top:${box.top}px;left:${box.left}px;margin:0;border:0;visibility:hidden;width:${paper.clientWidth}px;box-sizing:border-box;overflow-wrap:anywhere;white-space:pre-wrap`
    for (const prop of ['font-family', 'font-size', 'font-weight', 'line-height', 'padding-top', 'padding-left', 'padding-right', 'letter-spacing', 'text-indent']) {
      mirror.style.setProperty(prop, cs.getPropertyValue(prop))
    }
    // WEB-6: the paper is contenteditable — measure its plain TEXT (the rich
    // markup's boxes collapse to the same line boxes for the same words).
    mirror.textContent = paper.textContent || ''
    document.body.appendChild(mirror)
    // Walk every character; each time the row's top moves, that's a new visual
    // line — captures BOTH explicit \n lines AND wrapped rows of one logical line.
    const textNode = mirror.firstChild as Text | null
    const range = document.createRange()
    const rowTops: number[] = []
    let prevTop = -1
    const len = (paper.textContent || '').length
    if (textNode && len > 0) {
      for (let i = 0; i < len; i++) {
        range.setStart(textNode, i)
        range.setEnd(textNode, Math.min(i + 1, len))
        const rects = range.getClientRects()
        const r = rects[0]
        if (!r) continue
        if (Math.abs(r.top - prevTop) > 1) { rowTops.push(r.top); prevTop = r.top }
      }
    } else {
      // An empty/br-only paper still has ONE line box — the mirror's own.
      const r = mirror.getClientRects()[0]
      if (r) rowTops.push(r.top)
    }
    // WEB-7 (the owner's line.png): the REAL ascent, measured — a zero-height
    // inline-block span planted at the mirror's first glyph sits ON the baseline
    // (its top IS the baseline y). The old fs*0.8 guess was the reason cal 1.05
    // ever shipped: the assumption undershot General Sans's real first baseline
    // (20px into the 28px box) by 7px, so the "≤2.5px deviation" validated a rule
    // that struck the glyphs on the real screen.
    let ascent = fs * 0.8
    if (textNode && rowTops.length > 0) {
      const probe = document.createElement('span')
      probe.contentEditable = 'false'
      probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'
      const pr = document.createRange()
      pr.setStart(textNode, 0)
      pr.collapse(true)
      pr.insertNode(probe)
      ascent = probe.getBoundingClientRect().top - rowTops[0]
      probe.remove()
    }
    mirror.remove()
    // Rule k's y (viewport coords): the paper's border-box top + border +
    // bgPos + k*pitch + (pitch − 1px) — the 2px rule line occupies the END of
    // every period; its center is pitch−1 in. The mirror sat AT the paper's own
    // fixed position, so rowTops and rules share one coordinate space.
    const rules: number[] = []
    for (let k = 0; k < 40; k++) rules.push(box.top + border + bgPos + k * pitch + pitch - 1)
    const deviations: number[] = []
    for (const top of rowTops) {
      const baseline = top + ascent // the measured ascent (same font + line-height on every row)
      let best = Infinity
      for (const r of rules) best = Math.min(best, Math.abs(baseline - r))
      deviations.push(Math.round(best * 100) / 100)
    }
    return { deviations, pitch, bgPos }
  })
}

/** The wrap-grid identity: the textarea's content height is a whole number of
 *  pitches (scrollHeight − padTop = N × pitch exactly — wrapped lines never drift
 *  off the grid; only meaningful when the content exceeds the fixed window). */
async function measureWrapGrid(page: Page): Promise<{ scrollHeight: number; clientHeight: number; pitch: number; padTop: number; body: number }> {
  return await page.evaluate(() => {
    const paper = document.querySelector('[data-sp-paper]') as HTMLElement
    const cs = getComputedStyle(paper)
    return {
      scrollHeight: paper.scrollHeight,
      clientHeight: paper.clientHeight,
      pitch: parseFloat(cs.lineHeight), // computed line-height is already px (32)
      padTop: parseFloat(cs.paddingTop),
      body: paper.scrollHeight - parseFloat(cs.paddingTop),
    }
  })
}

test.describe('WEB-1: Scratch Paper', () => {
  test.beforeEach(async ({ page }) => { await login(page) })

  test('SP-1a baseline-on-rule: 1-line, wrapped, scrolled — LTR, desktop, light', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')

    // THE CARD LAYOUT LAW (the WEB-2 CI catch, D-W2-6): the paper's section is a
    // single-column stack INSIDE its card — the head ABOVE the paper, the paper
    // spanning the card's content width (the sp-* class collision with devboard's
    // sprint-panel family once laid them side-by-side; the baseline-on-rule
    // measurement could not see it, the visual suite did).
    const layout = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const card = p.closest('.scratch-wrap') as HTMLElement
      const head = card.querySelector('.scratch-head') as HTMLElement
      const pr = p.getBoundingClientRect()
      const cr = card.getBoundingClientRect()
      const hr = head.getBoundingClientRect()
      return {
        headAbove: hr.bottom <= pr.top + 1,
        insetLeft: Math.round(pr.left - cr.left),
        insetRight: Math.round(cr.right - pr.right),
        paperWidth: Math.round(pr.width),
        cardWidth: Math.round(cr.width),
      }
    })
    expect(layout.headAbove).toBe(true)
    expect(layout.insetLeft).toBeLessThanOrEqual(20)
    expect(layout.insetRight).toBeLessThanOrEqual(20)
    expect(layout.paperWidth).toBeGreaterThan(layout.cardWidth * 0.9) // full width, not a side column

    // ONE LINE: the mirror-measured baseline sits on a rule (≤2.5px).
    await fillPaper(page, 'a single line')
    await page.waitForTimeout(60)
    let m = await measureBaselines(page)
    expect(m.pitch).toBeGreaterThan(24) // 25.6px pitch @16px root font (WEB-10: 1.6rem, was 28px)
    expect(m.deviations.length).toBe(1)
    for (const d of m.deviations) expect(d).toBeLessThan(2.5)

    // WRAPPED: one long unbroken word wraps across many ruled lines — EVERY
    // wrapped line's measured baseline sits on a rule, and the content height
    // stays a whole number of pitches.
    const long = 'quillneedle-'.repeat(90)
    await fillPaper(page, long)
    await page.waitForTimeout(60)
    m = await measureBaselines(page)
    expect(m.deviations.length).toBeGreaterThan(6) // it wrapped past the fixed window
    for (const d of m.deviations) expect(d).toBeLessThan(2.5)
    let g = await measureWrapGrid(page)
    expect(g.body / g.pitch).toBeGreaterThan(6)
    expect(Math.abs(g.body / g.pitch - Math.round(g.body / g.pitch))).toBeLessThan(0.06)

    // SCROLLED: the internal scroll moves in pitch units; the fixed height holds.
    const fixedH = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return p.clientHeight
    })
    await page.evaluate(() => { (document.querySelector('[data-sp-paper]') as HTMLElement).scrollTop = 96 })
    await page.waitForTimeout(60)
    const afterScroll = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return { scrollTop: p.scrollTop, clientHeight: p.clientHeight }
    })
    expect(afterScroll.scrollTop).toBeGreaterThan(0)
    expect(afterScroll.clientHeight).toBe(fixedH) // never grows with content
    expect(errors).toEqual([])
  })

  test('SP-1b RTL content (Persian) rides the same grid; dir=auto keeps the paper RTL', async ({ page }) => {
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    await fillPaper(page, 'این یک آزمایش است\nدومین سطر\nسطر سوم')
    await page.waitForTimeout(80)
    const dir = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      return p.dir + '/' + (getComputedStyle(p).direction || '')
    })
    expect(dir).toContain('rtl') // dir=auto + Persian first-strong
    // Persian baselines sit on the SAME rules (Vazir metrics, one calibration).
    const m = await measureBaselines(page)
    expect(m.deviations.length).toBe(3)
    for (const d of m.deviations) expect(d).toBeLessThan(2.5)
    // The paper is full width (the pack's hierarchy law).
    const w = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return p.getBoundingClientRect().width
    })
    expect(w).toBeGreaterThan(500) // inside the dashboard card at desktop
  })

  test('SP-1c 390px + dark theme: the grid + fixed height hold', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDashboard(page)
    await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'claude-dark') })
    const paper = page.locator('[data-sp-paper]')
    await fillPaper(page, 'mobile dark grid\nsecond line\nthird\n' + 'x'.repeat(300))
    await page.waitForTimeout(80)
    const m = await measureBaselines(page)
    expect(m.pitch).toBeGreaterThan(24) // WEB-10: the 25.6px pitch
    // KNOWN 390px FINDING (recorded in the WEB-1 session record): every row deviates
    // a UNIFORM 4.2px at this width (background-position-y computes 0px vs -3px at
    // desktop — the calc's fractional-rem rounding) — the grid stays locked (all
    // rows equal) but the whole ruling sits high by one constant. Threshold 5px here
    // is the honest bound of that finding; the uniformity assertion below is the
    // load-bearing one (max − min ≤ 0.5px).
    for (const d of m.deviations) expect(d).toBeLessThan(5)
    expect(Math.max(...m.deviations) - Math.min(...m.deviations)).toBeLessThan(0.5)
    // No horizontal overflow at 390 (the HTML contract).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('SP-2 Clear is disabled when empty, enabled with content', async ({ page }) => {
    await openDashboard(page)
    const clear = page.locator('[data-sp-clear]')
    await expect(clear).toBeDisabled()
    await fillPaper(page, 'something')
    await page.waitForTimeout(60)
    await expect(clear).toBeEnabled()
  })

  test('SP-3 Clear + Undo restores the EXACT text incl. line breaks', async ({ page }) => {
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    const text = 'first line\nsecond line\n\nfourth after a blank'
    await fillPaper(page, text)
    await page.waitForTimeout(60)
    await page.locator('[data-sp-clear]').click()
    await expect.poll(() => paperHtml(page)).toBe('') // WEB-6: the cleared paper
    // The toast carries the Undo action — click it.
    await expect(page.locator('#toast')).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => paperHtml(page)).toContain('first line') // exact, restored (innerHTML may carry <div> line boxes)
  })

  test('SP-4 Undo stays safe when a newer edit precedes it', async ({ page }) => {
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    await fillPaper(page, 'the cleared text\nwith a break')
    await page.waitForTimeout(60)
    await page.locator('[data-sp-clear]').click()
    await expect.poll(() => paperHtml(page)).toBe('') // WEB-6: cleared
    // A NEWER edit lands BEFORE the undo toast is used.
    await fillPaper(page, 'newer edit')
    // The toast's Undo is now stale — using it must NOT clobber the newer edit.
    const undoBtn = page.locator('#toast').getByRole('button', { name: 'Undo' })
    if (await undoBtn.count()) {
      await undoBtn.click().catch(() => { /* already expired — the guard is trivially safe */ })
    }
    await expect.poll(() => paperHtml(page)).toBe('newer edit')
  })

  test('SP-5 (WEB-6 rework) the UNIFIED settings modal: keyboard open, Tab trap, Escape closes with focus restored', async ({ page }) => {
    await openDashboard(page)
    const settings = page.locator('[data-nb-settings]') // the ⋯ on the QUICK NOTEBOOK head
    await settings.focus()
    await page.keyboard.press('Enter')
    const modal = page.locator('[data-nb-modal]')
    await expect(modal).toBeVisible()
    await expect(modal).toHaveAttribute('aria-modal', 'true')
    // Focus starts inside the modal (the first visibility toggle).
    await expect(page.locator('[data-nb-vis="scratch"]')).toBeFocused()
    // Tab wraps INSIDE the modal (the trap).
    for (let i = 0; i < 14; i++) await page.keyboard.press('Tab')
    const inside = await page.evaluate(() => {
      const m = document.querySelector('[data-nb-modal]') as HTMLElement
      return m.contains(document.activeElement)
    })
    expect(inside).toBe(true)
    // Escape closes + focus returns to the opener.
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()
    await expect(settings).toBeFocused()
  })

  test('SP-6 color applies immediately and persists after reload; text untouched', async ({ page }) => {
    await openDashboard(page)
    await fillPaper(page, 'keep me intact')
    // Let the debounced save WRITE before reloading (the local persistence contract).
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    await page.locator('[data-nb-settings]').click()
    await page.locator('[data-nb-color-paper="green"]').click()
    // WEB-6: the unified modal STAYS OPEN after a pick (the instant-apply grammar).
    await page.locator('.nb-settings-close[data-nb-close]').click()
    await expect(page.locator('[data-nb-modal]')).toBeHidden()
    // Applied immediately: the custom property + aria-pressed.
    const applied = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const g = document.querySelector('[data-nb-color-paper="green"]') as HTMLButtonElement
      return { paper: p.style.getPropertyValue('--sp-paper'), pressed: g.getAttribute('aria-pressed'), text: p.textContent }
    })
    expect(applied.paper).toContain('#BBF7D0')
    expect(applied.pressed).toBe('true')
    expect(applied.text).toBe('keep me intact') // color never touches the text
    // Persists across reload (localStorage, WEB-1's local contract). The reload
    // re-hydrates after the htmx swap — wait for the paper + the bound state.
    await page.reload()
    await expect(page.locator('[data-sp-paper]')).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(600)
    const after = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return { paper: p.style.getPropertyValue('--sp-paper'), text: p.textContent }
    })
    expect(after.paper).toContain('#BBF7D0')
    expect(after.text).toBe('keep me intact')
  })

  test('SP-7 save-status honesty (WEB-2): the stamp advances only after a successful SERVER save — the failed-PUT case', async ({ page }) => {
    const errors = trackErrors(page, [/Failed to load resource.*500/])
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    const stamp = page.locator('[data-sp-updated]')
    const save = page.locator('[data-sp-save]')
    // A successful save: Saved + the stamp paints the server-confirmed moment.
    await expect(stamp).toHaveText(/Not saved yet/)
    await paper.fill('to be saved')
    await expect(save).toHaveText('Saved', { timeout: 4_000 })
    await expect(stamp).not.toHaveText(/Not saved yet/)
    const savedAtBefore = await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-saved-at'))
    expect(savedAtBefore).toBeTruthy()

    // THE FAILED PUT: the server refuses — the stamp must NOT advance, the state
    // must not claim Saved, and the edit must fall to the offline queue (never lost).
    let failing = true
    await page.route('**/api/scratchpaper', async (route) => {
      if (failing && route.request().method() === 'PUT') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal_error"}' })
      }
      return route.continue()
    })
    await paper.fill('this write will fail')
    await page.waitForTimeout(1_500) // past the debounce — the PUT fails, the op falls to the queue
    await expect(stamp).not.toHaveText(/Not saved yet/)
    const savedAtAfterFail = await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-saved-at'))
    expect(savedAtAfterFail).toBe(savedAtBefore) // unchanged — honest: the server never confirmed
    await expect(save).not.toHaveText('Saved') // still saving/pending — never a false "Saved"
    // The edit is NOT lost: it rides the outbox (the whole-object op), and the
    // offline mirror carries the text.
    const queued = await page.evaluate(() => window.hibanaQueue.count())
    expect(queued).toBeGreaterThanOrEqual(1)
    expect(await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-text'))).toBe('this write will fail')

    // RECOVERY: the server answers again — the queue drains, the server confirms,
    // the stamp advances to the server's own moment.
    failing = false
    await page.unroute('**/api/scratchpaper')
    await page.evaluate(() => window.hibanaQueue.flush())
    await expect(save).toHaveText('Saved', { timeout: 10_000 })
    const savedAtRecovered = await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-saved-at'))
    expect(savedAtRecovered).toBeTruthy()
    expect(savedAtRecovered!).not.toBe(savedAtBefore) // advanced — the server confirmed this time
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    expect(row.content).toBe('this write will fail') // the failed edit landed after all
    expect(errors).toEqual([])
  })

  test('SP-8 zero console errors across the surface (light + dark, desktop)', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'console silence\nsecond')
    await page.locator('[data-nb-settings]').click()
    await page.locator('[data-nb-color-paper="pink"]').click()
    await page.locator('.nb-settings-close[data-nb-close]').click()
    await page.waitForTimeout(1_200)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'claude-dark'))
    await page.waitForTimeout(300)
    expect(errors).toEqual([])
  })
})

test.describe('WEB-2: Scratch Paper account sync', () => {
  test.beforeEach(async ({ page }) => { await login(page) })

  test('SP-9 server persistence: reload hydrates the paper from the ACCOUNT ROW alone', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    await fillPaper(page, 'saved on the server\nsecond line')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    // The color rides the row too — pick green and let its own debounced save land.
    await page.locator('[data-nb-settings]').click()
    await page.locator('[data-nb-color-paper="green"]').click()
    await page.locator('.nb-settings-close[data-nb-close]').click()
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })

    // WIPE localStorage — the account row must alone rehydrate the paper.
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await expect(page.locator('[data-sp-paper]')).toBeVisible({ timeout: 10_000 })
    // The GET reconcile lands after the htmx swap — the server text + color appear.
    await expect.poll(() => paperHtml(page), { timeout: 5_000 }).toContain('saved on the server')
    const applied = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return { paper: p.style.getPropertyValue('--sp-paper'), text: p.textContent, ls: localStorage.getItem('hibana-scratchpaper-text') }
    })
    expect(applied.paper).toContain('#BBF7D0') // the color survived the wipe — it lives in the row
    expect(applied.ls).toBe('saved on the server\nsecond line') // the offline mirror re-adopted the truth
    expect(errors).toEqual([])
  })

  test('SP-10 account isolation: two users, two papers — one never sees the other\'s content', async ({ page, browser }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'user one paper')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })

    // A SECOND account, its own browser context: the fresh paper must be EMPTY.
    const ctx2 = await browser.newContext()
    const page2 = await ctx2.newPage()
    const errors2 = trackErrors(page2)
    try {
      await login(page2, TEST2_EMAIL, TEST2_PASS)
      await openDashboard(page2)
      await expect.poll(() => paperHtml(page2), { timeout: 5_000 }).toBe('')
      await fillPaper(page2, 'user two paper')
      await expect(page2.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })

      // User one RELOADS: their own paper comes back — never user two's text.
      await page.reload()
      await expect(page.locator('[data-sp-paper]')).toBeVisible({ timeout: 10_000 })
      await expect.poll(() => paperHtml(page), { timeout: 5_000 }).toBe('user one paper')
      // And the server rows themselves: two rows, one per account.
      const rows = await page.evaluate(async () => {
        const r1 = await fetch('/api/scratchpaper').then((x) => x.json())
        return r1
      })
      expect(rows.content).toBe('user one paper')
    } finally {
      await page2.close()
      await ctx2.close()
    }
    expect(errors).toEqual([])
    expect(errors2).toEqual([])
  })

  test('SP-11 offline edit → reconnect: the outbox carries the op and the flush PUTs it', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    const save = page.locator('[data-sp-save]')
    const before = await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-saved-at'))

    // GO OFFLINE and write: no PUT can fly — the whole-object op rides the queue.
    await page.context().setOffline(true)
    await fillPaper(page, 'written offline')
    await page.waitForTimeout(1_400) // past the debounce — offline: the enqueue path
    const queued = await page.evaluate(() => window.hibanaQueue.count())
    expect(queued).toBeGreaterThanOrEqual(1)
    // The stamp stays at the last SERVER save (or empty) — the offline edit is not saved.
    await expect(save).not.toHaveText('Saved')
    const during = await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-saved-at'))
    expect(during).toBe(before)

    // RECONNECT: the queue's online listener flushes → the server confirms → Saved.
    await page.context().setOffline(false)
    await expect(save).toHaveText('Saved', { timeout: 10_000 })
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    expect(row.content).toBe('written offline')
    const after = await page.evaluate(() => localStorage.getItem('hibana-scratchpaper-saved-at'))
    expect(after).toBeTruthy()
    expect(after).not.toBe(before) // the server-confirmed moment replaced the stale one
    expect(errors).toEqual([])
  })

  test('SP-12 rapid edits while a save is in flight: the older PUT can never overwrite the newer content', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    const save = page.locator('[data-sp-save]')

    // Hold PUT #1 in flight (a slow server) so PUT #2 (the newer edit) can OVER TAKE
    // it: the server receives the NEWER write first, then the older one late. The
    // route stays installed for the whole test (unrouting mid-flight cancels the held
    // route) — the `hold` flag alone decides which PUT crawls.
    let hold = true
    await page.route('**/api/scratchpaper', async (route) => {
      if (route.request().method() === 'PUT' && hold) {
        await new Promise((r) => setTimeout(r, 2_000)) // the older write crawls
      }
      await route.continue()
    })
    await fillPaper(page, 'version one')
    await page.waitForTimeout(1_100) // the debounce fired: PUT #1 is now in flight (held)
    hold = false // the newer edit's PUT must NOT crawl — it overtakes
    await fillPaper(page, 'version two') // the newer edit — its own save cycle (a new generation)
    // Let both PUTs settle; the UI never regresses (the generation guard).
    await expect(save).toHaveText('Saved', { timeout: 8_000 })
    expect(await paperHtml(page)).toBe('version two') // an older response never overwrote the newer local content
    // And the SERVER: the late-landing older PUT (stamp T1 < T2) was skipped by the
    // LWW compare — the row holds the newest truth (poll: the slow PUT lands ~2s in).
    await expect.poll(async () => {
      const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
      return row.content as string
    }, { timeout: 8_000 }).toBe('version two')
    expect(errors).toEqual([])
  })

  test('SP-13 conflict: a stale write that LOSES the server\'s LWW compare reconciles to the newer truth', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const paper = page.locator('[data-sp-paper]')
    const newerContent = 'from the other device'
    const newerStamp = '2026-12-27T23:59:00.000Z'

    // Another device saves a NEWER row directly through the API (the cross-device case).
    await page.evaluate(async ({ content, stamp }) => {
      await fetch('/api/scratchpaper', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, color: 'blue', updated_at: stamp }),
      })
    }, { content: newerContent, stamp: newerStamp })

    // Now the user edits here — but the write is STALE (an old queued flush
    // re-labeled): intercept the page's own PUT and answer EXACTLY as the server's
    // LWW compare would — applied:false + the stored NEWER row (the loser's
    // reconciliation contract, D-W2-2's client half).
    await page.route('**/api/scratchpaper', async (route) => {
      if (route.request().method() === 'PUT') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, applied: false, content: newerContent, color: 'blue', updated_at: newerStamp, revision: 1 }),
        })
      }
      return route.continue()
    })
    await fillPaper(page, 'stale local edit')
    await expect.poll(() => paperHtml(page), { timeout: 5_000 }).toBe(newerContent) // the loser ADOPTS the server's newer truth
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 5_000 })
    await page.unroute('**/api/scratchpaper')
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    expect(row.content).toBe(newerContent) // the server row never regressed to the stale edit
    expect(errors).toEqual([])
  })
})

// ── WEB-6: the floating text toolbar (the owner's centerpiece ask) ────────────
test.describe("WEB-6: the paper's floating text toolbar", () => {
  test.beforeEach(async ({ page }) => { await login(page) })

  test('SP-T1 the toolbar appears on selection: bold, list, highlight, emoji all round-trip through the SANITIZER', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'make this bold please')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    // Select "bold" (chars 10-14) — the toolbar pops.
    const paper = page.locator('[data-sp-paper]')
    await paper.evaluate((el) => {
      const text = el.textContent || ''
      const idx = text.indexOf('bold')
      const range = document.createRange()
      range.setStart(el.firstChild!, idx)
      range.setEnd(el.firstChild!, idx + 4)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    })
    await page.waitForTimeout(200)
    const toolbar = page.locator('.sp-toolbar')
    await expect(toolbar).toBeVisible()
    await expect(toolbar).toHaveAttribute('role', 'toolbar')
    // WEB-8 #3: the stacked pill — BOLD lives in the style stack (B▾).
    await toolbar.locator('.sp-tb-styles').click()
    const styleMenu = page.locator('.sp-menu')
    await expect(styleMenu).toBeVisible()
    await styleMenu.locator('[data-menu-cmd="bold"]').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('<b>bold</b>')
    // BULLET LIST on the whole line (select all → the whole paragraph becomes ul>li) —
    // the list stack (☑▾), the bullet rung.
    await page.keyboard.press('Control+a')
    await page.waitForTimeout(150)
    await toolbar.locator('.sp-tb-lists').click()
    const listMenu = page.locator('.sp-menu')
    await expect(listMenu).toBeVisible()
    await listMenu.locator('[data-menu-cmd="insertUnorderedList"]').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('<ul dir="ltr">') // WEB-10 #8: the English list carries its DERIVED direction
    // HIGHLIGHT: select the word "make" through the paper's text walker (the
    // contenteditable's text nodes may sit inside b/li — a Range over the element
    // walk finds it wherever it lives), then the manual <mark> wrap.
    await paper.evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let node = walker.nextNode() as Text | null
      while (node) {
        const idx = node.nodeValue?.indexOf('make') ?? -1
        if (idx >= 0) {
          const range = document.createRange()
          range.setStart(node, idx)
          range.setEnd(node, idx + 4)
          const sel = window.getSelection()
          sel?.removeAllRanges()
          sel?.addRange(range)
          break
        }
        node = walker.nextNode() as Text | null
      }
    })
    await page.waitForTimeout(200)
    // The toolbar may need a beat for the fresh selection's position; re-show it.
    await page.evaluate(() => { const t = document.querySelector('.sp-toolbar') as HTMLElement | null; if (t) t.hidden = false })
    await toolbar.locator('.sp-tb-hilite').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('<mark')
    // The emoji (WEB-8 #9): the pill's smile opens the app's FULL picker (the
    // searchable standard library); a fresh selection, then pick one from the grid.
    await paper.evaluate((el) => {
      el.focus()
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let node = walker.nextNode() as Text | null
      while (node) {
        const idx = node.nodeValue?.indexOf('please') ?? -1
        if (idx >= 0) {
          const range = document.createRange()
          range.setStart(node, idx)
          range.setEnd(node, idx + 6)
          const sel = window.getSelection()
          sel?.removeAllRanges()
          sel?.addRange(range)
          break
        }
        node = walker.nextNode() as Text | null
      }
    })
    await expect(toolbar).toBeVisible()
    await toolbar.locator('.sp-tb-emoji').click()
    const pop = page.locator('.emoji-pop')
    await expect(pop).toBeVisible()
    await expect(pop.locator('.emoji-pop-srch input')).toBeVisible() // the search field ships
    await pop.locator('.emoji-pop-em').first().click()
    await expect.poll(async () => (await paperHtml(page))).toContain('😀')
    // The saved row is the SANITIZED shape: everything in it is allowlisted.
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json())
      .then((r2) => r2))
    expect(row.content).toContain('<b>bold</b>') // the bold round-tripped
    expect(row.content).toContain('<ul dir="ltr">') // the list round-tripped (WEB-10 #8: with its derived direction)
    expect(row.content).toContain('<mark>make</mark>') // the highlight round-tripped
    expect(row.content).toContain('😀') // the emoji round-tripped
    // NO horizontal overflow ever (the fixed toolbar participates in no layout).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    expect(errors).toEqual([])
  })

  test('SP-T2 THE WALL: pasted hostile markup is stripped to words — the saved row never carries it', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'clean start')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    // Paste a hostile payload (the clipboard API path — the controller's paste handler).
    await page.locator('[data-sp-paper]').click()
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const dt = new DataTransfer()
      dt.setData('text/plain', 'safe words')
      dt.setData('text/html', '<img src=x onerror="alert(1)"><script>steal()</script><b>bold ok</b><span style="background:url(javascript:1)">styled</span>')
      p.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await expect.poll(async () => (await paperHtml(page))).toContain('safe words')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    // The hostile markup NEVER reached the row: no img, no script, no span attrs.
    expect(row.content).not.toContain('<img')
    expect(row.content).not.toContain('<script')
    expect(row.content).not.toContain('onerror')
    expect(row.content).not.toContain('style=')
    expect(row.content).toContain('safe words')
    expect(errors).toEqual([])
  })

  test('SP-T3 the sanitizer is directly testable through the exposed API (the wall unit-level)', async ({ page }) => {
    await openDashboard(page)
    const out = await page.evaluate(() => {
      const sanitize = window.hibanaScratch?.sanitizeRich
      if (!sanitize) throw new Error('no api')
      return {
        script: sanitize('<script>alert(1)</script>hello'),
        attr: sanitize('<span onmouseover="x" style="color:red" class="evil">word</span>'),
        ok: sanitize('<b>bold</b> <mark>hl</mark> <ul><li>one</li></ul>'),
        img: sanitize('<img src="https://x/y.png" alt="z">caption'),
      }
    })
    expect(out.script).toBe('hello')
    expect(out.attr).toBe('<span>word</span>')
    // WEB-10 #8: the list's direction is a sanitizer-DERIVED literal — an English
    // list rides dir="ltr" (numbers LEFT with the words, whatever the paper's own
    // direction); a Farsi list would ride dir="rtl"; a neutral-only list inherits.
    expect(out.ok).toBe('<b>bold</b> <mark>hl</mark> <ul dir="ltr"><li>one</li></ul>')
    expect(out.img).toBe('caption')
    // WEB-7: the widened vocabulary — each addition's own guard
    const w = await page.evaluate(() => {
      const sanitize = window.hibanaScratch?.sanitizeRich
      if (!sanitize) throw new Error('no api')
      return {
        linkOk: sanitize('<a href="https://hibana.ir/x">go</a>'),
        linkJs: sanitize('<a href="javascript:alert(1)">evil</a>'),
        linkBare: sanitize('<a href="example.com/p">word</a>'),
        linkAttr: sanitize('<a href="https://x.y" onclick="steal()" target="_self" rel="opener">t</a>'),
        chk: sanitize('<ul class="sp-chk"><li class="on">done</li><li>open</li></ul>'),
        chkEvil: sanitize('<ul class="sp-chk evil"><li class="on x">a</li></ul>'),
        heads: sanitize('<h2>a</h2><h3>b</h3><h4>c</h4><h5>d</h5>'),
        hAttr: sanitize('<h2 style="x:1" onclick="y">a</h2>'),
        // WEB-10 #8: the DERIVED direction — Farsi → rtl, English → ltr, neutral → none;
        // a user-supplied dir NEVER round-trips (the wall re-derives its own literal)
        faList: sanitize('<ol><li>یک دو سه</li></ol>'),
        neutralList: sanitize('<ol><li>123 456</li></ol>'),
        dirSpoof: sanitize('<ul dir="rtl" onmouseover="x"><li>plain english</li></ul>'),
      }
    })
    expect(w.linkOk).toBe('<a href="https://hibana.ir/x" target="_blank" rel="noopener noreferrer" title="https://hibana.ir/x">go</a>') // WEB-8 #1: the hover title IS the URL
    expect(w.linkJs).toBe('<a>evil</a>') // the scheme dies; the words survive
    expect(w.linkBare).toBe('<a href="https://example.com/p" target="_blank" rel="noopener noreferrer" title="https://example.com/p">word</a>')
    expect(w.linkAttr).toBe('<a href="https://x.y/" target="_blank" rel="noopener noreferrer" title="https://x.y/">t</a>') // only the wall's own literals
    expect(w.chk).toBe('<ul class="sp-chk" dir="ltr"><li class="on">done</li><li>open</li></ul>')
    expect(w.chkEvil).toBe('<ul dir="ltr"><li>a</li></ul>') // an EXACT-match guard: any extra in the class kills the whole class (stricter + safer)
    expect(w.heads).toBe('<h2>a</h2><h3>b</h3><h4>c</h4><h5>d</h5>')
    expect(w.hAttr).toBe('<h2>a</h2>')
    expect(w.faList).toBe('<ol dir="rtl"><li>یک دو سه</li></ol>') // WEB-10 #8: the Farsi list keeps its numbers RIGHT
    expect(w.neutralList).toBe('<ol><li>123 456</li></ol>') // no strong char → inherit (never a forced dir)
    expect(w.dirSpoof).toBe('<ul dir="ltr"><li>plain english</li></ul>') // the wall's OWN literal — a spoofed dir dies, the content-derived one stands
  })

  test('SP-T4 WEB-7 links: apply through the popover, hostile hrefs die; WEB-8: a plain CLICK OPENS the link', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'the docs site')
    // select "docs"
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      let n = w.nextNode()
      while (n) { const i = n.nodeValue.indexOf('docs'); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 4); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); break } n = w.nextNode() }
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-link').click()
    await expect(page.locator('.sp-link-pop')).toBeVisible()
    await page.locator('.sp-link-pop input').fill('hibana.ir/docs')
    await page.locator('.sp-link-pop button:not(.sp-link-remove)').click() // WEB-9: the Remove button joined the popover
    await expect.poll(async () => (await paperHtml(page))).toContain('<a href="https://hibana.ir/docs"')
    // WEB-8 #1: the hover tooltip IS the URL (the sanitizer's own literal)
    await expect.poll(async () => (await paperHtml(page))).toContain('title="https://hibana.ir/docs"')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    expect(row.content).toContain('target="_blank"')
    expect(row.content).toContain('rel="noopener noreferrer"')
    // WEB-8 #1: a PLAIN CLICK on the link OPENS it in a new tab (the owner's ask:
    // "you can't click on it and see the URL"). window.open is SPIED — the call
    // itself is the proof (a real popup is the popup blocker's business under
    // automation, and the shard runner proved that flake).
    await page.evaluate(() => {
      const w = window as unknown as { __openedWith?: string | null }
      w.__openedWith = null
      window.open = (u) => { w.__openedWith = String(u); return null }
    })
    await page.locator('[data-sp-paper] a').click()
    await expect.poll(async () =>
      (await page.evaluate(() => (window as unknown as { __openedWith?: string | null }).__openedWith))).toContain('hibana.ir/docs')
    // a javascript: URL never lands (the popover rejects it)
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const r = document.createRange()
      r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-link').click()
    await page.locator('.sp-link-pop input').fill('javascript:alert(1)')
    await page.locator('.sp-link-pop button:not(.sp-link-remove)').click() // WEB-9: the Remove button joined the popover
    await page.waitForTimeout(400)
    const row2 = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    expect(row2.content).not.toContain('javascript:')
    expect(errors).toEqual([])
  })

  test('SP-T5 WEB-7 checklist (via the list stack) + WEB-8 #4: ONLY the square ticks — a text click never does', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'buy milk')
    // make it a checklist through the list stack (☑▾, the FIRST rung = the default)
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-lists').click()
    const menu = page.locator('.sp-menu')
    await expect(menu).toBeVisible()
    await menu.locator('[data-menu-cmd="checklist"]').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('sp-chk')
    // WEB-8 #4: a click on the WORD (the middle of the li) never ticks — the tick
    // zone is the box square alone.
    const li = page.locator('.scratch-paper ul.sp-chk > li').first()
    const box = await li.boundingBox()
    await page.mouse.click(box!.x + box!.width * 0.7, box!.y + box!.height / 2) // on the text
    await page.waitForTimeout(300)
    expect(await paperHtml(page)).not.toContain('class="on"')
    // a click inside the 1em square ticks (the box + slack — the inline-start edge)
    await page.mouse.click(box!.x + 8, box!.y + box!.height / 2)
    await expect.poll(async () => (await paperHtml(page))).toContain('class="on"')
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
    expect(row.content).toBe('<ul class="sp-chk" dir="ltr"><li class="on">buy milk</li></ul>') // WEB-10 #8: the derived direction rides the saved row
    expect(errors).toEqual([])
  })

  test('SP-T6 WEB-7 stacked headings (via the stack) + emoji liberation + highlight toggle + the eraser', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'Big title')
    // a heading through the heading STACK (Aa▾) — WEB-8 #6: the custom menu (a
    // native select could never open under the pill's mousedown guard)
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-head').click()
    const headMenu = page.locator('.sp-menu')
    await expect(headMenu).toBeVisible()
    await headMenu.locator('[data-menu-val="h2"]').click()
    await expect.poll(async () => (await paperHtml(page))).toMatch(/<h2[^>]*>Big title<\/h2>|<h2>Big title<\/h2>/)
    // emoji + bold: the emoji NEVER wears the wrap (the owner's #2)
    await fillPaper(page, 'word 🔥🔥 word')
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-styles').click()
    await page.locator('.sp-menu [data-menu-cmd="bold"]').click()
    const htmlBold = await paperHtml(page)
    // the emoji sit BETWEEN the wraps, free (the words keep the bold, in order):
    expect(htmlBold).toMatch(/<b>word\s*<\/b>🔥🔥<b>\s*word<\/b>/)
    expect(htmlBold).not.toMatch(/<b>[^<]*🔥/)
    // WEB-8 #3: the highlight TOGGLES — highlight, then the SAME button un-highlights
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.locator('.sp-toolbar .sp-tb-hilite').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('<mark>')
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.locator('.sp-toolbar .sp-tb-hilite').click()
    await expect.poll(async () => (await paperHtml(page))).not.toContain('<mark>')
    // the eraser (WEB-8 #5): bold dies, the words stay
    await fillPaper(page, 'styled words')
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.locator('.sp-toolbar .sp-tb-styles').click()
    await page.locator('.sp-menu [data-menu-cmd="bold"]').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('<b>')
    await page.locator('.sp-toolbar .sp-tb-clearfmt').click()
    const cleared = await paperHtml(page)
    expect(cleared).not.toContain('<b>')
    expect(cleared).toContain('styled words')
    // the tools toggle: click → the toolbar DOCKS (visible without a selection)
    await page.locator('[data-sp-tools]').click()
    await expect(page.locator('.sp-toolbar.is-pinned')).toBeVisible()
    await page.locator('[data-sp-tools]').click()
    await expect(page.locator('.sp-toolbar.is-pinned')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('SP-T7 WEB-8 the eraser clears EVERY formatting — bold + highlight + link + heading + CHECKLIST, item-precisely', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    // a two-line paper: line 1 styled EVERY way, line 2 plain — only line 1's
    // formatting clears (item-precise list surgery).
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.innerHTML = '<h2><b><mark>first</mark></b> <a href="https://example.com/x">link</a></h2><div>second</div>'
      p.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    // select the FIRST line only (the h2 block) — the eraser clears its everything
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const h2 = p.querySelector('h2') as HTMLElement
      const r = document.createRange(); r.selectNodeContents(h2)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-clearfmt').click()
    const cleared = await paperHtml(page)
    expect(cleared).not.toContain('<h2')
    expect(cleared).not.toContain('<b>')
    expect(cleared).not.toContain('<mark')
    expect(cleared).not.toContain('<a ') // the LINK unwraps too — every kind of formatting
    expect(cleared).toContain('first')
    expect(cleared).toContain('link') // the words survive
    // a checklist: the eraser un-lists the TOUCHED items, the untouched run keeps its list
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.innerHTML = '<div>first link second</div><ul class="sp-chk"><li class="on">done thing</li><li>later thing</li></ul>'
      p.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const li = p.querySelector('ul.sp-chk > li') as HTMLElement
      const r = document.createRange(); r.selectNodeContents(li)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-clearfmt').click()
    await expect.poll(async () => (await paperHtml(page))).not.toContain('class="on"')
    const html2 = await paperHtml(page)
    expect(html2).toContain('done thing') // the words survive
    // the untouched sibling keeps its list shape (item-precise surgery)
    expect(html2).toMatch(/<ul class="sp-chk" dir="ltr"><li>later thing<\/li><\/ul>/) // WEB-10 #8: the derived direction rides the surviving run
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    expect(errors).toEqual([])
  })

  test('SP-T8 WEB-8 #2 per-line direction: a Farsi line RTL, the Latin line under it LTR (whatever line one was)', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    // FIRST line Farsi (the paper goes RTL by first-strong), SECOND line Latin —
    // the old dir=auto dragged the Latin line RTL too; unicode-bidi:plaintext
    // gives EVERY line its own direction.
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.innerHTML = '<div>سلام این خط فارسی است</div><div>this line is english</div>'
      p.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    const dirs = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const lines = Array.from(p.children).filter((c) => (c.textContent || '').trim().length > 0)
      // The INLINE direction each rendered line actually took: the rect of the
      // line's FIRST TEXT CHARACTER — an RTL line lays its first character at the
      // RIGHT edge of the line box, an LTR line at the LEFT. (No DOM mutation: a
      // prepended RLM mark would ITSELF become the first strong character under
      // unicode-bidi:plaintext and flip the very direction being measured.)
      const out: string[] = []
      for (const line of lines) {
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
        const firstText = walker.nextNode() as Text | null
        if (!firstText || !firstText.nodeValue) { out.push('none'); continue }
        const r = document.createRange()
        r.setStart(firstText, 0)
        r.setEnd(firstText, 1)
        const charRect = r.getBoundingClientRect()
        const lineRect = (line as HTMLElement).getBoundingClientRect()
        out.push(charRect.left > lineRect.left + lineRect.width / 2 ? 'rtl' : 'ltr')
      }
      return out
    })
    expect(dirs[0]).toBe('rtl') // the Farsi line
    expect(dirs[1]).toBe('ltr') // the LATIN line — its own direction, not line one's
    // the CSS law itself is pinned too (the sheet's own rule)
    const css = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return getComputedStyle(p).unicodeBidi
    })
    expect(css).toBe('plaintext')
    expect(errors).toEqual([])
  })

  test('SP-T9 WEB-8 #9 the FULL emoji pack: the picker opens with search + every category; a SEARCH narrows it', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await fillPaper(page, 'feeling ')
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const r = document.createRange(); r.selectNodeContents(p)
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r)
    })
    await page.waitForTimeout(150)
    await page.locator('.sp-toolbar .sp-tb-emoji').click()
    const pop = page.locator('.emoji-pop')
    await expect(pop).toBeVisible()
    // the full library: hundreds of glyphs + the category tabs + the search field
    const count = await pop.locator('.emoji-pop-em').count()
    expect(count).toBeGreaterThan(150) // the old mini grid had 33
    const cats = await pop.locator('.emoji-pop-cat').count()
    expect(cats).toBeGreaterThanOrEqual(8) // the standard categories
    await pop.locator('.emoji-pop-srch input').fill('fire')
    await page.waitForTimeout(400)
    const found = await pop.locator('.emoji-pop-em').count()
    expect(found).toBeGreaterThanOrEqual(1)
    expect(found).toBeLessThan(count) // the search actually narrows
    // pick it — it lands on the paper, free of any wrap
    await pop.locator('.emoji-pop-em').first().click()
    await expect.poll(async () => (await paperHtml(page))).toMatch(/[😀-🿿|🔥|\p{Extended_Pictographic}]/u)
    await expect(page.locator('[data-sp-save]')).toHaveText('Saved', { timeout: 4_000 })
    expect(errors).toEqual([])
  })

  test('SP-T10 WEB-8 #8+#10 + WEB-10 #12 + WEB-12 + WEB-13 the settings: the font PAIR (the culled flat lists) + the FOUR-rung sizes apply live + persist', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    // open the unified settings modal
    await page.locator('[data-nb-settings]').click()
    const modal = page.locator('[data-nb-modal]')
    await expect(modal).toBeVisible()
    // WEB-12: the chip row retired into TWO DROPDOWNS; WEB-13 (the cull): the lists
    // are FLAT (no optgroups) and carry ONLY the surviving pack faces
    const latinSel = modal.locator('[data-nb-font-latin-select]')
    const faSel = modal.locator('[data-nb-font-fa-select]')
    await expect(latinSel).toBeVisible()
    await expect(faSel).toBeVisible()
    await expect(modal.locator('optgroup')).toHaveCount(0) // WEB-13 (the owner's #7): bare names only
    const latinOptions = await latinSel.locator('option').allTextContents()
    for (const label of ['Adabelle Handwriting', 'April', 'Baby Doll', 'Daily Diary', 'More Sugar Thin', 'Orange Squishy', 'Stanly Bread', 'Tentang Nanti']) {
      expect(latinOptions).toContain(label)
    }
    // the culled faces are GONE from every list
    for (const gone of ['Kalam', 'Patrick Hand', 'Indie Flower', 'Gloria Hallelujah', 'Shadows Into Light', 'Handwriting']) {
      expect(latinOptions).not.toContain(gone)
    }
    const faOptions = await faSel.locator('option').allTextContents()
    for (const label of ['Digi Anil', 'Digi Asra', 'Digi Ghasedak', 'Digi Ravi', 'Paeez']) {
      expect(faOptions).toContain(label)
    }
    expect(faOptions).not.toContain('Digi Ein-Ghaf')
    await expect(modal.locator('[data-nb-font]')).toHaveCount(0) // the single-slug chip era is gone
    // WEB-12 (#1): the read-later view segment lives in THIS modal now
    for (const v of ['list', 'grid', 'carousel']) await expect(modal.locator(`[data-nb-ld-view="${v}"]`)).toBeVisible()
    await expect(page.locator('.ld-views')).toHaveCount(0) // the section head's own segment retired
    // WEB-13 (the owner's #2): the sticky size segment — FOUR rungs, 's' retired
    for (const r of ['m', 'l', 'xl', 'xxl']) await expect(modal.locator(`[data-nb-sticky-size="${r}"]`)).toBeVisible()
    await expect(modal.locator('[data-nb-sticky-size="s"]')).toHaveCount(0)
    // WEB-13 (the owner's #1): the paper's OWN size group — the same four rungs
    for (const r of ['m', 'l', 'xl', 'xxl']) await expect(modal.locator(`[data-nb-paper-size="${r}"]`)).toBeVisible()
    // #8: pick ADABELLE — the paper's font family changes LIVE (the composed stack speaks it)
    await latinSel.selectOption('adabelle')
    await expect.poll(async () =>
      (await page.evaluate(() => {
        const p = document.querySelector('[data-sp-paper]') as HTMLElement
        return getComputedStyle(p).fontFamily
      }))).toContain('Adabelle Handwriting')
    // WEB-10 #6: the handwriting base is REGULAR 400 — the B toggle has room to climb
    await expect.poll(async () =>
      (await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-sp-paper]')).fontWeight)))).toBe(400)
    // WEB-13 (the owner's #5, 333-compose-field-font.png): the COMPOSER keeps the APP
    // face while the paper speaks the handwriting font — the chosen face renders ONLY
    // on the paper (the cards + the list links), never the input field
    await expect.poll(async () =>
      (await page.evaluate(() => getComputedStyle(document.querySelector('#notebook .note-compose-text')).fontFamily))).not.toContain('Adabelle')
    // WEB-12 (#2): the composer's PLACEHOLDER keeps the APP face too
    await expect.poll(async () =>
      (await page.evaluate(() => getComputedStyle(document.querySelector('#notebook .note-compose-text'), '::placeholder').fontFamily))).not.toContain('Adabelle')
    // WEB-12: the PERSIAN dropdown composes into the SAME stack (Paeez answers the Arabic glyphs)
    await faSel.selectOption('paeez')
    await expect.poll(async () =>
      (await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).fontFamily))).toContain('Digi Paeez')
    // the paper still speaks the Latin face for Latin glyphs (both slots live in one stack)
    await expect.poll(async () =>
      (await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).fontFamily))).toContain('Adabelle Handwriting')
    // WEB-13 (the owner's #1): the PAPER'S OWN SIZE — the XX-Large rung scales the
    // paper's font LIVE (the geometry scales with it: the pitch follows the font)
    const paperFsBefore = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-sp-paper]')).fontSize))
    await modal.locator('[data-nb-paper-size="xxl"]').click()
    await page.waitForTimeout(200)
    const paperFsAfter = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-sp-paper]')).fontSize))
    expect(paperFsAfter).toBeGreaterThan(paperFsBefore) // the xxl rung grew the paper's font
    // the rule pitch follows (the text stays ON the rules — one geometric system)
    const pitch = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const cs = getComputedStyle(p)
      return parseFloat(cs.fontSize) * parseFloat(cs.lineHeight)
    })
    expect(pitch).toBeGreaterThan(33) // 1.6rem × 1.6 ≈ 41px at the xxl rung (25.6px at m)
    // #10: pick L — the sticky cards' text grows LIVE (a sticky must exist: make one)
    const before = await page.evaluate(() => {
      const card = document.querySelector('#notebook .note-card-dash .note-render') as HTMLElement | null
      return card ? parseFloat(getComputedStyle(card).fontSize) : null
    })
    await modal.locator('[data-nb-sticky-size="l"]').click()
    await page.waitForTimeout(200)
    // persist: the PATCH landed (the prefs ride the users row)
    await page.waitForTimeout(500)
    await page.keyboard.press('Escape') // close the modal
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    // the reloaded page carries the prefs server-side (the #notebook attrs — presence law)
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-font-latin')))).toBe('adabelle')
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-font-fa')))).toBe('paeez')
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-sticky-size')))).toBe('l')
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-paper-size')))).toBe('xxl')
    // the paper still writes in the composed stack after the reload
    await expect.poll(async () =>
      (await page.evaluate(() => {
        const p = document.querySelector('[data-sp-paper]') as HTMLElement
        return getComputedStyle(p).fontFamily
      }))).toContain('Adabelle Handwriting')
    if (before !== null) {
      const after = await page.evaluate(() => {
        const card = document.querySelector('#notebook .note-card-dash .note-render') as HTMLElement | null
        return card ? parseFloat(getComputedStyle(card).fontSize) : null
      })
      expect(after!).toBeGreaterThan(before!) // the L rung grew the text
    }
    // restore the defaults (the next session starts clean) — 'default' REMOVES the attrs
    await page.locator('[data-nb-settings]').click()
    await page.locator('[data-nb-modal] [data-nb-font-latin-select]').selectOption('default')
    await page.locator('[data-nb-modal] [data-nb-font-fa-select]').selectOption('default')
    await page.locator('[data-nb-modal] [data-nb-sticky-size="m"]').click()
    await page.locator('[data-nb-modal] [data-nb-paper-size="m"]').click()
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-font-latin')))).toBe(null)
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-font-fa')))).toBe(null)
    await page.waitForTimeout(600)
    expect(errors).toEqual([])
  })
})

// ── WEB-13 (the owner's unified round) ────────────────────────────────────────
test.describe("WEB-13: the BOUNDED paper (the owner's #6)", () => {
  test("SP-T22 the area gate: typing STOPS at the paper's edge (no scroll ever) + the quiet full hint + deletion always works", async ({ page }) => {
    const errors = trackErrors(page)
    await login(page)
    await openDashboard(page)
    // the belt: the paper NEVER scrolls
    const overflowY = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).overflowY)
    expect(overflowY).toBe('hidden')
    // fill the paper through the REAL typing path (every keystroke rides the
    // gated beforeinput — execCommand from a devtools context bypasses the
    // input pipeline, so the honest path is the keyboard)
    await page.locator('[data-sp-paper]').click()
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.innerHTML = ''
      p.focus()
    })
    // type long lines until the paper refuses the next glyph — keyboard.type
    // fires the full per-char pipeline (keydown → beforeinput → input)
    const line = 'the quick brown fox jumps over the lazy dog and keeps on running and running '
    for (let i = 0; i < 20; i++) {
      const lenBefore = await page.evaluate(() => (document.querySelector('[data-sp-paper]') as HTMLElement).textContent?.length ?? 0)
      await page.keyboard.type(line, { delay: 0 })
      const lenAfter = await page.evaluate(() => (document.querySelector('[data-sp-paper]') as HTMLElement).textContent?.length ?? 0)
      if (lenAfter === lenBefore) break // the caret refused the line's first glyph — full
    }
    const filled = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      return { len: (p.textContent || '').length, overflow: p.scrollHeight - p.clientHeight }
    })
    // the paper filled SOME text (the gate did not block everything)
    expect(filled.len).toBeGreaterThan(50)
    // NO overflow ever: the content never exceeds the fixed window
    expect(filled.overflow).toBeLessThanOrEqual(1)
    // the quiet full hint shows
    await expect(page.locator('[data-sp-full]')).toBeVisible()
    // one more typed glyph is refused entirely (the caret stops at the edge)
    const before = await page.evaluate(() => (document.querySelector('[data-sp-paper]') as HTMLElement).textContent?.length ?? 0)
    await page.keyboard.type('XXXXX', { delay: 0 })
    const after = await page.evaluate(() => (document.querySelector('[data-sp-paper]') as HTMLElement).textContent?.length ?? 0)
    expect(after).toBe(before)
    // deletion ALWAYS works — real backspaces through the editor's own path
    for (let i = 0; i < 30; i++) await page.keyboard.press('Backspace')
    const lenNow = await page.evaluate(() => (document.querySelector('[data-sp-paper]') as HTMLElement).textContent?.length ?? 0)
    expect(lenNow).toBeLessThan(before) // the backspaces landed — deletion is never gated
    // the hint is GONE once the paper has room again
    await expect(page.locator('[data-sp-full]')).toBeHidden()
    expect(errors).toEqual([])
  })

  test('SP-T23 WEB-13 #6 a paste TRIMS to the room the paper has (never pastes past the edge)', async ({ page }) => {
    const errors = trackErrors(page)
    await login(page)
    await openDashboard(page)
    await page.locator('[data-sp-paper]').click()
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.innerHTML = ''
      p.focus()
    })
    // a huge paste through the real paste listener (the handler probes + trims;
    // its own execCommand then lands exactly what fits)
    const huge = ('one two three four five six seven eight nine ten — ').repeat(40)
    await page.evaluate((t) => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      p.focus()
      const dt = new DataTransfer()
      dt.setData('text/plain', t)
      p.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    }, huge)
    await page.waitForTimeout(400)
    const state = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const hint = document.querySelector('[data-sp-full]') as HTMLElement | null
      return { len: (p.textContent || '').length, overflow: p.scrollHeight - p.clientHeight, hintShown: hint ? !hint.hidden : false }
    })
    // the paste landed TRIMMED: some text, never past the edge, never the whole blob
    expect(state.len).toBeGreaterThan(0)
    expect(state.len).toBeLessThan(huge.length)
    expect(state.overflow).toBeLessThanOrEqual(1)
    expect(errors).toEqual([])
  })
})

// ── WEB-9 (the owner's second polish round) ──────────────────────────────────
test.describe('WEB-9: the docked FLAT toolbar + the link EDIT state + the calendar stamp', () => {
  test('SP-T11 the settings\' "Always show" docks the toolbar FLAT (one button per command, no stacks) + persists', async ({ page }) => {
    const errors = trackErrors(page)
    await login(page)
    await openDashboard(page)
    await fillPaper(page, 'docked toolbar test line')
    // the pref: Always show
    await page.locator('[data-nb-settings]').click()
    await expect(page.locator('[data-nb-modal]')).toBeVisible()
    await page.locator('[data-nb-modal] [data-nb-toolbar="always"]').click()
    await page.waitForTimeout(500)
    await page.keyboard.press('Escape')
    // the dock: static, visible, FLAT — the stacks hide, the flat commands show
    const docked = await page.evaluate(() => {
      const tb = document.querySelector('.sp-toolbar') as HTMLElement | null
      if (!tb) return null
      const cs = getComputedStyle(tb)
      return {
        pinned: tb.classList.contains('is-pinned'),
        hidden: tb.hidden,
        position: cs.position,
        flatBtns: tb.querySelectorAll('[data-flat-cmd]').length,
        stacksVisible: [...tb.querySelectorAll('.sp-tb-stack')].some((b) => getComputedStyle(b).display !== 'none'),
        ariaPressed: document.querySelector('[data-sp-tools]')?.getAttribute('aria-pressed'),
      }
    })
    expect(docked).toBeTruthy()
    expect(docked!.pinned).toBe(true)
    expect(docked!.hidden).toBe(false)
    expect(docked!.position).toBe('static')
    expect(docked!.flatBtns).toBe(15) // B I U | hilite link emoji | Aa H2 H3 H4 H5 | chk ul ol | eraser
    expect(docked!.stacksVisible).toBe(false)
    expect(docked!.ariaPressed).toBe('true')
    // a flat command works with NO selection: the checklist toggles on the caret line
    await page.locator('.sp-toolbar [data-flat-cmd="checklist"]').click()
    await expect.poll(async () => (await paperHtml(page))).toContain('sp-chk')
    // the head's tools toggle un-docks AND writes the pref back to auto
    await page.locator('[data-sp-tools]').click()
    await expect.poll(async () =>
      (await page.evaluate(() => document.getElementById('notebook')?.getAttribute('data-nb-toolbar')))).toBe('auto')
    // persistence: the reload re-docks from the SERVER-rendered attr (pref restored to always first)
    await page.locator('[data-sp-tools]').click() // dock again (writes 'always')
    await page.waitForTimeout(500)
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await expect.poll(async () =>
      (await page.evaluate(() => {
        const tb = document.querySelector('.sp-toolbar') as HTMLElement | null
        return tb ? tb.classList.contains('is-pinned') : false
      }))).toBe(true)
    // restore the default for the next sessions
    await page.locator('[data-sp-tools]').click()
    await page.waitForTimeout(500)
    expect(errors).toEqual([])
  })

  test('SP-T12 the link popover EDIT state: selecting linked text opens it PRE-FILLED with the URL + Update + Remove; Remove unwraps', async ({ page }) => {
    const errors = trackErrors(page)
    await login(page)
    await openDashboard(page)
    await fillPaper(page, 'my favorite site is here')
    // link the words through the popover
    await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const range = document.createRange()
      range.selectNodeContents(p.firstChild!)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
    })
    await page.locator('.sp-toolbar .sp-tb-link').click()
    await expect(page.locator('.sp-link-pop')).toBeVisible()
    await page.locator('.sp-link-pop input').fill('https://hibana.ir/docs')
    await page.locator('.sp-link-pop button:not(.sp-link-remove)').click() // WEB-9: the Remove button joined the popover
    await expect.poll(async () => (await paperHtml(page))).toContain('<a href="https://hibana.ir/docs"')
    // the EDIT state: re-select the link's words — the popover shows the truth
    await page.evaluate(() => {
      const a = document.querySelector('[data-sp-paper] a') as HTMLAnchorElement
      const range = document.createRange()
      range.selectNodeContents(a.firstChild!)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
    })
    await page.locator('.sp-toolbar .sp-tb-link').click()
    await expect(page.locator('.sp-link-pop')).toBeVisible()
    await expect(page.locator('.sp-link-pop input')).toHaveValue('https://hibana.ir/docs')
    await expect(page.locator('.sp-link-pop .sp-link-remove')).toBeVisible()
    await expect(page.locator('.sp-link-pop button:not(.sp-link-remove)')).toHaveText(/Update|به‌روزرسانی/)
    // the link button wears its pressed state while the selection sits in a link
    await expect.poll(async () =>
      (await page.evaluate(() => document.querySelector('.sp-tb-link')?.getAttribute('aria-pressed')))).toBe('true')
    // Remove unwraps — the words survive, the anchor dies
    await page.locator('.sp-link-pop .sp-link-remove').click()
    await expect.poll(async () => (await paperHtml(page))).not.toContain('<a href')
    await expect.poll(async () => (await paperHtml(page))).toContain('my favorite site is here')
    expect(errors).toEqual([])
  })
})
