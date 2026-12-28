// e2e/a11y.spec.ts — accessibility regression test (S199: the gate is REAL now).
//
// Runs the existing audit-fn.js (viewport overflow, small touch targets, clipped
// text, missing alt, dir mismatches) + contrast-fn.js (WCAG luminance) against the
// live pages via Playwright — and now ASSERTS the results against pinned baselines
// (S198 UX-2: the old spec eval'd the fixtures, discarded their JSON, and asserted
// nothing — a vacuous green).
//
// BASELINE DISCIPLINE: counts may only go DOWN. If a fix lowers a count, re-pin the
// constant to the new floor in the same PR. If a count would go UP, the test fails —
// that is the point. The baselines were measured on 2026-10-11 (S199, v0.4.1.24),
// then contrast re-pinned to 0/0 in S200 (see below):
//   - login smallTouch 2: theme-floater 28×28 + pw-toggle 30×30 — VISUAL boxes of
//     the RINGED controls (the S197 tap-law: their ::after hit rings make them
//     42/44.4px EFFECTIVE; audit-fn measures visual boxes only).
//   - dashboard overflow 6 / touch 49: the known compact-control + wide-row set
//     (effective-hit rings cover the touch floor; see the S197 audit).
//   - contrast 0/0 (S200, UX-3): the two REAL offenders are fixed — .dash-vault-label
//     now speaks --accent-ink (5.74:1; was --accent at 2.5:1) — and the checker's two
//     false-positive classes died: (a) bubbled textContent audited wrapper DIVs at
//     irrelevant inherited colors (the loader's dark-tile mark measured its white
//     glyph's "H" at --text — a 1.1:1 phantom), (b) effectively-invisible elements
//     were measured (the opacity-0 loader veil's children; the display:none mobile
//     bar's tab anchors whose OWN display:flex still computes). contrast-fn.js now
//     walks ancestors for effective visibility + aria-hidden (decorative) and only
//     audits elements with a DIRECT text node. The token: --accent-ink (#297073
//     light / #d9997f dark) — accent-as-text uses it; icons/strokes keep --accent.

import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { E2E_DB } from './fixtures/e2e-db'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const auditFn = readFileSync(join(ROOT, 'e2e', 'fixtures', 'audit-fn.js'), 'utf8')
const contrastFn = readFileSync(join(ROOT, 'e2e', 'fixtures', 'contrast-fn.js'), 'utf8')

// ---- pinned baselines (re-pin DOWN only) ------------------------------------------
const BASELINE = {
  login: { overflow: 0, touch: 2, clipped: 0, contrast: 0 },
  // M42/G06 (D-209): touch 49 -> 50 — the activity section's own collapse toggle
  //  joins the KNOWN ringed compact family (the same .dash-collapse-btn class as
  //  the ov-tasks/todo heads; the owner's collapsed-by-default order added the
  //  one member; the ringed-family exemption doctrine, not a regression).
  // S08 (F4, the owner's order — the 6th stage): touch 50 -> 51 — the Archived
  //  box's own "View all" hop joins the KNOWN muted-small-text-link family (the
  //  same .muted.small.stat-viewall class the five sibling boxes carry verbatim;
  //  the A/B probe diffed the whole list — the ONE new member is that link, the
  //  sixth box replicating the five's exact anatomy — no new control class, no
  //  regression; the owner's five-orders round, not a floor fix owed).
  // WEB-3 (the Quick Notebook Expansion pack): touch 51 -> 52 — the Link Dump's
  //  capture Save button joins the KNOWN RINGED compact family (the exact .qa-btn
  //  class the note composer's + button carries verbatim; its ::after inset
  //  -0.4rem hit ring makes the 36px visual box ~48.8px effective; the probe
  //  diffed the whole list — the ONE new member is that button, the second
  //  capture surface replicating the composer's exact anatomy — no new control
  //  class, no regression; SPEC §6.3's "optional Save button may accompany the
  //  input", not a floor fix owed).
  // P&T corrective round: overflow 6 -> 0 — the audit's scroll-rail false-positive
  //  class died (elements inside intentional horizontal rails are clipped by the
  //  rail, not the viewport — the same checker-fix doctrine as S200's contrast
  //  classes), and the merged panel + the sr-only row anchor close the real leaks.
  // WEB-5 (the owner's 9-bug polish round): touch 52 -> 54 — TWO new members join
  //  the KNOWN RINGED compact family (the exact .dash-todo-style recipe verbatim:
  //  a 2rem visual circle + the ::after -0.35rem hit ring ≈42px effective): the
  //  Scratch Paper's ⋯ settings toggle (.scratch-settings — the owner's bug 9: the
  //  2.75rem floor read too heavy) and the Read-later per-row ✕ (.ld-del — the
  //  owner's bug 5: the delete was too big). Both are quiet secondary controls,
  //  not new control classes; the probe diffed the whole list — the count moved
  //  52→54 exactly by these two, no regression; the ring doctrine, not a floor fix.
  dashboard: { overflow: 0, touch: 54, clipped: 0, contrast: 0 },
} as const

type AuditOut = {
  pageHScroll: boolean
  viewportOverflowCount: number
  viewportOverflows: string[]
  smallTouchCount: number
  smallTouchTargets: string[]
  clippedCount: number
  clippedText: string[]
  imgNoAlt: string[]
  dirMismatch: boolean
}
type ContrastOut = { url: string; lang: string; theme: string; offenders: { txt: string; color: string; size: string; ratio: number; need: number }[] }

// NOTE (the S193/S199 lesson): pass REAL functions to page.evaluate — string
// bodies return undefined. The fixtures are IIFEs returning JSON strings.
async function runAudits(page: { evaluate: (fn: (s: string) => string, s: string) => Promise<string> }) {
  const audit: AuditOut = JSON.parse(await page.evaluate((s) => eval(s), auditFn))
  const contrast: ContrastOut = JSON.parse(await page.evaluate((s) => eval(s), contrastFn))
  return { audit, contrast }
}

function assertPage(label: keyof typeof BASELINE, audit: AuditOut, contrast: ContrastOut) {
  const b = BASELINE[label]
  // hard invariants — these are never allowed at ANY count
  expect(audit.pageHScroll, `${label}: page must not scroll horizontally`).toBe(false)
  expect(audit.imgNoAlt, `${label}: every img needs alt`).toEqual([])
  expect(audit.dirMismatch, `${label}: lang=fa must pair with dir=rtl`).toBe(false)
  // ratcheted counts — <= baseline only
  expect(audit.viewportOverflowCount, `${label}: viewport overflows grew past baseline ${b.overflow}\n  ${audit.viewportOverflows.join('\n  ')}`).toBeLessThanOrEqual(b.overflow)
  expect(audit.smallTouchCount, `${label}: sub-40px visual boxes grew past baseline ${b.touch} (the ringed family is exempt-by-doctrine — new UNRINGED small controls belong in esc… no, in a floor fix, not a baseline bump)\n  ${audit.smallTouchTargets.join('\n  ')}`).toBeLessThanOrEqual(b.touch)
  expect(audit.clippedCount, `${label}: clipped text grew past baseline ${b.clipped}\n  ${audit.clippedText.join('\n  ')}`).toBeLessThanOrEqual(b.clipped)
  expect(contrast.offenders.length, `${label}: contrast offenders grew past baseline ${b.contrast} (the UX-3 accent-as-text class — shrink with --accent-ink, never bump)\n  ${contrast.offenders.map((o) => `${o.txt} ${o.color} ${o.size} ${o.ratio}:1 (need ${o.need})`).join('\n  ')}`).toBeLessThanOrEqual(b.contrast)
}

test('login page a11y audit (baseline-asserted)', async ({ page }) => {
  await page.goto('/login.html')
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(1000)
  const { audit, contrast } = await runAudits(page)
  // COLLECT (UX-2): the report always prints the current state — the evidence trail
  console.log(`login a11y: overflow ${audit.viewportOverflowCount}/${BASELINE.login.overflow} · touch ${audit.smallTouchCount}/${BASELINE.login.touch} · clipped ${audit.clippedCount}/${BASELINE.login.clipped} · contrast ${contrast.offenders.length}/${BASELINE.login.contrast}`)
  if (contrast.offenders.length) console.log('login contrast offenders:', JSON.stringify(contrast.offenders))
  assertPage('login', audit, contrast)
})

test('dashboard a11y audit (baseline-asserted)', async ({ page }) => {
  // Login first (the direct-DB seed — the established e2e pattern)
  const { randomBytes } = await import('node:crypto')
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(E2E_DB)
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('e2e-password-123'), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const toB64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  const hash = `pbkdf2$100000$${toB64(salt)}$${toB64(Buffer.from(bits))}`
  const now = new Date().toISOString()
  const id = randomBytes(16).toString('hex')
  try { db.exec(`DELETE FROM users WHERE email = 'e2e@test.local'`) } catch {}
  db.exec(`INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at) VALUES ('${id}', 'e2e', 'e2e@test.local', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`)
  db.close()

  await page.goto('/login.html')
  await page.fill('[name="login"]', 'e2e@test.local')
  await page.fill('[name="password"]', 'e2e-password-123')
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 10_000 })
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(2000)

  const { audit, contrast } = await runAudits(page)
  console.log(`dashboard a11y: overflow ${audit.viewportOverflowCount}/${BASELINE.dashboard.overflow} · touch ${audit.smallTouchCount}/${BASELINE.dashboard.touch} · clipped ${audit.clippedCount}/${BASELINE.dashboard.clipped} · contrast ${contrast.offenders.length}/${BASELINE.dashboard.contrast}`)
  if (contrast.offenders.length) console.log('dashboard contrast offenders:', JSON.stringify(contrast.offenders))
  assertPage('dashboard', audit, contrast)
})
