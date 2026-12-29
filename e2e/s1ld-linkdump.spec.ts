// e2e/s1ld-linkdump.spec.ts — WEB-3 (the Quick Notebook Expansion pack): the Link
// Dump's own battery, measured against the REAL local Node server + a real browser
// (the seed-user pattern from s0nn-scratchpaper.spec.ts):
//
//   LD-1  Capture on Enter: the input clears + the new link lands at the TOP + the
//         row persists through a reload (the account row is the source).
//   LD-2  Invalid URLs are rejected INLINE (javascript:/data:/file:/garbage) — the
//         input keeps its text, the error announces (role=alert), nothing lands.
//   LD-3  Duplicate submission prevented: a rapid second Enter of the SAME URL
//         answers the inline notice (the client guard) — one row only.
//   LD-4  Per-item delete + Undo restores the EXACT link (same id — the row is
//         byte-identical after the undo; verified through the API).
//   LD-5  Clear All + Undo restores the EXACT collection with its ordering.
//   LD-6  Hide removes the section from the layout entirely (no #linkdump in the
//         DOM) + the restore chip stays reachable; Show restores the section with
//         the data INTACT (nothing was deleted).
//   LD-7  RTL (FA UI) + 390px mobile + dark theme: the section renders, capture
//         works, no horizontal overflow.
//   LD-8  Zero console errors across the surface.
//
// Run: npx playwright test e2e/s1ld-linkdump.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_EMAIL = 'e2e-ld@test.local'
const TEST_PASS = 'e2e-password-123'
const TEST2_EMAIL = 'e2e-ld2@test.local'
let LD_USER_ID = ''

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
  LD_USER_ID = await seedUser(TEST_EMAIL, 'e2e-ld', TEST_PASS)
  await seedUser(TEST2_EMAIL, 'e2e-ld2', 'e2e-password-456')
})

test.afterEach(async () => {
  await new Promise((r) => setTimeout(r, 400))
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  try { db.exec(`DELETE FROM link_dumps WHERE user_id = '${LD_USER_ID}'`) } catch { /* the table exists once 0082 ships */ }
  try { db.exec(`UPDATE users SET link_dump_visible = 1, scratch_visible = 1, notes_visible = 1, sticky_default_color = 'yellow' WHERE id = '${LD_USER_ID}'`) } catch { /* the same window (0083) */ }
  db.close()
})

async function login(page: Page, email: string = TEST_EMAIL, pass: string = TEST_PASS) {
  await page.addInitScript(() => { try { localStorage.setItem('hibana-tour-done', '1'); localStorage.removeItem('hibana-ld-last-url') } catch { /* storage blocked */ } })
  await page.goto('/login.html')
  await page.fill('[name="login"]', email)
  await page.fill('[name="password"]', pass)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.waitForLoadState('load').catch(() => {})
  await page.waitForTimeout(400)
}

async function openDashboard(page: Page) {
  await page.goto('/app')
  await expect(page.locator('[data-ld-section]')).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(300)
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

test.describe('WEB-3: Link Dump', () => {
  test.beforeEach(async ({ page }) => { await login(page) })

  test('LD-1 capture on Enter: input clears, the link lands at the top, survives reload', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://example.com/first-link')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await expect(page.locator('[data-ld-rows] .ld-row .ld-domain')).toHaveText('example.com')
    await expect(input).toHaveValue('') // cleared on success
    // a second capture lands ABOVE the first (newest first)
    await input.fill('https://other.org/second-link')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2)
    await expect(page.locator('[data-ld-rows] .ld-row').first().locator('.ld-domain')).toHaveText('other.org')
    // reload: the account row is the source
    await page.reload()
    await expect(page.locator('[data-ld-section]')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2)
    await expect(page.locator('[data-ld-rows] .ld-row').first().locator('.ld-domain')).toHaveText('other.org')
    expect(errors).toEqual([])
  })

  test('LD-2 invalid URLs rejected inline (javascript:/data:/file:/garbage) — nothing lands', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    const err = page.locator('[data-ld-err]')
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'not a url at all', 'ftp://x.com/a']) {
      await input.fill(bad)
      await input.press('Enter')
      await expect(err).toBeVisible()
      await expect(input).toHaveValue(bad) // the text stays for correcting
      await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(0)
    }
    expect(errors).toEqual([])
  })

  test('LD-3 (WEB-5 owner bug 7): re-adding the same URL — even after a delete — ALWAYS lands a new row; the compose row never deforms', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://example.com/dupe-guard')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    // The owner's exact scenario: DELETE the link (reviewed it), then re-add it —
    // must work with NO limitation (the old same-URL guards are gone by order).
    await page.locator('[data-ld-rows] .ld-row [data-ld-del]').first().click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(0)
    await input.fill('https://example.com/dupe-guard')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    // And a deliberate duplicate re-paste also lands (the owner's expressed freedom).
    await input.fill('https://example.com/dupe-guard')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2)
    expect(await page.locator('[data-ld-err]').isVisible()).toBe(false) // no "already there" block
    // The compose row's geometry NEVER changed through any of it (owner bug 6: the
    // input never shrinks; the + keeps its true circle).
    const geometry = await page.evaluate(() => {
      const inputEl = document.querySelector('[data-ld-input]') as HTMLInputElement
      const btn = document.querySelector('.ld-save') as HTMLElement
      const ir = inputEl.getBoundingClientRect()
      const br = btn.getBoundingClientRect()
      return { inputWidth: ir.width, btnRound: Math.abs(br.width - br.height), btnRatio: br.width / br.height }
    })
    expect(geometry.inputWidth).toBeGreaterThan(150) // the field keeps its width
    expect(geometry.btnRatio).toBeCloseTo(1, 1) // a TRUE circle, never an ellipse
    // the API agrees — both rows landed
    const api = await page.evaluate(async () => {
      const r = await fetch('/api/linkdump', { headers: { Accept: 'application/json' } })
      return r.json()
    })
    expect(api.total).toBe(2)
    expect(errors).toEqual([])
  })

  test('LD-4 per-item delete + Undo restores the EXACT link', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://exact.org/path?keep=1')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    const idBefore = await page.locator('[data-ld-rows] .ld-row').first().getAttribute('data-ld-row')
    // delete
    await page.locator('[data-ld-del]').first().click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(0)
    await expect(page.locator('[data-ld-rows] .ld-empty')).toBeVisible()
    // undo
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    const idAfter = await page.locator('[data-ld-rows] .ld-row').first().getAttribute('data-ld-row')
    expect(idAfter).toBe(idBefore) // the EXACT identity (never a duplicate)
    // the server row is byte-identical
    const api = await page.evaluate(async () => {
      const r = await fetch('/api/linkdump', { headers: { Accept: 'application/json' } })
      return r.json()
    })
    expect(api.links[0].id).toBe(idBefore)
    expect(api.links[0].url).toBe('https://exact.org/path?keep=1')
    expect(errors).toEqual([])
  })

  test('LD-5 Clear All + Undo restores the EXACT collection with its ordering', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://one.org/a')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await input.fill('https://two.org/b')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2)
    await input.fill('https://three.org/c')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(3)
    const orderBefore = await page.locator('[data-ld-rows] .ld-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-ld-row')))
    // clear all
    await page.locator('[data-ld-clear]').click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(0)
    await expect(page.locator('[data-ld-rows] .ld-empty')).toBeVisible()
    // undo
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(3)
    const orderAfter = await page.locator('[data-ld-rows] .ld-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-ld-row')))
    expect(orderAfter).toEqual(orderBefore) // the exact collection, exact order
    expect(errors).toEqual([])
  })

  test('LD-6 (WEB-6 rework) hiding Read later through the UNIFIED modal: hidden server-side too, data intact, restore works', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://survives.org/x')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    // WEB-6: the eye is retired — hiding rides the UNIFIED settings modal's toggle.
    await page.locator('[data-nb-settings]').click()
    await page.locator('[data-nb-vis="ld"]').uncheck()
    await expect(page.locator('[data-ld-section]')).toBeHidden()
    await page.locator('.nb-settings-close[data-nb-close]').click()
    // The pref is ACCOUNT-level: a reload ships the section with the hidden
    // attribute (the WEB-6 rearchitecture — the node ALWAYS exists so the modal's
    // toggle is instant in both directions; the server's own fragment bytes carry
    // the pref).
    await page.reload()
    await expect(page.locator('[data-ld-section]')).toBeHidden()
    // Restore through the modal: instant (the node exists), data INTACT.
    await page.locator('[data-nb-settings]').click()
    await page.locator('[data-nb-vis="ld"]').check()
    await expect(page.locator('[data-ld-section]')).toBeVisible()
    await page.locator('.nb-settings-close[data-nb-close]').click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await expect(page.locator('[data-ld-rows] .ld-row .ld-domain')).toHaveText('survives.org')
    expect(errors).toEqual([])
  })

  test('LD-7 RTL (FA UI) + 390px + dark: the section renders + capture works + no overflow', async ({ page, browser }) => {
    const errors = trackErrors(page)
    // FA locale: seed the pref directly (the login's /me honors language_pref).
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(E2E_DB)
    db.exec(`UPDATE users SET language_pref = 'fa' WHERE id = '${LD_USER_ID}'`)
    db.close()
    try {
      await openDashboard(page)
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
      const input = page.locator('[data-ld-input]')
      await input.fill('https://rtl-test.org/فارسی')
      await input.press('Enter')
      await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
      // 390px mobile
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(200)
      await expect(page.locator('[data-ld-section]')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBeLessThanOrEqual(1) // no horizontal page overflow
      // dark theme
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'claude-dark') })
      await expect(page.locator('[data-ld-section]')).toBeVisible()
      await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
      expect(errors).toEqual([])
    } finally {
      const db2 = new DatabaseSync(E2E_DB)
      db2.exec(`UPDATE users SET language_pref = 'en' WHERE id = '${LD_USER_ID}'`)
      db2.close()
    }
  })

  test('LD-8 zero console errors across the surface (light + dark, desktop)', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://quiet.org/z')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await page.locator('[data-ld-del]').first().click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'claude-dark') })
    await page.waitForTimeout(300)
    expect(errors).toEqual([])
  })
})

// ── WEB-6: the unified settings + the see-more fold ──────────────────────────
test.describe('WEB-6: unified Quick Notebook settings', () => {
  test.beforeEach(async ({ page }) => { await login(page) })

  test('WEB-6a the see-more fold: 5 rows show, the tail hides under the faded overlay + the button; one tap unfolds', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    for (let i = 0; i < 7; i++) {
      await input.fill(`https://foldtest.example.com/${i}`)
      await input.press('Enter')
      // One capture at a time (the in-flight guard swallows a racing Enter —
      // each row must land before the next fires).
      await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(i + 1, { timeout: 8_000 })
    }
    // The fold: only 5 are VISIBLE; the wrap carries the fold marker + the overlay + the button.
    const folded = await page.evaluate(() => {
      const wrap = document.querySelector('[data-ld-rows-wrap]') as HTMLElement
      const rows = Array.from(document.querySelectorAll('.ld-row')) as HTMLElement[]
      return {
        hasFold: wrap.getAttribute('data-ld-has-fold'),
        hiddenCount: rows.filter((r) => r.classList.contains('is-folded')).length,
        overlay: !!wrap.querySelector('.ld-fold-overlay'),
        btn: wrap.querySelector('[data-ld-see-more]')?.textContent ?? '',
      }
    })
    expect(folded.hasFold).toBe('1')
    expect(folded.hiddenCount).toBe(2)
    expect(folded.overlay).toBe(true)
    expect(folded.btn).toContain('See more (2)')
    // One tap: the whole collection unfolds, the overlay + button retire.
    await page.locator('[data-ld-see-more]').click()
    const open = await page.evaluate(() => {
      const wrap = document.querySelector('[data-ld-rows-wrap]') as HTMLElement
      return {
        openAttr: wrap.getAttribute('data-ld-open'),
        hidden: document.querySelectorAll('.ld-row.is-folded').length,
        overlay: !!wrap.querySelector('.ld-fold-overlay:not([style*="display: none"])'),
      }
    })
    expect(open.openAttr).toBe('1')
    expect(open.hidden).toBe(0)
    expect(errors).toEqual([])
  })

  test('WEB-6b the unified modal hides + restores every module; the modal never closes mid-toggle', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await page.locator('[data-nb-settings]').click()
    const modal = page.locator('[data-nb-modal]')
    await expect(modal).toBeVisible()
    // Toggle Read later OFF: the section leaves, the modal STAYS.
    await page.locator('[data-nb-vis="ld"]').uncheck()
    await expect(modal).toBeVisible()
    await expect(page.locator('[data-ld-section]')).toBeHidden()
    // Toggle Sticky notes OFF: the h3 + composer leave.
    await page.locator('[data-nb-vis="notes"]').uncheck()
    await expect(page.locator('.sticky-notes-title')).toBeHidden()
    await expect(page.locator('[data-note-compose]')).toBeHidden()
    // Toggle Scratch paper OFF too: EVERYTHING hidden, the ⋯ still reachable.
    await page.locator('[data-nb-vis="scratch"]').uncheck()
    await expect(page.locator('#scratchpaper')).toBeHidden()
    await expect(page.locator('[data-nb-settings]')).toBeVisible()
    // Restore all three.
    await page.locator('[data-nb-vis="scratch"]').check()
    await page.locator('[data-nb-vis="notes"]').check()
    await page.locator('[data-nb-vis="ld"]').check()
    await expect(page.locator('#scratchpaper')).toBeVisible()
    await expect(page.locator('.sticky-notes-title')).toBeVisible()
    await expect(page.locator('[data-ld-section]')).toBeVisible()
    // The prefs truly landed on the account (the API answers the new keys).
    const prefs = await page.evaluate(async () => {
      const r = await fetch('/api/settings', { headers: { Accept: 'application/json' } })
      return (await r.json()).prefs
    })
    expect(prefs.scratch_visible).toBe(1)
    expect(prefs.notes_visible).toBe(1)
    expect(prefs.link_dump_visible).toBe(1)
    expect(errors).toEqual([])
  })

  test('WEB-6c the three line patterns switch live + the sticky default color rides the composer', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await page.locator('[data-nb-settings]').click()
    // Grid: the paper's attr flips + its background carries TWO gradients (the crossing).
    await page.locator('[data-nb-pattern="grid"]').click()
    await expect(page.locator('[data-sp-paper]')).toHaveAttribute('data-sp-pattern', 'grid')
    const grid = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).backgroundImage)
    expect(grid).toContain('repeating-linear-gradient')
    // Dots: the radial-gradient face.
    await page.locator('[data-nb-pattern="dots"]').click()
    await expect(page.locator('[data-sp-paper]')).toHaveAttribute('data-sp-pattern', 'dots')
    const dots = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sp-paper]')).backgroundImage)
    expect(dots).toContain('radial-gradient')
    // Back to lines (the default face).
    await page.locator('[data-nb-pattern="lines"]').click()
    await expect(page.locator('[data-sp-paper]')).toHaveAttribute('data-sp-pattern', 'lines')
    // The sticky default color: pick pink → the composer's hidden input carries it.
    await page.locator('[data-nb-color-sticky="pink"]').click()
    const colorVal = await page.locator('form[data-note-compose] input[name="color"]').inputValue()
    expect(colorVal).toBe('pink')
    await page.locator('.nb-settings-close[data-nb-close]').click()
    // The pattern persisted on the scratch row (the debounced PUT landed).
    await expect.poll(async () => {
      const row = await page.evaluate(() => fetch('/api/scratchpaper').then((r) => r.json()))
      return row.pattern as string
    }, { timeout: 6_000 }).toBe('lines')
    expect(errors).toEqual([])
  })

  test('WEB-12a the read-later VIEW setting lives in the unified modal ONLY (the head segment retired) + applies live', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    // the head's own segment is GONE (the owner: "must only be accessible on the note primary setting page")
    await expect(page.locator('.ld-views')).toHaveCount(0)
    await expect(page.locator('[data-ld-view-btn]')).toHaveCount(0)
    // open the unified settings modal — the segment lives there
    await page.locator('[data-nb-settings]').click()
    const modal = page.locator('[data-nb-modal]')
    await expect(modal).toBeVisible()
    // GRID: the section re-lays (display: grid) + the pref persists in localStorage
    await modal.locator('[data-nb-ld-view="grid"]').click()
    await expect(page.locator('[data-ld-section]')).toHaveAttribute('data-ld-view', 'grid')
    await expect.poll(async () =>
      (await page.evaluate(() => localStorage.getItem('hibana-ld-view')))).toBe('grid')
    const gridDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('[data-ld-rows]')).display)
    expect(gridDisplay).toBe('grid')
    // CAROUSEL: the filmstrip face (scroll-snap)
    await modal.locator('[data-nb-ld-view="carousel"]').click()
    await expect(page.locator('[data-ld-section]')).toHaveAttribute('data-ld-view', 'carousel')
    const snap = await page.evaluate(() => {
      // the filmstrip is the ROWS list itself (linkdump.css: .ld-rows carries the snap)
      const rows = document.querySelector('[data-ld-rows]') as HTMLElement
      return getComputedStyle(rows).scrollSnapType
    })
    expect(snap).toContain('x')
    // LIST: back to the hairline rows
    await modal.locator('[data-nb-ld-view="list"]').click()
    await expect(page.locator('[data-ld-section]')).toHaveAttribute('data-ld-view', 'list')
    // restore the default for the next session
    await page.evaluate(() => localStorage.setItem('hibana-ld-view', 'list'))
    await page.locator('.nb-settings-close[data-nb-close]').click()
    expect(errors).toEqual([])
  })

  test('WEB-6d the dark paper stays RULED (the WEB-5 regression the owner reported, never again)', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'claude-dark'))
    await page.waitForTimeout(300)
    const ink = await page.evaluate(() => {
      const p = document.querySelector('[data-sp-paper]') as HTMLElement
      const cs = getComputedStyle(p)
      return { bg: cs.backgroundColor, img: cs.backgroundImage, ink: cs.getPropertyValue('--sp-rule-ink') }
    })
    // The theme-fixed dark ink token (never the vanished color-mix token).
    expect(ink.ink.trim()).toBe('rgb(214 209 197 / 0.14)') // WEB-12 (#6): the dark rule softened with the light one
    expect(ink.img).not.toBe('none') // the ruling paints in dark
    expect(errors).toEqual([])
  })

  test('WEB-6e the eye is GONE from the Read later head (the unified modal owns visibility)', async ({ page }) => {
    await openDashboard(page)
    await expect(page.locator('[data-ld-hide]')).toHaveCount(0)
    await expect(page.locator('[data-ld-show]')).toHaveCount(0)
    await expect(page.locator('[data-ld-hidden]')).toHaveCount(0)
  })

  test('WEB-8a (the owner\'s #12): EVERY URL SHAPE WITH A DOMAIN captures — google.com · www.google.com · http://www.google.com all land', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    // the owner's own list of shapes — all five capture
    await input.fill('google.com')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await expect(page.locator('[data-ld-rows] .ld-row').first().locator('.ld-domain')).toHaveText('google.com')
    // the row's href carries the prepended scheme (a real destination)
    await expect(page.locator('[data-ld-rows] .ld-row .ld-link')).toHaveAttribute('href', 'https://google.com')
    for (const [i, shape] of ['www.google.com', 'http://www.google.com', 'https://google.com', 'http://google.com'].entries()) {
      await input.fill(shape)
      await input.press('Enter')
      await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2 + i, { timeout: 5_000 })
    }
    // a shape WITHOUT a domain still dies inline (localhost has no domain)
    const err = page.locator('[data-ld-err]')
    await input.fill('localhost:8787')
    await input.press('Enter')
    await expect(err).toBeVisible()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(5)
    // reload: the five shapes persisted
    await page.reload()
    await expect(page.locator('[data-ld-section]')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(5)
    expect(errors).toEqual([])
  })

  test('WEB-8b (the owner\'s #13): the capture is OPTIMISTIC — the row lands the instant Enter is pressed (no await-the-POST delay)', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    await input.fill('https://instant.example.com/x')
    // measure: the row must exist within a beat of Enter (the network round-trip
    // is NOT in the critical path anymore — the old flow awaited the POST)
    const t0 = Date.now()
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1, { timeout: 1_500 })
    const elapsed = Date.now() - t0
    expect(elapsed).toBeLessThan(1_500) // instant paint, not network-bound
    await expect(input).toHaveValue('') // the input cleared the same instant
    // a 400 from the route (a shape the client missed) rolls the row back + speaks
    expect(errors).toEqual([])
  })

  test('WEB-8c (the owner\'s ask): the optional NOTE rides the capture — [paste link] [optional note] [+] — and renders under the URL', async ({ page }) => {
    const errors = trackErrors(page)
    await openDashboard(page)
    const input = page.locator('[data-ld-input]')
    const noteInput = page.locator('[data-ld-note-input]')
    await expect(noteInput).toBeVisible() // the note field ships beside the URL
    await input.fill('google.com')
    await noteInput.fill('best search engine')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    // the note renders as its own quiet line under the URL
    await expect(page.locator('[data-ld-rows] .ld-row .ld-note')).toHaveText('best search engine')
    // both inputs cleared
    await expect(input).toHaveValue('')
    await expect(noteInput).toHaveValue('')
    // a note-less capture renders NO note line
    await input.fill('example.com')
    await input.press('Enter')
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2)
    await expect(page.locator('[data-ld-rows] .ld-row').first().locator('.ld-note')).toHaveCount(0)
    // the size hierarchy: the domain (heading) is larger than the url (reference)
    const domSize = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-ld-rows] .ld-row .ld-domain') as HTMLElement).fontSize))
    const urlSize = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-ld-rows] .ld-row .ld-url') as HTMLElement).fontSize))
    expect(domSize).toBeGreaterThan(urlSize)
    // reload: the note persisted (the row carries it)
    await page.reload()
    await expect(page.locator('[data-ld-section]')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('[data-ld-rows] .ld-row .ld-note')).toHaveText('best search engine')
    // delete + undo: the note comes back with the row
    await page.locator('[data-ld-del]').first().click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(1)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('[data-ld-rows] .ld-row')).toHaveCount(2, { timeout: 5_000 })
    await expect(page.locator('[data-ld-rows] .ld-row .ld-note').first()).toHaveText('best search engine')
    expect(errors).toEqual([])
  })
})
