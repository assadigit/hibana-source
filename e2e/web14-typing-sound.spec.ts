// e2e/web14-typing-sound.spec.ts — WEB-14: the mechanical keyboard (typing sounds),
// the owner-approved plan of 2026-12-30. Default OFF (opt-in): with no pref set,
// nothing loads (no /js/typing-sound.js, no /audio/* bytes, no listener). The two
// scopes gate where typing sounds; the settings row is the one control surface.
//
// The battery (the plan's five):
//   1) default — vault typing makes zero plays + zero /audio/ requests + the module
//      never loads (the dark default is the whole feature's premise);
//   2) notes — vault typing maps a→click · Space→space · Backspace→delete ·
//      Enter→enter; a project-page input and the settings email field stay silent;
//   3) everywhere — the project-page input sounds; a password field NEVER does;
//      a Ctrl+S chord never does;
//   4) the choice survives a reload (the per-device localStorage key);
//   5) "Play a sample" plays click → space → enter through the real row.
//
// window.Audio is stubbed with an init script that records play() calls — the sounds
// are asserted on the recording, not on audible output. Inter-key gaps ≥70ms keep
// the 50 ms auto-repeat throttle from eating an assertion (the patter is pinned by
// the unit battery, not here — CDP synthesizes no real key repeat).
// Run: npx playwright test e2e/web14-typing-sound.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { E2E_DB } from './fixtures/e2e-db'

const DB = E2E_DB
const PASS = 'e2e-password-123'
const U = { email: 'e2e-w14@test.local', username: 'e2e-w14', id: randomBytes(16).toString('hex') }

async function openDb(): Promise<import('node:sqlite').DatabaseSync> {
  const { DatabaseSync } = await import('node:sqlite')
  return new DatabaseSync(DB)
}

test.beforeAll(async () => {
  const db = await openDb()
  const now = new Date().toISOString()
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const hash = `pbkdf2$100000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`
  db.exec(`DELETE FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id = '${U.id}')`)
  db.exec(`DELETE FROM projects WHERE user_id = '${U.id}'`)
  db.exec(`DELETE FROM users WHERE email = '${U.email}'`)
  db.exec(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES ('${U.id}', '${U.username}', '${U.email}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`,
  )
  db.exec(
    `INSERT INTO projects (id, user_id, title, description, type, status, sort_order, created_at, updated_at)
     VALUES ('w14-p1', '${U.id}', 'W14 Project', '', 'personal', 'developing', 0, '${now}', '${now}')`,
  )
  db.close()
})

/** The Audio stub + (optionally) the pref, installed before any page script runs. */
function arm(page: Page, pref?: 'off' | 'notes' | 'everywhere') {
  void page.addInitScript((p) => {
    // @ts-expect-error — the recorder's global, asserted below
    window.__w14Plays = []
    if (p) {
      try { localStorage.setItem('hibana-typing-sound', p) } catch { /* storage denied */ }
    }
    const RealAudio = window.Audio
    class RecAudio extends RealAudio {
      // @ts-expect-error — the recording stub's own play
      play() {
        // @ts-expect-error — the recorder's global (the pool element carries its
        // own data-sound tag — the recorder never guesses from a URL)
        window.__w14Plays.push(this.dataset ? this.dataset.sound : '')
        return Promise.resolve()
      }
    }
    window.Audio = RecAudio
  }, pref)
}

async function login(page: Page): Promise<void> {
  await page.goto('/login.html')
  await page.waitForLoadState('load')
  await page.fill('[name="login"]', U.email)
  await page.fill('input[name="password"]', PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  // First-visit SW claim race (the viewport.spec write-up): settle before navigating on.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 8_000 }).catch(() => {})
  await page.waitForLoadState('load').catch(() => {})
  await page.waitForTimeout(300)
}

/** Open the Notes Vault with a fresh note focused (the vault e2e's own flow). */
async function openFreshVaultNote(page: Page): Promise<void> {
  await page.goto('/notes.html')
  await expect(page.locator('.vault-editor')).toBeVisible({ timeout: 10_000 })
  await page.click('[data-vault-new]')
  await expect(page.locator('[data-vault-title]')).toBeFocused()
}

/** Type the four mapping keys with gaps that clear the 50 ms throttle. */
async function typeFourKeys(page: Page): Promise<void> {
  await page.keyboard.type('a', { delay: 70 })
  await page.waitForTimeout(70)
  await page.keyboard.press('Space')
  await page.waitForTimeout(70)
  await page.keyboard.press('Backspace')
  await page.waitForTimeout(70)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(70)
}

/** The project page's add-task modal title input (the s86-round flow). */
async function openProjectTaskTitle(page: Page): Promise<void> {
  await page.goto('/project.html?id=w14-p1')
  await expect(page.locator('#pd-title')).toBeVisible({ timeout: 10_000 })
  await page.click('[data-pd-add="idea"]')
  const input = page.locator('#pd-taskadd-title-input')
  await expect(input).toBeVisible({ timeout: 8_000 })
  await input.click()
}

test('WEB-14.1 — default OFF: vault typing loads nothing (no module, no audio bytes, no plays)', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const audioReqs: string[] = []
  const moduleReqs: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/audio/')) audioReqs.push(r.url())
    if (r.url().includes('typing-sound')) moduleReqs.push(r.url())
  })
  arm(page) // NO pref set — the untouched default
  await login(page)
  await openFreshVaultNote(page)
  await typeFourKeys(page)
  await page.waitForTimeout(400)
  const plays = await page.evaluate(() => (window as any).__w14Plays as string[])
  expect(plays).toEqual([]) // zero plays
  expect(audioReqs).toEqual([]) // zero /audio/ requests
  expect(moduleReqs).toEqual([]) // the module never fetched
  expect(await page.evaluate(() => typeof window.hibanaTypingSound)).toBe('undefined') // …never loaded
  expect(await page.evaluate(() => typeof window.hibanaTypingSoundEnsure)).toBe('function') // the loader IS present, idle
  expect(errors).toEqual([])
})

test('WEB-14.2 — notes: vault typing maps a→click · Space→space · Backspace→delete · Enter→enter; other inputs stay silent', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const audioReqs: string[] = []
  page.on('request', (r) => { if (r.url().includes('/audio/')) audioReqs.push(r.url().split('/').pop()!.replace('.mp3', '')) })
  arm(page, 'notes')
  await login(page)

  // the module's byte contract (D-W14-2): exactly the FOUR distinct files, each
  // requested from /audio/ — the pool elements share one file URL per sound and the
  // browser's HTTP cache serves the rest of a sound's pool (one wire download per
  // file; proven server-side in the round's record)
  await openFreshVaultNote(page)
  await page.waitForTimeout(600)
  expect([...new Set(audioReqs)].sort()).toEqual(['click', 'delete', 'enter', 'space'])
  for (const f of ['click', 'delete', 'enter', 'space']) expect(audioReqs).toContain(f)

  // the vault editor (inside [data-vault-editor]) — the four-key mapping
  await typeFourKeys(page)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual(['click', 'space', 'delete', 'enter'])

  // a project-page input (the add-task title) stays silent under the notes scope
  await openProjectTaskTitle(page)
  await page.keyboard.type('hi', { delay: 80 })
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual([])

  // the settings email field (the invite input) stays silent too
  await page.goto('/settings.html')
  const invite = page.locator('input[x-model="inviteEmail"]')
  await expect(invite).toBeVisible({ timeout: 8_000 })
  await invite.click()
  await page.keyboard.type('xy', { delay: 80 })
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual([])
  expect(errors).toEqual([])
})

test('WEB-14.3 — everywhere: the project input sounds; passwords + Ctrl+S never do', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  arm(page, 'everywhere')
  await login(page)

  // the same project-page input NOW sounds under everywhere
  await openProjectTaskTitle(page)
  await page.keyboard.type('a', { delay: 80 })
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual(['click'])

  // a Ctrl+S chord inside the same focused input is silent (chords never sound)
  await page.keyboard.press('Control+s')
  await page.keyboard.press('Control+a')
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual(['click'])

  // a password field NEVER sounds — the change-password inputs on the settings page
  await page.goto('/settings.html')
  const currentPass = page.locator('input[autocomplete="current-password"]')
  await expect(currentPass.first()).toBeVisible({ timeout: 8_000 })
  await currentPass.first().click()
  await page.keyboard.type('secret', { delay: 80 })
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual([])
  expect(errors).toEqual([])
})

test('WEB-14.4 — the choice survives a reload (the per-device key)', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  arm(page, 'notes')
  await login(page)
  await openFreshVaultNote(page)
  await page.keyboard.type('a', { delay: 80 })
  await page.waitForTimeout(200)
  expect((await page.evaluate(() => (window as any).__w14Plays as string[])).length).toBe(1)

  // reload: the pref rides the localStorage key, the module loads again, typing still sounds
  await page.reload()
  await expect(page.locator('.vault-editor')).toBeVisible({ timeout: 10_000 })
  await page.click('[data-vault-new]')
  await expect(page.locator('[data-vault-title]')).toBeFocused()
  await page.keyboard.type('b', { delay: 80 })
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual(['click'])
  expect(await page.evaluate(() => localStorage.getItem('hibana-typing-sound'))).toBe('notes')
  expect(errors).toEqual([])
})

test('WEB-14.5 — the settings row: "Play a sample" plays click → space → enter, and the row drives the pref', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  arm(page) // start from the untouched default — the row itself turns it on
  await login(page)
  await page.goto('/settings.html')
  const sel = page.locator('#typing-sound-sel')
  const btn = page.locator('#typing-sound-test')
  await expect(sel).toBeVisible({ timeout: 8_000 })
  await expect(sel).toHaveValue('off') // the default reads back through the real row
  await expect(btn).toBeHidden() // the sample button is hidden while off

  await sel.selectOption('notes')
  await expect(btn).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('hibana-typing-sound'))).toBe('notes')
  // the module loaded without a reload (the row's change handler calls the loader)
  expect(await page.evaluate(() => typeof window.hibanaTypingSound)).toBe('object')

  await btn.click()
  await page.waitForTimeout(700)
  expect(await page.evaluate(() => (window as any).__w14Plays as string[])).toEqual(['click', 'space', 'enter'])
  expect(errors).toEqual([])
})
