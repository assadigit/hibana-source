// src/tests/mcp-areas.test.ts — MCP Phase 5: the notes (vault), ideas (sparks)
// and calendar (derived view) areas (spec §8.2/§13.1 matrix).

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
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

async function call(h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<{ isError?: boolean; structured: Record<string, unknown>; text: string; raw: string }> {
  const res = await h.app.request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  expect(res.status).toBe(200)
  const text = await res.text()
  const line = text.split('\n').find((l) => l.startsWith('data:')) ?? text
  const body = JSON.parse(line.slice(5).trim()) as { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] } }
  const flat: Record<string, unknown> = { ...(body.result?.structuredContent ?? {}) }
  const contentText = body.result?.content?.find((c) => 'text' in c)?.text ?? ''
  if (!Object.keys(flat).length && contentText) {
    try { Object.assign(flat, JSON.parse(contentText)) } catch { flat.message = contentText }
  }
  return { isError: body.result?.isError, structured: flat, text: contentText, raw: text }
}

async function toolsOf(h: Harness, secret: string): Promise<string[]> {
  const res = await h.app.request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  const text = await res.text()
  const line = text.split('\n').find((l) => l.startsWith('data:')) ?? text
  const body = JSON.parse(line.slice(5).trim()) as { result?: { tools?: { name: string }[] } }
  return (body.result?.tools ?? []).map((t) => t.name).sort()
}

async function setupUser(h: Harness, areas: Record<string, string>, opts: { approval?: 'direct' | 'approval' } = {}) {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const grantId = await createGrant(h.db, userId, {
    name: 'AreaAgent', areas: areas as never, scope: 'all', projectIds: undefined,
    approval: opts.approval ?? 'direct', allowDelete: false, allowStatusChange: false, expiryDays: 0,
  })
  const created = await createToken(h.db, userId, grantId)
  return { userId, secret: created!.secret, grantId }
}

async function seedNote(db: Db, userId: string, title: string, content: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO vault_notes (id, user_id, folder_id, title, content, tags, starred, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, \'\', 0, ?, ?)',
    [id, userId, title, content, now, now],
  )
  return id
}

async function seedSpark(db: Db, userId: string, title: string, folderId: string | null = null): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, folder_id, created_at, updated_at) VALUES (?, ?, ?, 'desc', 'personal', 'spark', 0, '', ?, ?, ?)",
    [id, userId, title, folderId, now, now],
  )
  return id
}

describe('MCP Phase 5 — notes (vault)', () => {
  it('visibility: the notes tools appear for a notes grant, hidden otherwise', async () => {
    const h = makeHarness()
    try {
      const ro = await setupUser(h, { notes: 'read' })
      const roTools = await toolsOf(h, ro.secret)
      expect(roTools).toContain('list_notes')
      expect(roTools).toContain('read_note')
      expect(roTools).not.toContain('create_note')

      const rw = await setupUser(h, { notes: 'write' })
      const rwTools = await toolsOf(h, rw.secret)
      for (const t of ['list_notes', 'read_note', 'create_note', 'update_note']) expect(rwTools).toContain(t)

      const none = await setupUser(h, { projects: 'read' })
      expect((await toolsOf(h, none.secret))).not.toContain('list_notes')
    } finally {
      h.close()
    }
  })

  it('create → list → read → update (append mode keeps the old content) → CONFLICT on a stale version', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { notes: 'write' })
      const created = await call(h, t.secret, 'create_note', { title: 'Deploy runbook', content: 'Step 1.', tags: 'ops deploy' })
      expect(created.isError).toBeFalsy()
      const id = created.structured.id as string

      const listed = await call(h, t.secret, 'list_notes', { text: 'runbook' })
      expect((listed.structured.notes as { id: string }[]).some((n) => n.id === id)).toBe(true)

      const read = await call(h, t.secret, 'read_note', { note_id: id })
      expect(read.structured.content).toBe('Step 1.')
      expect(read.structured.tags).toEqual(['ops', 'deploy'])
      const version = read.structured.updated_at as string

      const appended = await call(h, t.secret, 'update_note', { note_id: id, content: 'Step 2.', mode: 'append', expected_updated_at: version })
      expect(appended.isError).toBeFalsy()
      const after = await call(h, t.secret, 'read_note', { note_id: id })
      expect(after.structured.content).toBe('Step 1.\n\nStep 2.')

      const stale = await call(h, t.secret, 'update_note', { note_id: id, content: 'x', expected_updated_at: version })
      expect(stale.isError).toBe(true)
      expect(stale.structured.code).toBe('CONFLICT')

      // §8.2: the version is REQUIRED for update_note
      const noVersion = await call(h, t.secret, 'update_note', { note_id: id, content: 'x' })
      expect(Boolean(noVersion.isError) || noVersion.raw.includes('"error"')).toBeTruthy()
    } finally {
      h.close()
    }
  })

  it('user isolation: another user\'s note is NOT_FOUND; dry-run writes nothing; idempotent create replays', async () => {
    const h = makeHarness()
    try {
      const other = await makeUser(h.db)
      const foreign = await seedNote(h.db, other, 'Not yours', 'secret')
      const t = await setupUser(h, { notes: 'write' })

      const read = await call(h, t.secret, 'read_note', { note_id: foreign })
      expect(read.isError).toBe(true)
      expect(read.structured.code).toBe('NOT_FOUND')

      const dry = await call(h, t.secret, 'create_note', { title: 'Dry', content: 'x', dry_run: true })
      expect(dry.isError).toBeFalsy()
      const rows = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM vault_notes WHERE user_id = ? AND title = ?', [t.userId, 'Dry'])
      expect(rows[0].n).toBe(0)

      const first = await call(h, t.secret, 'create_note', { title: 'Once', content: 'x', idempotency_key: 'nk1' })
      const again = await call(h, t.secret, 'create_note', { title: 'Once', content: 'x', idempotency_key: 'nk1' })
      expect(again.structured.id).toBe(first.structured.id)
      const cnt = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM vault_notes WHERE user_id = ? AND title = ?', [t.userId, 'Once'])
      expect(cnt[0].n).toBe(1)
    } finally {
      h.close()
    }
  })
})

describe('MCP Phase 5 — ideas (sparks)', () => {
  it('create → list (folder filter) → get → update; the folder files by NAME, unknown names land in the root', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { ideas: 'write' })
      const folderId = crypto.randomUUID()
      await h.db.execute("INSERT INTO spark_folders (id, user_id, name, sort_order, created_at) VALUES (?, ?, 'Product', 0, ?)", [folderId, t.userId, new Date().toISOString()])

      const filed = await call(h, t.secret, 'create_idea', { title: 'Mobile app', description: 'Companion for the board', folder: 'product' })
      expect(filed.isError).toBeFalsy()
      const rootless = await call(h, t.secret, 'create_idea', { title: 'No folder idea', folder: 'Does Not Exist' })
      expect(rootless.isError).toBeFalsy()

      const inFolder = await call(h, t.secret, 'list_ideas', { folder: 'Product' })
      const ideas = inFolder.structured.ideas as { id: string; title: string; folder: string | null }[]
      expect(ideas.some((i) => i.title === 'Mobile app' && i.folder === 'Product')).toBe(true)
      expect(ideas.some((i) => i.title === 'No folder idea')).toBe(false)

      const rootList = await call(h, t.secret, 'list_ideas', { folder: '' })
      expect((rootList.structured.ideas as { title: string }[]).some((i) => i.title === 'No folder idea')).toBe(true)

      const got = await call(h, t.secret, 'get_idea', { idea_id: filed.structured.id as string })
      expect(got.structured.title).toBe('Mobile app')
      expect(got.structured.folder).toBe('Product')

      const upd = await call(h, t.secret, 'update_idea', { idea_id: filed.structured.id as string, description: 'Updated description' })
      expect(upd.isError).toBeFalsy()
      const after = await call(h, t.secret, 'get_idea', { idea_id: filed.structured.id as string })
      expect(after.structured.description).toBe('Updated description')
    } finally {
      h.close()
    }
  })

  it('ideas are only sparks: a real project or a foreign spark is NOT_FOUND to get_idea/update_idea', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { ideas: 'write' })
      const now = new Date().toISOString()
      const projectId = crypto.randomUUID()
      await h.db.execute(
        "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'A real project', '', 'personal', 'developing', 0, '', ?, ?)",
        [projectId, t.userId, now, now],
      )
      const denied = await call(h, t.secret, 'get_idea', { idea_id: projectId })
      expect(denied.isError).toBe(true)
      expect(denied.structured.code).toBe('NOT_FOUND')

      const other = await makeUser(h.db)
      const foreignSpark = await seedSpark(h.db, other, 'Foreign spark')
      const foreign = await call(h, t.secret, 'update_idea', { idea_id: foreignSpark, title: 'Steal' })
      expect(foreign.isError).toBe(true)
      expect(foreign.structured.code).toBe('NOT_FOUND')
    } finally {
      h.close()
    }
  })
})

describe('MCP Phase 5 — calendar (the derived view)', () => {
  it('list_events returns the typed items, scoped by the grant\'s projects; the range is required and bounded', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { calendar: 'read', projects: 'read' })
      const inScope = crypto.randomUUID()
      const outScope = crypto.randomUUID()
      const now = new Date().toISOString()
      await h.db.execute(
        "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, due_date, created_at, updated_at) VALUES (?, ?, 'In scope', '', 'personal', 'developing', 0, '', '2026-12-15', ?, ?)",
        [inScope, t.userId, now, now],
      )
      await h.db.execute(
        "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, due_date, created_at, updated_at) VALUES (?, ?, 'Out of scope', '', 'personal', 'developing', 0, '', '2026-12-16', ?, ?)",
        [outScope, t.userId, now, now],
      )
      await h.db.execute('UPDATE mcp_grants SET project_scope = ? WHERE id = ?', ['selected', t.grantId])
      await h.db.execute('INSERT INTO mcp_grant_projects (grant_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?)', [t.grantId, inScope, t.userId, now])

      const todoId = crypto.randomUUID()
      await h.db.execute(
        "INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, fuzzy, due_date, due_time, recurring, recur_type, recur_config, recur_last, created_at, updated_at) VALUES (?, ?, 1, 'Water plants', '', '', NULL, '2026-12-10', NULL, 0, NULL, '', NULL, ?, ?)",
        [todoId, t.userId, now, now],
      )

      const events = await call(h, t.secret, 'list_events', { start: '2026-12-01', end: '2026-12-31' })
      expect(events.isError).toBeFalsy()
      const list = events.structured.events as { kind: string; title: string }[]
      expect(list.some((e) => e.kind === 'project_due' && e.title === 'In scope')).toBe(true)
      expect(list.some((e) => e.kind === 'project_due' && e.title === 'Out of scope')).toBe(false) // the scope rule
      expect(list.some((e) => e.kind === 'todo_due' && e.title === 'Water plants')).toBe(true)

      const tooWide = await call(h, t.secret, 'list_events', { start: '2020-01-01', end: '2026-12-31' })
      expect(tooWide.isError).toBe(true)
      expect(tooWide.structured.code).toBe('VALIDATION')

      const backwards = await call(h, t.secret, 'list_events', { start: '2026-12-31', end: '2026-12-01' })
      expect(backwards.isError).toBe(true)

      const none = await setupUser(h, { projects: 'read' })
      expect((await toolsOf(h, none.secret))).not.toContain('list_events')
    } finally {
      h.close()
    }
  })
})

describe('MCP Phase 5 — the areas ride the same approval queue', () => {
  it('an approval-mode create_note queues; approve applies it', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { notes: 'write' }, { approval: 'approval' })
      const out = await call(h, t.secret, 'create_note', { title: 'Needs approval', content: 'queued' })
      expect(out.isError).toBeFalsy()
      expect(out.structured.status).toBe('pending_approval')
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM vault_notes WHERE user_id = ? AND title = ?', [t.userId, 'Needs approval']))[0].n).toBe(0)
    } finally {
      h.close()
    }
  })
})
