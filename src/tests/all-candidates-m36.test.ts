import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Config } from '../types'
import type { Db } from '../db/types'

// M36/S1 — THE OWNER'S ALL-CANDIDATES ORDER, the web half (the audit
// docs/audits/2026-12-20-all-candidates-audit.md + the spec
// docs/specs/all-candidates-m36.md §S1, D-181=A + D-180=A).
//
// (1) THE COMPOSER'S TWO-FACES LAW CLOSED: the audit's live find — ALL THREE
//     client-side composer arms posted UNFLAGGED at the pin (the note-mode
//     Enter; the list-mode fresh create; the list-mode append to the last
//     list), so each one re-rendered the FULL notebook into the dashboard's
//     compact #notebook. The fix is one client-side builder
//     (notesComposeUrl — notesWidgetUrl()'s POST twin); these arms pin the
//     SERVER side of the same law: every flagged POST answers the COMPACT
//     face, every unflagged POST answers the FULL face (the two-faces law
//     from both sides).
// (2) THE DORMANT FULL-CARD FAMILY REVIVED (D-180=A): whiteboard.html grows
//     the quick-notes pane below the fabric sheet — the placeholder's
//     hx-get="/api/notes" (unflagged — the full face's own grammar) + the
//     pane's own section wrapper. These arms pin the page's markup + the
//     carriers' tag bumps.

const readPublic = (rel: string) => readFileSync(join(process.cwd(), 'public', rel), 'utf8')

function makeConfig(db: Db): Config {
  return { db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } }
}

async function makeClient(db: Db, userId: string) {
  const app = createApp(makeConfig(db))
  const token = await createSession(db, userId)
  return { app, auth: { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: 'http://local' } }
}

describe('M36 — the composer two-faces law (the three client arms server contract)', () => {
  it('a FLAGGED create POST (the note-mode Enter new URL) answers the COMPACT face + the note composer mode', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const res = await app.fetch(new Request('http://local/api/notes?dashboard=1&mode=note', {
        method: 'POST',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ kind: 'note', title: '', content: 'm36 enter arm' }),
      }))
      expect(res.status).toBe(201)
      const html = await res.text()
      // the compact face: the dashboard wrapper, NOT the full card's radios/controls
      expect(html).toContain('notebook-dash-wrap')
      expect(html).not.toContain('note-view-radio')
      expect(html).not.toContain('note-controls-toggle')
      // the composer keeps the note mode (the mode echo)
      expect(html).toContain('name="kind" value="note"')
      // the composer's own markup stays the flagged grammar (the hidden dashboard twin)
      expect(html).toContain('hx-post="/api/notes?dashboard=1"')
    } finally {
      close()
    }
  })

  it('a FLAGGED list-add POST (the append new URL) answers the COMPACT face + the list composer mode', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      // seed the list the append targets
      const seed = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST', headers: auth, body: JSON.stringify({ kind: 'list', title: 'm36 list', content: 'seed item' }),
      }))
      const id = ((await seed.json()) as { id: string }).id
      // the append arm: the flagged URL + the htmx header (app.js's htmx.ajax shape)
      const res = await app.fetch(new Request(`http://local/api/notes/list/${id}?dashboard=1&mode=list`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded', 'HX-Request': 'true', Origin: 'http://local' },
        body: 'text=appended item',
      }))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('notebook-dash-wrap')
      expect(html).not.toContain('note-view-radio')
      // the composer keeps the LIST mode (the mode echo — the arm's whole point)
      expect(html).toContain('name="kind" value="list"')
      // the appended item rode the list (the compact list card paints it)
      expect(html).toContain('appended item')
    } finally {
      close()
    }
  })

  it('an UNFLAGGED htmx create POST (the pane full-face family) answers the FULL face — the law from both sides', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const res = await app.fetch(new Request('http://local/api/notes?mode=list', {
        method: 'POST',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ kind: 'list', title: '', content: 'pane create' }),
      }))
      expect(res.status).toBe(201)
      const html = await res.text()
      // the FULL face: the view radios + the controls + the full composer (no hidden dashboard twin)
      expect(html).toContain('note-view-radio')
      expect(html).toContain('note-controls-toggle')
      expect(html).not.toContain('notebook-dash-wrap')
      expect(html).not.toContain('name="dashboard"')
      expect(html).toContain('hx-post="/api/notes"')
    } finally {
      close()
    }
  })
})

describe('M36 — the dormant full-card family revived on the Notebook page (D-180=A)', () => {
  it('whiteboard.html carries the quick-notes pane below the fabric sheet: the section + the unflagged hx-get mount', () => {
    const html = readPublic('whiteboard.html')
    // the pane's own section (the a11y heading + the aria link)
    expect(html).toContain('<section class="wb-notes-pane" id="wb-notes-pane" aria-labelledby="wb-notes-h">')
    expect(html).toContain('data-i18n="wb.notesTitle"')
    // the mount: the UNFLAGGED widget GET — the full face's own grammar (the two-faces
    // law verbatim: the pane's #notebook is the plain .notebook card)
    expect(html).toContain('<div hx-get="/api/notes" hx-trigger="load" hx-target="this" hx-swap="outerHTML">')
    // the pane rides BELOW the fabric sheet (after #nb-page, inside the main landmark)
    const sheetAt = html.indexOf('<div id="nb-page" class="notebook-page">')
    const paneAt = html.indexOf('<section class="wb-notes-pane"')
    expect(sheetAt).toBeGreaterThan(-1)
    expect(paneAt).toBeGreaterThan(sheetAt)
    // the fabric sheet's own grammar is untouched
    expect(html).toContain('<canvas id="nb-board"></canvas>')
    expect(html).toContain('data-sticky-palette')
    // the carriers re-bumped on this page
    expect(html).toContain('/js/app.js?v=237') // WEB-3 moved the ladder (app v237 — the queue.js?v=4 injector)
    expect(html).toContain('/css/quicknotes.css?v=62') // WEB-6 (live-verify fix ×2): v59→v60, the notifications.css rhythm override
  })

  it('app.js carries the face-aware compose builder + all three client arms use it (the unflagged literals are gone)', () => {
    const js = readPublic('js/app.js')
    // the builder: notesWidgetUrl()'s POST twin (the mode echo + the face flag)
    expect(js).toContain('const notesComposeUrl = (base) => {')
    expect(js).toMatch(/notesComposeUrl = \(base\) => \{[\s\S]*?params\.set\('mode', mode\)[\s\S]*?params\.set\('dashboard', '1'\)[\s\S]*?return `\$\{base\}\$\{qs \? '\?' \+ qs : ''\}`/)
    // (1) the note-mode Enter rides the builder
    expect(js).toContain("htmx.ajax('POST', notesComposeUrl('/api/notes')")
    // (2)+(3) the list-mode fresh create + the append ride the builder
    expect(js).toContain("notesComposeUrl(id ? `/api/notes/list/${id}` : '/api/notes')")
    // the unflagged literals are RETIRED (the audit's live find — the three arms)
    expect(js).not.toContain("'/api/notes?mode=note'")
    expect(js).not.toContain("'/api/notes?mode=list'")
    expect(js).not.toContain('`/api/notes/list/${id}?mode=list`')
  })

  it('the pane carries its own i18n pairs (EN + FA — the parity law) + the pane styles ride the sheet', () => {
    const en = readPublic('js/i18n-en.js')
    const fa = readPublic('js/i18n-fa.js')
    expect(en).toContain("'wb.notesTitle': 'Quick notes'")
    expect(fa).toContain("'wb.notesTitle': 'یادداشت‌های سریع'")
    expect(en).toContain("'wb.notesSub':")
    expect(fa).toContain("'wb.notesSub':")
    const css = readPublic('css/quicknotes.css')
    expect(css).toContain('.wb-notes-pane {')
    expect(css).toContain('.wb-notes-title {')
  })
})
