// src/tests/mcp-activity.test.ts — MCP v2 Phase 3: the admin API v2
// (HIBANA-MCP-TOKENS-SPEC.md §12): the verb-matrix grant endpoints, the MERGED
// activity timeline (journal agent+user rows + audit reads/denials, newest-first,
// cursor-paginated, filtered by actor/grantId/area/kind/result/date), the undo
// endpoint's 200/409/410/404 wire contract, and /overview's reversibleNow badge.
//
// Real /mcp calls for the agent pipeline (the move that journals + audits), real
// web routes for the user rows, directly-stamped journal rows where the merge
// order itself is the pin — the mcp-journal.test.ts harness pattern.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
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

type Headers = Record<string, string>

async function authed(db: Db, userId: string): Promise<Headers> {
  const token = await createSession(db, userId)
  return { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN }
}

const json = (body: unknown) => JSON.stringify(body)

async function call(h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await h.app.request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  expect(res.status).toBe(200)
  const text = await res.text()
  const line = text.split('\n').find((l) => l.startsWith('data:')) ?? text
  return JSON.parse(line.slice(5).trim()) as Record<string, unknown>
}

async function seedProject(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'P', '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, now, now],
  )
  return id
}

async function seedTask(db: Db, projectId: string, title: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 3, ?, ?)',
    [id, projectId, title, 'in_progress', 'high', now, now],
  )
  return id
}

/** A grant straight from the verb matrix + its token secret. */
async function setupGrant(h: Harness, verbs: VerbInput, approval: 'direct' | 'approval' = 'direct') {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const grantId = await createGrant(h.db, userId, { name: 'Matrix tester', verbs, scope: 'all', approval, expiryDays: 0 })
  const created = await createToken(h.db, userId, grantId)
  return { userId, grantId, secret: created!.secret }
}

/** Directly-stamped journal rows (deterministic merge-order fixtures). */
async function seedJournalAction(db: Db, userId: string, over: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID()
  const cols = { id, user_id: userId, actor_type: 'agent', actor_label: 'g', grant_id: null, grant_name: null,
    tool: 'update_task', kind: 'update', area: 'tasks', target_type: 'task', target_id: null, project_id: null,
    before_json: null, after_json: null, after_version: null, summary: 'fixture', undo_state: 'done',
    undone_by_action: null, created_at: new Date().toISOString(), undo_expires_at: null, ...over }
  const keys = Object.keys(cols)
  await db.execute(
    `INSERT INTO mcp_actions (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    keys.map((k) => (cols as Record<string, unknown>)[k]),
  )
  return id
}

interface Entry {
  id: string
  source: 'journal' | 'audit'
  actorType: string
  actorLabel: string
  grantId: string | null
  grantName: string | null
  tool: string
  kind: string | null
  area: string | null
  result: string
  summary: string
  createdAt: string
  undoState: string | null
}

async function activity(h: Harness, headers: Headers, query = ''): Promise<{ entries: Entry[]; nextCursor: string | null }> {
  const res = await h.app.request(`${ORIGIN}/api/mcp-settings/activity${query}`, { headers })
  expect(res.status).toBe(200)
  return (await res.json()) as { entries: Entry[]; nextCursor: string | null }
}

describe('MCP v2 Phase 3: the admin grants API speaks the verb matrix (§12)', () => {
  it('POST /grants accepts the sparse matrix and returns it NORMALIZED (T1 + §7.3 + V9 enforced)', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const res = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers: h1,
        body: json({
          name: 'Least privilege',
          verbs: {
            tasks: { read: true, write: true },
            projects: { hard_delete: true }, // V9 — dropped, projects are never hard-deletable
            calendar: { write: true },       // §7.3 — calendar is read-only, write dropped
            todo: { write: true },           // T1 — write needs read, dropped (never MORE permissive)
          },
          scope: 'all', expiryDays: 0,
        }),
      })
      expect(res.status).toBe(201)
      const body = (await res.json()) as { id: string; verbs: Record<string, Record<string, boolean>> }
      expect(body.verbs.tasks).toMatchObject({ read: true, write: true, soft_delete: false, hard_delete: false })
      expect(body.verbs.projects.hard_delete).toBe(false)
      expect(body.verbs.calendar.write).toBe(false)
      expect(body.verbs.todo.write).toBe(false)

      const detail = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${body.id}/detail`, { headers: h1 })
      const d = (await detail.json()) as { verbs: Record<string, Record<string, boolean>>; areas: Record<string, string> }
      expect(d.verbs.tasks.write).toBe(true)
      expect(d.areas.tasks).toBe('write') // the v1 view stays in sync (T2 both-columns)
      const list = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, { headers: h1 })
      const listed = (await list.json()) as { grants: { id: string; verbs: Record<string, Record<string, boolean>> }[] }
      expect(listed.grants.find((g) => g.id === body.id)!.verbs.tasks.write).toBe(true)
    } finally {
      h.close()
    }
  })

  it('a non-boolean verb value is invalid_input (fail closed at the schema); the legacy level input still derives', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const bad = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers: h1,
        body: json({ name: 'X', verbs: { tasks: { read: 'yes' } }, scope: 'all', expiryDays: 0 }),
      })
      expect(bad.status).toBe(400)

      // The v1 editor's shape keeps working until Phase 4 replaces it (T2).
      const legacy = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers: h1,
        body: json({ name: 'Kanban classic', preset: 'kanban', scope: 'all', expiryDays: 0 }),
      })
      const { verbs } = (await legacy.json()) as { verbs: Record<string, Record<string, boolean>> }
      expect(verbs.projects).toMatchObject({ read: true, write: true })
      expect(verbs.tasks).toMatchObject({ read: true, write: true })
      expect(verbs.notes.write).toBe(false)
    } finally {
      h.close()
    }
  })

  it('PATCH with the matrix is live on the next MCP request; the response carries the normalized result', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true } })
      const h1 = await authed(h.db, t.userId)
      const res = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${t.grantId}`, {
        method: 'PATCH', headers: h1,
        body: json({ name: 'Matrix tester', verbs: { tasks: { read: true, write: true } }, scope: 'all', expiryDays: 0 }),
      })
      expect(res.status).toBe(200)
      const { verbs } = (await res.json()) as { verbs: Record<string, Record<string, boolean>> }
      expect(verbs.tasks.write).toBe(true)

      const out = await call(h, t.secret, 'move_task', { task_id: 'irrelevant', to_column: 'done' })
      expect((out.result as Record<string, unknown>).code).not.toBe('FORBIDDEN_AREA') // the write verb is live
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: the merged activity timeline (§12)', () => {
  it('merges journal agent+user rows with audit reads/denials — newest-first, no double rows', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true }, tasks: { read: true, write: true } })
      const h1 = await authed(h.db, t.userId)
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Fix login')
      await call(h, t.secret, 'list_tasks', {})                       // audit ok read — shows
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' }) // journal row — its ok-audit-row is dropped
      await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 'N', content: 'c' }) }) // user row

      const { entries } = await activity(h, h1)
      // the move appears ONCE (the journal row), the read shows, the user row shows
      expect(entries.filter((e) => e.tool === 'move_task')).toHaveLength(1)
      expect(entries[0].tool === 'move_task' ? entries[0].source : 'journal').toBe('journal')
      const move = entries.find((e) => e.tool === 'move_task')!
      expect(move.source).toBe('journal')
      expect(move.actorType).toBe('agent')
      expect(move.actorLabel).toBe('Matrix tester')
      expect(move.grantName).toBe('Matrix tester')
      expect(move.kind).toBe('move')
      expect(move.undoState).toBe('open')
      const read = entries.find((e) => e.tool === 'list_tasks')!
      expect(read.source).toBe('audit')
      expect(read.result).toBe('ok')
      expect(read.actorType).toBe('agent')
      const userRow = entries.find((e) => e.actorType === 'user')!
      expect(userRow.source).toBe('journal')
      expect(userRow.actorLabel).toBe('You (web)')
      // newest-first across all three sources
      for (let i = 1; i < entries.length; i++) expect(entries[i - 1].createdAt >= entries[i].createdAt).toBe(true)
    } finally {
      h.close()
    }
  })

  it('denials show; a denied mutating call appears once (audit row — the journal never ran)', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true }, tasks: { read: true, write: true } })
      const h1 = await authed(h.db, t.userId)
      // A VISIBLE write tool denied at authorize time: the target does not exist
      // (NOT_FOUND is a denial — the audit row records it; nothing journaled).
      await call(h, t.secret, 'move_task', { task_id: crypto.randomUUID(), to_column: 'done' })

      const { entries } = await activity(h, h1)
      const denied = entries.find((e) => e.tool === 'move_task')!
      expect(denied.source).toBe('audit')
      expect(denied.result).toBe('denied')
      expect(entries.filter((e) => e.tool === 'move_task')).toHaveLength(1)
    } finally {
      h.close()
    }
  })

  it('the filters: actor, grantId, area, kind, result, and the date window', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true }, tasks: { read: true, write: true } })
      const h1 = await authed(h.db, t.userId)
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'T')
      await call(h, t.secret, 'list_tasks', {})
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      await h.app.request(`${ORIGIN}/api/vault/notes`, { method: 'POST', headers: h1, body: json({ title: 'N', content: 'c' }) })

      const agent = (await activity(h, h1, '?actor=agent')).entries
      expect(agent.every((e) => e.actorType === 'agent')).toBe(true)
      const user = (await activity(h, h1, '?actor=user')).entries
      expect(user).toHaveLength(1)
      expect(user[0].tool).toBe('POST /api/vault/notes')

      const byGrant = (await activity(h, h1, `?grantId=${t.grantId}`)).entries
      expect(byGrant.every((e) => e.grantId === t.grantId)).toBe(true)
      expect(byGrant.length).toBeGreaterThan(0)

      const byArea = (await activity(h, h1, '?area=tasks')).entries
      expect(byArea.every((e) => e.area === 'tasks' && e.source === 'journal')).toBe(true) // audit rows carry no area
      const byKind = (await activity(h, h1, '?kind=move')).entries
      expect(byKind.map((e) => e.tool)).toEqual(['move_task'])

      const reads = (await activity(h, h1, '?result=ok')).entries
      expect(reads.every((e) => e.result === 'ok')).toBe(true)
      expect(reads.some((e) => e.tool === 'list_tasks')).toBe(true) // the read audit row
      expect(reads.some((e) => e.tool === 'move_task' && e.source === 'audit')).toBe(false) // no duplicate
      expect(reads.some((e) => e.tool === 'move_task' && e.source === 'journal')).toBe(true)

      const past = new Date(Date.now() - 60_000).toISOString()
      expect((await activity(h, h1, `?to=${encodeURIComponent(past)}`)).entries).toHaveLength(0)
      const future = new Date(Date.now() + 60_000).toISOString()
      expect((await activity(h, h1, `?from=${encodeURIComponent(past)}&to=${encodeURIComponent(future)}`)).entries.length).toBeGreaterThan(0)
    } finally {
      h.close()
    }
  })

  it('cursor pagination walks the merged feed newest-first and terminates', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      const ids: string[] = []
      for (let i = 0; i < 5; i++) {
        ids.push(await seedJournalAction(h.db, u, { created_at: new Date(Date.now() - (5 - i) * 1000).toISOString(), summary: `s${i}` }))
      }
      const seen: string[] = []
      let cursor: string | null = null
      for (let page = 0; page < 5; page++) {
        const out = await activity(h, h1, `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
        seen.push(...out.entries.map((e) => e.id))
        if (!out.nextCursor) break
        cursor = out.nextCursor
      }
      expect(seen).toHaveLength(5)
      expect(new Set(seen).size).toBe(5) // no repeats
      const stamps = (await activity(h, h1, '?limit=100')).entries.map((e) => e.createdAt)
      expect([...stamps].sort().reverse()).toEqual(stamps) // the walk matched the true newest-first order
    } finally {
      h.close()
    }
  })
})

describe('MCP v2 Phase 3: POST /activity/:id/undo (§12) + the reversibleNow badge', () => {
  it('200 restored: a real agent move undoes through the core; the row flips done and a kind=undo row chains', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true }, tasks: { read: true, write: true } })
      const h1 = await authed(h.db, t.userId)
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Undo me')
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })

      const before = (await (await h.app.request(`${ORIGIN}/api/mcp-settings/overview`, { headers: h1 })).json()) as { reversibleNow: number }
      expect(before.reversibleNow).toBe(1) // the badge (§12) counts the open window

      const moveRow = (await activity(h, h1)).entries.find((e) => e.tool === 'move_task')!
      const undo = await h.app.request(`${ORIGIN}/api/mcp-settings/activity/${moveRow.id}/undo`, { method: 'POST', headers: h1, body: json({}) })
      expect(undo.status).toBe(200)
      const body = (await undo.json()) as { state: string; detail: string; undoActionId: string }
      expect(body.state).toBe('restored')
      const after = await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task])
      expect(after[0].status).toBe('in_progress') // the move rolled back

      const rows = await h.db.query<{ kind: string; undo_state: string; undone_by_action: string | null }>(
        'SELECT kind, undo_state, undone_by_action FROM mcp_actions WHERE user_id = ? ORDER BY created_at DESC',
        [t.userId],
      )
      expect(rows.find((r) => r.kind === 'move')!.undo_state).toBe('done')
      const undoRow = rows.find((r) => r.kind === 'undo')!
      expect(undoRow.undo_state).toBe('open') // the force-of-nature chain: the undo is itself undoable
    } finally {
      h.close()
    }
  })

  it('409 conflict answers WHAT changed since; force restores anyway (and is itself undoable)', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true }, tasks: { read: true, write: true } })
      const h1 = await authed(h.db, t.userId)
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'Conflicted')
      await call(h, t.secret, 'move_task', { task_id: task, to_column: 'done' })
      // the owner touches the item AFTER the agent write — the version moved
      await h.app.request(`${ORIGIN}/api/devtasks/${task}`, { method: 'PATCH', headers: h1, body: json({ priority: 'low' }) })

      const moveRow = (await activity(h, h1, '?area=tasks&kind=move')).entries.find((e) => e.tool === 'move_task')!
      const conflict = await h.app.request(`${ORIGIN}/api/mcp-settings/activity/${moveRow.id}/undo`, { method: 'POST', headers: h1, body: json({}) })
      expect(conflict.status).toBe(409)
      const c = (await conflict.json()) as { state: string; currentVersion: string | null; changed: Record<string, unknown> | null }
      expect(c.state).toBe('conflict')
      expect(c.currentVersion).toBeTruthy()
      // The Phase-2 core's WHAT-CHANGED diff covers the action's own fields — the
      // version stamp the web PATCH moved is the honest report here (the priority
      // edit lives on the item, outside the move's own field set).
      expect(Object.keys(c.changed ?? {})).toContain('updated_at')

      const forced = await h.app.request(`${ORIGIN}/api/mcp-settings/activity/${moveRow.id}/undo`, { method: 'POST', headers: h1, body: json({ force: true }) })
      expect(forced.status).toBe(200)
      const status = await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [task])
      expect(status[0].status).toBe('in_progress')
    } finally {
      h.close()
    }
  })

  it('410 for user rows (attribution-only, T7) and for expired windows; 404 for a gone entry', async () => {
    const h = makeHarness()
    try {
      const t = await setupGrant(h, { projects: { read: true }, tasks: { read: true, write: true } })
      const h1 = await authed(h.db, t.userId)
      const p = await seedProject(h.db, t.userId)
      const task = await seedTask(h.db, p, 'User row')
      await h.app.request(`${ORIGIN}/api/devtasks/${task}`, { method: 'PATCH', headers: h1, body: json({ title: 'User edit' }) }) // user row

      const userRow = (await activity(h, h1, '?actor=user')).entries[0]
      const refused = await h.app.request(`${ORIGIN}/api/mcp-settings/activity/${userRow.id}/undo`, { method: 'POST', headers: h1, body: json({}) })
      expect(refused.status).toBe(410)
      expect(((await refused.json()) as { state: string }).state).toBe('not_undoable')

      const expiredId = await seedJournalAction(h.db, t.userId, { undo_state: 'open', undo_expires_at: new Date(Date.now() - 1000).toISOString() })
      const expired = await h.app.request(`${ORIGIN}/api/mcp-settings/activity/${expiredId}/undo`, { method: 'POST', headers: h1, body: json({}) })
      expect(expired.status).toBe(410)
      expect(((await expired.json()) as { state: string }).state).toBe('expired')

      const gone = await h.app.request(`${ORIGIN}/api/mcp-settings/activity/${crypto.randomUUID()}/undo`, { method: 'POST', headers: h1, body: json({}) })
      expect(gone.status).toBe(404)
    } finally {
      h.close()
    }
  })

  it('reversibleNow: open+conflicted in-window rows count; done/expired rows do not', async () => {
    const h = makeHarness()
    try {
      const u = await makeUser(h.db)
      const h1 = await authed(h.db, u)
      await seedJournalAction(h.db, u, { undo_state: 'open', undo_expires_at: new Date(Date.now() + 3600_000).toISOString() })
      await seedJournalAction(h.db, u, { undo_state: 'conflicted', undo_expires_at: new Date(Date.now() + 3600_000).toISOString() })
      await seedJournalAction(h.db, u, { undo_state: 'done', undo_expires_at: new Date(Date.now() + 3600_000).toISOString() })
      await seedJournalAction(h.db, u, { undo_state: 'open', undo_expires_at: new Date(Date.now() - 1000).toISOString() })
      const overview = (await (await h.app.request(`${ORIGIN}/api/mcp-settings/overview`, { headers: h1 })).json()) as { reversibleNow: number }
      expect(overview.reversibleNow).toBe(2)
    } finally {
      h.close()
    }
  })
})
