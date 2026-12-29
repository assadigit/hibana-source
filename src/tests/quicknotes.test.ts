import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { scheduledPurge } from '../routes/admin'
import type { Config } from '../types'
import type { Db } from '../db/types'

// Quick Notebook (dashboard widget, migration 0010). Covering rule 1 (user isolation),
// the two capture modes, item ops, soft delete + restore, Zod validation, and the 7-day purge.

type Note = { id: string; kind: 'note' | 'list'; title: string; content: string; project_id: string | null }
type Item = { id: string; t: string; d: 0 | 1 }

function makeConfig(db: Db): Config {
  return { db, isProd: false, github: { owner: 'x', repo: 'y', token: '' } }
}

async function makeClient(db: Db, userId: string) {
  const app = createApp(makeConfig(db))
  const token = await createSession(db, userId)
  return { app, auth: { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: 'http://local' } }
}

async function listNotes(client: { app: ReturnType<typeof createApp>; auth: Record<string, string> }): Promise<Note[]> {
  const res = await client.app.fetch(new Request('http://local/api/notes', { headers: client.auth }))
  expect(res.status).toBe(200)
  const body = (await res.json()) as { notes: Note[] }
  return body.notes
}

describe('quick notes (dashboard notebook)', () => {
  it('creates a note and a list (with first item), and GET lists both', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      let res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'buy milk' }),
      }))
      expect(res.status).toBe(201)
      const note = (await res.json()) as { id: string }

      res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', title: 'Ship list', content: 'first task' }),
      }))
      expect(res.status).toBe(201)
      const list = (await res.json()) as { id: string }

      const notes = await listNotes({ app, auth })
      expect(notes).toHaveLength(2)
      const gotList = notes.find((n) => n.id === list.id)!
      expect(gotList.kind).toBe('list')
      expect(gotList.title).toBe('Ship list')
      const items = JSON.parse(gotList.content) as Item[]
      expect(items).toHaveLength(1)
      expect(items[0].t).toBe('first task')
      expect(items[0].d).toBe(0)

      const gotNote = notes.find((n) => n.id === note.id)!
      expect(gotNote.kind).toBe('note')
      expect(gotNote.content).toBe('buy milk')
    } finally {
      close()
    }
  })

  it('list mode: every Enter/line becomes its own tickable item (no merged inline text)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      // Three lines in the composer (what Enter produces in list mode, or a pasted block).
      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', title: 'Day plan', content: 'first task\nsecond task\n  \nthird task' }),
      }))
      expect(res.status).toBe(201)

      const notes = await listNotes({ app, auth })
      const items = JSON.parse(notes[0].content) as Item[]
      expect(items).toHaveLength(3) // blank line dropped
      expect(items.map((i) => i.t)).toEqual(['first task', 'second task', 'third task'])
      for (const item of items) {
        expect(item.d).toBe(0) // every item starts unticked with its own checkbox
        expect(item.t).not.toContain('\n')
      }
    } finally {
      close()
    }
  })

  it('patches content (note), title (list), add item, toggle item — all reflected on GET', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', title: 'Tasks', content: 'first' }),
      }))
      const { id } = (await res.json()) as { id: string }
      const notes0 = await listNotes({ app, auth })
      const items0 = JSON.parse(notes0[0].content) as Item[]
      const itemId = items0[0].id

      // add a second item
      let r = await app.fetch(new Request(`http://local/api/notes/list/${id}`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ text: 'second' }),
      }))
      expect(r.status).toBe(200)

      // toggle the first item done
      r = await app.fetch(new Request(`http://local/api/notes/list/${itemId}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ done: 1 }),
      }))
      expect(r.status).toBe(200)

      // rename the list
      r = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ title: 'Renamed' }),
      }))
      expect(r.status).toBe(200)

      const notes = await listNotes({ app, auth })
      expect(notes[0].title).toBe('Renamed')
      const items = JSON.parse(notes[0].content) as Item[]
      expect(items).toHaveLength(2)
      expect(items.find((i) => i.id === itemId)!.d).toBe(1)
      expect(items.some((i) => i.t === 'second')).toBe(true)
    } finally {
      close()
    }
  })

  it('soft-deletes a note (hidden from GET) and restores it within the window', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'temp' }),
      }))
      const { id } = (await res.json()) as { id: string }

      let r = await app.fetch(new Request(`http://local/api/notes/${id}`, { method: 'DELETE', headers: auth }))
      expect(r.status).toBe(200)
      expect((await r.json()) as { soft?: boolean }).toMatchObject({ soft: true })
      expect(await listNotes({ app, auth })).toHaveLength(0)

      r = await app.fetch(new Request(`http://local/api/notes/${id}/restore`, { method: 'POST', headers: auth }))
      expect(r.status).toBe(200)
      const notes = await listNotes({ app, auth })
      expect(notes).toHaveLength(1)
      expect(notes[0].id).toBe(id)
    } finally {
      close()
    }
  })

  it('isolates users: B cannot list, patch, or delete A notes (rule 1)', async () => {
    const { db, close } = makeTestDb()
    try {
      const a = await makeUser(db)
      const b = await makeUser(db)
      const aC = await makeClient(db, a)
      const bC = await makeClient(db, b)

      const res = await aC.app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: aC.auth,
        body: JSON.stringify({ kind: 'note', content: 'A secret' }),
      }))
      const { id } = (await res.json()) as { id: string }

      // B's list is empty
      expect(await listNotes(bC)).toHaveLength(0)

      // B cannot patch or delete A's note
      let r = await bC.app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: bC.auth,
        body: JSON.stringify({ content: 'hacked' }),
      }))
      expect(r.status).toBe(404)
      r = await bC.app.fetch(new Request(`http://local/api/notes/${id}`, { method: 'DELETE', headers: bC.auth }))
      expect(r.status).toBe(404)

      // A's note is unchanged and intact
      const notes = await listNotes(aC)
      expect(notes).toHaveLength(1)
      expect(notes[0].content).toBe('A secret')
    } finally {
      close()
    }
  })

  it('rejects bad input via Zod (rule 10): wrong kind and oversized content → 400', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      let r = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'todo', content: 'x' }),
      }))
      expect(r.status).toBe(400)

      r = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'x'.repeat(20_001) }),
      }))
      expect(r.status).toBe(400)

      // User request: an empty note (or list) is never created — 400 from the API too.
      r = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: '   ' }),
      }))
      expect(r.status).toBe(400)
      r = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', content: '' }),
      }))
      expect(r.status).toBe(400)
    } finally {
      close()
    }
  })

  it('append splits a newline-joined draft into several items (commit-on-plus flow)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', title: 'Draft list', content: 'first line' }),
      }))
      const { id } = (await res.json()) as { id: string }

      // The + commits several drafted lines at once (joined with newlines).
      const r = await app.fetch(new Request(`http://local/api/notes/list/${id}`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ text: 'two\nthree\n\n  four  ' }),
      }))
      expect(r.status).toBe(200)

      const notes = await listNotes({ app, auth })
      const items = JSON.parse(notes[0].content) as Item[]
      expect(items.map((i) => i.t)).toEqual(['first line', 'two', 'three', 'four'])
      expect(items.every((i) => i.d === 0)).toBe(true)
    } finally {
      close()
    }
  })

  it('keeps the composer in List mode across HX-Request swaps (?mode=list), defaults to Note', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      const res = await app.fetch(new Request('http://local/api/notes?mode=list', {
        method: 'POST',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ kind: 'list', content: 'first task' }),
      }))
      expect(res.status).toBe(201)
      const html = await res.text()
      expect(html).toContain('name="kind" value="list"')
      expect(html).toContain('data-note-mode="list" aria-pressed="true"')

      // a refresh without the param falls back to Note mode (the default shell)
      const plain = await app.fetch(new Request('http://local/api/notes', {
        headers: { ...auth, 'HX-Request': 'true' },
      }))
      expect(await plain.text()).toContain('name="kind" value="note"')
    } finally {
      close()
    }
  })

  it('purges soft-deleted notes older than 7 days, keeps fresh ones', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)

      const create = async (content: string): Promise<string> => {
        const r = await app.fetch(new Request('http://local/api/notes', {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ kind: 'note', content }),
        }))
        const d = (await r.json()) as { id: string }
        return d.id
      }
      const oldId = await create('old')
      const freshId = await create('fresh')

      // soft-delete both, then age the old one past the 7-day window
      await app.fetch(new Request(`http://local/api/notes/${oldId}`, { method: 'DELETE', headers: auth }))
      await app.fetch(new Request(`http://local/api/notes/${freshId}`, { method: 'DELETE', headers: auth }))
      await db.execute('UPDATE quick_notes SET deleted_at = ? WHERE id = ?', [
        new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
        oldId,
      ])

      await scheduledPurge(makeConfig(db))

      const rows = await db.query<{ id: string }>('SELECT id FROM quick_notes')
      const remaining = rows.map((r) => r.id)
      expect(remaining).not.toContain(oldId)
      expect(remaining).toContain(freshId)
    } finally {
      close()
    }
  })
})

describe('quick notes ↔ project attachment (user request)', () => {
  const insertProject = async (db: Db, userId: string, title: string, id = crypto.randomUUID(), status = 'spark') => {
    const now = new Date().toISOString()
    await db.execute(
      "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', ?, 0, '', 0, ?, ?)",
      [id, userId, title, status, now, now],
    )
    return id
  }
  const createNote = async (app: ReturnType<typeof createApp>, auth: Record<string, string>, content: string, extra: Record<string, unknown> = {}) => {
    const res = await app.fetch(new Request('http://local/api/notes', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ kind: 'note', content, ...extra }),
    }))
    expect(res.status).toBe(201)
    return ((await res.json()) as { id: string }).id
  }

  it('create accepts an owned project_id; a foreign project is rejected (rule 1)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const other = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = await insertProject(db, user, 'Idea XX')
      const foreign = await insertProject(db, other, 'Someone else')

      const id = await createNote(app, auth, 'new thought', { project_id: projectId })
      const notes = await listNotes({ app, auth })
      expect(notes[0].id).toBe(id)
      expect(notes[0].project_id).toBe(projectId)

      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'steal', project_id: foreign }),
      }))
      expect(res.status).toBe(400)
      expect(((await res.json()) as { error: string }).error).toBe('project_not_found')
    } finally {
      close()
    }
  })

  it('PATCH attaches, rejects foreign targets, detaches with null', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const other = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = await insertProject(db, user, 'Ship project')
      const foreign = await insertProject(db, other, 'Foreign')
      const id = await createNote(app, auth, 'attach me')

      let r = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ project_id: projectId }),
      }))
      expect(r.status).toBe(200)
      let notes = await listNotes({ app, auth })
      expect(notes[0].project_id).toBe(projectId)

      // cross-user project id → 400 (rule 1: never attach to someone else's project)
      r = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ project_id: foreign }),
      }))
      expect(r.status).toBe(400)

      // untouched other user's note → 404 for this user
      r = await app.fetch(new Request(`http://local/api/notes/${crypto.randomUUID()}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ project_id: projectId }),
      }))
      expect(r.status).toBe(404)

      // detach
      r = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ project_id: null }),
      }))
      expect(r.status).toBe(200)
      notes = await listNotes({ app, auth })
      expect(notes[0].project_id).toBeNull()
    } finally {
      close()
    }
  })

  it('notebook htmx: attach button → chip linking to the project after attach', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = await insertProject(db, user, 'Idea XX')
      const id = await createNote(app, auth, 'follow-up thought')

      let res = await app.fetch(new Request('http://local/api/notes', { headers: { ...auth, 'HX-Request': 'true' } }))
      expect(res.status).toBe(200)
      const before = await res.text()
      expect(before).toContain('attach-btn')
      expect(before).toContain(`/attach-picker?note_id=${id}`)

      res = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ project_id: projectId }),
      }))
      expect(res.status).toBe(200)
      const after = await res.text()
      expect(after).toContain('attach-chip')
      expect(after).toContain('/project.html?id=' + projectId)
      expect(after).toContain('Idea XX')
    } finally {
      close()
    }
  })

  it('attach-picker lists only the user own projects; empty state when there are none', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const other = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await insertProject(db, user, 'Attach target')
      await insertProject(db, other, 'Not yours')
      const id = await createNote(app, auth, 'pick me')

      let res = await app.fetch(new Request(`http://local/api/notes/attach-picker?note_id=${id}`, { headers: auth }))
      expect(res.status).toBe(200)
      const picker = await res.text()
      expect(picker).toContain('Attach to…')
      expect(picker).toContain('Attach target')
      expect(picker).toContain(`hx-patch="/api/notes/${id}"`)
      expect(picker).not.toContain('Not yours')

      // not your note → 404
      res = await app.fetch(new Request(`http://local/api/notes/attach-picker?note_id=${crypto.randomUUID()}`, { headers: auth }))
      expect(res.status).toBe(404)

      // no projects at all → friendly hint
      const emptyUser = await makeUser(db)
      const { app: eApp, auth: eAuth } = await makeClient(db, emptyUser)
      const eNoteId = await createNote(eApp, eAuth, 'lonely')
      res = await eApp.fetch(new Request(`http://local/api/notes/attach-picker?note_id=${eNoteId}`, { headers: eAuth }))
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('No projects to attach to yet')
    } finally {
      close()
    }
  })

  it('project detail shows its related notes; other users notes stay invisible', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const other = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = await insertProject(db, user, 'Idea XX', crypto.randomUUID(), 'developing')
      await createNote(app, auth, 'follow-up thought', { project_id: projectId })

      const otherProject = await insertProject(db, other, 'Other project', crypto.randomUUID(), 'developing')
      const { app: oApp, auth: oAuth } = await makeClient(db, other)
      await createNote(oApp, oAuth, 'secret', { project_id: otherProject })

      const res = await app.fetch(new Request(`http://local/api/projects/${projectId}`, { headers: { ...auth, 'HX-Request': 'true' } }))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('Related notes (1)')
      expect(html).toContain('follow-up thought')
      expect(html).not.toContain('secret')

      const otherHtml = await (await oApp.fetch(new Request(`http://local/api/projects/${otherProject}`, { headers: { ...oAuth, 'HX-Request': 'true' } }))).text()
      expect(otherHtml).toContain('secret')
    } finally {
      close()
    }
  })
})
// S65: the quick-note ARCHIVE — every note ever captured, browsable at last.
// The dashboard widget caps at 20 cards and the JSON list at 100; the archive fragment
// paginates the whole history (offset/limit), centers a page on an optional anchor
// (the palette's beyond-cap deep link), and the notebook gains a "Show all N notes"
// affordance when the total exceeds the rendered list. Rule 1 (user isolation) and
// rule 10 (Zod on the query) are pinned here.
describe('quick-note archive (S65)', () => {
  const insertProject = async (db: Db, userId: string, title: string, id = crypto.randomUUID(), _status = 'spark') => {
    const now = new Date().toISOString()
    await db.execute(
      "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', 'developing', 0, '', 0, ?, ?)",
      [id, userId, title, now, now],
    )
    return id
  }
  const createNoteApi = async (app: ReturnType<typeof createApp>, auth: Record<string, string>, content: string, extra: Record<string, unknown> = {}) => {
    const res = await app.fetch(new Request('http://local/api/notes', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ kind: 'note', content, ...extra }),
    }))
    expect(res.status).toBe(201)
    return ((await res.json()) as { id: string }).id
  }
  const getArchive = async (app: ReturnType<typeof createApp>, auth: Record<string, string>, qs: string) => {
    const res = await app.fetch(new Request(`http://local/api/notes/archive${qs}`, { headers: auth }))
    return { status: res.status, html: await res.text() }
  }

  it('paginates the fragment; the wrapper carries the window attrs; the JSON list carries total', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      for (let i = 0; i < 5; i++) await createNoteApi(app, auth, `archive note ${i}`)

      const page1 = await getArchive(app, auth, '?limit=2&offset=0')
      expect(page1.status).toBe(200)
      expect(page1.html).toContain('data-total="5"')
      expect(page1.html).toContain('data-next-offset="2"')
      expect(page1.html).not.toContain('data-prev-offset="2"') // no prev on the first page (empty attr value)
      expect(page1.html.match(/class="qa-row[ "]/g)).toHaveLength(2)
      // newest first: page 1 carries notes 4 and 3
      expect(page1.html).toContain('archive note 4')
      expect(page1.html).toContain('archive note 3')
      expect(page1.html).not.toContain('archive note 2')

      const page2 = await getArchive(app, auth, '?limit=2&offset=4')
      expect(page2.html).toContain('data-prev-offset="4"')
      expect(page2.html).toContain('data-next-offset=""') // last page: nothing older (attr always present, empty)

      // The plain JSON list now tells the truth about scale (the affordance's N).
      const res = await app.fetch(new Request('http://local/api/notes', { headers: auth }))
      const body = (await res.json()) as { notes: unknown[]; total: number }
      expect(body.total).toBe(5)
    } finally {
      close()
    }
  })

  it('anchors a page centered on the target note and marks it qa-anchored', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const ids: string[] = []
      for (let i = 0; i < 9; i++) ids.push(await createNoteApi(app, auth, `anchor note ${i}`))
      // sort_order is COUNT(*) at creation → note 8 is newest (position 1); note 4 sits at
      // position 5. limit=4 → offset = max(0, 5 − 2) = 3 → page covers positions 4–7
      // (anchor note 5, TARGET, note 3, note 2) with the target second from the top.
      const page = await getArchive(app, auth, `?limit=4&anchor=${ids[4]}`)
      expect(page.status).toBe(200)
      expect(page.html).toContain(`id="an-${ids[4]}"`)
      expect(page.html).toContain('qa-anchored')
      expect(page.html).toContain('anchor note 5')
      expect(page.html).toContain('anchor note 3')
      expect(page.html).not.toContain('anchor note 8') // newest stays behind the "newer" pager
      expect(page.html).toContain('data-prev-offset="3"')
      // One anchored row only — the class never leaks to its neighbors.
      expect(page.html.match(/qa-anchored/g)).toHaveLength(1)
    } finally {
      close()
    }
  })

  it('never renders another user\'s notes; soft-deleted notes drop out of rows AND total', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const other = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const { auth: oAuth } = await makeClient(db, other)
      const keep1 = await createNoteApi(app, auth, 'mine one')
      const keep2 = await createNoteApi(app, auth, 'mine two')
      await createNoteApi(app, auth, 'doomed')
      await createNoteApi(app, oAuth, 'someone else secret')

      let page = await getArchive(app, auth, '')
      expect(page.html).toContain('data-total="3"')
      expect(page.html).not.toContain('someone else secret')

      // Soft-delete the middle note (the archive honors deleted_at, never hard rows).
      await db.execute('UPDATE quick_notes SET deleted_at = ? WHERE user_id = ? AND content = ?', [new Date().toISOString(), user, 'doomed'])
      page = await getArchive(app, auth, '')
      expect(page.html).toContain('data-total="2"')
      expect(page.html).not.toContain('doomed')
      expect(page.html).toContain('mine one')
      expect(page.html).toContain('mine two')
      expect(keep1).toBeTruthy()
      expect(keep2).toBeTruthy()
    } finally {
      close()
    }
  })

  it('rejects hostile queries (Zod bounds: oversized limit, negative offset, non-uuid anchor)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createNoteApi(app, auth, 'one')
      expect((await getArchive(app, auth, '?limit=101')).status).toBe(400)
      expect((await getArchive(app, auth, '?offset=-1')).status).toBe(400)
      expect((await getArchive(app, auth, '?anchor=not-a-uuid')).status).toBe(400)
      // A deleted/foreign anchor is NOT an error — it falls back to the top page.
      expect((await getArchive(app, auth, '?anchor=00000000-0000-4000-8000-000000000000')).status).toBe(200)
    } finally {
      close()
    }
  })

  // S66 jump-to-date: `before` resolves to the newest note at-or-before the timestamp
  // and centers the page on it; rows carry data-ts (the client's date-group headers).
  it('before-jump centers on the newest note at-or-before the date; rows carry data-ts', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const ids: string[] = []
      for (let i = 0; i < 7; i++) ids.push(await createNoteApi(app, auth, `dated note ${i}`))
      // Backdate notes 0–2: 0 → 40 days ago, 1 → 20 days ago, 2 → 2 days ago.
      await db.execute("UPDATE quick_notes SET updated_at = ? WHERE id = ?", [new Date(Date.now() - 40 * 86400_000).toISOString(), ids[0]])
      await db.execute("UPDATE quick_notes SET updated_at = ? WHERE id = ?", [new Date(Date.now() - 20 * 86400_000).toISOString(), ids[1]])
      await db.execute("UPDATE quick_notes SET updated_at = ? WHERE id = ?", [new Date(Date.now() - 2 * 86400_000).toISOString(), ids[2]])

      // Jump to "10 days ago": the newest note ≤ that stamp is the 20-day-old note 1
      // (note 2, 2 days old, is newer than the stamp — excluded). It sits at position 6
      // of 7 (sort_order still follows creation) → limit=4 → offset = 6 − 2 = 4 → the
      // window covers positions 5–7 (notes 2, TARGET 1, 0) — three rows to the end.
      const page = await getArchive(app, auth, `?limit=4&before=${new Date(Date.now() - 10 * 86400_000).toISOString()}`)
      expect(page.status).toBe(200)
      expect(page.html).toContain('data-land="before"')
      expect(page.html).toContain(`id="an-${ids[1]}"`)
      expect(page.html).toContain('qa-anchored')
      expect(page.html).toContain('dated note 1')
      expect(page.html).toContain('dated note 2') // newer context above the target
      expect(page.html).toContain('dated note 0') // older context below the target
      expect(page.html).not.toContain('dated note 6') // the newest stays behind the pager
      // Every row carries its timestamp — the client buckets date-group headers from it.
      expect(page.html.match(/data-ts="\d{4}-\d{2}-\d{2}T/g)).toHaveLength(3)
      const rowTs = new RegExp(`id="an-${ids[1]}"[\\s\\S]{0,200}?data-ts="([^"]+)"`).exec(page.html)
      expect(rowTs).toBeTruthy()
      expect(Math.abs(new Date(rowTs![1]).getTime() - (Date.now() - 20 * 86400_000))).toBeLessThan(60_000)
    } finally {
      close()
    }
  })

  it('before-jump older than everything lands on the OLDEST row and marks the fallback', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const ids: string[] = []
      for (let i = 0; i < 5; i++) ids.push(await createNoteApi(app, auth, `fallback note ${i}`))

      // Nothing is older than 2001 — the fallback anchors the OLDEST note (creation 0).
      const page = await getArchive(app, auth, '?limit=2&before=2001-01-01T00:00:00Z')
      expect(page.status).toBe(200)
      expect(page.html).toContain('data-land="before-fallback"')
      expect(page.html).toContain(`id="an-${ids[0]}"`)
      expect(page.html).toContain('qa-anchored')
      // A future `before` is NOT an error — it resolves to the newest note (offset 0).
      const future = await getArchive(app, auth, '?limit=2&before=2099-01-01T00:00:00Z')
      expect(future.status).toBe(200)
      expect(future.html).toContain('data-land="before"')
      expect(future.html).toContain(`id="an-${ids[4]}"`)
    } finally {
      close()
    }
  })

  it('rejects malformed before values (Zod datetime + year sanity)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createNoteApi(app, auth, 'one')
      expect((await getArchive(app, auth, '?before=not-a-date')).status).toBe(400)
      expect((await getArchive(app, auth, '?before=2026-13-99T99:99:99Z')).status).toBe(400)
      // Offset forms are valid ISO datetimes (zod datetime({offset:true})).
      expect((await getArchive(app, auth, '?before=2026-09-01T10:00:00%2B03:30')).status).toBe(200)
    } finally {
      close()
    }
  })

  it('renders kind icons, done state, and a hidden full markdown render per row', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = await insertProject(db, user, 'Attached project')
      const noteId = await createNoteApi(app, auth, '# Heading\n\nfull body text', { project_id: projectId })
      const listRes = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', title: 'Chores', content: 'wash dishes' }),
      }))
      expect(listRes.status).toBe(201)
      const listId = ((await listRes.json()) as { id: string }).id
      await db.execute('UPDATE quick_notes SET done = 1 WHERE id = ?', [listId])

      const page = await getArchive(app, auth, '')
      // The note row: book icon, hidden render carries the markdown output, project pin.
      expect(page.html).toContain(`id="an-${noteId}"`)
      expect(page.html).toMatch(/qa-render note-render markdown-body" hidden[^>]*><h1[^>]*><span[^>]*>Heading/s)
      expect(page.html).toContain('Attached project')
      // The done list row: check mark + struck excerpt; the hidden render is a read-only
      // ITEM list — the raw items JSON must never reach the reader (S65 fix).
      expect(page.html).toContain(`id="an-${listId}"`)
      expect(page.html).toContain('is-done')
      expect(page.html).toContain('qa-done')
      expect(page.html).toContain('qa-itemlist')
      expect(page.html).not.toContain('{"id"')
    } finally {
      close()
    }
  })
})

// S65: the widget affordance — "Show all N notes" renders only when the true total
// exceeds the rendered list (the button opens the archive dialog client-side).
describe('notebook archive affordance (S65)', () => {
  it('renders "Show all N notes" only when total > rendered; Persian digits in FA', async () => {
    const { notebookHtml } = await import('../routes/quicknotes-helpers')
    const notes = [
      { id: 'a', user_id: 'u', kind: 'note', title: null, content: 'one', color: 'yellow', done: 0, project_id: null, note_date: null, sort_order: 1, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null },
      { id: 'b', user_id: 'u', kind: 'note', title: null, content: 'two', color: 'yellow', done: 0, project_id: null, note_date: null, sort_order: 0, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null },
    ] as never[]
    // 10 stored, 2 rendered → the affordance says what's hiding (EN + FA wording).
    expect(notebookHtml(notes, 'en', 'note', new Map(), false, 10)).toContain('Show all 10 notes')
    expect(notebookHtml(notes, 'fa', 'note', new Map(), false, 12)).toContain('نمایش همهٔ ۱۲ یادداشت')
    // Everything fits → no affordance, no dead button.
    expect(notebookHtml(notes, 'en', 'note', new Map(), false, 2)).not.toContain('Show all')
    expect(notebookHtml(notes, 'en', 'note', new Map(), false, undefined)).not.toContain('Show all')
  })
})

// S180 (owner blocks 1–4): the dashboard compact card — the sticky restore contract.
// The paper carries its color inline (--note-color), the stamp speaks the CREATION
// moment (day + HH:MM, from created_at — the S179 compact card kept only the clock
// from updated_at), the row caps at the 5 most recent, and "View all (N)" shows the
// count only beyond the cap.
describe('dashboard compact sticky (S180)', () => {
  const note = (id: string, sort: number, created: string) =>
    ({ id, user_id: 'u', kind: 'note', title: null, content: `note ${id}`, color: 'yellow', done: 0, project_id: null, note_date: null, sticky: 0, sort_order: sort, created_at: created, updated_at: created, deleted_at: null }) as never

  it('stamps every sticky with the creation day + time and carries the paper color inline', async () => {
    const { notebookHtml } = await import('../routes/quicknotes-helpers')
    const created = '2026-09-28T14:05:00.000Z'
    const html = notebookHtml([note('n1', 9, created)], 'en', 'note', new Map(), true, 1)
    expect(html).toContain('note-card-dash')
    // the paper: the note's own color rides inline (the owner's #FFF59D fallback)
    expect(html).toContain('--note-color:#FFF59D')
    // the stamp: the creation DAY + month + the clock (14:05) — not a bare time
    expect(html).toContain('Monday 28 Sep 14:05')
  })

  it('caps the wrap row at the 5 most recent; "View all (N)" only beyond the cap', async () => {
    const { notebookHtml } = await import('../routes/quicknotes-helpers')
    const day = (i: number) => new Date(Date.UTC(2026, 8, 20 + i, 9, 0)).toISOString()
    const notes = [8, 7, 6, 5, 4, 3, 2, 1].map((i) => note(`n${i}`, i, day(i)))
    const html = notebookHtml(notes, 'en', 'note', new Map(), true, 8)
    // 8 stored, 5 rendered — the newest five (latinRuns wraps the text; pin the
    // card ids), the oldest three dropped from the row.
    const ids = [...html.matchAll(/id="note-(n\d)"/g)].map((m) => m[1])
    expect(ids).toEqual(['n8', 'n7', 'n6', 'n5', 'n4'])
    // the count rides the link (the archive dialog owns the rest)
    expect(html).toContain('View all (8)')
    // WEB-7 (the owner's #7): the archive "View all (N)" button rides the STICKY
    // HEADING'S OWN LINE (.dash-note-headrow: [Sticky notes ... View all]) — the
    // dead foot rung below the cards is gone (the owner's #8, the gap).
    // WEB-11 (#12): "Go to notebook" is RETIRED (the whiteboard page is gone — the
    // canvas owns the boards); the head keeps the ⋯ settings button alone.
    expect(html).not.toContain('Go to notebook')
    expect(html).not.toContain('href="/whiteboard.html"')
    expect(html).toContain('data-nb-settings')
    expect(html).toMatch(/<div class="dash-note-headrow">\s*<h3 class="sticky-notes-title"[^>]*>Sticky notes<\/h3>\s*<button type="button" class="note-view-all small" data-note-archive/)
    expect(html).not.toContain('dash-note-foot')
    // at/below the cap the count hides (the plain form stays); with zero notes
    // the button drops entirely (nothing to page to).
    const five = notebookHtml(notes.slice(0, 5), 'en', 'note', new Map(), true, 5)
    expect(five).toContain('>View all</button>')
    expect(five).not.toContain('View all (')
    const zero = notebookHtml([], 'en', 'note', new Map(), true, 0)
    expect(zero).not.toContain('note-view-all')
  })
})

// M34 (D-177/D-178): THE QUICK-NOTES' EDIT + RECOLOR ROUND (spec §S1, the audit
// docs/audits/2026-12-19-quicknotes-edit-recolor-audit.md). The compact card grows
// the four-dot recolor picker (the delegated fetch shape — data-note-color +
// data-note-id, one app.js handler) + the pencil (the modal editor's own trigger) +
// the data-raw carrier (the archive rows' pattern — the reader's copy source AND
// the modal's content field); the 0040 flag gap closes (the detach + the
// attach-picker's option buttons render face-aware URLs); the modal's list grammar
// round-trips through the real PATCH path with the done state preserved.
describe('dashboard compact sticky edit + recolor (M34)', () => {
  const base = (id: string, created: string, extra: Record<string, unknown> = {}) =>
    ({ id, user_id: 'u', kind: 'note', title: null, content: `body of ${id}`, color: 'pink', done: 0, project_id: null, note_date: null, sticky: 0, sort_order: 9, created_at: created, updated_at: created, deleted_at: null, ...extra }) as never
  const created = '2026-09-28T14:05:00.000Z'

  it('renders the four dots (data-note-color + data-note-id), the active dot, the pencil, and the data-raw carrier — EN + FA', async () => {
    const { notebookHtml } = await import('../routes/quicknotes-helpers')
    // EN: four dots of the NOTE_COLORS family, the note's own color active (pink)
    const html = notebookHtml([base('n1', created)], 'en', 'note', new Map(), true, 1)
    const dots = [...html.matchAll(/class="color-dot dot-(\w+)( active)?"/g)]
    expect(dots.map((m) => m[1])).toEqual(['yellow', 'green', 'pink', 'blue'])
    expect(html).toContain('class="color-dot dot-pink active"')
    // the delegated shape: BOTH attrs on every dot (the compound the app.js handler matches)
    for (const c of ['yellow', 'green', 'pink', 'blue']) {
      expect(html).toContain(`data-note-color="${c}" data-note-id="n1"`)
    }
    expect(html).toContain('aria-label="Note color"')
    expect(html).toContain('aria-label="Blue"')
    // the pencil — the modal editor's own trigger
    expect(html).toContain('class="dash-note-edit"')
    expect(html).toContain('data-note-edit="n1"')
    expect(html).toContain('aria-label="Edit note"')
    // the carrier: the raw markdown verbatim (esc'd attribute text)
    expect(html).toContain('data-raw="body of n1"')
    // FA: the labels are real pairs (the dot names + the pencil)
    const fa = notebookHtml([base('n1', created)], 'fa', 'note', new Map(), true, 1)
    expect(fa).toContain('aria-label="رنگ یادداشت"')
    expect(fa).toContain('aria-label="آبی"')
    expect(fa).toContain('aria-label="ویرایش یادداشت"')
    expect(fa).toContain('data-note-color="yellow" data-note-id="n1"')
  })

  it("a list card's carrier is the reader's copy grammar: the H1 title + the [x]-marked item lines", async () => {
    const { notebookHtml } = await import('../routes/quicknotes-helpers')
    const list = base('l1', created, {
      kind: 'list',
      title: 'Chores',
      content: JSON.stringify([{ id: 'i1', t: 'wash dishes', d: 1 }, { id: 'i2', t: 'dry laundry', d: 0 }]),
    })
    const html = notebookHtml([list], 'en', 'note', new Map(), true, 1)
    expect(html).toContain('data-raw="# Chores\n- [x] wash dishes\n- [ ] dry laundry"')
    // the pencil + the dots ride the list card too (the modal owns list editing)
    expect(html).toContain('data-note-edit="l1"')
    expect(html).toContain('data-note-color="green" data-note-id="l1"')
    // an EMPTY title renders no H1 — the modal's title field opens empty (never a
    // fallback label that a save would write into the stored title)
    const untitled = base('l2', created, { kind: 'list', title: '', content: JSON.stringify([{ id: 'i3', t: 'only item', d: 0 }]) })
    const html2 = notebookHtml([untitled], 'en', 'note', new Map(), true, 1)
    expect(html2).toContain('data-raw="- [ ] only item"')
    expect(html2).not.toContain('data-raw="#')
  })

  it("the 0040 close: the compact face's detach + picker trigger carry the flag; the full face keeps unflagged bytes", async () => {
    const { notebookHtml } = await import('../routes/quicknotes-helpers')
    const titles = new Map([['p1', 'Attached project']])
    const attached = base('n2', created, { project_id: 'p1' })
    // the COMPACT face: the detach's hx-patch + the move-pop's picker trigger flagged
    const dash = notebookHtml([attached], 'en', 'note', titles, true, 1)
    expect(dash).toContain('hx-patch="/api/notes/n2?dashboard=1"')
    expect(dash).toContain('hx-get="/api/notes/attach-picker?note_id=n2&dashboard=1"')
    // the FULL face (the dormant family — no page mounts it, its bytes stay law):
    // the same attached note renders the historical unflagged detach byte-for-byte
    // (the picker GET rides the unattached state's attach button — not rendered here)
    const full = notebookHtml([attached], 'en', 'note', titles, false, 1)
    expect(full).toContain('hx-patch="/api/notes/n2"')
    expect(full).not.toContain('?dashboard=1')
    expect(full).not.toContain('data-raw=') // the carrier is the compact card's own
    // the full face's UNATTACHED attach button keeps the historical picker GET
    const unattached = base('n3', created)
    const full2 = notebookHtml([unattached], 'en', 'note', new Map(), false, 1)
    expect(full2).toContain('hx-get="/api/notes/attach-picker?note_id=n3"')
    expect(full2).not.toContain('&dashboard=1')
  })

  it('the attach-picker renders face-aware URLs when flagged; unflagged stays byte-identical', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await db.execute(
        "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at) VALUES ('p1', ?, 'Target', '', 'personal', 'spark', 0, '', 0, ?, ?)",
        [user, created, created],
      )
      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'attach me' }),
      }))
      const id = ((await res.json()) as { id: string }).id

      // unflagged: the historical URLs, byte-for-byte
      const plain = await (await app.fetch(new Request(`http://local/api/notes/attach-picker?note_id=${id}`, { headers: auth }))).text()
      expect(plain).toContain(`hx-patch="/api/notes/${id}" hx-vals='{"project_id":"p1"}'`)
      expect(plain).toContain(`hx-get="/api/notes/attach?note_id=${id}"`)
      expect(plain).not.toContain('dashboard=1')

      // flagged (the compact card's own trigger): every URL echoes the face
      const flagged = await (await app.fetch(new Request(`http://local/api/notes/attach-picker?note_id=${id}&dashboard=1`, { headers: auth }))).text()
      expect(flagged).toContain(`hx-patch="/api/notes/${id}?dashboard=1" hx-vals='{"project_id":"p1"}'`)
      expect(flagged).toContain(`hx-get="/api/notes/attach?note_id=${id}&dashboard=1"`)
    } finally {
      close()
    }
  })

  it('the attach fragment is face-aware: a flagged cancel renders the flagged detach', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = crypto.randomUUID() // a real uuid — the create schema validates it
      await db.execute(
        'INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at) VALUES (?, ?, ?, \'\', \'personal\', \'spark\', 0, \'\', 0, ?, ?)',
        [projectId, user, 'Target', created, created],
      )
      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'attach me', project_id: projectId }),
      }))
      const id = ((await res.json()) as { id: string }).id
      expect(id).toBeTruthy()

      const flagged = await (await app.fetch(new Request(`http://local/api/notes/attach?note_id=${id}&dashboard=1`, { headers: auth }))).text()
      expect(flagged).toContain(`hx-patch="/api/notes/${id}?dashboard=1"`)
      const plain = await (await app.fetch(new Request(`http://local/api/notes/attach?note_id=${id}`, { headers: auth }))).text()
      expect(plain).toContain(`hx-patch="/api/notes/${id}"`)
      expect(plain).not.toContain('dashboard=1')
    } finally {
      close()
    }
  })

  it('the detach rides the htmx form bridge: a form-encoded project_id=null (or empty) detaches cleanly', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projectId = crypto.randomUUID()
      await db.execute(
        'INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, created_at, updated_at) VALUES (?, ?, ?, \'\', \'personal\', \'spark\', 0, \'\', 0, ?, ?)',
        [projectId, user, 'Target', created, created],
      )
      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'detach me', project_id: projectId }),
      }))
      const id = ((await res.json()) as { id: string }).id

      // htmx hx-vals form-encodes {"project_id":null} as the LITERAL STRING 'null' —
      // the M34 live probe's find (the detach arm 400'd through this bridge since the
      // attach feature shipped). The schema preprocess bridges it to real null; the
      // empty-string arm rides the same bridge; the JSON real-null path is untouched.
      const form = new URLSearchParams()
      form.set('project_id', 'null')
      const r1 = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      }))
      expect(r1.status).toBe(200)
      const detached = (await listNotes({ app, auth })).find((n) => n.id === id)!
      expect(detached.project_id).toBeNull()

      // re-attach, then detach through the empty-string arm
      const attach = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ project_id: projectId }),
      }))
      expect(attach.status).toBe(200)
      const form2 = new URLSearchParams()
      form2.set('project_id', '')
      const r2 = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form2.toString(),
      }))
      expect(r2.status).toBe(200)
      const detached2 = (await listNotes({ app, auth })).find((n) => n.id === id)!
      expect(detached2.project_id).toBeNull()
    } finally {
      close()
    }
  })

  it("the PATCH answer keeps the compact face under ?dashboard=1 (the two-faces law the recolor rides)", async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'note', content: 'color me' }),
      }))
      const id = ((await res.json()) as { id: string }).id

      // the recolor PATCH (the dots' own request): flagged + htmx → the COMPACT widget
      const patched = await app.fetch(new Request(`http://local/api/notes/${id}?dashboard=1`, {
        method: 'PATCH',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ color: 'blue' }),
      }))
      expect(patched.status).toBe(200)
      const html = await patched.text()
      expect(html).toContain('notebook-dash-wrap')
      expect(html).toContain('--note-color:#BFDBFE') // the recolor persisted in the re-render
      expect(html).toContain('class="color-dot dot-blue active"')
      expect(html).not.toContain('note-view-seg') // the full notebook's view controls never render

      // unflagged htmx → the FULL notebook (the historical behavior, unchanged)
      const full = await app.fetch(new Request(`http://local/api/notes/${id}`, {
        method: 'PATCH',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ color: 'blue' }),
      }))
      const fullHtml = await full.text()
      expect(fullHtml).not.toContain('notebook-dash-wrap')
    } finally {
      close()
    }
  })

  it("the list grammar round-trips: the carrier lines rebuild the items (done preserved) through the real PATCH", async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      // a stored list with a done item + an open one
      const res = await app.fetch(new Request('http://local/api/notes', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ kind: 'list', title: 'Chores', content: 'wash dishes\ndry laundry' }),
      }))
      const listId = ((await res.json()) as { id: string }).id
      const listed = (await listNotes({ app, auth })).find((n) => n.id === listId)!
      const items = JSON.parse(listed.content) as Item[]
      await app.fetch(new Request(`http://local/api/notes/list/${items[0].id}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ done: 1 }),
      }))

      // the compact widget renders the carrier: "# Chores\n- [x] wash dishes\n- [ ] dry laundry"
      const widget = await app.fetch(new Request('http://local/api/notes?dashboard=1', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await widget.text()
      const m = html.match(/data-raw="([^"]*)"/)
      expect(m).toBeTruthy()
      const carrier = (m![1] as string)
      expect(carrier).toContain('# Chores')
      expect(carrier).toContain('- [x] wash dishes')
      expect(carrier).toContain('- [ ] dry laundry')

      // the MODAL's grammar (app.js's own rule, mirrored here as the contract pin):
      // parse the carrier the way openNoteEditor does (H1 → title, lines → content),
      // then rebuild the items the way the save does — done state from the markers,
      // fresh ids for every line, bare lines become open items, blank lines drop.
      const lines = carrier.split('\n')
      const titleLine = lines[0].match(/^# (.*)$/)
      const title = titleLine ? titleLine[1] : ''
      const contentLines = titleLine ? lines.slice(1).join('\n') : carrier
      const rebuilt: Item[] = []
      for (const line of contentLines.split(/\r?\n+/)) {
        const txt = line.trim()
        if (!txt) continue
        const marker = txt.match(/^[-*]?\s*\[([ xX])\]\s*(.*)$/)
        if (marker) rebuilt.push({ id: crypto.randomUUID(), t: marker[2].trim().slice(0, 300), d: marker[1].toLowerCase() === 'x' ? 1 : 0 })
        else rebuilt.push({ id: crypto.randomUUID(), t: txt.slice(0, 300), d: 0 })
      }
      expect(title).toBe('Chores')
      expect(rebuilt.map((i) => i.t)).toEqual(['wash dishes', 'dry laundry'])
      expect(rebuilt.map((i) => i.d)).toEqual([1, 0]) // THE done-state preservation

      // the save's PATCH (the items JSON as the content string) stores verbatim; the
      // GET re-renders the same items — the round-trip survives the real server.
      const edited = [...rebuilt, { id: crypto.randomUUID(), t: 'fold towels', d: 0 }]
      const patch = await app.fetch(new Request(`http://local/api/notes/${listId}?dashboard=1`, {
        method: 'PATCH',
        headers: { ...auth, 'HX-Request': 'true' },
        body: JSON.stringify({ title, content: JSON.stringify(edited) }),
      }))
      expect(patch.status).toBe(200)
      const after = (await listNotes({ app, auth })).find((n) => n.id === listId)!
      const afterItems = JSON.parse(after.content) as Item[]
      expect(afterItems.map((i) => i.t)).toEqual(['wash dishes', 'dry laundry', 'fold towels'])
      expect(afterItems.map((i) => i.d)).toEqual([1, 0, 0])
      expect(after.title).toBe('Chores')
    } finally {
      close()
    }
  })
})
