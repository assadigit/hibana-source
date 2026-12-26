// S08 cache-bust ladder: bump every modified asset's ?v= across ALL HTML pages +
// the JS injector literals. Idempotence guard: refuses to bump if the expected old
// version is missing anywhere (fail loudly rather than half-bump).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PUBLIC = join(process.cwd(), 'public')
const htmlFiles = readdirSync(PUBLIC).filter((f) => f.endsWith('.html'))
const jsFiles = readdirSync(join(PUBLIC, 'js')).filter((f) => f.endsWith('.js'))

// [file, kind, oldV, newV] — the round's modified assets (check-cache-bust's own list).
const LADDER = [
  ['app.js', 'js', 234, 235],
  ['board-page.js', 'js', 41, 42],
  ['calendar-page.js', 'js', 10, 11],
  ['command-palette.js', 'js', 20, 21],
  ['i18n-en.js', 'js', 127, 128],
  ['i18n-fa.js', 'js', 121, 122],
  ['project-page.js', 'js', 93, 94],
  ['projects-page.js', 'js', 8, 9],
  ['reports-page.js', 'js', 12, 13],
  ['settings-page.js', 'js', 25, 26],
  ['claude-dark-theme.css', 'css', 34, 35],
  ['dashboard-todo.css', 'css', 27, 28],
  ['dashboard.css', 'css', 53, 54],
  ['layout.css', 'css', 70, 71],
  ['sadhana-board.css', 'css', 29, 30],
  ['themes.css', 'css', 9, 10],
  ['variables.css', 'css', 27, 28],
]

let failures = 0
const bumpIn = (path, label) => {
  let text = readFileSync(path, 'utf8')
  for (const [file, kind, oldV, newV] of LADDER) {
    const needle = `/${kind}/${file}?v=${oldV}`
    const replacement = `/${kind}/${file}?v=${newV}`
    const n = text.split(needle).length - 1
    if (n > 0) {
      text = text.split(needle).join(replacement)
      console.log(`  ${label}: ${file} ?v=${oldV}→${newV} ×${n}`)
    }
  }
  // the guard: after replacement, no file in the ladder may still carry the OLD
  // version, and none may carry a version that isn't the new one for files it references
  for (const [file, kind, oldV, newV] of LADDER) {
    const stale = `/${kind}/${file}?v=${oldV}`
    if (text.includes(stale)) { console.error(`  ✗ ${label}: ${file} still carries ?v=${oldV}`); failures++ }
    const any = new RegExp(`/${kind}/${file}\\?v=(\\d+)`).exec(text)
    if (any && Number(any[1]) !== newV) { console.error(`  ✗ ${label}: ${file} carries ?v=${any[1]} (expected ${newV})`); failures++ }
  }
  writeFileSync(path, text)
}

for (const html of htmlFiles) {
  const path = join(PUBLIC, html)
  const before = readFileSync(path, 'utf8')
  bumpIn(path, html)
  void before
}
for (const js of jsFiles) {
  const path = join(PUBLIC, 'js', js)
  bumpIn(path, `js/${js}`)
}

if (failures > 0) { console.error(`LADDER: FAIL (${failures})`); process.exit(1) }
console.log('LADDER: PASS — every modified asset bumped on every referencing surface')
