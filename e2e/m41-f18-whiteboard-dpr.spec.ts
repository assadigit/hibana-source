// e2e/m41-f18-whiteboard-dpr.spec.ts — M41/F18 (D-201, the reproduce-first law):
// the whiteboard DPR-2 probe. A deviceScaleFactor-2 context draws a sticky at a
// known mid-sheet point and measures where the sticky-edit palette actually
// lands vs the sticky's own viewport rect. NO fix bytes exist for F18 unless
// THIS spec fails at dsf=2 (the reproduction); if it passes, the class is
// honestly recorded as not-reproduced and the fix carries zero bytes.
// Run: npx playwright test e2e/m41-f18-whiteboard-dpr.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_PASS = 'e2e-password-123'
const USER = 'e2e-m41-f18@test.local'

async function seedUser(email: string) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TEST_PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const toB64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$100000$${toB64(salt)}$${toB64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try {
    db.exec(`DELETE FROM users WHERE email = '${email}'`)
    db.exec(`DELETE FROM canvas_elements WHERE user_id = '${id}'`)
  } catch { /* may not exist yet */ }
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${id}', '${email.split('@')[0]}', '${email}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`,
  )
  db.close()
}

test.beforeAll(async () => { await seedUser(USER) })

test('M41/F18 DPR-2: the sticky-edit palette lands ON the sticky it belongs to (the 2x-drift reproduction probe)', async ({ browser }) => {
  // THE PROBE CONTEXT: deviceScaleFactor 2 — the owner's 200%-scaled display class.
  const ctx = await browser.newContext({
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
    baseURL: `http://localhost:${process.env.E2E_PORT ?? 3017}`,
  })
  const page: Page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto('/login.html')
  await page.fill('[name="login"]', USER)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 8_000 }).catch(() => {})
  await page.waitForTimeout(400)

  await page.goto('/whiteboard.html')
  await page.waitForFunction(() => {
    const nb = (window as any).hibanaNotebook
    return !!nb && !!nb.getCanvas() && (window as any).fabric
  }, null, { timeout: 10_000 })
  await page.waitForTimeout(600)

  // Draw a sticky at a KNOWN mid-sheet point (no clamp territory: mid-sheet).
  await page.click('#nb-toolbar [data-tool="note"]')
  const sheet = await page.locator('#nb-page').boundingBox()
  expect(sheet).not.toBeNull()
  const sx = sheet!.x + 340, sy = sheet!.y + 220
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  await page.mouse.move(sx + 130, sy + 130, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => {
    const c = (window as any).hibanaNotebook?.getCanvas()
    return c ? c.getObjects().filter((o: any) => o.id).length : 0
  })).toBe(1)

  // The commit opens the edit twin (beginStickyEdit) — TYPE content or the
  // editing:exited discard rule tombstones the empty note (canvas-board spec's
  // own lesson). Type first, then leave the twin through the move tool.
  await page.waitForFunction(() => {
    const ta = document.activeElement
    return !!ta && ta instanceof HTMLTextAreaElement
  }, null, { timeout: 5_000 })
  await page.keyboard.type('m41 f18 probe')
  await page.waitForTimeout(300)

  // Select it (the move tool) — the palette must appear. The tool click also
  // blurs the edit twin → editing:exited → the typed content commits + saves.
  await page.click('#nb-toolbar [data-tool="move"]')
  await expect.poll(() => page.evaluate(() => {
    const c = (window as any).hibanaNotebook?.getCanvas()
    return c ? c.getObjects().filter((o: any) => o.id).length : 0
  }), 'the sticky must survive the tool switch (the SW reload re-loads it)').toBe(1)
  const note = await page.evaluate(() => {
    const c = (window as any).hibanaNotebook.getCanvas()
    const o = c.getObjects().find((x: any) => x.id)
    if (!o) return null
    const r = o.getBoundingRect()
    const board = document.querySelector('#nb-board')!.getBoundingClientRect()
    return { left: r.left + board.left, top: r.top + board.top, width: r.width, height: r.height }
  })
  expect(note).not.toBeNull()
  await page.mouse.click(note!.left + note!.width / 2, note!.top + note!.height / 2)
  await page.waitForTimeout(300)

  const m = await page.evaluate(() => {
    const pal = document.querySelector('[data-sticky-palette]') as HTMLElement | null
    const c = (window as any).hibanaNotebook.getCanvas()
    const o = c.getObjects().find((x: any) => x.id)
    const r = o.getBoundingRect()
    const board = document.querySelector('#nb-board')!.getBoundingClientRect()
    const pr = pal!.getBoundingClientRect()
    return {
      dpr: window.devicePixelRatio,
      stickyLeft: r.left + board.left, stickyTop: r.top + board.top, stickyW: r.width, stickyH: r.height,
      palLeft: pr.left, palTop: pr.top, palW: pr.width, palH: pr.height,
      palHidden: pal!.hidden,
    }
  })
  console.log('M41/F18 probe measurements:', JSON.stringify(m, null, 1))

  // THE ASSERTION (the intended geometry): the palette hugs the sticky it
  // belongs to — horizontally starts ~4px left of the sticky's left edge
  // (mid-sheet, no clamp), vertically riding ABOVE the note's top edge
  // (palette bottom + 8 ≈ sticky top). At DPR-2 a 2x drift lands the palette
  // at ~2x the drawn point — THIS failing IS the reproduction.
  expect(m.palHidden, 'the palette must be visible with a selected sticky').toBe(false)
  const dx = Math.abs(m.palLeft + 4 - m.stickyLeft)
  const dy = Math.abs(m.palTop + m.palH + 8 - m.stickyTop)
  console.log(`M41/F18 dx=${dx.toFixed(1)}px dy=${dy.toFixed(1)}px (ratio x=${(m.palLeft / m.stickyLeft).toFixed(3)})`)
  // tolerance: the palette's own width clamp + subpixel — 12px each way.
  expect(dx, `the palette's left (${m.palLeft}) must hug the sticky's left (${m.stickyLeft}) at DPR ${m.dpr}`).toBeLessThan(12)
  expect(dy, `the palette's bottom+8 (${m.palTop + m.palH + 8}) must hug the sticky's top (${m.stickyTop}) at DPR ${m.dpr}`).toBeLessThan(12)

  await ctx.close()
})
