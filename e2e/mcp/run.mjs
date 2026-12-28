#!/usr/bin/env node
// e2e/mcp/run.mjs — the ONE COMMAND of the MCP E2E suite (HIBANA-MCP-E2E-TEST-SPEC §16).
//
// ┌─────────────────────────────────────────────────────────────────────────────┐
// │  CONFIGURATION BLOCK — everything the run needs is right here               │
// ├─────────────────────────────────────────────────────────────────────────────┤
// │  E2E_TARGET   local | dev | prod-smoke      (default: local)                │
// │  local        a fresh Hibana on plain Node, brand-new DB, all migrations;   │
// │               spawned on LOCAL_PORT, killed at the end. FULL suite.         │
// │  dev          the deployed dev worker. FULL suite.                          │
// │  prod-smoke   the production worker. MINIMAL smoke (test spec §15 only).    │
// │                                                                             │
// │  LOCAL_PORT     8891      the local Node server port                        │
// │  DEV_BASE       https://hibana.aliassadi.workers.dev                        │
// │  PROD_BASE      https://hibana.ir                                           │
// │  E2E_TIMEOUT_MS 30000     per-request timeout                               │
// │                                                                             │
// │  Run id:        e2e-<shortrandom>  (users: e2e-<runid>-owner/-other)        │
// │  Evidence:      docs/mcp/e2e/evidence/<target>-<runid>/<SCENARIO>.json      │
// │  Screenshots:   docs/mcp/e2e/screenshots/<runid>-<scenario>.png             │
// │  Secrets:       .secrets.env (gitignored) — never printed, never committed. │
// │                                                                             │
// │  Exit code: 0 = every scenario PASS (or justified NOT RUN); 1 = failures.   │
// │  Safe to run twice: users/tokens are per-run, evidence is per-run, the      │
// │  purge sweeps every e2e- row, and non-test users are snapshot-compared.     │
// └─────────────────────────────────────────────────────────────────────────────┘
//
// TEST TOOLING ONLY — never part of the production bundle.

import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Ctx, WebClient, shortId, randomPassword } from './lib/core.mjs'
import { LocalTarget, D1Target, snapshot, purgeUsers, residue } from './lib/target.mjs'
import { McpSession } from './lib/mcp.mjs'
import { seedAll } from './lib/seed.mjs'
import { grantDefinitions, createGrants, setMasterSwitch, expectedTools } from './lib/grants.mjs'
import { groupA } from './groups/a.mjs'
import { groupB, groupC } from './groups/bc.mjs'
import { groupD, groupE } from './groups/de.mjs'
import { groupF } from './groups/f.mjs'
import { groupG, groupH } from './groups/g.mjs'
import { groupI, groupJ } from './groups/i.mjs'
import { groupK, groupL, groupM } from './groups/kl.mjs'
import { groupN } from './groups/n.mjs'

// ── configuration ─────────────────────────────────────────────────────────────

const CONFIG = {
  target: process.env.E2E_TARGET ?? 'local',
  localPort: Number(process.env.LOCAL_PORT ?? 8891),
  devBase: 'https://hibana.aliassadi.workers.dev',
  prodBase: 'https://hibana.ir',
  timeoutMs: Number(process.env.E2E_TIMEOUT_MS ?? 30_000),
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const runId = shortId()
const target = CONFIG.target
if (!['local', 'dev', 'prod-smoke'].includes(target)) {
  console.error(`E2E_TARGET must be local|dev|prod-smoke (got "${target}")`)
  process.exit(2)
}

const evidenceDir = join(repoRoot, 'docs/mcp/e2e/evidence', `${target}-${runId}`)
const screenshotDir = join(repoRoot, 'docs/mcp/e2e/screenshots')
mkdirSync(evidenceDir, { recursive: true })
mkdirSync(screenshotDir, { recursive: true })

const ctx = new Ctx({
  target,
  baseUrl: target === 'local' ? `http://localhost:${CONFIG.localPort}` : target === 'dev' ? CONFIG.devBase : CONFIG.prodBase,
  runId,
  repoRoot,
  evidenceDir,
  screenshotDir,
  timeoutMs: CONFIG.timeoutMs,
})
ctx.sessions = {}

console.log(`\n╔════════════════════════════════════════════════════════════════════╗`)
console.log(`║  Hibana MCP E2E — target: ${target.padEnd(10)} run: ${runId.padEnd(12)}          ║`)
console.log(`║  base: ${ctx.baseUrl.padEnd(64)}║`)
console.log(`╚════════════════════════════════════════════════════════════════════╝\n`)

// ── target bring-up ───────────────────────────────────────────────────────────

let localTarget = null
if (target === 'local') {
  localTarget = new LocalTarget(ctx, repoRoot, CONFIG.localPort)
  ctx.db = localTarget // the target INSTANCE; ctx.target stays the NAME string
  console.log('[target] booting a fresh local Hibana (node:sqlite, all migrations)…')
  await localTarget.start()
  console.log('[target] local server up')
} else {
  const db = target === 'dev' ? 'pm-app-dev' : 'pm-app-prod'
  const d1 = new D1Target(ctx, repoRoot, { database: db, baseUrl: ctx.baseUrl })
  ctx.db = d1 // the target INSTANCE; ctx.target stays the NAME string
  const ping = await d1.ping()
  if (!ping.ok) { console.error(`[target] ${ctx.baseUrl} unhealthy (${ping.status}) — aborting`); process.exit(2) }
  console.log(`[target] ${ctx.baseUrl} healthy; D1 ${db}`)
}

// ── safety: pre-run snapshot (dev/prod only; local DB is born empty) ──────────

if (target !== 'local') {
  console.log('[safety] snapshotting per-user row counts (before)…')
  ctx.state.snapshotBefore = await snapshot(ctx.db)
  const userCount = Object.keys(ctx.state.snapshotBefore.users ?? {}).length
  console.log(`[safety] snapshot taken (${userCount} users seen)`)
}

// ── prod-smoke: backup first (§15.1) ──────────────────────────────────────────

if (target === 'prod-smoke') {
  const { execFileSync } = await import('node:child_process')
  console.log('[prod] taking a Time Travel bookmark FIRST (the project\'s own ritual)…')
  try {
    const out = execFileSync('node', ['scripts/pre-migrate-bookmark.mjs', '--reason', `e2e mcp stage C ${runId}`], {
      cwd: repoRoot, encoding: 'utf8', timeout: 120_000,
    })
    const id = /bookmark (\S+)/i.exec(out)?.[1] ?? '(id in Changelogs §9)'
    console.log(`[prod] bookmark created: ${id}`)
    ctx.state.prodBookmark = id
  } catch (err) {
    console.error('[prod] BOOKMARK FAILED — aborting before touching production')
    console.error(String(err).slice(0, 500))
    process.exit(2)
  }
}

const finish = async (code) => {
  // results.json for the report builder
  writeFileSync(join(evidenceDir, 'results.json'), JSON.stringify({
    target, runId, startedAt: new Date(ctx.startTime).toISOString(),
    finishedAt: new Date().toISOString(), summary: ctx.summary(), results: ctx.results,
    latency: ctx.state.latency ?? null,
  }, null, 2))
  if (localTarget) await localTarget.stop()
  process.exit(code)
}

// ── step 1: the test users ────────────────────────────────────────────────────

console.log('\n[users] creating throwaway users (direct insert with the app\'s exact hash shape — the no-email discipline forbids the signup round-trip; login itself is fully tested)…')
const mkUser = async (role) => {
  const id = crypto.randomUUID()
  const email = `e2e-${runId}-${role}@e2e.hibana.local`
  const username = `e2e-${runId}-${role}`.slice(0, 40)
  const password = ctx.secret(randomPassword(), 'password')
  await ctx.db.seedUser({ id, email, username, password })
  return { id, email, username, password }
}
try {
  ctx.users.owner = await mkUser('owner')
  if (target !== 'prod-smoke') ctx.users.other = await mkUser('other')
  if (target === 'prod-smoke') ctx.users.other = await mkUser('prod-other') // the isolation target for F1
} catch (err) {
  console.error(`[users] seeding failed: ${String(err).slice(0, 300)}`)
  try { await purgeUsers(ctx.db, [ctx.users.owner?.id, ctx.users.other?.id].filter(Boolean)) } catch { /* best effort */ }
  await finish(2)
}

// web clients (session login — E2E-U1)
const webOwner = new WebClient(ctx, ctx.baseUrl)
const webOther = new WebClient(ctx, ctx.baseUrl)
try {
  await webOwner.login(ctx.users.owner.email, ctx.users.owner.password)
  ctx.pass('E2E-U1a', 'The owner logs in through the real web session (POST /api/auth/login)', '200 + session cookie', 'session established')
  if (target !== 'prod-smoke') {
    await webOther.login(ctx.users.other.email, ctx.users.other.password)
    ctx.pass('E2E-U1b', 'The second user logs in too', '200 + session cookie', 'session established')
  } else {
    await webOther.login(ctx.users.other.email, ctx.users.other.password)
    ctx.pass('E2E-U1b', 'The isolation user logs in', '200 + session cookie', 'session established')
  }
} catch (err) {
  ctx.fail('E2E-U1', 'Both test users can log in (web session)', '200 + session cookie', String(err).slice(0, 200))
  await finish(1)
}

// E2E-U2: owner starts with MCP OFF and no tokens
{
  const ov = await webOwner.fetch('/api/mcp-settings/overview')
  const ok = ov.body.enabled === false && (ov.body.grants ?? 0) === 0
  ctx.check('E2E-U2', 'The owner starts with the master switch OFF and zero tokens', 'enabled=false, grants=0', ok, `enabled=${ov.body.enabled}, grants=${ov.body.grants}`)
}

// ── step 2: seed data ─────────────────────────────────────────────────────────

console.log('\n[seed] filling the owner\'s account through the app\'s own API…')
let manifest
try {
  const seeded = await seedAll(ctx, webOwner, webOther, { minimal: target === 'prod-smoke' })
  manifest = seeded.manifest
  console.log(`[seed] done — manifest: ${seeded.manifestPath}`)
} catch (err) {
  console.error(`[seed] FAILED: ${String(err).slice(0, 400)}`)
  ctx.fail('SEED', 'Seed the owner\'s account', 'all seeded', String(err).slice(0, 300))
  await finish(1)
}

// prod-smoke: the isolation user needs ONE project of their own (§15.4 F1)
if (target === 'prod-smoke') {
  const r = await webOther.fetch('/api/projects', { method: 'POST', body: { title: `OTHER-CANARY-${runId}-project`, status: 'developing', type: 'personal', description: 'isolation target' } })
  ctx.state.otherProjects = [r.body.id]
}

// ── step 3: the grants (admin API) ────────────────────────────────────────────

console.log('\n[grants] creating grants through the admin API…')
let grants
try {
  const defs = target === 'prod-smoke'
    ? grantDefinitions(manifest).filter((d) => d.id === 'T1') // §15.3: ONE grant only
    : grantDefinitions(manifest)
  grants = await createGrants(ctx, webOwner, defs)
  console.log(`[grants] ${Object.keys(grants).length} grant(s) created (${Object.keys(grants).join(', ')})`)
} catch (err) {
  console.error(`[grants] FAILED: ${String(err).slice(0, 400)}`)
  ctx.fail('GRANTS', 'Create the test grants', 'created', String(err).slice(0, 300))
  await finish(1)
}
await setMasterSwitch(webOwner, true)
console.log('[grants] master switch ON')

for (const [tid, g] of Object.entries(grants)) {
  ctx.sessions[tid] = new McpSession(ctx, g.secret, tid)
}

// the shared environment for every group
const env = {
  webOwner, webOther, grants, manifest, sessions: ctx.sessions,
  setSwitch: (on) => setMasterSwitch(webOwner, on),
}

// ── the groups ────────────────────────────────────────────────────────────────

const run = (label, fn) => async () => {
  console.log(`\n── ${label} ──`)
  try {
    await fn(ctx, env)
  } catch (err) {
    console.error(`  [CRASH] ${label}: ${String(err?.stack ?? err).slice(0, 600)}`)
    ctx.fail(`${label}-CRASH`, label, 'no crash', String(err?.message ?? err).slice(0, 200), 'unhandled error in group')
  }
}

if (target === 'prod-smoke') {
  // §15.4 — the minimal set only
  await prodSmoke(ctx, env)
} else {
  await run('Group A — connectivity and identity', groupA)()
  await run('Group B — reading', groupB)()
  await run('Group C — modifying', groupC)()
  await run('Group D — approval mode', groupD)()
  await run('Group E — delete and status flags', groupE)()
  await run('Group F — isolation and security (blockers)', groupF)()
  await run('Group G — OAuth for chat apps', groupG)()
  await run('Group H — desktop sync contract', groupH)()
  await run('Group I — Settings UI (headless browser)', groupI)()
  await run('Group J — real agent behavior', groupJ)()
  if (target === 'local') {
    await run('Group K — regression (existing suite + gates)', groupK)()
  } else {
    ctx.notRun('K1', 'Existing suite + gates', 'the suite runs on the local checkout (Stage A) — dev runs cover the deployed worker')
    ctx.notRun('K2', 'UI smoke of the existing app', 'covered by the Stage A playwright lane + this run\'s Group I')
    ctx.notRun('K3', 'Migration integrity comparison', 'runs on Stage A (fresh local DB) + the dev ledger is compared there')
  }
  await run('Group M — volume and performance', groupM)()
  await run('Group N — the v2 wire (verb matrix, V8 both directions, sticky, activity, legacy, sweep, attribution)', groupN)()
}

// ── step 4: cleanup (Group L) ─────────────────────────────────────────────────

console.log('\n── Group L — cleanup and residue ──')
try {
  // The after-snapshot is taken INSIDE groupL, AFTER the purge (the run's own
  // user_id-less rows — the OAuth client registry — must be gone before the
  // diff, or L3 flags the run's own leftovers: the mwmqjrfzk catch, 7 → 14).
  await groupL(ctx, env)
} catch (err) {
  console.error(`  [CRASH] cleanup: ${String(err?.stack ?? err).slice(0, 600)}`)
  ctx.fail('L-CRASH', 'Cleanup', 'clean exit', String(err?.message ?? err).slice(0, 200))
  // last-resort purge so a crashed cleanup still leaves no residue
  try { await purgeUsers(ctx.db, [ctx.users.owner.id, ctx.users.other?.id].filter(Boolean)) } catch { /* done our best */ }
}

// ── summary ───────────────────────────────────────────────────────────────────

const summary = ctx.summary()
const secs = Math.round((Date.now() - ctx.startTime) / 1000)
console.log(`\n══════════════════════════════════════════════════`)
console.log(`  ${target} · run ${runId} · ${secs}s`)
console.log(`  PASS ${summary.PASS} · FAIL ${summary.FAIL} · NOT RUN ${summary['NOT RUN']}`)
console.log(`  evidence: docs/mcp/e2e/evidence/${target}-${runId}/`)
console.log(`══════════════════════════════════════════════════\n`)

await finish(summary.FAIL > 0 ? 1 : 0)

// ── the prod-smoke scenario set (§15) ──────────────────────────────────────────

async function prodSmoke(ctx, env) {
  const { grants, manifest } = env
  const P = manifest.owner.projects
  const T1 = ctx.sessions.T1

  // §15.2 — read-only residue check from earlier production probes
  {
    const probeRows = await ctx.db.sql([
      { sql: `SELECT COUNT(*) AS n FROM users WHERE email LIKE 'probe-%' OR email LIKE '%probe%@%' OR email LIKE 'mcp-probe%'` },
    ], { fetchRows: true })
    const probeGrants = await ctx.db.sql([
      { sql: `SELECT COUNT(*) AS n FROM mcp_grants WHERE name LIKE 'probe%' OR name LIKE '%probe%'` },
    ], { fetchRows: true })
    const probeProjects = await ctx.db.sql([
      { sql: `SELECT COUNT(*) AS n FROM projects WHERE title LIKE 'probe%' OR title LIKE 'Probe%'` },
    ], { fetchRows: true })
    const clean = (probeRows[0]?.n ?? 0) === 0 && (probeGrants[0]?.n ?? 0) === 0 && (probeProjects[0]?.n ?? 0) === 0
    ctx.check('PS-R', 'Read-only residue check: no leftover probe users/grants/projects from earlier production probes',
      'zero probe rows', clean, `probe users=${probeRows[0]?.n}, grants=${probeGrants[0]?.n}, projects=${probeProjects[0]?.n}`)
  }

  // A1/A2 — connectivity + whoami (T1 only)
  {
    const { names } = await T1.listTools()
    const expected = expectedTools(grants.T1.def.areas, grants.T1.def)
    const match = names.length === expected.length && names.every((n) => expected.includes(n))
    ctx.check('PS-A1', 'initialize + tools/list with the throwaway grant matches the matrix',
      'exact tool list', match, `${names.length} tools: ${names.join(', ')}`)
    const who = await T1.call('whoami')
    ctx.check('PS-A2', 'whoami healthy with correct identity', 'healthy: true', who.structured.healthy === true && who.structured.token === grants.T1.def.name, `${who.structured.token} · ${who.structured.access}`)
  }

  // A3 — the connectivity test from Settings
  {
    const r = await env.webOwner.fetch(`/api/mcp-settings/test/${grants.T1.tokenId}`, { method: 'POST', body: {} })
    const fails = (r.body.checks ?? []).filter((c) => c.state !== 'pass')
    ctx.check('PS-A3', 'Settings "Test connectivity" all green in production', 'all pass', r.status === 200 && fails.length === 0,
      `${(r.body.checks ?? []).length} checks; failures: ${fails.map((f) => f.name).join(',') || 'none'}`)
  }

  // B1/B2 — reads
  {
    const list = await T1.call('list_projects')
    const titles = (list.structured.projects ?? []).map((p) => p.title)
    const pack = await T1.call('get_project', { project_id: P.alpha })
    ctx.check('PS-B1', 'list_projects returns the seeded project', 'the tiny seeded project', titles.includes('E2E Alpha'), `sees: ${titles.join(', ')}`)
    ctx.check('PS-B2', 'get_project context pack reads', 'pack with counts + hurdles', !pack.isError && !!pack.structured.task_counts_per_column, 'pack OK')
  }

  // C1 — one Kanban move
  {
    const A = manifest.owner.alphaTasks
    const m = await T1.call('move_task', { task_id: A.idea, to_column: 'in_progress' })
    const row = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${A.idea}'` }], { fetchRows: true }))[0]
    await T1.call('move_task', { task_id: A.idea, to_column: 'idea' })
    ctx.check('PS-C1', 'One Kanban move applies in production', 'status changes on the wire', row?.status === 'in_progress', `moved → ${row?.status} → back`)
  }

  // D1 — one approval-queued write
  {
    const g4 = await env.webOwner.fetch('/api/mcp-settings/grants', {
      method: 'POST',
      body: { name: 'E2E PS approval', areas: { projects: 'write', tasks: 'write' }, scope: 'selected', projectIds: [P.alpha], approval: 'approval', expiryDays: 7 },
    })
    const t4 = await env.webOwner.fetch(`/api/mcp-settings/grants/${g4.body.id}/tokens`, { method: 'POST', body: {} })
    const s4 = new McpSession(ctx, ctx.secret(t4.body.secret, 'hib'), 'PS-T4')
    const A = manifest.owner.alphaTasks
    const q = await s4.call('add_progress_note', { project_id: P.alpha, note: 'prod-smoke queued note' })
    const row = (await ctx.db.sql([{ sql: `SELECT latest_note FROM projects WHERE id = '${P.alpha}'` }], { fetchRows: true }))[0]
    ctx.check('PS-D1', 'An approval-mode write queues (nothing applied) in production', 'pending_approval; data unchanged',
      q.structured.status === 'pending_approval' && !String(row.latest_note).includes('prod-smoke queued note'),
      `queued=${q.structured.status}; project note untouched`)
    // reject it right away (no residue in the inbox)
    const pending = (await env.webOwner.fetch('/api/mcp-settings/pending')).body.pending
    for (const p of pending) await env.webOwner.fetch(`/api/mcp-settings/pending/${p.id}/reject`, { method: 'POST', body: {} })
  }

  // F1 — isolation against the second throwaway user's project
  {
    const otherProject = ctx.state.otherProjects?.[0]
    const r = await T1.call('get_project', { project_id: otherProject ?? '00000000-0000-4000-8000-000000000000' })
    ctx.check('PS-F1', 'Isolation: the token cannot read the other throwaway user\'s project', 'NOT_FOUND', r.code === 'NOT_FOUND', `→ ${r.code}`)
  }

  // G1 — OAuth discovery
  {
    const { rawRpc, rpc } = await import('./lib/mcp.mjs')
    const unauth = await rawRpc(ctx, { body: rpc(1, 'tools/list') })
    const www = unauth.headers.get('www-authenticate') ?? ''
    const pr = await fetch(`${ctx.baseUrl}/.well-known/oauth-protected-resource`, { signal: AbortSignal.timeout(ctx.timeoutMs) })
    ctx.check('PS-G1', 'OAuth discovery answers in production (401 challenge + metadata)', 'RFC 9728 shapes',
      unauth.status === 401 && /resource_metadata/.test(www) && pr.status === 200, `401 + challenge; metadata ${pr.status}`)
  }

  // PS-N1 — the verb-matrix editor round-trip (v2 §15's N1, the prod-smoke cut)
  {
    const problems = []
    const g = await env.webOwner.fetch('/api/mcp-settings/grants', {
      method: 'POST',
      body: { name: `E2E PS-N1 kanban read ${runId}`, verbs: { projects: { read: true }, tasks: { read: true } }, scope: 'all', approval: 'direct', expiryDays: 90 },
    })
    if (g.status !== 201) problems.push(`matrix grant create HTTP ${g.status}`)
    else {
      const v = g.body.verbs ?? {}
      if (v.projects?.read !== true || v.tasks?.read !== true || v.projects?.write !== false) problems.push('normalized matrix wrong on create')
      if (v.projects?.hard_delete !== false) problems.push('projects hard_delete not false (V9)')
      const detail = await env.webOwner.fetch(`/api/mcp-settings/grants/${g.body.id}/detail`)
      if ((detail.body.verbs ?? {}).tasks?.read !== true) problems.push('detail matrix mismatch')
      const t = await env.webOwner.fetch(`/api/mcp-settings/grants/${g.body.id}/tokens`, { method: 'POST', body: {} })
      const s = new McpSession(ctx, ctx.secret(t.body.secret, 'hib'), 'PS-N1')
      const { names } = await s.listTools()
      const expect = ['get_next_tasks', 'get_project', 'get_task', 'list_columns', 'list_projects', 'list_tasks', 'search', 'whoami'].sort()
      const missing = expect.filter((x) => !names.includes(x))
      const extra = names.filter((x) => !expect.includes(x))
      if (missing.length || extra.length) problems.push(`tools/list missing [${missing}] extra [${extra}]`)
    }
    ctx.check('PS-N1', 'The verb-matrix round-trip in production: a least-privilege kanban read-only matrix saves, loads normalized, and lists exactly the read tools',
      'matrix + exact tools/list', problems.length === 0, problems.length ? problems.join(' | ') : '8×5 normalized matrix on create + detail; tools/list exactly the read tools')
  }

  // PS-N4 — the Activity timeline smoke (v2 §15's N4, the prod-smoke cut: the
  // merged feed + the who filter + one undo round-trip through the endpoint —
  // the full browser pass with the sheet + conflict flow rides the dev/local lanes)
  {
    const problems = []
    const web = env.webOwner
    const act = await web.fetch('/api/mcp-settings/activity?limit=50')
    const entries = act.body.entries ?? []
    if (act.status !== 200 || !entries.length) problems.push(`activity HTTP ${act.status}, ${entries.length} rows`)
    if (!entries.some((e) => e.actorType === 'user')) problems.push('no user rows on the merged timeline (the seed\'s writes)')
    if (!entries.some((e) => e.actorType === 'agent')) problems.push('no agent rows (this ride\'s own calls)')
    const agentsOnly = (await web.fetch('/api/mcp-settings/activity?actor=agent&limit=50')).body.entries ?? []
    if (agentsOnly.some((e) => e.actorType !== 'agent')) problems.push('actor=agent leaked a user row')
    const userRow = entries.find((e) => e.actorType === 'user')
    if (userRow) {
      const u410 = await web.fetch(`/api/mcp-settings/activity/${userRow.id}/undo`, { method: 'POST', body: {} })
      if (u410.status !== 410) problems.push(`undo on a user row → HTTP ${u410.status} (expected 410)`) 
    }
    // one real undo round-trip: this ride's C1 move left an open agent journal row
    const move = await T1.call('move_task', { task_id: manifest.owner.alphaTasks.idea, to_column: 'bug' })
    if (move.isError) problems.push(`move_task failed: ${move.code}`)
    else {
      const jr = (await ctx.db.sql([{ sql: `SELECT id FROM mcp_actions WHERE target_id = '${manifest.owner.alphaTasks.idea}' AND kind = 'move' ORDER BY created_at DESC LIMIT 1` }], { fetchRows: true }))[0]
      if (!jr) problems.push('no move journal row')
      else {
        const undo = await web.fetch(`/api/mcp-settings/activity/${jr.id}/undo`, { method: 'POST', body: { force: false } })
        if (undo.status !== 200) problems.push(`undo HTTP ${undo.status}: ${JSON.stringify(undo.body).slice(0, 120)}`)
        const row = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${manifest.owner.alphaTasks.idea}'` }], { fetchRows: true }))[0]
        if (row?.status !== 'idea') problems.push(`the undone move did not restore the column (${row?.status})`)
      }
    }
    ctx.check('PS-N4', 'The merged Activity timeline in production: agent + user rows, the who filter, user rows not undoable, one agent undo round-trip',
      'timeline + filters + one undo restored', problems.length === 0, problems.length ? problems.join(' | ') : 'merged feed live; actor filter exact; user row → 410; the agent move undone → column restored')
  }
}
