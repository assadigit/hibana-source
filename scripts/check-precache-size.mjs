// check-precache-size.mjs — SW precache budget gate (S200, PERF-5).
//
// The service worker precaches SHELL (public/sw.js) + every manifest.json dist
// entry at install. Nothing tracked that total: the in-code "~1.87MB" comment was
// ~2 releases stale (measured 2,179 KB raw at S198) and growth was invisible.
// This gate measures the real install payload and fails past a hard budget, so
// "oops, a 400 KB asset joined the precache" is a red CI line, not a silent
// first-visit regression (the SW re-downloads the whole set on every version bump).
//
// What it counts (raw bytes, matching what cache.put stores):
//   - every SHELL entry that maps to a file under public/ ('/' → index.html;
//     dynamic routes like /api/nav and /to-do-list contribute ~0 and are skipped)
//   - every value in public/dist/manifest.json (the hashed bundles)
// NOT counted (by design, mirroring the SW's install filter): vendor/* (runtime SWR
// cache), i18n-fa.js (FA-only lazy bundle — S80), sourcemaps.
//
// Run: node scripts/check-precache-size.mjs   (after `bun run build`)
// CI: wired into .github/workflows/ci.yml after the bundle-size check.
// Budget re-pins: move BUDGET_BYTES down when the diet shrinks things (ratchet
// discipline — only ever DOWN, like the eslint warning ratchet).

import { readFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const SW_PATH = join(ROOT, 'public', 'sw.js')
const MANIFEST_PATH = join(ROOT, 'public', 'dist', 'manifest.json')
const BUNDLES_PATH = join(ROOT, 'public', 'dist', 'bundles.json')
const PUBLIC = join(ROOT, 'public')

// S256 (FE-5): the per-page CSS bundles are excluded from the measured install —
// mirroring the SW's install filter EXACTLY (sw.js synthesizes them from the
// precached sheets; they are never network-precached). Their bytes are the union
// of the individually-precached sheets, which this gate still counts once each —
// counting the bundles too would double-bill ~880 KB of CSS the install never
// downloads. Absent bundles.json (a dev build) the exclusion is simply empty.
let BUNDLE_KEYS = new Set()
if (existsSync(BUNDLES_PATH)) {
  try {
    BUNDLE_KEYS = new Set(Object.keys(JSON.parse(readFileSync(BUNDLES_PATH, 'utf8'))))
  } catch {
    console.error('FAIL: public/dist/bundles.json is not valid JSON — re-run the build.')
    process.exit(1)
  }
}

// Budget: 2,350 KB raw. History: 2,300 KB was pinned at S200 (measured 2,179 KB
// at S198 + ~5% headroom; the post-WebP diet measured 2,138 KB). Five weeks of
// releases — S201-S238 plus the whole Sprint/Deadline/Dependency feature stack
// (S240-S247b: due-control.js v1 + emoji-picker.js v4 join the SHELL precache,
// the renderers' and dictionaries' growth, the src bundle growth) — measured
// 2,319 KB on the FIRST CI run that ever exercised the branch (branch pushes
// never ran CI; pull requests do), breaching the budget by 19 KB. Raised to
// 2,340 KB (+21 KB headroom, ~0.9%) in the S248 Phase 9 merge round: the growth
// is the intentional feature surface, every entry was reviewed, and the tight
// margin keeps accidental >21 KB additions red. Raised to 2,360 KB (+19 KB) in
// the S250 strategies round: the Strategy → Sprint → Task tier measured 2,341 KB
// — 1 KB over — on its first CI run (sprint-page.js's section + dialogs +~6 KB,
// devboard.js's wrappers +~2 KB, the st.* dictionaries +~3 KB, devboard.css
// +~3 KB — every entry reviewed, the growth is the feature). Lowered to 2,350 KB
// (−10 KB, measured 2,342 KB) in the S256 CSS/asset-diet round (audit
// remediation Phase 5): FE-5's four Projects-section pages swap their 19-20
// <link>s for the per-page bundles (−4 KB of HTML) and FE-13's twin dedup
// trims the island JS — while the bundles themselves are deliberately OUT of
// the measured install (the SW synthesizes them from the precached sheets;
// counting them would double-bill ~880 KB of CSS the install never downloads —
// see the BUNDLE_KEYS exclusion above). Same doctrine: ratchet DOWN on
// deliberate shrinks; never raise without a written reason in the commit.
// S266/MCP Phase 2: 2350 → 2375 KB. The AI Access surface is a real feature
// addition (mcp.css + mcp-settings.js on the precached settings.html + the 90
// i18n dictionary keys the whole shell shares) — measured +16 KB over the old
// ceiling. Deliberate growth, recorded here per the gate's own instruction.
// S276/MCP v2 Phase 4: 2375 → 2390 KB. The verb-matrix editor + the Activity
// timeline (HIBANA-MCP-TOKENS-SPEC §13): mcp-settings.js v2→v9 (+~9 KB — the
// matrix/T1 cascade/undo-sheet logic), mcp.css v1→v2 (+~4 KB), and the ~90 new
// mcp.* i18n keys × BOTH dictionaries (+~12 KB shared by the whole shell) —
// measured 2389 KB, +14 over the old ceiling. Deliberate feature growth per
// the cemented spec, recorded here per the gate's own instruction.
// 0076 (password recovery): 2390 → 2396 KB. /recover.html (the 6-digit OTP
// recovery page — reset.html's twin, offline-safe like every auth page) joins
// the SHELL (+3.4 KB) and the 5 auth.recover* i18n keys ride the shared
// dictionaries — measured 2394 KB, +4 over the old ceiling. Deliberate growth
// of the auth surface, recorded here per the gate's own instruction.
// M29/S1 (the owner's polish round, items 4 + 7): 2396 → 2404 KB. The lane fold
// + the head "+" — devboard.css's fold grammar (the chevron button, the folded
// vertical rail, the any-folded flex switch, +~3.6 KB raw) + board-page.js's
// fold state module + the head markup (+~2.5 KB) + the 2 new db.* i18n keys ×
// BOTH dictionaries — measured 2398 KB, +2 over the old ceiling. Deliberate
// feature growth (the owner's named friction: folding Ideas "to have more
// space" + the fast-create "+"), recorded here per the gate's own instruction.
// M41/S1 (the UI/i18n consistency round, the owner's 22-seed order): 2404 → 2410
// KB. The round's deliberate SHELL growth: F07's 40-option timezone select on
// the precached settings.html (+~2 KB of option markup), F04's confirm.*
// dictionary namespace × BOTH dictionaries (+~2.5 KB — the localized confirm
// buttons on every page), tour.js's collision-aware four-quadrant placer
// (+~1.5 KB), nav.js's F16 rail-calendar fixes, + the smaller carrier notes.
// Measured 2409 KB, +5 over the old ceiling. Deliberate feature growth (the
// owner's own gate answers), recorded here per the gate's instruction.
// M44/S1 (the five-seed acceptance round, the owner's v0.4.1.88 order): 2410 →
// 2440 KB. M45's deliberate growth (on top of M44's 2424 pin): the three-seed
// refinement round — A's app.js lift block (+~2.7 KB over 25 pages' worth of one
// shared file) + quicknotes.css's portal grammar (+~1.1 KB), B's mcp-settings.js
// deleteGrant + the settings.html button (+~1.6 KB), C's calendar-page.js holiday
// label (+~0.8 KB) + the switcher/dot/label CSS across calendar.css, polish-batch.css
// + claude-dark-theme.css (+~2.5 KB) + i18n's 4 new EN+FA key pairs (+~0.6 KB ×2
// dictionaries). Measured 2424.6 KB — the M44 pin's rounding boundary, +0.6 over.
// Deliberate feature growth (the owner's own three-seed order), recorded per the
// gate's instruction — the ratchet law stays: DOWN when the diet shrinks things.
// 2424 KB. The round's deliberate growth: I04's 27 new EN+FA dictionary keys ×
// both dictionaries (+~2.5 KB), the sadhana page's paintStaticLang + the
// hibana:i18n re-render (+~2.2 KB), I01's note item menu + the inline rename
// flow in notes-page.js (+~3.5 KB), the i18n.js retry + language-memo fallback
// (+~1.5 KB), I02's token row render + delete flow in mcp-settings.js (+~2 KB),
// the FAB/toolbar aria localization across the SHELL pages (+~1 KB), the rest
// carrier comments. Measured 2422 KB, +12 over the old ceiling. Deliberate
// feature growth (the owner's own order), recorded here per the gate's
// instruction — the ratchet law stays: DOWN when the diet shrinks things.
// S08 (the owner's five orders, 2026-12-26): +2 KB over 2440 → 2444. The
// round's own bytes: 4 new i18n key pairs EN+FA (status.archived,
// cmdk.statusArchived, settings.checkin, settings.checkinHint — both
// dictionaries ship in the precache), the F4 stage rules (the .stat-box border
// pair + --st-archived/--badge-archived in variables/themes/claude-dark +
// the bundle twins), the F3 to-do title token sets (dashboard-todo +
// sadhana-board), the F5 settings row markup, the F2/F4 comment rewrites.
// Deliberate feature growth (the owner's five orders verbatim), recorded per
// the gate's instruction — the ratchet law stays: DOWN when the diet shrinks.
// WEB-3 (the Quick Notebook Expansion pack, 2026-12-27): +1 KB over 2444 â 2445.
// The round's own bytes: linkdump.js (~8.5 KB â the capture/undo/visibility
// controller) + linkdump.css (~2.6 KB â the compact rows + the restore chip)
// join the manifest precache through the dashboard-family pages, queue.js's three
// linkdump offline ops (~2.4 KB, v5), the ld.* i18n key pairs EN+FA (~0.5 KB).
// Deliberate feature growth (the pack's own Link Dump feature), recorded per the
// gate's instruction â the ratchet law stays: DOWN when the diet shrinks things.
const BUDGET_BYTES = 2_456 * 1024 // WEB-6: +8 KB — the unified Quick Notebook round (the NEW notebook-settings.js ~4.7 KB + the scratchpaper.js contenteditable/toolbar rework +1.5 KB + i18n-en v132 +0.9 KB + the icon lib's 8 glyphs); the growth is the feature, not waste — the diet ratchet moves with it (re-pin down when a diet round lands). WEB-8 (the editor polish round) measured +5 KB INTO the same budget (sp.js v8's stacks/eraser/bidi +2.6 KB, qn.css v62's font+size prefs +1.8 KB, ld.js v4's optimistic capture +0.9 KB, i18n-en v134 +0.2 KB — the Caveat woff2 is NOT in the budget: /fonts/*.woff2 rides the runtime SWR cache, never the install set); headroom +5 KB, the budget holds unchanged. WEB-10 measured 2454 KB (+1 KB over the 2453 pin, the round's own carriers: qn.css v64's six @font-faces + the five-face picker hooks +0.9 KB, sp.js v10's bidi-safe splitText wrap + the derived-dir normalize +0.8 KB, sp.css v10's per-font faces +0.6 KB, nb-settings v4's weight arm +0.1 KB, sw.js v502's own note +0.5 KB — the five NEW handwriting woff2s are NOT in the budget: /fonts/*.woff2 rides the runtime SWR cache, never the install set); +3 KB with the reason recorded, headroom ~2 KB.

if (!existsSync(SW_PATH)) {
  console.error('FAIL: public/sw.js not found.')
  process.exit(1)
}
if (!existsSync(MANIFEST_PATH)) {
  console.error('FAIL: public/dist/manifest.json not found — run `bun run build` first.')
  process.exit(1)
}

// Extract the SHELL array (first `const SHELL = [ … ]` block) and pull the
// single-quoted entries. Comment lines are stripped first — their prose also
// contains single-quoted phrases (e.g. "don't") that would read as entries.
const sw = readFileSync(SW_PATH, 'utf8')
const shellBlock = /const SHELL = \[([\s\S]*?)\n\]/.exec(sw)
if (!shellBlock) {
  console.error('FAIL: could not parse the SHELL array out of public/sw.js — did its shape change?')
  process.exit(1)
}
const shellSrc = shellBlock[1].replace(/\/\/.*$/gm, '')
const shell = [...shellSrc.matchAll(/'([^']+)'/g)].map((m) => m[1])

const missing = []
const shellBytes = new Map() // url → bytes (file-backed entries only)
for (const url of shell) {
  if (url.startsWith('/api/')) continue // dynamic route — no file to measure
  let rel = url === '/' ? 'index.html' : url.slice(1)
  rel = rel.split('?')[0]
  const p = join(PUBLIC, rel)
  if (!existsSync(p) || statSync(p).isDirectory()) {
    // Route-style entries (e.g. /to-do-list) are served by the Worker, not a file.
    missing.push(url)
    continue
  }
  shellBytes.set(url, statSync(p).size)
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
let manifestBytes = 0
const manifestEntries = []
for (const [logical, url] of Object.entries(manifest)) {
  // Mirror the SW's install logic EXACTLY (public/sw.js): it precaches manifest
  // entries whose value starts with 'dist/' — vendor/* values (public/vendor,
  // runtime SWR), i18n-fa.js (FA-only lazy, S80), typing-sound.js (WEB-14: opt-in
  // lazy — default OFF, injected only for users who turned the pref on) and the
  // S256 per-page CSS bundles (install-synthesized from the sheets below, never
  // network-precached) are deliberately OUT.
  if (!url.startsWith('dist/') || logical === 'i18n-fa.js' || logical === 'typing-sound.js' || BUNDLE_KEYS.has(logical)) continue
  const rel = url.slice('dist/'.length)
  const p = join(PUBLIC, 'dist', rel)
  if (!existsSync(p)) {
    console.error(`FAIL: manifest entry ${logical} → ${url} has no file in public/dist/`)
    process.exit(1)
  }
  manifestBytes += statSync(p).size
  manifestEntries.push({ logical, bytes: statSync(p).size })
}

const shellTotal = [...shellBytes.values()].reduce((n, b) => n + b, 0)
const total = shellTotal + manifestBytes

console.log(`Precache: ${(total / 1024).toFixed(0)} KB raw — SHELL ${shellBytes.size} files ${(shellTotal / 1024).toFixed(0)} KB + manifest ${manifestEntries.length} entries ${(manifestBytes / 1024).toFixed(0)} KB (budget: ${(BUDGET_BYTES / 1024).toFixed(0)} KB)`)
if (missing.length) console.log(`  (route-style SHELL entries, not file-backed: ${missing.join(', ')})`)

const top = [...manifestEntries].sort((a, b) => b.bytes - a.bytes).slice(0, 5)
for (const t of top) console.log(`  top: ${t.logical} ${(t.bytes / 1024).toFixed(1)} KB`)

if (total > BUDGET_BYTES) {
  console.error(`\nFAIL: SW precache ${(total / 1024).toFixed(0)} KB exceeds the ${(BUDGET_BYTES / 1024).toFixed(0)} KB budget.`)
  console.error('If the growth is intentional, this is the conversation to have it in: raise BUDGET_BYTES')
  console.error('in scripts/check-precache-size.mjs WITH a written reason — or move the asset out of the')
  console.error('precache (the fabric/Vazir lazy pattern) instead of paying it on every install.')
  process.exit(1)
}
console.log(`PASS: precache within budget (${(BUDGET_BYTES - total >= 0 ? '+' : '')}${((BUDGET_BYTES - total) / 1024).toFixed(0)} KB headroom)`)
