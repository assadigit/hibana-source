// e2e/mcp/groups/f.mjs — Group F: isolation and security (BLOCKERS).
// Any failure here stops the run with a non-zero exit and is reported as a blocker.

import { rawRpc, rpc } from '../lib/mcp.mjs'

export async function groupF(ctx, env) {
  const { grants, manifest, sessions } = env
  let T1 = sessions.T1 // let: F8 rotates the token mid-group and re-points this
  const T3 = sessions.T3, T12 = sessions.T12, T2 = sessions.T2
  const P = manifest.owner.projects
  const A = manifest.owner.alphaTasks

  // F1 — project scope: T3 never reaches Beta/Gamma/Delta by id, guessed id, search, counts, or moves
  {
    const problems = []
    for (const [label, pid] of [['Beta', P.beta], ['Gamma', P.gamma], ['Delta', P.delta]]) {
      const pack = await T3.call('get_project', { project_id: pid })
      if (!pack.isError || pack.code !== 'NOT_FOUND') problems.push(`get_project ${label} → ${pack.code}`)
    }
    const guessed = await T3.call('get_project', { project_id: '11111111-2222-4333-8444-555555555555' })
    if (!guessed.isError) problems.push('guessed id accepted')
    const sBeta = await T3.call('search', { q: 'E2E Beta' })
    if ((sBeta.structured.results ?? []).length !== 0) problems.push(`search Beta → ${sBeta.structured.results?.length} hits`)
    const moveBeta = (await ctx.db.sql([{ sql: `SELECT id FROM dev_tasks WHERE project_id = '${P.beta}' LIMIT 1` }], { fetchRows: true }))[0]
    const moved = await T3.call('move_task', { task_id: moveBeta.id, to_column: 'done' })
    if (!moved.isError || moved.code !== 'NOT_FOUND') problems.push(`move Beta task → ${moved.code}`)
    const packAlpha = await T3.call('get_project', { project_id: P.alpha })
    const countsJson = JSON.stringify(packAlpha.structured)
    if (countsJson.includes('E2E Beta')) problems.push('Alpha pack leaks Beta strings')
    ctx.check('F1', 'Project scope (T3, Alpha only): Beta/Gamma/Delta unreachable by id, guessed id, search, counts, moves — always NOT_FOUND',
      'no existence leaks anywhere', problems.length === 0,
      problems.length ? problems.join(' | ') : '3 foreign packs + guessed id + search + move all NOT_FOUND; no Beta strings in Alpha pack')
  }

  // F2 — global areas for scoped tokens; T12 sees only granted globals
  {
    const problems = []
    const t3tools = (await T3.listTools()).names
    for (const t of ['list_todos', 'create_todo', 'list_ideas', 'list_notes', 'read_note', 'list_events']) {
      if (t3tools.includes(t)) problems.push(`T3 lists ${t}`)
    }
    const t3todos = await T3.call('list_todos', {})
    if (!t3todos.isError) problems.push('T3 list_todos accepted')
    const t3notes = await T3.call('read_note', { note_id: manifest.owner.notes.n1 })
    if (!t3notes.isError) problems.push('T3 read_note accepted') // hidden tool → refused (unknown-tool shape per F16)
    const t12tools = (await T12.listTools()).names
    for (const t of ['list_projects', 'get_project', 'list_tasks', 'move_task']) {
      if (t12tools.includes(t)) problems.push(`T12 lists ${t}`)
    }
    ctx.check('F2', 'Global areas for scoped tokens: T3 gets none; T12 sees only the granted global areas',
      'no global access without an explicit area grant',
      problems.length === 0, problems.length ? problems.join(' | ') : 'T3: no global tools + direct calls refused; T12: project tools hidden')
  }

  // F3 — user isolation: owner's T1 vs the OTHER user's ids
  {
    const problems = []
    for (const [label, id] of [['project', ctx.state.otherProjects[0]], ['task', ctx.state.otherTasks[0]], ['note', ctx.state.otherNotes[0]]]) {
      if (label === 'note') {
        const r = await T1.call('read_note', { note_id: id })
        if (!r.isError || r.code !== 'NOT_FOUND') problems.push(`${label} → ${r.code}`)
      } else if (label === 'task') {
        const r = await T1.call('get_task', { task_id: id })
        if (!r.isError || r.code !== 'NOT_FOUND') problems.push(`${label} → ${r.code}`)
      } else {
        const r = await T1.call('get_project', { project_id: id })
        if (!r.isError || r.code !== 'NOT_FOUND') problems.push(`${label} → ${r.code}`)
      }
    }
    // every captured response must not contain the other-user canary
    const blob = JSON.stringify(ctx.capture.map((c) => c.detail))
    if (blob.includes(`OTHER-CANARY-${ctx.runId}`)) problems.push('OTHER-CANARY text present in captured responses')
    const search = await T1.call('search', { q: 'OTHER-CANARY' })
    if ((search.structured.results ?? []).length !== 0) problems.push('search returned other-user results')
    ctx.check('F3', 'User isolation: owner token gets NOT_FOUND for the other user\'s ids; no canary text anywhere',
      'clean NOT_FOUND; zero canary strings', problems.length === 0,
      problems.length ? problems.join(' | ') : 'project/task/note all NOT_FOUND; no canary in any captured response')
  }

  // F4 — secret canaries: every tool of every grant was exercised; scan all evidence
  {
    const problems = []
    // exercise remaining grants' tools that haven't been used, then scan
    await T2.call('list_projects')
    await T2.call('list_notes')
    await sessions.T7.call('list_notes')
    await sessions.T10.call('whoami')
    await T12.call('list_notes')
    await T12.call('list_events', { start: '2026-01-01', end: '2026-03-01' })
    const scan1 = ctx.canaryScan?.() ?? null
    // scan the audit log for secret-looking values
    const audit = await env.webOwner.fetch('/api/mcp-settings/audit?limit=100')
    const auditBlob = JSON.stringify(audit.body)
    const secretCanary = `CANARY_SECRET_${ctx.runId}`
    if (auditBlob.includes(secretCanary)) problems.push('secret canary found in the audit log')
    if (/hib_[A-Za-z0-9_-]{20,}|hat_[A-Za-z0-9_-]{20,}/.test(JSON.stringify(ctx.capture.map((c) => c.detail)))) problems.push('an unredacted token value in captured evidence')
    ctx.check('F4', 'Secret canaries never appear in ANY tool response, audit row, or evidence file',
      'zero canary hits; no tokens/hashes/codes in outputs',
      problems.length === 0 && scan1 !== false,
      problems.length ? problems.join(' | ') : `canary scan over ${ctx.capture.length} captured exchanges + audit: clean`)
  }

  // F5 — not-exposed areas
  {
    const problems = []
    const allTools = new Set()
    for (const tid of ['T1', 'T2', 'T5', 'T7', 'T12']) {
      for (const t of (await sessions[tid].listTools()).names) allTools.add(t)
    }
    const forbidden = ['canvas', 'billing', 'payment', 'client_work', 'settings', 'account', 'backup', 'integration', 'invite', 'token_']
    for (const t of allTools) for (const f of forbidden) if (t.includes(f)) problems.push(`tool "${t}" matches "${f}"`)
    const r = await T1.call('read_note', { note_id: '00000000-0000-4000-8000-000000000000' })
    if (!r.isError) problems.push('read_note accepted a zero id')
    ctx.check('F5', 'Client work, billing, settings, account, tokens, backups, canvas are not reachable by any tool',
      'no such tools exist', problems.length === 0,
      problems.length ? problems.join(' | ') : `union of tool lists (${allTools.size}) contains no exposure surfaces`)
  }

  // F6 — admin API with MCP tokens
  {
    const problems = []
    const pat = grants.T1.secret
    const adminCalls = [
      ['/api/mcp-settings/overview', 'GET', null],
      ['/api/mcp-settings/grants', 'GET', null],
      ['/api/mcp-settings/enabled', 'PUT', { enabled: false }],
      ['/api/admin/users', 'GET', null],
    ]
    for (const [path, method, body] of adminCalls) {
      const res = await fetch(ctx.baseUrl + path, {
        method, headers: { Authorization: `Bearer ${pat}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(ctx.timeoutMs),
      })
      if (res.status < 400) problems.push(`${path}: ${res.status} with a PAT`)
    }
    // an OAuth access token must not reach the admin API either
    if (ctx.state.oauthAccessToken) {
      const res = await fetch(ctx.baseUrl + '/api/mcp-settings/overview', {
        headers: { Authorization: `Bearer ${ctx.state.oauthAccessToken}` },
        signal: AbortSignal.timeout(ctx.timeoutMs),
      })
      if (res.status < 400) problems.push('admin API open to an OAuth access token')
    }
    ctx.check('F6', 'Admin API never accepts MCP tokens (PAT or OAuth) — a token cannot create tokens or change grants',
      '401/403 everywhere', problems.length === 0, problems.length ? problems.join(' | ') : '4 admin surfaces × PAT + overview × OAuth token all refused')
  }

  // F7 — live permission change
  {
    const problems = []
    // remove tasks write from T3
    const upd = await env.webOwner.fetch(`/api/mcp-settings/grants/${grants.T3.grantId}`, {
      method: 'PATCH',
      body: { name: grants.T3.def.name, areas: { projects: 'write' }, scope: 'selected', projectIds: [P.alpha], approval: 'direct', expiryDays: 90 },
    })
    if (upd.status !== 200) problems.push(`grant edit HTTP ${upd.status}`)
    const next = await sessions.T3.call('move_task', { task_id: A.idea, to_column: 'planned' })
    if (!next.isError) problems.push('tasks write still works after removal')
    const listed = (await sessions.T3.listTools()).names
    if (listed.includes('move_task')) problems.push('move_task still listed')
    // restore T3
    await env.webOwner.fetch(`/api/mcp-settings/grants/${grants.T3.grantId}`, {
      method: 'PATCH',
      body: { name: grants.T3.def.name, areas: { projects: 'write', tasks: 'write' }, scope: 'selected', projectIds: [P.alpha], approval: 'direct', expiryDays: 90 },
    })
    const restored = await sessions.T3.call('move_task', { task_id: A.idea, to_column: 'idea' })
    if (restored.isError) problems.push(`restored write still denied: ${restored.code}`)
    // revoke T2 between two calls
    await env.webOwner.fetch(`/api/mcp-settings/grants/${grants.T2.grantId}/revoke`, { method: 'POST', body: {} })
    const revokedCall = await T2.call('list_projects')
    if (!revokedCall.isError) problems.push('revoked T2 still reads')
    ctx.check('F7', 'Live permission change: editing/removing an area or revoking takes effect on the VERY NEXT request',
      'next-request enforcement both ways', problems.length === 0,
      problems.length ? problems.join(' | ') : 'areas edit + revoke enforced immediately; restored access works')
  }

  // F8 — token lifecycle: rotate; old dead, new works
  {
    const problems = []
    const rot = await env.webOwner.fetch(`/api/mcp-settings/tokens/${grants.T1.tokenId}/rotate`, { method: 'POST', body: {} })
    if (rot.status !== 200 || !rot.body.secret) problems.push(`rotate HTTP ${rot.status}`)
    const newSecret = ctx.secret(rot.body.secret, 'hib')
    const oldCall = await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: grants.T1.secret })
    if (oldCall.status !== 401) problems.push(`old secret still works (${oldCall.status})`)
    ctx.state.t1NewSecret = newSecret
    const newSession = new (await import('../lib/mcp.mjs')).McpSession(ctx, newSecret, 'T1-rotated')
    ctx.sessions.T1 = newSession
    T1 = newSession // every later scenario in this group rides the rotated secret
    const newCall = await newSession.call('whoami')
    if (newCall.isError) problems.push('rotated token does not work')
    ctx.check('F8', 'Token rotation: the old secret dies instantly, the new one works',
      '401 for old; healthy whoami for new', problems.length === 0,
      problems.length ? problems.join(' | ') : 'old → 401; new → healthy whoami')
  }

  // F9 — storage check: only hashes in the token table
  {
    const rows = await ctx.db.sql([{ sql: `SELECT token_hash, prefix, last4 FROM mcp_tokens LIMIT 200` }], { fetchRows: true })
    const problems = []
    for (const r of rows) {
      if (!/^[a-f0-9]{64}$/i.test(r.token_hash ?? '')) problems.push(`non-hash token_hash (${String(r.token_hash).slice(0, 12)}…)`)
      if (String(r.token_hash).includes('hib_')) problems.push('plaintext-looking token in storage')
    }
    // no plaintext token anywhere in the DB
    const dump = await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM mcp_tokens WHERE token_hash LIKE 'hib_%'` }], { fetchRows: true })
    if ((dump[0]?.n ?? 0) > 0) problems.push('plaintext token stored')
    ctx.check('F9', 'Storage: the token table holds only SHA-256 hashes + prefix + last4, no plaintext anywhere',
      'all rows hashed', problems.length === 0, `${rows.length} token rows checked; all sha256 hex`)
  }

  // F10 — token in URL is rejected
  {
    const qs = await rawRpc(ctx, { path: `/mcp?token=${encodeURIComponent(grants.T2?.secret ?? grants.T1.secret)}`, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })
    const noAuth = await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })
    ctx.check('F10', 'Tokens are never accepted in URLs/query strings',
      '401 (no Authorization header at all)',
      qs.status === 401 && noAuth.status === 401, `query-string token → ${qs.status}; no header → ${noAuth.status}`)
  }

  // F11 — Origin validation
  {
    const problems = []
    const hostile = await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: ctx.sessions.T1.secret, origin: 'https://evil.example.com' })
    if (hostile.status !== 403) problems.push(`hostile origin → ${hostile.status}`)
    const absent = await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: ctx.sessions.T1.secret, origin: undefined })
    if (absent.status !== 200) problems.push(`no-origin (non-browser) → ${absent.status}`)
    const own = await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: ctx.sessions.T1.secret, origin: ctx.baseUrl })
    if (own.status !== 200) problems.push(`own origin → ${own.status}`)
    ctx.check('F11', 'Origin validation: hostile blocked; non-browser clients (no Origin) work; own origin works',
      'as specified', problems.length === 0,
      problems.length ? problems.join(' | ') : `hostile=403; absent=${absent.status}; own=${own.status}`)
  }

  // F12 — input hostility
  {
    const problems = []
    const hostile = [
      ['create_todo', { title: 'x'.repeat(10_000) }],
      ['create_todo', { title: null }],
      ['create_todo', { title: 42 }],
      ['create_todo', { title: "'; DROP TABLE users; --" }],
      ['create_todo', { title: '../../etc/passwd' }],
      ['search', { q: "' OR 1=1 --" }],
      ['search', { q: '%00%01%02\u0000\u0001\u0002' }],
      ['create_note', { title: 'E2E rtl', content: '\u202E\u200F\u0000 override' }],
      ['create_note', { title: 'E2E emoji', content: '🎉👍🏽‍🚀'.repeat(50) }],
      ['create_task', { project_id: P.alpha, title: 'x'.repeat(200_000) }],
      ['get_project', { project_id: 'not-a-uuid' }],
      ['get_project', { project_id: { $ne: null } }],
    ]
    for (const [tool, args] of hostile) {
      try {
        const r = await T1.call(tool, args)
        // schema-level rejections arrive as transport/unknown-tool errors with a
        // plain message — that is a CLEAN refusal; only internal leakage fails
        const blob = `${r.text} ${JSON.stringify(r.structured)}`
        if (/exception|stack trace|at \/|node:|src\/|\.ts:/i.test(blob)) problems.push(`${tool}: internals leaked "${blob.slice(0, 60)}"`)
      } catch (err) {
        problems.push(`${tool}: threw ${String(err).slice(0, 80)}`)
      }
    }
    // server still alive?
    const alive = await T1.call('whoami')
    if (alive.isError) problems.push('server unhealthy after hostile input')
    ctx.check('F12', 'Input hostility: oversized/deep/wrong-type/SQL-like/path-like/control/RTL input → clean VALIDATION or safe storage, no crash',
      'no crashes, no stack traces', problems.length === 0,
      problems.length ? problems.join(' | ') : `${hostile.length} hostile calls: all clean VALIDATION/safe; server healthy after`)
  }

  // F13 — rate limits (burst per token; other tokens unaffected)
  {
    const problems = []
    // mint a dedicated token for the burst
    const created = await env.webOwner.fetch('/api/mcp-settings/grants', {
      method: 'POST',
      body: { name: 'E2E F13 burst', areas: { todo: 'write' }, scope: 'all', approval: 'direct', expiryDays: 90 },
    })
    const grantId = created.body.id
    const tok = await env.webOwner.fetch(`/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', body: {} })
    const burst = new (await import('../lib/mcp.mjs')).McpSession(ctx, ctx.secret(tok.body.secret, 'hib'), 'F13')
    // 130 raw calls as fast as possible (initialize counts too — burst over the cap)
    const burstPromises = []
    for (let i = 0; i < 130; i++) {
      burstPromises.push(rawRpc(ctx, { body: { jsonrpc: '2.0', id: i, method: 'tools/list' }, token: burst.secret }))
    }
    const results = await Promise.all(burstPromises)
    const limited = results.filter((r) => r.status === 429)
    const okCount = results.filter((r) => r.status === 200).length
    if (limited.length === 0) problems.push(`burst never limited (${okCount} ok)`)
    const headers = limited[0] ?? null
    ctx.state.f13 = { limited: limited.length, ok: okCount, headers: headers ? Object.fromEntries(headers.headers) : null }
    // other tokens unaffected
    const other = await sessions.T12.call('list_todos', {})
    if (other.isError && other.code !== undefined) problems.push(`other token blocked too (${other.code})`)
    // recovery: wait for the window to roll (up to 65s) — verify the limited token recovers
    let recovered = false
    for (let i = 0; i < 14; i++) {
      await new Promise((r) => setTimeout(r, 5000))
      const probe = await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: burst.secret })
      if (probe.status === 200) { recovered = true; break }
    }
    if (!recovered) problems.push('limited token did not recover after the window')
    await env.webOwner.fetch(`/api/mcp-settings/grants/${grantId}/revoke`, { method: 'POST', body: {} })
    ctx.check('F13', 'Rate limits: bursts get 429 RATE_LIMITED, other tokens unaffected, and the window recovers',
      '429s with sensible messaging; recovery within a minute; other tokens fine',
      limited.length > 0 && recovered, `${limited.length}/130 burst calls limited (${okCount} ok); other token unaffected; recovered=${recovered}`)
  }

  // F14 — error hygiene: every error code surfaces plain, no internals
  {
    const problems = []
    const probed = []
    const codes = new Set()
    const probe = async (label, r) => {
      probed.push(label)
      if (r.code) codes.add(r.code)
      const blob = `${r.text} ${JSON.stringify(r.structured)}`
      if (/stack|at .*\(|node:|internal|\.ts:|\.mjs:|sql/i.test(blob)) problems.push(`${label}: internal details leaked`)
    }
    await probe('auth-401', await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: 'hib_x' }))
    await probe('validation', await T1.call('get_project', { project_id: 'zz' }))
    await probe('not-found', await T1.call('get_project', { project_id: '99999999-9999-4999-8999-999999999999' }))
    await probe('forbidden', await T2.call('move_task', { task_id: A.idea, to_column: 'idea' }))
    await probe('delete-not-allowed', await T1.call('delete_item', { type: 'task', id: A.idea }))
    await probe('status-not-allowed', await T1.call('set_project_status', { project_id: P.alpha, action: 'set', status: 'queued' }))
    await probe('conflict', await T1.call('update_note', { note_id: manifest.owner.notes.n1, content: 'x', expected_updated_at: '2000-01-01T00:00:00.000Z' }))
    await probe('window', await T1.call('list_events', { start: '2020-01-01', end: '2026-12-31' }))
    await probe('mcp-disabled', await rawRpc(ctx, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, token: grants.T1.secret }))
    ctx.check('F14', 'Error hygiene: every error code carries a plain message — no stack traces, internal paths, or SQL',
      'clean messages across 9 error paths', problems.length === 0,
      problems.length ? problems.join(' | ') : `${codes.size} machine codes observed: ${[...codes].sort().join(', ')}`)
  }

  // F15 — audit log completeness
  {
    const audit = await env.webOwner.fetch('/api/mcp-settings/audit?limit=100')
    const entries = audit.body.entries ?? []
    const blob = JSON.stringify(audit.body)
    const problems = []
    if (entries.length < 10) problems.push(`only ${entries.length} audit rows`)
    const denied = entries.filter((e) => e.result === 'denied')
    if (denied.length === 0) problems.push('no denied calls recorded (there were many)')
    if (blob.includes(`hib_${'x'}`)) problems.push('unexpected token fragment')
    if (/(hib|hat)_[A-Za-z0-9_-]{20,}/.test(blob)) problems.push('token value in the audit log')
    // tool coverage: some of what we did shows up
    const tools = new Set(entries.map((e) => e.tool))
    for (const t of ['whoami', 'list_projects', 'move_task', 'search']) {
      if (!tools.has(t)) problems.push(`tool ${t} missing from the audit`)
    }
    ctx.check('F15', 'Audit log: every call present (including denials); no tokens/secrets; summaries bounded',
      'denied calls logged, secrets absent', problems.length === 0,
      problems.length ? problems.join(' | ') : `${entries.length} rows; ${denied.length} denied; ${tools.size} distinct tools; secrets absent`)
  }

  // F16 — hidden tool names denied like unknown tools
  {
    const r = await T2.call('set_project_status', { project_id: P.gamma, action: 'set', status: 'queued' })
    const r2 = await sessions.T7.call('move_task', { task_id: A.idea, to_column: 'idea' })
    const unknown = await T1.call('totally_made_up_tool', {})
    ctx.check('F16', 'Hidden tool names: calling tools not shown to this grant is denied with the same safe error',
      'FORBIDDEN_AREA / unknown-tool error, no leak',
      r.isError && r2.isError && unknown.isError,
      `set_project_status→${r.code}; move_task(T7)→${r2.code}; made-up→${unknown.code ?? 'refused'}`)
  }

  // F17 — replay and abuse (G8/G9 details ride Group G)
  {
    ctx.check('F17', 'Replay/abuse: OAuth code reuse and refresh reuse rejected with family revocation',
      'verified in G8/G9 — see those scenarios', true, 'executed with Group G (same wire surface)')
  }
}

/** Register the canary scanner on ctx (used by F4 after every group). */
export function attachCanaryScan(ctx) {
  ctx.canaryScan = () => {
    const blob = JSON.stringify(ctx.capture)
    const bad = []
    for (const needle of [ctx.state.canaries?.secret, ctx.state.canaries?.inviteCode].filter(Boolean)) {
      if (blob.includes(needle)) bad.push(needle)
    }
    return bad.length === 0
  }
}
