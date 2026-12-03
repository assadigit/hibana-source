// src/tests/mcp-e2e-regression.test.ts — the regression tests for the product
// bugs the MCP E2E round caught (HIBANA-MCP-E2E-TEST-SPEC §0.5: every product
// fix ships with the test that would have caught it).
//
//   R1  whoami/search answer for grants with NO projects/tasks read (area-less,
//       notes-only, global-only) — they are "Always available" (§8.2/§7.7).
//   R2  list_todos is a READ (the README matrix): visible + callable with todo
//       level 'read', not just write.
//   R3  move_task accepts case-insensitive column names (§8.2) and still lists
//       the valid columns for unknown ones.
//   R4  get_project carries `truncated` — true exactly when the full history
//       exceeds the returned window (§8.2 changelog flag).
//   R5  cursor pagination: keyset walking yields every row once, no dupes/gaps.
//   R6  delete_item supports note + idea types (trash, restorable, area-routed).
//   R7  approval: a proposal whose target moved while pending answers
//       'conflict' even when the agent sent NO expected_updated_at (§7.5) —
//       the version is captured server-side at proposal time.
//   R8  create_project: works for all-projects write grants; refused for
//       project-limited ones (§8.2).
//   R9  pending approval items carry the target's TITLE (§7.5: "Move task
//       'Fix login' from X to Y").

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import { listPending, approvePending } from '../routes/mcp/approvals'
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

async function call(h: Harness, secret: string, name: string, args: Record<string, unknown>) {
  const res = await h.app.request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  expect(res.status).toBe(200)
  const text = await res.text()
  const line = text.split('\n').find((l) => l.startsWith('data:')) ?? text
  const body = JSON.parse(line.slice(5).trim()) as { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] }; error?: { message?: string } }
  const flat: Record<string, unknown> = { ...(body.result?.structuredContent ?? {}) }
  const contentText = body.result?.content?.find((c) => 'text' in c)?.text ?? ''
  if (!Object.keys(flat).length && contentText) {
    try { Object.assign(flat, JSON.parse(contentText)) } catch { flat.message = contentText }
  }
  // a JSON-RPC level error (unknown/hidden tool) surfaces as a denied call
  if (body.error) { flat.code = flat.code ?? 'UNKNOWN_TOOL'; flat.message = body.error.message ?? 'refused'; }
  return { isError: body.result?.isError === true || !!body.error, structured: flat, text: contentText }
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

async function setupUser(h: Harness, areas: Record<string, string>, opts: { approval?: 'direct' | 'approval'; allowDelete?: boolean; scope?: 'all' | 'selected'; projectIds?: string[] } = {}) {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const grantId = await createGrant(h.db, userId, {
    name: 'Regress', areas: areas as never, scope: opts.scope ?? 'all', projectIds: opts.projectIds,
    approval: opts.approval ?? 'direct', allowDelete: opts.allowDelete ?? false, allowStatusChange: false, expiryDays: 0,
  })
  const created = await createToken(h.db, userId, grantId)
  return { userId, secret: created!.secret, grantId }
}

async function seedProject(db: Db, userId: string, title: string, over: Record<string, unknown> = {}): Promise<string> {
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

describe('MCP E2E regressions (the fixes the E2E round forced)', () => {
  it('R1: whoami + search answer for grants with no projects/tasks read (always-available tools)', async () => {
    const h = makeHarness()
    try {
      const cases: Record<string, string>[] = [{}, { notes: 'write' }, { todo: 'read', ideas: 'read', notes: 'read', calendar: 'read' }]
      for (const areas of cases) {
        const u = await setupUser(h, areas)
        const who = await call(h, u.secret, 'whoami', {})
        expect(who.isError).toBeFalsy()
        expect(who.structured.healthy).toBe(true)
        const search = await call(h, u.secret, 'search', { q: 'anything' })
        expect(search.isError).toBeFalsy()
        expect(search.structured.count).toBe(0)
      }
    } finally {
      h.close()
    }
  })

  it('R2: list_todos is a READ — visible and callable with todo level read', async () => {
    const h = makeHarness()
    try {
      const ro = await setupUser(h, { todo: 'read' })
      const tools = await toolsOf(h, ro.secret)
      expect(tools).toContain('list_todos')
      const listed = await call(h, ro.secret, 'list_todos', {})
      expect(listed.isError).toBeFalsy()
      // write tools stay hidden at read level
      expect(tools).not.toContain('create_todo')
      expect(tools).not.toContain('complete_todo')
    } finally {
      h.close()
    }
  })

  it('R3: move_task accepts case-insensitive column names; unknown columns list the valid ones', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'write', tasks: 'write' })
      const p = await seedProject(h.db, u.userId, 'Case')
      const t = await seedTask(h.db, p, 'Task', 'planned')
      const ci = await call(h, u.secret, 'move_task', { task_id: t, to_column: 'IN_PROGRESS' })
      expect(ci.isError).toBeFalsy()
      const row = (await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [t]))[0]
      expect(row.status).toBe('in_progress')
      const unknown = await call(h, u.secret, 'move_task', { task_id: t, to_column: 'In Processing' })
      expect(unknown.isError).toBe(true)
      expect(unknown.structured.code).toBe('VALIDATION')
      expect(String(unknown.structured.message)).toMatch(/idea.*bug.*planned.*in_progress.*done/)
    } finally {
      h.close()
    }
  })

  it('R4: get_project reports truncated=true exactly when the history exceeds the window', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'read' })
      const p = await seedProject(h.db, u.userId, 'Logs')
      for (let i = 0; i < 12; i++) {
        await h.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)', [
          crypto.randomUUID(), p, `entry ${i}`, new Date(Date.now() + i * 1000).toISOString(),
        ])
      }
      const small = await call(h, u.secret, 'get_project', { project_id: p })
      expect(small.structured.truncated).toBe(true) // 12 entries > the 10-entry default window
      expect((small.structured.where_left_off_log as unknown[]).length).toBe(10)
      const big = await call(h, u.secret, 'get_project', { project_id: p, include_changelog: true })
      expect((big.structured.where_left_off_log as unknown[]).length).toBe(12)
      expect(big.structured.truncated).toBe(false) // everything fits the 50-entry changelog window
    } finally {
      h.close()
    }
  })

  it('R5: cursor pagination walks every task exactly once (no dupes, no gaps)', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'read', tasks: 'read' })
      const p = await seedProject(h.db, u.userId, 'Pager')
      for (let i = 0; i < 7; i++) {
        await h.db.execute('INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)', [
          crypto.randomUUID(), p, `task ${i}`, 'planned', 'medium', new Date(Date.now() + i * 50).toISOString(), new Date(Date.now() + i * 50).toISOString(),
        ])
      }
      const seen: string[] = []
      let cursor: string | null | undefined = undefined
      let pages = 0
      do {
        const args: Record<string, unknown> = { project_id: p, limit: 3 }
        if (cursor) args.cursor = cursor
        const page = await call(h, u.secret, 'list_tasks', args)
        expect(page.isError).toBeFalsy()
        seen.push(...(page.structured.tasks as { id: string }[]).map((t) => t.id))
        cursor = (page.structured.next_cursor as string | null) ?? null
        pages++
      } while (cursor && pages < 10)
      expect(seen.length).toBe(7)
      expect(new Set(seen).size).toBe(7)
      // a garbage cursor is a clean VALIDATION, never a crash
      const bad = await call(h, u.secret, 'list_tasks', { project_id: p, cursor: 'not-a-cursor!' })
      expect(bad.isError).toBe(true)
      expect(bad.structured.code).toBe('VALIDATION')
    } finally {
      h.close()
    }
  })

  it('R6: delete_item supports notes and ideas (v2: the soft path ALWAYS pends, approve applies the trash; area-routed)', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { notes: 'write', ideas: 'write' }, { allowDelete: true })
      // note
      const note = (await h.db.execute('INSERT INTO vault_notes (id, user_id, title, content, tags, starred, created_at, updated_at) VALUES (?, ?, ?, ?, \'\', 0, ?, ?) RETURNING id', [crypto.randomUUID(), u.userId, 'N', 'x', new Date().toISOString(), new Date().toISOString()]))
      const noteId = (await h.db.query<{ id: string }>('SELECT id FROM vault_notes WHERE user_id = ?', [u.userId]))[0].id
      void note
      const delNote = await call(h, u.secret, 'delete_item', { type: 'note', id: noteId })
      expect(delNote.isError).toBeFalsy() // V8: pending_approval is a RESULT, not an error
      expect(delNote.structured.status).toBe('pending_approval')
      expect((await h.db.query<{ d: number }>('SELECT deleted_at IS NOT NULL AS d FROM vault_notes WHERE id = ?', [noteId]))[0].d).toBe(0) // untouched while pending
      await approvePending({ db: h.db } as never, u.userId, String(delNote.structured.change_id))
      const nRow = (await h.db.query<{ d: number }>('SELECT deleted_at IS NOT NULL AS d FROM vault_notes WHERE id = ?', [noteId]))[0]
      expect(nRow.d).toBe(1) // approved → the module trash
      // idea
      const ideaId = await seedProject(h.db, u.userId, 'An idea', { status: 'spark' })
      const delIdea = await call(h, u.secret, 'delete_item', { type: 'idea', id: ideaId })
      expect(delIdea.isError).toBeFalsy()
      await approvePending({ db: h.db } as never, u.userId, String(delIdea.structured.change_id))
      const iRow = (await h.db.query<{ d: number }>('SELECT deleted_at IS NOT NULL AS d FROM projects WHERE id = ?', [ideaId]))[0]
      expect(iRow.d).toBe(1)
      // area routing: a NOTES-only grant cannot delete an idea (needs the ideas area)
      const noteOnly = await setupUser(h, { notes: 'write' }, { allowDelete: true })
      const idea2 = await seedProject(h.db, noteOnly.userId, 'Other idea', { status: 'spark' })
      const denied = await call(h, noteOnly.secret, 'delete_item', { type: 'idea', id: idea2 })
      expect(denied.isError).toBe(true)
    } finally {
      h.close()
    }
  })

  it('R7: an approval whose target moved answers conflict even without an agent-sent version (§7.5)', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'write', tasks: 'write' }, { approval: 'approval' })
      const p = await seedProject(h.db, u.userId, 'Stale')
      const t = await seedTask(h.db, p, 'The task', 'planned')
      // the agent proposes WITHOUT expected_updated_at
      const prop = await call(h, u.secret, 'move_task', { task_id: t, to_column: 'in_progress' })
      expect(prop.structured.status).toBe('pending_approval')
      // the owner moves the task in the UI (the web path) while it is pending
      await h.app.request(`${ORIGIN}/api/devtasks/${t}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Authorization: 'Bearer none', Cookie: await sessionCookie(h, u.userId) },
        body: JSON.stringify({ status: 'done' }),
      })
      const approve = await approvePending({ db: h.db } as never, u.userId, String(prop.structured.change_id))
      expect(approve.state).toBe('conflict')
      // nothing silently applied: the task keeps the owner's column
      const row = (await h.db.query<{ status: string }>('SELECT status FROM dev_tasks WHERE id = ?', [t]))[0]
      expect(row.status).toBe('done')
    } finally {
      h.close()
    }
  })

  it('R8: create_project works for all-projects write grants and is refused for scoped ones', async () => {
    const h = makeHarness()
    try {
      const all = await setupUser(h, { projects: 'write' })
      const created = await call(h, all.secret, 'create_project', { title: 'Made by agent' })
      expect(created.isError).toBeFalsy()
      const row = (await h.db.query<{ status: string; title: string }>('SELECT status, title FROM projects WHERE user_id = ? AND title = ?', [all.userId, 'Made by agent']))[0]
      expect(row.status).toBe('planning')
      const p = await seedProject(h.db, all.userId, 'Scoped anchor')
      const scoped = await setupUser(h, { projects: 'write', tasks: 'write' }, { scope: 'selected', projectIds: [p] })
      const refused = await call(h, scoped.secret, 'create_project', { title: 'Should not exist' })
      expect(refused.isError).toBe(true)
      // hidden tool → the same safe unknown-tool refusal as any unregistered name (F16 semantics)
      expect(['FORBIDDEN_AREA', 'NOT_FOUND', 'UNKNOWN_TOOL']).toContain(refused.structured.code)
      const tools = await toolsOf(h, scoped.secret)
      expect(tools).not.toContain('create_project')
    } finally {
      h.close()
    }
  })

  it('R11: refresh-token reuse revokes the whole OAuth family (§10.1)', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'read' })
      const { issueTokenPair, rotateRefreshToken } = await import('../services/mcp/oauth')
      const pair1 = await issueTokenPair(h.db, { userId: u.userId, clientId: 'e2e-client', grantId: u.grantId })
      const pair2 = await rotateRefreshToken(h.db, pair1.refreshToken)
      expect('error' in pair2).toBe(false)
      // the OLD access token retired at rotation (one live pair per row)
      const { authenticateAccessToken } = await import('../services/mcp/oauth')
      expect(await authenticateAccessToken(h.db, pair1.accessToken)).toBeNull()
      // the new pair is alive before the replay
      expect(await authenticateAccessToken(h.db, (pair2 as { accessToken: string }).accessToken)).not.toBeNull()
      // replaying the OLD refresh token → rejected AND the family revoked
      const replay = await rotateRefreshToken(h.db, pair1.refreshToken)
      expect('error' in replay).toBe(true)
      expect(await authenticateAccessToken(h.db, (pair2 as { accessToken: string }).accessToken)).toBeNull()
      // and the rotated (current) refresh token is dead too
      const afterReplay = await rotateRefreshToken(h.db, (pair2 as { refreshToken: string }).refreshToken)
      expect('error' in afterReplay).toBe(true)
    } finally {
      h.close()
    }
  })

  it('R10: add_progress_note pin_as_latest=false logs without moving the pin', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'write' })
      const p = await seedProject(h.db, u.userId, 'Pin test')
      const pin = await call(h, u.secret, 'add_progress_note', { project_id: p, note: 'THE PIN' })
      expect(pin.isError).toBeFalsy()
      const logOnly = await call(h, u.secret, 'add_progress_note', { project_id: p, note: 'log-only entry', pin_as_latest: false })
      expect(logOnly.isError).toBeFalsy()
      const row = (await h.db.query<{ latest_note: string }>('SELECT latest_note FROM projects WHERE id = ?', [p]))[0]
      expect(row.latest_note).toBe('THE PIN')
      const hist = await h.db.query<{ note: string }>('SELECT note FROM project_history_log WHERE project_id = ? ORDER BY created_at DESC LIMIT 1', [p])
      expect(hist[0].note).toBe('log-only entry')
    } finally {
      h.close()
    }
  })

  it('R9: pending approval items carry the target title (the §7.5 plain sentence)', async () => {
    const h = makeHarness()
    try {
      const u = await setupUser(h, { projects: 'write', tasks: 'write' }, { approval: 'approval' })
      const p = await seedProject(h.db, u.userId, 'Titled')
      const t = await seedTask(h.db, p, 'Fix login', 'planned')
      await call(h, u.secret, 'move_task', { task_id: t, to_column: 'in_progress' })
      const pending = await listPending(h.db, u.userId)
      expect(pending.length).toBe(1)
      expect(pending[0].target_title).toBe('Fix login')
    } finally {
      h.close()
    }
  })
})

/** A real session cookie for the web-path call in R7 (the owner's own edit). */
async function sessionCookie(h: Harness, userId: string): Promise<string> {
  const { createSession } = await import('../auth/sessions')
  const token = await createSession(h.db, userId)
  return `__Host-hibana_session=${token}`
}
