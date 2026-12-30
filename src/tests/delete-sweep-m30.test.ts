import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// M30/S2 (the owner's M28 polish round, THE WEB SHARED-CHROME ROUND) — the wiring
// battery for the round's two web deliverables. Same harness doctrine as
// board-fold-m29.test.ts: vitest runs in node and nothing imports public/js, so
// this suite evaluates the REAL public/ + src/ bytes (no reimplementation). The
// live behavioral proof (the DELETE button measured ≥ its text in EN + FA on the
// shared confirm + the smFoot pair, desktop + 390px; the dashboard's chip-less
// activity render checked live in FA/RTL) rode the local Node server + a real
// browser at the session itself (e2e/m30-delete-button.spec.ts) — this file pins
// the wiring so no future round silently regresses it.
//
// THE SWEEP RECORD (item 8(c), the owner's "make sure similar problem doesn't
// appear somewhere else" order — every ghost-danger hit in the tree, classified):
//   TEXT-carrying (the violation class, ALL FIXED this round): app.js's shared
//     confirm OK, devboard.js's smFoot danger confirm, settings.html's
//     Remove-avatar + Unlink pair.
//   ICON squares (✕/glyph/SVG-only, aria-label'd — STAY plain `ghost danger`, the
//     28px shape is their design): app.js's toast dismiss + DRAFT_X,
//     project-page.js's tag-chip ✕ + problem-del ✕, sprint-page.js's two
//     emoji-clear ✕s, devboard.js's newtag/untag chip ✕s + emoji-clear ✕,
//     html.ts's banner dismiss, detail-helpers.ts's link/problem/tag ✕s,
//     tags.ts's tag-delete ✕s, hurdles.ts/links.ts's ✕s, quicknotes-helpers.ts's
//     five icon-btn ✕s (the .icon-btn class grows them to the 44px circle),
//     sadhana/notes.ts's update-delete ✕. NONE of these carries a visible label.
//   Already-excluded precedent shapes (carried .small/.btn BEFORE this round):
//     devboard.js's task-editor Delete (btn ghost danger), the ghost-small-danger
//     rows across project/spark/sprint/sadhana/settings/gallery pages, the
//     detail-helpers' Delete/Clear/Unpin rows, sprint.html's finish button.

const readPublic = (rel: string) => readFileSync(join(process.cwd(), 'public', rel), 'utf8')
const readSrc = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8')

describe('M30 item 8(a) — the source fixes: every text-carrying ghost-danger button gains .small', () => {
  it('app.js: the shared confirm\'s danger OK wears the excluded shape (ghost small danger), never the bare icon-square class set', () => {
    const js = readPublic('js/app.js')
    expect(js).toContain("okBtn.className = 'ghost small danger'")
    // the bare violation class set is GONE from the o.danger arm
    expect(js).not.toContain("okBtn.className = 'ghost danger'")
    // the belt is documented at the source (the base.css exclusion named in place)
    expect(js).toContain('additionally excludes [data-hib-confirm="ok"] from the square rule (the belt)')
  })

  it('devboard.js: smFoot\'s danger confirm (the "Delete Sprint" pair) wears the excluded shape', () => {
    const js = readPublic('js/devboard.js')
    expect(js).toContain(`(danger ? ' class="ghost small danger"' : '')`)
    expect(js).not.toContain(`(danger ? ' class="ghost danger"' : '')`)
  })

  it('settings.html: the Remove-avatar + Unlink text pair wears the excluded shape', () => {
    const html = readPublic('settings.html')
    expect(html).toContain('class="ghost small danger" x-show="pic" @click="remove()"')
    expect(html).toContain('class="ghost small danger" @click="unlink()"')
    expect(html).not.toContain('class="ghost danger" @click="unlink()"')
    expect(html).not.toContain('class="ghost danger" x-show="pic"')
  })

  it('the task editor\'s footer Delete keeps its pre-existing .btn exclusion (the recorded SAFE precedent)', () => {
    const js = readPublic('js/devboard.js')
    expect(js).toContain(`'<button type="button" class="btn ghost danger" data-db-del>'`)
  })
})

describe('M30 item 8(b) — the belt: the 28px square can never hit a text confirm', () => {
  it('base.css: the square-shape selector excludes the confirm OK by attribute — on BOTH the shape rule and the hit-ring rule', () => {
    const css = readPublic('css/base.css')
    expect(css).toContain('.ghost.danger:not(.btn):not(.small):not([data-hib-confirm="ok"]),')
    expect(css).toContain('.ghost.danger:not(.btn):not(.small):not([data-hib-confirm="ok"])::after,')
    // the old un-narrowed selectors are retired
    expect(css).not.toMatch(/\.ghost\.danger:not\(\.btn\):not\(\.small\),/)
    expect(css).not.toMatch(/\.ghost\.danger:not\(\.btn\):not\(\.small\)::after,/)
    // the belt's comment names the law + the icon squares that keep the shape
    expect(css).toContain('M30 (item 8 — the owner\'s DELETE-button find, the belt)')
    expect(css).toContain('Icon ✕/glyph squares (toast dismiss, tag chips, emoji clear)')
  })

  it('devboard.css: the .db-modal-foot belt pins the smFoot danger confirm\'s auto-width shape', () => {
    const css = readPublic('css/devboard.css')
    expect(css).toContain('.db-modal-foot .ghost.danger { inline-size: auto; block-size: auto; padding: 0.55rem 1rem; line-height: inherit; }')
    expect(css).toContain('M30 (item 8 — the DELETE-button sweep, the smFoot belt)')
  })
})

describe('M30 item 8(c) — the sweep census: every remaining bare ghost-danger is an icon square', () => {
  it('the island controllers: the bare ghost-danger census holds at the recorded icon-square counts (a NEW bare hit fails the pin)', () => {
    // The census (the sweep, item 8(c)): every remaining bare class="ghost danger…"
    // button in the island controllers is an ICON square (✕ glyph / SVG body,
    // aria-label'd, zero visible text) — app.js's DRAFT_X, devboard's newtag/untag
    // chips + the emoji-clear square, project-page's problem-del ✕, sprint-page's
    // two emoji-clear ✕s. The .small/.btn-carrying variants are EXCLUDED by the
    // lookahead (they are the lawful text shapes). A count GROWING means a new
    // text-carrying button appeared; a count SHRINKING means a lawful icon square
    // was mis-swept. Both fail here.
    const census = ['js/app.js', 'js/devboard.js', 'js/project-page.js', 'js/sprint-page.js'] as const
    const recorded: Record<string, number> = {
      'js/app.js': 1,
      'js/devboard.js': 3,
      'js/project-page.js': 1,
      'js/sprint-page.js': 2,
    }
    for (const f of census) {
      const js = readPublic(f)
      const hits = (js.match(/class="ghost danger(?![^"]*\b(?:small|btn)\b)[^"]*"/g) ?? []).length
      expect(hits, `${f} bare ghost-danger class sets`).toBe(recorded[f])
    }
  })

  it('app.js\'s toast dismiss stays the plain icon square (the 28px shape is its design)', () => {
    const js = readPublic('js/app.js')
    expect(js).toContain("dismiss.className = 'ghost danger'")
    expect(js).toContain("dismiss.setAttribute('aria-label', 'Dismiss')")
  })

  it('the server-rendered ✕ rows keep the icon-square shape (quicknotes\' .icon-btn rows, hurdles/links/tags/detail ✕s)', () => {
    const qn = readSrc('routes/quicknotes-helpers.ts')
    expect(qn).toContain(`class="ghost danger icon-btn"`)
    const hurdles = readSrc('routes/core/hurdles.ts')
    expect(hurdles).toContain(`<button class="ghost danger" hx-delete="/api/hurdles/`)
    const detail = readSrc('routes/projects/detail-helpers.ts')
    expect(detail).toContain(`class="ghost danger pd-tag-x"`)
  })
})

describe('M30 item 10 — the activity log de-chip (dashboard.ts + layout.css)', () => {
  it('activityItemHtml renders NO status badge: the row is the quiet log line (title link + note · time)', () => {
    const ts = readSrc('routes/dashboard.ts')
    expect(ts).toContain('const activityItemHtml = (p: ProjectRow): SafeHtml => html`<li class="activity-item">')
    // the badge line is GONE from the row
    expect(ts).not.toContain('${raw(STATUS_BADGE(p.status, lang))}')
    // the de-chip is recorded in place with the S3 twin note
    expect(ts).toContain("M30 (item 10 — the owner's de-chip ask)")
    expect(ts).toContain("dashboard_render.go's dashActivityItem")
    // the link + the sub-line stay (the spec: the link stays, the line keeps its parts)
    expect(ts).toContain('<a href="/project.html?id=${p.id}">${p.title}</a>')
    expect(ts).toContain('<span class="muted small activity-sub">')
  })

  it('the STATUS_BADGE import retired from dashboard.ts (the helper itself stays — the archive/search/timeline surfaces keep it)', () => {
    const ts = readSrc('routes/dashboard.ts')
    expect(ts).not.toMatch(/import \{[^}]*STATUS_BADGE[^}]*\} from '\.\.\/lib\/html'/)
    expect(ts).toContain("import { QUADRANT_GLYPHS, STATUS_ICON, icon, quadrantGlyph, statusLabel, timeAgo } from '../lib/html'")
    const html = readSrc('lib/html.ts')
    expect(html).toContain('export const STATUS_BADGE = (s: ProjectStatus, lang: Locale = \'en\'): string =>')
  })

  it('layout.css: the activity rows shed the badge era — the stale title↔badge comment + the dead gap are gone', () => {
    const css = readPublic('css/layout.css')
    expect(css).toContain('.activity-main { display: inline-flex; align-items: center; min-width: 0; }')
    expect(css).not.toContain('.activity-main { display: inline-flex; align-items: center; gap: 0.5rem; min-width: 0; }')
    expect(css).not.toContain('the project name keeps its status badge right next to it')
    expect(css).toContain('M30 item 10 — the de-chip')
    // the low-key log treatment stays: the muted link + the opposite-edge sub-line
    expect(css).toContain('.activity-section .activity-main a { font-size: var(--fs-sm); color: var(--muted); }')
    expect(css).toContain('.activity-sub { margin-inline-start: auto; text-align: end; font-size: var(--fs-xs); }')
  })
})

describe('M30 — the carriers (the ?v= law + the SW chain)', () => {
  it('the bump set is UNIFORM: no page still pins a pre-M30 version of any changed asset', () => {
    const stale = [
      'js/app.js?v=222', 'js/devboard.js?v=41', 'js/board-page.js?v=39',
      // M34/S1: the quick-notes\u2019 edit + recolor round moved app.js v223->v224 and
      // quicknotes.css v51->v52 — no page may pin the pre-round versions either.
      'js/app.js?v=223', 'css/quicknotes.css?v=51',
      'js/sprint-page.js?v=31', 'js/project-page.js?v=89',
      'css/base.css?v=14', 'css/layout.css?v=67', 'css/devboard.css?v=49',
      'css/board-bundle.css?v=5', 'css/projects-bundle.css?v=5',
    ]
    for (const f of readdirSync(join(process.cwd(), 'public')).filter((f) => f.endsWith('.html'))) {
      const html = readPublic(f)
      for (const ref of stale) expect(html).not.toContain(`/${ref}"`)
    }
  })

  it('board.html carries the bumped carriers (app v235, board-page v42 — S08 moved the ladder)', () => {
    const html = readPublic('board.html')
    expect(html).toContain('/js/app.js?v=241"') // WEB-14 moved the ladder (app v241 — the typing-sound lazy loader)
    expect(html).toContain('/js/devboard.js?v=43"')
    expect(html).toContain('/js/board-page.js?v=42"') // S08 re-bumped (board-page v42)
    expect(html).toContain('/css/board-bundle.css?v=15"')
    expect(html).not.toContain('/css/base.css?v=')
  })

  it('the devboard.js injector literals inside the three island controllers moved with the bump (v42)', () => {
    expect(readPublic('js/board-page.js')).toContain("inject('/js/devboard.js?v=43')")
    expect(readPublic('js/sprint-page.js')).toContain("inject('/js/devboard.js?v=43')")
    expect(readPublic('js/project-page.js')).toContain("s.src = '/js/devboard.js?v=43'")
  })

  it('sw.js is at hibana-v509 (WEB-14 — the typing-sounds round moved the ladder twice: M1 app.js v241 loader, M2 settings row + wiring + i18n) (the WEB-6 tail moved the ladder — notifications.css v13 [the composer exempted from the card rhythm] + quicknotes.css v60; the pin intent is preserved) with the M40/S1 carrier note (the identity caching + page-width round’s web half moved the ladder — hib-init.js v14 + settings-page.js v22; the pin intent is preserved, the ladder moved with the carriers; M36/S1 had moved it before) (M36/S1the owner\u2019s all-candidates order\u2019s web half moved the ladder — app.js v225 + quicknotes.css v53; the M34/S1 pin intent is preserved, M34/S1 had moved it before; the PREVIOUS chain now keeps v479) (M36/S1 — the owner’s all-candidates order’s web half moved the ladder — app.js v225 + quicknotes.css v53 + i18n-en v121 + i18n.js v174 [the lazy i18n-fa.js?v=115 injector] + whiteboard.html’s notes pane; the pin intent is preserved, the ladder moved with the carriers)',  () => {
    const sw = readPublic('sw.js')
    expect(sw).toContain('const VERSION = "hibana-v509"') // WEB-10 moved the ladder (quicknotes v64 + scratchpaper v10 + linkdump v8 + dashboard-todo v30 + scratchpaper.js v10 + notebook-settings v4 + the bundles v15)
    expect(sw).toContain('PREVIOUS: v480 (M36/S1')
    expect(sw).toContain('v479 (M34/S1 — THE QUICK-NOTES\u2019 EDIT + RECOLOR ROUND')
    expect(sw).toContain('PREVIOUS: v478 (M30/S2 — THE WEB SHARED-CHROME ROUND')
    expect(sw).not.toContain('const VERSION = "hibana-v496"') // WEB-6: the previous rung is truly gone
  })
})
