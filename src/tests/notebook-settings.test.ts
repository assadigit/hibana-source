import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { notebookHtml, notebookSettingsHtml } from '../routes/quicknotes-helpers'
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
  save: 'Save link', urlLabel: 'Read later', empty: 'Nothing saved yet — paste a link above.',
  clearAll: 'Clear all', seeMore: 'See more', deleted: 'Link deleted', undo: 'Undo',
  cleared: 'Read later cleared', invalidUrl: 'Enter a valid web address (https://…)', dupUrl: 'Already in your list',
  ...over,
})

const mkLinks = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
  url: `https://example.com/${i}`,
  domain: 'example.com',
  created_at: new Date(2026, 0, 1 + i).toISOString(),
}))

describe('notebookSettingsHtml — the UNIFIED Quick Notebook settings modal', () => {
  const on = notebookSettingsHtml('en', { scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow' }, 1)
  const off = notebookSettingsHtml('en', { scratch_visible: 0, notes_visible: 0, sticky_default_color: 'blue' }, 0)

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

  it('the paper color + the sticky default color BOTH render the exact palette (8 swatches)', () => {
    expect(on.match(/data-nb-color-paper="/g)?.length).toBe(4)
    expect(on.match(/data-nb-color-sticky="/g)?.length).toBe(4)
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
})

describe('notebookHtml (dashboard) — the WEB-6 module gating', () => {
  const base = { scratch_visible: 1 as const, notes_visible: 1 as const, sticky_default_color: 'yellow' }
  const notes: Parameters<typeof notebookHtml>[0] = []

  it('all visible: scratch + sticky h3 + composer + the unified modal ALL render', () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, base)
    expect(html).toContain('id="scratchpaper"')
    expect(html).toContain('class="sticky-notes-title"')
    expect(html).toContain('data-note-compose')
    expect(html).toContain('data-nb-modal')
    expect(html).toContain('data-nb-settings') // the head ⋯
  })

  it('hidden modules RENDER with the hidden attribute (never absent — the LD-6 rearchitecture: the modal toggle is instant both ways)', () => {
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 0 }, { scratch_visible: 0, notes_visible: 0, sticky_default_color: 'yellow' })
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
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 0, { links: [], visible: 1 }, { scratch_visible: 1, notes_visible: 1, sticky_default_color: 'pink' })
    expect(html).not.toContain('note-compose-label') // WEB-6: the h3 IS the label
    expect(html).toContain('<input type="hidden" name="color" value="pink">')
  })
})

describe('linkDumpHtml — the WEB-6 see-more fold', () => {
  it('≤5 links: every row visible, NO fold, NO overlay, NO button', () => {
    const html = linkDumpHtml(mkLinks(5), 'en', ldStrings(), 1)
    expect(html.match(/class="ld-row"/g)?.length).toBe(5)
    expect(html).not.toContain('is-folded')
    expect(html).not.toContain('ld-fold-overlay')
    expect(html).not.toContain('data-ld-see-more')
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

describe('PATCH /api/settings — the WEB-6 prefs (both adapters)', () => {
  const kinds = ['node', 'd1'] as const
  for (const kind of kinds) {
    it(`${kind}: scratch_visible / notes_visible / sticky_default_color round-trip; bad values die at the wall`, async () => {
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
      expect(await patch({ scratch_visible: 0, notes_visible: 0, sticky_default_color: 'pink' })).toBe(200)
      const get = await app.fetch(new Request(`${ORIGIN}/api/settings`, { headers }))
      const prefs = ((await get.json()) as { prefs: Record<string, unknown> }).prefs
      expect(prefs.scratch_visible).toBe(0)
      expect(prefs.notes_visible).toBe(0)
      expect(prefs.sticky_default_color).toBe('pink')
      // the wall: a foreign color / a 2 never lands
      expect(await patch({ sticky_default_color: 'purple' })).toBe(400)
      expect(await patch({ scratch_visible: 2 })).toBe(400)
      // restore
      expect(await patch({ scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow' })).toBe(200)
      t.close()
    })
  }
})

describe('the dashboard page wires the new carriers', () => {
  it('dashboard.html + whiteboard.html carry notebook-settings.js v1 + the bumped scratchpaper/linkdump', () => {
    for (const f of ['dashboard.html', 'whiteboard.html']) {
      const html = readFileSync(join(process.cwd(), 'public', f), 'utf8')
      expect(html).toContain('/js/notebook-settings.js?v=1')
      expect(html).toContain('/js/scratchpaper.js?v=7')
      expect(html).toContain('/js/linkdump.js?v=3')
      expect(html).toContain('/css/scratchpaper.css?v=7')
      expect(html).toContain('/css/linkdump.css?v=5')
    }
  })
})
