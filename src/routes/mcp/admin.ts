// src/routes/mcp/admin.ts — MCP Phase 2: the Settings admin API (spec §10.2).
//
// Session-cookie routes under /api/mcp-settings — the SAME auth + CSRF gate as
// the rest of the app (the global middleware), and NEVER reachable with an MCP
// token (no Bearer path exists here). Plain JSON for the settings-page JS.
//
// Everything token-shaped returns the secret exactly ONCE (create/rotate); the
// lists carry only prefix + last4. Zod validates every body (rule 10).

import { Hono } from 'hono'
import { z } from 'zod'
import { jsonBody } from '../../lib/http'
import { requireAuth } from '../../auth/middleware'
import { errJson, ErrorCode } from '../../lib/errors'
import type { Config, UserRow } from '../../types'
import type { Db } from '../../db/types'
import {
  createGrant,
  updateGrant,
  revokeGrant,
  listGrants,
  loadGrant,
  mcpEnabled,
  setMcpEnabled,
  grantSummary,
} from '../../services/mcp/grants'
import { createToken, rotateToken, revokeToken } from '../../services/mcp/tokens'
import { MCP_AREAS, PRESET_AREAS, DEFAULT_EXPIRY_DAYS, type McpAreaLevel, type McpGrant } from '../../services/mcp/types'
import { MCP_SERVER_VERSION } from './tools'
import { runConnectivityChecks } from './connectivity'
import { sweepMcpLazy } from './sweep'
import { listConnectedApps, revokeTokenValue } from '../../services/mcp/oauth'
import { listPending, approvePending, rejectPending, decideAllFromGrant } from './approvals'

const areaLevels = z.enum(['none', 'read', 'write'])

const grantBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  preset: z.enum(['readonly', 'kanban', 'full', 'custom']).optional(),
  // A partial area map (absent key = none). zod v4's enum-keyed record demands
  // exhaustive keys, so the keys are validated against MCP_AREAS in effectiveAreas.
  areas: z.record(z.string().max(20), areaLevels).optional(),
  scope: z.enum(['all', 'selected']),
  projectIds: z.array(z.string().max(64)).max(200).optional(),
  allowDelete: z.boolean().optional(),
  allowStatusChange: z.boolean().optional(),
  approval: z.enum(['direct', 'approval']).optional(),
  expiryDays: z.number().int().min(0).max(3650).optional(),
})

/** Resolve the effective areas: a preset (unless overridden) or the explicit map
 *  (unknown keys dropped — fail closed). */
function effectiveAreas(body: z.infer<typeof grantBodySchema>): Partial<Record<string, McpAreaLevel>> {
  if (body.areas) {
    const out: Partial<Record<string, McpAreaLevel>> = {}
    for (const [k, v] of Object.entries(body.areas)) {
      if ((MCP_AREAS as readonly string[]).includes(k)) out[k] = v
    }
    return out
  }
  const preset = body.preset && body.preset !== 'custom' ? PRESET_AREAS[body.preset] : {}
  return preset as Partial<Record<string, McpAreaLevel>>
}

/** The projects a selected-scope grant may reference — the user's OWN live rows
 *  only (rule 1: foreign ids are dropped, and the editor's response says so). */
async function ownedProjectIds(db: Db, userId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return []
  const rows = await db.query<{ id: string }>(
    `SELECT id FROM projects WHERE user_id = ? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    [userId, ...ids],
  )
  return rows.map((r) => r.id)
}

/** The token-editor list row shape (masked, with live status). */
function tokenStatus(grant: McpGrant, now = new Date()): 'active' | 'expired' | 'revoked' {
  if (grant.revokedAt !== null) return 'revoked'
  if (grant.expiresAt !== null && new Date(grant.expiresAt).getTime() <= now.getTime()) return 'expired'
  return 'active'
}

export function mcpSettingsRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  // ---- Overview (§7.1) ------------------------------------------------------------
  app.get('/overview', async (c) => {
    const user = c.get('user')
    // The lazy retention sweep rides this read (Node self-host has no cron).
    // AWAITED (not void): on Workers a floating promise is cancelled once the
    // response returns — the E2E dev run proved it live (D6: pending approvals
    // never expired). The hourly stamp-guard keeps the cost to one request per
    // hour, so awaiting buys determinism for ~nothing. A sweep failure must
    // never break the overview itself.
    try {
      await sweepMcpLazy(cfg.db)
    } catch { /* best-effort by contract — the next overview retries */ }
    const [enabled, grants, pending] = await Promise.all([
      mcpEnabled(cfg.db, user.id),
      listGrants(cfg.db, user.id),
      cfg.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM mcp_pending_changes WHERE user_id = ? AND status = 'pending'", [user.id]),
    ])
    const activeTokens = grants.filter((g) => tokenStatus(g as unknown as McpGrant) === 'active').reduce((n, g) => n + g.active_tokens, 0)
    const apps = await listConnectedApps(cfg.db, user.id)
    return c.json({
      enabled,
      url: new URL('/mcp', c.req.url).origin + '/mcp',
      serverVersion: MCP_SERVER_VERSION,
      activeTokens,
      connectedApps: apps.filter((a) => !a.revoked).length,
      pendingApprovals: pending[0]?.n ?? 0,
      grants: grants.length,
      apps,
    })
  })

  app.put('/enabled', async (c) => {
    const body = await jsonBody<{ enabled: boolean }>(c, z.object({ enabled: z.boolean() }))
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    await setMcpEnabled(cfg.db, user.id, body.enabled)
    return c.json({ ok: true, enabled: body.enabled })
  })

  // ---- Projects picker (§7.2 step 3) ----------------------------------------------
  app.get('/projects', async (c) => {
    const user = c.get('user')
    const rows = await cfg.db.query<{ id: string; title: string; status: string }>(
      `SELECT id, title, status FROM projects WHERE user_id = ? AND deleted_at IS NULL ORDER BY title COLLATE NOCASE ASC LIMIT 500`,
      [user.id],
    )
    return c.json({ projects: rows })
  })

  // ---- Grants + tokens (§7.2/§7.4) -------------------------------------------------
  app.get('/grants', async (c) => {
    const user = c.get('user')
    const grants = await listGrants(cfg.db, user.id)
    const out = []
    for (const g of grants) {
      const parsed = await loadGrant(cfg.db, user.id, g.id)
      out.push({
        id: g.id,
        kind: g.kind,
        name: g.name,
        summary: parsed ? grantSummary(parsed) : '',
        mode: g.approval_mode,
        allowDelete: g.allow_delete === 1,
        allowStatusChange: g.allow_status_change === 1,
        expiresAt: g.expires_at,
        status: tokenStatus(parsed ?? ({ revokedAt: g.revoked_at, expiresAt: g.expires_at } as unknown as McpGrant)),
        activeTokens: g.active_tokens,
        created_at: g.created_at,
      })
    }
    return c.json({ grants: out.filter((g) => g.kind !== 'oauth') })
  })

  app.post('/grants', async (c) => {
    const body = await jsonBody<z.infer<typeof grantBodySchema>>(c, grantBodySchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const projectIds = body.scope === 'selected' ? await ownedProjectIds(cfg.db, user.id, body.projectIds ?? []) : []
    if (body.scope === 'selected' && projectIds.length === 0) {
      return errJson(c, ErrorCode.invalid_input) // selected scope needs at least one own project
    }
    const id = await createGrant(cfg.db, user.id, {
      name: body.name,
      areas: effectiveAreas(body) as never,
      scope: body.scope,
      projectIds,
      allowDelete: body.allowDelete ?? false,
      allowStatusChange: body.allowStatusChange ?? false,
      approval: body.approval ?? 'direct',
      expiryDays: body.expiryDays ?? DEFAULT_EXPIRY_DAYS,
    })
    return c.json({ ok: true, id }, 201)
  })

  app.patch('/grants/:id', async (c) => {
    const body = await jsonBody<z.infer<typeof grantBodySchema>>(c, grantBodySchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const projectIds = body.scope === 'selected' ? await ownedProjectIds(cfg.db, user.id, body.projectIds ?? []) : []
    const ok = await updateGrant(cfg.db, user.id, c.req.param('id'), {
      name: body.name,
      areas: effectiveAreas(body) as never,
      scope: body.scope,
      projectIds,
      allowDelete: body.allowDelete ?? false,
      allowStatusChange: body.allowStatusChange ?? false,
      approval: body.approval ?? 'direct',
      expiryDays: body.expiryDays ?? DEFAULT_EXPIRY_DAYS,
    })
    if (!ok) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true })
  })

  app.post('/grants/:id/revoke', async (c) => {
    const user = c.get('user')
    const ok = await revokeGrant(cfg.db, user.id, c.req.param('id'))
    if (!ok) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true })
  })

  // Create a token for a grant → the secret appears ONCE (spec §7.2 step 8).
  app.post('/grants/:id/tokens', async (c) => {
    const user = c.get('user')
    const created = await createToken(cfg.db, user.id, c.req.param('id'))
    if (!created) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true, secret: created.secret, prefix: created.prefix, last4: created.last4 }, 201)
  })

  app.post('/tokens/:id/rotate', async (c) => {
    const user = c.get('user')
    const fresh = await rotateToken(cfg.db, user.id, c.req.param('id'))
    if (!fresh) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true, secret: fresh.secret, prefix: fresh.prefix, last4: fresh.last4 })
  })

  app.post('/tokens/:id/revoke', async (c) => {
    const user = c.get('user')
    const ok = await revokeToken(cfg.db, user.id, c.req.param('id'))
    if (!ok) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true })
  })

  // The token list for the editor (masked). The UI addresses tokens per grant.
  app.get('/grants/:id/tokens', async (c) => {
    const user = c.get('user')
    const rows = await cfg.db.query<{ id: string; prefix: string; last4: string; created_at: string; last_used_at: string | null; revoked_at: string | null }>(
      'SELECT id, prefix, last4, created_at, last_used_at, revoked_at FROM mcp_tokens WHERE grant_id = ? AND user_id = ? ORDER BY created_at DESC',
      [c.req.param('id'), user.id],
    )
    return c.json({ tokens: rows })
  })

  // ---- Activity log (§7.6) ----------------------------------------------------------
  app.get('/audit', async (c) => {
    const user = c.get('user')
    const q = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), before: z.string().optional() }).safeParse(c.req.query())
    if (!q.success) return errJson(c, ErrorCode.invalid_input)
    const params: unknown[] = [user.id]
    let where = 'user_id = ?'
    if (q.data.before) {
      where += ' AND created_at < ?'
      params.push(q.data.before)
    }
    const rows = await cfg.db.query<{
      id: string; tool: string; result: string; summary: string; target_type: string; target_id: string | null
      project_id: string | null; created_at: string
    }>(
      `SELECT id, tool, result, summary, target_type, target_id, project_id, created_at FROM mcp_audit_log WHERE ${where} ORDER BY created_at DESC LIMIT ${q.data.limit}`,
      params,
    )
    return c.json({ entries: rows })
  })

  // The precise editor state for one grant (areas + scope + selected ids).
  app.get('/grants/:id/detail', async (c) => {
    const user = c.get('user')
    const grant = await loadGrant(cfg.db, user.id, c.req.param('id'))
    if (!grant) return errJson(c, ErrorCode.not_found)
    return c.json({
      areas: Object.fromEntries(MCP_AREAS.map((a) => [a, grant.areas[a] ?? 'none'])),
      scope: grant.scope,
      projectIds: [...grant.projectIds],
      approval: grant.approval,
      allowDelete: grant.allowDelete,
      allowStatusChange: grant.allowStatusChange,
      name: grant.name,
    })
  })

  // ---- Approval inbox (§7.5) ------------------------------------------------------------
  app.get('/pending', async (c) => {
    const user = c.get('user')
    const rows = await listPending(cfg.db, user.id)
    return c.json({
      pending: rows.map((r) => ({
        id: r.id, grantId: r.grant_id, tool: r.tool, targetType: r.target_type, targetId: r.target_id,
        targetTitle: r.target_title, projectId: r.project_id, summary: r.summary,
        proposed: JSON.parse(r.proposed_json) as Record<string, unknown>,
        beforeVersion: r.before_version, createdAt: r.created_at, expiresAt: r.expires_at,
        // v2 (§12): the inbox markings — grant name + mode on every proposal
        // (V8: direct-mode grants now produce soft-delete proposals too, so the
        // mode badge tells Ali which token is asking and under what trust).
        grantName: r.grant_name ?? '', grantMode: r.approval_mode ?? 'direct',
      })),
    })
  })

  app.post('/pending/:id/approve', async (c) => {
    const user = c.get('user')
    const out = await approvePending(cfg, user.id, c.req.param('id'))
    return c.json(out)
  })

  app.post('/pending/:id/reject', async (c) => {
    const user = c.get('user')
    const ok = await rejectPending(cfg, user.id, c.req.param('id'))
    if (!ok) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true })
  })

  app.post('/pending/grant/:grantId/bulk', async (c) => {
    const user = c.get('user')
    const body = await jsonBody<{ approve: boolean }>(c, z.object({ approve: z.boolean() }))
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const out = await decideAllFromGrant(cfg, user.id, c.req.param('grantId'), body.approve)
    return c.json(out)
  })

  // ---- Connected apps (§7.4) -----------------------------------------------------------
  app.get('/apps', async (c) => {
    const user = c.get('user')
    return c.json({ apps: await listConnectedApps(cfg.db, user.id) })
  })

  app.post('/apps/:grantId/revoke', async (c) => {
    const user = c.get('user')
    const owned = await cfg.db.query<{ id: string }>(
      "SELECT id FROM mcp_grants WHERE id = ? AND user_id = ? AND kind = 'oauth'",
      [c.req.param('grantId'), user.id],
    )
    if (!owned.length) return errJson(c, ErrorCode.not_found)
    // revoke the grant (kills access on the next request) + every token pair of it
    await revokeGrant(cfg.db, user.id, c.req.param('grantId'))
    const pairs = await cfg.db.query<{ access_hash: string | null; refresh_hash: string | null }>(
      'SELECT access_hash, refresh_hash FROM mcp_oauth_tokens WHERE grant_id = ? AND user_id = ?',
      [c.req.param('grantId'), user.id],
    )
    for (const p of pairs) {
      if (p.access_hash) await revokeTokenValue(cfg.db, p.access_hash)
      if (p.refresh_hash) await revokeTokenValue(cfg.db, p.refresh_hash)
    }
    return c.json({ ok: true })
  })

  // ---- Test connectivity (§7.7, D6) ---------------------------------------------------
  app.post('/test/:tokenId', async (c) => {
    const user = c.get('user')
    const tokens = await cfg.db.query<{ id: string; grant_id: string }>(
      'SELECT id, grant_id FROM mcp_tokens WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      [c.req.param('tokenId'), user.id],
    )
    if (!tokens.length) return errJson(c, ErrorCode.not_found)
    const origin = new URL(c.req.url).origin
    const result = await runConnectivityChecks(cfg, tokens[0].id, origin)
    return c.json(result)
  })

  return app
}
