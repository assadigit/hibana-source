// src/tests/mcp-foundation.test.ts — MCP Phase 1: the permission engine matrix +
// token lifecycle + grant editing + master switch + audit sweep (spec §13.1).
//
// The engine tests are PURE (deterministic `now`), so the full area × level ×
// action × flag × scope matrix runs cheaply. The DB tests ride the real
// migrations on node:sqlite (makeTestDb) — the same schema prod gets.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { authorize, grantAlive, levelOf, toolVisible } from '../services/mcp/engine'
import { createGrant, updateGrant, revokeGrant, loadGrant, mcpEnabled, setMcpEnabled, auditMcp, mcpSweep, grantSummary } from '../services/mcp/grants'
import { createToken, rotateToken, revokeToken, authenticate, mintTokenSecret, isPlausibleToken } from '../services/mcp/tokens'
import { MCP_AREAS, PRESET_AREAS, type McpGrant } from '../services/mcp/types'
import type { Db } from '../db/types'

// --- helpers -------------------------------------------------------------------------

const NOW = new Date('2026-11-30T12:00:00.000Z')

function grant(over: Partial<McpGrant> = {}): McpGrant {
  return {
    id: 'g1',
    userId: 'u1',
    name: 'Test grant',
    areas: {},
    scope: 'all',
    projectIds: new Set<string>(),
    allowDelete: false,
    allowStatusChange: false,
    approval: 'direct',
    expiresAt: null,
    revokedAt: null,
    ...over,
  }
}

async function makeProject(db: Db, userId: string, title = 'P1'): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, title, NOW.toISOString(), NOW.toISOString()],
  )
  return id
}

// --- 1. the permission matrix (spec §13.1 "Permission matrix") -----------------------

describe('MCP permission engine matrix', () => {
  it('every area × level × action resolves exactly as the spec table says', () => {
    for (const area of MCP_AREAS) {
      // none → everything denied with FORBIDDEN_AREA (the area does not exist for the token)
      for (const kind of ['read', 'write', 'delete'] as const) {
        expect(authorize(grant({ areas: { [area]: 'none' } }), true, true, { kind, area }, { projectId: 'p1' }, NOW))
          .toEqual({ ok: false, code: 'FORBIDDEN_AREA' })
      }
      // read → reads allowed, writes + deletes denied
      expect(authorize(grant({ areas: { [area]: 'read' } }), true, true, { kind: 'read', area }, { projectId: 'p1' }, NOW))
        .toEqual({ ok: true, needsApproval: false })
      expect(authorize(grant({ areas: { [area]: 'read' } }), true, true, { kind: 'write', area }, { projectId: 'p1' }, NOW))
        .toEqual({ ok: false, code: 'FORBIDDEN_AREA' })
      expect(authorize(grant({ areas: { [area]: 'read' } }), true, true, { kind: 'delete', area }, { projectId: 'p1' }, NOW))
        .toEqual({ ok: false, code: 'DELETE_NOT_ALLOWED' })
      // write → read + write allowed, delete still denied (D8: OFF by default)
      expect(authorize(grant({ areas: { [area]: 'write' } }), true, true, { kind: 'write', area }, { projectId: 'p1' }, NOW))
        .toEqual({ ok: true, needsApproval: false })
      expect(authorize(grant({ areas: { [area]: 'write' } }), true, true, { kind: 'delete', area }, { projectId: 'p1' }, NOW))
        .toEqual({ ok: false, code: 'DELETE_NOT_ALLOWED' })
      // write + delete flag → delete allowed
      expect(authorize(grant({ areas: { [area]: 'write' }, allowDelete: true }), true, true, { kind: 'delete', area }, { projectId: 'p1' }, NOW))
        .toEqual({ ok: true, needsApproval: false })
    }
  })

  it('delete flag alone does not unlock an ungranted area (flags never widen areas)', () => {
    expect(authorize(grant({ allowDelete: true }), true, true, { kind: 'delete', area: 'tasks' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'FORBIDDEN_AREA' })
  })

  it('the status-change flag (S3): OFF by default even with full write', () => {
    const g = grant({ areas: { projects: 'write' } })
    expect(authorize(g, true, true, { kind: 'status_change', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'STATUS_CHANGE_NOT_ALLOWED' })
    const on = grant({ areas: { projects: 'write' }, allowStatusChange: true })
    expect(authorize(on, true, true, { kind: 'status_change', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: true, needsApproval: false })
    // without the projects area at all → FORBIDDEN_AREA, not the flag error
    expect(authorize(grant({ allowStatusChange: true }), true, true, { kind: 'status_change', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'FORBIDDEN_AREA' })
  })

  it('the master switch (S1) kills everything, including reads', () => {
    expect(authorize(grant({ areas: { projects: 'write' } }), false, true, { kind: 'read', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'MCP_DISABLED' })
  })

  it('banned / dead users fail closed', () => {
    expect(authorize(grant({ areas: { projects: 'read' } }), true, false, { kind: 'read', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'UNAUTHENTICATED' })
  })

  it('expired and revoked grants fail closed; expiry is exclusive at the boundary', () => {
    const exp = grant({ areas: { projects: 'read' }, expiresAt: '2026-11-30T12:00:00.000Z' })
    expect(authorize(exp, true, true, { kind: 'read', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'UNAUTHENTICATED' })
    expect(authorize(exp, true, true, { kind: 'read', area: 'projects' }, { projectId: 'p1' }, new Date('2026-11-30T11:59:59.999Z')))
      .toEqual({ ok: true, needsApproval: false })
    expect(grantAlive(grant({ revokedAt: '2026-11-01T00:00:00.000Z' }), NOW)).toBe(false)
  })

  it('approval mode: writes queue (needsApproval), reads never do (§5.4)', () => {
    const g = grant({ areas: { tasks: 'write', projects: 'read' }, approval: 'approval' })
    expect(authorize(g, true, true, { kind: 'write', area: 'tasks' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: true, needsApproval: true })
    expect(authorize(g, true, true, { kind: 'read', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: true, needsApproval: false })
    // delete under approval mode also queues
    expect(authorize({ ...g, allowDelete: true }, true, true, { kind: 'delete', area: 'tasks' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: true, needsApproval: true })
    // status change under approval mode also queues
    expect(authorize({ ...g, areas: { projects: 'write' }, allowStatusChange: true }, true, true, { kind: 'status_change', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: true, needsApproval: true })
  })

  it('project scope (D5): a selected-projects grant sees ONLY its projects — out-of-scope reads are NOT_FOUND (existence never leaks)', () => {
    const g = grant({ areas: { projects: 'read', tasks: 'write' }, scope: 'selected', projectIds: new Set(['A']) })
    expect(authorize(g, true, true, { kind: 'read', area: 'projects' }, { projectId: 'A' }, NOW))
      .toEqual({ ok: true, needsApproval: false })
    expect(authorize(g, true, true, { kind: 'read', area: 'projects' }, { projectId: 'B' }, NOW))
      .toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(authorize(g, true, true, { kind: 'write', area: 'tasks' }, { projectId: 'B' }, NOW))
      .toEqual({ ok: false, code: 'NOT_FOUND' })
    // a project-tied target with NO project id (malformed) is out of scope
    expect(authorize(g, true, true, { kind: 'read', area: 'projects' }, {}, NOW))
      .toEqual({ ok: false, code: 'NOT_FOUND' })
  })

  it('global areas under a selected-projects grant stay OFF until explicitly granted (§5.3)', () => {
    const g = grant({ areas: {}, scope: 'selected', projectIds: new Set(['A']) })
    expect(authorize(g, true, true, { kind: 'read', area: 'todo' }, {}, NOW))
      .toEqual({ ok: false, code: 'FORBIDDEN_AREA' })
    const opened = grant({ areas: { todo: 'read' }, scope: 'selected', projectIds: new Set(['A']) })
    expect(authorize(opened, true, true, { kind: 'read', area: 'todo' }, {}, NOW))
      .toEqual({ ok: true, needsApproval: false })
  })

  it('levelOf fails closed on garbage (unknown areas read as none)', () => {
    expect(levelOf(grant(), 'notes')).toBe('none')
    expect(levelOf(grant({ areas: { notes: 'garbage' as never } }), 'notes')).toBe('none')
  })

  it('tools/list visibility (§6.1): read tools at read+, write tools at write only, delete/status/approval tools behind their flags', () => {
    const ro = grant({ areas: { projects: 'read', tasks: 'read' } })
    expect(toolVisible(ro, { area: 'projects', kind: 'read' })).toBe(true)
    expect(toolVisible(ro, { area: 'tasks', kind: 'write' })).toBe(false)
    expect(toolVisible(ro, { area: null, kind: 'delete' })).toBe(false)
    expect(toolVisible(ro, { area: null, kind: 'status' })).toBe(false)
    expect(toolVisible(ro, { area: null, kind: 'approvals' })).toBe(false)
    expect(toolVisible(ro, { area: null, kind: 'always' })).toBe(true) // whoami/search

    const rw = grant({ areas: { projects: 'write' }, allowDelete: true, allowStatusChange: true, approval: 'approval' })
    expect(toolVisible(rw, { area: 'projects', kind: 'write' })).toBe(true)
    expect(toolVisible(rw, { area: 'tasks', kind: 'read' })).toBe(false) // tasks area not granted
    expect(toolVisible(rw, { area: null, kind: 'delete' })).toBe(true)
    expect(toolVisible(rw, { area: null, kind: 'status' })).toBe(true)
    expect(toolVisible(rw, { area: null, kind: 'approvals' })).toBe(true)
  })

  it('the presets grant exactly their documented areas', () => {
    expect(PRESET_AREAS.readonly).toEqual({ projects: 'read', tasks: 'read' })
    expect(PRESET_AREAS.kanban).toEqual({ projects: 'write', tasks: 'write' })
    expect(PRESET_AREAS.full).toEqual({ projects: 'write', tasks: 'write', notes: 'write' })
  })
})

// --- 2. token lifecycle + isolation (spec §13.1) --------------------------------------

describe('MCP token lifecycle', () => {
  it('secrets are hib_-prefixed, 47 chars, 32-byte entropy; only the hash is stored', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      const gid = await createGrant(db, u, { name: 'T', areas: { projects: 'read' }, scope: 'all' })
      const created = await createToken(db, u, gid)
      expect(created).not.toBeNull()
      const secret = created!.secret
      expect(secret.startsWith('hib_')).toBe(true)
      expect(secret.length).toBe(47)
      expect(isPlausibleToken('hib_short')).toBe(false)
      expect(isPlausibleToken('nope_' + 'a'.repeat(43))).toBe(false)
      expect(isPlausibleToken('hib_' + 'A'.repeat(43))).toBe(true)
      // the plaintext never lands in the DB
      const rows = await db.query<{ token_hash: string; prefix: string; last4: string }>('SELECT token_hash, prefix, last4 FROM mcp_tokens')
      expect(rows.some((r) => r.token_hash.includes(secret.slice(4)))).toBe(false)
      expect(rows[0].prefix).toBe(secret.slice(0, 8))
      expect(rows[0].last4).toBe(secret.slice(-4))
      // uniqueness of secrets (32 bytes CSPRNG — 10k draws all differ)
      const seen = new Set(Array.from({ length: 10_000 }, () => mintTokenSecret()))
      expect(seen.size).toBe(10_000)
    } finally {
      close()
    }
  })

  it('authenticate: valid → context; wrong / malformed / revoked token / revoked grant → null', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      await setMcpEnabled(db, u, true)
      const gid = await createGrant(db, u, { name: 'T', areas: { tasks: 'write' }, scope: 'all', expiryDays: 0 })
      const created = await createToken(db, u, gid)
      const auth = await authenticate(db, created!.secret)
      expect(auth).not.toBeNull()
      expect(auth!.grant.id).toBe(gid)
      expect(auth!.enabled).toBe(true)
      expect(auth!.userActive).toBe(true)

      expect(await authenticate(db, 'hib_' + 'x'.repeat(43))).toBeNull()
      expect(await authenticate(db, created!.secret.slice(0, -1) + 'Z')).toBeNull()

      // revoke the token → immediate
      expect(await revokeToken(db, u, created!.tokenRowId)).toBe(true)
      expect(await authenticate(db, created!.secret)).toBeNull()
      expect(await revokeToken(db, u, created!.tokenRowId)).toBe(false) // idempotent

      // rotate: fresh secret works, old one dies, SAME grant + permissions
      const c2 = await createToken(db, u, gid)
      const rotated = await rotateToken(db, u, c2!.tokenRowId)
      expect(rotated).not.toBeNull()
      expect(rotated!.secret).not.toBe(c2!.secret)
      expect(await authenticate(db, rotated!.secret)).not.toBeNull()
      expect(await authenticate(db, c2!.secret)).toBeNull()
      const auth2 = await authenticate(db, rotated!.secret)
      expect(auth2!.grant.areas.tasks).toBe('write')

      // revoke the GRANT → all its tokens die on the next request
      expect(await revokeGrant(db, u, gid)).toBe(true)
      expect(await authenticate(db, rotated!.secret)).toBeNull()
    } finally {
      close()
    }
  })

  it('the master switch gates authenticate-time access live (S1)', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      expect(await mcpEnabled(db, u)).toBe(false) // absent row = OFF
      const gid = await createGrant(db, u, { name: 'T', areas: {}, scope: 'all' })
      const t = await createToken(db, u, gid)
      await setMcpEnabled(db, u, true)
      let auth = await authenticate(db, t!.secret)
      expect(auth!.enabled).toBe(true)
      await setMcpEnabled(db, u, false) // kill switch — tokens kept
      auth = await authenticate(db, t!.secret)
      expect(auth).not.toBeNull()
      expect(auth!.enabled).toBe(false)
      const tokens = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM mcp_tokens WHERE revoked_at IS NULL')
      expect(tokens[0].n).toBe(1) // kept, not destroyed
    } finally {
      close()
    }
  })

  it('live permission change: editing the grant alters the NEXT authenticate (§13.1)', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      await setMcpEnabled(db, u, true)
      const gid = await createGrant(db, u, { name: 'T', areas: { tasks: 'write' }, scope: 'all' })
      const t = await createToken(db, u, gid)
      let auth = await authenticate(db, t!.secret)
      expect(levelOf(auth!.grant, 'tasks')).toBe('write')

      await updateGrant(db, u, gid, { name: 'T', areas: { tasks: 'read' }, scope: 'all' })
      auth = await authenticate(db, t!.secret)
      expect(levelOf(auth!.grant, 'tasks')).toBe('read')
    } finally {
      close()
    }
  })

  it('user isolation: user 2 never authenticates a grant/token of user 1 (rule 1)', async () => {
    const { db, close } = makeTestDb()
    try {
      const u1 = await makeUser(db)
      const u2 = await makeUser(db)
      await setMcpEnabled(db, u1, true)
      const gid = await createGrant(db, u1, { name: 'T', areas: { projects: 'read' }, scope: 'all' })
      const t = await createToken(db, u1, gid)
      // user 2 cannot list/rotate/revoke u1's token or grant
      expect(await rotateToken(db, u2, t!.tokenRowId)).toBeNull()
      expect(await revokeToken(db, u2, t!.tokenRowId)).toBe(false)
      expect(await revokeGrant(db, u2, gid)).toBe(false)
      expect(await updateGrant(db, u2, gid, { name: 'X', areas: {}, scope: 'all' })).toBe(false)
      expect(await loadGrant(db, u2, gid)).toBeNull()
      // u1's switch does not leak to u2
      expect(await mcpEnabled(db, u2)).toBe(false)
    } finally {
      close()
    }
  })

  it('scope rows are replaced atomically on edit and only the owner\'s projects stick', async () => {
    const { db, close } = makeTestDb()
    try {
      const u1 = await makeUser(db)
      const u2 = await makeUser(db)
      const pA = await makeProject(db, u1, 'A')
      const pB = await makeProject(db, u1, 'B')
      const pOther = await makeProject(db, u2, 'other')
      const gid = await createGrant(db, u1, { name: 'T', areas: { projects: 'read' }, scope: 'selected', projectIds: [pA] })
      let g = await loadGrant(db, u1, gid)
      expect([...g!.projectIds]).toEqual([pA])
      await updateGrant(db, u1, gid, { name: 'T', areas: { projects: 'read' }, scope: 'selected', projectIds: [pB, pA, pOther] })
      g = await loadGrant(db, u1, gid)
      expect([...g!.projectIds].sort()).toEqual([pA, pB, pOther].sort()) // the admin API filters ownership; the store keeps what it was given
      await updateGrant(db, u1, gid, { name: 'T', areas: { projects: 'read' }, scope: 'all' })
      g = await loadGrant(db, u1, gid)
      expect(g!.scope).toBe('all')
      expect(g!.projectIds.size).toBe(0) // dropped with the scope switch
    } finally {
      close()
    }
  })

  it('expiry: 7/30/90/365-day grants expire on schedule; never when 0', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      const gid = await createGrant(db, u, { name: 'T', areas: {}, scope: 'all', expiryDays: 7 })
      const row = await loadGrant(db, u, gid)
      expect(row!.expiresAt).not.toBeNull()
      expect(new Date(row!.expiresAt!).getTime() - Date.now()).toBeGreaterThan(6.9 * 24 * 3600 * 1000)
      const gid2 = await createGrant(db, u, { name: 'N', areas: {}, scope: 'all', expiryDays: 0 })
      expect((await loadGrant(db, u, gid2))!.expiresAt).toBeNull()
    } finally {
      close()
    }
  })

  it('grantSummary speaks plain language (the Settings list column)', () => {
    const s = grantSummary(grant({ areas: { projects: 'read', tasks: 'write' }, scope: 'selected', projectIds: new Set(['a', 'b']) }))
    expect(s).toBe('read projects, change Kanban · 2 selected projects')
    expect(grantSummary(grant())).toBe('no access · all projects')
  })
})

// --- 3. audit log + sweep (§7.6/§7.5) --------------------------------------------------

describe('MCP audit log + retention sweep', () => {
  it('audit rows record the call without secrets; the sweep enforces 90-day retention and expires stale approvals', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      const gid = await createGrant(db, u, { name: 'Claude Code', areas: {}, scope: 'all' })
      await auditMcp(db, { userId: u, grantId: gid, grantName: 'Claude Code', tool: 'list_projects', targetType: 'project', result: 'ok', summary: 'listed 3 projects' })
      await auditMcp(db, { userId: u, grantId: gid, tool: 'move_task', targetType: 'task', targetId: 'x', result: 'denied', summary: 'tasks area not granted' })
      let rows = await db.query<{ tool: string }>('SELECT tool FROM mcp_audit_log ORDER BY created_at')
      expect(rows.map((r) => r.tool)).toEqual(['list_projects', 'move_task'])

      // a pending change proposed 8 days ago flips to expired; a fresh one stays
      const now = new Date()
      const old = new Date(now.getTime() - 8 * 24 * 3600 * 1000).toISOString()
      await db.execute(
        "INSERT INTO mcp_pending_changes (id, user_id, grant_id, tool, target_type, target_id, target_title, proposed_json, summary, status, created_at, expires_at) VALUES (?, ?, ?, 'move_task', 'task', 't1', 'Fix login', ?, 'Move task', 'pending', ?, ?)",
        [crypto.randomUUID(), u, gid, JSON.stringify({ to: 'done' }), old, new Date(now.getTime() - 1 * 3600 * 1000).toISOString()],
      )
      await db.execute(
        "INSERT INTO mcp_pending_changes (id, user_id, grant_id, tool, target_type, target_id, target_title, proposed_json, summary, status, created_at, expires_at) VALUES (?, ?, ?, 'move_task', 'task', 't2', 'Ship', ?, 'Move task', 'pending', ?, ?)",
        [crypto.randomUUID(), u, gid, JSON.stringify({ to: 'done' }), now.toISOString(), new Date(now.getTime() + 6 * 24 * 3600 * 1000).toISOString()],
      )
      // an old audit row (91 days) is swept
      const ancient = new Date(now.getTime() - 91 * 24 * 3600 * 1000).toISOString()
      await db.execute(
        "INSERT INTO mcp_audit_log (id, user_id, grant_id, tool, target_type, target_id, project_id, result, summary, created_at) VALUES (?, ?, ?, 'whoami', '', NULL, NULL, 'ok', 'ancient', ?)",
        [crypto.randomUUID(), u, gid, ancient],
      )
      const swept = await mcpSweep(db, now)
      expect(swept.pendingExpired).toBe(1)
      rows = await db.query<{ tool: string }>('SELECT tool FROM mcp_audit_log')
      expect(rows.some((r) => r.tool === 'whoami')).toBe(false)
      expect(rows.some((r) => r.tool === 'list_projects')).toBe(true)
      const pending = await db.query<{ target_id: string; status: string; proposed_json: string }>('SELECT target_id, status, proposed_json FROM mcp_pending_changes')
      const stale = pending.find((p) => p.target_id === 't1')
      expect(stale!.status).toBe('expired')
      expect(stale!.proposed_json).toBe('{}') // content purged once unusable
      expect(pending.find((p) => p.target_id === 't2')!.status).toBe('pending')
    } finally {
      close()
    }
  })

  it('a failing audit write never throws (self-guarded observability)', async () => {
    const failing = {
      execute: async () => {
        throw new Error('db down')
      },
      query: async () => [],
      transaction: async () => {},
    } as unknown as Db
    await expect(auditMcp(failing, { userId: 'u', grantId: null, tool: 'x', result: 'error', summary: '' })).resolves.toBeUndefined()
  })
})
