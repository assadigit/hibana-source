// src/tests/mcp-journal.test.ts — MCP v2 Phase 2 (HIBANA-MCP-TOKENS-SPEC.md §15):
// the Agent Action Journal + the undo cores + the V8 wire behavior of the new
// tools. Drives the REAL /mcp endpoint (JSON-RPC tools/call) for the wire paths
// and the services directly (undoAction, journalUser, mcpSweep) where the flow
// needs inspection — the mcp-writes.test.ts harness pattern.
//
// The pins (one per spec table row):
//   • record on every mutating path (create/update/move/soft_delete/hard_delete/
//     status_change), never on reads/denials/dry-runs/replays;
//   • undo round-trips per §7.4 kind (create→trash; update→fields; move→column;
//     soft_delete→restored incl. the task's archive-shelf re-insert; hard_delete
//     →re-inserted; status→back);
//   • conflict detection + the force flow (the force-undo is itself undoable);
//   • undo-of-undo chains;
//   • V8: hard delete applies IMMEDIATELY on ANY grant mode with the full-row
//     snapshot journaled in the SAME operation; delete_item ALWAYS pends;
//   • sticky tools + folder tools + whoami's additive verbs key + the inbox
//     markings (§12) + the sweep pruning (T3) + user rows (T7) + the cap (T6).

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createGrant, setMcpEnabled, mcpSweep } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import { journalAgent, journalUser, SNAPSHOT_CAP_BYTES } from '../services/mcp/journal'
import { undoAction } from '../routes/mcp/undo'
import { listPending, approvePending } from '../routes/mcp/approvals'
import type { VerbInput } from '../services/mcp/types'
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

// --- seeds -----------------------------------------------------------------------------

async function seedProject(db: Db, userId: string, title = 'P1', over: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', ?, 0, '', ?, ?)",
    [id, userId, title, over.status ?? 'developing', now, now],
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

async function seedNote(db: Db, userId: string, title: string, content = 'body'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO vault_notes (id, user_id, folder_id, title, content, tags, starred, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, \'\', 0, ?, ?)',
    [id, userId, title, content, now, now],
  )
  return id
}

async function seedSticky(db: Db, userId: string, content = 'a sticky'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO quick_notes (id, user_id, kind, title, content, project_id, sort_order, color, created_at, updated_at) VALUES (?, ?, 'note', '', ?, NULL, 0, 'yellow', ?, ?)",
    [id, userId, content, now, now],
  )
  return id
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
  after_version: string | null
  summary: string
  undo_state: string
  undone_by_action: string | null
  created_at: string
  undo_expires_at: string | null
}

async function journalOf(db: Db, userId: string): Promise<ActionRow[]> {
  return db.query<ActionRow>('SELECT * FROM mcp_actions WHERE user_id = ? ORDER BY created_at DESC', [userId])
}

function parseJson(raw: string | null): Record<string, unknown> | null {
  return raw == null ? null : (JSON.parse(raw) as Record<string, unknown>)
}

/** A grant straight from the v2 verb matrix (the Phase 2 path). */
async function setupUserVerbs(h: Harness, verbs: VerbInput, opts: { approval?: 'direct' | 'approval'; name?: string } = {}) {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const grantId = await createGrant(h.db, userId, {
    name: opts.name ?? 'Journaler', verbs, scope: 'all', approval: opts.approval ?? 'direct', expiryDays: 0,
  })
  const created = await createToken(h.db, userId, grantId)
  return { userId, secret: created!.secret, grantId }
}

const RW: VerbInput = { projects: { read: true, write: true }, tasks: { read: true, write: true }, todo: { read: true, write: true }, notes: { read: true, write: true }, ideas: { read: true, write: true }, sticky: { read: true, write: true } }

describe('MCP v2 Phase 2: the journal records every mutating path', () => {
  it('move/update/create each journal ONE attributed row with before/after, the version, and the 7-day window', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { ...RW })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Fix login')
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })

      const rows = await journalOf(h.db, t.userId)
      expect(rows.length).toBe(1)
      const r = rows[0]
      expect(r.actor_type).toBe('agent')
      expect(r.actor_label).toBe('Journaler')
      expect(r.grant_id).toBe(t.grantId)
      expect(r.tool).toBe('move_task')
      expect(r.kind).toBe('move')
      expect(r.area).toBe('tasks')
      expect(r.target_type).toBe('task')
      expect(r.target_id).toBe(task)
      expect(r.project_id).toBe(p)
      expect(r.undo_state).toBe('open')
      const before = parseJson(r.before_json)!
      const after = parseJson(r.after_json)!
      expect(before.status).toBe('in_progress')
      expect(after.status).toBe('done')
      expect(after.done_at).toBeTruthy() // the enter-done stamp the UI writes
      expect(Object.keys(after).sort()).toEqual(['done_at', 'status', 'updated_at']) // the DIFF, not the whole row
      expect(r.after_version).toBe(after.updated_at)
      expect(r.summary).toContain('Task')
      const ttl = new Date(r.undo_expires_at!).getTime() - new Date(r.created_at).getTime()
      expect(ttl).toBeGreaterThan(6.9 * 24 * 3600 * 1000)
      expect(ttl).toBeLessThan(7.1 * 24 * 3600 * 1000)
    } finally {
      h.close()
    }
  })

  it('reads, denials, dry-runs and idempotent replays journal nothing', async () => {
    const h = makeHarness()
    try {
      const ro = await setupUserVerbs(h, { projects: { read: true }, tasks: { read: true }, todo: { read: true } })
      const p = await seedProject(h.db, ro.userId)
      const task = await seedTask(h.db, p, 'RO')
      await call(h, ro.secret, 'list_tasks', {})
      await call(h, ro.secret, 'move_task', { task_id: task, to_column: 'done' }) // denied — no todo write verb
      expect((await journalOf(h.db, ro.userId)).length).toBe(0)

      const t = await setupUserVerbs(h, RW)
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done', dry_run: true })
      expect((await journalOf(h.db, t.userId)).length).toBe(0) // dry-run: nothing changed

      const created = await call(h, t.secret, 'create_todo', { title: 'Once', idempotency_key: 'k1' })
      expect(created.isError).toBeFalsy()
      await call(h, t.secret, 'create_todo', { title: 'Once', idempotency_key: 'k1' }) // replay
      const rows = await journalOf(h.db, t.userId)
      expect(rows.length).toBe(1) // the replay did NOT double-journal
      expect(rows[0].kind).toBe('create')
      expect(rows[0].before_json).toBeNull()
      expect(parseJson(rows[0].after_json)!.title).toBe('Once')
    } finally {
      h.close()
    }
  })

  it('set_project_status journals kind status_change; add_progress_note journals kind update with the note diff', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { projects: { read: true, write: true, status_change: true } })
      const p = await seedProject(h.db, t.userId, 'Staged', { status: 'planning' })
      await call(h, t.secret, 'set_project_status', { project_id: p, action: 'set', status: 'queued' })
      await call(h, t.secret, 'add_progress_note', { project_id: p, note: 'did things' })
      const rows = (await journalOf(h.db, t.userId)).reverse()
      expect(rows.map((r) => r.kind)).toEqual(['status_change', 'update'])
      expect(parseJson(rows[0].before_json)!.status).toBe('planning')
      expect(parseJson(rows[0].after_json)!.status).toBe('queued')
      expect(parseJson(rows[1].before_json)!.latest_note).toBe('')
      expect(parseJson(rows[1].after_json)!.latest_note).toBe('did things')
    } finally {
      h.close()
    }
  })

  it('add_hurdle journals one create carrying EVERY id; the undo removes them all', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { projects: { read: true, write: true } })
      const p = await seedProject(h.db, t.userId)
      const out = await call(h, t.secret, 'add_hurdle', { project_id: p, text: 'one\ntwo' })
      expect(out.isError).toBeFalsy()
      const rows = await journalOf(h.db, t.userId)
      expect(rows.length).toBe(1)
      expect(rows[0].kind).toBe('create')
      const after = parseJson(rows[0].after_json)!
      expect(Array.isArray(after.ids)).toBe(true)
      expect((after.ids as unknown[]).length).toBe(2)
      const verdict = await undoAction({ db: h.db } as never, t.userId, rows[0].id)
      expect(verdict.state).toBe('restored')
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [p]))[0].n).toBe(0)
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 2: undo round-trips per kind (§7.4)', () => {
  it('create → undo → the row sits in the module trash; update → undo → the fields are back', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, RW)
      const made = await call(h, t.secret, 'create_todo', { title: 'Water plants' })
      const todoId = made.structured.id as string
      const createRow = (await journalOf(h.db, t.userId))[0]
      const v1 = await undoAction({ db: h.db } as never, t.userId, createRow.id)
      expect(v1.state).toBe('restored')
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [todoId]))[0].deleted_at).not.toBeNull()
      const closed = (await h.db.query<ActionRow>('SELECT * FROM mcp_actions WHERE id = ?', [createRow.id]))[0]
      expect(closed.undo_state).toBe('done')
      expect(closed.undone_by_action).toBeTruthy() // chained to the undo row

      const note = await seedNote(h.db, t.userId, 'Spec draft', 'v1')
      const ver = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM vault_notes WHERE id = ?', [note]))[0].updated_at
      await call(h, t.secret, 'update_note', { note_id: note, title: 'Spec draft v2', content: 'v2', expected_updated_at: ver })
      const updateRow = (await journalOf(h.db, t.userId))[0]
      expect(updateRow.kind).toBe('update')
      const v2 = await undoAction({ db: h.db } as never, t.userId, updateRow.id)
      expect(v2.state).toBe('restored')
      const restored = (await h.db.query<{ title: string; content: string }>('SELECT title, content FROM vault_notes WHERE id = ?', [note]))[0]
      expect(restored.title).toBe('Spec draft')
      expect(restored.content).toBe('v1')
    } finally {
      h.close()
    }
  })

  it('move → undo → the column is back; status_change → undo → the status is back (with a history row)', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { tasks: { read: true, write: true }, projects: { read: true, write: true, status_change: true } })
      const p = await seedProject(h.db, t.userId, 'Undoable', { status: 'developing' })
      const task = await seedTask(h.db, p, 'Mover', 'in_progress')
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      const moveRow = (await journalOf(h.db, t.userId))[0]
      expect(await undoAction({ db: h.db } as never, t.userId, moveRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('in_progress')

      await call(h, t.secret, 'set_project_status', { project_id: p, action: 'set', status: 'queued' })
      const statusRow = (await journalOf(h.db, t.userId))[0]
      expect(statusRow.kind).toBe('status_change')
      expect(await undoAction({ db: h.db } as never, t.userId, statusRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [p]))[0].status).toBe('developing')
      const hist = await h.db.query<{ note: string }>('SELECT note FROM project_history_log WHERE project_id = ? ORDER BY created_at DESC LIMIT 1', [p])
      expect(hist[0].note).toContain('restored to developing')
    } finally {
      h.close()
    }
  })

  it('soft_delete (approved) → undo → restored: the field-trash types AND the task archive-shelf re-insert', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { ...RW, tasks: { read: true, write: true, soft_delete: true }, notes: { read: true, write: true, soft_delete: true } })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Shelf me', 'planned')
      const before = (await h.db.query<Record<string, unknown>>('SELECT * FROM dev_tasks WHERE id = ?', [task]))[0]

      // V8: delete_item pends even on this DIRECT grant; approve applies it.
      const prop = await call(h, t.secret, 'delete_item', { type: 'task', id: task })
      expect(prop.structured.status).toBe('pending_approval')
      const changeId = prop.structured.change_id as string
      expect((await approvePending({ db: h.db } as never, t.userId, changeId)).state).toBe('applied')
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM dev_tasks WHERE id = ?', [task]))[0].n).toBe(0)
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM project_archives WHERE id = ?', [task]))[0].n).toBe(1)

      const delRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'soft_delete' && r.target_id === task)!
      expect(delRow).toBeTruthy() // journaled at APPLY time, not proposal time
      expect(await undoAction({ db: h.db } as never, t.userId, delRow.id)).toMatchObject({ state: 'restored' })
      const after = (await h.db.query<Record<string, unknown>>('SELECT * FROM dev_tasks WHERE id = ?', [task]))[0]
      expect(after).toBeTruthy()
      expect(after.title).toBe(before.title) // byte-exact re-insert from the full before row
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM project_archives WHERE id = ?', [task]))[0].n).toBe(0)
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 2: V8 — hard delete is immediate, snapshotted, recoverable', () => {
  it('hard_delete_item applies AT ONCE on a DIRECT grant, skips the archive shelf, journals the FULL row in the same operation, and undo re-inserts it byte-exact', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { tasks: { read: true, write: true, hard_delete: true } })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Ephemeral', 'in_progress')
      const before = (await h.db.query<Record<string, unknown>>('SELECT * FROM dev_tasks WHERE id = ?', [task]))[0]

      const out = await call(h, t.secret, 'hard_delete_item', { type: 'task', id: task })
      expect(out.isError).toBeFalsy()
      expect(out.structured.deleted).toBe(true)
      expect(typeof out.structured.recoverable_until).toBe('string')
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM dev_tasks WHERE id = ?', [task]))[0].n).toBe(0) // GONE now
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM project_archives WHERE id = ?', [task]))[0].n).toBe(0) // no shelf

      const rows = await journalOf(h.db, t.userId)
      expect(rows.length).toBe(1)
      expect(rows[0].kind).toBe('hard_delete')
      expect(rows[0].before_json).toBeNull()
      const snap = parseJson(rows[0].after_json)!
      expect(snap.title).toBe('Ephemeral')
      expect(snap.id).toBe(task)

      const verdict = await undoAction({ db: h.db } as never, t.userId, rows[0].id)
      expect(verdict.state).toBe('restored')
      const after = (await h.db.query<Record<string, unknown>>('SELECT * FROM dev_tasks WHERE id = ?', [task]))[0]
      expect(after).toBeTruthy()
      for (const k of Object.keys(before)) expect(JSON.stringify(after[k])).toBe(JSON.stringify(before[k]))
    } finally {
      h.close()
    }
  })

  it('hard delete NEVER pends — even on an approval-mode grant; without the verb it is not even listed', async () => {
    const h = makeHarness()
    try {
      const app = await setupUserVerbs(h, { tasks: { read: true, write: true, hard_delete: true } }, { approval: 'approval' })
      const p = await seedProject(h.db, app.userId)
      const task = await seedTask(h.db, p, 'No queue', 'planned')
      const out = await call(h, app.secret, 'hard_delete_item', { type: 'task', id: task })
      expect(out.isError).toBeFalsy()
      expect(out.structured.status).toBeUndefined() // NOT pending_approval
      expect(out.structured.deleted).toBe(true)
      expect((await listPending(h.db, app.userId)).length).toBe(0)

      const none = await setupUserVerbs(h, { tasks: { read: true, write: true, soft_delete: true } })
      expect((await toolsOf(h, none.secret))).not.toContain('hard_delete_item')
      const denied = await call(h, none.secret, 'hard_delete_item', { type: 'task', id: crypto.randomUUID() })
      expect(Boolean(denied.isError) || denied.raw.includes('"error"')).toBeTruthy()
    } finally {
      h.close()
    }
  })

  it('hard delete covers todo satellites, ideas, notes and sticky notes (V7/V8 per §7.3)', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { ...RW, todo: { read: true, write: true, hard_delete: true }, notes: { read: true, write: true, hard_delete: true }, ideas: { read: true, write: true, hard_delete: true }, sticky: { read: true, write: true, hard_delete: true } })
      // todo: the sadhana /hard shape — satellites die with the row.
      const todoMade = await call(h, t.secret, 'create_todo', { title: 'Gone soon' })
      const todoId = todoMade.structured.id as string
      await h.db.execute("INSERT INTO sadhana_tags (task_id, tag) VALUES (?, 'w')", [todoId])
      const hdTodo = await call(h, t.secret, 'hard_delete_item', { type: 'todo', id: todoId })
      expect(hdTodo.structured.deleted).toBe(true)
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_tasks WHERE id = ?', [todoId]))[0].n).toBe(0)
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM sadhana_tags WHERE task_id = ?', [todoId]))[0].n).toBe(0)
      // note: the vault "delete forever".
      const note = await seedNote(h.db, t.userId, 'Burn', 'notice me')
      expect((await call(h, t.secret, 'hard_delete_item', { type: 'note', id: note })).structured.deleted).toBe(true)
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM vault_notes WHERE id = ?', [note]))[0].n).toBe(0)
      // idea: the sparks force-delete shape (archives swept, row gone, undo re-inserts).
      const ideaMade = await call(h, t.secret, 'create_idea', { title: 'Ephemeral idea' })
      const ideaId = ideaMade.structured.id as string
      expect((await call(h, t.secret, 'hard_delete_item', { type: 'idea', id: ideaId })).structured.deleted).toBe(true)
      expect((await h.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM projects WHERE id = ? AND status = 'spark'", [ideaId]))[0].n).toBe(0)
      const ideaRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'hard_delete' && r.target_id === ideaId)!
      expect(await undoAction({ db: h.db } as never, t.userId, ideaRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM projects WHERE id = ? AND status = 'spark'", [ideaId]))[0].n).toBe(1)
      // sticky: DELETE FROM quick_notes, undo re-inserts.
      const sticky = await seedSticky(h.db, t.userId)
      expect((await call(h, t.secret, 'hard_delete_item', { type: 'sticky', id: sticky })).structured.deleted).toBe(true)
      const stickyRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'hard_delete' && r.target_id === sticky)!
      expect(await undoAction({ db: h.db } as never, t.userId, stickyRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM quick_notes WHERE id = ?', [sticky]))[0].n).toBe(1)
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 2: the sticky area (V7) and folder tools (V11)', () => {
  it('sticky create/list/get/update round-trip; a notes-only token never sees the sticky tools', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { sticky: { read: true, write: true } })
      const made = await call(h, t.secret, 'create_sticky_note', { mode: 'note', text: 'water the plants', color: 'green', title: 'Chores' })
      expect(made.isError, JSON.stringify(made.structured)).toBeFalsy()
      const noteId = made.structured.id as string
      const listMade = await call(h, t.secret, 'create_sticky_note', { mode: 'list', text: 'one\ntwo' })
      const listId = listMade.structured.id as string

      const listed = await call(h, t.secret, 'list_sticky_notes', {})
      expect(listed.structured.count).toBe(2)
      const got = await call(h, t.secret, 'get_sticky_note', { note_id: listId })
      const items = got.structured.items as { t: string }[]
      expect(items.map((i) => i.t)).toEqual(['one', 'two'])

      const updated = await call(h, t.secret, 'update_sticky_note', { note_id: noteId, text: 'water the plants NOW' })
      expect(updated.isError).toBeFalsy()
      expect((await h.db.query<{ content: string; color: string }>('SELECT content, color FROM quick_notes WHERE id = ?', [noteId]))[0].content).toBe('water the plants NOW')
      expect((await h.db.query<{ color: string }>('SELECT color FROM quick_notes WHERE id = ?', [noteId]))[0].color).toBe('green')

      // journaled: create + update rows attributed to the agent
      const rows = await journalOf(h.db, t.userId)
      expect(rows.filter((r) => r.target_type === 'sticky').map((r) => r.kind).sort()).toEqual(['create', 'create', 'update'])

      const notesOnly = await setupUserVerbs(h, { notes: { read: true, write: true } })
      const tools = await toolsOf(h, notesOnly.secret)
      expect(tools).not.toContain('create_sticky_note')
      expect(tools).not.toContain('list_sticky_notes')
      const refused = await call(h, notesOnly.secret, 'create_sticky_note', { mode: 'note', text: 'nope' })
      expect(Boolean(refused.isError) || refused.raw.includes('"error"')).toBeTruthy()
    } finally {
      h.close()
    }
  })

  it('delete_item type sticky always pends (V8), approve trashes it, and the undo restores it', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { sticky: { read: true, write: true, soft_delete: true } })
      const sticky = await seedSticky(h.db, t.userId)
      const prop = await call(h, t.secret, 'delete_item', { type: 'sticky', id: sticky })
      expect(prop.structured.status).toBe('pending_approval')
      const changeId = prop.structured.change_id as string
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [sticky]))[0].deleted_at).toBeNull() // untouched
      expect((await approvePending({ db: h.db } as never, t.userId, changeId)).state).toBe('applied')
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [sticky]))[0].deleted_at).not.toBeNull()
      const row = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'soft_delete')!
      expect(await undoAction({ db: h.db } as never, t.userId, row.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM quick_notes WHERE id = ?', [sticky]))[0].deleted_at).toBeNull()
    } finally {
      h.close()
    }
  })

  it('create_folder + rename_folder for notes AND ideas; undo restores the rename and unfiles-on-delete the created folder', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { notes: { read: true, write: true }, ideas: { read: true, write: true } })
      const made = await call(h, t.secret, 'create_folder', { area: 'notes', name: 'Research' })
      expect(made.isError, JSON.stringify(made.structured)).toBeFalsy()
      const folderId = made.structured.id as string
      expect((await h.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM note_folders WHERE id = ? AND name = 'Research'", [folderId]))[0].n).toBe(1)

      const renamed = await call(h, t.secret, 'rename_folder', { area: 'notes', folder_id: folderId, name: 'Deep research' })
      expect(renamed.isError).toBeFalsy()
      expect((await h.db.query<{ name: string }>('SELECT name FROM note_folders WHERE id = ?', [folderId]))[0].name).toBe('Deep research')
      const renameRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'update' && r.target_type === 'folder')!
      expect(parseJson(renameRow.before_json)!.name).toBe('Research')
      expect(await undoAction({ db: h.db } as never, t.userId, renameRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ name: string }>('SELECT name FROM note_folders WHERE id = ?', [folderId]))[0].name).toBe('Research')

      // SPARKS folder rename undo too (the live-smoke catch: spark_folders has NO
      // updated_at column — the restore must not stamp one).
      const sfMade = await call(h, t.secret, 'create_folder', { area: 'ideas', name: 'Sparky' })
      const sfId = sfMade.structured.id as string
      await call(h, t.secret, 'rename_folder', { area: 'ideas', folder_id: sfId, name: 'Sparky II' })
      const sfRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'update' && r.target_id === sfId)!
      expect(await undoAction({ db: h.db } as never, t.userId, sfRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ name: string }>('SELECT name FROM spark_folders WHERE id = ?', [sfId]))[0].name).toBe('Sparky')

      // ideas folders: create + undo-removes-unfiling (a spark inside survives, unfiled).
      const sparkMade = await call(h, t.secret, 'create_idea', { title: 'Filed idea' })
      const ideaId = sparkMade.structured.id as string
      const ifMade = await call(h, t.secret, 'create_folder', { area: 'ideas', name: 'Box' })
      const ideasFolder = ifMade.structured.id as string
      await h.db.execute('UPDATE projects SET folder_id = ? WHERE id = ?', [ideasFolder, ideaId])
      const createRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'create' && r.target_type === 'folder' && r.target_id === ideasFolder)!
      expect(await undoAction({ db: h.db } as never, t.userId, createRow.id)).toMatchObject({ state: 'restored' })
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM spark_folders WHERE id = ?', [ideasFolder]))[0].n).toBe(0)
      expect((await h.db.query<{ folder_id: string | null }>('SELECT folder_id FROM projects WHERE id = ?', [ideaId]))[0].folder_id).toBeNull() // unfiled, never destroyed
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM projects WHERE id = ?', [ideaId]))[0].n).toBe(1)
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 2: conflicts, force, chains, expiry, user rows, the cap', () => {
  it('a changed target answers CONFLICT with the current version and what moved; force applies — and the force-undo is itself undoable', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { tasks: { read: true, write: true } })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Racy', 'in_progress')
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      const row = (await journalOf(h.db, t.userId))[0]

      // the owner edits it after the agent's move
      await h.db.execute('UPDATE dev_tasks SET title = ?, updated_at = ? WHERE id = ?', ['Human touched', new Date(Date.now() + 5000).toISOString(), task])
      const conflict = await undoAction({ db: h.db } as never, t.userId, row.id)
      expect(conflict.state).toBe('conflict')
      if (conflict.state === 'conflict') {
        expect(conflict.currentVersion).toBeTruthy()
        expect(conflict.changed).toBeTruthy()
      }
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('done') // untouched

      // force: journals the CURRENT state, then restores
      const forced = await undoAction({ db: h.db } as never, t.userId, row.id, { force: true })
      expect(forced.state).toBe('restored')
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('in_progress')

      // the force-undo wrote its own undoable row (T4): undoing it re-applies the move
      const undoRow = (await journalOf(h.db, t.userId)).find((r) => r.kind === 'undo')!
      expect(undoRow).toBeTruthy()
      const redo = await undoAction({ db: h.db } as never, t.userId, undoRow.id)
      expect(redo.state).toBe('restored')
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('done')
    } finally {
      h.close()
    }
  })

  it('an expired window answers expired; mcpSweep flips the state, prunes the JSONs (T3) and deletes 90-day rows', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { tasks: { read: true, write: true } })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Sweepy', 'in_progress')
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      const row = (await journalOf(h.db, t.userId))[0]

      // time-travel the row's window into the past (app-level fixture — the N6 pattern)
      await h.db.execute('UPDATE mcp_actions SET undo_expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000).toISOString(), row.id])
      const swept = await mcpSweep(h.db, new Date())
      expect(swept.journalExpired).toBe(1)
      const after = (await journalOf(h.db, t.userId))[0]
      expect(after.undo_state).toBe('expired')
      expect(after.before_json).toBeNull() // snapshots pruned — the row keeps its summary
      expect(after.after_json).toBeNull()
      expect(after.summary).toContain('Task')
      expect(swept.journalPruned).toBe(1) // one ROW pruned (both its JSONs in one UPDATE)

      // the undo core now refuses the expired row (the same answer a stale button gets)
      const expired = await undoAction({ db: h.db } as never, t.userId, row.id)
      expect(expired.state).toBe('expired')

      // the 90-day clock deletes the row entirely
      await h.db.execute('UPDATE mcp_actions SET created_at = ? WHERE id = ?', [new Date(Date.now() - 91 * 24 * 3600 * 1000).toISOString(), row.id])
      const swept2 = await mcpSweep(h.db, new Date())
      expect(swept2.journalDeleted).toBe(1)
      expect((await journalOf(h.db, t.userId)).length).toBe(0)
    } finally {
      h.close()
    }
  })

  it('user rows (V10/T7): born not_undoable, never accepted by the undo core, swept at 90 days', async () => {
    const h = makeHarness()
    try {
      const userId = await makeUser(h.db)
      await journalUser(h.db, {
        userId, route: 'PATCH /api/notes/:id', kind: 'update', area: 'sticky', targetType: 'sticky',
        targetId: crypto.randomUUID(), projectId: null, before: { content: 'old' }, after: { content: 'new' },
        summary: 'You edited a sticky note', via: 'web',
      })
      const row = (await journalOf(h.db, userId))[0]
      expect(row.actor_type).toBe('user')
      expect(row.actor_label).toBe('You (web)')
      expect(row.undo_state).toBe('not_undoable')
      expect(row.undo_expires_at).toBeNull()
      const verdict = await undoAction({ db: h.db } as never, userId, row.id)
      expect(verdict.state).toBe('not_undoable')
      // the desktop label (§12.2's interim UA signal)
      await journalUser(h.db, { userId, route: 'POST /api/notes', kind: 'create', area: 'sticky', targetType: 'sticky', targetId: crypto.randomUUID(), projectId: null, summary: 'You added a sticky note', via: 'desktop' })
      expect((await journalOf(h.db, userId))[0].actor_label).toBe('You (desktop)')
    } finally {
      h.close()
    }
  })

  it('the 256KB snapshot cap (T6): oversized entries degrade to not_undoable with the reason in the summary', async () => {
    const h = makeHarness()
    try {
      const userId = await makeUser(h.db)
      const big = { content: 'x'.repeat(SNAPSHOT_CAP_BYTES) }
      const state = await journalAgent(h.db, {
        userId, grantId: null, grantName: 'Big', tool: 'update_note', kind: 'update', area: 'notes',
        targetType: 'note', targetId: crypto.randomUUID(), projectId: null,
        before: { content: 'y' }, after: big, afterVersion: null, summary: 'a very large note edit',
      })
      expect(state).toBe('not_undoable')
      const row = (await journalOf(h.db, userId))[0]
      expect(row.undo_state).toBe('not_undoable')
      expect(row.summary).toContain('too large')
    } finally {
      h.close()
    }
  })

  it('a second undo of a done row answers already; a foreign id answers gone', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { todo: { read: true, write: true } })
      const made = await call(h, t.secret, 'create_todo', { title: 'Once only' })
      const row = (await journalOf(h.db, t.userId))[0]
      expect(await undoAction({ db: h.db } as never, t.userId, row.id)).toMatchObject({ state: 'restored' })
      expect(await undoAction({ db: h.db } as never, t.userId, row.id)).toMatchObject({ state: 'already' })
      expect(await undoAction({ db: h.db } as never, t.userId, crypto.randomUUID())).toMatchObject({ state: 'gone' })
      expect(made.isError).toBeFalsy()
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 2: whoami + the inbox markings (§12)', () => {
  it("whoami carries the v2 verb matrix additively next to the legacy keys (RECON §12.1's pin)", async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { tasks: { read: true, write: true, hard_delete: true }, notes: { read: true } })
      const out = await call(h, t.secret, 'whoami', {})
      expect(out.isError).toBeFalsy()
      const verbs = out.structured.verbs as Record<string, Record<string, boolean>>
      expect(verbs.tasks.write).toBe(true)
      expect(verbs.tasks.hard_delete).toBe(true)
      expect(verbs.notes.read).toBe(true)
      expect(verbs.notes.write).toBe(false)
      expect(verbs.projects.read).toBe(false)
      // the legacy keys survive untouched for connected clients
      expect(out.structured.areas).toBeTruthy()
      expect(out.structured.can_delete).toBe(false)
      expect(out.structured.mode).toBe('direct')
    } finally {
      h.close()
    }
  })

  it('the inbox lists every proposal with its grant NAME + MODE — the V8 direct-mode soft-delete included', async () => {
    const h = makeHarness()
    try {
      const t = await setupUserVerbs(h, { todo: { read: true, write: true, soft_delete: true } }, { name: 'Direct deleter' })
      const made = await call(h, t.secret, 'create_todo', { title: 'Trash me' })
      const todoId = made.structured.id as string
      const prop = await call(h, t.secret, 'delete_item', { type: 'todo', id: todoId })
      expect(prop.structured.status).toBe('pending_approval') // V8: pends on a DIRECT grant

      const pending = await listPending(h.db, t.userId)
      expect(pending.length).toBe(1)
      expect(pending[0].grant_name).toBe('Direct deleter') // the §12 marking
      expect(pending[0].approval_mode).toBe('direct') // the mode badge is the tell
      expect(pending[0].tool).toBe('delete_item')
    } finally {
      h.close()
    }
  })
})
