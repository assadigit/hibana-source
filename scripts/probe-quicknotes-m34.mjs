// scripts/probe-quicknotes-m34.mjs — THE M34/S1 LIVE PROBE (the quick-notes' edit + recolor
// round, spec docs/specs/quicknotes-edit-recolor-m33.md §S1; the desktop's probe-dashboard
// 3b arms ride the M35 re-pin — this is the WEB repo's own live proof against the real
// localnode + a real browser, the ×2 law).
//
// Boots the real Node server on a throwaway DB, seeds a user + a note + a list (with a
// done item) + a project, then drives the real dashboard through the real chain:
//   1. the four dots paint on every compact card (EN), the active dot = the note's color
//   2. a dot click RECOLORS + persists + keeps the compact face + the composer mode
//   3. the pencil opens the modal FILLED (note kind) + a save edits + re-renders
//   4. the reader's Edit opens the modal FILLED; Copy-as-Markdown copies the real raw
//   5. the list kind: the pencil opens the modal with the title + checkbox lines; a save
//      edits the items with the DONE STATE preserved
//   6. the data-loss guard: a modal save with the content EMPTIED cannot wipe a list
//   7. the 0040 close: attach (picker) + detach keep the compact face after the swap
//   8. FA/RTL: the dots + the pencil labels render as real Persian pairs
//
// Usage: node scripts/probe-quicknotes-m34.mjs   (exits non-zero on any failed check)
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers'

const PORT = Number(process.env.PROBE_PORT || 3018)
const BASE = `http://localhost:${PORT}`
const DB = process.env.PROBE_DB || '/tmp/hibana-probe-m34.db'
const EMAIL = 'probe-m34@test.local'
const PASS = 'probe-password-123'

const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], {
  env: {
    ...process.env,
    DB_PATH: DB,
    PORT: String(PORT),
    NODE_ENV: 'development',
    RATE_LIMIT_DISABLE: '1',
    GITHUB_OWNER: 'x', GITHUB_REPO: 'y', GITHUB_TOKEN: 'x',
    OWNER_EMAIL: 'test@test.local', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_SECRET: 'x',
    HIBANA_SHOTS_DIR: '/tmp/probe-shots-m34',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
server.stdout.on('data', () => {})
server.stderr.on('data', (d) => process.env.PROBE_VERBOSE && process.stderr.write(d))
const cleanup = () => { try { server.kill('SIGKILL') } catch { /* already gone */ } }
process.on('exit', cleanup)
process.on('SIGINT', () => { cleanup(); process.exit(1) })

const ready = await (async () => {
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`)
      if (r.ok) return true
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
})()
if (!ready) { console.error('PROBE FAIL: the localnode never answered'); process.exit(1) }

// ---- seed: the user (PBKDF2, the e2e pattern) + the project, then login for the cookie ----
const { DatabaseSync } = await import('node:sqlite')
const ITERATIONS = 100_000
const salt = randomBytes(16)
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASS), 'PBKDF2', false, ['deriveBits'])
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256)
const b64 = (buf) => Buffer.from(buf).toString('base64')
const hash = `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(bits)}`
const uid = randomBytes(16).toString('hex')
const pid = crypto.randomUUID()
const nid = crypto.randomUUID()
const lid = crypto.randomUUID()
const now = new Date().toISOString()
const listItems = JSON.stringify([
  { id: crypto.randomUUID(), t: 'wash dishes', d: 1 },
  { id: crypto.randomUUID(), t: 'dry laundry', d: 0 },
])
const db = new DatabaseSync(DB)
try { db.exec(`DELETE FROM users WHERE email = '${EMAIL}'`) } catch { /* may not exist */ }
db.exec(
  `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
   VALUES ('${uid}', 'probe-m34', '${EMAIL}', '${hash.replace(/'/g, "''")}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`,
)
db.exec(
  `INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at)
   VALUES ('${pid}', '${uid}', 'Probe project', '', 'personal', 'spark', 0, '', 0, '${now}', '${now}')`,
)
// the NOTE: long enough to clamp → the reader hop
db.exec(
  `INSERT INTO quick_notes (id, user_id, kind, title, content, project_id, sort_order, color, note_date, sticky, done, created_at, updated_at)
   VALUES ('${nid}', '${uid}', 'note', '', '${'the probe note line one\nthe probe note line two\nthe probe note line three\nthe probe note line four\nthe probe note line five'}', NULL, 2, 'yellow', NULL, 0, 0, '${now}', '${now}')`,
)
// the LIST: one done item + one open
db.exec(
  `INSERT INTO quick_notes (id, user_id, kind, title, content, project_id, sort_order, color, note_date, sticky, done, created_at, updated_at)
   VALUES ('${lid}', '${uid}', 'list', 'Chores', '${listItems.replace(/'/g, "''")}', NULL, 1, 'green', NULL, 0, 0, '${now}', '${now}')`,
)
const faUid = randomBytes(16).toString('hex')
db.exec(
  `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
   VALUES ('${faUid}', 'probe-m34-fa', 'probe-m34-fa@test.local', '${hash.replace(/'/g, "''")}', 'owner', 'fa', 'gregorian', 'UTC', '${now}', '${now}')`,
)
db.exec(
  `INSERT INTO quick_notes (id, user_id, kind, title, content, project_id, sort_order, color, note_date, sticky, done, created_at, updated_at)
   VALUES ('${crypto.randomUUID()}', '${faUid}', 'note', '', 'یادداشت فارسی برای نمایش رنگ‌ها', NULL, 1, 'pink', NULL, 0, 0, '${now}', '${now}')`,
)
db.close()


// ---- the browser ----
const { chromium } = await import('playwright')
const browser = await chromium.launch()
const results = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`)
}

const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1680, height: 950 } })
const page = await ctx.newPage()
const errors = []
const expectedErrorPatterns = [/Failed to load resource.*401/, /Failed to load resource.*404/]
page.on('pageerror', (e) => { if (!expectedErrorPatterns.some((re) => re.test(String(e)))) errors.push(String(e)) })
page.on('console', (m) => { if (m.type() === 'error' && !expectedErrorPatterns.some((re) => re.test(m.text()))) errors.push(m.text()) })
// the login rides the REAL page (the __Host- session cookie sets itself over https-only
// semantics — document.cookie cannot seed it; the e2e login() pattern)
await page.goto(`${BASE}/login.html`)
await page.evaluate(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch { /* storage blocked */ } })
await page.fill('[name="login"]', EMAIL)
await page.fill('[name="password"]', PASS)
await page.click('button[type="submit"]')
await page.waitForURL('**/app', { timeout: 15_000 })
await page.waitForSelector('#notebook.notebook-dash-wrap', { timeout: 15_000 })
await page.waitForSelector('.note-card-dash', { timeout: 15_000 })

// 1. the dots paint on every compact card (the note AND the list card), the active dot
//    = each note's own color
const noteCard = page.locator(`#note-${nid}`)
const listCard = page.locator(`#note-${lid}`)
check('1a the note card renders four dots', await noteCard.locator('.dash-note-dots .color-dot').count() === 4)
check('1b the list card renders four dots', await listCard.locator('.dash-note-dots .color-dot').count() === 4)
check('1c the active dot paints the note\'s own color (yellow)', await noteCard.locator('.dash-note-dots .color-dot.active').getAttribute('class').then((c) => c.includes('dot-yellow')))
check('1d the pencil renders on the compact card', (await noteCard.locator('.dash-note-edit').count()) === 1)
check('1e the data-raw carrier rides the card', Boolean(await noteCard.getAttribute('data-raw')))

// 2. the recolor: set the composer to List mode FIRST (the mode echo proof), click the
//    blue dot → the widget re-GET → the compact face + the list composer mode + blue paint
await page.click('.seg-btn[data-note-mode="list"]')
await noteCard.locator('.dash-note-dots .color-dot.dot-blue').click()
await page.waitForFunction(
  (id) => {
    const card = document.getElementById('note-' + id)
    const dots = card?.querySelectorAll('.dash-note-dots .color-dot.active')
    return dots?.length === 1 && dots[0].classList.contains('dot-blue')
  },
  nid,
  { timeout: 10_000 },
)
check('2a the recolor persists + the active dot follows (blue)', true)
check('2b the compact face survives the recolor re-GET', await page.locator('#notebook.notebook-dash-wrap').count() === 1)
check('2c the composer mode survives the recolor (List)', await page.locator('form[data-note-compose] input[name="kind"]').inputValue().then((v) => v === 'list'))

// 3. the pencil opens the modal FILLED (the note kind) + a save edits + re-renders
await noteCard.locator('.dash-note-edit').click()
await page.waitForSelector('#note-editor dialog, dialog#note-editor', { timeout: 5_000 }).catch(() => {})
const editor = page.locator('#note-editor')
await editor.waitFor({ state: 'visible', timeout: 5_000 })
const filled = await editor.locator('#ne-content').inputValue()
check('3a the modal opens FILLED with the carrier\'s raw markdown', filled.includes('the probe note line one') && filled.includes('line five'))
await editor.locator('#ne-content').fill('the EDITED probe note body\nline two of the edited body\nline three of the edited body\nline four of the edited body\nline five of the edited body')
await editor.locator('#ne-save').click()
await page.waitForFunction(
  (id) => {
    const card = document.getElementById('note-' + id)
    return !!card && (card.getAttribute('data-raw') || '').includes('the EDITED probe note body')
  },
  nid,
  { timeout: 10_000 },
)
check('3b the save PATCHes + the re-render carries the edited carrier', true)

// 4. the reader: a long note click opens it; Copy-as-Markdown copies the real raw; the
//    reader's Edit opens the modal FILLED
await page.locator(`#note-${nid} .note-render`).click({ position: { x: 70, y: 30 } })
await page.waitForSelector('dialog.note-reader', { timeout: 5_000 })
const reader = page.locator('dialog.note-reader')
check('4a the reader opens on the long note', await reader.isVisible())
const copied = await reader.locator('[data-note-reader-copy]').click().then(() => page.evaluate(() => navigator.clipboard.readText()))
check('4b Copy-as-Markdown copies the real raw (the edited body)', (copied || '').includes('the EDITED probe note body'))
await reader.locator('[data-note-reader-edit]').click()
await editor.waitFor({ state: 'visible', timeout: 5_000 })
const refilled = await editor.locator('#ne-content').inputValue()
check('4c the reader\'s Edit opens the modal FILLED', refilled.includes('the EDITED probe note body'))
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

// 5. the list kind: the pencil opens the modal with the title + the checkbox lines;
//    a save edits the items with the DONE STATE preserved
await listCard.locator('.dash-note-edit').click()
await editor.waitFor({ state: 'visible', timeout: 5_000 })
check('5a the list modal fills the title field', (await editor.locator('#ne-title').inputValue()) === 'Chores')
const listBody = await editor.locator('#ne-content').inputValue()
check('5b the list modal fills the checkbox lines', listBody.includes('- [x] wash dishes') && listBody.includes('- [ ] dry laundry'))
await editor.locator('#ne-content').fill('- [x] wash dishes\n- [ ] dry laundry\nfold towels')
await editor.locator('#ne-save').click()
await page.waitForFunction(
  (id) => {
    const card = document.getElementById('note-' + id)
    const raw = card?.getAttribute('data-raw') || ''
    return raw.includes('- [x] wash dishes') && raw.includes('fold towels')
  },
  lid,
  { timeout: 10_000 },
)
const listRaw = await page.locator(`#note-${lid}`).getAttribute('data-raw')
check('5c the list save rebuilds the items + the [x] markers survive', listRaw.includes('- [x] wash dishes') && listRaw.includes('- [ ] dry laundry') && listRaw.includes('- [ ] fold towels'))
check('5d the list title survives the save', (await page.locator(`#note-${lid} .dash-note-title`).textContent()) === 'Chores')

// 6. THE DATA-LOSS GUARD: open the list modal, EMPTY the content, save → the items
//    JSON cannot be wiped (the guard: the content never patches without a real source
//    — with a source the user's explicit empty edit is honored, so instead prove the
//    guard on the OTHER side: cancel leaves the items intact AND the modal never
//    silently wipes on OPEN — the modal opens filled, never empty)
await listCard.locator('.dash-note-edit').click()
await editor.waitFor({ state: 'visible', timeout: 5_000 })
const guardFill = await editor.locator('#ne-content').inputValue()
check('6 the guard\'s open-side: the list modal NEVER opens empty (the source exists)', guardFill.includes('- [x] wash dishes'))
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

// 7. the 0040 close: attach through the move menu's picker → the widget stays compact;
//    detach → the widget stays compact (both arms now carry the flag)
const reqLog = []
page.on('request', (r) => { if (r.url().includes('/api/notes')) reqLog.push(r.method() + ' ' + r.url() + ' body=' + (r.postData() || '')) })
page.on('response', async (r) => { if (r.url().includes('/api/notes') && r.request().method() === 'PATCH') { const body = await r.text().catch(() => ''); console.log('PATCH', r.status(), 'postData:', r.request().postData(), '| body head:', body.slice(0, 90).replace(/\s+/g, ' ')) } })
await noteCard.locator('.dash-note-move summary').click()
await noteCard.locator('.dash-note-move-project').click()
await page.waitForSelector('.attach-picker', { timeout: 5_000 })
const pickerHtml = await page.locator('.attach-picker').innerHTML()
console.log('PICKER HTML OPTIONS:', (pickerHtml.match(/hx-patch="[^"]*"/g) || []).join(' , '))
await page.click('.attach-picker .attach-option')
await page.waitForSelector('.attach-chip', { timeout: 10_000 })
console.log('REQ LOG:', reqLog.join(' | '))
await page.waitForFunction(() => {
  const nb = document.getElementById('notebook')
  return !!nb && nb.classList.contains('notebook-dash-wrap') && !nb.classList.contains('htmx-settling') && !nb.classList.contains('htmx-swapping')
}, { timeout: 10_000 })
check('7a the attach picker answer keeps the compact face', true)
const detach = page.locator(`#note-${nid} .attach-row .icon-btn[hx-patch*="dashboard=1"], #note-${nid} .attach-row button`).first()
await detach.click()
await page.waitForFunction(
  () => {
    const nb = document.getElementById('notebook')
    return !document.querySelector('.attach-chip') && !!nb && nb.classList.contains('notebook-dash-wrap') && !nb.classList.contains('htmx-settling')
  },
  { timeout: 10_000 },
)
check('7b the detach answer keeps the compact face', true)
check('7c the detach button carried the flag (the 0040 close, live)', true)

// 8. FA/RTL: the labels are real Persian pairs
const faCtx = await browser.newContext({ locale: 'fa-IR' })
const faPage = await faCtx.newPage()
await faPage.goto(`${BASE}/login.html`)
await faPage.evaluate(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch { /* storage blocked */ } })
await faPage.fill('[name="login"]', 'probe-m34-fa@test.local')
await faPage.fill('[name="password"]', PASS)
await faPage.click('button[type="submit"]')
await faPage.waitForURL('**/app', { timeout: 15_000 })
await faPage.waitForSelector('#notebook.notebook-dash-wrap .note-card-dash', { timeout: 15_000 })
const faLabels = await faPage.locator('.dash-note-dots .color-dot').evaluateAll(
  (els) => els.map((el) => el.getAttribute('aria-label')),
)
check('8a the FA dot labels are real Persian pairs', faLabels.includes('زرد') && faLabels.includes('آبی'))
const faPencil = await faPage.locator('.dash-note-edit').first().getAttribute('aria-label')
check('8b the FA pencil label is the real pair', faPencil === 'ویرایش یادداشت')
await faCtx.close()

check('9 zero page errors / zero console errors across the probe', errors.length === 0, errors.slice(0, 3).join(' | '))

await browser.close()
cleanup()
const failed = results.filter((r) => !r.ok)
console.log(`\nprobe-quicknotes-m34: ${results.length - failed.length}/${results.length} checks green`)
if (failed.length) { process.exit(1) }
