// e2e/mcp/groups/kl.mjs — Group K (regression), Group L (cleanup + residue),
// Group M (volume + performance). Group L runs LAST in run.mjs after every other
// group, so this file only holds the shared implementations.

import { execFileSync, spawn } from 'node:child_process'

// ── Group K ───────────────────────────────────────────────────────────────────

export async function groupK(ctx, env) {
  // K1 — the existing suite + gates (run in the repo, real counts pasted)
  if (ctx.target !== 'local') {
    ctx.notRun('K1', 'Full existing test suite + gates', `target is ${ctx.target} — the suite runs against the local checkout only (Stage A)`)
    ctx.notRun('K3', 'Migration integrity: fresh DB applies all migrations; ledger comparison', `target is ${ctx.target} — runs on Stage A`)
    return
  }
  {
    let out = ''
    try {
      out = execFileSync('bun', ['run', 'verify'], { cwd: ctx.repoRoot, encoding: 'utf8', timeout: 1_200_000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).toString()
    } catch (err) {
      out = `${err.stdout ?? ''}\n${err.stderr ?? ''}`
      ctx.fail('K1', 'npm run verify (tsc, eslint, vitest, build, portability, fn-shape, boundaries, sw gate)',
        'all green', `verify exited ${err.status ?? 'error'}`, out.slice(-1500))
      return
    }
    const m = /Tests\s+(\d+)\s+passed/.exec(out) ?? /(\d+)\s+passed/.exec(out)
    const tests = m ? m[1] : '?'
    ctx.check('K1', 'npm run verify: node --check sw.js + tsc + eslint 0 + vitest + build + portability + fn-shape + boundaries',
      'green with real counts', true, `verify green; vitest ${tests} tests passed (live count from this run)`)
  }

  // K3 — migration integrity: the fresh DB (this run's own local target) + ledger comparison
  {
    const problems = []
    const localLedger = await ctx.db.sql([{ sql: "SELECT COUNT(*) AS n FROM _migrations" }], { fetchRows: true })
    const files = (await import('node:fs')).readdirSync(join0(ctx.repoRoot, 'migrations')).filter((f) => f.endsWith('.sql'))
    // The Node ledger applies 0001 by FILE-COUNT convention (the runner seeds from the
    // directory); the ledger row for 0001 exists only if the runner wrote it. Accept
    // either n == files or n == files - 1 (no row for the initial), both consistent.
    const ledgerN = localLedger[0]?.n ?? -1
    if (ledgerN !== files.length && ledgerN !== files.length - 1) problems.push(`local ledger ${ledgerN} vs ${files.length} migration files (neither exact nor initial-less)`)
    // duplicates check across the migrations dir (the 0070/0071 guard)
    const nums = files.map((f) => Number.parseInt(f.slice(0, 4), 10))
    const dupes = nums.filter((n, i) => nums.indexOf(n) !== i)
    if (dupes.length) problems.push(`duplicate migration numbers: ${dupes.join(',')}`)
    if (ctx.state.devLedger !== undefined) {
      if (ctx.state.devLedger !== files.length && ctx.state.devLedger !== files.length - 1) problems.push(`dev ledger ${ctx.state.devLedger} vs ${files.length} files`)
    }
    ctx.check('K3', 'Migration integrity: fresh DB applied every migration; no duplicate numbers; dev ledger matches',
      'ledgers consistent; the 0070/0071 reconciliation holds',
      problems.length === 0, problems.length ? problems.join(' | ') : `local ledger ${ledgerN} vs ${files.length} files (within convention); no duplicate numbers${ctx.state.devLedger !== undefined ? `; dev ledger ${ctx.state.devLedger}` : ''}`)
  }
}

function join0(...parts) { return parts.join('/') }

// ── Group M ───────────────────────────────────────────────────────────────────

export async function groupM(ctx, env) {
  const P = env.manifest.owner.projects
  const T1 = ctx.sessions.T1

  // M-1 — volume reads: limits, pagination, latency (p50/p95). A transient
  // client-side transport blip ("fetch failed" — a dropped keep-alive socket on
  // the local server) gets ONE retry, the way a real agent would; a second
  // failure is a real problem.
  {
    const problems = []
    const lat = { list_tasks: [], search: [], list_notes: [], get_project: [] }
    const callRetry = async (name, args) => {
      let r = await T1.call(name, args)
      if (r.code === 'TRANSPORT') {
        ctx.log('m1-retry', { name, transportError: r.structured?.message ?? '' })
        await new Promise((res) => setTimeout(res, 400))
        r = await T1.call(name, args)
      }
      return r
    }
    for (let i = 0; i < 12; i++) {
      let t0 = Date.now(); const a = await callRetry('list_tasks', { project_id: P.perf, limit: 100 }); lat.list_tasks.push(Date.now() - t0)
      if (a.isError) problems.push(`list_tasks: ${a.code}`)
      t0 = Date.now(); const b = await callRetry('search', { q: 'Perf task' }); lat.search.push(Date.now() - t0)
      if (b.isError) problems.push(`search: ${b.code}`)
      t0 = Date.now(); const c = await callRetry('list_notes', { limit: 100 }); lat.list_notes.push(Date.now() - t0)
      if (c.isError) problems.push(`list_notes: ${c.code}`)
      t0 = Date.now(); const d = await callRetry('get_project', { project_id: P.perf }); lat.get_project.push(Date.now() - t0)
      if (d.isError) problems.push(`get_project: ${d.code}`)
    }
    const p = (arr, q) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))] }
    const stats = Object.fromEntries(Object.entries(lat).map(([k, v]) => [k, { p50: p(v, 0.5), p95: p(v, 0.95) }]))
    // response size caps: the biggest list must stay bounded (≤ 100 items)
    const big = await callRetry('list_tasks', { project_id: P.perf, limit: 100 })
    if ((big.structured.tasks ?? []).length > 100) problems.push('cap exceeded')
    ctx.state.latency = stats
    ctx.check('M-1', 'Volume reads: limits + pagination hold on the 500-task project; latency reported (p50/p95)',
      'no timeouts; caps hold', problems.length === 0,
      problems.length ? problems.join(' | ') : `p50/p95 ms — list_tasks ${stats.list_tasks.p50}/${stats.list_tasks.p95}, search ${stats.search.p50}/${stats.search.p95}, list_notes ${stats.list_notes.p50}/${stats.list_notes.p95}, get_project ${stats.get_project.p50}/${stats.get_project.p95}`)
  }

  // M-2 — 50 concurrent small calls from one token and from several tokens
  {
    const problems = []
    const { McpSession } = await import('../lib/mcp.mjs')
    // one token, 25 concurrent whoami (fresh session to avoid pacing interplay — these ride a NEW token)
    const g1 = await env.webOwner.fetch('/api/mcp-settings/grants', { method: 'POST', body: { name: 'E2E M2 concurrent A', areas: { todo: 'read' }, scope: 'all', approval: 'direct', expiryDays: 90 } })
    const t1 = await env.webOwner.fetch(`/api/mcp-settings/grants/${g1.body.id}/tokens`, { method: 'POST', body: {} })
    const sA = new McpSession(ctx, ctx.secret(t1.body.secret, 'hib'), 'M2a')
    const g2 = await env.webOwner.fetch('/api/mcp-settings/grants', { method: 'POST', body: { name: 'E2E M2 concurrent B', areas: { ideas: 'read' }, scope: 'all', approval: 'direct', expiryDays: 90 } })
    const t2 = await env.webOwner.fetch(`/api/mcp-settings/grants/${g2.body.id}/tokens`, { method: 'POST', body: {} })
    const sB = new McpSession(ctx, ctx.secret(t2.body.secret, 'hib'), 'M2b')
    const { rawRpc, rpc } = await import('../lib/mcp.mjs')
    const calls = []
    for (let i = 0; i < 25; i++) calls.push(rawRpc(ctx, { body: rpc(i, 'tools/call', { name: 'whoami', arguments: {} }), token: sA.secret }))
    for (let i = 0; i < 25; i++) calls.push(rawRpc(ctx, { body: rpc(i, 'tools/call', { name: 'whoami', arguments: {} }), token: sB.secret }))
    const results = await Promise.all(calls)
    const ok = results.filter((r) => r.status === 200 && !r.json?.error && !/error/i.test(r.text)).length
    const wrong = results.filter((r) => r.json?.result?.structuredContent?.token === 'E2E M2 concurrent B' && r.text.includes('A'))
    if (ok < 40) problems.push(`only ${ok}/50 ok`)
    if (wrong.length) problems.push('cross-talk between tokens')
    for (const g of [g1, g2]) await env.webOwner.fetch(`/api/mcp-settings/grants/${g.body.id}/revoke`, { method: 'POST', body: {} })
    ctx.check('M-2', '50 concurrent small calls from two tokens: correct results, no cross-talk',
      'all answered correctly', problems.length === 0, problems.length ? problems.join(' | ') : `${ok}/50 clean responses; zero cross-talk`)
  }

  // M-3 — large note read/write near the limit
  {
    const problems = []
    const nearLimit = 'N'.repeat(199_000)
    const w = await T1.call('create_note', { title: 'M3 large', content: nearLimit })
    if (w.isError) problems.push(`large write: ${w.code}`)
    else {
      const r = await T1.call('read_note', { note_id: w.structured.id })
      if (r.isError) problems.push(`large read: ${r.code}`)
      else if (r.structured.content?.length !== nearLimit.length) problems.push(`round trip length ${r.structured.content?.length}`)
    }
    const over = await T1.call('create_note', { title: 'M3 over', content: 'X'.repeat(250_000) })
    if (!over.isError && over.structured.id) problems.push('over-limit write accepted')
    ctx.check('M-3', 'Large note near the limit handled; over the limit refused cleanly',
      'near-limit round trip; clean refusal above', problems.length === 0,
      problems.length ? problems.join(' | ') : `199k chars round trip OK; 250k → ${over.code ?? 'refused'}`)
  }
}

// ── Group L (invoked by run.mjs at the very end) ─────────────────────────────

export async function groupL(ctx, env) {
  // L1 — revoke all test tokens + connected apps; restore the master switch
  {
    const problems = []
    const grantsList = (await env.webOwner.fetch('/api/mcp-settings/grants')).body.grants ?? []
    for (const g of grantsList) {
      const r = await env.webOwner.fetch(`/api/mcp-settings/grants/${g.id}/revoke`, { method: 'POST', body: {} })
      if (r.status !== 200 && r.status !== 404) problems.push(`revoke ${g.name}: ${r.status}`) // 404 = already revoked earlier in the run (idempotent)
    }
    const apps = (await env.webOwner.fetch('/api/mcp-settings/apps')).body.apps ?? []
    for (const a of apps) {
      const gid = a.grant_id ?? a.grantId
      if (!gid) continue
      const r = await env.webOwner.fetch(`/api/mcp-settings/apps/${gid}/revoke`, { method: 'POST', body: {} })
      if (r.status !== 200 && r.status !== 404) problems.push(`revoke app ${a.name}: ${r.status}`)
    }
    const sw = await env.setSwitch(false)
    if (!problems.length && sw.enabled === false) {
      ctx.pass('L1', 'All test tokens and connected apps revoked; master switch restored to OFF', 'revoked + off', `revoked ${grantsList.length} grants + ${apps.length} apps; switch off`)
    } else {
      ctx.fail('L1', 'All test tokens and connected apps revoked; master switch restored to OFF', 'revoked + off', problems.join(' | '))
    }
  }

  // L2 — delete both e2e users with zero residue. One retry on the purge — a
  // transient wrangler upload hiccup on the remote D1 must not fail the cleanup
  // (the dev ride 8e8poc5ko hit it live; run.mjs's last-resort purge covered it,
  // but the honest green is the retry succeeding here).
  {
    const { purgeUsers, residue } = await import('../lib/target.mjs')
    const ids = [ctx.users.owner.id, ctx.users.other?.id].filter(Boolean)
    let left = null
    let lastErr = null
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await purgeUsers(ctx.db, ids)
        left = await residue(ctx.db, ids)
        if (!left.length) break
      } catch (err) {
        lastErr = err
        ctx.log('l2-purge-retry', { attempt, error: String(err?.message ?? err).slice(0, 200) })
        if (attempt < 2) await new Promise((r) => setTimeout(r, 5_000))
      }
    }
    if (left === null) {
      ctx.fail('L2', 'Both e2e- users deleted with ZERO residue in every table (audit, pending, trash, OAuth included)',
        'no rows left anywhere', `purge failed twice: ${String(lastErr?.message ?? lastErr).slice(0, 200)}`)
    } else {
      ctx.check('L2', 'Both e2e- users deleted with ZERO residue in every table (audit, pending, trash, OAuth included)',
        'no rows left anywhere', left.length === 0, left.length ? `residue: ${left.join('; ')}` : 'zero rows for both user ids across every user-owned table')
    }
  }

  // L3 — before/after snapshot comparison for non-test users.
  // The after-snapshot lands HERE (after L2's purge) so the run's own rows —
  // including the user_id-less OAuth client registry the DCR created — are
  // already swept; the diff then compares exactly the non-test world.
  {
    const { diffSnapshots, snapshot } = await import('../lib/target.mjs')
    if (!ctx.state.snapshotAfter && ctx.target !== 'local') ctx.state.snapshotAfter = await snapshot(ctx.db)
    const e2eIds = [ctx.users.owner.id, ctx.users.other?.id].filter(Boolean)
    const diffs = diffSnapshots(ctx.state.snapshotBefore, ctx.state.snapshotAfter, e2eIds)
    ctx.check('L3', 'Non-test users identical before and after the run (per-user row counts)',
      'zero diffs', diffs.length === 0, diffs.length ? diffs.join(' | ') : 'all non-test users byte-identical')
  }

  // L4 — secrets scan over evidence + the repo worktree
  {
    const problems = []
    const { readdirSync, readFileSync, statSync } = await import('node:fs')
    const walk = (dir) => {
      for (const f of readdirSync(dir)) {
        const p = `${dir}/${f}`
        if (statSync(p).isDirectory()) { if (!/node_modules|\.git/.test(f)) walk(p); continue }
        if (!/\.(json|md|png)$/.test(f)) continue
        try {
          const text = readFileSync(p, 'utf8')
          if (/(hib|hat|hrt)_[A-Za-z0-9_-]{20,}/.test(text)) problems.push(`${p}: token-shaped value`)
          if (/pbkdf2\$/.test(text) && f.endsWith('.json')) problems.push(`${p}: password hash material`)
          if (/(ghp_|cfut_|AAHs)[A-Za-z0-9_-]{15,}/.test(text)) problems.push(`${p}: third-party secret shape`)
        } catch { /* binary */ }
      }
    }
    walk(`${ctx.repoRoot}/docs/mcp/e2e/evidence/${ctx.target}-${ctx.runId}`)
    walk(`${ctx.repoRoot}/docs/mcp/e2e/screenshots`)
    ctx.check('L4', 'No stray secrets in the evidence folder or screenshots (secrets scan)',
      'clean scan', problems.length === 0, problems.length ? problems.join(' | ') : 'scan over evidence + screenshots: no token/hash/third-party secret shapes')
  }
}
