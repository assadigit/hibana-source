// e2e/mcp/lib/grants.mjs — Step 3: define MCP access (the grants T1..T12).
//
// Created through the ADMIN API the Settings UI uses (session auth) — the UI path
// itself is exercised separately in Group I with a real browser. The expected tool
// lists come from docs/mcp/README.md's permission matrix + the toolVisible rules
// (kind read = level != none; write = level == 'write'; delete/status/approval
// flags gate their tools; whoami + search are always present).
//
// T3 note: the test spec says "projects read, tasks write, progress notes allowed"
// — progress notes are the projects area's WRITE path (RECON §2 / PRESET_AREAS
// 'kanban' = projects write + tasks write), so T3 uses that shape, scoped to Alpha.

// ── the README permission matrix, as expected tool lists ────────────────────

const AREA_READ = {
  projects: ['list_projects', 'get_project'],
  tasks: ['list_tasks', 'get_task', 'get_next_tasks', 'list_columns'],
  todo: ['list_todos'],
  ideas: ['list_ideas', 'get_idea'],
  notes: ['list_notes', 'read_note'],
  calendar: ['list_events'],
}
const AREA_WRITE = {
  projects: ['add_progress_note', 'add_hurdle', 'resolve_hurdle', 'update_project', 'create_project'],
  tasks: ['create_task', 'update_task', 'move_task', 'complete_task'],
  todo: ['create_todo', 'update_todo', 'complete_todo'],
  ideas: ['create_idea', 'update_idea'],
  notes: ['create_note', 'update_note'],
  calendar: [],
}

export function expectedTools(areas, { allowDelete = false, allowStatusChange = false, approval = 'direct', scope = 'all' } = {}) {
  const canWrite = (a) => areas[a] === 'write'
  const canRead = (a) => areas[a] === 'read' || areas[a] === 'write'
  // T2's legacy derivation (the server-side truth): allowDelete → soft_delete on
  // every WRITE area; the engine's verb-gated toolVisible then decides the list.
  const anySoft = ['projects', 'tasks', 'todo', 'ideas', 'notes', 'sticky'].some((a) => canWrite(a) && allowDelete)
  const names = new Set(['whoami', 'search'])
  for (const [area, level] of Object.entries(areas)) {
    if (level === 'read' || level === 'write') for (const t of AREA_READ[area] ?? []) names.add(t)
    if (level === 'write') for (const t of AREA_WRITE[area] ?? []) names.add(t)
  }
  if (scope !== 'all') names.delete('create_project') // §8.2: all-projects write only
  if (anySoft) names.add('delete_item')
  if (allowStatusChange && canRead('projects')) names.add('set_project_status')
  // v2 widening (V8): get_change_status lists for approval-mode grants AND any
  // grant holding a delete verb (direct-mode soft deletes pend now too).
  if (approval === 'approval' || anySoft) names.add('get_change_status')
  // V11: the folder tools list when notes OR ideas carry the write verb.
  if (canWrite('notes') || canWrite('ideas')) { names.add('create_folder'); names.add('rename_folder') }
  return [...names].sort()
}

// ── the twelve grants (test spec §5) ─────────────────────────────────────────

export function grantDefinitions(manifest) {
  const P = manifest.owner.projects
  const allWrite = { projects: 'write', tasks: 'write', todo: 'write', ideas: 'write', notes: 'write', calendar: 'write' }
  const allRead = { projects: 'read', tasks: 'read', todo: 'read', ideas: 'read', notes: 'read', calendar: 'read' }
  const none = {}
  return [
    { id: 'T1', name: 'E2E T1 full direct', areas: allWrite, scope: 'all', approval: 'direct', expiryDays: 90 },
    { id: 'T2', name: 'E2E T2 read only', areas: allRead, scope: 'all', approval: 'direct', expiryDays: 90 },
    { id: 'T3', name: 'E2E T3 kanban Alpha', areas: { projects: 'write', tasks: 'write' }, scope: 'selected', projectIds: [P.alpha], approval: 'direct', expiryDays: 90 },
    { id: 'T4', name: 'E2E T4 kanban Alpha approval', areas: { projects: 'write', tasks: 'write' }, scope: 'selected', projectIds: [P.alpha], approval: 'approval', expiryDays: 90 },
    { id: 'T5', name: 'E2E T5 delete enabled', areas: allWrite, scope: 'all', allowDelete: true, approval: 'direct', expiryDays: 90 },
    { id: 'T6', name: 'E2E T6 status change', areas: { projects: 'write' }, scope: 'all', allowStatusChange: true, approval: 'direct', expiryDays: 90 },
    { id: 'T7', name: 'E2E T7 notes writer', areas: { notes: 'write' }, scope: 'all', approval: 'direct', expiryDays: 90 },
    { id: 'T8', name: 'E2E T8 expired', areas: allRead, scope: 'all', approval: 'direct', expiryDays: 7, expired: true },
    { id: 'T9', name: 'E2E T9 revoked', areas: allRead, scope: 'all', approval: 'direct', expiryDays: 90, revoked: true },
    { id: 'T10', name: 'E2E T10 no areas', areas: none, scope: 'all', approval: 'direct', expiryDays: 90 },
    { id: 'T11', name: 'E2E T11 two projects', areas: { tasks: 'write' }, scope: 'selected', projectIds: [P.alpha, P.beta], approval: 'direct', expiryDays: 90 },
    { id: 'T12', name: 'E2E T12 global only', areas: { todo: 'read', ideas: 'read', notes: 'read', calendar: 'read' }, scope: 'all', approval: 'direct', expiryDays: 90 },
  ]
}

/** Create every grant + its PAT through the admin API; returns { T1: {secret, grantId, tokenId}, … }. */
export async function createGrants(ctx, web, defs) {
  const out = {}
  for (const def of defs) {
    const body = {
      name: def.name,
      areas: def.areas,
      scope: def.scope,
      approval: def.approval,
      expiryDays: def.expiryDays,
      ...(def.allowDelete ? { allowDelete: true } : {}),
      ...(def.allowStatusChange ? { allowStatusChange: true } : {}),
      ...(def.scope === 'selected' ? { projectIds: def.projectIds } : {}),
    }
    const created = await web.fetch('/api/mcp-settings/grants', { method: 'POST', body })
    if (created.status !== 201) throw new Error(`grant ${def.id} create failed: ${created.status} ${JSON.stringify(created.body).slice(0, 300)}`)
    const grantId = created.body.id
    const tok = await web.fetch(`/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', body: {} })
    if (tok.status !== 201) throw new Error(`token for ${def.id} failed: ${tok.status}`)
    const secret = ctx.secret(tok.body.secret, 'hib')
    const tokenRow = (await web.fetch(`/api/mcp-settings/grants/${grantId}/tokens`)).body.tokens[0]

    if (def.expired) {
      // push expiry into the past through the admin path (PATCH with a past date
      // is not offered by the API — the sanctioned admin path here is the DB,
      // mirroring what time does; documented in the report)
      const past = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
      await ctx.db.sql([{ sql: `UPDATE mcp_grants SET expires_at = '${past}' WHERE id = '${grantId}'` }])
    }
    if (def.revoked) {
      const r = await web.fetch(`/api/mcp-settings/grants/${grantId}/revoke`, { method: 'POST', body: {} })
      if (r.status !== 200) throw new Error(`revoke T9 failed: ${r.status}`)
    }
    out[def.id] = { secret, grantId, tokenId: tokenRow.id, def }
  }
  return out
}

/** The master switch (owner). */
export async function setMasterSwitch(web, on) {
  const r = await web.fetch('/api/mcp-settings/enabled', { method: 'PUT', body: { enabled: on } })
  if (r.status !== 200) throw new Error(`master switch failed: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`)
  return r.body
}
