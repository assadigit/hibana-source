import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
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
  it('WEB-11 (#11): the whiteboard page is RETIRED — the canvas owns the boards now', () => {
    // The owner obsoleted /whiteboard.html completely ("since we have canvas"); the
    // quick-notes pane it carried lives on the DASHBOARD fragment (notebookHtml's
    // full face — still unit-tested by the notebook-settings + quicknotes suites).
    expect(existsSync(join(process.cwd(), 'public', 'whiteboard.html'))).toBe(false)
    expect(existsSync(join(process.cwd(), 'public', 'js', 'whiteboard.js'))).toBe(false)
    const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8')
    expect(sw).not.toContain("'/whiteboard.html'")
  })
})
