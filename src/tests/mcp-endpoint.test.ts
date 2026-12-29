// src/tests/mcp-endpoint.test.ts — MCP Phase 2: the /mcp endpoint end to end.
//
// The real MCP client SDK (@modelcontextprotocol/client) drives the REAL Hono app
// (createApp(...).fetch) over the real migrations — the same wire path Claude
// Code / Cursor / claude.ai take. Covers: the legacy-era handshake (initialize),
// tools/list filtering by grant, every read tool, project-scope isolation
// (NOT_FOUND, no existence leak), the master switch, auth failures, Origin
// validation, and the per-token rate limit.

import { describe, it, expect } from 'vitest'
import { Client } from '@modelcontextprotocol/client'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken, revokeToken, authenticate } from '../services/mcp/tokens'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  close(): void
  /** A raw fetch against the app, MCP-style (no session cookie). */
  fetch(req: Request): Response | Promise<Response>
}

function makeApp(db: Db, close: () => void = () => undefined): Harness {
  const app = createApp({ db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return { db, app, close, fetch: (req: Request) => app.fetch(req) }
}

/** DB + app in one (the common test shape). */
function makeHarness(): Harness {
  const { db, close } = makeTestDb()
  return makeApp(db, close)
}

/** The SDK client over the in-process app: the Node transport calls global fetch,
 *  so we point it at the app under test for the connect + call window. */
let realFetch: typeof fetch | null = null
function appFetchOn(h: Harness): void {
  realFetch = globalThis.fetch
  ;(globalThis as { fetch: typeof fetch }).fetch = (input, init) =>
    h.app.fetch(new Request(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init)) as Promise<Response>
}
function appFetchOff(): void {
  if (realFetch) (globalThis as { fetch: typeof fetch }).fetch = realFetch
  realFetch = null
}

async function makeClient(h: Harness, secret: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  })
  appFetchOn(h)
  try {
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    await client.connect(transport)
    return client
  } finally {
    appFetchOff()
  }
}

async function callTool(h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<{ isError?: boolean; text: string; structured: Record<string, unknown> }> {
  const client = await makeClient(h, secret)
  appFetchOn(h)
  try {
    const res = await client.callTool({ name, arguments: args })
    const text = (res.content as { type: string; text?: string }[]).find((c) => c.type === 'text')?.text ?? ''
    return { isError: res.isError, text, structured: (res.structuredContent ?? {}) as Record<string, unknown> }
  } finally {
    appFetchOff()
    await client.close()
  }
}

async function listTools(h: Harness, secret: string): Promise<string[]> {
  const client = await makeClient(h, secret)
  appFetchOn(h)
  try {
    const res = await client.listTools()
    return res.tools.map((t) => t.name).sort()
  } finally {
    appFetchOff()
    await client.close()
  }
}

async function seedProject(db: Db, userId: string, title: string, over: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, ?, 'personal', ?, 0, ?, ?, ?)",
    [id, userId, title, over.description ?? 'A test project', over.status ?? 'developing', over.latest_note ?? '', over.created_at ?? new Date().toISOString(), over.updated_at ?? new Date().toISOString()],
  )
  return id
}

async function seedTask(db: Db, projectId: string, title: string, over: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at, done_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [id, projectId, title, over.status ?? 'planned', over.priority ?? 'high', now, now, over.status === 'done' ? now : null],
  )
  return id
}

async function setupUserWithToken(
  h: Harness,
  areas: Record<string, string>,
  opts: { scope?: 'all' | 'selected'; projectIds?: string[]; approval?: 'direct' | 'approval' } = {},
): Promise<{ userId: string; secret: string; grantId: string; tokenId: string }> {
  const userId = await makeUser(h.db)
  await setMcpEnabled(h.db, userId, true)
  const grantId = await createGrant(h.db, userId, {
    name: 'Test token', areas: areas as never, scope: opts.scope ?? 'all', projectIds: opts.projectIds,
    approval: opts.approval ?? 'direct', expiryDays: 0,
  })
  const created = await createToken(h.db, userId, grantId)
  return { userId, secret: created!.secret, grantId, tokenId: created!.tokenRowId }
}

describe('MCP /mcp endpoint (Phase 2)', () => {
  it('the legacy-era handshake works: initialize → tools/list → whoami', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read', tasks: 'read' })
    const tools = await listTools(h, t.secret)
    expect(tools).toEqual(['get_next_tasks', 'get_project', 'get_task', 'list_columns', 'list_projects', 'list_tasks', 'search', 'whoami'])
    const who = await callTool(h, t.secret, 'whoami', {})
    expect(who.isError).toBeFalsy()
    expect(who.structured.healthy).toBe(true)
    expect(who.structured.token).toBe('Test token')
    expect(String(who.structured.access)).toContain('read projects')
    h.close()
  })

  it('tools/list filters by grant: a read-only projects-only token sees no task tools', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read' })
    const tools = await listTools(h, t.secret)
    expect(tools).toEqual(['get_project', 'list_projects', 'search', 'whoami'])
    h.close()
  })

  it('list_projects + get_project serve the context pack (progress, hurdles, log, columns)', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read', tasks: 'read' })
    const p = await seedProject(h.db, t.userId, 'Hibana repo', { latest_note: 'Pinned: shipped the engine' })
    await seedTask(h.db, p, 'Fix login', { status: 'in_progress' })
    await seedTask(h.db, p, 'Ship it', { status: 'done' })
    await h.db.execute("INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at) VALUES (?, ?, 'API key expiry', 'open', 0, ?)", [crypto.randomUUID(), p, new Date().toISOString()])
    await h.db.execute("INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, 'Done: Ship it', ?)", [crypto.randomUUID(), p, new Date().toISOString()])

    const list = await callTool(h, t.secret, 'list_projects', {})
    expect(list.structured.count).toBe(1)
    const pack = await callTool(h, t.secret, 'get_project', { project_id: p })
    expect(pack.structured.title).toBe('Hibana repo')
    expect(pack.structured.where_left_off).toBe('Pinned: shipped the engine')
    expect((pack.structured.task_counts_per_column as Record<string, number>).in_progress).toBe(1)
    expect((pack.structured.task_counts_per_column as Record<string, number>).done).toBe(1)
    expect((pack.structured.hurdles as { open: unknown[] }).open).toHaveLength(1)
    expect(Array.isArray(pack.structured.where_left_off_log)).toBe(true)
    h.close()
  })

  it('project-scope isolation: a Project-A token gets NOT_FOUND for Project B — list, get, search, next-tasks', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read', tasks: 'read' })
    const a = await seedProject(h.db, t.userId, 'Alpha')
    const b = await seedProject(h.db, t.userId, 'Beta')
    const bTask = await seedTask(h.db, b, 'Secret task')
    // rebuild the grant scoped to A only
    await h.db.execute('DELETE FROM mcp_grant_projects WHERE grant_id = ?', [t.grantId])
    await h.db.execute('UPDATE mcp_grants SET project_scope = ? WHERE id = ?', ['selected', t.grantId])
    await h.db.execute('INSERT INTO mcp_grant_projects (grant_id, project_id, user_id, created_at) VALUES (?, ?, ?, ?)', [t.grantId, a, t.userId, new Date().toISOString()])

    const list = await callTool(h, t.secret, 'list_projects', {})
    expect((list.structured.projects as { id: string }[]).map((x) => x.id)).toEqual([a])

    const got = await callTool(h, t.secret, 'get_project', { project_id: b })
    expect(got.isError).toBe(true)
    expect(got.structured.code).toBe('NOT_FOUND')

    const task = await callTool(h, t.secret, 'get_task', { task_id: bTask })
    expect(task.isError).toBe(true)
    expect(task.structured.code).toBe('NOT_FOUND')

    const search = await callTool(h, t.secret, 'search', { q: 'Beta' })
    expect(search.structured.count).toBe(0)
    const searchTask = await callTool(h, t.secret, 'search', { q: 'Secret task' })
    expect(searchTask.structured.count).toBe(0)

    const next = await callTool(h, t.secret, 'get_next_tasks', { project_id: b })
    expect(next.isError).toBe(true)
    expect(next.structured.code).toBe('NOT_FOUND')
    h.close()
  })

  it('user isolation: user 2\'s project is invisible to user 1\'s token (NOT_FOUND, no search hits)', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read', tasks: 'read' })
    const other = await makeUser(h.db)
    const theirs = await seedProject(h.db, other, 'Their secret project')
    const got = await callTool(h, t.secret, 'get_project', { project_id: theirs })
    expect(got.isError).toBe(true)
    expect(got.structured.code).toBe('NOT_FOUND')
    const search = await callTool(h, t.secret, 'search', { q: 'their secret' })
    expect(search.structured.count).toBe(0)
    h.close()
  })

  it('the master switch (S1): OFF → every call answers MCP_DISABLED; ON again → works', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read' })
    await setMcpEnabled(h.db, t.userId, false)
    const res = await h.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${t.secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: 'MCP_DISABLED' })
    await setMcpEnabled(h.db, t.userId, true)
    const tools = await listTools(h, t.secret)
    expect(tools).toContain('whoami')
    h.close()
  })

  it('auth failures: missing / malformed / revoked secrets → 401 with WWW-Authenticate: Bearer', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read' })
    const post = (secret: string | null) =>
      h.fetch(new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }))
    expect((await post(null)).status).toBe(401)
    expect((await post('garbage')).status).toBe(401)
    expect((await post('hib_' + 'x'.repeat(43))).status).toBe(401)
    // revoked mid-flight → immediate
    const rows = await h.db.query<{ id: string }>('SELECT id FROM mcp_tokens WHERE grant_id = ?', [t.grantId])
    await revokeToken(h.db, t.userId, rows[0].id)
    const revoked = await post(t.secret)
    expect(revoked.status).toBe(401)
    // Phase 3: the challenge now points at the OAuth discovery document (§10.1).
    expect(revoked.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`)
    h.close()
  })

  it('Origin validation: a foreign Origin is refused before any DB work; no Origin passes; own origin passes', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read' })
    const post = (origin?: string) =>
      h.fetch(new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${t.secret}`, ...(origin ? { Origin: origin } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }))
    expect((await post('https://evil.example')).status).toBe(403)
    expect((await post()).status).toBe(200)
    expect((await post(ORIGIN)).status).toBe(200)
    h.close()
  })

  it('the per-token rate limit triggers → 429 RATE_LIMITED', async () => {
    const { db, close } = makeTestDb()
    const h = makeApp(db)
    try {
      const t = await setupUserWithToken(h, { projects: 'read' })
      // DETERMINISTIC (the CI flake's fix): the old loop burned 120 REAL requests
      // against a FIXED 60s bucket — a slow runner could straddle a bucket boundary
      // mid-loop (5 in one bucket, 120 in the next = the 429 lands past the loop's
      // budget) and the assertion read 200. Seeding the limiter's own row at the
      // limit for the CURRENT bucket makes the very next request the 121st — no
      // timing dependence, the same wall the UPSERT enforces.
      const call = () => h.fetch(new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${t.secret}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }))
      const seed = async () => {
        const bucket = Math.floor(Math.floor(Date.now() / 1000) / 60) * 60
        await db.execute(
          `INSERT INTO rate_limits (key, window_start, count, updated_at) VALUES (?, ?, 120, ?)
           ON CONFLICT(key) DO UPDATE SET count = 120, window_start = excluded.window_start, updated_at = excluded.updated_at`,
          [`mcp:token:${t.tokenId.slice(0, 8)}`, bucket, new Date().toISOString()],
        )
      }
      await seed()
      let res = await call()
      if (res.status !== 429) {
        // the bucket rolled between the seed and the call (a millisecond-class
        // race) — re-seed in the fresh bucket and try once more
        await seed()
        res = await call()
      }
      expect(res.status).toBe(429)
      expect((await res.json() as { error: string }).error).toBe('RATE_LIMITED')
    } finally {
      close()
    }
  })

  it('unknown columns are rejected with the valid list (spec §13.1 Kanban row)', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { tasks: 'read' })
    const res = await callTool(h, t.secret, 'list_tasks', { column: 'In Progress' })
    expect(res.isError).toBe(true)
    expect(res.structured.code).toBe('VALIDATION')
    expect(String(res.structured.message)).toContain('in_progress')
    h.close()
  })

  it('every tool call lands in the audit log (no secrets)', async () => {
    const h = makeHarness()
    const t = await setupUserWithToken(h, { projects: 'read' })
    const p = await seedProject(h.db, t.userId, 'Audited')
    await callTool(h, t.secret, 'get_project', { project_id: p })
    await callTool(h, t.secret, 'whoami', {})
    const rows = await h.db.query<{ tool: string; result: string; summary: string }>('SELECT tool, result, summary FROM mcp_audit_log ORDER BY created_at')
    expect(rows.map((r) => r.tool)).toEqual(['get_project', 'whoami'])
    expect(rows.every((r) => !r.summary.includes(t.secret))).toBe(true)
    h.close()
  })

  it('GET /mcp without a session answers 405-style (method guard) — and the health of the app is untouched', async () => {
    const h = makeHarness()
    const res = await h.fetch(new Request(`${ORIGIN}/mcp`, { method: 'GET', headers: { Authorization: 'Bearer nope' } }))
    expect([400, 401, 405]).toContain(res.status)
    const health = await h.fetch(new Request(`${ORIGIN}/api/health`))
    expect(health.status).toBe(200)
    h.close()
  })
})

describe('MCP authenticate() re-checks liveness per request', () => {
  it('a token whose grant expired between calls fails closed', async () => {
    const { db, close } = makeTestDb()
    const h = makeApp(db)
    try {
      const t = await setupUserWithToken(h, { projects: 'read' })
      await h.db.execute('UPDATE mcp_grants SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000).toISOString(), t.grantId])
      const res = await h.fetch(new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${t.secret}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }))
      expect(res.status).toBe(401)
      expect(await authenticate(db, t.secret)).toBeNull()
    } finally {
      close()
    }
  })
})
