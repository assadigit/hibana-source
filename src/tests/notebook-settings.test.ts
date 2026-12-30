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

// WEB-8 + WEB-9 + WEB-10 + WEB-12 + WEB-13: the full prefs bundle (every call site's default shape)
const mkPrefs = (over: Partial<Parameters<typeof notebookSettingsHtml>[1]> = {}) => ({
  scratch_visible: 1 as const, notes_visible: 1 as const, sticky_default_color: 'yellow',
  nb_font_latin: 'default' as const, nb_font_fa: 'default' as const,
  sticky_font_size: 'm' as const, sp_font_size: 'm' as const, sp_toolbar: 'auto' as const, nb_weight: 'regular' as const, sp_height: 'm' as const,
  nb_order: ['scratch', 'notes', 'ld'] as ('scratch' | 'notes' | 'ld')[],
  ...over,
})

describe('notebookSettingsHtml — the UNIFIED Quick Notebook settings modal', () => {
  const on = notebookSettingsHtml('en', mkPrefs(), 1)
  const off = notebookSettingsHtml('en', mkPrefs({ scratch_visible: 0, notes_visible: 0, sticky_default_color: 'blue', nb_font_latin: 'adabelle', sticky_font_size: 'l' }), 0)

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

  it("WEB-8 + WEB-10 + WEB-12 + WEB-13: the WRITING FONT is TWO FLAT DROPDOWNS (the cull: the legacy five + pen-script + digi-ein-ghaf GONE; the owner's #7: no optgroup headings) + the size segments", () => {
    // the two selects (the chip row retired): Latin = Default + the pack's 8; Persian = Default + the pack's 5
    expect(on).toContain('data-nb-font-latin-select')
    expect(on).toContain('data-nb-font-fa-select')
    expect(on).toContain('data-nb-state-font-latin="default"')
    expect(on).toContain('data-nb-state-font-fa="default"')
    expect(on).not.toContain('data-nb-font="') // the single-slug chip era is gone
    expect(on).not.toContain('data-nb-state-font="')
    // WEB-13 (the owner's #7): the optgroup headings are GONE — bare names only
    expect(on).not.toContain('<optgroup')
    // WEB-13 (the owner's #3 — the cull): the legacy five + pen-script + digi-ein-ghaf
    // are GONE from every list
    for (const slug of ['kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows', 'pen-script', 'digi-ein-ghaf']) {
      expect(on).not.toContain(`<option value="${slug}"`)
    }
    // the pack's surviving faces: 8 Latin + 5 Persian, every option previewing its own face
    for (const slug of ['adabelle', 'april', 'baby-doll', 'daily-diary', 'more-sugar', 'orange-squishy', 'stanly-bread', 'tnanti']) {
      expect(on).toContain(`<option value="${slug}"`)
    }
    for (const slug of ['digi-anil', 'digi-asra', 'digi-ghasedak', 'digi-ravi', 'paeez']) {
      expect(on).toContain(`<option value="${slug}"`)
    }
    expect(on).toContain("style=\"font-family:'Adabelle Handwriting', var(--font-sans)\"")
    expect(on).toContain("style=\"font-family:'Digi Paeez', var(--font-sans)\"")
    // the default option is selected when nothing is chosen
    expect(on.match(/<option value="default" selected/g)?.length).toBe(2)
    // a chosen pair paints its own selected options (the modal state carries the effective slugs)
    const picked = notebookSettingsHtml('en', mkPrefs({ nb_font_latin: 'adabelle', nb_font_fa: 'paeez' }), 1)
    expect(picked).toContain('data-nb-state-font-latin="adabelle"')
    expect(picked).toContain('data-nb-state-font-fa="paeez"')
    expect(picked).toContain('<option value="adabelle" selected')
    expect(picked).toContain('<option value="paeez" selected')
    // the FA modal renders the FA labels
    const fa = notebookSettingsHtml('fa', mkPrefs(), 1)
    expect(fa).toContain('قلم لاتین')
    expect(fa).toContain('قلم فارسی')
    // WEB-13 (the owner's #2): the sticky size segment — FOUR rungs, 's' retired
    for (const r of ['m', 'l', 'xl', 'xxl']) expect(on).toContain(`data-nb-sticky-size="${r}"`)
    expect(on).not.toContain('data-nb-sticky-size="s"')
    expect(on).toContain('data-nb-state-sticky-size="m"')
    expect(on).toMatch(/data-nb-sticky-size="m"[^>]*aria-pressed="true"/)
    expect(off).toContain('data-nb-state-sticky-size="l"')
    expect(off).toMatch(/data-nb-sticky-size="l"[^>]*aria-pressed="true"/)
    // WEB-13 (the owner's #1): the paper's OWN size group — the same four rungs
    for (const r of ['m', 'l', 'xl', 'xxl']) expect(on).toContain(`data-nb-paper-size="${r}"`)
    expect(on).toContain('data-nb-state-paper-size="m"')
    expect(on).toMatch(/data-nb-paper-size="m"[^>]*aria-pressed="true"/)
    expect(on).toContain('Scratch paper text size')
    const faPaper = notebookSettingsHtml('fa', mkPrefs(), 1)
    expect(faPaper).toContain('اندازه متن کاغذ')
    const bigPaper = notebookSettingsHtml('en', mkPrefs({ sp_font_size: 'xxl' }), 1)
    expect(bigPaper).toContain('data-nb-state-paper-size="xxl"')
    expect(bigPaper).toMatch(/data-nb-paper-size="xxl"[^>]*aria-pressed="true"/)
  })

  it("WEB-12 (#1): the READ LATER VIEW segment lives HERE (List | Grid | Carousel — the section head's own segment retired)", () => {
    for (const v of ['list', 'grid', 'carousel']) expect(on).toContain(`data-nb-ld-view="${v}"`)
    // the server paints the default (list pressed — the localStorage pref re-presses client-side)
    expect(on).toMatch(/data-nb-ld-view="list"[^>]*aria-pressed="true"/)
    expect(on).toMatch(/data-nb-ld-view="grid"[^>]*aria-pressed="false"/)
    expect(on).toMatch(/data-nb-ld-view="carousel"[^>]*aria-pressed="false"/)
    expect(on).toContain('Read later view')
    const fa = notebookSettingsHtml('fa', mkPrefs(), 1)
    expect(fa).toContain('نمای برای بعد')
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
    // WEB-11: NINE — the paper-height segment joined; WEB-12: TEN — the read-later
    // view segment moved in from the section head; WEB-13: ELEVEN — the paper's
    // OWN text-size group joined)
    expect(on).toContain('nb-settings-close')
    expect(on.match(/class="nb-set-grp"/g)?.length).toBe(11)
    expect(on).toContain('nb-settings-body')
  })
})

describe('notebookPrefsOf — WEB-13: the culled vocabulary + the four-rung ladders + the child order', () => {
  const base = { scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow', sticky_font_size: 'm', sp_toolbar: 'auto', nb_weight: 'regular' }
  it('WEB-13 (the cull): a CULLED slug renders default (migration 0089 rewrote the stored rows; junk never renders a dead face)', () => {
    for (const slug of ['kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows', 'pen-script']) {
      expect(notebookPrefsOf({ ...base, nb_font_latin: slug }).nb_font_latin).toBe('default')
    }
    expect(notebookPrefsOf({ ...base, nb_font_fa: 'digi-ein-ghaf' }).nb_font_fa).toBe('default')
    expect(notebookPrefsOf({ ...base, nb_font_latin: 'comic-sans' }).nb_font_latin).toBe('default')
    expect(notebookPrefsOf({ ...base, nb_font_fa: 'vazir' }).nb_font_fa).toBe('default')
    // '' (the column default — never written) composes 'default' DIRECTLY now
    // (the legacy nb_font fallback died with the cull)
    expect(notebookPrefsOf({ ...base, nb_font_latin: '', nb_font_fa: '' }).nb_font_latin).toBe('default')
    expect(notebookPrefsOf({ ...base, nb_font_latin: null, nb_font_fa: null }).nb_font_latin).toBe('default')
    // the surviving pack slugs pass through
    for (const slug of ['adabelle', 'april', 'baby-doll', 'daily-diary', 'more-sugar', 'orange-squishy', 'stanly-bread', 'tnanti']) {
      expect(notebookPrefsOf({ ...base, nb_font_latin: slug }).nb_font_latin).toBe(slug)
    }
    for (const slug of ['digi-anil', 'digi-asra', 'digi-ghasedak', 'digi-ravi', 'paeez']) {
      expect(notebookPrefsOf({ ...base, nb_font_fa: slug }).nb_font_fa).toBe(slug)
    }
  })

  it('WEB-13 (the re-scale): sticky + paper sizes ride the four-rung ladder — "s" is retired (junk), xl/xxl pass', () => {
    for (const r of ['m', 'l', 'xl', 'xxl'] as const) {
      expect(notebookPrefsOf({ ...base, sticky_font_size: r }).sticky_font_size).toBe(r)
      expect(notebookPrefsOf({ ...base, sp_font_size: r }).sp_font_size).toBe(r)
    }
    // 's' retired: a stored 's' (pre-0089 row on a stale replica) renders 'm'
    expect(notebookPrefsOf({ ...base, sticky_font_size: 's' }).sticky_font_size).toBe('m')
    expect(notebookPrefsOf({ ...base, sticky_font_size: 'giant' }).sticky_font_size).toBe('m')
    expect(notebookPrefsOf({ ...base, sticky_font_size: null }).sticky_font_size).toBe('m')
    expect(notebookPrefsOf({ ...base, sp_font_size: 's' }).sp_font_size).toBe('m')
    expect(notebookPrefsOf({ ...base, sp_font_size: null }).sp_font_size).toBe('m')
  })

  it('WEB-13 (the child order): nb_order parses the CSV (allowlist + dedupe + the missing appended); "" is the default order', () => {
    expect(notebookPrefsOf({ ...base, nb_order: '' }).nb_order).toEqual(['scratch', 'notes', 'ld'])
    expect(notebookPrefsOf({ ...base, nb_order: null }).nb_order).toEqual(['scratch', 'notes', 'ld'])
    expect(notebookPrefsOf({ ...base, nb_order: 'ld,scratch,notes' }).nb_order).toEqual(['ld', 'scratch', 'notes'])
    // junk + dupes die; the missing members append in canonical order
    expect(notebookPrefsOf({ ...base, nb_order: 'notes,notes,vault,todo' }).nb_order).toEqual(['notes', 'scratch', 'ld'])
  })

  it('the weight + the height keep their laws', () => {
    expect(notebookPrefsOf({ ...base, nb_weight: 'bold' }).nb_weight).toBe('bold')
    expect(notebookPrefsOf({ ...base, nb_weight: 'heavy' }).nb_weight).toBe('regular')
    expect(notebookPrefsOf({ ...base, nb_weight: null }).nb_weight).toBe('regular')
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

  it("WEB-8 + WEB-9 + WEB-10 + WEB-12: #notebook carries the sticky-size + toolbar + weight state + the FONT PAIR's attr-presence law", () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, base)
    expect(html).toContain('id="notebook"')
    // the pair's law: NO attr when both faces are default (the surfaces stay on the page's own stack)
    expect(html).not.toContain('data-nb-font-latin=')
    expect(html).not.toContain('data-nb-font-fa=')
    expect(html).not.toContain('data-nb-font=') // the single-slug attr retired with the chip row
    expect(html).toContain('data-nb-sticky-size="m"')
    expect(html).toContain('data-nb-toolbar="auto"')
    expect(html).toContain('data-nb-weight="regular"')
    const hand = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, mkPrefs({ nb_font_latin: 'adabelle', nb_font_fa: 'paeez', sticky_font_size: 'xl', sp_font_size: 'xl', sp_toolbar: 'always', nb_weight: 'bold' }))
    expect(hand).toContain('data-nb-font-latin="adabelle"')
    expect(hand).toContain('data-nb-font-fa="paeez"')
    // WEB-13: the paper's own size attr rides the wrapper too (both faces)
    expect(hand).toContain('data-nb-paper-size="xl"')
    expect(hand).toContain('data-nb-sticky-size="xl"')
    // latin-only: the fa attr stays absent
    const latinOnly = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, mkPrefs({ nb_font_latin: 'tnanti' }))
    expect(latinOnly).toContain('data-nb-font-latin="tnanti"')
    expect(latinOnly).not.toContain('data-nb-font-fa=')
    // the full-page face carries the same hooks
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

  it("WEB-13 (the owner's #12): the three children compose in the owner's chosen order (users.nb_order)", () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, mkPrefs({ nb_order: ['ld', 'scratch', 'notes'] }))
    const ldAt = html.indexOf('data-ld-section')
    const scratchAt = html.indexOf('id="scratchpaper"')
    const stickyAt = html.indexOf('class="sticky-notes-title"')
    expect(ldAt).toBeGreaterThan(-1)
    expect(scratchAt).toBeGreaterThan(ldAt)
    expect(stickyAt).toBeGreaterThan(scratchAt)
    // the default order: scratch → sticky → read later
    const def = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, base)
    expect(def.indexOf('id="scratchpaper"')).toBeLessThan(def.indexOf('class="sticky-notes-title"'))
    expect(def.indexOf('class="sticky-notes-title"')).toBeLessThan(def.indexOf('data-ld-section'))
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

  it("WEB-12 (#1): the head's VIEW SEGMENT is GONE (the setting lives in the settings modal only)", () => {
    const html = linkDumpHtml(mkLinks(3), 'en', ldStrings(), 1)
    expect(html).not.toContain('ld-views')
    expect(html).not.toContain('data-ld-view-btn')
    expect(html).not.toContain('ld-view-lbl')
    // the section still carries the view hook itself (linkdump.js paints the localStorage pref)
    expect(html).toContain('data-ld-view="list"')
    // the head keeps the clear button alone
    expect(html).toContain('data-ld-clear')
  })
})

describe('PATCH /api/settings — the WEB-6 + WEB-8 + WEB-9 prefs (both adapters)', () => {
  const kinds = ['node', 'd1'] as const
  for (const kind of kinds) {
    it(`${kind}: the WEB-13 prefs round-trip (the four-rung sizes + the dashboard tab's truths); bad values die at the wall`, async () => {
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
      expect(await patch({ scratch_visible: 0, notes_visible: 0, sticky_default_color: 'pink', nb_font_latin: 'adabelle', nb_font_fa: 'paeez', sticky_font_size: 'l', sp_font_size: 'xl', sp_toolbar: 'always', nb_weight: 'bold', dash_show_vault: 0, nb_order: 'ld,notes,scratch' })).toBe(200)
      const get = await app.fetch(new Request(`${ORIGIN}/api/settings`, { headers }))
      const prefs = ((await get.json()) as { prefs: Record<string, unknown> }).prefs
      expect(prefs.scratch_visible).toBe(0)
      expect(prefs.notes_visible).toBe(0)
      expect(prefs.sticky_default_color).toBe('pink')
      expect(prefs.nb_font_latin).toBe('adabelle')
      expect(prefs.nb_font_fa).toBe('paeez')
      expect(prefs.sticky_font_size).toBe('l')
      expect(prefs.sp_font_size).toBe('xl')
      expect(prefs.sp_toolbar).toBe('always')
      expect(prefs.nb_weight).toBe('bold')
      expect(prefs.dash_show_vault).toBe(0)
      expect(prefs.nb_order).toBe('ld,notes,scratch')
      // the wall: a foreign color / a 2 / a foreign toolbar / a foreign weight never land
      expect(await patch({ sticky_default_color: 'purple' })).toBe(400)
      expect(await patch({ scratch_visible: 2 })).toBe(400)
      expect(await patch({ sp_toolbar: 'sometimes' })).toBe(400)
      expect(await patch({ nb_weight: 'heavy' })).toBe(400)
      expect(await patch({ sp_height: 'giant' })).toBe(400)
      expect(await patch({ sp_height: 'l' })).toBe(200)
      // WEB-13: the CULLED slugs die at the wall (nb_font retires — an nb_font-only
      // body is an empty update; the pair's vocabulary lost the legacy five)
      expect(await patch({ nb_font: 'comic-sans' })).toBe(400)
      expect(await patch({ nb_font_latin: 'kalam' })).toBe(400)
      expect(await patch({ nb_font_latin: 'pen-script' })).toBe(400)
      expect(await patch({ nb_font_latin: 'handwriting' })).toBe(400)
      expect(await patch({ nb_font_fa: 'digi-ein-ghaf' })).toBe(400)
      expect(await patch({ nb_font_latin: 'comic-sans' })).toBe(400)
      expect(await patch({ nb_font_fa: 'vazir' })).toBe(400)
      // WEB-13: the four-rung ladder — 'xl' is VALID now, 's' is retired junk
      expect(await patch({ sticky_font_size: 'xl' })).toBe(200)
      expect(await patch({ sticky_font_size: 'xxl' })).toBe(200)
      expect(await patch({ sticky_font_size: 's' })).toBe(400)
      expect(await patch({ sp_font_size: 'xxl' })).toBe(200)
      expect(await patch({ sp_font_size: 's' })).toBe(400)
      // WEB-13: the nb_order wall — junk members die; DUPES store (the family's
      // own dash_order grammar: the render's parse dedupes — never a hard wall)
      expect(await patch({ nb_order: 'vault,todo' })).toBe(400)
      expect(await patch({ nb_order: 'notes,notes' })).toBe(200)
      expect(await patch({ nb_order: 'scratch' })).toBe(200)
      // the explicit revert stores 'default' (≠ the never-written '' column default)
      expect(await patch({ nb_font_latin: 'default', nb_font_fa: 'default' })).toBe(200)
      const reverted = ((await (await app.fetch(new Request(`${ORIGIN}/api/settings`, { headers }))).json()) as { prefs: Record<string, unknown> }).prefs
      expect(reverted.nb_font_latin).toBe('default')
      expect(reverted.nb_font_fa).toBe('default')
      // restore
      expect(await patch({ scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow', sticky_font_size: 'm', sp_font_size: 'm', sp_toolbar: 'auto', nb_weight: 'regular', sp_height: 'm', dash_show_vault: 1, nb_order: 'scratch,notes,ld' })).toBe(200)
      t.close()
    })
  }
})

describe('the dashboard page wires the new carriers', () => {
  it('dashboard.html carries the WEB-13 carriers (notebook-settings v7 + scratchpaper v12 + quicknotes v67 + scratchpaper.css v14)', () => {
    // WEB-11 (#11): the whiteboard page is RETIRED — dashboard.html is the one carrier.
    const html = readFileSync(join(process.cwd(), 'public', 'dashboard.html'), 'utf8')
    expect(html).toContain('/js/notebook-settings.js?v=7')
    expect(html).toContain('/js/scratchpaper.js?v=12')
    expect(html).toContain('/js/linkdump.js?v=7')
    expect(html).toContain('/js/nb-dates.js?v=1')
    expect(html).toContain('/css/scratchpaper.css?v=14')
    expect(html).toContain('/css/linkdump.css?v=10')
    expect(html).toContain('/css/quicknotes.css?v=67')
    expect(html).toContain('/js/emoji-picker.js?v=6')
    expect(html).not.toContain('/whiteboard.html') // the retired page is precached/linked NOWHERE
  })
  it('WEB-11 (#11): the whiteboard page is GONE from the tree and the SW precache', () => {
    expect(existsSync(join(process.cwd(), 'public', 'whiteboard.html'))).toBe(false)
    expect(existsSync(join(process.cwd(), 'public', 'js', 'whiteboard.js'))).toBe(false)
    const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8')
    expect(sw).not.toContain("'/whiteboard.html'")
    expect(sw).toContain('hibana-v506')
  })
  it('WEB-13: THE CULL — 13 woff2 faces survive under /fonts/, the seven culled faces are GONE everywhere', () => {
    for (const f of ['AdabelleHandwriting-Regular', 'April-Medium', 'BabyDoll-Regular', 'DailyDiary-Regular', 'MoreSugar-Thin', 'OrangeSquishy-Regular', 'StanlyBread-Regular', 'TentangNanti-Regular', 'DigiAnil-Bold', 'DigiAsra-Bold', 'DigiGhasedak-Bold', 'DigiRavi-Regular', 'DigiPaeez-Regular']) {
      expect(existsSync(join(process.cwd(), 'public', 'fonts', `${f}.woff2`)), `${f}.woff2 must exist`).toBe(true)
    }
    // the culled seven + their OFL licenses retire from the tree
    for (const f of ['Kalam-Regular', 'Kalam-Bold', 'PatrickHand-Regular', 'IndieFlower-Regular', 'GloriaHallelujah-Regular', 'ShadowsIntoLight-Regular', 'Handwriting-Regular', 'DigiEinGhaf-Regular']) {
      expect(existsSync(join(process.cwd(), 'public', 'fonts', `${f}.woff2`)), `${f}.woff2 must be gone`).toBe(false)
    }
    for (const f of ['Kalam-OFL.txt', 'PatrickHand-OFL.txt', 'IndieFlower-OFL.txt', 'GloriaHallelujah-OFL.txt', 'ShadowsIntoLight-OFL.txt']) {
      expect(existsSync(join(process.cwd(), 'public', 'fonts', f)), `${f} must be gone`).toBe(false)
    }
    const css = readFileSync(join(process.cwd(), 'public', 'css', 'quicknotes.css'), 'utf8')
    expect(css).toContain("--nb-latin-face: var(--font-family)")
    expect(css).toContain("--nb-fa-face: 'VazirFA'")
    expect(css).toContain('font-family: var(--nb-latin-face), var(--nb-fa-face), var(--font-sans)')
    // the @font-face registry + the selector arms name NO culled family (the
    // sheet's HISTORY comments may mention them — documentation, not a ref)
    expect(css).not.toContain("font-family: 'Kalam'")
    expect(css).not.toContain("font-family: 'Patrick Hand'")
    expect(css).not.toContain("font-family: 'Indie Flower'")
    expect(css).not.toContain("font-family: 'Gloria Hallelujah'")
    expect(css).not.toContain("font-family: 'Shadows Into Light'")
    expect(css).not.toContain("font-family: 'Handwriting'")
    expect(css).not.toContain("font-family: 'Digi Ein-Ghaf'")
    for (const gone of ['Kalam-', 'PatrickHand-', 'IndieFlower-', 'GloriaHallelujah-', 'ShadowsIntoLight-', 'Handwriting-Regular', 'DigiEinGhaf-']) {
      expect(css.includes(`/fonts/${gone}`), `quicknotes.css still loads /fonts/${gone}`).toBe(false)
    }
    expect(css).not.toContain("data-nb-font-latin='kalam']")
    expect(css).not.toContain("data-nb-font-latin='pen-script']")
    expect(css).not.toContain("data-nb-font-fa='digi-ein-ghaf']")
    // WEB-13 (the owner's #5): the COMPOSER leaves the composed stack — the chosen
    // face renders ONLY on the paper (the cards + the dashboard list links)
    expect(css).not.toMatch(/data-nb-font-(latin|fa)\] \.note-compose-text/)
    expect(css).toMatch(/#notebook\[data-nb-font-latin\] \.note-card \.note-render,\n#notebook\[data-nb-font-fa\] \.note-card \.note-render,\n#notebook\[data-nb-font-latin\] \.dash-note-listlink \.dash-note-title,\n#notebook\[data-nb-font-fa\] \.dash-note-listlink \.dash-note-title \{/)
    // the placeholder keeps the app face (both locales)
    expect(css).toMatch(/#notebook \.note-compose-text::placeholder \{ font-family: var\(--font-sans\); \}/)
    expect(css).toContain("html[lang='fa'] #notebook .note-compose-text::placeholder { font-family: var(--font-fa); }")
    // WEB-13 (the owner's #2): the four-rung ladder — 's' arms are GONE, xl/xxl ride
    expect(css).not.toContain("data-nb-sticky-size='s'")
    expect(css).toContain("data-nb-sticky-size='xl']")
    expect(css).toContain("data-nb-sticky-size='xxl']")
    // the whiteboard radios re-map (ns-s gone; ns-xl/ns-xxl present)
    expect(css).not.toContain('#ns-s:')
    expect(css).toContain('#ns-xl:')
    expect(css).toContain('#ns-xxl:')
    const sp = readFileSync(join(process.cwd(), 'public', 'css', 'scratchpaper.css'), 'utf8')
    expect(sp).not.toContain("data-nb-font=")
    expect(sp).toContain('font-family: var(--nb-latin-face), var(--nb-fa-face), var(--font-sans)')
    expect(sp).not.toContain("data-nb-font-latin='patrick-hand']")
    // WEB-13 (the owner's #1): the paper's own ladder — the ONE scale factor
    expect(sp).toContain('--sp-fs-scale: 1;')
    expect(sp).toContain("--sp-rule-gap: calc(1.6rem * var(--sp-fs-scale))")
    expect(sp).toContain("data-nb-paper-size='l'] .scratch-paper { --sp-fs-scale: 1.18; }")
    expect(sp).toContain("data-nb-paper-size='xl'] .scratch-paper { --sp-fs-scale: 1.38; }")
    expect(sp).toContain("data-nb-paper-size='xxl'] .scratch-paper { --sp-fs-scale: 1.6; }")
    // WEB-13 (the owner's #6): the bounded paper — the PAPER's own block (the
    // FIRST .scratch-paper rule, bounded to its closing brace) carries
    // overflow: hidden; the internal scroll is GONE (the modal card's own
    // overflow-y is a different element, later in the sheet)
    const paperBlock = sp.match(/\.scratch-paper \{[^}]*\}/)?.[0] ?? ''
    expect(paperBlock).toContain('--sp-fs-scale: 1;')
    expect(paperBlock).toContain('overflow: hidden;')
    expect(paperBlock).not.toContain('overflow-y: auto;')
    // WEB-13 (the owner's #8): the border thins + the stronger token
    expect(sp).toContain('border: 1px solid var(--sp-line);')
    expect(sp).not.toContain('border: 2px solid var(--line-strong')
    // WEB-13 (the owner's #13): the side air grows on its own token
    expect(sp).toContain('--sp-side-air: 2rem;')
    // the full hint ships
    expect(sp).toContain('.sp-full-hint')
    // canvas.html carries the pack's menu — FLAT (no optgroups), 13 options, no culled slugs
    const canvas = readFileSync(join(process.cwd(), 'public', 'canvas.html'), 'utf8')
    expect(canvas).toContain('data-font-pick')
    expect(canvas).not.toContain('<optgroup')
    expect(canvas).not.toContain('value="pen-script"')
    expect(canvas).not.toContain('value="digi-ein-ghaf"')
    expect(canvas.match(/<option value="(adabelle|april|baby-doll|daily-diary|more-sugar|orange-squishy|stanly-bread|tnanti|digi-anil|digi-asra|digi-ghasedak|digi-ravi|paeez)"/g)?.length).toBe(13)
  })
  it('WEB-12 (#4): the to-do quadrant DEFAULTS are Today ☀️ | Urgent 🔥 | No deadline ♾️ | Personal 👤 everywhere', () => {
    const svc = readFileSync(join(process.cwd(), 'src', 'services', 'sadhana.ts'), 'utf8')
    expect(svc).toContain("{ id: 2, icon: '♾️', glyph: '♾️', color: 'info', subtitle: { en: 'High value, open horizon', fa: 'باارزش، افق باز' }, name: { en: 'No deadline', fa: 'بدون ضرب‌الاجل' } },")
    expect(svc).toContain("name: { en: 'Urgent', fa: 'فوری' }")
    expect(svc).toContain("name: { en: 'Personal', fa: 'شخصی' }")
    expect(svc).toContain("icon: '☀️'")
    const en = readFileSync(join(process.cwd(), 'public', 'js', 'i18n-en.js'), 'utf8')
    expect(en).toContain("'rail.q2': 'No deadline'")
    const fa = readFileSync(join(process.cwd(), 'public', 'js', 'i18n-fa.js'), 'utf8')
    expect(fa).toContain("'rail.q2': 'بدون ضرب‌الاجل'")
  })
})
