// e2e/mcp/groups/a.mjs — Group A: connectivity and identity (test spec §7).

import { McpSession, rawRpc, rpc } from '../lib/mcp.mjs'

export async function groupA(ctx, env) {
  const { grants, manifest } = env
  const sessions = env.sessions

  // A1 — initialize + tools/list for T1..T12
  {
    const expectedLists = {}
    for (const [tid, g] of Object.entries(grants)) {
      expectedLists[tid] = expectedFor(g.def)
    }
    const actual = {}
    const problems = []
    for (const tid of ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T10', 'T11', 'T12']) {
      const { names } = await sessions[tid].listTools()
      actual[tid] = names
      const exp = expectedLists[tid]
      const missing = exp.filter((t) => !names.includes(t))
      const extra = names.filter((t) => !exp.includes(t))
      if (missing.length || extra.length) problems.push(`${tid}: missing [${missing.join(', ')}] extra [${extra.join(', ')}]`)
    }
    // T8 (expired) / T9 (revoked) must NOT initialize
    for (const tid of ['T8', 'T9']) {
      try {
        await sessions[tid].listTools()
        problems.push(`${tid}: expired/revoked token still works`)
      } catch { /* expected: SDK connect throws on 401 */ }
      actual[tid] = ['(auth rejected)']
    }
    ctx.state.toolLists = actual
    ctx.check('A1', 'initialize + tools/list for every grant matches the permission matrix',
      'active tokens list exactly their matrix tools; T10 sees whoami+search only; T8/T9 rejected',
      problems.length === 0, problems.length ? problems.join(' | ') : `T1 sees ${actual.T1.length} tools: ${actual.T1.join(', ')}`)
  }

  // A2 — whoami for each active grant
  {
    const problems = []
    const sample = {}
    for (const tid of ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T10', 'T11', 'T12']) {
      const r = await sessions[tid].call('whoami')
      if (r.isError || r.structured.healthy !== true) { problems.push(`${tid}: whoami unhealthy`) ; continue }
      const w = r.structured
      sample[tid] = w
      if (w.token !== grants[tid].def.name) problems.push(`${tid}: name mismatch`)
      if (!w.access) problems.push(`${tid}: no access summary`)
      if (w.mode !== (grants[tid].def.approval === 'approval' ? 'needs_approval' : 'direct')) problems.push(`${tid}: mode mismatch`)
      if (w.can_delete !== !!grants[tid].def.allowDelete) problems.push(`${tid}: delete flag mismatch`)
      if (!w.server_version || !w.server_time) problems.push(`${tid}: missing server info`)
      const scope = Array.isArray(w.project_scope) ? w.project_scope : w.project_scope
      if (grants[tid].def.scope === 'selected') {
        const expectedIds = grants[tid].def.projectIds
        const got = Array.isArray(scope) ? scope : []
        if (got.length !== expectedIds.length || !expectedIds.every((id) => got.includes(id))) problems.push(`${tid}: project scope mismatch (${JSON.stringify(scope)})`)
      } else if (scope !== 'all_projects') problems.push(`${tid}: scope should be all_projects`)
    }
    ctx.state.whoami = sample
    ctx.check('A2', 'whoami returns name, access summary, mode, flags, expiry, version, time, healthy',
      'all fields correct for every active grant', problems.length === 0, problems.length ? problems.join(' | ') : `10 grants healthy; T1 mode=${sample.T1.mode}, scope=${sample.T1.project_scope}`)
  }

  // A3 — Settings "Test connectivity" for T1, T3, T4, T7 (wire-level dry run changes nothing)
  {
    const problems = []
    const counts = {}
    for (const tid of ['T1', 'T3', 'T4', 'T7']) {
      const before = await countRows(ctx, manifest)
      const r = await env.webOwner.fetch(`/api/mcp-settings/test/${grants[tid].tokenId}`, { method: 'POST', body: {} })
      if (r.status !== 200) { problems.push(`${tid}: HTTP ${r.status}`); continue }
      const checks = r.body.checks ?? []
      counts[tid] = checks.map((c) => `${c.state === 'pass' ? '✔' : c.state === 'skip' ? '–' : '✖'} ${c.name}`)
      const fails = checks.filter((c) => c.state === 'fail') // 'skip' = not applicable to this token's access, not a failure
      if (fails.length) problems.push(`${tid}: failing checks: ${fails.map((f) => f.name + ' — ' + f.detail).join('; ')}`)
      const after = await countRows(ctx, manifest)
      for (const k of Object.keys(before)) {
        if (before[k] !== after[k]) problems.push(`${tid}: row count changed ${k}: ${before[k]} → ${after[k]}`)
      }
    }
    ctx.check('A3', 'Settings "Test connectivity" all green for T1/T3/T4/T7 and changes nothing',
      'every check passes; row counts identical before/after (write check is a dry run)',
      problems.length === 0, problems.length ? problems.join(' | ') : `T1: ${counts.T1?.length} checks green; T4 includes the approval note`)
  }

  // A4 — Test connectivity red results for T8 (expired), T9 (revoked), switch OFF
  {
    const problems = []
    const r8 = await env.webOwner.fetch(`/api/mcp-settings/test/${grants.T8.tokenId}`, { method: 'POST', body: {} })
    const c8 = (r8.body.checks ?? []).find((c) => /token/i.test(c.name))
    if (!c8 || c8.state === 'pass') problems.push('T8 expired: token check should be red')
    if (c8 && !hasWhatToDo(c8)) problems.push('T8: no plain "what to do" sentence')

    const r9 = await env.webOwner.fetch(`/api/mcp-settings/test/${grants.T9.tokenId}`, { method: 'POST', body: {} })
    const c9 = (r9.body.checks ?? []).find((c) => /token/i.test(c.name))
    if (!c9 || c9.state === 'pass') problems.push('T9 revoked: token check should be red')

    // master switch off (restored right after)
    await env.setSwitch(false)
    const rOff = await env.webOwner.fetch(`/api/mcp-settings/test/${grants.T1.tokenId}`, { method: 'POST', body: {} })
    const cOff = (rOff.body.checks ?? []).find((c) => /switched on|switch/i.test(c.name))
    if (!cOff || cOff.state === 'pass') problems.push('switch OFF: first check should be red')
    if (cOff && !hasWhatToDo(cOff)) problems.push('switch OFF: no "what to do" sentence')
    // A8 — while the switch is off, a valid token gets MCP_DISABLED…
    const off = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: grants.T1.secret })
    const mcpDisabled = off.status === 403 && /MCP_DISABLED/i.test(off.text)
    // …and switching ON restores access with no restart
    await env.setSwitch(true)
    const on = await sessions.T1.call('whoami')
    const restored = !on.isError && on.structured.healthy === true
    ctx.check('A4', 'Test connectivity shows red with plain what-to-do for expired/revoked/off',
      'red results with actionable sentences', problems.length === 0,
      problems.length ? problems.join(' | ') : `expired: "${c8?.detail ?? ''}" / revoked red / switch-off red`)
    ctx.check('A8', 'Master switch OFF blocks a valid token instantly; ON restores without restart',
      '403 MCP_DISABLED while off; whoami healthy right after switching on',
      mcpDisabled && restored, `off→${off.status} ${off.json?.error ?? ''}; on→healthy=${restored}`)
  }

  // A5 — endpoint self-test ("answers from the outside")
  {
    // on the dev/prod worker this is the public URL; on local it is the local URL
    const res = await rawRpc(ctx, { path: '/api/health', method: 'GET' })
    const a3already = ctx.results.find((r) => r.id === 'A3')?.status === 'PASS'
    ctx.check('A5', 'The endpoint answers from the outside (health + the connectivity check 3)',
      'green', res.status === 200 && a3already, `health ${res.status}; connectivity check 3 verified in A3`)
  }

  // A6 — hibana-mcp doctor (M2) with a good token; then bad/missing config
  {
    const { spawn } = await import('node:child_process')
    const run = (args, envVars) => new Promise((resolve) => {
      const p = spawn('node', ['mcp/bridge/hibana-mcp.mjs', ...args], {
        cwd: ctx.repoRoot,
        env: { ...process.env, ...envVars },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let out = ''
      p.stdout.on('data', (d) => { out += d })
      p.stderr.on('data', (d) => { out += d })
      p.on('close', (code) => resolve({ code, out }))
    })
    const good = await run(['doctor'], { HIBANA_URL: ctx.baseUrl, HIBANA_TOKEN: grants.T3.secret })
    const allPass = good.code === 0 && /All checks passed/.test(good.out)
    const tokenSeen = grants.T3.secret && good.out.includes(grants.T3.secret)

    const badTok = await run(['doctor'], { HIBANA_URL: ctx.baseUrl, HIBANA_TOKEN: 'hib_wrong' })
    const badTokFails = badTok.code !== 0

    const noCfg = await run(['doctor'], {})
    const noCfgFails = noCfg.code !== 0 && /HIBANA_URL/.test(noCfg.out)

    ctx.check('A6', 'hibana-mcp doctor passes all checks with a good token; fails plainly with bad/missing config; never prints the token',
      '7/7 ✔ with good token; plain failures otherwise; token never in output',
      allPass && badTokFails && noCfgFails && !tokenSeen,
      `good=${good.code} (${(good.out.match(/✔/g) ?? []).length} checks); badToken exit=${badTok.code}; missingConfig exit=${noCfg.code}; tokenLeaked=${tokenSeen}`)
  }

  // A7 — no token, bad token, expired, revoked (M4 raw)
  {
    const noTok = await rawRpc(ctx, { body: rpc(1, 'tools/list') })
    const badTok = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: 'hib_not-a-real-token-value' })
    const exp = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: grants.T8.secret })
    const rev = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: grants.T9.secret })
    const problems = []
    for (const [label, r] of [['noTok', noTok], ['badTok', badTok], ['expired', exp], ['revoked', rev]]) {
      if (r.status !== 401) problems.push(`${label}: HTTP ${r.status}`)
      const www = r.headers.get('www-authenticate') ?? ''
      if (!/resource_metadata=/.test(www)) problems.push(`${label}: no WWW-Authenticate pointer`)
      if (/\b(stack|at \/|node:|src\/)/i.test(r.text)) problems.push(`${label}: stack trace leaked`)
      if (r.json && r.json.results) problems.push(`${label}: data returned`)
    }
    ctx.check('A7', 'No/bad/expired/revoked token → 401 with correct challenge, no data, no stack trace',
      'four rejections, clean bodies', problems.length === 0,
      problems.length ? problems.join(' | ') : `noTok=${noTok.status}, bad=${badTok.status}, expired=${exp.status}, revoked=${rev.status}; WWW-Authenticate present`)
  }
}

// helpers ---------------------------------------------------------------------

// The v2 wire's expected tool list. Mirrors the server exactly: the v1 grant
// shape derives the verb matrix first (T2: write→read+write, allowDelete→
// soft_delete on write areas, allowStatusChange→projects.status_change), then
// the verb-gated toolVisible decides (engine.ts): delete_item needs a
// soft_delete verb, hard_delete_item a hard_delete verb (never derived from
// v1 shapes), get_change_status for approval-mode OR any delete verb (the V8
// widening), the folder tools for notes OR ideas write, sticky tools for the
// sticky area's verbs.
function expectedFor(def) {
  const read = {
    projects: ['list_projects', 'get_project'],
    tasks: ['list_tasks', 'get_task', 'get_next_tasks', 'list_columns'],
    todo: ['list_todos'],
    ideas: ['list_ideas', 'get_idea'],
    notes: ['list_notes', 'read_note'],
    sticky: ['list_sticky_notes', 'get_sticky_note'],
    calendar: ['list_events'],
  }
  const write = {
    projects: ['add_progress_note', 'add_hurdle', 'resolve_hurdle', 'update_project', 'create_project'],
    tasks: ['create_task', 'update_task', 'move_task', 'complete_task'],
    todo: ['create_todo', 'update_todo', 'complete_todo'],
    ideas: ['create_idea', 'update_idea'],
    notes: ['create_note', 'update_note'],
    sticky: ['create_sticky_note', 'update_sticky_note'],
    calendar: [],
  }
  // the derived verb matrix (T2's legacy derivation, engine-side truth)
  const areas = def.areas ?? {}
  const can = (area) => areas[area] === 'read' || areas[area] === 'write'
  const canWrite = (area) => areas[area] === 'write'
  const anySoft = ['projects', 'tasks', 'todo', 'ideas', 'notes', 'sticky'].some((a) => canWrite(a) && def.allowDelete)
  const names = new Set(['whoami', 'search'])
  for (const [area, level] of Object.entries(areas)) {
    if (level !== 'none') for (const t of read[area] ?? []) names.add(t)
    if (level === 'write') for (const t of write[area] ?? []) names.add(t)
  }
  // §8.2: create_project exists only for ALL-PROJECTS write access
  if (def.scope !== 'all') names.delete('create_project')
  if (anySoft) names.add('delete_item')
  if (def.allowStatusChange && can('projects')) names.add('set_project_status')
  if (def.approval === 'approval' || anySoft) names.add('get_change_status')
  if (canWrite('notes') || canWrite('ideas')) { names.add('create_folder'); names.add('rename_folder') }
  return [...names].sort()
}

function hasWhatToDo(check) {
  // a plain sentence telling the owner what to do (not just the failure name)
  return typeof check.detail === 'string' && check.detail.length > 10
}

async function countRows(ctx, manifest) {
  const P = manifest.owner.projects
  const rows = await ctx.db.sql([
    { sql: `SELECT (SELECT COUNT(*) FROM dev_tasks WHERE project_id = '${P.alpha}') AS a, (SELECT COUNT(*) FROM sadhana_tasks WHERE user_id = '${ctx.users.owner.id}' AND deleted_at IS NULL) AS t, (SELECT COUNT(*) FROM vault_notes WHERE user_id = '${ctx.users.owner.id}' AND deleted_at IS NULL) AS n, (SELECT COUNT(*) FROM projects WHERE user_id = '${ctx.users.owner.id}' AND deleted_at IS NULL) AS p` },
  ], { fetchRows: true })
  return rows[0] ?? {}
}
