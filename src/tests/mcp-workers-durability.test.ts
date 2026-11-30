// src/tests/mcp-workers-durability.test.ts — the Stage B (dev worker) E2E catches,
// made permanent as regression tests (the tester's round, R12-R14).
//
// WHAT THE DEV RUN CAUGHT (evidence docs/mcp/e2e/evidence/dev-jje4sdtbl/):
//   F15 — only 4 of hundreds of audit rows ever landed on the dev D1;
//   D6  — pending approvals never expired (the sweep never ran);
//   A3/A5 — the Settings "Test connectivity" self-probe answered 404 on the
//          workers.dev origin (a worker cannot network-fetch its own
//          *.workers.dev URL — Cloudflare's edge refuses it).
//
// ROOT CAUSE (F15/D6): every one of those writes was a floating `void promise` —
// on Cloudflare Workers a promise not handed to `ctx.waitUntil` is CANCELLED the
// moment the response returns. Node finishes floating promises, which is exactly
// why the local suite was green and the deployed worker was not.
//
// THE FIXES UNDER TEST:
//   R12 — a tool call does not resolve before its audit INSERT (awaited on Node,
//         waitUntil on Workers);
//   R13 — the overview response does not resolve before the retention sweep's
//         stamp INSERT (awaited);
//   R14 — the connectivity checklist probes through the SELF service binding on
//         *.workers.dev origins, and keeps the plain network fetch elsewhere.
//
// The await-semantics are proven DETERMINISTICALLY by holding the write on a
// test-controlled deferred: with the old fire-and-forget code the response
// settles while the write is still suspended (these tests fail); with the fix
// the response waits for it (they pass). No timing flakiness — a settled-early
// response is observed directly, not raced.

import { describe, it, expect } from 'vitest'
import { Client } from '@modelcontextprotocol/client'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import { createGrant, setMcpEnabled } from '../services/mcp/grants'
import { createToken } from '../services/mcp/tokens'
import { runConnectivityChecks } from '../routes/mcp/connectivity'
import type { Db } from '../db/types'
import type { Config } from '../types'

const ORIGIN = 'http://local.test'

/** A Db whose matching WRITES hang on a test-controlled gate (reads pass through).
 *  The discriminator for "was it awaited?": an awaited caller stays pending until
 *  release(); a fire-and-forget caller settles immediately. */
function holdWrites(db: Db, match: (sql: string) => boolean): { db: Db; release(): void; held: () => number } {
  let release!: () => void
  let held = 0
  const gate = new Promise<void>((res) => { release = res })
  const proxy: Db = {
    query: (sql: string, params?: unknown[]) => db.query(sql, params),
    execute: async (sql: string, params?: unknown[]) => {
      if (match(sql)) {
        held++
        await gate
      }
      return db.execute(sql, params)
    },
    transaction: <T,>(fn: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>) => db.transaction(fn),
  }
  return { db: proxy, release, held: () => held }
}

/** Has `p` settled after `ms`? (a tiny poll — deterministic enough at 150ms for a
 *  response that settles in <10ms when the write is NOT awaited). */
async function settledAfter(p: unknown, ms: number): Promise<boolean> {
  let settled = false
  void Promise.resolve(p).then(() => { settled = true }, () => { settled = true })
  await new Promise((r) => setTimeout(r, ms))
  return settled
}

function baseConfig(db: Db): Config {
  return { db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined }
}

async function setupToken(db: Db): Promise<{ userId: string; secret: string; tokenRowId: string }> {
  const userId = await makeUser(db)
  await setMcpEnabled(db, userId, true)
  await createGrant(db, userId, { name: 'Durability probe', areas: { projects: 'read' } as never, scope: 'all', projectIds: [], approval: 'direct', expiryDays: 0 })
  const grants = await db.query<{ id: string }>('SELECT id FROM mcp_grants WHERE user_id = ?', [userId])
  const tok = await createToken(db, userId, grants[0].id)
  if (!tok) throw new Error('test setup: token creation failed')
  return { userId, secret: tok.secret, tokenRowId: tok.tokenRowId }
}

// --- R12: the audit row is durable before the tool response -------------------------

describe('Workers durability (the dev-run catches, R12-R14)', () => {
  it('R12 — a tool call does NOT resolve while its audit INSERT is still suspended (awaited/waitUntil, never fire-and-forget)', async () => {
    const real = makeTestDb()
    try {
      const { userId, secret } = await setupToken(real.db)
      const gate = holdWrites(real.db, (sql) => /INSERT INTO mcp_audit_log/.test(sql))
      const app = createApp(baseConfig(gate.db))

      // point the SDK transport at the app under test
      const realFetch = globalThis.fetch
      ;(globalThis as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
        app.fetch(new Request(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init))) as typeof fetch
      const client = new Client({ name: 'durability-test', version: '1.0.0' })
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
        const callP = client.callTool({ name: 'list_projects', arguments: {} })
        const callSettled = await settledAfter(callP, 150)
        // OLD CODE (void auditMcp): the response settles with the INSERT still
        // suspended — exactly the Workers cancellation window that ate the dev
        // worker's audit trail. The fix keeps the response open until the write lands.
        expect(callSettled).toBe(false)
        expect(gate.held()).toBeGreaterThanOrEqual(1)
        gate.release()
        await callP
      } finally {
        ;(globalThis as { fetch: typeof fetch }).fetch = realFetch
        await client.close()
      }
      const rows = await real.db.query<{ tool: string }>("SELECT tool FROM mcp_audit_log WHERE user_id = ? ORDER BY created_at DESC", [userId])
      expect(rows.some((r) => r.tool === 'list_projects')).toBe(true)
    } finally {
      real.close()
    }
  })

  it('R13 — the overview response does NOT resolve while the retention sweep stamp is still suspended (awaited, never fire-and-forget)', async () => {
    const real = makeTestDb()
    try {
      const userId = await makeUser(real.db)
      const gate = holdWrites(real.db, (sql) => /INSERT INTO rate_limits/.test(sql))
      const app = createApp(baseConfig(gate.db))
      const session = await createSession(real.db, userId)

      const resP = app.fetch(new Request(`${ORIGIN}/api/mcp-settings/overview`, {
        headers: { Cookie: `__Host-hibana_session=${session}`, Origin: ORIGIN },
      }))
      const settled = await settledAfter(resP, 150)
      expect(settled).toBe(false) // OLD CODE (void sweepMcpLazy): settles immediately
      gate.release()
      const res = await resP
      expect(res.status).toBe(200)
      expect(gate.held()).toBeGreaterThanOrEqual(1)
    } finally {
      real.close()
    }
  })

  it('R14 — the connectivity self-probe rides the SELF binding whenever the worker has one (a worker cannot network-fetch its own URL on ANY origin — workers.dev 404, custom domain 522), and the plain network fetch only when there is no binding (the Node self-host)', async () => {
    const real = makeTestDb()
    try {
      const { userId, tokenRowId } = await setupToken(real.db)

      const probed: string[] = []
      const cfg = baseConfig(real.db)
      cfg.selfFetch = async (req: Request) => {
        probed.push(req.url)
        // the credential-free endpoint probe only needs "it answered like an MCP
        // endpoint" — an auth challenge is exactly that
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32001, message: 'unauthenticated' } }), { status: 401, headers: { 'Content-Type': 'application/json' } })
      }

      // a workers.dev origin → the SELF binding takes the probe
      const workersDev = await runConnectivityChecks(cfg, tokenRowId, 'https://hibana.aliassadi.workers.dev')
      expect(probed.length).toBeGreaterThanOrEqual(1)
      expect(probed[0]).toBe('https://hibana.aliassadi.workers.dev/mcp')
      expect(workersDev.checks.find((c) => c.id === 3)?.state).toBe('pass')

      // a custom-domain origin → the binding takes the probe TOO (the live prod
      // catch: the plain self-fetch to hibana.ir answered HTTP 522)
      probed.length = 0
      const custom = await runConnectivityChecks(cfg, tokenRowId, 'https://hibana.ir')
      expect(probed.length).toBeGreaterThanOrEqual(1)
      expect(probed[0]).toBe('https://hibana.ir/mcp')
      expect(custom.checks.find((c) => c.id === 3)?.state).toBe('pass')

      // NO binding (the Node self-host) → the plain network fetch, which for a
      // dead origin simply fails (hermetic — .example never resolves)
      cfg.selfFetch = undefined
      probed.length = 0
      const node = await runConnectivityChecks(cfg, tokenRowId, 'https://hibana.example')
      expect(probed.length).toBe(0)
      expect(node.checks.find((c) => c.id === 3)?.state).toBe('fail')

      // revoke the probe leftovers
      await real.db.execute('DELETE FROM mcp_tokens WHERE user_id = ?', [userId])
    } finally {
      real.close()
    }
  })
})
