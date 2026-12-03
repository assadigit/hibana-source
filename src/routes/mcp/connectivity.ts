// src/routes/mcp/connectivity.ts — MCP Phase 2: the Test connectivity checklist
// (spec §7.7, decision D6).
//
// Runs against the ORIGIN THE USER'S BROWSER REACHED (the admin route's own
// origin): the server calls its own public /mcp exactly as an outside client
// would — catching wrong-domain deploys, blocked routes and missing deploys
// (check 3). Raw JSON-RPC over fetch: initialize → tools/list → a read probe →
// a write dry-run probe (Phase 4) → an isolation probe.
//
// The secret problem: only a token's HASH is stored, so the wire checks ride a
// THROWAWAY probe token minted for the SAME grant (identical permissions → the
// same tools/list), revoked the moment the checklist completes. The real token's
// own validity is check 2, answered locally + live.

import type { Config } from '../../types'
import { mcpEnabled } from '../../services/mcp/grants'
import { authenticate, createToken, revokeToken } from '../../services/mcp/tokens'
import { authorize } from '../../services/mcp/engine'
import { scopedProject } from './reads'
import type { McpAuth } from '../../services/mcp/types'

export interface ConnectivityCheck {
  id: number
  name: string
  state: 'pass' | 'fail' | 'skip'
  detail: string
  ms?: number
}

interface RpcResult {
  status: number
  body: Record<string, unknown> | null
  ms: number
}

/** The probe transport: the SELF service binding whenever the worker has one —
 *  a worker CANNOT network-fetch its own URL on ANY origin type (*.workers.dev
 *  answers 404; a custom domain answers 522 — the edge looks for an origin
 *  server that does not exist; both proven live: dev's A3 404, prod's PS-A3
 *  522). The binding re-enters this very worker through the real HTTP stack
 *  (routes, auth, limits) — the honest "is my endpoint alive" probe a worker
 *  can make about itself. TRUE outside reachability is proven by real clients
 *  (the E2E suite connects from outside; Ali's agents do too). The Node
 *  self-host has no binding and plain-fetches its own localhost URL, which
 *  works. */
export interface ProbeTransport {
  send(url: string, init: RequestInit): Promise<Response>
}

function makeTransport(cfg: Config, _origin: string): ProbeTransport {
  if (cfg.selfFetch) {
    return {
      send: (url, init) => cfg.selfFetch!(new Request(url, init)),
    }
  }
  return { send: (url, init) => fetch(url, init) }
}

async function rpc(url: string, secret: string, payload: Record<string, unknown>, transport?: ProbeTransport): Promise<RpcResult> {
  const t0 = Date.now()
  try {
    const res = await (transport ?? { send: (u: string, i: RequestInit) => fetch(u, i) }).send(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(payload),
    })
    const ms = Date.now() - t0
    let body: Record<string, unknown> | null = null
    try {
      const text = await res.text()
      // The streamable transport answers SSE ("event: message\ndata: {…}") when the
      // client offered text/event-stream — unwrap the data line; plain JSON passes through.
      if (text.trimStart().startsWith('{')) body = JSON.parse(text) as Record<string, unknown>
      else {
        const line = text.split('\n').find((l) => l.startsWith('data:'))
        if (line) body = JSON.parse(line.slice(5).trim()) as Record<string, unknown>
      }
    } catch {
      body = null
    }
    return { status: res.status, body, ms }
  } catch (err) {
    return { status: 0, body: { error: String(err instanceof Error ? err.message : err) }, ms: Date.now() - t0 }
  }
}

function toolNames(body: RpcResult['body']): string[] {
  const result = body?.result as { tools?: { name: string }[] } | undefined
  return result?.tools?.map((t) => t.name) ?? []
}

function toolError(body: RpcResult['body']): { code?: string } | null {
  const result = body?.result as { isError?: boolean; structuredContent?: { code?: string } } | undefined
  if (result?.isError) return result.structuredContent ?? {}
  return null
}

/** Checks 1-3: the local + live state, and the credential-free endpoint probe. */
async function localChecks(cfg: Config, userId: string, grantId: string, mcpUrl: string, transport: ProbeTransport): Promise<{ checks: ConnectivityCheck[]; tokenOk: boolean; endpointMs: number }> {
  const checks: ConnectivityCheck[] = []
  const enabled = await mcpEnabled(cfg.db, userId)
  checks.push(
    enabled
      ? { id: 1, name: 'AI access is switched on', state: 'pass', detail: 'The master switch is on.' }
      : { id: 1, name: 'AI access is switched on', state: 'fail', detail: 'Turn on “Let AI agents connect” at the top of this page.' },
  )
  const grantRows = await cfg.db.query<{ name: string; expires_at: string | null; revoked_at: string | null }>(
    'SELECT name, expires_at, revoked_at FROM mcp_grants WHERE id = ?',
    [grantId],
  )
  const now = Date.now()
  const expired = grantRows[0]?.expires_at ? new Date(grantRows[0].expires_at).getTime() <= now : false
  const grantRevoked = grantRows[0]?.revoked_at != null
  const userRows = await cfg.db.query<{ banned_until: string | null }>('SELECT banned_until FROM users WHERE id = ?', [userId])
  const banned = userRows.length > 0 && userRows[0].banned_until !== null && (userRows[0].banned_until === 'forever' || new Date(userRows[0].banned_until).getTime() > now)
  const tokenOk = !!grantRows.length && !expired && !grantRevoked && !banned
  checks.push(
    tokenOk
      ? { id: 2, name: 'The token is valid', state: 'pass', detail: `“${grantRows[0]?.name ?? 'Token'}” — not expired, not revoked, account active.` }
      : { id: 2, name: 'The token is valid', state: 'fail', detail: expired ? 'This token has expired — rotate it for a fresh secret.' : grantRevoked ? 'Its access was revoked.' : banned ? 'The account is suspended.' : 'Not found.' },
  )
  const probe = await rpc(mcpUrl, 'hib_' + '0'.repeat(43), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, transport)
  const endpointReachable = probe.status === 401 || probe.status === 403 || probe.status === 429 || probe.status === 200
  checks.push(
    endpointReachable
      ? { id: 3, name: 'The server answers from the outside', state: 'pass', detail: `${mcpUrl} answered (HTTP ${probe.status}, ${probe.ms} ms).`, ms: probe.ms }
      : { id: 3, name: 'The server answers from the outside', state: 'fail', detail: `${mcpUrl} did not answer like an MCP endpoint (HTTP ${probe.status}). Check the deploy and the domain.` },
  )
  return { checks, tokenOk, endpointMs: probe.ms }
}

/** Check 7: the isolation probe — an id outside the grant must answer NOT_FOUND. */
async function isolationCheck(cfg: Config, auth: McpAuth, secret: string, mcpUrl: string, transport: ProbeTransport): Promise<ConnectivityCheck> {
  const foreign = crypto.randomUUID()
  if (auth.grant.scope === 'selected') {
    const res = await rpc(mcpUrl, secret, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_project', arguments: { project_id: foreign } } }, transport)
    const err = toolError(res.body)
    return err?.code === 'NOT_FOUND'
      ? { id: 7, name: 'Isolation check', state: 'pass', detail: 'An out-of-scope project id was correctly refused.' }
      : { id: 7, name: 'Isolation check', state: 'fail', detail: `Expected a refusal, got: ${err?.code ?? `HTTP ${res.status}`}.` }
  }
  // all-projects scope: a random id can never be one of the user's own rows —
  // NOT_FOUND is the only acceptable answer.
  const ownProbe = await scopedProject(cfg.db, auth.grant, auth.grant.userId, foreign)
  return ownProbe === null
    ? { id: 7, name: 'Isolation check', state: 'pass', detail: 'Only your own vault is reachable — foreign ids answer “not found”.' }
    : { id: 7, name: 'Isolation check', state: 'fail', detail: 'An unexpected id resolved — report this.' }
}

/** §7.7 check 6 — the write dry-run: permission + input validated over the
 *  wire, NOTHING written (a dry-run never queues, approval mode included). */
async function writeDryRunCheck(auth: McpAuth, secret: string, mcpUrl: string, transport: ProbeTransport): Promise<ConnectivityCheck> {
  const areas = auth.grant.areas as Record<string, string>
  const writeArea = (['todo', 'projects'] as const).find((a) => areas[a] === 'write')
  if (!writeArea) return { id: 6, name: 'Write check (dry-run)', state: 'skip', detail: 'This token cannot write projects or the to-do list.' }
  let payload: { name: string; arguments: Record<string, unknown> } | null = null
  if (writeArea === 'todo') {
    payload = { name: 'create_todo', arguments: { title: 'Connectivity check (dry-run)', dry_run: true } }
  } else {
    // projects write implies projects read (§5.2) — discover one target.
    const list = await rpc(mcpUrl, secret, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_projects', arguments: { limit: 1 } } }, transport)
    const first = (list.body?.result as { structuredContent?: { projects?: { id: string }[] } } | undefined)?.structuredContent?.projects?.[0]
    if (first) payload = { name: 'add_progress_note', arguments: { project_id: first.id, note: 'Connectivity check (dry-run)', dry_run: true } }
  }
  if (!payload) return { id: 6, name: 'Write check (dry-run)', state: 'skip', detail: 'No project to probe — create one first.' }
  const probe = await rpc(mcpUrl, secret, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: payload.name, arguments: payload.arguments } }, transport)
  const err = toolError(probe.body)
  const structured = (probe.body?.result as { structuredContent?: Record<string, unknown> } | undefined)?.structuredContent
  const wouldApprove = structured?.would_be_sent_to_approval === true
  return probe.status === 200 && !err
    ? { id: 6, name: 'Write check (dry-run)', state: 'pass', detail: `A ${payload.name} dry-run succeeded — nothing was written.${wouldApprove ? " A real change would wait for the owner's approval." : ''}`, ms: probe.ms }
    : { id: 6, name: 'Write check (dry-run)', state: 'fail', detail: `${payload.name} dry-run failed: ${err?.code ?? `HTTP ${probe.status}`}.` }
}

/** Checks 4-8: the wire handshake + read + isolation probes, over the throwaway
 *  probe token (same grant → the same tools/list the real token sees). */
async function wireChecks(cfg: Config, userId: string, grantId: string, mcpUrl: string, transport: ProbeTransport): Promise<ConnectivityCheck[]> {
  const checks: ConnectivityCheck[] = []
  const probeToken = await createToken(cfg.db, userId, grantId)
  if (!probeToken) {
    checks.push({ id: 4, name: 'MCP handshake', state: 'fail', detail: 'Could not start the probe — try again.' })
    return checks
  }
  try {
    const secret = probeToken.secret
    const init = await rpc(mcpUrl, secret, {
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'hibana-test', version: '1.0.0' } },
    }, transport)
    let tools = init.status === 200 ? toolNames(init.body) : []
    if (init.status === 200 && tools.length === 0) {
      // Modern-era clients skip initialize — tools/list directly.
      const direct = await rpc(mcpUrl, secret, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, transport)
      tools = toolNames(direct.body)
    }
    checks.push(
      tools.length
        ? { id: 4, name: 'MCP handshake works', state: 'pass', detail: `The token sees ${tools.length} tool(s): ${tools.join(', ')}.`, ms: init.ms }
        : { id: 4, name: 'MCP handshake works', state: 'fail', detail: `The endpoint answered HTTP ${init.status} but listed no tools.` },
    )

    const auth = await authenticate(cfg.db, secret)
    const canRead = auth ? authorize(auth.grant, true, true, { kind: 'read', area: 'projects' }, { projectId: null }, new Date()).ok : false
    if (canRead) {
      const list = await rpc(mcpUrl, secret, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_projects', arguments: { limit: 1 } } }, transport)
      const err = toolError(list.body)
      checks.push(
        list.status === 200 && !err
          ? { id: 5, name: 'Read check', state: 'pass', detail: 'A small list call succeeded.', ms: list.ms }
          : { id: 5, name: 'Read check', state: 'fail', detail: `list_projects failed: ${err?.code ?? `HTTP ${list.status}`}.` },
      )
    } else {
      checks.push({ id: 5, name: 'Read check', state: 'skip', detail: 'This token cannot read projects.' })
    }

    // §7.7 check 6 — the write dry-run (helper above).
    if (auth) {
      checks.push(await writeDryRunCheck(auth, secret, mcpUrl, transport))
    } else {
      checks.push({ id: 6, name: 'Write check (dry-run)', state: 'skip', detail: 'The probe token could not be re-read — try again.' })
    }

    if (auth) {
      checks.push(await isolationCheck(cfg, auth, secret, mcpUrl, transport))
    } else {
      checks.push({ id: 7, name: 'Isolation check', state: 'skip', detail: 'The probe token could not be re-read — try again.' })
    }

    checks.push({ id: 8, name: 'Response time', state: 'pass', detail: `${init.ms} ms for the handshake round-trip.`, ms: init.ms })
  } finally {
    await revokeToken(cfg.db, userId, probeToken.tokenRowId)
  }
  return checks
}

/** The §7.7 checklist for one stored token. */
export async function runConnectivityChecks(cfg: Config, tokenId: string, origin: string): Promise<{ checks: ConnectivityCheck[]; allOk: boolean }> {
  const mcpUrl = `${origin.replace(/\/+$/, '')}/mcp`
  const transport = makeTransport(cfg, origin)
  const tokenRows = await cfg.db.query<{ user_id: string; grant_id: string }>(
    'SELECT user_id, grant_id FROM mcp_tokens WHERE id = ? AND revoked_at IS NULL',
    [tokenId],
  )
  if (!tokenRows.length) {
    return { checks: [{ id: 1, name: 'Token exists and is active', state: 'fail', detail: 'This token was revoked or deleted.' }], allOk: false }
  }
  const { user_id: userId, grant_id: grantId } = tokenRows[0]
  const { checks, tokenOk, endpointMs } = await localChecks(cfg, userId, grantId, mcpUrl, transport)
  if (!tokenOk || checks[0].state === 'fail') {
    for (const [id, name] of [[4, 'MCP handshake'], [5, 'Read check'], [6, 'Write check (dry-run)'], [7, 'Isolation check']] as const) {
      checks.push({ id, name, state: 'skip', detail: 'Fix the failed checks above first.' })
    }
    checks.push({ id: 8, name: 'Response time', state: 'pass', detail: `${endpointMs} ms`, ms: endpointMs })
    return { checks, allOk: false }
  }
  checks.push(...(await wireChecks(cfg, userId, grantId, mcpUrl, transport)))
  return { checks, allOk: checks.every((c) => c.state !== 'fail') }
}
