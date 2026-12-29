import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { notebookHtml, notebookSettingsHtml, notebookPrefsOf } from '../routes/quicknotes-helpers'
import { linkDumpHtml, type LinkDumpStrings } from '../routes/linkdump-helpers'
import { NOTE_COLORS } from '../routes/quicknotes-helpers'
import { createApp } from '../app'
import type { Config } from '../types'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'

// WEB-6 (the unified Quick Notebook round): the ONE settings modal + the module
// visibility prefs + the Read-later see-more fold — the fragment shapes and the
// settings PATCH arms, pinned.
//
// The modal's own builder is directly testable (the scratchpaper-helpers
// pattern); the prefs PATCH rides the real app (both adapters, the makeAuthed
// harness pattern from linkdump.test.ts).

const ORIGIN = 'http://local.test'

const ldStrings = (over: Partial<LinkDumpStrings> = {}): LinkDumpStrings => ({
  title: 'Read later', subtitle: 'Links to look at later', placeholder: 'Paste a link and press Enter…',
  save: 'Save link', urlLabel: 'Read later', noteLabel: 'Note', notePlaceholder: 'Why save this? (optional)',
  empty: 'Nothing saved yet — paste a link above.',
  clearAll: 'Clear all', seeMore: 'See more', deleted: 'Link deleted', undo: 'Undo',
  cleared: 'Read later cleared', invalidUrl: 'Enter a valid web address (https://…)', dupUrl: 'Already in your list',
  ...over,
})

const mkLinks = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
  url: `https://example.com/${i}`,
  domain: 'example.com',
  note: null as string | null,
  created_at: new Date(2026, 0, 1 + i).toISOString(),
}))

// WEB-8 + WEB-9 + WEB-10: the full prefs bundle (every call site's default shape)
const mkPrefs = (over: Partial<Parameters<typeof notebookSettingsHtml>[1]> = {}) => ({
  scratch_visible: 1 as const, notes_visible: 1 as const, sticky_default_color: 'yellow',
  nb_font: 'default' as const, sticky_font_size: 'm' as const, sp_toolbar: 'auto' as const, nb_weight: 'regular' as const, sp_height: 'm' as const,
  ...over,
})

describe('notebookSettingsHtml — the UNIFIED Quick Notebook settings modal', () => {
  const on = notebookSettingsHtml('en', mkPrefs(), 1)
  const off = notebookSettingsHtml('en', mkPrefs({ scratch_visible: 0, notes_visible: 0, sticky_default_color: 'blue', nb_font: 'kalam', sticky_font_size: 'l' }), 0)

  it('ships HIDDEN with the three visibility toggles carrying the current state', () => {
    expect(on).toContain('data-nb-modal hidden')
    expect(on).toContain('data-nb-state-scratch="1"')
    expect(on).toContain('data-nb-state-notes="1"')
    expect(on).toContain('data-nb-state-ld="1"')
    expect(on).toMatch(/data-nb-vis="scratch"[^>]*checked/)
    expect(on).toMatch(/data-nb-vis="notes"[^>]*checked/)
    expect(on).toMatch(/data-nb-vis="ld"[^>]*checked/)
    expect(off).not.toMatch(/data-nb-vis="scratch"[^>]*checked/)
    expect(off).toContain('data-nb-state-sticky-color="blue"')
  })

  it('the paper color renders the FIVE-name paper palette (WEB-9: the warm paper white joins) + the sticky default keeps the four pastels', () => {
    expect(on.match(/data-nb-color-paper="/g)?.length).toBe(5)
    expect(on.match(/data-nb-color-sticky="/g)?.length).toBe(4)
    expect(on).toContain('data-nb-color-paper="paper"')
    for (const name of NOTE_COLORS) {
      expect(on).toContain(`data-nb-color-paper="${name}"`)
      expect(on).toContain(`data-nb-color-sticky="${name}"`)
    }
  })

  it('the THREE line patterns render with their preview faces (the owner ask)', () => {
    for (const id of ['lines', 'grid', 'dots']) expect(on).toContain(`data-nb-pattern="${id}"`)
    expect(on).toContain('is-lines')
    expect(on).toContain('is-grid')
    expect(on).toContain('is-dots')
  })

  it('the Close button + the focusable order (a11y) + NO eye anywhere', () => {
    expect(on).toContain('data-nb-close')
    expect(on).not.toContain('data-ld-hide')
    expect(on).not.toContain('icon-eye')
  })

  it("WEB-8 + WEB-10: the WRITING FONT PICKER (Default + the five faces, each chip previewing its own hand) + the STICKY TEXT SIZE segment (S | M | L) render with the current state", () => {
    // the font picker: Default + the five slugs, every chip a real button
    expect(on).toContain('data-nb-font="default"')
    expect(on).toContain('data-nb-state-font="default"')
    for (const slug of ['kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows']) {
      expect(on).toContain(`data-nb-font="${slug}"`)
      expect(on).toMatch(new RegExp(`data-nb-font="${slug}"[^>]*aria-pressed="false"`))
    }
    expect(on).toMatch(/data-nb-font="default"[^>]*aria-pressed="true"/)
    // the chip previews its own face (the inline font-family IS the picker's point)
    expect(on).toContain("style=\"font-family:'Kalam', var(--font-sans);font-size:0.9rem\"")
    expect(on).toContain("style=\"font-family:'Shadows Into Light', var(--font-sans);font-size:0.9rem\"")
    // the legacy 'handwriting' pair is GONE (the picker replaced it)
    expect(on).not.toContain('data-nb-font="handwriting"')
    // the picked face rides the state mirror
    expect(off).toContain('data-nb-state-font="kalam"')
    expect(off).toMatch(/data-nb-font="kalam"[^>]*aria-pressed="true"/)
    // the size segment + its state mirror
    for (const s of ['s', 'm', 'l']) expect(on).toContain(`data-nb-sticky-size="${s}"`)
    expect(on).toContain('data-nb-state-sticky-size="m"')
    expect(on).toMatch(/data-nb-sticky-size="m"[^>]*aria-pressed="true"/)
    expect(off).toContain('data-nb-state-sticky-size="l"')
    expect(off).toMatch(/data-nb-sticky-size="l"[^>]*aria-pressed="true"/)
  })

  it("WEB-10 #5: the WRITING WEIGHT segment (Regular | Bold) renders with the current state + rides the modal's state mirror", () => {
    expect(on).toContain('data-nb-weight="regular"')
    expect(on).toContain('data-nb-weight="bold"')
    expect(on).toContain('data-nb-state-weight="regular"')
    expect(on).toMatch(/data-nb-weight="regular"[^>]*aria-pressed="true"/)
    expect(on).toMatch(/data-nb-weight="bold"[^>]*aria-pressed="false"/)
    const bold = notebookSettingsHtml('en', mkPrefs({ nb_weight: 'bold' }), 1)
    expect(bold).toContain('data-nb-state-weight="bold"')
    expect(bold).toMatch(/data-nb-weight="bold"[^>]*aria-pressed="true"/)
  })

  it("WEB-11 (#3): the SCRATCH PAPER HEIGHT segment (Small | Normal | Tall) renders with the current state + rides the modal's state mirror", () => {
    expect(on).toContain('data-nb-sp-height="s"')
    expect(on).toContain('data-nb-sp-height="m"')
    expect(on).toContain('data-nb-sp-height="l"')
    expect(on).toContain('data-nb-state-sp-height="m"')
    expect(on).toMatch(/data-nb-sp-height="m"[^>]*aria-pressed="true"/)
    expect(on).toMatch(/data-nb-sp-height="l"[^>]*aria-pressed="false"/)
    const tall = notebookSettingsHtml('en', mkPrefs({ sp_height: 'l' }), 1)
    expect(tall).toContain('data-nb-state-sp-height="l"')
    expect(tall).toMatch(/data-nb-sp-height="l"[^>]*aria-pressed="true"/)
  })

  it("WEB-11 (#13): the modal carries the Save foot (Close | Save) — the closing acknowledgment", () => {
    expect(on).toContain('nb-settings-foot')
    expect(on).toContain('data-nb-save')
    expect(on).toMatch(/<div class="nb-settings-foot">[\s\S]*data-nb-save/)
    expect(on).toContain('Save')
  })

  it("WEB-9: the SCRATCH PAPER TOOLBAR segment (On selection | Always show) renders with the current state + the compact close + the grouped two-column body", () => {
    expect(on).toContain('data-nb-toolbar="auto"')
    expect(on).toContain('data-nb-toolbar="always"')
    expect(on).toContain('data-nb-state-toolbar="auto"')
    expect(on).toMatch(/data-nb-toolbar="auto"[^>]*aria-pressed="true"/)
    expect(on).toMatch(/data-nb-toolbar="always"[^>]*aria-pressed="false"/)
    const docked = notebookSettingsHtml('en', mkPrefs({ sp_toolbar: 'always' }), 1)
    expect(docked).toContain('data-nb-state-toolbar="always"')
    expect(docked).toMatch(/data-nb-toolbar="always"[^>]*aria-pressed="true"/)
    // the compact close joins the ringed family; the body groups into .nb-set-grp
    // (WEB-10: EIGHT groups — the weight segment joined, the two color pickers pair;
    // WEB-11: NINE — the paper-height segment joined)
    expect(on).toContain('nb-settings-close')
    expect(on.match(/class="nb-set-grp"/g)?.length).toBe(9)
    expect(on).toContain('nb-settings-body')
  })
})

describe('notebookPrefsOf — WEB-10: the font slug vocabulary + the legacy normalization', () => {
  it("the WEB-8/9 stored value 'handwriting' renders as 'kalam' (the face never changes); unknown values fall to default", () => {
    const base = { scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow', sticky_font_size: 'm', sp_toolbar: 'auto', nb_weight: 'regular' }
    expect(notebookPrefsOf({ ...base, nb_font: 'handwriting' }).nb_font).toBe('kalam')
    for (const slug of ['kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows']) {
      expect(notebookPrefsOf({ ...base, nb_font: slug }).nb_font).toBe(slug)
    }
    expect(notebookPrefsOf({ ...base, nb_font: 'comic-sans' }).nb_font).toBe('default')
    expect(notebookPrefsOf({ ...base, nb_font: null }).nb_font).toBe('default')
    // the weight: 'bold' passes, everything else reads 'regular'
    expect(notebookPrefsOf({ ...base, nb_weight: 'bold' }).nb_weight).toBe('bold')
    expect(notebookPrefsOf({ ...base, nb_weight: 'heavy' }).nb_weight).toBe('regular')
    expect(notebookPrefsOf({ ...base, nb_weight: null }).nb_weight).toBe('regular')
    // WEB-11 (#3): the paper's window height — s | m | l, anything else falls to 'm'
    expect(notebookPrefsOf({ ...base, sp_height: 's' }).sp_height).toBe('s')
    expect(notebookPrefsOf({ ...base, sp_height: 'l' }).sp_height).toBe('l')
    expect(notebookPrefsOf({ ...base, sp_height: 'giant' }).sp_height).toBe('m')
    expect(notebookPrefsOf({ ...base, sp_height: null }).sp_height).toBe('m')
  })
})

describe('notebookHtml (dashboard) — the WEB-6 module gating', () => {
  const base = mkPrefs()
  const notes: Parameters<typeof notebookHtml>[0] = []

  it('all visible: scratch + sticky h3 + composer + the unified modal ALL render', () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, base)
    expect(html).toContain('id="scratchpaper"')
    expect(html).toContain('class="sticky-notes-title"')
    expect(html).toContain('data-note-compose')
    expect(html).toContain('data-nb-modal')
    expect(html).toContain('data-nb-settings') // the head ⋯
  })

  it("WEB-8 + WEB-9 + WEB-10: #notebook carries the font + sticky-size + toolbar + weight state (the CSS hooks)", () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, base)
    expect(html).toContain('id="notebook"')
    expect(html).toContain('data-nb-font="default"')
    expect(html).toContain('data-nb-sticky-size="m"')
    expect(html).toContain('data-nb-toolbar="auto"')
    expect(html).toContain('data-nb-weight="regular"')
    const hand = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, mkPrefs({ nb_font: 'gloria', sticky_font_size: 's', sp_toolbar: 'always', nb_weight: 'bold' }))
    expect(hand).toContain('data-nb-font="gloria"')
    expect(hand).toContain('data-nb-sticky-size="s"')
    expect(hand).toContain('data-nb-toolbar="always"')
    expect(hand).toContain('data-nb-weight="bold"')
    // the whiteboard face carries the same hooks
    const wb = notebookHtml(notes, 'en', 'note', new Map(), false, undefined, undefined, mkPrefs({ sp_toolbar: 'always' }))
    expect(wb).toContain('data-nb-toolbar="always"')
  })

  it('hidden modules RENDER with the hidden attribute (never absent — the LD-6 rearchitecture: the modal toggle is instant both ways)', () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 0 }, mkPrefs({ scratch_visible: 0, notes_visible: 0 }))
    expect(html).toContain('<section hidden class="scratch-wrap" id="scratchpaper"')
    expect(html).toMatch(/<div hidden class="dash-note-headrow">\s*<h3 class="sticky-notes-title"/) // WEB-7 (#7): the hidden attr rides the headrow (the h3 + View-all line)
    expect(html).toMatch(/<form hidden class="row note-compose"/)
    expect(html).toContain('data-ld-section') // present, hidden
    expect(html).toMatch(/<section hidden class="ld-wrap"/)
    expect(html).toContain('data-nb-settings') // the ⋯ survives — the restore control
    expect(html).toContain('data-nb-modal')
    expect(html).toContain('data-nb-state-scratch="0"')
    expect(html).toContain('data-nb-state-ld="0"')
  })

  it("the 'Quick note' label is GONE; the composer carries the sticky default color", () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, mkPrefs({ sticky_default_color: 'pink' }))
    expect(html).not.toContain('note-compose-label') // WEB-6: the h3 IS the label
    expect(html).toContain('<input type="hidden" name="color" value="pink">')
  })
})

describe('linkDumpHtml — the WEB-6 see-more fold + the WEB-8 note', () => {
  it('≤5 links: every row visible, NO fold, NO overlay, NO button', () => {
    const html = linkDumpHtml(mkLinks(5), 'en', ldStrings(), 1)
    expect(html.match(/class="ld-row"/g)?.length).toBe(5)
    expect(html).not.toContain('is-folded')
    expect(html).not.toContain('ld-fold-overlay')
    expect(html).not.toContain('data-ld-see-more')
  })

  it("WEB-8: the capture row carries the NOTE input beside the URL ([paste link] [optional note] [+])", () => {
    const html = linkDumpHtml(mkLinks(2), 'en', ldStrings(), 1)
    expect(html).toContain('data-ld-note-input')
    expect(html).toContain('maxlength="500"')
    expect(html).toContain('Why save this? (optional)')
  })

  it("WEB-8: a noted link renders the note as its own quiet line + the data-ld-note attr (the undo carrier); note-less rows render neither", () => {
    const noted = [...mkLinks(2)]
    noted[0].note = 'best search engine'
    const html = linkDumpHtml(noted, 'en', ldStrings(), 1)
    expect(html).toContain('data-ld-note="best search engine"')
    expect(html).toContain('<span class="ld-note" dir="auto">best search engine</span>')
    // the note-less row carries no note attr + no line
    const row2 = html.split('data-ld-row="')[2] ?? ''
    expect(row2.split('</li>')[0]).not.toContain('ld-note')
    // the empty-string note renders NOTHING (never an empty line — the compose
    // form's own note input is not a row note)
    const blank = [...mkLinks(1)]
    blank[0].note = '   '
    const blankHtml = linkDumpHtml(blank, 'en', ldStrings(), 1)
    expect(blankHtml).not.toContain('<span class="ld-note"')
    expect(blankHtml).not.toContain('data-ld-note="')
  })

  it("WEB-9: every row's first line carries the quiet DATE (the calendar-aware chip)", () => {
    const html = linkDumpHtml(mkLinks(2), 'en', ldStrings(), 1)
    expect(html.match(/data-nb-short="/g)?.length).toBe(2)
    expect(html).toContain('class="ld-date small muted"')
    expect(html).toContain('class="ld-line1"')
  })

  it('>5 links: the first 5 render, the tail rides is-folded, the overlay + the button carry the count', () => {
    const html = linkDumpHtml(mkLinks(8), 'en', ldStrings(), 1)
    expect(html.match(/class="ld-row"/g)?.length).toBe(5)
    expect(html.match(/is-folded"/g)?.length).toBe(3)
    expect(html).toContain('data-ld-rows-wrap data-ld-has-fold="1"')
    expect(html).toContain('ld-fold-overlay')
    expect(html).toContain('data-ld-see-more')
    expect(html).toContain('See more (3)')
  })

  it('the EYE is GONE: no hide button, no restore chip — hidden renders the section with [hidden], never absent', () => {
    const html = linkDumpHtml(mkLinks(3), 'en', ldStrings(), 1)
    expect(html).not.toContain('data-ld-hide')
    expect(html).not.toContain('data-ld-show')
    expect(html).not.toContain('data-ld-hidden')
    const hiddenHtml = linkDumpHtml(mkLinks(3), 'en', ldStrings(), 0)
    expect(hiddenHtml).toContain('<section hidden class="ld-wrap"')
    expect(hiddenHtml).toContain('data-ld-section') // the node exists for the instant toggle
    expect(html).toContain('Clear all') // the eraser label survives
  })
})

describe('PATCH /api/settings — the WEB-6 + WEB-8 + WEB-9 prefs (both adapters)', () => {
  const kinds = ['node', 'd1'] as const
  for (const kind of kinds) {
    it(`${kind}: scratch_visible / notes_visible / sticky_default_color / nb_font / sticky_font_size / sp_toolbar / nb_weight round-trip; bad values die at the wall`, async () => {
      const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
      const cfg = { db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } } as unknown as Config
      const app = createApp(cfg)
      const userId = await makeUser(t.db)
      const token = await createSession(t.db, userId)
      const headers = { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN }
      const patch = async (body: unknown) => {
        const res = await app.fetch(new Request(`${ORIGIN}/api/settings`, { method: 'PATCH', headers, body: JSON.stringify(body) }))
        return res.status
      }
      expect(await patch({ scratch_visible: 0, notes_visible: 0, sticky_default_color: 'pink', nb_font: 'gloria', sticky_font_size: 'l', sp_toolbar: 'always', nb_weight: 'bold' })).toBe(200)
      const get = await app.fetch(new Request(`${ORIGIN}/api/settings`, { headers }))
      const prefs = ((await get.json()) as { prefs: Record<string, unknown> }).prefs
      expect(prefs.scratch_visible).toBe(0)
      expect(prefs.notes_visible).toBe(0)
      expect(prefs.sticky_default_color).toBe('pink')
      expect(prefs.nb_font).toBe('gloria')
      expect(prefs.sticky_font_size).toBe('l')
      expect(prefs.sp_toolbar).toBe('always')
      expect(prefs.nb_weight).toBe('bold')
      // the wall: a foreign color / a 2 / a foreign font / a foreign size / a foreign toolbar / a foreign weight never land
      expect(await patch({ sticky_default_color: 'purple' })).toBe(400)
      expect(await patch({ scratch_visible: 2 })).toBe(400)
      expect(await patch({ nb_font: 'comic-sans' })).toBe(400)
      expect(await patch({ sticky_font_size: 'xl' })).toBe(400)
      expect(await patch({ sp_toolbar: 'sometimes' })).toBe(400)
      expect(await patch({ nb_weight: 'heavy' })).toBe(400)
      expect(await patch({ sp_height: 'giant' })).toBe(400)
      expect(await patch({ sp_height: 'l' })).toBe(200)
      // restore
      expect(await patch({ scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow', nb_font: 'default', sticky_font_size: 'm', sp_toolbar: 'auto', nb_weight: 'regular', sp_height: 'm' })).toBe(200)
      t.close()
    })
  }
})

describe('the dashboard page wires the new carriers', () => {
  it('dashboard.html carries the WEB-11 carriers (notebook-settings v5 + scratchpaper v11 + linkdump v6 + nb-dates v1 + emoji-picker v6)', () => {
    // WEB-11 (#11): the whiteboard page is RETIRED — dashboard.html is the one carrier.
    const html = readFileSync(join(process.cwd(), 'public', 'dashboard.html'), 'utf8')
    expect(html).toContain('/js/notebook-settings.js?v=5')
    expect(html).toContain('/js/scratchpaper.js?v=11')
    expect(html).toContain('/js/linkdump.js?v=6')
    expect(html).toContain('/js/nb-dates.js?v=1')
    expect(html).toContain('/css/scratchpaper.css?v=12')
    expect(html).toContain('/css/linkdump.css?v=9')
    expect(html).toContain('/css/quicknotes.css?v=65')
    expect(html).toContain('/js/emoji-picker.js?v=6')
    expect(html).not.toContain('/whiteboard.html') // the retired page is precached/linked NOWHERE
  })
  it('WEB-11 (#11): the whiteboard page is GONE from the tree and the SW precache', () => {
    expect(existsSync(join(process.cwd(), 'public', 'whiteboard.html'))).toBe(false)
    expect(existsSync(join(process.cwd(), 'public', 'js', 'whiteboard.js'))).toBe(false)
    const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8')
    expect(sw).not.toContain("'/whiteboard.html'")
    expect(sw).toContain('hibana-v504')
  })
})
