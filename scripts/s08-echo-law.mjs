// S08 echo-law check: the FA bytes for the new keys, glyph-by-glyph.
// 1. status.archived in i18n-fa.js must byte-equal STATUS_LABEL_FA.archived in src/lib/html.ts
// 2. cmdk.statusArchived must byte-equal the same term.
// 3. settings.checkin must byte-equal the check-in strip's own FA term (dashboard.ts).
// 4. No Arabic lookalikes (ي U+064A / ك U+0643) anywhere in the new FA lines.
import { readFileSync } from 'node:fs'

const fa = readFileSync('public/js/i18n-fa.js', 'utf8')
const en = readFileSync('public/js/i18n-en.js', 'utf8')
const html = readFileSync('src/lib/html.ts', 'utf8')
const dash = readFileSync('src/routes/dashboard.ts', 'utf8')

const grab = (src, re) => {
  const m = src.match(re)
  return m ? m[1] : null
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const keyRe = (k) => new RegExp(`'${esc(k)}': '([^']+)'`)

const faStatus = grab(fa, keyRe('status.archived'))
const faCmdk = grab(fa, keyRe('cmdk.statusArchived'))
const faCheckin = grab(fa, keyRe('settings.checkin'))
const faCheckinHint = grab(fa, keyRe('settings.checkinHint'))
const serverFa = grab(html, /STATUS_LABEL_FA[\s\S]*?archived: '([^']+)'/)
const serverFaIcons = grab(html, /STATUS_ICON[\s\S]*?archived: '([^']+)'/)
const stripTerm = grab(dash, /t\('Project check-in', '([^']+)'\)/)

let ok = true
const cmp = (name, a, b) => {
  if (a === null || b === null) { console.log(`MISSING ${name}`); ok = false; return }
  if (a !== b) { console.log(`MISMATCH ${name}: "${a}" vs "${b}"`); ok = false } else console.log(`OK ${name}: byte-equal (${[...a].map((c) => c.codePointAt(0).toString(16)).join(' ')})`)
}
cmp('status.archived (i18n-fa = STATUS_LABEL_FA)', faStatus, serverFa)
cmp('cmdk.statusArchived (= STATUS_LABEL_FA term)', faCmdk, serverFa)
cmp('settings.checkin (= the strip\'s own FA term)', faCheckin, stripTerm)
if (!faCheckinHint) { console.log('MISSING settings.checkinHint'); ok = false } else console.log(`OK settings.checkinHint present: "${faCheckinHint}"`)
console.log(`STATUS_ICON.archived = '${serverFaIcons}' (expected 'archive' — the ONE vocabulary)`)

// lookalike scan over the new FA lines
const newLines = fa.split('\n').filter((l) => /S08|بایگانی|settings\.checkin/.test(l))
for (const l of newLines) {
  if (/[\u064A\u0643]/.test(l)) { console.log(`ARABIC LOOKALIKE FOUND: ${l.trim()}`); ok = false }
}
// EN mirror: every new key exists in both files
for (const k of ['status.archived', 'cmdk.statusArchived', 'settings.checkin', 'settings.checkinHint']) {
  const inEn = keyRe(k).test(en)
  const inFa = keyRe(k).test(fa)
  console.log(`${k}: EN=${inEn} FA=${inFa}`)
  if (!inEn || !inFa) ok = false
}
console.log(ok ? 'ECHO-LAW: PASS' : 'ECHO-LAW: FAIL')
process.exit(ok ? 0 : 1)
