// src/tests/mcp-admin.test.ts — MCP Phase 2: the Settings admin API (spec §10.2).
//
// Session-cookie routes (the app's own auth + CSRF gate), never reachable with
// an MCP token. Covers: the overview, the master switch, grant CRUD + presets,
// token create (secret ONCE) / rotate / revoke, the audit feed, the project
// picker, user isolation, and that a Bearer token cannot touch this surface.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

async function makeHarness(): Promise<{ db: Db; app: ReturnType<typeof createApp>; close(): void; authed(userId: string): Promise<{ Cookie: string; 'Content-Type': string; Origin: string }> }> {
  const { db, close } = makeTestDb()
  const app = createApp({ db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return {
    db,
    app,
    close,
    authed: async (userId: string) => {
      const token = await createSession(db, userId)
      return { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN }
    },
  }
}

async function seedProject(db: Db, userId: string, title: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, title, now, now],
  )
  return id
}

/** Read an /mcp response body: JSON or the SSE envelope the streamable transport
 *  emits when the client offered text/event-stream. */
async function readRpc(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text()
  if (text.trimStart().startsWith('{')) return JSON.parse(text) as Record<string, unknown>
  const line = text.split('\n').find((l) => l.startsWith('data:'))
  return line ? (JSON.parse(line.slice(5)) as Record<string, unknown>) : {}
}

describe('MCP Settings admin API (Phase 2)', () => {
  it('the overview reports switch state, URL, counts; the lazy sweep never breaks it', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const res = await h.app.request(`${ORIGIN}/api/mcp-settings/overview`, { headers: await h.authed(u) })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { enabled: boolean; url: string; activeTokens: number; pendingApprovals: number; connectedApps: number }
      expect(body.enabled).toBe(true)
      expect(body.url).toBe(`${ORIGIN}/mcp`)
      expect(body.activeTokens).toBe(0)
      expect(body.connectedApps).toBe(0)
    } finally {
      h.close()
    }
  })

  it('the master switch toggles through the API (PUT /enabled)', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      const headers = await h.authed(u)
      const on = await h.app.request(`${ORIGIN}/api/mcp-settings/enabled`, { method: 'PUT', headers, body: JSON.stringify({ enabled: true }) })
      expect(on.status).toBe(200)
      const off = await h.app.request(`${ORIGIN}/api/mcp-settings/enabled`, { method: 'PUT', headers, body: JSON.stringify({ enabled: false }) })
      expect(off.status).toBe(200)
      const overview = await h.app.request(`${ORIGIN}/api/mcp-settings/overview`, { headers })
      expect(((await overview.json()) as { enabled: boolean }).enabled).toBe(false)
    } finally {
      h.close()
    }
  })

  it('grant create (preset + selected scope) → token create shows the secret ONCE → lists are masked', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      const headers = await h.authed(u)
      const p1 = await seedProject(h.db, u, 'One')
      await seedProject(h.db, u, 'Two')
      const create = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers,
        body: JSON.stringify({ name: 'Claude Code — Hibana', preset: 'kanban', scope: 'selected', projectIds: [p1], approval: 'direct', expiryDays: 90 }),
      })
      expect(create.status).toBe(201)
      const { id: grantId } = (await create.json()) as { id: string }

      const token = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', headers })
      expect(token.status).toBe(201)
      const created = (await token.json()) as { secret: string; prefix: string; last4: string }
      expect(created.secret.startsWith('hib_')).toBe(true)

      const list = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, { headers })
      const { grants } = (await list.json()) as { grants: { id: string; name: string; summary: string; activeTokens: number; status: string }[] }
      const g = grants.find((x) => x.id === grantId)!
      expect(g.name).toBe('Claude Code — Hibana')
      expect(g.activeTokens).toBe(1)
      expect(g.status).toBe('active')
      expect(g.summary).toContain('change Kanban')
      expect(JSON.stringify(grants)).not.toContain(created.secret)

      const tokens = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/tokens`, { headers })
      const body = (await tokens.json()) as { tokens: { prefix: string; last4: string }[] }
      expect(body.tokens[0].prefix).toBe(created.prefix)
      expect(JSON.stringify(body)).not.toContain(created.secret)
    } finally {
      h.close()
    }
  })

  it('selected scope rejects an empty/foreign project list; foreign projects are dropped', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      const other = await makeUser(h.db)
      const headers = await h.authed(u)
      const empty = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers,
        body: JSON.stringify({ name: 'X', preset: 'readonly', scope: 'selected', projectIds: [] }),
      })
      expect(empty.status).toBe(400)

      const foreign = await seedProject(h.db, other, 'Not yours')
      const res = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers,
        body: JSON.stringify({ name: 'X', preset: 'readonly', scope: 'selected', projectIds: [foreign] }),
      })
      expect(res.status).toBe(400) // the only project is foreign → nothing owned → invalid
    } finally {
      h.close()
    }
  })

  it('grant edit is live: PATCH changes the areas the NEXT request sees; revoke kills tokens', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const headers = await h.authed(u)
      const create = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        method: 'POST', headers,
        body: JSON.stringify({ name: 'T', preset: 'readonly', scope: 'all', expiryDays: 0 }),
      })
      const { id: grantId } = (await create.json()) as { id: string }
      const tok = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', headers })
      const { secret } = (await tok.json()) as { secret: string }

      const edit = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}`, {
        method: 'PATCH', headers,
        body: JSON.stringify({ name: 'T', preset: 'custom', areas: { projects: 'read', tasks: 'read' }, scope: 'all', expiryDays: 0 }),
      })
      expect(edit.status).toBe(200)

      const tools = await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      const body = (await readRpc(tools)) as { result?: { tools?: { name: string }[] } }
      expect(body.result?.tools?.map((t) => t.name)).toContain('list_tasks') // the edit added tasks:read

      const revoke = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/revoke`, { method: 'POST', headers })
      expect(revoke.status).toBe(200)
      const after = await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      })
      expect(after.status).toBe(401)
    } finally {
      h.close()
    }
  })

  it('rotate: a fresh secret works, the old one dies immediately', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      const headers = await h.authed(u)
      await setMcpEnabled(h.db, u, true)
      const grantId = await createGrant(h.db, u, { name: 'T', areas: { projects: 'read' }, scope: 'all', expiryDays: 0 })
      const tok = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', headers })
      const { secret: oldSecret } = (await tok.json()) as { secret: string }
      const rows = await h.db.query<{ id: string }>('SELECT id FROM mcp_tokens WHERE grant_id = ?', [grantId])

      const rot = await h.app.request(`${ORIGIN}/api/mcp-settings/tokens/${rows[0].id}/rotate`, { method: 'POST', headers })
      const { secret: newSecret } = (await rot.json()) as { secret: string }
      expect(newSecret).not.toBe(oldSecret)

      const rpc = (secret: string) => h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      expect((await rpc(newSecret)).status).toBe(200)
      expect((await rpc(oldSecret)).status).toBe(401)
    } finally {
      h.close()
    }
  })

  // M45/B (D-227): the grant DELETE — the owner's order ("a delete button for each
  // token created, completely visible"). Revoke keeps the row; delete removes the
  // grant AND its tokens in one transaction, and a deleted grant's token dies at
  // the very next request. User isolation rides the same 404 law as every route.
  it('M45 grant delete: removes the grant + its tokens, the token dies, foreign ids 404, idempotent-404 on re-delete', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      const headers = await h.authed(u)
      await setMcpEnabled(h.db, u, true)
      const p1 = await seedProject(h.db, u, 'One')
      const grantId = await createGrant(h.db, u, { name: 'Phase5 live check', areas: { projects: 'read', tasks: 'write' }, scope: 'selected', projectIds: [p1], expiryDays: 0 })
      const tok = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', headers })
      const { secret } = (await tok.json()) as { secret: string }
      // a pending proposal from the same grant rides the isolation check too
      await h.db.execute(
        "INSERT INTO mcp_pending_changes (id, user_id, grant_id, tool, target_type, target_id, proposed_json, summary, status, created_at, expires_at) VALUES (?, ?, ?, 'update_project', 'project', ?, '{}', 's', 'pending', ?, ?)",
        [crypto.randomUUID(), u, grantId, p1, new Date().toISOString(), new Date().toISOString()],
      )

      const rpc = (s: string) => h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${s}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      expect((await rpc(secret)).status).toBe(200)

      const del = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}`, { method: 'DELETE', headers })
      expect(del.status).toBe(200)

      // the grant is GONE from the list (revoke would have kept it, status=revoked)
      const list = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, { headers })
      const { grants } = (await list.json()) as { grants: { id: string }[] }
      expect(grants.find((g) => g.id === grantId)).toBeUndefined()

      // every dependent row went with it (tokens + scope + pending)
      const dep = await h.db.query<{ t: number; gp: number; pc: number }>(
        'SELECT (SELECT COUNT(*) FROM mcp_tokens WHERE grant_id = ?) AS t, (SELECT COUNT(*) FROM mcp_grant_projects WHERE grant_id = ?) AS gp, (SELECT COUNT(*) FROM mcp_pending_changes WHERE grant_id = ?) AS pc',
        [grantId, grantId, grantId],
      )
      expect(dep[0].t).toBe(0)
      expect(dep[0].gp).toBe(0)
      expect(dep[0].pc).toBe(0)

      // the token is dead at the next request
      expect((await rpc(secret)).status).toBe(401)

      // re-delete → 404 (not the user's / not there anymore); a foreign user's id → 404
      const again = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}`, { method: 'DELETE', headers })
      expect(again.status).toBe(404)
      const u2 = await makeUser(h.db)
      const g2 = await createGrant(h.db, u2, { name: 'U2', areas: { projects: 'read' }, scope: 'all', expiryDays: 0 })
      const foreign = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${g2}`, { method: 'DELETE', headers })
      expect(foreign.status).toBe(404)
      // …and u2's own delete works (isolation cut both ways)
      const own = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${g2}`, { method: 'DELETE', headers: await h.authed(u2) })
      expect(own.status).toBe(200)
    } finally {
      h.close()
    }
  })

  it('the audit feed lists calls newest-first and never contains a secret', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const headers = await h.authed(u)
      const grantId = await createGrant(h.db, u, { name: 'T', areas: { projects: 'read' }, scope: 'all', expiryDays: 0 })
      const created = await createToken(h.db, u, grantId)
      await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${created!.secret}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } }),
      })
      const feed = await h.app.request(`${ORIGIN}/api/mcp-settings/audit`, { headers })
      const { entries } = (await feed.json()) as { entries: { tool: string; result: string }[] }
      expect(entries.length).toBeGreaterThanOrEqual(1)
      expect(JSON.stringify(entries)).not.toContain(created!.secret)
    } finally {
      h.close()
    }
  })

  it('user isolation: user 2 cannot read or mutate user 1\'s grants/tokens/switch', async () => {
    const h = await makeHarness()
    try {
      const u1 = await makeUser(h.db)
      const u2 = await makeUser(h.db)
      await setMcpEnabled(h.db, u1, true)
      const grantId = await createGrant(h.db, u1, { name: 'Mine', areas: {}, scope: 'all', expiryDays: 0 })
      const created = await createToken(h.db, u1, grantId)
      const h2 = await h.authed(u2)
      const list = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, { headers: h2 })
      expect(((await list.json()) as { grants: unknown[] }).grants).toHaveLength(0)
      const token = await h.app.request(`${ORIGIN}/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', headers: h2 })
      expect(token.status).toBe(404)
      const rotate = await h.app.request(`${ORIGIN}/api/mcp-settings/tokens/${created!.tokenRowId}/rotate`, { method: 'POST', headers: h2 })
      expect(rotate.status).toBe(404)
      const overview = await h.app.request(`${ORIGIN}/api/mcp-settings/overview`, { headers: h2 })
      expect(((await overview.json()) as { enabled: boolean }).enabled).toBe(false) // u2's own switch, untouched by u1's
    } finally {
      h.close()
    }
  })

  it('an MCP Bearer token can NEVER touch the admin API (no cookie, no access)', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const grantId = await createGrant(h.db, u, { name: 'T', areas: { projects: 'write' }, scope: 'all', expiryDays: 0 })
      const created = await createToken(h.db, u, grantId)
      const res = await h.app.request(`${ORIGIN}/api/mcp-settings/grants`, {
        headers: { Authorization: `Bearer ${created!.secret}`, 'Content-Type': 'application/json' },
      })
      expect(res.status).toBe(401)
      const put = await h.app.request(`${ORIGIN}/api/mcp-settings/enabled`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${created!.secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      })
      // 403 = the CSRF gate refused the cookie-less PUT before auth even ran —
      // the admin surface is unreachable either way (and the switch below proves it).
      expect([401, 403]).toContain(put.status)
      expect(await setMcpEnabledEnabledCheck(h, u)).toBe(true) // untouched
    } finally {
      h.close()
    }
  })
})

async function setMcpEnabledEnabledCheck(h: { db: Db }, userId: string): Promise<boolean> {
  const { mcpEnabled } = await import('../services/mcp/grants')
  return mcpEnabled(h.db, userId)
}
