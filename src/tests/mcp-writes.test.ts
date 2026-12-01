// src/tests/mcp-writes.test.ts — MCP Phase 4: the write tools + approvals +
// delete + concurrency + the desktop-sync signal (spec §13.1).
//
// Drives the REAL /mcp endpoint (JSON-RPC tools/call) through createApp for
// the wire behavior, and the dispatcher/approvals services directly where the
// flow needs inspection. The sync test (§10.3) proves an MCP write moves the
// board's version stamp — the exact signal the desktop app's conditional poll
// consumes.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import { listPending, approvePending, rejectPending } from '../routes/mcp/approvals'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  close(): void
}

function makeHarness(db?: Db, close?: () => void): Harness {
  const t = db ? { db, close: close ?? (() => undefined) } : makeTestDb()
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
    // The SDK's own gate (schema / unknown tool) answers as text — surface it
    // under `message` so assertions can read either shape.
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

async function seedProject(db: Db, userId: string, title = 'P1', over: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', ?, 0, ?, ?, ?)",
    [id, userId, title, over.status ?? 'developing', over.latest_note ?? '', now, now],
  )
  return id
}

async function seedTask(db: Db, projectId: string, title: string, status = 'in_progress'): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
    [id, projectId, title, status, 'high', now, now],
  )
  return id
}

async function setupUser(h: Harness, areas: Record<string, string>, opts: { approval?: 'direct' | 'approval'; allowDelete?: boolean; allowStatus?: boolean; scope?: 'all' | 'selected'; projectIds?: string[] } = {}) {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const grantId = await createGrant(h.db, userId, {
    name: 'Writer', areas: areas as never, scope: opts.scope ?? 'all', projectIds: opts.projectIds,
    approval: opts.approval ?? 'direct', allowDelete: opts.allowDelete ?? false,
    allowStatusChange: opts.allowStatus ?? false, expiryDays: 0,
  })
  const created = await createToken(h.db, userId, grantId)
  return { userId, secret: created!.secret, grantId }
}

describe('MCP write tools (Phase 4)', () => {
  it('tools/list shows the write tools for a write grant, none for a read grant', async () => {
    const h = makeHarness()
    try {
      const ro = await setupUser(h, { projects: 'read', tasks: 'read' })
      const roTools = await toolsOf(h, ro.secret)
      expect(roTools).not.toContain('move_task')
      expect(roTools).not.toContain('add_progress_note')

      const rw = await setupUser(h, { projects: 'write', tasks: 'write', todo: 'write' })
      const rwTools = await toolsOf(h, rw.secret)
      for (const t of ['add_progress_note', 'add_hurdle', 'resolve_hurdle', 'update_project', 'create_task', 'update_task', 'move_task', 'complete_task', 'list_todos', 'create_todo', 'update_todo', 'complete_todo']) {
        expect(rwTools).toContain(t)
      }
      expect(rwTools).not.toContain('delete_item')       // delete flag off
      expect(rwTools).not.toContain('set_project_status') // status flag off
      expect(rwTools).not.toContain('get_change_status')  // direct mode

      const del = await setupUser(h, { projects: 'write' }, { allowDelete: true, allowStatus: true, approval: 'approval' })
      const delTools = await toolsOf(h, del.secret)
      expect(delTools).toContain('delete_item')
      expect(delTools).toContain('set_project_status')
      expect(delTools).toContain('get_change_status')
    } finally {
      h.close()
    }
  })

  it('the Kanban milestone: move a card in_progress → done via /mcp, with the same stamps the UI writes', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write', projects: 'read' })
      const p = await seedProject(h.db, t.userId, 'Hibana repo')
      const task = await seedTask(h.db, p, 'Fix login', 'in_progress')
      const before = (await h.db.query<{ done_at: string | null; updated_at: string }>('SELECT done_at, updated_at FROM dev_tasks WHERE id = ?', [task]))[0]

      const out = await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      expect(out.isError).toBeFalsy()
      expect(out.structured.column).toBe('done')

      const after = (await h.db.query<{ status: string; done_at: string | null; updated_at: string }>('SELECT status, done_at, updated_at FROM dev_tasks WHERE id = ?', [task]))[0]
      expect(after.status).toBe('done')
      expect(after.done_at).not.toBeNull()          // the enter-done stamp rule
      expect(after.updated_at > before.updated_at).toBe(true) // the 0061 stamp
      // the project got touched too (the sync signal)
      const proj = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM projects WHERE id = ?', [p]))[0]
      expect(proj.updated_at >= before.updated_at).toBe(true)
    } finally {
      h.close()
    }
  })

  it('the desktop-sync test (§10.3): an MCP write moves the board version stamp and the payload carries it', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write', projects: 'read' })
      const p = await seedProject(h.db, t.userId, 'Synced')
      await seedTask(h.db, p, 'One', 'planned')
      // The board's validator (the stamp ETag on Workers; the body-hash etag on
      // Node — the desktop stores whichever it got). Capture it, write via MCP,
      // then a conditional GET must answer 200 with the change (never a 304).
      const s1 = await createSession(h.db, t.userId)
      const before = await h.app.request(`${ORIGIN}/api/projects/${p}/devboard`, {
        headers: { Cookie: `__Host-hibana_session=${s1}` },
      })
      expect(before.status).toBe(200)
      const etag = before.headers.get('ETag') ?? ''
      expect(etag).not.toBe('')

      const task2 = await seedTask(h.db, p, 'Two', 'in_progress')
      const moved = await call(h, t.secret, 'move_task', { task_id: task2, to_column: 'done' })
      expect(moved.isError).toBeFalsy()

      const after = await h.app.request(`${ORIGIN}/api/projects/${p}/devboard`, {
        headers: { Cookie: `__Host-hibana_session=${s1}`, 'If-None-Match': etag },
      })
      expect(after.status).toBe(200) // not a 304 — the change arrives for the desktop sync
      const text = await after.text()
      expect(text).toContain('"done"')
      expect((after.headers.get('ETag') ?? '')).not.toBe(etag)
    } finally {
      h.close()
    }
  })

  it('unknown columns are refused with the valid list; scope-isolated moves are NOT_FOUND', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write' })
      const a = await seedProject(h.db, t.userId, 'A')
      const b = await seedProject(h.db, t.userId, 'B')
      const taskA = await seedTask(h.db, a, 'In A')
      const taskB = await seedTask(h.db, b, 'In B')
      await h.db.execute('UPDATE mcp_grants SET project_scope = ? WHERE id = ?', ['selected', t.grantId])
      await h.db.execute('INSERT INTO mcp_grant_projects (grant_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?)', [t.grantId, a, t.userId, new Date().toISOString()])

      const bad = await call(h, t.secret, 'move_task', { task_id: taskA, to_column: 'In Progress' })
      expect(bad.isError).toBe(true)
      // The SDK's schema gate answers first with the valid list in the message
      // (our handler's own VALIDATION shape is the fallback for non-schema tools).
      expect(String(bad.structured.message ?? bad.text ?? '')).toContain('in_progress')

      const foreign = await call(h, t.secret, 'move_task', { task_id: taskB, to_column: 'done' })
      expect(foreign.isError).toBe(true)
      expect(foreign.structured.code).toBe('NOT_FOUND')

      const okMove = await call(h, t.secret, 'move_task', { task_id: taskA, to_column: 'done' })
      expect(okMove.isError, JSON.stringify(okMove.structured) + ' | ' + okMove.text).toBeFalsy()
    } finally {
      h.close()
    }
  })

  it('progress notes: the where-left-off log + the pinned note update (the end-of-session tool)', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { projects: 'write' })
      const p = await seedProject(h.db, t.userId, 'Noted')
      const out = await call(h, t.secret, 'add_progress_note', { project_id: p, note: 'Shipped the write tools. Next: approvals UI.' })
      expect(out.isError).toBeFalsy()
      const row = (await h.db.query<{ latest_note: string }>('SELECT latest_note FROM projects WHERE id = ?', [p]))[0]
      expect(row.latest_note).toBe('Shipped the write tools. Next: approvals UI.')
      const log = await h.db.query<{ note: string; actor: string | null }>('SELECT note, actor FROM project_history_log WHERE project_id = ? ORDER BY created_at DESC', [p])
      expect(log[0].note).toBe('Shipped the write tools. Next: approvals UI.')
      // §7.6: the agent's entry carries the grant's name (the UI's "by Agent" chip)
      expect(log[0].actor).toBe('Writer')
      // and get_project surfaces it to the reading agent too (the allowlisted shape)
      const pack = await call(h, t.secret, 'get_project', { project_id: p })
      expect(pack.isError).toBeFalsy()
      const entries = pack.structured.where_left_off_log as { note: string; actor: string | null }[]
      expect(entries[0].actor).toBe('Writer')
    } finally {
      h.close()
    }
  })

  it('hurdles: add + resolve through the same cores the UI uses', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { projects: 'write' })
      const p = await seedProject(h.db, t.userId, 'Hurdl3s')
      const added = await call(h, t.secret, 'add_hurdle', { project_id: p, text: 'API key expiry\nDisk quota' })
      expect(added.isError).toBeFalsy()
      const hurdleId = added.structured.id as string
      const rows = await h.db.query<{ text: string; status: string }>('SELECT text, status FROM hurdles WHERE project_id = ? ORDER BY sort_order', [p])
      expect(rows.map((r) => r.text)).toEqual(['API key expiry', 'Disk quota'])

      const solved = await call(h, t.secret, 'resolve_hurdle', { hurdle_id: hurdleId, status: 'solved' })
      expect(solved.isError).toBeFalsy()
      const after = (await h.db.query<{ status: string; solved_at: string | null }>('SELECT status, solved_at FROM hurdles WHERE id = ?', [hurdleId]))[0]
      expect(after.status).toBe('solved')
      expect(after.solved_at).not.toBeNull()
    } finally {
      h.close()
    }
  })

  it('concurrency (§8.4): a stale expected_updated_at answers CONFLICT with the current version', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write' })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Racy')
      const stale = '2020-01-01T00:00:00.000Z'
      const out = await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done', expected_updated_at: stale })
      expect(out.isError).toBe(true)
      expect(out.structured.code).toBe('CONFLICT')
      expect(typeof out.structured.current_updated_at).toBe('string')
    } finally {
      h.close()
    }
  })

  it('idempotency (§8.1): repeating a create key returns the first result, no duplicate', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write', projects: 'write' })
      const p = await seedProject(h.db, t.userId)
      const first = await call(h, t.secret, 'create_task', { project_id: p, title: 'Once', idempotency_key: 'k1' })
      expect(first.isError).toBeFalsy()
      const again = await call(h, t.secret, 'create_task', { project_id: p, title: 'Once', idempotency_key: 'k1' })
      expect(again.isError).toBeFalsy()
      expect(again.structured.id).toBe(first.structured.id)
      const rows = await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM dev_tasks WHERE project_id = ? AND title = ?', [p, 'Once'])
      expect(rows[0].n).toBe(1)
    } finally {
      h.close()
    }
  })

  it('dry-run writes nothing (§8.1)', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write', projects: 'write', todo: 'write' })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Dry', 'planned')
      const out = await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done', dry_run: true })
      expect(out.isError).toBeFalsy()
      expect(out.structured.dry_run).toBe(true)
      const row = (await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0]
      expect(row.status).toBe('planned') // untouched
    } finally {
      h.close()
    }
  })

  it('set_project_status follows the S3 flag + the lifecycle rules', async () => {
    const h = makeHarness()
    try {
      const off = await setupUser(h, { projects: 'write' })
      const p1 = await seedProject(h.db, off.userId, 'Flagged')
      // §6.1/§8.2: the flag gates VISIBILITY — the tool is not even listed
      const offTools = await toolsOf(h, off.secret)
      expect(offTools).not.toContain('set_project_status')
      const denied = await call(h, off.secret, 'set_project_status', { project_id: p1, action: 'set', status: 'queued' })
      expect(Boolean(denied.isError) || denied.raw.includes('"error"')).toBeTruthy() // refused either way

      const on = await setupUser(h, { projects: 'write' }, { allowStatus: true })
      const p2 = await seedProject(h.db, on.userId, 'Staged')
      const okSet = await call(h, on.secret, 'set_project_status', { project_id: p2, action: 'set', status: 'queued' })
      expect(okSet.isError).toBeFalsy()
      expect((await h.db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [p2]))[0].status).toBe('queued')
      const hist = await h.db.query<{ note: string; actor: string | null }>('SELECT note, actor FROM project_history_log WHERE project_id = ? ORDER BY created_at DESC LIMIT 1', [p2])
      expect(hist[0].note).toBe('Status → queued')
      expect(hist[0].actor).toBe('Writer') // §7.6 attribution on status changes too

      // revive demands an explicit target and only works from awaiting_dev
      const badRevive = await call(h, on.secret, 'set_project_status', { project_id: p2, action: 'revive', status: 'developing' })
      expect(badRevive.isError).toBe(true)
      await h.db.execute('UPDATE projects SET status = ? WHERE id = ?', ['awaiting_dev', p2])
      const okRevive = await call(h, on.secret, 'set_project_status', { project_id: p2, action: 'revive', status: 'developing' })
      expect(okRevive.isError).toBeFalsy()
      expect((await h.db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [p2]))[0].status).toBe('developing')
    } finally {
      h.close()
    }
  })

  it('the to-do family: create, list, complete', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { todo: 'write' })
      const created = await call(h, t.secret, 'create_todo', { title: 'Water the plants', quadrant: 2, due_date: '2026-12-01' })
      expect(created.isError).toBeFalsy()
      const id = created.structured.id as string
      const listed = await call(h, t.secret, 'list_todos', { done: false })
      expect((listed.structured.todos as { title: string }[]).some((x) => x.title === 'Water the plants')).toBe(true)
      const done = await call(h, t.secret, 'complete_todo', { todo_id: id })
      expect(done.isError).toBeFalsy()
      const row = (await h.db.query<{ done: number }>('SELECT done FROM sadhana_tasks WHERE id = ?', [id]))[0]
      expect(row.done).toBe(1)
    } finally {
      h.close()
    }
  })
})

describe('MCP approvals (Phase 4, §5.4/§7.5)', () => {
  it('an approval-mode write queues as pending_approval; approve applies it; get_change_status reports it', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write' }, { approval: 'approval' })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Queued move')

      const out = await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      expect(out.isError).toBeFalsy() // pending_approval is a RESULT, not an error
      expect(out.structured.status).toBe('pending_approval')
      const changeId = out.structured.change_id as string
      expect(typeof changeId).toBe('string')

      // nothing applied yet
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('in_progress')

      // the agent can poll its own change
      const status = await call(h, t.secret, 'get_change_status', { change_id: changeId })
      expect(status.structured.status).toBe('pending')

      // the inbox lists it; approve applies it
      const pending = await listPending(h.db, t.userId)
      expect(pending.length).toBe(1)
      expect(pending[0].tool).toBe('move_task')

      const verdict = await approvePending({ db: h.db } as never, t.userId, changeId)
      expect(verdict.state).toBe('applied')
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('done')

      const after = await call(h, t.secret, 'get_change_status', { change_id: changeId })
      expect(after.structured.status).toBe('approved')
    } finally {
      h.close()
    }
  })

  it('a dry-run never queues: it reports what would happen, including the approval mode', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write' }, { approval: 'approval' })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Never queued')

      const out = await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done', dry_run: true })
      expect(out.isError).toBeFalsy()
      expect(out.structured.dry_run).toBe(true)
      expect(out.structured.would_be_sent_to_approval).toBe(true)
      // nothing queued, nothing applied
      expect((await listPending(h.db, t.userId)).length).toBe(0)
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('in_progress')
    } finally {
      h.close()
    }
  })

  it('get_change_status is approval-mode-only (§8.2): a direct-mode token is refused even naming the tool by hand', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write' }) // direct mode
      const denied = await call(h, t.secret, 'get_change_status', { change_id: crypto.randomUUID() })
      // Refused either way: the SDK's registration gate answers unknown-tool
      // (never listed for direct grants), and the dispatcher's own belt-and-braces
      // check answers FORBIDDEN_AREA if it is ever reached.
      expect(Boolean(denied.isError) || denied.raw.includes('"error"') || denied.structured.code === 'FORBIDDEN_AREA').toBeTruthy()
      expect((await toolsOf(h, t.secret))).not.toContain('get_change_status')
    } finally {
      h.close()
    }
  })

  it('reject discards; a stale target conflicts instead of applying blind', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { tasks: 'write' }, { approval: 'approval' })
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Stale one')

      // queue a move carrying the current version
      const row = (await h.db.query<{ updated_at: string }>('SELECT updated_at FROM dev_tasks WHERE id = ?', [task]))[0]
      const out = await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done', expected_updated_at: row.updated_at })
      const changeId = out.structured.change_id as string

      // the target changes after the proposal
      await h.db.execute('UPDATE dev_tasks SET title = ?, updated_at = ? WHERE id = ?', ['Changed by human', new Date(Date.now() + 5000).toISOString(), task])

      const conflict = await approvePending({ db: h.db } as never, t.userId, changeId)
      expect(conflict.state).toBe('conflict')
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('in_progress') // still untouched

      // reject clears it
      expect(await rejectPending({ db: h.db } as never, t.userId, changeId)).toBe(true)
      expect((await listPending(h.db, t.userId)).length).toBe(0)
    } finally {
      h.close()
    }
  })

  it('reads never queue; a revoked grant cannot push its pending items through', async () => {
    const h = makeHarness()
    try {
      const t = await setupUser(h, { projects: 'read', tasks: 'write' }, { approval: 'approval' })
      const p = await seedProject(h.db, t.userId)
      const read = await call(h, t.secret, 'list_projects', {})
      expect(read.structured.count).toBe(1) // read went straight through

      const task = await seedTask(h.db, p, 'Never')
      const out = await call(h, t.secret, 'complete_task', { task_id: task })
      const changeId = out.structured.change_id as string

      // revoke the grant → the approval must refuse
      await h.db.execute('UPDATE mcp_grants SET revoked_at = ? WHERE id = ?', [new Date().toISOString(), t.grantId])
      const verdict = await approvePending({ db: h.db } as never, t.userId, changeId)
      expect(verdict.state).toBe('rejected-by-permissions')
      expect((await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task]))[0].status).toBe('in_progress')
    } finally {
      h.close()
    }
  })
})

describe('MCP delete (v2 §11: the SOFT path — V8: it ALWAYS pends for approval, even on direct-mode grants)', () => {
  it('off by default (DELETE_NOT_ALLOWED); on a DIRECT grant the delete PENDS — approve applies it, reject changes nothing (V8 both directions)', async () => {
    const h = makeHarness()
    try {
      const off = await setupUser(h, { projects: 'write', tasks: 'write' })
      const p0 = await seedProject(h.db, off.userId)
      // §10: the soft-delete verb gates VISIBILITY too
      const offTools = await toolsOf(h, off.secret)
      expect(offTools).not.toContain('delete_item')
      const denied = await call(h, off.secret, 'delete_item', { type: 'project', id: p0 })
      expect(Boolean(denied.isError) || denied.raw.includes('"error"')).toBeTruthy() // refused either way

      // A DIRECT-mode grant with the delete flag (legacy-derived soft_delete on
      // the write areas): every delete PENDS now (V8 supersedes v1's instant trash).
      const on = await setupUser(h, { projects: 'write', tasks: 'write', todo: 'write' }, { allowDelete: true })
      expect((await toolsOf(h, on.secret))).toContain('delete_item')
      const p = await seedProject(h.db, on.userId, 'Trashable')
      const task = await seedTask(h.db, p, 'Archivable', 'done')
      const todo = (await call(h, on.secret, 'create_todo', { title: 'Deletable' })).structured.id as string

      // task first (a trashed project's task would 404 — the scope rule)
      const delT = await call(h, on.secret, 'delete_item', { type: 'task', id: task })
      expect(delT.isError).toBeFalsy() // pending_approval is a RESULT, not an error
      expect(delT.structured.status).toBe('pending_approval')
      expect(typeof delT.structured.change_id).toBe('string')
      // nothing has been deleted yet — the item waits for the owner
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM dev_tasks WHERE id = ?', [task]))[0].n).toBe(1)
      // the approval inbox lists the proposal
      const pend = await listPending(h.db, on.userId)
      expect(pend.some((r) => r.tool === 'delete_item' && r.target_id === task)).toBe(true)
      // APPROVE → the task moves to the app's restorable archive (v1 core)
      const applied = await approvePending({ db: h.db } as never, on.userId, String(delT.structured.change_id))
      expect(applied.state).toBe('applied')
      const arch = (await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM project_archives WHERE id = ?', [task]))[0]
      expect(arch.n).toBe(1)
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM dev_tasks WHERE id = ?', [task]))[0].n).toBe(0)

      // REJECT → nothing happens to the target
      const delD = await call(h, on.secret, 'delete_item', { type: 'todo', id: todo })
      expect(delD.structured.status).toBe('pending_approval')
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [todo]))[0].deleted_at).toBeNull()
      await rejectPending({ db: h.db } as never, on.userId, String(delD.structured.change_id))
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [todo]))[0].deleted_at).toBeNull()

      // approve the project delete too — trash, exactly v1's module path
      const delP = await call(h, on.secret, 'delete_item', { type: 'project', id: p })
      expect(delP.structured.status).toBe('pending_approval')
      await approvePending({ db: h.db } as never, on.userId, String(delP.structured.change_id))
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM projects WHERE id = ?', [p]))[0].deleted_at).not.toBeNull()

      // hurdles/links are refused explicitly (the SDK's enum gate answers
      // with the valid types in the message; our handler's VALIDATION is the fallback)
      const nope = await call(h, on.secret, 'delete_item', { type: 'hurdle', id: crypto.randomUUID() })
      expect(nope.isError).toBe(true)
      expect(String(nope.structured.code ?? nope.text)).toContain('project')
    } finally {
      h.close()
    }
  })

  it('scoped deletes: a selected-projects grant deletes only inside its scope; the per-type area routing (a TASK delete checks the tasks area — v2 §7.3)', async () => {
    const h = makeHarness()
    try {
      // selected-projects grant with the delete flag: project A only
      const t = await setupUser(h, { projects: 'write', tasks: 'write' }, { allowDelete: true })
      const a = await seedProject(h.db, t.userId, 'Scope A')
      const b = await seedProject(h.db, t.userId, 'Scope B')
      const taskA = await seedTask(h.db, a, 'In A')
      const taskB = await seedTask(h.db, b, 'In B')
      await h.db.execute('UPDATE mcp_grants SET project_scope = ? WHERE id = ?', ['selected', t.grantId])
      await h.db.execute('INSERT INTO mcp_grant_projects (grant_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?)', [t.grantId, a, t.userId, new Date().toISOString()])

      // every delete PENDS (V8) — the in-scope task queues; the out-of-scope
      // one is NOT_FOUND at proposal time (no leak)
      const delA = await call(h, t.secret, 'delete_item', { type: 'task', id: taskA })
      expect(delA.isError).toBeFalsy()
      expect(delA.structured.status).toBe('pending_approval')
      const delB = await call(h, t.secret, 'delete_item', { type: 'task', id: taskB })
      expect(delB.isError).toBe(true)
      expect(delB.structured.code).toBe('NOT_FOUND')
      // approve the in-scope one → the archive shelf (v1 core)
      await approvePending({ db: h.db } as never, t.userId, String(delA.structured.change_id))
      expect((await h.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM project_archives WHERE id = ?', [taskA]))[0].n).toBe(1)

      // the in-scope project queues then trashes on approval; the out-of-scope one is NOT_FOUND
      const delP = await call(h, t.secret, 'delete_item', { type: 'project', id: a })
      expect(delP.structured.status).toBe('pending_approval')
      await approvePending({ db: h.db } as never, t.userId, String(delP.structured.change_id))
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM projects WHERE id = ?', [a]))[0].deleted_at).not.toBeNull()
      const delPB = await call(h, t.secret, 'delete_item', { type: 'project', id: b })
      expect(delPB.isError).toBe(true)
      expect(delPB.structured.code).toBe('NOT_FOUND')

      // a projects-only grant cannot delete a to-do (the todo AREA gates it)…
      const todoId = crypto.randomUUID()
      const now = new Date().toISOString()
      await h.db.execute(
        "INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, fuzzy, due_date, due_time, recurring, recur_type, recur_config, recur_last, created_at, updated_at) VALUES (?, ?, 1, 'Foreign todo', '', '', NULL, NULL, NULL, 0, NULL, '', NULL, ?, ?)",
        [todoId, t.userId, now, now],
      )
      const delTodo = await call(h, t.secret, 'delete_item', { type: 'todo', id: todoId })
      expect(delTodo.isError).toBe(true)
      expect(delTodo.structured.code).toBe('FORBIDDEN_AREA')

      // …while a todo-area grant with the flag can (and cannot touch projects)
      const td = await setupUser(h, { todo: 'write' }, { allowDelete: true })
      const ownTodoId = crypto.randomUUID()
      await h.db.execute(
        "INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, fuzzy, due_date, due_time, recurring, recur_type, recur_config, recur_last, created_at, updated_at) VALUES (?, ?, 1, 'Own todo', '', '', NULL, NULL, NULL, 0, NULL, '', NULL, ?, ?)",
        [ownTodoId, td.userId, now, now],
      )
      const delOwn = await call(h, td.secret, 'delete_item', { type: 'todo', id: ownTodoId })
      expect(delOwn.isError).toBeFalsy()
      expect(delOwn.structured.status).toBe('pending_approval')
      await approvePending({ db: h.db } as never, td.userId, String(delOwn.structured.change_id))
      expect((await h.db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM sadhana_tasks WHERE id = ?', [ownTodoId]))[0].deleted_at).not.toBeNull()
      const delProj = await call(h, td.secret, 'delete_item', { type: 'project', id: b })
      expect(delProj.isError).toBe(true)
      expect(delProj.structured.code).toBe('FORBIDDEN_AREA')
    } finally {
      h.close()
    }
  })
})
