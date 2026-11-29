// e2e/s268-ai-registry.spec.ts — S267 M2 (implemented in S268): the Settings AI
// model section paints the EVERGREEN registry. The e2e Node server has no Ai
// binding (the portability contract), so the registry row is SEEDED directly in
// the e2e DB with the shape a real refresh writes (source 'binding', a recent
// fetchedAt, one CURATED entry with measured neurons + one AUTO entry with
// null neurons/fa 'unknown') — the page then exercises the real paint paths:
//
//   1. the select renders the registry; the DEFAULT option carries the
//      "Default (auto-picked)" badge
//   2. an AUTO entry's note line paints the honest auto copy (no fabricated
//      neuron numbers) + "Persian: unverified"
//   3. the muted "Model list auto-refreshed" line shows for source 'binding'
//   4. a forced-dead saved pick (localStorage = the deprecated qwen3-30b) shows
//      the dead-pick notice and selects the default (localStorage NOT rewritten)
//
// Run: npx playwright test e2e/s268-ai-registry.spec.ts

import { test, expect } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { E2E_DB } from './fixtures/e2e-db'

const TEST_EMAIL = 'e2e-s268ai@test.local'
const TEST_PASS = 'e2e-password-123'

/** The registry row a real refresh would write today: mistral (curated, the
 *  live-probed default) + gpt-oss-120b (auto-discovered — null neurons). */
const MODELS_JSON = JSON.stringify([
  {
    model: '@cf/mistralai/mistral-small-3.1-24b-instruct',
    label: 'Mistral Small 3.1 24B Instruct',
    note: 'Default — pure instruct (fast, ~3-5n/call). Good FA polish. Best all-rounder.',
    fa: 'strong',
    inPerM: 5800,
    outPerM: 22000,
    auto: { createdAt: '2025-03-18 03:28:37.890', ctx: 128000, fc: true, reasoning: false },
  },
  {
    model: '@cf/openai/gpt-oss-120b',
    label: 'Gpt Oss 120b',
    note: 'auto',
    fa: 'unknown',
    inPerM: null,
    outPerM: null,
    auto: { createdAt: '2025-08-05 00:00:00.000', ctx: 128000, fc: true, reasoning: true },
  },
])
const DEFAULT_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct'

test.beforeAll(async () => {
  const { DatabaseSync: DB } = await import('node:sqlite')
  const db = new DB(E2E_DB)
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TEST_PASS), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const toB64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$100000$${toB64(salt)}$${toB64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try {
    const prev = db.prepare('SELECT id FROM users WHERE email = ?').get(TEST_EMAIL) as { id: string } | undefined
    if (prev) db.prepare('DELETE FROM invites WHERE created_by = ?').run(prev.id)
    db.prepare('DELETE FROM users WHERE email = ?').run(TEST_EMAIL)
  } catch { /* fresh DB */ }
  db.prepare(
    `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
     VALUES (?, 's268ai', ?, ?, 'member', 'en', 'gregorian', 'UTC', ?, ?)`,
  ).run(id, TEST_EMAIL, hash, now, now)
  // The refreshed registry row (the exact cache shape; source binding + fresh fetch).
  try {
    db.prepare(
      `INSERT INTO ai_models_cache (id, models_json, default_model, fetched_at, source)
       VALUES (1, ?, ?, ?, 'binding')
       ON CONFLICT(id) DO UPDATE SET models_json = excluded.models_json, default_model = excluded.default_model, fetched_at = excluded.fetched_at, source = 'binding'`,
    ).run(MODELS_JSON, DEFAULT_MODEL, now)
  } catch {
    // A migration-window race on a reused DB — the row from a prior run stands.
  }
  db.close()
})

test('S267 M2: the Settings AI select renders the registry with the auto-picked default badge', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(String(err)))
  await page.goto('/login.html')
  await page.fill('[name="login"]', TEST_EMAIL)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.goto('/settings.html')
  await page.waitForLoadState('networkidle')

  const sel = page.locator('#ai-model-sel')
  await expect(sel).toBeVisible()
  // both registry entries render as options
  await expect(sel.locator(`option[value="${DEFAULT_MODEL}"]`)).toBeAttached()
  await expect(sel.locator('option[value="@cf/openai/gpt-oss-120b"]')).toBeAttached()
  // the default option carries the badge
  await expect(sel.locator(`option[value="${DEFAULT_MODEL}"]`)).toContainText('Default (auto-picked)')
  // the default is selected (no saved pick)
  await expect(sel).toHaveValue(DEFAULT_MODEL)
  // the refreshed line shows for source 'binding'
  await expect(page.locator('#ai-refreshed-at')).toBeVisible()
  await expect(page.locator('#ai-refreshed-at')).toContainText('auto-refreshed')
  expect(errors).toEqual([])
})

test('S267 M2: an auto-discovered entry paints the honest note (auto copy + unverified Persian, no fabricated numbers)', async ({ page }) => {
  await page.goto('/login.html')
  await page.fill('[name="login"]', TEST_EMAIL)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.goto('/settings.html')
  await page.waitForLoadState('networkidle')

  const sel = page.locator('#ai-model-sel')
  await expect(sel).toBeVisible()
  // pick the auto entry — the change handler repaints the note from the cached registry
  await sel.selectOption('@cf/openai/gpt-oss-120b')
  const note = page.locator('#ai-model-note')
  await expect(note).toContainText('auto-discovered')
  await expect(note).toContainText('unverified')
  await expect(note).not.toContainText('neurons/M tok') // no fabricated numbers
  // and back to the curated entry — the measured numbers return
  await sel.selectOption(DEFAULT_MODEL)
  await expect(note).toContainText('neurons/M tok')
  await expect(note).toContainText('Persian: strong')
})

test('S267 M2: a forced-dead saved pick (the deprecated qwen3-30b) shows the dead-pick notice + selects the default, localStorage untouched', async ({ page }) => {
  await page.goto('/login.html')
  await page.fill('[name="login"]', TEST_EMAIL)
  await page.fill('[name="password"]', TEST_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  // the stale saved pick: qwen3-30b left both the catalog AND the static registry
  await page.evaluate(() => localStorage.setItem('hibana-ai-model', '@cf/qwen/qwen3-30b-a3b-fp8'))
  await page.goto('/settings.html')
  await page.waitForLoadState('networkidle')

  const sel = page.locator('#ai-model-sel')
  await expect(sel).toBeVisible()
  // the UI selects the auto-picked default (NOT the dead pick)
  await expect(sel).toHaveValue(DEFAULT_MODEL)
  // the notice explains
  const notice = page.locator('#ai-dead-pick')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('no longer available')
  // localStorage is deliberately NOT rewritten (the server-side resolver enforces)
  const stored = await page.evaluate(() => localStorage.getItem('hibana-ai-model'))
  expect(stored).toBe('@cf/qwen/qwen3-30b-a3b-fp8')
})
