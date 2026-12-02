// e2e/mcp/lib/mcp.mjs — the MCP client drivers.
//
//   M1  McpSession  — the official SDK client (@modelcontextprotocol/client) over
//                     Streamable HTTP with a PAT. The MAIN driver (test spec §6).
//   M4  rawRpc      — plain fetch JSON-RPC for the negative tests (no token, bad
//                     token, query-string token, wrong Origin, malformed body…).
//   Pacing          — the server rate-limits 120 requests / 60s per token; the
//                     suite stays under it except in F13, which bursts a dedicated
//                     token on purpose.
//
// Every call is captured (redacted) as evidence for the current scenario.

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const MCP_RATE_LIMIT = 120
const MCP_RATE_WINDOW_MS = 60_000
const HEADROOM = 15 // stay comfortably under the cap

export class McpSession {
  constructor(ctx, secret, label = 'token') {
    this.ctx = ctx
    this.secret = secret
    this.label = label
    this.client = null
    this.calls = [] // timestamps of counted requests
  }

  /** Stay under the per-token fixed window (bucket = wall-clock minute). */
  async _count() {
    const now = Date.now()
    this.calls = this.calls.filter((t) => now - t < MCP_RATE_WINDOW_MS)
    if (this.calls.length >= MCP_RATE_LIMIT - HEADROOM) {
      // sleep into the next wall-clock bucket (fixed window, not rolling)
      const bucketEnd = (Math.floor(now / MCP_RATE_WINDOW_MS) + 1) * MCP_RATE_WINDOW_MS
      const wait = Math.max(bucketEnd - now, 500) + 250
      this.ctx.log('pace', { label: this.label, waitMs: wait, callsInWindow: this.calls.length })
      await new Promise((r) => setTimeout(r, wait))
      this.calls = []
    }
    this.calls.push(Date.now())
  }

  /** A transient edge blip gets retried with backoff — the M-1/L2 precedent at
   *  the session layer. The free-plan dev worker answers occasional requests with
   *  a Cloudflare 503 (error 1102 "Worker exceeded resource limits"); the episodes
   *  are bursty — ride 33nzlbzur saw four inside 16 minutes (12:43→12:59) — and
   *  the first cut of this retry (ONE retry after 1.2s) was outlasted twice while
   *  rescuing seven other calls. A real agent retries with backoff: 3 retries at
   *  2s/8s/20s (~30s total window), each logged; a genuine outage still fails
   *  through honestly. */
  async _withOneRetry(op, fn) {
    const backoff = [2_000, 8_000, 20_000]
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn()
      } catch (err) {
        if (attempt >= backoff.length) throw err
        this.ctx.log('session-retry', { label: this.label, op, attempt: attempt + 1, waitMs: backoff[attempt], error: String(err?.message ?? err).slice(0, 300) })
        await this.close() // force a fresh handshake on the retry
        await new Promise((r) => setTimeout(r, backoff[attempt]))
      }
    }
  }

  /** Connect lazily (initialize handshake) — one client stays alive for many calls. */
  async ensure() {
    if (this.client) return this.client
    await this._withOneRetry('connect', async () => {
      const transport = new StreamableHTTPClientTransport(new URL(this.ctx.baseUrl + '/mcp'), {
        requestInit: { headers: { Authorization: `Bearer ${this.secret}` } },
      })
      const client = new Client({ name: `hibana-e2e (${this.ctx.runId})`, version: '1.0.0' })
      this._count()
      await client.connect(transport)
      this.client = client
      this.ctx.log('mcp-connect', { label: this.label, url: this.ctx.baseUrl + '/mcp' })
    })
    return this.client
  }

  async listTools() {
    await this._count()
    const res = await this._withOneRetry('tools/list', async () => {
      const client = await this.ensure()
      return client.listTools()
    })
    const names = res.tools.map((t) => t.name).sort()
    this.ctx.log('tools/list', { label: this.label, count: names.length, tools: names })
    return { names, tools: res.tools }
  }

  /** Call a tool; never throws — returns { isError, code, structured, text }.
   *  A transient edge blip gets ONE reconnect+retry (the session-retry log);
   *  a second failure surfaces as TRANSPORT for the caller to handle. */
  async call(name, args = {}) {
    await this._count()
    let res
    try {
      res = await this._withOneRetry('tools/call', async () => {
        const client = await this.ensure()
        return client.callTool({ name, arguments: args })
      })
    } catch (err) {
      // protocol-level failure after the retry (HTTP error, timeout…) — record and surface it
      this.ctx.log('tools/call', { label: this.label, name, args, transportError: String(err?.message ?? err) })
      await this.close() // the session is poisoned — the next call reconnects fresh
      return { isError: true, code: 'TRANSPORT', structured: { code: 'TRANSPORT', message: String(err?.message ?? err) }, text: '' }
    }
    const text = (res.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    const structured = res.structuredContent ?? {}
    this.ctx.log('tools/call', { label: this.label, name, args, isError: res.isError === true, structured, text: text.slice(0, 2000) })
    return {
      isError: res.isError === true,
      code: structured.code ?? null,
      structured,
      text,
    }
  }

  async close() {
    if (this.client) { try { await this.client.close() } catch { /* best effort */ } }
    this.client = null
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// M4 — raw JSON-RPC over fetch (full header/body control for negative tests)
// ─────────────────────────────────────────────────────────────────────────────

export async function rawRpc(ctx, { path = '/mcp', method = 'POST', headers = {}, body, token, origin, tokenInQuery = false } = {}) {
  let url = ctx.baseUrl + path
  if (tokenInQuery && token) url += `?token=${encodeURIComponent(token)}`
  const h = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...headers,
  }
  if (origin !== undefined) h.Origin = origin
  if (token && !tokenInQuery) h.Authorization = `Bearer ${token}`
  const t0 = Date.now()
  let res
  try {
    res = await fetch(url, {
      method,
      headers: h,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(ctx.timeoutMs),
    })
  } catch (err) {
    ctx.log('raw-rpc', { url, error: String(err?.message ?? err) })
    return { status: 0, headers: {}, text: String(err?.message ?? err), ms: Date.now() - t0 }
  }
  const text = await res.text()
  const outHeaders = {}
  for (const [k, v] of res.headers) outHeaders[k] = v
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* SSE or non-JSON */ }
  ctx.log('raw-rpc', {
    url, method, status: res.status, headers: outHeaders,
    requestBody: body, responseText: text.slice(0, 4000),
  })
  return { status: res.status, headers: res.headers, text, json, ms: Date.now() - t0 }
}

/** One JSON-RPC request body, ready to send. */
export const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })
