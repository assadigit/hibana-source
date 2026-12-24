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
  deleteGrant,
  listGrants,
  loadGrant,
  mcpEnabled,
  setMcpEnabled,
  grantSummary,
} from '../../services/mcp/grants'
import { createToken, rotateToken, revokeToken } from '../../services/mcp/tokens'
import { MCP_AREAS, PRESET_AREAS, DEFAULT_EXPIRY_DAYS, type McpAreaLevel, type McpGrant, type VerbInput } from '../../services/mcp/types'
import { MCP_SERVER_VERSION } from './tools'
import { runConnectivityChecks } from './connectivity'
import { sweepMcpLazy } from './sweep'
import { listConnectedApps, revokeTokenValue } from '../../services/mcp/oauth'
import { listPending, approvePending, rejectPending, decideAllFromGrant } from './approvals'
import { writeToolNames } from './dispatch'
import { undoAction } from './undo'

const areaLevels = z.enum(['none', 'read', 'write'])

const grantBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  preset: z.enum(['readonly', 'kanban', 'full', 'custom']).optional(),
  // A partial area map (absent key = none). zod v4's enum-keyed record demands
  // exhaustive keys, so the keys are validated against MCP_AREAS in effectiveAreas.
  areas: z.record(z.string().max(20), areaLevels).optional(),
  // v2 (§12): the sparse verb matrix — the editor's shape. Unknown areas are
  // dropped here, unknown verbs + T1/§7.3 normalization happen in the grant
  // service's normalizeVerbs (fail closed on every axis).
  verbs: z.record(z.string().max(20), z.record(z.string().max(20), z.boolean())).optional(),
  scope: z.enum(['all', 'selected']),
  projectIds: z.array(z.string().max(64)).max(200).optional(),
  allowDelete: z.boolean().optional(),
  allowStatusChange: z.boolean().optional(),
  approval: z.enum(['direct', 'approval']).optional(),
  expiryDays: z.number().int().min(0).max(3650).optional(),
})

/** The v2 input path (§12): keep only the known areas' verb objects (sparse —
 *  VerbInput; absent verbs = false). `undefined` = the legacy path (areas +
 *  flags), an explicit `{}` = an all-closed matrix. */
function effectiveVerbs(body: z.infer<typeof grantBodySchema>): VerbInput | undefined {
  if (!body.verbs) return undefined
  const out: VerbInput = {}
  for (const [area, verbs] of Object.entries(body.verbs)) {
    if ((MCP_AREAS as readonly string[]).includes(area) && verbs && Object.keys(verbs).length) {
      out[area as keyof VerbInput] = verbs as never
    }
  }
  return out
}

/** The full normalized matrix for display (§12 "return the normalized verb
 *  matrix"): every area × every verb, false everywhere it is closed — the shape
 *  the editor's checkbox grid renders. */
function fullVerbs(grant: McpGrant | null): Record<string, Record<string, boolean>> | null {
  if (!grant) return null
  const out: Record<string, Record<string, boolean>> = {}
  for (const a of MCP_AREAS) {
    const v = grant.verbs[a]
    out[a] = { read: v.read, write: v.write, soft_delete: v.soft_delete, hard_delete: v.hard_delete, status_change: v.status_change }
  }
  return out
}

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

/** The write-family registry minus its two read-ish members (list_todos,
 *  get_change_status) — the tools whose SUCCESS lands in the journal, so their
 *  ok-audit-rows never double-count on the merged timeline (§12: the audit
 *  contribution is reads + denials only). */
const MUTATING_TOOLS = writeToolNames().filter((n) => n !== 'list_todos' && n !== 'get_change_status')

const activityQuerySchema = z.object({
  actor: z.enum(['agent', 'user']).optional(),
  grantId: z.string().max(64).optional(),
  area: z.string().max(20).optional(),
  kind: z.string().max(20).optional(),
  result: z.enum(['ok', 'denied', 'pending', 'error']).optional(),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  cursor: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

interface ActivityFilters {
  actor?: 'agent' | 'user'
  grantId?: string
  area?: string
  kind?: string
  result?: 'ok' | 'denied' | 'pending' | 'error'
  fromIso: string | null
  toIso: string | null
}

/** The journal side of the merge (null = the filters exclude it): journal rows
 *  are successes only, so a non-ok result filter empties this side entirely. */
function journalSide(userId: string, f: ActivityFilters): { where: string; params: unknown[] } | null {
  if (f.result && f.result !== 'ok') return null
  const conds = ['user_id = ?']
  const params: unknown[] = [userId]
  if (f.actor) { conds.push('actor_type = ?'); params.push(f.actor) }
  if (f.grantId) { conds.push('grant_id = ?'); params.push(f.grantId) }
  if (f.area) { conds.push('area = ?'); params.push(f.area) }
  if (f.kind) { conds.push('kind = ?'); params.push(f.kind) }
  if (f.fromIso) { conds.push('created_at >= ?'); params.push(f.fromIso) }
  if (f.toIso) { conds.push('created_at <= ?'); params.push(f.toIso) }
  return { where: conds.join(' AND '), params }
}

/** The audit side of the merge (null = excluded): audit rows are AGENT calls
 *  only, and they carry no area/kind — any such filter empties this side. The
 *  ok path keeps reads only (the mutating tools' ok-rows are their journal
 *  rows); denials/pending/errors always show. */
function auditSide(userId: string, f: ActivityFilters): { where: string; params: unknown[] } | null {
  if (f.actor === 'user' || f.area || f.kind) return null
  const conds = ['a.user_id = ?']
  const params: unknown[] = [userId]
  if (f.grantId) { conds.push('a.grant_id = ?'); params.push(f.grantId) }
  if (f.fromIso) { conds.push('a.created_at >= ?'); params.push(f.fromIso) }
  if (f.toIso) { conds.push('a.created_at <= ?'); params.push(f.toIso) }
  const notMutating = `a.tool NOT IN (${MUTATING_TOOLS.map(() => '?').join(',')})`
  if (f.result) { conds.push('a.result = ?'); params.push(f.result) }
  if (!f.result) {
    // unfiltered: reads + denials — a mutating call's ok-row already lives on
    // the timeline as its journal row, so only its non-ok rows count here.
    conds.push(`(a.result != 'ok' OR ${notMutating})`)
    params.push(...MUTATING_TOOLS)
  } else if (f.result === 'ok') {
    conds.push(notMutating)
    params.push(...MUTATING_TOOLS)
  }
  return { where: conds.join(' AND '), params }
}

/** One merged timeline row (either source, normalized for the shared shape). */
interface MergedRow {
  id: string
  source: 'journal' | 'audit'
  created_at: string
  actor_type: 'agent' | 'user' | null
  actor_label: string | null
  grant_id: string | null
  grant_name: string | null
  tool: string
  kind: string | null
  area: string | null
  target_type: string | null
  target_id: string | null
  project_id: string | null
  before_json: string | null
  after_json: string | null
  undo_state: string | null
  undo_expires_at: string | null
  result: string | null
  summary: string
}

/** Fetch limit+1 from EACH source, merge, sort newest-first — the +1 headroom
 *  per side makes the merged hasMore test exact whichever side the rows sit on. */
async function mergedActivity(db: Db, userId: string, f: ActivityFilters, cur: { t: string; id: string } | null, limit: number): Promise<MergedRow[]> {
  const rows: MergedRow[] = []
  const j = journalSide(userId, f)
  if (j) {
    const conds = [j.where]
    const params = [...j.params]
    if (cur) { conds.push('(created_at < ? OR (created_at = ? AND id < ?))'); params.push(cur.t, cur.t, cur.id) }
    const jr = await db.query<MergedRow>(
      `SELECT * , 'journal' AS source FROM mcp_actions WHERE ${conds.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}`,
      params,
    )
    for (const r of jr) rows.push({ ...r, source: 'journal', result: r.result ?? 'ok' })
  }
  const a = auditSide(userId, f)
  if (a) {
    const conds = [a.where]
    const params = [...a.params]
    if (cur) { conds.push('(a.created_at < ? OR (a.created_at = ? AND a.id < ?))'); params.push(cur.t, cur.t, cur.id) }
    const ar = await db.query<MergedRow>(
      `SELECT a.id AS id, 'audit' AS source, 'agent' AS actor_type, NULL AS actor_label, a.grant_id AS grant_id, COALESCE(g.name, 'agent') AS grant_name, a.tool AS tool, NULL AS kind, NULL AS area, a.target_type AS target_type, a.target_id AS target_id, a.project_id AS project_id, NULL AS before_json, NULL AS after_json, NULL AS undo_state, NULL AS undo_expires_at, a.result AS result, a.summary AS summary, a.created_at AS created_at FROM mcp_audit_log a LEFT JOIN mcp_grants g ON g.id = a.grant_id WHERE ${conds.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit + 1}`,
      params,
    )
    rows.push(...ar)
  }
  rows.sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : x.id < y.id ? 1 : -1))
  return rows
}

/** The timeline entry the UI renders: parsed snapshots, camelCase keys, the
 *  actor badge + undo state the V10 timeline is about. */
function activityEntry(r: MergedRow): Record<string, unknown> {
  const parse = (raw: string | null): Record<string, unknown> | null => {
    if (raw == null) return null
    try {
      const v = JSON.parse(raw) as unknown
      return v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return {
    id: r.id,
    source: r.source,
    actorType: r.source === 'audit' ? 'agent' : r.actor_type,
    actorLabel: r.actor_label ?? r.grant_name ?? 'agent',
    grantId: r.grant_id ?? null,
    grantName: r.grant_name ?? null,
    tool: r.tool,
    kind: r.kind ?? null,
    area: r.area ?? null,
    targetType: r.target_type ?? '',
    targetId: r.target_id ?? null,
    projectId: r.project_id ?? null,
    before: r.source === 'journal' ? parse(r.before_json) : null,
    after: r.source === 'journal' ? parse(r.after_json) : null,
    undoState: r.undo_state ?? null,
    undoExpiresAt: r.undo_expires_at ?? null,
    result: r.result ?? 'ok',
    summary: r.summary,
    createdAt: r.created_at,
  }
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
    const [enabled, grants, pending, reversible] = await Promise.all([
      mcpEnabled(cfg.db, user.id),
      listGrants(cfg.db, user.id),
      cfg.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM mcp_pending_changes WHERE user_id = ? AND status = 'pending'", [user.id]),
      // §12: the undo badge — journal rows still inside their window whose undo
      // is actionable (open or conflict-flagged; both accept the undo endpoint).
      cfg.db.query<{ n: number }>(
        "SELECT COUNT(*) AS n FROM mcp_actions WHERE user_id = ? AND undo_state IN ('open','conflicted') AND undo_expires_at IS NOT NULL AND undo_expires_at > ?",
        [user.id, new Date().toISOString()],
      ),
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
      reversibleNow: reversible[0]?.n ?? 0,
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
        // v2 (§12): the normalized verb matrix rides every list row.
        verbs: fullVerbs(parsed),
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
      verbs: effectiveVerbs(body),
      areas: effectiveAreas(body) as never,
      scope: body.scope,
      projectIds,
      allowDelete: body.allowDelete ?? false,
      allowStatusChange: body.allowStatusChange ?? false,
      approval: body.approval ?? 'direct',
      expiryDays: body.expiryDays ?? DEFAULT_EXPIRY_DAYS,
    })
    // §12: return the normalized matrix the grant actually stored (the UI's
    // live permission sentence starts from it).
    return c.json({ ok: true, id, verbs: fullVerbs(await loadGrant(cfg.db, user.id, id)) }, 201)
  })

  app.patch('/grants/:id', async (c) => {
    const body = await jsonBody<z.infer<typeof grantBodySchema>>(c, grantBodySchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const projectIds = body.scope === 'selected' ? await ownedProjectIds(cfg.db, user.id, body.projectIds ?? []) : []
    const ok = await updateGrant(cfg.db, user.id, c.req.param('id'), {
      name: body.name,
      verbs: effectiveVerbs(body),
      areas: effectiveAreas(body) as never,
      scope: body.scope,
      projectIds,
      allowDelete: body.allowDelete ?? false,
      allowStatusChange: body.allowStatusChange ?? false,
      approval: body.approval ?? 'direct',
      expiryDays: body.expiryDays ?? DEFAULT_EXPIRY_DAYS,
    })
    if (!ok) return errJson(c, ErrorCode.not_found)
    // §12: the matrix the edit landed on (live on the next MCP request).
    return c.json({ ok: true, verbs: fullVerbs(await loadGrant(cfg.db, user.id, c.req.param('id'))) })
  })

  app.post('/grants/:id/revoke', async (c) => {
    const user = c.get('user')
    const ok = await revokeGrant(cfg.db, user.id, c.req.param('id'))
    if (!ok) return errJson(c, ErrorCode.not_found)
    return c.json({ ok: true })
  })

  // M45/B (D-227): the hard delete — the owner's order ("a delete button for each
  // token created, completely visible next to edit access and test"). Revoke keeps
  // the row for history; delete removes the grant AND its tokens (the service's
  // transaction). The audit trail survives (no FK — by schema design).
  app.delete('/grants/:id', async (c) => {
    const user = c.get('user')
    const ok = await deleteGrant(cfg.db, user.id, c.req.param('id'))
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

  // ---- Activity: the MERGED timeline (§12) ------------------------------------------
  //
  // ONE newest-first feed of everything that happened: journal rows (agent AND
  // user, V10 — with actor badges and undo state) + audit rows (reads/denials —
  // the calls the journal does not cover). A mutating tool call's ok-audit-row
  // is never double-counted: its journal row IS its timeline entry, so the audit
  // side keeps only its non-ok rows plus the read tools' ok rows.

  app.get('/activity', async (c) => {
    const user = c.get('user')
    const q = activityQuerySchema.safeParse(c.req.query())
    if (!q.success) return errJson(c, ErrorCode.invalid_input)
    const { actor, grantId, area, kind, result, from, to, cursor, limit } = q.data
    const fromAt = from === undefined ? null : new Date(from)
    const toAt = to === undefined ? null : new Date(to)
    if ((fromAt && Number.isNaN(fromAt.getTime())) || (toAt && Number.isNaN(toAt.getTime()))) return errJson(c, ErrorCode.invalid_input)
    let cur: { t: string; id: string } | null = null
    if (cursor !== undefined) {
      const [t, id] = cursor.split('|')
      if (!t || !id) return errJson(c, ErrorCode.invalid_input)
      cur = { t, id }
    }
    const filters: ActivityFilters = { actor, grantId, area, kind, result, fromIso: fromAt ? fromAt.toISOString() : null, toIso: toAt ? toAt.toISOString() : null }
    const rows = await mergedActivity(cfg.db, user.id, filters, cur, limit)
    const page = rows.slice(0, limit)
    const nextCursor = rows.length > limit && page.length ? `${page[page.length - 1].created_at}|${page[page.length - 1].id}` : null
    return c.json({ entries: page.map(activityEntry), nextCursor })
  })

  // ---- Undo (§12): the owner's one-click restore, riding the undoAction core ----------
  app.post('/activity/:id/undo', async (c) => {
    const user = c.get('user')
    const body = await jsonBody<{ force?: boolean }>(c, z.object({ force: z.boolean().optional() }))
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const out = await undoAction(cfg, user.id, c.req.param('id'), { force: body.force === true })
    // §12's wire contract: 200 restored (+ what happened) · 409 conflict (+ the
    // current version + what changed) or already-undone · 410 expired/not_undoable
    // (user rows land here — the core refuses them as not_undoable, T7) · 404 gone.
    if (out.state === 'restored') return c.json(out, 200)
    if (out.state === 'conflict' || out.state === 'already') return c.json(out, 409)
    if (out.state === 'gone') return c.json(out, 404)
    return c.json(out, 410)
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
      // v2 (§12): the normalized matrix (the editor's checkbox grid).
      verbs: fullVerbs(grant),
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
