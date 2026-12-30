import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// M29/S1 (the owner's M28 polish round, THE WEB BOARD ROUND) — the wiring battery
// for the round's three web deliverables. Same harness doctrine as
// focus-mode-s237.test.ts: vitest runs in node and nothing imports public/js, so
// this suite evaluates the REAL public/ bytes (no reimplementation), the way the
// island's verifyDist pins its copies. The live behavioral proof (the fold works +
// persists + survives re-renders + the drop-unfold + the head + opening the editor,
// EN + FA/RTL, light + dark, desktop + 390px) rode the local Node server boot at
// the session itself — this file pins the wiring so no future round silently
// regresses it.
//
// Item 3's record (the reproduce's classification — see the worklog): the three
// add paths (the bottom data-add, the head +, the enlarge sheet's quick-add)
// NEVER auto-enter focus; the only auto-entry is the DESIGNED S237 §1.5 load
// auto-restore when the owner's own toggle is ON. D-174's default A (the sheet
// STAYS OPEN after an Enter quick-add — the batch-capture grammar) re-verified.

const readPublic = (rel: string) => readFileSync(join(process.cwd(), 'public', rel), 'utf8')

describe('M29 item 4 — the lane fold (the standalone board grows the project board\'s fold law)', () => {
  it('board-page.js carries the fold state module: the board-scoped store, the try/catch persistence, the apply', () => {
    const js = readPublic('js/board-page.js')
    for (const marker of [
      "const DB_FOLD_KEY = 'hibana-db-cols-collapsed'",
      'function dbFoldGet()',
      'function dbFoldSet(arr)',
      'const dbApplyFold = () => {',
      "JSON.parse(localStorage.getItem(DB_FOLD_KEY) || '[]')",
      'localStorage.setItem(DB_FOLD_KEY, JSON.stringify(arr))',
      // the apply: the pd recipe's data-collapsed attribute + the aria-expanded sync
      "col.setAttribute('data-collapsed', '')",
      "btn.setAttribute('aria-expanded', on ? 'false' : 'true')",
      // the flex switch — the grid's equal tracks cannot shrink per-lane
      "colsEl.setAttribute('data-any-folded', '')",
      "colsEl.removeAttribute('data-any-folded')",
    ]) {
      expect(js.includes(marker), 'board-page.js must carry ' + JSON.stringify(marker)).toBe(true)
    }
  })

  it('the store is board-scoped and SEPARATE from the project board\'s own hibana-pd-cols-collapsed (the two surfaces fold independently)', () => {
    const js = readPublic('js/board-page.js')
    expect(js.includes("const DB_FOLD_KEY = 'hibana-db-cols-collapsed'")).toBe(true)
    // the ONLY store key the board's fold code reads/writes is its own — the pd
    // store appears solely inside the explanatory comment (the pattern citation)
    const storeUses = [...js.matchAll(/localStorage\.(?:getItem|setItem)\(DB_FOLD_KEY[),]/g)].length
    expect(storeUses).toBe(2) // dbFoldGet + dbFoldSet — no other storage seam
    const pd = readPublic('js/project-page.js')
    expect(pd.includes("const PD_COLLAPSE_KEY = 'hibana-pd-cols-collapsed'")).toBe(true) // the project board keeps its own
    expect(pd.includes("'hibana-db-cols-collapsed'")).toBe(false)
  })

  it('columnHtml renders the fold chevron on EVERY lane head (the S175 grammar: leading the head, aria-expanded + aria-controls)', () => {
    const js = readPublic('js/board-page.js')
    expect(js.includes('<button type="button" class="db-col-fold" data-db-col-fold="\' + st + \'" aria-expanded="true" aria-controls="db-tasks-\' + st + \'"')).toBe(true)
    // the lane's card list carries the matching id (the aria-controls target)
    expect(js.includes("'<div class=\"pd-tasks\" id=\"db-tasks-' + st + '\" data-pd-tasks=\"' + st + '\">'")).toBe(true)
    // the chevron glyph — the project board's own ▼ shape
    expect(js.includes('const I_FOLD = \'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>\'')).toBe(true)
  })

  it('the fold survives re-renders: the apply rides BOTH tails (render + renderColumn) and the click handler persists + applies', () => {
    const js = readPublic('js/board-page.js')
    // the delegated click branch
    expect(js.includes("const foldBtn = e.target.closest('[data-db-col-fold]')")).toBe(true)
    expect(js.includes('dbFoldSet(folded)\n            dbApplyFold()')).toBe(true)
    // the render tail (after the focus tail — the same law)
    expect(js.includes('applyFocus()\n          refreshSheet()\n          // M29/S1 item 4: the fold tail')).toBe(true)
    // the renderColumn tail (after the dim classes)
    expect(js.includes('applyFocus() // the dim classes ride the column elements\n          dbApplyFold() // the persisted lane folds ride the repainted column (M29/S1)')).toBe(true)
  })

  it('a card DROPPED onto a folded lane unfolds it (the S175 law — never a wall between the pointer and the landed card)', () => {
    const js = readPublic('js/board-page.js')
    expect(js.includes("if (col && col.hasAttribute('data-collapsed'))")).toBe(true)
    expect(js.includes('{ folded.splice(fi, 1); dbFoldSet(folded); dbApplyFold() }')).toBe(true)
  })

  it('devboard.css carries the folded rail shape + the flex switch + the fold chevron button', () => {
    const css = readPublic('css/devboard.css')
    for (const marker of [
      '.db-col-fold {',
      '.db-col-fold:hover { background: rgb(var(--pd-c) / 0.2);',
      '.db-cols .pd-col[data-collapsed] .db-col-fold .icon { transform: rotate(180deg); }',
      '.db-cols > .pd-col[data-collapsed] > .pd-tasks { display: none; }',
      '.db-cols > .pd-col[data-collapsed] .db-col-menu-wrap { display: none; }',
      'writing-mode: vertical-rl;',
      'transform: rotate(180deg); /* bottom\u2192top reading \u2014 the S176 grammar */',
      '.db-cols[data-any-folded] { display: flex; }',
      '.db-cols[data-any-folded] > .pd-col { flex: 1 1 11rem; min-inline-size: 11rem; }',
      '.db-cols[data-any-folded] > .pd-col[data-collapsed] { flex: 0 0 auto; min-inline-size: 0; }',
      '@media (prefers-reduced-motion: reduce) { .db-col-fold .icon { transition: none; } }',
      '@media (pointer: coarse) { .db-col-fold { inline-size: 44px; min-block-size: 44px; } }',
    ]) {
      expect(css.includes(marker), 'devboard.css must carry ' + JSON.stringify(marker)).toBe(true)
    }
    // nothing folded -> the grid path stays byte-identical (the attribute is absent)
    expect(css.includes('grid-template-columns: repeat(5, minmax(11rem, 1fr))')).toBe(true)
  })
})

describe('M29 item 7 — the head "+" (the fast-create affordance on every lane head)', () => {
  it('columnHtml renders the head + on the SAME data-add contract the bottom add uses (zero new seams), inside the wrap + with focus on AND off', () => {
    const js = readPublic('js/board-page.js')
    // the button rides the wrap BEFORE the focus pair — the wrap is emitted
    // unconditionally (focus ON and OFF); the focus pair is its own ternary.
    expect(js.includes('<button type="button" class="ghost small db-col-menu-btn db-col-add" data-add="\' + st + \'"')).toBe(true)
    const wrapBlock = js.slice(js.indexOf("const colActionsHtml = '<span class=\"db-col-menu-wrap\">'"), js.indexOf("'<' + I_ELLIPSIS + '</button>' +", js.indexOf("const colActionsHtml")))
    expect(wrapBlock.includes('db-col-add')).toBe(true)
    expect(wrapBlock.includes('focusHeadHtml')).toBe(true) // the + sits before the focus pair
    // the delegated data-add branch is UNTOUCHED (the one openEditor path)
    expect(js.includes("const add = e.target.closest('[data-add]')")).toBe(true)
    expect(js.includes('B().openEditor(null, { defaults: { status: add.dataset.add }, onSaved: reload })')).toBe(true)
  })

  it('the + button is NEVER inside the focus.enabled ternary (renders with focus mode on AND off)', () => {
    const js = readPublic('js/board-page.js')
    const ternaryStart = js.indexOf('const focusHeadHtml = focus.enabled')
    const ternaryEnd = js.indexOf('const colActionsHtml')
    const ternary = js.slice(ternaryStart, ternaryEnd)
    expect(ternary.includes('db-col-add')).toBe(false) // the + is not conditional on focus mode
    expect(js.indexOf('db-col-add')).toBeGreaterThan(-1)
  })

  it('devboard.css carries the + hover shape (the wrap family\'s accent tint)', () => {
    const css = readPublic('css/devboard.css')
    expect(css.includes('.db-col-add:hover { background: var(--accent-soft); color: var(--accent-ink); }')).toBe(true)
  })
})

describe('M29 item 6 (web half) — the syncing badge swaps to the EXCHANGE shape', () => {
  it('chip-render.js\'s SYNC_ICONS.syncing is the up/down exchange pair, NOT the double-arrow refresh glyph', () => {
    const js = readPublic('js/chip-render.js')
    expect(js.includes("syncing: '<svg class=\"icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M8 3v14\"/><path d=\"M4.5 6.5 8 3l3.5 3.5\"/><path d=\"M16 21V7\"/><path d=\"M12.5 17.5 16 21l3.5-3.5\"/></svg>'")).toBe(true)
    // the refresh glyph is GONE from the badge family
    expect(js.includes('M23 4v6h-6')).toBe(false)
    // the other three stay byte-identical (the distinct family: pending cloud+down,
    // synced cloud+check, failed cloud+!)
    expect(js.includes('A5.5 5.5 0 0 0 6.9 4.6 3.5 3.5 0 0 0 7 13.5Z')).toBe(true)
    expect(js.includes('m9.5 12.5 2 2 3.5-3.5')).toBe(true)
    expect(js.includes('M12 9.5v4.5')).toBe(true)
    expect((js.match(/const SYNC_ICONS = \{/g) || []).length).toBe(1)
  })

  it('the badge family stays FOUR distinct states (no glyph reuse anywhere in the set)', () => {
    const js = readPublic('js/chip-render.js')
    const block = js.slice(js.indexOf('const SYNC_ICONS = {'), js.indexOf('const isOffline'))
    const svgs = [...block.matchAll(/'<svg[^']+'/g)].map((m) => m[0])
    expect(svgs.length).toBe(4)
    expect(new Set(svgs).size).toBe(4) // all four distinct
  })
})

describe('M29 — the i18n pair + the carriers', () => {
  it('the two new keys ship in BOTH dictionaries with the inline EN fallbacks at the call sites', () => {
    const en = readPublic('js/i18n-en.js')
    const fa = readPublic('js/i18n-fa.js')
    for (const k of ['db.addTaskHead', 'db.foldLane']) {
      expect(en.includes("'" + k + "':"), 'EN dictionary missing ' + k).toBe(true)
      expect(fa.includes("'" + k + "':"), 'FA dictionary missing ' + k).toBe(true)
    }
    expect(en.includes("'db.addTaskHead': 'Add a task to this column'")).toBe(true)
    expect(en.includes("'db.foldLane': 'Collapse / expand this lane'")).toBe(true)
    expect(fa.includes("'db.addTaskHead': '\u0627\u0641\u0632\u0648\u062f\u0646 \u06a9\u0627\u0631 \u0628\u0647 \u0627\u06cc\u0646 \u0633\u062a\u0648\u0646'")).toBe(true)
    expect(fa.includes("'db.foldLane': '\u062c\u0645\u0639 / \u0628\u0627\u0632 \u06a9\u0631\u062f\u0646 \u0627\u06cc\u0646 \u0633\u062a\u0648\u0646'")).toBe(true)
    const bp = readPublic('js/board-page.js')
    expect(bp.includes("'db.addTaskHead', 'Add a task to this column'")).toBe(true)
    expect(bp.includes("'db.foldLane', 'Collapse / expand this lane'")).toBe(true)
  })

  it('board.html carries the bumped carriers (board-page v42, i18n-en v128, i18n.js v182) (S08 — the five-orders round moved the ladder — board-page v42 + i18n-en v128 + i18n.js v182 [the lazy i18n-fa.js?v=122 injector]; the pin intent is preserved, the ladder moved with the carriers)', () => {
    const html = readPublic('board.html')
    expect(html.includes('/js/board-page.js?v=42')).toBe(true)
    expect(html.includes('href="/css/board-bundle.css?v=15"')).toBe(true)
    expect(html.includes('chip-render.js?v=15')).toBe(true)
    expect(html.includes('/js/i18n-en.js?v=140')).toBe(true) // WEB-5 moved the ladder (i18n-en v128→130→131)
    expect(html.includes('/js/i18n.js?v=192')).toBe(true) // WEB-5 moved the ladder (i18n.js v182→184→185)
  })

  it('the bump set is UNIFORM: no page still pins the pre-M29 versions', () => {
    const dir = join(process.cwd(), 'public')
    const pages = readdirSync(dir).filter((f) => f.endsWith('.html'))
    expect(pages.length).toBeGreaterThan(20)
    for (const p of pages) {
      const html = readFileSync(join(dir, p), 'utf8')
      expect(html.includes('i18n-en.js?v=119'), p + ' still pins i18n-en v119').toBe(false)
      expect(html.includes('/js/i18n.js?v=172'), p + ' still pins i18n.js v172').toBe(false)
      expect(html.includes('devboard.css?v=48'), p + ' still pins devboard v48').toBe(false)
      expect(html.includes('board-bundle.css?v=4"'), p + ' still pins board-bundle v4').toBe(false)
      expect(html.includes('projects-bundle.css?v=4"'), p + ' still pins projects-bundle v4').toBe(false)
    }
    const inj = ['js/board-page.js', 'js/project-page.js']
    for (const f of inj) {
      expect(readPublic(f).includes('chip-render.js?v=14'), f + ' still injects chip-render v14').toBe(false)
    }
    expect(readPublic('js/i18n.js').includes('/js/i18n-fa.js?v=131')).toBe(true) // S08 moved the ladder (i18n-fa v122)
  })

  it('sw.js is at hibana-v509 (WEB-14 — the typing-sounds round moved the ladder twice: M1 app.js v241 loader, M2 settings row + wiring + i18n) with the M40/S1 carrier note (the identity caching + page-width round’s web half moved the ladder — hib-init.js v14 + settings-page.js v22; the pin intent is preserved, the ladder moved with the carriers; M36/S1 had moved it before) (M36/S1the owner\u2019s all-candidates order\u2019s web half moved the ladder — app.js v225 + quicknotes.css v53; the M34/S1 pin intent is preserved, M34/S1 had moved it before; the PREVIOUS chain now keeps v479) (M36/S1 — the owner’s all-candidates order’s web half moved the ladder — app.js v225 + quicknotes.css v53 + i18n-en v121 + i18n.js v174 [the lazy i18n-fa.js?v=115 injector] + whiteboard.html’s notes pane; the pin intent is preserved, the ladder moved with the carriers)',  () => {
    const sw = readPublic('sw.js')
    expect(sw.includes('const VERSION = "hibana-v509"')).toBe(true) // WEB-10 moved the ladder (quicknotes v64 + scratchpaper v10 + linkdump v8 + dashboard-todo v30 + scratchpaper.js v10 + notebook-settings v4 + the bundles v15)
    expect(sw).toContain('PREVIOUS: v480 (M36/S1')    // the M30 note rides the chain now (the v479 line's PREVIOUS segment — the
    // standalone '// v478 (' spelling retired when M34/S1 moved the head)
    expect(sw.includes('PREVIOUS: v479 (M34/S1 \u2014 THE QUICK-NOTES\u2019 EDIT + RECOLOR ROUND')).toBe(true)
  })
})

describe('M29 item 3 — the no-auto-enter record (the reproduce\'s classification, pinned)', () => {
  it('NO add path calls setFocus/autoRestore: the data-add branch + the sheet quick-add stay focus-neutral', () => {
    const js = readPublic('js/board-page.js')
    // the delegated data-add branch opens the editor and returns — no focus call inside
    const branch = js.slice(js.indexOf("const add = e.target.closest('[data-add]')"), js.indexOf('const colMenuBtn = e.target.closest'))
    expect(branch.includes('B().openEditor(null, { defaults: { status: add.dataset.add }, onSaved: reload })')).toBe(true)
    expect(branch.includes('setFocus')).toBe(false)
    expect(branch.includes('autoRestore')).toBe(false)
    // the sheet quick-add creates through createTask + keeps the sheet open (D-174 A)
    const quick = js.slice(js.indexOf('const onSheetQuickAdd'), js.indexOf('const ensureSheet'))
    expect(quick.includes('await B().createTask({ title, status: focus.sheetStatus, priority: \'medium\' })')).toBe(true)
    expect(quick.includes('input.value = \'\' // cleared + kept open for rapid entry')).toBe(true)
    expect(quick.includes('setFocus')).toBe(false)
  })

  it('the ONLY auto-entry is the designed §1.5 load auto-restore — gated on the owner\'s own toggle', () => {
    const js = readPublic('js/board-page.js')
    expect(js.includes('const restore = FC() ? FC().autoRestore(focus.enabled, focusStorage.readLast()) : null')).toBe(true)
    expect(js.includes('if (restore) { focus.focusedStatus = restore; applyFocus() }')).toBe(true)
    // and it lives ONLY in boot() — never in an add path (the grep above pins the add paths)
    const bootIdx = js.indexOf('const boot = async () => {')
    expect(js.indexOf('autoRestore(focus.enabled', bootIdx)).toBeGreaterThan(bootIdx)
  })
})
