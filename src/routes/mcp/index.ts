// src/routes/mcp/index.ts — MCP Phase 2: the remote endpoint (spec §6).
//
// ONE route, mounted at the app root like registerTelegram (BEFORE the session
// auth wildcards — the MCP surface authenticates with Bearer PATs, not cookies):
//
//   ALL /mcp   — Streamable HTTP, stateless (the SDK's per-request factory).
//
// Request path (spec §4 security rules, in order):
//   1. Origin validation (browser-based attacks): a PRESENT Origin must be the
//      app's own origin — non-browser clients (Claude Code, Cursor, Codex,
//      claude.ai's connector fleet, the local bridge) send no Origin and pass;
//      a hostile page's cross-origin fetch is refused before any DB work.
//   2. Bearer auth: `Authorization: Bearer hib_…` (PAT) or `Bearer hat_…` (an
//      OAuth access token from Phase 3's chat-app flow) — ONLY in the header,
//      never URLs/query strings. Everything is loaded LIVE per request (token
//      hash lookup → grant → master switch → user status) so edits/revocations
//      are instant.
//   3. Master switch off → 403 MCP_DISABLED (S1: blocks immediately, tokens kept).
//   4. Rate limit per token (D1 fixed window — the free-tier-friendly limiter).
//   5. The SDK handler: a fresh McpServer per request, tools registered by
//      grant visibility (tools/list filtering, §6.1).
//
// 401s carry `WWW-Authenticate: Bearer resource_metadata="…"` (spec §10.1) —
// the pointer claude.ai and friends follow to discover the OAuth flow. The
// /mcp/token contingency (RECON §4.9) stays NOT shipped: Claude Code with a
// configured Authorization header connects fine (verified with the real CLI).

import type { Hono } from 'hono'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import type { Config, UserRow } from '../../types'
import { authenticate, stampUsed } from '../../services/mcp/tokens'
import { authenticateAccessToken, stampOAuthUsed, grantForOAuth } from '../../services/mcp/oauth'
import { auditMcp, mcpEnabled } from '../../services/mcp/grants'
import { hitRateLimit } from '../../services/ratelimit'
import type { McpAuth } from '../../services/mcp/types'
import { registerTools, MCP_SERVER_VERSION } from './tools'
import { log } from '../../lib/log'

/** The per-token MCP rate rule (spec §4: rate-limit per token; generous for an
 *  agent's bursty tool calls, bounded for the D1 write budget). */
const MCP_RATE = { name: 'mcp', limit: 120, windowSec: 60 }

/** The auth context stashed on the SDK's pass-through authInfo (the factory
 *  reads it back — the documented pass-through pattern). */
interface McpAuthInfo {
  token: string
  clientId: string
  scopes: string[]
  expiresAt: number | undefined
  mcp: McpAuth
}

function bearerOf(header: string | undefined): string | null {
  if (!header) return null
  const m = /^Bearer\s+(.+)$/i.exec(header.trim())
  return m ? m[1].trim() : null
}

/** The full auth path: PAT (hib_) first, then OAuth access token (hat_) — both end
 *  in the same McpAuth (grant + switch + user state, live per request). */
async function authenticateAny(db: import('../../db/types').Db, secret: string): Promise<McpAuth | null> {
  if (secret.startsWith('hat_')) {
    const hit = await authenticateAccessToken(db, secret)
    if (!hit) return null
    const grant = await grantForOAuth(db, hit.userId, hit.grantId)
    if (!grant || grant.revokedAt !== null) return null
    const enabled = await mcpEnabled(db, hit.userId)
    const users = await db.query<{ banned_until: string | null }>('SELECT banned_until FROM users WHERE id = ?', [hit.userId])
    const userActive = users.length > 0 && !(users[0].banned_until !== null && (users[0].banned_until === 'forever' || new Date(users[0].banned_until).getTime() > Date.now()))
    return {
      token: { id: hit.tokenId, grant_id: hit.grantId, user_id: hit.userId, token_hash: '', prefix: 'hat_', last4: '…', created_at: '', last_used_at: null, revoked_at: null },
      grant, enabled, userActive,
    }
  }
  return authenticate(db, secret)
}

/** Origin check for the MCP endpoint: absent Origin passes (non-browser
 *  clients); a present Origin must be the request's own origin. */
function originAllowed(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return true
  try {
    return new URL(origin).origin === new URL(req.url).origin
  } catch {
    return false
  }
}

export function registerMcp(app: Hono<{ Variables: { user: UserRow; reqId?: string } }>, cfg: Config): void {
  // One handler for the app's lifetime; the factory closes over the per-request
  // authInfo the route passes through (stateless — nothing held between calls).
  const handler = createMcpHandler((ctx): McpServer => {
    const info = ctx.authInfo as unknown as McpAuthInfo | undefined
    const server = new McpServer({ name: 'hibana', version: MCP_SERVER_VERSION })
    if (info?.mcp) registerTools(server, cfg, info.mcp)
    return server
  })

  app.all('/mcp', async (c) => {
    if (!originAllowed(c.req.raw)) {
      return c.json({ error: 'forbidden_origin' }, 403)
    }
    const secret = bearerOf(c.req.header('authorization'))
    const challenge = `Bearer resource_metadata="${new URL(c.req.url).origin}/.well-known/oauth-protected-resource"`
    if (!secret) {
      c.header('WWW-Authenticate', challenge)
      return c.json({ error: 'unauthenticated' }, 401)
    }
    let auth: McpAuth | null = null
    try {
      auth = await authenticateAny(cfg.db, secret)
    } catch (err) {
      log.error('mcp_auth_error', { err: err instanceof Error ? { message: err.message } : String(err) })
      c.header('WWW-Authenticate', challenge)
      return c.json({ error: 'unauthenticated' }, 401)
    }
    if (!auth) {
      c.header('WWW-Authenticate', challenge)
      return c.json({ error: 'unauthenticated' }, 401)
    }
    if (!auth.enabled) {
      // S1: the kill switch — blocks immediately, keeps tokens.
      return c.json({ error: 'MCP_DISABLED', message: 'AI access is switched off in Hibana Settings.' }, 403)
    }
    if (!auth.userActive) {
      c.header('WWW-Authenticate', challenge)
      return c.json({ error: 'unauthenticated' }, 401)
    }
    // Per-token rate limit (fail-open by design) + the usage stamp — DURABLE
    // (the E2E dev run's lesson): see rateGateAndStamp().
    const limited = await rateGateAndStamp(cfg, auth, secret)
    if (limited) return limited
    const authInfo: McpAuthInfo = {
      token: secret,
      clientId: auth.grant.id,
      scopes: [],
      expiresAt: auth.grant.expiresAt ? Math.floor(new Date(auth.grant.expiresAt).getTime() / 1000) : undefined,
      mcp: auth,
    }
    return handler.fetch(c.req.raw, { authInfo })
  })
}

/** The /mcp route's rate-limit gate + usage stamp. Returns the 429 response when
 *  limited, null when the request may proceed. DURABLE WRITES: on Workers a
 *  floating `void p` is cancelled once the response returns (the E2E dev run
 *  proved it live — audit rows and stamps vanished), so every write here rides
 *  cfg.waitUntil (Workers) or is awaited (Node). */
async function rateGateAndStamp(cfg: Config, auth: McpAuth, secret: string): Promise<Response | null> {
  // Per-token rate limit (fail-open by design — the limiter's own contract).
  if (await hitRateLimit(cfg.db, MCP_RATE, `token:${auth.token.id.slice(0, 8)}`)) {
    const denied = auditMcp(cfg.db, {
      userId: auth.grant.userId, grantId: auth.grant.id, grantName: auth.grant.name,
      tool: '(rate-limited)', result: 'denied', summary: 'rate limit exceeded',
    })
    if (cfg.waitUntil) cfg.waitUntil(denied)
    else await denied
    return Response.json({ error: 'RATE_LIMITED', message: 'Too many requests — retry in a minute.' }, { status: 429 })
  }
  // Best-effort usage stamp (never fails the request) — PAT or OAuth pair
  // (the I4 "last used" check reads it back).
  const stamp = secret.startsWith('hat_') ? stampOAuthUsed(cfg.db, auth.token.id) : stampUsed(cfg.db, auth.token.id)
  if (cfg.waitUntil) cfg.waitUntil(stamp)
  else await stamp
  return null
}

/** Shared export for the admin API + tests: the rate rule + version. */
export { MCP_RATE as MCP_RATE_RULE, MCP_SERVER_VERSION }
