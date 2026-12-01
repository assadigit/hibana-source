// src/tests/mcp-user-actions.test.ts — MCP v2 Phase 3 (HIBANA-MCP-TOKENS-SPEC.md
// §15 "user-action rows (V10)"): the RECON §12.4 inventory — every mutating web
// route of the six areas journals ONE actor_type='user' row after success, born
// not_undoable (T7), attributed "You (web)" / "You (desktop)" per the §12.2
// signals, with failures swallowed (a broken journal never breaks the route)
// and zero response-shape change.
//
// Drives the REAL app over the wire (cookie-authed h.app.request) — the
// mcp-admin.test.ts harness pattern. Failures (404/400) journal nothing.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  close(): void
}

function makeHarness(): Harness {
  const t = makeTestDb()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return { db: t.db, app, close: t.close }
}

type Headers = Record<string, string>

async function authed(db: Db, userId: string, extra: Headers = {}): Promise<Headers> {
  const token = await createSession(db, userId)
  return { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN, ...extra }
}

interface ActionRow {
  id: string
  actor_type: string
  actor_label: string
  grant_id: string | null
  grant_name: string | null
  tool: string
  kind: string
  area: string
  target_type: string
  target_id: string | null
  project_id: string | null
  before_json: string | null
  after_json: string | null
  undo_state: string
  summary: string
  created_at: string
}

async function journalOf(db: Db, userId: string): Promise<ActionRow[]> {
  return db.query<ActionRow>('SELECT * FROM mcp_actions WHERE user_id = ? ORDER BY created_at DESC', [userId])
}

/** Order-insensitive kind comparison: journal rows written in one test beat can
 *  share a created_at millisecond, so DESC ties have no stable order — the kinds
 *  themselves are the pin, not the interleaving (the timeline's order is the
 *  admin-API test's own lane, with explicitly-stamped rows). */
const kindsOf = (rows: ActionRow[]): string[] => rows.map((r) => r.kind).sort()

async function seedProject(db: Db, userId: string, status = 'developing'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'Seed', '', 'personal', ?, 0, '', ?, ?)",
    [id, userId, status, now, now],
  )
  return id
}

async function seedTask(db: Db, projectId: string, title: string, status = 'in_progress'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 3, ?, ?)',
    [id, projectId, title, status, 'high', now, now],
  )
  return id
}

const json = (body: unknown) => JSON.stringify(body)

describe('MCP v2 Phase 3: user-action rows — projects + ideas (§12.4)', () => {
  it('POST /api/projects journals a create row per area: project vs spark', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const p = await h.app.request(`${ORIGIN}/api/projects`, { method: 'POST', headers: h1, body: json({ title: 'Web project', type: 'personal', status: 'queued' }) })
      expect(p.status).toBe(201)
      const s = await h.app.request(`${ORIGIN}/api/projects`, { method: 'POST', headers: h1, body: json({ title: 'Web spark', type: 'personal', status: 'spark' }) })
      expect(s.status).toBe(201)

      const rows = await journalOf(h.db, u)
      expect(rows.map((r) => r.area).sort()).toEqual(['ideas', 'projects'])
      expect(rows.every((r) => r.actor_type === 'user' && r.actor_label === 'You (web)')).toBe(true)
      expect(rows.every((r) => r.kind === 'create' && r.undo_state === 'not_undoable')).toBe(true)
      expect(rows.every((r) => r.grant_id === null && r.grant_name === null)).toBe(true)
      const spark = rows.find((r) => r.area === 'ideas')!
      expect(spark.tool).toBe('POST /api/projects')
      expect(spark.target_type).toBe('idea')
      expect(JSON.parse(spark.after_json!).status).toBe('spark')
      const project = rows.find((r) => r.area === 'projects')!
      expect(project.target_type).toBe('project')
      expect(project.project_id).toBe(JSON.parse(project.after_json!).id ?? project.target_id)
    } finally {
      h.close()
    }
  })

  it('the duplicate offline-replay answer journals nothing (no mutation happened)', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const id = crypto.randomUUID()
      const body = json({ id, title: 'Once', type: 'personal', status: 'spark' })
      await h.app.request(`${ORIGIN}/api/projects`, { method: 'POST', headers: h1, body })
      await h.app.request(`${ORIGIN}/api/projects`, { method: 'POST', headers: h1, body })
      const rows = await journalOf(h.db, u)
      expect(rows).toHaveLength(1) // the second landing was a duplicate — not a mutation
    } finally {
      h.close()
    }
  })

  it('reorder/PATCH/DELETE/restore/note each journal their own kind, with before/after', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const p = await seedProject(h.db, u)
      // reorder → move
      await h.app.request(`${ORIGIN}/api/projects/reorder`, { method: 'POST', headers: h1, body: json({ status: 'developing', ids: [p] }) })
      // PATCH → update (the changed fields' old+new values)
      await h.app.request(`${ORIGIN}/api/projects/${p}`, { method: 'PATCH', headers: h1, body: json({ title: 'Renamed' }) })
      // note → update
      await h.app.request(`${ORIGIN}/api/projects/${p}/note`, { method: 'POST', headers: h1, body: json({ note: 'where I left off' }) })
      // DELETE → soft_delete
      await h.app.request(`${ORIGIN}/api/projects/${p}`, { method: 'DELETE', headers: h1 })
      // restore → update
      await h.app.request(`${ORIGIN}/api/projects/${p}/restore`, { method: 'POST', headers: h1 })

      const rows = await journalOf(h.db, u)
      expect(kindsOf(rows)).toEqual(['move', 'soft_delete', 'update', 'update', 'update'])
      const patch = rows.find((r) => r.tool === 'PATCH /api/projects/:id')!
      expect(JSON.parse(patch.before_json!).title).toBe('Seed')
      expect(JSON.parse(patch.after_json!).title).toBe('Renamed')
      const note = rows.find((r) => r.tool === 'POST /api/projects/:id/note')!
      expect(JSON.parse(note.after_json!).latest_note).toBe('where I left off')
      const del = rows.find((r) => r.kind === 'soft_delete')!
      expect(JSON.parse(del.after_json!).deleted_at).toBeTruthy()
      expect(rows.every((r) => r.area === 'projects' && r.target_type === 'project')).toBe(true)
    } finally {
      h.close()
    }
  })

  it('the force-delete of a spark journals hard_delete with the FULL row snapshot', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const p = await seedProject(h.db, u, 'spark')
      const res = await h.app.request(`${ORIGIN}/api/projects/${p}?force=1`, { method: 'DELETE', headers: h1 })
      expect(res.status).toBe(200)
      const rows = await journalOf(h.db, u)
      expect(rows).toHaveLength(1)
      expect(rows[0].kind).toBe('hard_delete')
      expect(rows[0].area).toBe('ideas')
      expect(rows[0].target_type).toBe('idea')
      const snap = JSON.parse(rows[0].after_json!) as Record<string, unknown>
      expect(snap.id).toBe(p)
      expect(snap.title).toBe('Seed')
      expect(snap.status).toBe('spark')
    } finally {
      h.close()
    }
  })

  it('revive/archive/unarchive journal status_change; a 404 path journals nothing', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const p = await seedProject(h.db, u)
      await h.app.request(`${ORIGIN}/api/projects/${p}/archive`, { method: 'POST', headers: h1 })
      await h.app.request(`${ORIGIN}/api/projects/${p}/unarchive`, { method: 'POST', headers: h1 })
      await h.app.request(`${ORIGIN}/api/projects/${p}/restore`, { method: 'POST', headers: h1 }) // not in trash → 404

      const rows = await journalOf(h.db, u)
      expect(kindsOf(rows)).toEqual(['status_change', 'status_change'])
      const archive = rows.find((r) => r.tool.includes('/archive') && !r.tool.includes('/unarchive'))!
      expect(JSON.parse(archive.after_json!).archived_state).toBe('offline')
      const unarchive = rows.find((r) => r.tool.includes('/unarchive'))!
      expect(JSON.parse(unarchive.after_json!).archived_state).toBe('online')
    } finally {
      h.close()
    }
  })

  it('spark folder create/rename/delete + banner removal journal as ideas-area folder updates', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const created = await h.app.request(`${ORIGIN}/api/projects/sparks/folders`, { method: 'POST', headers: h1, body: json({ name: 'Inbox' }) })
      const { folder } = (await created.json()) as { folder: { id: string } }
      await h.app.request(`${ORIGIN}/api/projects/sparks/folders/${folder.id}`, { method: 'PATCH', headers: h1, body: json({ name: 'Triaged' }) })
      await h.app.request(`${ORIGIN}/api/projects/sparks/folders/${folder.id}/banner`, { method: 'DELETE', headers: h1 })
      await h.app.request(`${ORIGIN}/api/projects/sparks/folders/${folder.id}`, { method: 'DELETE', headers: h1 })

      const rows = await journalOf(h.db, u)
      expect(rows).toHaveLength(4)
      expect(rows.every((r) => r.kind === 'update' && r.area === 'ideas' && r.target_type === 'folder')).toBe(true)
      expect(rows.map((r) => r.tool).sort()).toEqual([
        'DELETE /api/projects/sparks/folders/:id', 'PATCH /api/projects/sparks/folders/:id',
        'POST /api/projects/sparks/folders', 'DELETE /api/projects/sparks/folders/:id/banner',
      ].sort())
      expect(rows.find((r) => r.tool === 'DELETE /api/projects/sparks/folders/:id')!.summary).toContain('Triaged')
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: user-action rows — devboard tasks (§12.4)', () => {
  it('create/reorder/PATCH/tags/deps journal; DELETE journals hard_delete with the full snapshot', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const p = await seedProject(h.db, u)
      const created = await h.app.request(`${ORIGIN}/api/projects/${p}/devtasks`, { method: 'POST', headers: h1, body: json({ title: 'Fix login' }) })
      const { id: taskId } = (await created.json()) as { id: string }
      await h.app.request(`${ORIGIN}/api/projects/${p}/devtasks/reorder`, { method: 'POST', headers: h1, body: json({ ids: [taskId] }) })
      await h.app.request(`${ORIGIN}/api/devtasks/${taskId}`, { method: 'PATCH', headers: h1, body: json({ title: 'Fix login fast' }) })
      await h.app.request(`${ORIGIN}/api/devtasks/${taskId}/tags`, { method: 'POST', headers: h1, body: json({ name: 'ui' }) })
      await h.app.request(`${ORIGIN}/api/devtasks/${taskId}`, { method: 'DELETE', headers: h1 })

      const rows = await journalOf(h.db, u)
      expect(kindsOf(rows)).toEqual(['create', 'hard_delete', 'move', 'update', 'update'])
      expect(rows.every((r) => r.area === 'tasks' && r.target_type === 'task' && r.project_id === p)).toBe(true)
      const del = rows.find((r) => r.kind === 'hard_delete')!
      expect(del.tool).toBe('DELETE /api/devtasks/:id')
      expect(JSON.parse(del.after_json!).title).toBe('Fix login fast')
      expect(rows.find((r) => r.kind === 'move')!.target_id).toBeNull() // the bulk reorder names no single card
    } finally {
      h.close()
    }
  })

  it('archive-done and clear-done journal one update row each with the sweep counts', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const p = await seedProject(h.db, u)
      await seedTask(h.db, p, 'Done one', 'done')
      await seedTask(h.db, p, 'Done two', 'done')
      const archived = await h.app.request(`${ORIGIN}/api/projects/${p}/devtasks/archive-done`, { method: 'POST', headers: h1 })
      expect(((await archived.json()) as { archived: number }).archived).toBe(2)
      await seedTask(h.db, p, 'Done three', 'done')
      const cleared = await h.app.request(`${ORIGIN}/api/projects/${p}/devtasks/clear-done`, { method: 'POST', headers: h1 })
      expect(((await cleared.json()) as { deleted: number }).deleted).toBe(1)

      const rows = await journalOf(h.db, u)
      expect(rows).toHaveLength(2)
      expect(rows.every((r) => r.kind === 'update' && r.area === 'tasks')).toBe(true)
      expect(rows.find((r) => r.tool.includes('archive-done'))!.summary).toContain('2')
      expect(rows.find((r) => r.tool.includes('clear-done'))!.summary).toContain('1')
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: user-action rows — sadhana todo (§12.4)', () => {
  it('create/complete/move/soft-delete/hard-delete/restore each journal their kind', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const created = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h1, body: json({ quadrant: 1, title: 'Stretch' }) })
      const { id } = (await created.json()) as { id: string }
      await h.app.request(`${ORIGIN}/api/sadhana/tasks/${id}/complete`, { method: 'POST', headers: h1 })
      await h.app.request(`${ORIGIN}/api/sadhana/tasks/${id}`, { method: 'DELETE', headers: h1 })
      await h.app.request(`${ORIGIN}/api/sadhana/tasks/${id}/restore`, { method: 'POST', headers: h1 })
      await h.app.request(`${ORIGIN}/api/sadhana/tasks/${id}/move`, { method: 'POST', headers: h1, body: json({ quadrant: 2 }) })
      await h.app.request(`${ORIGIN}/api/sadhana/tasks/${id}/hard`, { method: 'DELETE', headers: h1 })

      const rows = await journalOf(h.db, u)
      expect(kindsOf(rows)).toEqual(['create', 'hard_delete', 'move', 'soft_delete', 'update', 'update'])
      expect(rows.every((r) => r.area === 'todo' && r.target_type === 'todo')).toBe(true)
      const hard = rows.find((r) => r.kind === 'hard_delete')!
      expect(JSON.parse(hard.after_json!).title).toBe('Stretch')
      const complete = rows.find((r) => r.tool.includes('/complete'))!
      expect(JSON.parse(complete.after_json!).done).toBe(1)
      const move = rows.find((r) => r.kind === 'move')!
      expect(JSON.parse(move.before_json!).quadrant).toBe(1)
      expect(JSON.parse(move.after_json!).quadrant).toBe(2)
    } finally {
      h.close()
    }
  })

  it('the recurring completion-log clear journals an update with the removed count', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const created = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h1, body: json({ quadrant: 1, title: 'Water plants', recurring: true, recur_type: 'daily' }) })
      const { id } = (await created.json()) as { id: string }
      const cleared = await h.app.request(`${ORIGIN}/api/sadhana/recur-history/${id}`, { method: 'DELETE', headers: h1 })
      expect(cleared.status).toBe(200)
      const row = (await journalOf(h.db, u))[0]
      expect(row.kind).toBe('update')
      expect(row.summary).toContain('Water plants')
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: user-action rows — vault notes + folders (§12.4)', () => {
  it('create/edit/duplicate/soft-delete/restore/purge journal; purge carries the full snapshot', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const created = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 'Spec', content: 'body' }) })
      const { note } = (await created.json()) as { note: { id: string } }
      const id = note.id
      await h.app.request(`${ORIGIN}/api/vault/notes/${id}`, { method: 'PATCH', headers: h1, body: json({ title: 'Spec v2' }) })
      await h.app.request(`${ORIGIN}/api/vault/notes/${id}/duplicate`, { method: 'POST', headers: h1 })
      await h.app.request(`${ORIGIN}/api/vault/notes/${id}`, { method: 'DELETE', headers: h1 })
      await h.app.request(`${ORIGIN}/api/vault/notes/${id}/purge`, { method: 'POST', headers: h1 })

      const rows = await journalOf(h.db, u)
      expect(kindsOf(rows)).toEqual(['create', 'create', 'hard_delete', 'soft_delete', 'update'])
      expect(rows.every((r) => r.area === 'notes' && r.target_type === 'note')).toBe(true)
      const purge = rows.find((r) => r.kind === 'hard_delete')!
      expect(purge.tool).toBe('POST /api/vault/notes/:id/purge')
      expect(JSON.parse(purge.after_json!).content).toBe('body')
      const dup = rows.find((r) => r.tool.includes('/duplicate'))!
      expect(dup.kind).toBe('create')
      expect(dup.target_id).not.toBe(id) // the copy is its own row
    } finally {
      h.close()
    }
  })

  it('the notes reorder journals a move; folders create/rename/delete journal as notes-area folder updates', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const a = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 'A', content: 'x' }) })
      const b = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 'B', content: 'y' }) })
      const ia = ((await a.json()) as { note: { id: string } }).note.id
      const ib = ((await b.json()) as { note: { id: string } }).note.id
      const reorder = await h.app.request(`${ORIGIN}/api/vault/notes/reorder`, { method: 'POST', headers: h1, body: json({ ids: [ib, ia] }) })
      expect(reorder.status).toBe(200)

      const f = await h.app.request(`${ORIGIN}/api/vault/folders`, { method: 'POST', headers: h1, body: json({ name: 'Docs' }) })
      const { folder } = (await f.json()) as { folder: { id: string } }
      await h.app.request(`${ORIGIN}/api/vault/folders/${folder.id}`, { method: 'PATCH', headers: h1, body: json({ name: 'Docs 2' }) })
      await h.app.request(`${ORIGIN}/api/vault/folders/${folder.id}`, { method: 'DELETE', headers: h1 })

      const rows = await journalOf(h.db, u)
      const reorderRow = rows.find((r) => r.tool === 'POST /api/vault/notes/reorder')!
      expect(reorderRow.kind).toBe('move')
      expect(reorderRow.target_id).toBeNull()
      const folderRows = rows.filter((r) => r.target_type === 'folder')
      expect(folderRows.map((r) => r.tool)).toEqual(['DELETE /api/vault/folders/:id', 'PATCH /api/vault/folders/:id', 'POST /api/vault/folders'])
      expect(folderRows.every((r) => r.kind === 'update' && r.area === 'notes')).toBe(true)
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: user-action rows — sticky quicknotes (§12.4)', () => {
  it('note capture/list capture/edit/delete/restore + list items each journal their kind', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const note = await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h1, body: json({ kind: 'note', content: 'capture me' }) })
      const nid = ((await note.json()) as { id: string }).id
      const list = await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h1, body: json({ kind: 'list', content: 'one\ntwo' }) })
      const lid = ((await list.json()) as { id: string }).id
      await h.app.request(`${ORIGIN}/api/notes/${nid}`, { method: 'PATCH', headers: h1, body: json({ title: 'titled' }) })
      const items = (await (await h.app.request(`${ORIGIN}/api/notes`, { headers: h1 })).json()) as { notes: { id: string; content: string }[] }
      const parsed = JSON.parse(items.notes.find((n) => n.id === lid)!.content) as { id: string; t: string; d: number }[]
      await h.app.request(`${ORIGIN}/api/notes/list/${lid}`, { method: 'POST', headers: h1, body: json({ text: 'three' }) })
      await h.app.request(`${ORIGIN}/api/notes/list/${parsed[0].id}`, { method: 'PATCH', headers: h1, body: json({ done: 1 }) })
      await h.app.request(`${ORIGIN}/api/notes/list/${parsed[0].id}`, { method: 'DELETE', headers: h1 })
      await h.app.request(`${ORIGIN}/api/notes/${nid}`, { method: 'DELETE', headers: h1 })
      await h.app.request(`${ORIGIN}/api/notes/${nid}/restore`, { method: 'POST', headers: h1 })
      await h.app.request(`${ORIGIN}/api/notes/reorder`, { method: 'POST', headers: h1, body: json({ ids: [nid, lid] }) })

      const rows = await journalOf(h.db, u)
      expect(kindsOf(rows)).toEqual(['create', 'create', 'create', 'move', 'soft_delete', 'update', 'update', 'update', 'update'])
      expect(rows.every((r) => r.area === 'sticky' && r.target_type === 'sticky')).toBe(true)
      const toggle = rows.find((r) => r.tool === 'PATCH /api/notes/list/:itemId')!
      expect(toggle.summary).toContain('checked off')
      expect(toggle.summary).toContain(parsed[0].t)
      const remove = rows.find((r) => r.tool === 'DELETE /api/notes/list/:itemId')!
      expect(remove.summary).toContain(parsed[0].t)
    } finally {
      h.close()
    }
  })

  it('move-to-idea journals a sticky move row (the capture found its home)', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const note = await h.app.request(`${ORIGIN}/api/notes`, { method: 'POST', headers: h1, body: json({ kind: 'note', content: 'promote me' }) })
      const nid = ((await note.json()) as { id: string }).id
      const res = await h.app.request(`${ORIGIN}/api/notes/${nid}/move`, { method: 'POST', headers: h1, body: json({ target: 'idea' }) })
      expect(res.status).toBe(200)
      const row = (await journalOf(h.db, u)).find((r) => r.tool === 'POST /api/notes/:id/move')!
      expect(row.kind).toBe('move')
      expect(row.area).toBe('sticky')
      expect(row.summary).toContain('Ideas')
      // the spark the move created was NOT double-journaled as a project create —
      // the §12.4 inventory gives the move ONE row (the sticky's own move).
      expect((await journalOf(h.db, u)).filter((r) => r.area === 'ideas')).toHaveLength(0)
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: attribution, failure-swallowing, and zero response change', () => {
  it('the §12.2 signals: X-Hibana-Client header and the Go-http-client UA both attribute "You (desktop)"', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const web = await authed(h.db, u)
      const header = await authed(h.db, u, { 'X-Hibana-Client': 'desktop' })
      const ua = await authed(h.db, u, { 'User-Agent': 'Go-http-client/1.1' })
      await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: web, body: json({ title: 'w', content: 'w' }) })
      await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: header, body: json({ title: 'd1', content: 'd' }) })
      await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: ua, body: json({ title: 'd2', content: 'd' }) })

      const rows = await journalOf(h.db, u)
      expect(rows.find((r) => r.actor_label === 'You (web)')!.actor_type).toBe('user')
      expect(rows.filter((r) => r.actor_label === 'You (desktop)')).toHaveLength(2)
    } finally {
      h.close()
    }
  })

  it('a BROKEN journal never breaks the route: with mcp_actions dropped, mutations still answer their exact shapes', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      await h.db.execute('DROP TABLE mcp_actions')
      const note = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 'x', content: 'y' }) })
      expect(note.status).toBe(201)
      expect(Object.keys((await note.json()) as Record<string, unknown>)).toContain('note')
      const del = await h.app.request(`${ORIGIN}/api/sadhana/tasks/x`, { method: 'DELETE', headers: h1 })
      expect(del.status).toBe(404) // the failure path answers exactly as before
    } finally {
      h.close()
    }
  })

  it('failed mutations (400/404/409) journal nothing; an empty PATCH journals nothing', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      await h.app.request(`${ORIGIN}/api/projects/not-a-real-id`, { method: 'PATCH', headers: h1, body: json({ title: 'nope' }) })
      await h.app.request(`${ORIGIN}/api/projects`, { method: 'POST', headers: h1, body: json({ title: '' }) }) // invalid (schema)
      const p = await seedProject(h.db, u)
      await h.app.request(`${ORIGIN}/api/vault/notes/${crypto.randomUUID()}`, { method: 'PATCH', headers: h1, body: json({ title: 'ghost' }) })
      await h.app.request(`${ORIGIN}/api/vault/folders`, { method: 'POST', headers: h1, body: json({ name: '' }) }) // invalid name
      // an empty vault PATCH writes nothing — nothing to journal
      const created = await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 't', content: 'c' }) })
      const nid = ((await created.json()) as { note: { id: string } }).note.id
      await h.app.request(`${ORIGIN}/api/vault/notes/${nid}`, { method: 'PATCH', headers: h1, body: json({}) })
      expect((await journalOf(h.db, u)).map((r) => r.tool)).toEqual(['POST /api/vault/notes']) // only the create
      void p
    } finally {
      h.close()
    }
  })
})
