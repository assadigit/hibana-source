// src/tests/canvaspromos-backlinks-b.test.ts — the B round of the owner's
// four-part order (the canvasPromos [object Object] fix): the project detail
// fragment's activity-tab backlinks block. The bug (found by the desktop's
// M22b differential battery, mirrored verbatim as a byte-parity obligation):
// detail-helpers.ts interpolated the htmlx `html` tag's SafeHtml OBJECT into
// the page's PLAIN template literal — String(SafeHtml) renders "[object
// Object]", so the whole promoted-from-canvas block was literally that
// 15-byte token whenever promos existed. The fix rides the M24 re-pin (the
// owner's call at the M24 open: one re-pin carries both); this battery is the
// web's own proof of the fixed bytes — the detail-create-dedupe-m23.test.ts
// harness shape verbatim (both adapters).
//
// The block under test (detail-helpers.ts detailHtml, the activity tab):
//   <h3>Promoted from canvas</h3>
//   <ul class="links backlinks">… <li class="row spread">
//     <a href="{notebook ? /whiteboard.html : /canvas.html}">{pencil icon} Canvas note</a>
//     <span class="muted small">{esc(content.slice(0, 60))}</span></li> …</ul>

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  userId: string
  headers: Record<string, string>
  close(): void
}

async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  const userId = await makeUser(t.db)
  const token = await createSession(t.db, userId)
  return {
    db: t.db, app, userId,
    headers: { 'Content-Type': 'application/json', Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN },
    close: t.close,
  }
}

async function withHarness(kind: AdapterKind, fn: (h: Harness) => Promise<void>): Promise<void> {
  const h = await makeAuthedHarness(kind)
  try {
    await fn(h)
  } finally {
    h.close()
  }
}

// --- seeds -----------------------------------------------------------------------------------

async function seedProject(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'B round probe', '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, now, now],
  )
  return id
}

/** One promoted canvas note (the backlink source — loadDetail's canvasPromos
 * row: canvas_elements WHERE promoted_project_id = ? AND deleted = 0). */
async function seedCanvasPromo(db: Db, userId: string, projectId: string, board: string, content: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO canvas_elements (id, user_id, type, x, y, color, content, promoted_project_id, z_index, deleted, created_at, updated_at, board) VALUES (?, ?, 'note', 10, 10, '#fef08a', ?, ?, 0, 0, ?, ?, ?)",
    [id, userId, content, projectId, now, now, board],
  )
  return id
}

const adapters: AdapterKind[] = ['node', 'd1']

// --- the battery -----------------------------------------------------------------------------

describe.each(adapters)('canvasPromos backlinks (B round) — %s adapter', (kind) => {
  it('a promoted canvas note renders the REAL backlinks block, never [object Object]', async () => {
    await withHarness(kind, async (h) => {
      const pid = await seedProject(h.db, h.userId)
      // 80 chars: 29 A's + <b>bold</b> + 40 B's — the slice is 60, the markup
      // proves the escaping, the length proves the slice.
      const content = 'A'.repeat(29) + '<b>bold</b>' + 'B'.repeat(40)
      await seedCanvasPromo(h.db, h.userId, pid, 'canvas', content)
      await seedCanvasPromo(h.db, h.userId, pid, 'canvas', 'second promoted note')

      const res = await h.app.fetch(new Request(`http://local.test/api/projects/${pid}`, { headers: { ...h.headers, 'HX-Request': '1' } }))
      expect(res.status).toBe(200)
      const html = await res.text()

      // THE FIX: the block is the real bytes, never the 15-byte token
      expect(html).not.toContain('[object Object]')
      // the heading + the list
      expect(html).toContain('<h3 style="margin-block-start:1.5rem">Promoted from canvas</h3>')
      expect(html).toContain('<ul class="links backlinks">')
      // the row: the canvas board's href + the pencil icon PASSED THROUGH RAW
      // (the broken html` tag would have escaped the svg into visible text)
      expect(html).toContain('<li class="row spread"><a href="/canvas.html"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">')
      expect(html).toContain('</svg> Canvas note</a>')
      // the escaped 60-char slice (29 A's + the escaped markup + 20 B's)
      expect(html).toContain(`<span class="muted small">${'A'.repeat(29)}&lt;b&gt;bold&lt;/b&gt;${'B'.repeat(20)}</span>`)
      // BOTH rows render and the map is JOINED (no commas between the lis)
      const rows = html.match(/<li class="row spread"><a href="\/canvas\.html"><svg/g)
      expect(rows?.length).toBe(2)
    })
  })

  it('a notebook promo links the whiteboard board', async () => {
    await withHarness(kind, async (h) => {
      const pid = await seedProject(h.db, h.userId)
      await seedCanvasPromo(h.db, h.userId, pid, 'notebook', 'from the whiteboard')

      const res = await h.app.fetch(new Request(`http://local.test/api/projects/${pid}`, { headers: { ...h.headers, 'HX-Request': '1' } }))
      const html = await res.text()

      expect(html).not.toContain('[object Object]')
      expect(html).toContain('<li class="row spread"><a href="/whiteboard.html">')
      expect(html).toContain('<span class="muted small">from the whiteboard</span>')
    })
  })

  it('the empty arm stays empty (no promos, no block, no token)', async () => {
    await withHarness(kind, async (h) => {
      const pid = await seedProject(h.db, h.userId)

      const res = await h.app.fetch(new Request(`http://local.test/api/projects/${pid}`, { headers: { ...h.headers, 'HX-Request': '1' } }))
      const html = await res.text()

      expect(html).not.toContain('[object Object]')
      expect(html).not.toContain('Promoted from canvas')
      expect(html).not.toContain('links backlinks')
      // the activity tab itself still renders
      expect(html).toContain('id="detail-activity"')
    })
  })
})
