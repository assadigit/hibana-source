// e2e/s268-signup-prefill.spec.ts — S267 M1 (implemented in S268): the invite
// email's CTA link now carries ?code= so /signup pre-fills the invite field —
// the recipient never hand-types a 12-char code (a typo = invalid_invite = a
// bounced signup, the funnel loss the audit named).
//
//   1. /signup?code=abc123def456 → the invite input holds abc123def456.
//   2. a >100-char param is trimmed to the input's maxlength=100.
//   3. bare /signup (no param) → the field stays empty (the normal path).
//   4. the Settings invite list rows carry a copy button (the authenticated
//      surface — the audit's "a code older than one page-load could only be
//      re-typed from the screen").
//
// Run: npx playwright test e2e/s268-signup-prefill.spec.ts

import { test, expect } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_EMAIL = 'e2e-s268@test.local'
const TEST_PASS = 'e2e-password-123'

test.beforeAll(async () => {
  // The PBKDF2 shape the app verifies (the workers-smoke / s199 pattern).
  const db = new DatabaseSync(E2E_DB)
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TEST_PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const toB64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$100000$${toB64(salt)}$${toB64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try {
    // Remove a previous run's rows child-first (invites FK users.id — a bare user
    // DELETE would die on the FK and leave the row that UNIQUEs the insert).
    const prev = db.prepare('SELECT id FROM users WHERE email = ?').get(TEST_EMAIL) as { id: string } | undefined
    if (prev) db.prepare('DELETE FROM invites WHERE created_by = ?').run(prev.id)
    db.prepare('DELETE FROM users WHERE email = ?').run(TEST_EMAIL)
  } catch { /* fresh DB */ }
  db.prepare(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES (?, 's268', ?, ?, 'member', 'en', 'gregorian', 'UTC', ?, ?)`,
  ).run(id, TEST_EMAIL, hash, now, now)
  // One invite row the list can render (the copy-button leg).
  db.prepare(
    `INSERT INTO invites (id, code, created_by, created_at) VALUES (?, 's268e2ecode1', ?, ?)`,
  ).run(randomBytes(16).toString('hex'), id, now)
  db.close()
})

test('S267 M1: /signup?code= pre-fills the invite field', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(String(err)))
  await page.goto('/signup?code=abc123def456')
  await page.waitForLoadState('networkidle')
  const field = page.locator('input[name="inviteCode"]')
  await expect(field).toBeVisible()
  await expect(field).toHaveValue('abc123def456')
  expect(errors).toEqual([])
})

test('S267 M1: an over-long param is trimmed to the input maxlength (100)', async ({ page }) => {
  await page.goto('/signup?code=' + 'x'.repeat(140))
  await page.waitForLoadState('networkidle')
  const field = page.locator('input[name="inviteCode"]')
  await expect(field).toHaveValue('x'.repeat(100))
})

test('S267 M1: bare /signup leaves the invite field empty (the normal path unchanged)', async ({ page }) => {
  await page.goto('/signup')
  await page.waitForLoadState('networkidle')
  const field = page.locator('input[name="inviteCode"]')
  await expect(field).toHaveValue('')
})

test('S267 M1: the Settings invite list rows carry a copy button', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(String(err)))
  await page.goto('/login.html')
  await page.fill('[name="login"]', TEST_EMAIL)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.goto('/settings.html')
  await page.waitForLoadState('networkidle')

  // the seeded invite row renders with its copy button (data-i18n key rides the label)
  const row = page.locator('#invite-list li', { hasText: 's268e2ecode1' })
  await expect(row).toBeVisible()
  await expect(row.locator('button.ghost')).toBeVisible()
  await expect(row.locator('button.ghost')).toHaveText('Copy code')

  // clicking it writes the code to the clipboard + toasts (the permissions grant
  // pattern the suite already uses for clipboard surfaces)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await row.locator('button.ghost').click()
  await expect
    .poll(async () => page.evaluate(() => navigator.clipboard.readText()), { timeout: 5_000 })
    .toBe('s268e2ecode1')
  expect(errors).toEqual([])
})
