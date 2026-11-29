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
//   2. Bearer auth: `Authorization: Bearer hib_…` ONLY (never URLs/query
//      strings). Everything is loaded LIVE per request (token hash lookup →
//      grant → master switch → user status) so edits/revocations are instant.
//   3. Master switch off → 403 MCP_DISABLED (S1: blocks immediately, tokens kept).
//   4. Rate limit per token (D1 fixed window — the free-tier-friendly limiter).
//   5. The SDK handler: a fresh McpServer per request, tools registered by
//      grant visibility (tools/list filtering, §6.1).
//
// 401s carry `WWW-Authenticate: Bearer` (no resource_metadata yet — OAuth
// discovery arrives with Phase 3, which is also the /mcp/token contingency
// decision of RECON §4.9: no OAuth advertised, no client can fall back to it).

import type { Hono } from 'hono'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import type { Config, UserRow } from '../../types'
import { authenticate, stampUsed } from '../../services/mcp/tokens'
import { auditMcp } from '../../services/mcp/grants'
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
    if (!secret) {
      c.header('WWW-Authenticate', 'Bearer')
      return c.json({ error: 'unauthenticated' }, 401)
    }
    let auth: McpAuth | null = null
    try {
      auth = await authenticate(cfg.db, secret)
    } catch (err) {
      log.error('mcp_auth_error', { err: err instanceof Error ? { message: err.message } : String(err) })
      c.header('WWW-Authenticate', 'Bearer')
      return c.json({ error: 'unauthenticated' }, 401)
    }
    if (!auth) {
      c.header('WWW-Authenticate', 'Bearer')
      return c.json({ error: 'unauthenticated' }, 401)
    }
    if (!auth.enabled) {
      // S1: the kill switch — blocks immediately, keeps tokens.
      return c.json({ error: 'MCP_DISABLED', message: 'AI access is switched off in Hibana Settings.' }, 403)
    }
    if (!auth.userActive) {
      c.header('WWW-Authenticate', 'Bearer')
      return c.json({ error: 'unauthenticated' }, 401)
    }
    // Per-token rate limit (fail-open by design — the limiter's own contract).
    if (await hitRateLimit(cfg.db, MCP_RATE, `token:${auth.token.id.slice(0, 8)}`)) {
      void auditMcp(cfg.db, {
        userId: auth.grant.userId, grantId: auth.grant.id, grantName: auth.grant.name,
        tool: '(rate-limited)', result: 'denied', summary: 'rate limit exceeded',
      })
      return c.json({ error: 'RATE_LIMITED', message: 'Too many requests — retry in a minute.' }, 429)
    }
    // Best-effort usage stamp (never fails the request).
    void stampUsed(cfg.db, auth.token.id)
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

/** Shared export for the admin API + tests: the rate rule + version. */
export { MCP_RATE as MCP_RATE_RULE, MCP_SERVER_VERSION }
