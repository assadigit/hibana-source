#!/usr/bin/env node
// mcp/bridge/hibana-mcp.mjs — the Hibana local MCP bridge (HIBANA-MCP-SPEC §11).
//
// A tiny stdio→HTTPS proxy: MCP clients that only speak stdio (older Claude Code
// setups, local tools) connect here, and every call is forwarded to a real
// Hibana /mcp endpoint — cloud (https://hibana.ir/mcp) or a local Node Hibana
// (http://localhost:<port>/mcp) — with a personal access token (PAT). The
// bridge NEVER opens the database and NEVER caches: the server it talks to is
// the source of truth, so permissions, the master switch and the approval
// queue behave exactly as they do in the web app.
//
// ─── CONFIGURATION ────────────────────────────────────────────────────────────
// Environment variables (put them in the client's MCP config or your shell):
//   HIBANA_URL    required  the Hibana origin, e.g. https://hibana.ir
//                           (or http://localhost:8787 for a local Hibana)
//   HIBANA_TOKEN  required  a personal access token created in
//                           Settings → AI Access (starts with hib_)
//   HIBANA_TIMEOUT_MS        optional  request timeout, default 30000
//
// Run:
//   node mcp/bridge/hibana-mcp.mjs            (stdio server — the client starts it)
//   node mcp/bridge/hibana-mcp.mjs doctor     (connectivity checklist in the terminal)
//
// The token is only read from the environment and sent in the Authorization
// header. It is never printed, never logged.
// ─────────────────────────────────────────────────────────────────────────────

import { createInterface } from 'node:readline'

const CFG = {
  url: (process.env.HIBANA_URL ?? '').replace(/\/+$/, ''),
  token: process.env.HIBANA_TOKEN ?? '',
  timeoutMs: Number(process.env.HIBANA_TIMEOUT_MS ?? 30000),
}

function configError() {
  const missing = []
  if (!CFG.url) missing.push('HIBANA_URL')
  if (!CFG.token) missing.push('HIBANA_TOKEN')
  if (!missing.length) return null
  return `hibana-mcp: missing ${missing.join(' and ')}.\n` +
    `  HIBANA_URL    the Hibana origin, e.g. https://hibana.ir\n` +
    `  HIBANA_TOKEN  a token from Hibana → Settings → AI Access (starts with hib_)\n` +
    `Set them in your MCP client's env block or your shell, then try again.`
}

/** One JSON-RPC round-trip to the remote /mcp (stateless streamable HTTP). */
async function rpc(payload) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CFG.timeoutMs)
  try {
    const res = await fetch(`${CFG.url}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${CFG.token}`,
        Origin: CFG.url,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    const text = await res.text()
    if (!res.ok) {
      return { jsonrpc: '2.0', id: payload.id ?? null, error: { code: -32000, message: `Hibana answered HTTP ${res.status}${res.status === 401 ? ' — the token is missing, expired or revoked.' : ''}` } }
    }
    // Streamable HTTP answers SSE ("event: message\ndata: {…}") when offered.
    if (text.trimStart().startsWith('{')) return JSON.parse(text)
    const line = text.split('\n').find((l) => l.startsWith('data:'))
    if (!line) return { jsonrpc: '2.0', id: payload.id ?? null, error: { code: -32000, message: 'Hibana answered with an empty stream.' } }
    return JSON.parse(line.slice(5).trim())
  } catch (err) {
    const why = err instanceof Error && err.name === 'AbortError' ? `timed out after ${CFG.timeoutMs} ms` : String(err instanceof Error ? err.message : err)
    return { jsonrpc: '2.0', id: payload.id ?? null, error: { code: -32000, message: `Could not reach ${CFG.url}: ${why}` } }
  } finally {
    clearTimeout(timer)
  }
}

/** The stdio server: newline-delimited JSON-RPC on stdin/stdout (MCP stdio). */
async function serve() {
  const bad = configError()
  if (bad) {
    process.stderr.write(bad + '\n')
    process.exit(1)
  }
  const rl = createInterface({ input: process.stdin, terminal: false })
  rl.on('line', (line) => {
    line = line.trim()
    if (!line) return
    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      return // a malformed line is ignored — the protocol is line-framed
    }
    if (msg.method === undefined) return // a response to something we never sent
    if (msg.id === undefined || msg.id === null) {
      // A notification (initialized, cancelled…) — nothing to answer.
      return
    }
    void rpc(msg).then((answer) => {
      process.stdout.write(JSON.stringify(answer) + '\n')
    })
  })
  process.stderr.write(`hibana-mcp: bridging stdio → ${CFG.url}/mcp\n`)
}

// ─── doctor: the §7.7 connectivity checklist, in the terminal ────────────────

async function doctor() {
  const bad = configError()
  if (bad) {
    console.log(bad)
    process.exit(1)
  }
  const t0 = Date.now()
  const results = []
  const step = (ok, label, detail = '') => { results.push(ok); console.log(` ${ok ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`) }

  // 3. the endpoint answers from the outside
  const probe = await rpc({ jsonrpc: '2.0', id: 0, method: 'tools/list' })
  const endpointOk = !probe.error
  step(endpointOk, 'The Hibana endpoint answers', endpointOk ? `${CFG.url}/mcp` : probe.error?.message ?? '')
  if (!endpointOk) {
    console.log('\nFix the endpoint first, then run doctor again.')
    process.exit(1)
  }

  // 4. the handshake + the tool list
  const tools = probe.result?.tools?.map((t) => t.name) ?? []
  step(tools.length > 0, 'The MCP handshake works', `the token sees ${tools.length} tool(s): ${tools.join(', ')}`)

  // 2. the token's identity + mode (whoami)
  const who = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } })
  const w = who.result?.structuredContent ?? {}
  step(w.healthy === true, 'The token is valid', `${w.token ?? '?'} — ${w.access ?? '?'} · mode: ${w.mode ?? '?'}${w.expires_at ? ` · expires ${String(w.expires_at).slice(0, 10)}` : ''}`)

  // 5. a read check
  if (tools.includes('list_projects')) {
    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_projects', arguments: { limit: 1 } } })
    step(!list.error && !list.result?.isError, 'A read call works', `${list.result?.structuredContent?.count ?? 0} project(s) listed`)
  } else {
    step(true, 'A read call works', 'skipped — this token cannot read projects')
  }

  // 6. a write dry-run (nothing is written)
  if (tools.includes('create_todo')) {
    const dry = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_todo', arguments: { title: 'doctor dry-run', dry_run: true } } })
    const d = dry.result?.structuredContent ?? {}
    step(!dry.error && !dry.result?.isError, 'A write dry-run works', d.dry_run === true ? 'nothing was written' + (d.would_be_sent_to_approval ? ' — a real change would wait for approval' : '') : String(d.message ?? ''))
  } else {
    step(true, 'A write dry-run works', 'skipped — this token cannot write')
  }

  // 7. isolation: a foreign id must be refused
  if (tools.includes('get_project')) {
    const iso = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_project', arguments: { project_id: '00000000-0000-4000-8000-000000000000' } } })
    const refused = iso.result?.structuredContent?.code === 'NOT_FOUND' || iso.result?.isError === true
    step(refused, 'Isolation holds', 'an unknown id was refused')
  } else {
    step(true, 'Isolation holds', 'skipped — no project read on this token')
  }

  // 8. response time
  step(true, 'Response time', `${Date.now() - t0} ms for the whole checklist`)

  const failed = results.filter((r) => !r).length
  console.log(failed === 0 ? '\nAll checks passed — the bridge is ready.' : `\n${failed} check(s) failed.`)
  process.exit(failed === 0 ? 0 : 1)
}

if (process.argv[2] === 'doctor') {
  void doctor()
} else {
  void serve()
}
