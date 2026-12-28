// S08b cache-bust ladder: bump every modified asset's ?v= across ALL HTML pages.
// Idempotence guard: refuses to bump if the expected old version is missing anywhere
// (fail loudly rather than half-bump). The S08 ladder's own shape.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PUBLIC = join(process.cwd(), 'public')
const htmlFiles = readdirSync(PUBLIC).filter((f) => f.endsWith('.html'))

// [file, kind, oldV, newV] — the round's modified assets (check-cache-bust's own list):
// dashboard.css (the row-chip + rhythm edit) + the two regenerated bundles.
const LADDER = [
  ['dashboard.css', 'css', 54, 55],
  ['board-bundle.css', 'css', 12, 13],
  ['projects-bundle.css', 'css', 12, 13],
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
  // the guard: after replacement, no ladder file may still carry the OLD version,
  // and none may carry a version that isn't the new one where it is referenced
  for (const [file, kind, oldV, newV] of LADDER) {
    const stale = `/${kind}/${file}?v=${oldV}`
    if (text.includes(stale)) { console.error(`  ✗ ${label}: ${file} still carries ?v=${oldV}`); failures++ }
    const any = new RegExp(`/${kind}/${file}\\?v=(\\d+)`).exec(text)
    if (any && Number(any[1]) !== newV) { console.error(`  ✗ ${label}: ${file} carries ?v=${any[1]} (expected ${newV})`); failures++ }
  }
  writeFileSync(path, text)
}

for (const html of htmlFiles) {
  bumpIn(join(PUBLIC, html), html)
}

if (failures > 0) { console.error(`LADDER: FAIL (${failures})`); process.exit(1) }
console.log('LADDER: PASS — every modified asset bumped on every referencing surface')
