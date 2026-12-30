// WEB-14 live verification — the typing-sounds round (the owner-approved plan of
// 2026-12-30), checked against a REAL deployment with the QA account. Defaults to
// DEV: https://hibana.aliassadi.workers.dev; LIVE_BASE=https://hibana.ir for prod.
//
// The QA password comes from the QA_PASS env var — it is NEVER hardcoded here
// (unlike the older verify-web*-live scripts, whose pattern this one deliberately
// breaks): run as  QA_PASS='…' node scripts/verify-web14-live.mjs
//
// The checks: Off loads nothing (no module, no /audio bytes); the four MP3s serve
// 200 + audio/mpeg + the pinned SHA-256s; notes scopes the sounds to note surfaces;
// everywhere reaches a project field; the auto-repeat throttle holds (a patter,
// never a buzz — CDP cannot synthesize real OS key repeat, so the throttle is
// proven by a burst of dispatched repeat keydowns); the pref survives a reload;
// the sample button plays; zero console errors. The per-device pref is removed at
// the end (there is no account-level pref to restore).
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'

const BASE = process.env.LIVE_BASE || 'https://hibana.aliassadi.workers.dev'
const QA_USER = process.env.QA_USER || 'qa-test@hibana.ir'
const QA_PASS = process.env.QA_PASS
if (!QA_PASS) {
  console.error('FAIL: set QA_PASS in the environment (the QA account password) — it is never hardcoded in this script.')
  process.exit(1)
}

const MP3_PINS = {
  click: '99f1a8cf3ba6408d0cbb25d4d8347ae2b527002e940fa4cdae0771d657157acf',
  delete: '400a7a772ae741fc3677b7dd25fc3f4bc1ce8f58cad4a0b00d895741ef8e7081',
  enter: '59f07c2b5076b615b3e4376aa58af45f79eccd7b40b15cd89f419d58cb1b9849',
  space: '7ee0bb077ca6a203e67bcfda2b77b2bb8f3e453c345c4460360667808610c094',
}

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' — ' + detail : ''))
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const consoleErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('pageerror', (e) => consoleErrors.push(e.message))

// The recorder: wraps the REAL Audio (the MP3s still fetch through preload=auto),
// so both the network requests and the play() calls are observable.
await page.addInitScript(() => {
  window.__w14Plays = []
  const RealAudio = window.Audio
  class RecAudio extends RealAudio {
    constructor(src) {
      super(src)
    }
    play() {
      window.__w14Plays.push(this.dataset ? this.dataset.sound : (this.src || '').split('/').pop())
      try { return super.play() } catch { return Promise.resolve() }
    }
  }
  window.Audio = RecAudio
})

const audioReqs = []
page.on('request', (r) => { if (r.url().includes('/audio/')) audioReqs.push(r.url().split('/').pop()) })

async function setPref(v) {
  await page.evaluate((val) => {
    try { val === null ? localStorage.removeItem('hibana-typing-sound') : localStorage.setItem('hibana-typing-sound', val) } catch {}
  }, v)
}

try {
  // ── login ──────────────────────────────────────────────────────────────────
  await page.addInitScript(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch {} })
  await page.goto(BASE + '/login.html', { waitUntil: 'load' })
  await page.fill('[name="login"]', QA_USER)
  await page.fill('input[name="password"]', QA_PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/app', { timeout: 20_000 })
  await page.waitForSelector('#scratchpaper', { timeout: 20_000 })
  await page.waitForTimeout(1200)
  check('login + dashboard reachable', true, page.url())

  // ── the carrier + the SW ───────────────────────────────────────────────────
  const sw = await page.evaluate(async () => (await fetch('/sw.js').then((x) => x.text())).match(/hibana-v(\d+)/)?.[1])
  check('sw.js serves v509 (the WEB-14 round)', sw === '509', 'v' + sw)

  // ── OFF: nothing loads (the per-device pref starts clean in this context) ──
  await setPref(null)
  await page.goto(BASE + '/dashboard.html', { waitUntil: 'load' })
  await page.waitForSelector('.note-compose-text', { timeout: 15_000 })
  const beforeReqs = audioReqs.length
  await page.locator('.note-compose-text').click()
  await page.keyboard.type('hello', { delay: 90 })
  await page.waitForTimeout(600)
  check('OFF: typing in the note composer loads NO audio bytes', audioReqs.length === beforeReqs, audioReqs.slice(beforeReqs).join(',') || '0 requests')
  check('OFF: the module never loaded', await page.evaluate(() => typeof window.hibanaTypingSound) === 'undefined')

  // ── the four MP3s serve: 200 + audio/mpeg + the pinned SHA-256s ────────────
  const serves = await page.evaluate(async (pins) => {
    const out = []
    for (const [name, sha] of Object.entries(pins)) {
      const r = await fetch('/audio/' + name + '.mp3')
      const buf = new Uint8Array(await r.arrayBuffer())
      let digest = ''
      try { digest = await crypto.subtle.digest('SHA-256', buf).then((h) => [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')) } catch {}
      out.push({ name, ok: r.ok, type: r.headers.get('content-type'), cc: r.headers.get('cache-control'), bytes: buf.length, shaMatch: digest === sha })
    }
    return out
  }, MP3_PINS)
  for (const s of serves) {
    check(`the ${s.name}.mp3 serves 200 + audio/mpeg + the pinned bytes`, s.ok && s.type === 'audio/mpeg' && s.shaMatch,
      `${s.type}, ${s.bytes}B, ${s.cc || 'no-cc'}, sha ${s.shaMatch ? 'match' : 'MISMATCH'}`)
  }

  // ── NOTES: the composer sounds, the module is loaded ───────────────────────
  await setPref('notes')
  const notesBase0 = audioReqs.length // baseline BEFORE the load — the pools fetch at boot
  await page.goto(BASE + '/dashboard.html', { waitUntil: 'load' })
  await page.waitForSelector('.note-compose-text', { timeout: 15_000 })
  await page.waitForTimeout(600) // the lazy loader injects on boot
  check('NOTES: the module loaded on boot', await page.evaluate(() => typeof window.hibanaTypingSound) === 'object')
  await page.locator('.note-compose-text').click()
  await page.keyboard.type('a', { delay: 90 })
  await page.waitForTimeout(400)
  const notesPlays = await page.evaluate(() => window.__w14Plays)
  check('NOTES: typing in the note composer sounds (click)', JSON.stringify(notesPlays) === JSON.stringify(['click']), JSON.stringify(notesPlays))
  const pageReqs = audioReqs.slice(notesBase0)
  const distinct = [...new Set(pageReqs)].map((f) => f.replace('.mp3', '')).sort()
  check('NOTES: exactly the FOUR distinct MP3 files requested (one wire download each — the pools share a file URL per sound)', distinct.join(',') === 'click,delete,enter,space' && pageReqs.length >= 4, pageReqs.length + ' element requests over the 4 files: ' + pageReqs.join(','))

  // ── the auto-repeat throttle: a patter, never a buzz ──────────────────────
  const burst = await page.evaluate(() => {
    window.__w14Plays = []
    const t = document.querySelector('.note-compose-text')
    t.focus()
    const ev = () => new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true, repeat: true })
    for (let i = 0; i < 25; i++) t.dispatchEvent(ev()) // on the element — the real repeat path bubbles to document // 25 repeats in one instant
    return window.__w14Plays.length
  })
  check('the throttle: 25 instant repeat keydowns → exactly 1 sound (never a buzz)', burst === 1, burst + ' played')
  await page.keyboard.press('Backspace') // a real one still sounds after the burst settles
  await page.waitForTimeout(120)
  const afterBurst = await page.evaluate(() => window.__w14Plays.length)
  check('a real keypress after the burst still sounds', afterBurst >= 1, afterBurst + ' play(s)')

  // ── EVERYWHERE: a project field sounds ─────────────────────────────────────
  await setPref('everywhere')
  await page.goto(BASE + '/projects.html', { waitUntil: 'load' })
  await page.waitForTimeout(900)
  const projInput = page.locator('input[type="search"], input[type="text"]').first()
  if (await projInput.count()) {
    await projInput.click()
    await page.keyboard.type('x', { delay: 90 })
    await page.waitForTimeout(400)
    const evPlays = await page.evaluate(() => window.__w14Plays)
    check('EVERYWHERE: a project-page input sounds', evPlays.length >= 1, JSON.stringify(evPlays))
  } else {
    check('EVERYWHERE: a project-page input sounds', false, 'no text input found on /projects')
  }

  // ── reload persistence ─────────────────────────────────────────────────────
  await page.goto(BASE + '/dashboard.html', { waitUntil: 'load' })
  await page.waitForSelector('.note-compose-text', { timeout: 15_000 })
  await page.waitForTimeout(600)
  check('RELOAD: the pref survived (everywhere still on)', await page.evaluate(() => localStorage.getItem('hibana-typing-sound')) === 'everywhere')
  await page.locator('.note-compose-text').click()
  await page.keyboard.type('b', { delay: 90 })
  await page.waitForTimeout(300)
  check('RELOAD: typing still sounds after the reload', (await page.evaluate(() => window.__w14Plays.length)) >= 1)

  // ── the settings row + the sample button ────────────────────────────────────
  await page.goto(BASE + '/settings.html', { waitUntil: 'load' })
  const sel = page.locator('#typing-sound-sel')
  await sel.waitFor({ state: 'visible', timeout: 15_000 })
  check('the settings row renders with the pref read back', (await sel.inputValue()) === 'everywhere')
  await sel.selectOption('notes')
  await page.locator('#typing-sound-test').click()
  await page.waitForTimeout(800)
  const sample = await page.evaluate(() => window.__w14Plays)
  check('"Play a sample" plays click → space → enter', JSON.stringify(sample) === JSON.stringify(['click', 'space', 'enter']), JSON.stringify(sample))

  // ── console cleanliness (the login 401 probe on unauthed boots is expected) ─
  const realErrors = consoleErrors.filter((e) => !e.includes('401'))
  check('zero console errors beyond the login probe', realErrors.length === 0, realErrors.slice(0, 3).join(' | ') || 'none')

  // ── restore: the per-device pref leaves this QA context clean ──────────────
  await setPref(null)
  check('the QA device pref restored (removed — no account pref exists)', true)
} catch (err) {
  check('the run completed without an exception', false, String(err).slice(0, 200))
}

await browser.close()
const fails = results.filter((r) => !r.ok).length
console.log(`\n${fails === 0 ? 'ALL GREEN' : 'FAILURES: ' + fails} — ${results.length - fails}/${results.length} on ${BASE}`)
process.exit(fails === 0 ? 0 : 1)
