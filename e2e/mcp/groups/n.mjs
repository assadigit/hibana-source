// e2e/mcp/groups/n.mjs — Group N: the v2 wire (HIBANA-MCP-TOKENS-SPEC.md §15).
//
//   N1  the verb-matrix editor round-trip: save/load a least-privilege matrix
//       through the §12 endpoints and prove tools/list matches it exactly.
//   N2  V8 BOTH DIRECTIONS on the wire: hard_delete_item without the verb is
//       hidden + denied; with it (DIRECT grant) the call APPLIES immediately →
//       journal row hard_delete with the FULL snapshot → gone from every screen
//       → undo re-inserts; delete_item on the SAME direct grant PENDS instead
//       (approve → archive; reject → nothing) — and an approval-mode grant's
//       hard delete still never pends.
//   N3  the sticky area: create/list/update/delete through a sticky-scoped
//       token; isolation (the notes token can't see sticky, and back).
//   N4  the Activity timeline: the merged feed with agent + user rows, every
//       filter (who/token/area/kind/result/date), cursor pagination,
//       reversibleNow, the user-row 410 — then the UI pass: badges, the who
//       chips, the undo sheet round-trip and the 409 conflict → Force flow.
//   N5  the legacy derivation on the wire: a v1-shaped grant (levels + flags)
//       derives the matrix (write→read+write; allow_delete→soft_delete).
//   N6  the sweep: expiry pruning through a direct expiry-stamp fixture
//       (app-level time-travel — the documented deviation: D1 Time-Travel
//       cannot rewind app tables).
//   N7  user-vs-agent attribution: the same shape of mutation through the WEB
//       UI and through a token journal as user/agent rows; the desktop header
//       attributes "You (desktop)".
//
// TEST TOOLING ONLY — never part of the production bundle.

import { join } from 'node:path'
import { isPlatformNoise, retrySafeWrite, sleep, WEB_BACKOFF } from '../lib/core.mjs'

export async function groupN(ctx, env) {
  const { webOwner, manifest } = env
  const P = manifest.owner.projects
  const { McpSession } = await import('../lib/mcp.mjs')

  // ── the N grants (§12 endpoints — created inside the group, revoked by L1) ──
  // Platform-noise-aware: a 1102 kill leaves the POST's apply-state ambiguous,
  // so a re-POST could double-create. The grants list is the verify step — every
  // grant name embeds ctx.runId (unique per run, unique within it), so on noise
  // we look the name up first and REUSE a grant the killed attempt created; only
  // a confirmed miss re-POSTs. (The ui12p3vmp storm killed N4-ui exactly here.)
  const mkGrant = async (body) => {
    for (let attempt = 0; ; attempt++) {
      const r = await webOwner.fetch('/api/mcp-settings/grants', { method: 'POST', body })
      if (r.status === 201) return r.body
      if (!isPlatformNoise(r) || attempt >= WEB_BACKOFF.length) throw new Error(`grant create failed ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`)
      ctx.log('grant-retry', { attempt: attempt + 1, waitMs: WEB_BACKOFF[attempt], name: body.name })
      await sleep(WEB_BACKOFF[attempt])
      const existing = (await webOwner.fetch('/api/mcp-settings/grants')).body.grants ?? []
      const hit = existing.find((x) => x.name === body.name)
      if (hit) { ctx.log('grant-retry-reused', { id: hit.id, name: body.name }); return hit }
    }
  }
  const mkSession = async (body, label) => {
    const g = await mkGrant(body)
    // the create response carries { ok, id, verbs } only — carry the NAME the
    // caller asked for (the timeline badges + the UI token filter need it).
    // Token mint on platform noise: retry plainly — a killed attempt's secret is
    // simply lost (it showed once, to nobody); the orphaned token row is revoked
    // by L1's sweep with every other test token.
    const token = await retrySafeWrite(ctx, webOwner, `/api/mcp-settings/grants/${g.id}/tokens`, { method: 'POST', body: {} }, 'token mint (orphan secret swept by L1)')
    if (token.status !== 201) throw new Error(`token mint failed ${token.status}`)
    const s = new McpSession(ctx, ctx.secret(token.body.secret, 'hib'), label)
    return { g: { ...g, name: body.name }, s }
  }

  // N2's grant: DIRECT mode, tasks read+write+soft+hard (the V8 both-directions grant)
  const n2 = await mkSession({
    name: `E2E N2 direct tasks ${ctx.runId}`,
    verbs: { tasks: { read: true, write: true, soft_delete: true, hard_delete: true } },
    scope: 'all', approval: 'direct', expiryDays: 90,
  }, 'N2')
  // N2's approval-mode twin: hard delete must still be immediate (any grant mode)
  const n2a = await mkSession({
    name: `E2E N2 approval tasks ${ctx.runId}`,
    verbs: { tasks: { read: true, write: true, hard_delete: true } },
    scope: 'all', approval: 'approval', expiryDays: 90,
  }, 'N2a')
  // N3's grant: sticky-scoped (V7)
  const n3 = await mkSession({
    name: `E2E N3 sticky ${ctx.runId}`,
    verbs: { sticky: { read: true, write: true, soft_delete: true } },
    scope: 'all', approval: 'direct', expiryDays: 90,
  }, 'N3')

  // ── N1 — the verb-matrix editor round-trip ─────────────────────────────────
  {
    const problems = []
    const expected8 = ['projects', 'tasks', 'todo', 'ideas', 'notes', 'sticky', 'calendar', 'tags']
    const verbs5 = ['read', 'write', 'soft_delete', 'hard_delete', 'status_change']
    // save a least-privilege KANBAN READ-ONLY matrix through the editor's shape
    const { g, s } = await mkSession({
      name: `E2E N1 kanban read ${ctx.runId}`,
      verbs: { projects: { read: true }, tasks: { read: true } },
      scope: 'all', approval: 'direct', expiryDays: 90,
    }, 'N1')
    const v = g.verbs ?? {}
    if (v.projects?.read !== true || v.tasks?.read !== true) problems.push('create response: the read verbs missing')
    if (v.projects?.write === true || v.tasks?.write === true) problems.push('create response: write granted on a read-only matrix')
    for (const a of expected8) {
      if (!v[a] || typeof v[a] !== 'object') { problems.push(`matrix area "${a}" missing from the response`); continue }
      for (const verb of verbs5) if (typeof v[a][verb] !== 'boolean') problems.push(`matrix ${a}.${verb} not boolean`)
    }
    // load it back through the detail endpoint (the editor's load path)
    const detail = await webOwner.fetch(`/api/mcp-settings/grants/${g.id}/detail`)
    const dv = detail.body.verbs ?? {}
    if (dv.projects?.read !== true || dv.tasks?.read !== true || dv.notes?.read !== false) problems.push('detail: normalized matrix mismatch')
    if (detail.body.areas?.projects !== 'read' || detail.body.areas?.tasks !== 'read' || detail.body.areas?.notes !== 'none') {
      problems.push('detail: legacy areas view out of sync (T2 both-columns)')
    }
    // the list row carries the matrix too
    const listRow = ((await webOwner.fetch('/api/mcp-settings/grants')).body.grants ?? []).find((x) => x.id === g.id)
    if (!listRow?.verbs?.projects?.read) problems.push('list row missing the matrix')
    // the WIRE: exactly the read tools (per tools/list)
    const { names } = await s.listTools()
    const expectedTools = ['whoami', 'search', 'list_projects', 'get_project', 'list_tasks', 'get_task', 'get_next_tasks', 'list_columns'].sort()
    const missing = expectedTools.filter((t) => !names.includes(t))
    const extra = names.filter((t) => !expectedTools.includes(t))
    if (missing.length || extra.length) problems.push(`tools/list: missing [${missing}] extra [${extra}]`)
    // T1 dependencies enforced DOWN never up: write without read is dropped
    const fc = await mkGrant({
      name: `E2E N1 failclosed ${ctx.runId}`,
      verbs: { notes: { write: true } }, scope: 'all', approval: 'direct', expiryDays: 7,
    })
    if (fc.verbs?.notes?.write !== false || fc.verbs?.notes?.read !== false) problems.push('write-without-read not dropped (T1)')
    // V9: projects hard_delete is dropped even when explicitly sent
    const v9 = await mkGrant({
      name: `E2E N1 protected ${ctx.runId}`,
      verbs: { projects: { read: true, write: true, hard_delete: true } }, scope: 'all', approval: 'direct', expiryDays: 7,
    })
    if (v9.verbs?.projects?.hard_delete !== false) problems.push('projects hard_delete not dropped (V9)')
    ctx.check('N1', 'The verb-matrix editor round-trip: save/load a least-privilege matrix; tools/list matches it exactly; T1 fail-closed; V9 protected',
      'kanban read-only → exactly the read tools; write-without-read dropped; projects hard_delete always false',
      problems.length === 0,
      problems.length ? problems.join(' | ') : `matrix 8×5 normalized on create/detail/list; wire tools: ${names.join(', ')}; hard_delete_item correctly absent`)
  }

  // ── N2 — V8 both directions on the wire ────────────────────────────────────
  {
    const problems = []
    // (a) hidden without the verb: T1 (v1-derived, no hard_delete anywhere)
    const t1names = (await ctx.sessions.T1.listTools()).names
    if (t1names.includes('hard_delete_item')) problems.push('T1 lists hard_delete_item without the verb')
    const probe = await ctx.sessions.T1.call('hard_delete_item', { type: 'task', id: P.alpha })
    if (!probe.isError) problems.push('T1 hard_delete_item call not denied')
    // (b) with the verb on a DIRECT grant: applies immediately + journal + undo
    const t = await n2.s.call('create_task', { project_id: P.alpha, title: 'N2 hard-delete target', column: 'planned' })
    if (t.isError || !t.structured.id) { problems.push(`create_task failed: ${t.code}`) }
    else {
      const taskId = t.structured.id
      const hd = await n2.s.call('hard_delete_item', { type: 'task', id: taskId })
      if (hd.isError) problems.push(`hard delete failed: ${hd.code}`)
      if (hd.structured.deleted !== true) problems.push('hard delete did not apply (deleted !== true)')
      if (hd.structured.status === 'pending_approval' || hd.structured.change_id) problems.push('hard delete PENDED (V8: must apply immediately)')
      // gone from the DB, from the agent's own list, and from the web board
      const dbRow = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE id = '${taskId}'` }], { fetchRows: true }))[0]
      if (dbRow.n !== 0) problems.push('task still in dev_tasks after hard delete')
      const lt = await n2.s.call('list_tasks', { project_id: P.alpha })
      if (JSON.stringify(lt.structured).includes(taskId)) problems.push('task still in list_tasks')
      const web = await webOwner.fetch(`/api/projects/${P.alpha}/devtasks`)
      if (web.ok && JSON.stringify(web.body).includes(taskId)) problems.push('task still on the web board')
      // the journal row: hard_delete kind, FULL snapshot, agent attribution, open undo
      const jr = (await ctx.db.sql([{ sql: `SELECT * FROM mcp_actions WHERE target_id = '${taskId}' AND kind = 'hard_delete'` }], { fetchRows: true }))[0]
      if (!jr) problems.push('no hard_delete journal row')
      else {
        if (jr.actor_type !== 'agent' || jr.grant_id !== n2.g.id) problems.push('journal attribution wrong')
        if (jr.undo_state !== 'open') problems.push(`journal undo_state=${jr.undo_state} (expected open)`)
        let snap = null
        try { snap = JSON.parse(jr.after_json ?? '{}') } catch { problems.push('after_json unparseable') }
        if (!snap || snap.title !== 'N2 hard-delete target' || snap.id !== taskId) problems.push('the full-row snapshot is missing fields (V8)')
        // undo re-inserts (the 7-day recovery, through the §12 endpoint)
        const undo = await webOwner.fetch(`/api/mcp-settings/activity/${jr.id}/undo`, { method: 'POST', body: { force: false } })
        if (undo.status !== 200) problems.push(`undo HTTP ${undo.status}: ${JSON.stringify(undo.body).slice(0, 120)}`)
        const back = (await ctx.db.sql([{ sql: `SELECT title, status FROM dev_tasks WHERE id = '${taskId}'` }], { fetchRows: true }))[0]
        if (!back || back.title !== 'N2 hard-delete target') problems.push('task not re-inserted after undo')
        const chain = (await ctx.db.sql([{ sql: `SELECT a.undo_state AS st, a.undone_by_action AS by FROM mcp_actions a WHERE a.id = '${jr.id}'` }], { fetchRows: true }))[0]
        if (chain?.st !== 'done' || !chain?.by) problems.push('the original row not marked done + chained')
      }
    }
    // (c) delete_item on the SAME direct grant PENDS (V8's other direction)
    const t2 = await n2.s.call('create_task', { project_id: P.alpha, title: 'N2 soft target', column: 'planned' })
    const sd = await n2.s.call('delete_item', { type: 'task', id: t2.structured.id })
    if (sd.isError || sd.structured.status !== 'pending_approval' || !sd.structured.change_id) {
      problems.push(`soft delete on a direct grant did not pend: ${sd.structured.status ?? sd.code}`)
    } else {
      await webOwner.fetch(`/api/mcp-settings/pending/${sd.structured.change_id}/approve`, { method: 'POST', body: {} })
      const arch = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM project_archives WHERE title = 'N2 soft target'` }], { fetchRows: true }))[0]
      const live = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE id = '${t2.structured.id}'` }], { fetchRows: true }))[0]
      if (arch.n !== 1 || live.n !== 0) problems.push(`approved soft delete did not land on the archive shelf (archives=${arch.n}, live=${live.n})`)
    }
    // (d) reject → nothing deleted
    const t3 = await n2.s.call('create_task', { project_id: P.alpha, title: 'N2 reject target', column: 'planned' })
    const sd2 = await n2.s.call('delete_item', { type: 'task', id: t3.structured.id })
    if (sd2.structured.change_id) {
      await webOwner.fetch(`/api/mcp-settings/pending/${sd2.structured.change_id}/reject`, { method: 'POST', body: {} })
      const still = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE id = '${t3.structured.id}'` }], { fetchRows: true }))[0]
      if (still.n !== 1) problems.push('rejected soft delete still removed the task')
    } else problems.push('second soft delete did not pend')
    // (e) an approval-mode grant's hard delete STILL applies immediately (any grant mode)
    const t4 = await n2.s.call('create_task', { project_id: P.alpha, title: 'N2 approval-mode hard target', column: 'planned' })
    const hd2 = await n2a.s.call('hard_delete_item', { type: 'task', id: t4.structured.id })
    if (hd2.isError) problems.push(`approval-mode hard delete failed: ${hd2.code}`)
    else if (hd2.structured.deleted !== true) problems.push('approval-mode hard delete did not apply')
    else if (hd2.structured.status === 'pending_approval' || hd2.structured.change_id) problems.push('approval-mode hard delete pended (V8: never pends)')
    ctx.check('N2', 'V8 both directions on the wire: hard delete hidden+denied without the verb; with it IMMEDIATE (any grant mode) + journaled full snapshot + undo re-inserts; soft delete ALWAYS pends (approve → archive; reject → nothing)',
      'hard: immediate + journal + restore; soft: pending_approval both ways',
      problems.length === 0,
      problems.length ? problems.join(' | ') : 'hidden for T1; direct hard delete immediate (journal open, undo 200, row re-inserted, chain done); direct soft delete pended → approved → archive shelf; rejected → untouched; approval-mode hard delete immediate')
  }

  // ── N3 — the sticky area ───────────────────────────────────────────────────
  {
    const problems = []
    const c = await n3.s.call('create_sticky_note', { title: 'N3 sticky title', text: 'N3 sticky body', color: 'green' })
    if (c.isError || !c.structured.id) problems.push(`create_sticky_note: ${c.code}`)
    else {
      const id = c.structured.id
      const l = await n3.s.call('list_sticky_notes', { limit: 50 })
      if (l.isError || !JSON.stringify(l.structured).includes(id)) problems.push('list_sticky_notes missing the new note')
      const gt = await n3.s.call('get_sticky_note', { note_id: id })
      if (gt.isError || !JSON.stringify(gt.structured).includes('N3 sticky body')) problems.push('get_sticky_note content mismatch')
      const u = await n3.s.call('update_sticky_note', { note_id: id, title: 'N3 sticky title v2' })
      if (u.isError) problems.push(`update_sticky_note: ${u.code}`)
      else {
        const gt2 = await n3.s.call('get_sticky_note', { note_id: id })
        if (!JSON.stringify(gt2.structured).includes('N3 sticky title v2')) problems.push('update did not stick')
      }
      // delete rides delete_item → PENDS (V8) → approve → quick_notes trash
      const d = await n3.s.call('delete_item', { type: 'sticky', id })
      if (d.isError || d.structured.status !== 'pending_approval' || !d.structured.change_id) {
        problems.push(`sticky delete did not pend: ${d.structured.status ?? d.code}`)
      } else {
        await webOwner.fetch(`/api/mcp-settings/pending/${d.structured.change_id}/approve`, { method: 'POST', body: {} })
        const row = (await ctx.db.sql([{ sql: `SELECT deleted_at FROM quick_notes WHERE id = '${id}'` }], { fetchRows: true }))[0]
        if (!row?.deleted_at) problems.push('sticky not soft-deleted after approval')
      }
    }
    // isolation: the notes-writer token (T7) can't see sticky — and back
    const t7names = (await ctx.sessions.T7.listTools()).names
    if (t7names.includes('list_sticky_notes') || t7names.includes('create_sticky_note')) problems.push('T7 lists sticky tools')
    const iso = await ctx.sessions.T7.call('list_sticky_notes', { limit: 10 })
    if (!iso.isError) problems.push('T7 list_sticky_notes call not denied')
    const iso2 = await n3.s.call('list_notes', { limit: 10 })
    if (!iso2.isError) problems.push('the sticky grant read the notes vault (isolation violation)')
    ctx.check('N3', 'The sticky area: create/list/update/delete through a sticky-scoped token; delete pends + approves to trash; isolation both ways',
      'full sticky round-trip; notes↔sticky isolated',
      problems.length === 0,
      problems.length ? problems.join(' | ') : 'create→list→get→update→delete(pend→approve→trash); T7 denied on sticky; sticky grant denied on notes')
  }

  // ── N4 — the Activity timeline: the wire ───────────────────────────────────
  {
    const problems = []
    const act = await webOwner.fetch('/api/mcp-settings/activity?limit=50')
    const entries = act.body.entries ?? []
    if (act.status !== 200 || !entries.length) problems.push(`activity HTTP ${act.status}, ${entries.length} rows`)
    const hasAudit = entries.some((e) => e.source === 'audit')
    if (!hasAudit) problems.push('the default view carries no audit rows (reads/denials)')
    // the who filter — the two sides of the merge, each exact
    const agentsOnly = (await webOwner.fetch('/api/mcp-settings/activity?actor=agent&limit=50')).body.entries ?? []
    if (!agentsOnly.length || agentsOnly.some((e) => e.actorType !== 'agent')) problems.push('actor=agent empty or leaked')
    const usersOnly = (await webOwner.fetch('/api/mcp-settings/activity?actor=user&limit=50')).body.entries ?? []
    if (!usersOnly.length || usersOnly.some((e) => e.actorType !== 'user')) problems.push('actor=user empty or leaked')
    const userRow = usersOnly[0]
    if (userRow) {
      if (userRow.undoState !== 'not_undoable') problems.push('a user row carries an undo state other than not_undoable')
      // retrySafeWrite: the undo POST on a user row is rejected BEFORE any write
      // (V10's contract — the very thing asserted here), so a platform-noise retry
      // cannot double-apply; the ui12p3vmp storm 503'd this exact call.
      const u410 = await retrySafeWrite(ctx, webOwner, `/api/mcp-settings/activity/${userRow.id}/undo`, { method: 'POST', body: {} }, 'user-row undo (410 before any write)')
      if (u410.status !== 410) problems.push(`undo on a user row → HTTP ${u410.status} (expected 410)`)
    }
    // area + kind filters
    const stickyCreates = (await webOwner.fetch('/api/mcp-settings/activity?area=sticky&kind=create&limit=50')).body.entries ?? []
    if (!stickyCreates.length || stickyCreates.some((e) => e.area !== 'sticky' || e.kind !== 'create')) problems.push('area+kind filter empty or leaked')
    // the token filter (the N3 grant's own rows)
    const byGrant = (await webOwner.fetch(`/api/mcp-settings/activity?grantId=${n3.g.id}&limit=50`)).body.entries ?? []
    if (!byGrant.length || byGrant.some((e) => e.grantId !== n3.g.id)) problems.push('grantId filter empty or leaked another grant')
    // result=denied keeps the audit denials of this ride
    const denied = (await webOwner.fetch('/api/mcp-settings/activity?result=denied&limit=50')).body.entries ?? []
    if (!denied.length || denied.some((e) => e.result !== 'denied')) problems.push('result=denied empty or leaked')
    // the date range (from = 6h ago covers the whole ride; no row may leak past it)
    const fromIso = new Date(Date.now() - 6 * 3600_000).toISOString()
    const recent = (await webOwner.fetch(`/api/mcp-settings/activity?from=${encodeURIComponent(fromIso)}&limit=50`)).body.entries ?? []
    if (recent.some((e) => new Date(e.createdAt).getTime() < new Date(fromIso).getTime())) problems.push('from filter leaked older rows')
    // cursor pagination: limit=5, walk two pages, newest-first, no dupes
    const p1 = (await webOwner.fetch('/api/mcp-settings/activity?limit=5')).body
    if (!p1.nextCursor) problems.push('no nextCursor with limit=5')
    else {
      const p2 = (await webOwner.fetch(`/api/mcp-settings/activity?limit=5&cursor=${encodeURIComponent(p1.nextCursor)}`)).body
      const ids = [...(p1.entries ?? []), ...(p2.entries ?? [])].map((e) => e.id)
      if (new Set(ids).size !== ids.length) problems.push('cursor walk repeated a row')
      const page1 = p1.entries ?? []
      if (page1.length > 1 && page1[0].createdAt < page1[page1.length - 1].createdAt) problems.push('not newest-first')
      for (let i = 1; i < page1.length; i++) {
        if (page1[i - 1].createdAt < page1[i].createdAt) { problems.push('not newest-first (within page)'); break }
      }
    }
    // reversibleNow (the tab badge source) — N2 left open agent rows behind
    const ov = (await webOwner.fetch('/api/mcp-settings/overview')).body
    if (typeof ov.reversibleNow !== 'number' || ov.reversibleNow < 1) problems.push(`reversibleNow=${ov.reversibleNow} (expected ≥ 1)`)
    ctx.check('N4', 'The merged Activity timeline on the wire: agent + user + audit rows, who/area/kind/result/date/grant filters, cursor pagination, reversibleNow, user rows 410',
      'merged feed; every filter exact; pagination clean; the user row not undoable',
      problems.length === 0,
      problems.length ? problems.join(' | ') : `${entries.length} rows in the default view (audit rows present); both who sides exact; area+kind/grantId/result/date filters exact; cursor walk clean; reversibleNow=${ov.reversibleNow}; user row → 410`)
  }

  // ── N4-ui — the Activity tab in a real browser: badges, chips, undo, conflict ─
  await groupNui(ctx, env, { mkSession, webOwner })

  // ── N5 — the legacy derivation on the wire ─────────────────────────────────
  {
    const problems = []
    const { g, s } = await mkSession({
      name: `E2E N5 legacy ${ctx.runId}`,
      areas: { projects: 'write', notes: 'write' }, allowDelete: true, allowStatusChange: true,
      scope: 'all', approval: 'direct', expiryDays: 90,
    }, 'N5')
    const v = g.verbs ?? {}
    const proj = { read: true, write: true, soft_delete: true, hard_delete: false, status_change: true }
    const note = { read: true, write: true, soft_delete: true, hard_delete: false, status_change: false }
    for (const [k, want] of [['projects', proj], ['notes', note]]) {
      for (const verb of Object.keys(want)) {
        if (v[k]?.[verb] !== want[verb]) problems.push(`legacy ${k}.${verb}=${v[k]?.[verb]} (expected ${want[verb]})`)
      }
    }
    if (v.tasks?.read === true || v.tasks?.write === true) problems.push('legacy derivation granted tasks (never in the input)')
    // the wire: the derived matrix drives tools/list exactly
    const { names } = await s.listTools()
    const expect = ['whoami', 'search', 'list_projects', 'get_project', 'add_progress_note', 'add_hurdle', 'resolve_hurdle', 'update_project', 'create_project',
      'list_notes', 'read_note', 'create_note', 'update_note', 'delete_item', 'set_project_status', 'get_change_status', 'create_folder', 'rename_folder'].sort()
    const missing = expect.filter((t) => !names.includes(t))
    const extra = names.filter((t) => !expect.includes(t))
    if (missing.length || extra.length) problems.push(`tools/list: missing [${missing}] extra [${extra}]`)
    // whoami keeps its v1 keys and gains the additive verbs matrix
    const w = await s.call('whoami')
    if (w.structured.verbs?.projects?.soft_delete !== true || w.structured.verbs?.notes?.hard_delete !== false) problems.push('whoami verbs matrix missing/wrong')
    if (w.structured.can_delete !== true) problems.push('whoami legacy can_delete key lost')
    // a delete through the legacy grant still pends (V8)
    const nt = await s.call('create_note', { title: 'N5 doomed note', content: 'x' })
    const del = await s.call('delete_item', { type: 'note', id: nt.structured.id })
    if (del.isError || del.structured.status !== 'pending_approval') problems.push(`legacy delete did not pend: ${del.structured.status ?? del.code}`)
    if (del.structured.change_id) await webOwner.fetch(`/api/mcp-settings/pending/${del.structured.change_id}/reject`, { method: 'POST', body: {} })
    ctx.check('N5', 'A v1-shaped grant derives the matrix on the wire: write→read+write; allow_delete→soft_delete; status flag → projects-only; whoami gains the additive verbs key',
      'the derived matrix drives tools/list + whoami exactly; deletes still pend',
      problems.length === 0,
      problems.length ? problems.join(' | ') : `derived matrix verified on create + whoami; ${names.length} tools (incl. delete_item + set_project_status + folders + get_change_status); delete pended`)
  }

  // ── N6 — the sweep (expiry pruning; app-level time-travel fixture) ─────────
  {
    const problems = []
    // two fresh agent rows to fixture (open, with snapshots)
    const f1 = await n3.s.call('create_sticky_note', { title: 'N6 expiry fixture', text: 'will expire' })
    const f2 = await n3.s.call('create_sticky_note', { title: 'N6 retention fixture', text: 'will be deleted' })
    const rows = await ctx.db.sql([{ sql: `SELECT id FROM mcp_actions WHERE target_id IN ('${f1.structured.id}', '${f2.structured.id}') AND kind = 'create'` }], { fetchRows: true })
    if (rows.length !== 2) problems.push(`fixture rows: found ${rows.length} (expected 2)`)
    else {
      const past = new Date(Date.now() - 60_000).toISOString()
      const old = new Date(Date.now() - 92 * 24 * 3600 * 1000).toISOString()
      const staleStamp = new Date(Date.now() - 2 * 3600 * 1000).toISOString()
      await ctx.db.sql([
        { sql: `UPDATE mcp_actions SET undo_expires_at = '${past}' WHERE id = '${rows[0].id}'` },
        { sql: `UPDATE mcp_actions SET undo_expires_at = '${past}', created_at = '${old}' WHERE id = '${rows[1].id}'` },
        // reset the lazy-sweep stamp so the next overview owns the sweep (documented fixture)
        { sql: `UPDATE rate_limits SET updated_at = '${staleStamp}' WHERE key = 'mcp:sweep'` },
      ])
      // trigger: the overview read (the lazy hourly sweep rides it, awaited)
      await webOwner.fetch('/api/mcp-settings/overview')
      const a1 = (await ctx.db.sql([{ sql: `SELECT undo_state, before_json, after_json, summary FROM mcp_actions WHERE id = '${rows[0].id}'` }], { fetchRows: true }))[0]
      if (!a1 || a1.undo_state !== 'expired') problems.push(`expiry fixture not flipped (undo_state=${a1?.undo_state})`)
      else if (a1.before_json !== null || a1.after_json !== null) problems.push('expired row kept its snapshots (prune missed)')
      else if (!a1.summary) problems.push('expired row lost its summary (must keep it for the audit view)')
      const a2 = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM mcp_actions WHERE id = '${rows[1].id}'` }], { fetchRows: true }))[0]
      if (a2.n !== 0) problems.push('the 90-day row survived the sweep')
      // the undo endpoint on the expired row → 410 (retrySafeWrite: expired rows
      // are rejected before any write, same V10 class as N4's user-row undo)
      if (a1) {
        const u = await retrySafeWrite(ctx, webOwner, `/api/mcp-settings/activity/${rows[0].id}/undo`, { method: 'POST', body: {} }, 'expired-row undo (410 before any write)')
        if (u.status !== 410) problems.push(`undo on the expired row → HTTP ${u.status} (expected 410)`)
      }
    }
    ctx.check('N6', 'The sweep prunes the journal: the undo window flips open rows to expired + prunes their snapshots (summary kept); the 90-day clock deletes; the expired row answers 410',
      'fixture-driven expiry + retention, both effects in one sweep',
      problems.length === 0,
      problems.length ? problems.join(' | ') : 'expired: state flipped, JSONs pruned, summary kept, undo → 410; the 92-day-old row deleted (deviation note: app-level time-travel — D1 Time-Travel cannot rewind app tables)')
  }

  // ── N7 — user-vs-agent attribution ─────────────────────────────────────────
  {
    const problems = []
    // (a) the same shape of mutation through the WEB UI → a user row
    const webNote = await webOwner.fetch('/api/notes', { method: 'POST', body: { kind: 'note', title: 'N7 web sticky', content: 'via the web widget' } })
    // (b) through a token → an agent row
    const agentNote = await n3.s.call('create_sticky_note', { title: 'N7 agent sticky', text: 'via the token' })
    // (c) the desktop-attributed web mutation → "You (desktop)"
    const deskNote = await webOwner.fetch('/api/notes', {
      method: 'POST', headers: { 'X-Hibana-Client': 'desktop' },
      body: { kind: 'note', title: 'N7 desktop sticky', content: 'via the desktop app' },
    })
    if (webNote.status !== 201 || !webNote.body.id) problems.push(`web sticky create HTTP ${webNote.status}`)
    if (agentNote.isError || !agentNote.structured.id) problems.push(`agent sticky create: ${agentNote.code}`)
    if (deskNote.status !== 201 || !deskNote.body.id) problems.push(`desktop sticky create HTTP ${deskNote.status}`)
    const q = async (id) => (await ctx.db.sql([{ sql: `SELECT actor_type, actor_label, grant_id, tool, kind, area, undo_state FROM mcp_actions WHERE target_id = '${id}' AND kind = 'create'` }], { fetchRows: true }))[0]
    if (webNote.body.id) {
      const r = await q(webNote.body.id)
      if (!r || r.actor_type !== 'user' || r.actor_label !== 'You (web)') problems.push(`web row wrong: ${JSON.stringify(r)}`)
      else if (r.tool !== 'POST /api/notes' || r.area !== 'sticky' || r.undo_state !== 'not_undoable') problems.push(`web row shape wrong: ${JSON.stringify(r)}`)
    }
    if (!agentNote.isError && agentNote.structured.id) {
      const r = await q(agentNote.structured.id)
      if (!r || r.actor_type !== 'agent' || r.grant_id !== n3.g.id) problems.push(`agent row wrong: ${JSON.stringify(r)}`)
      else if (r.undo_state !== 'open') problems.push(`agent row undo_state=${r.undo_state}`)
    }
    if (deskNote.body.id) {
      const r = await q(deskNote.body.id)
      if (!r || r.actor_label !== 'You (desktop)') problems.push(`desktop row wrong: ${JSON.stringify(r)}`)
    }
    // both visible in the merged timeline with the right badges
    const act = (await webOwner.fetch('/api/mcp-settings/activity?area=sticky&kind=create&limit=50')).body.entries ?? []
    const webEntry = act.find((e) => e.targetId === webNote.body?.id)
    const agentEntry = act.find((e) => e.targetId === agentNote.structured?.id)
    if (!webEntry || webEntry.actorType !== 'user' || webEntry.actorLabel !== 'You (web)') problems.push('the web row missing/misbadged on the timeline')
    if (!agentEntry || agentEntry.actorType !== 'agent' || agentEntry.grantName !== n3.g.name) problems.push('the agent row missing/misbadged on the timeline')
    ctx.check('N7', 'User-vs-agent attribution: the same mutation through the web UI and through a token journals as user/agent rows; the desktop header attributes "You (desktop)"; both badge correctly on the timeline',
      'actor_type/actor_label/grant exact on the wire and in the timeline',
      problems.length === 0,
      problems.length ? problems.join(' | ') : 'web → user "You (web)" (not_undoable); token → agent (open, grant-attributed); X-Hibana-Client: desktop → "You (desktop)"; both on the merged timeline with the right badges')
  }
}

// ── N4's browser pass (the §13 surface: badges, chips, the undo sheet, the 409 flow) ──
//
// Row targeting rides the TOKEN filter with two DEDICATED grants ("E2E N4 conflict …"
// and "E2E N4 clean …") — a grant-filtered timeline shows exactly that grant's rows,
// so the undo target is deterministic (the sticky-create summaries carry no title,
// so text-matching the rows is not possible by design).
async function groupNui(ctx, env, { mkSession, webOwner }) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  const problems = []
  const consoleErrors = []
  const shot = (name) => join(ctx.screenshotDir, `${ctx.runId}-${name}.png`)
  try {
    // I9 (Group I) left the account in FA — the UI pass reads English selectors.
    // (retrySafeWrite: an idempotent value set — a platform-noise 503 on the
    // ui12p3vmp ride left the language stale and would have broken every
    // English selector downstream; setting 'en' twice is always the same state.)
    await retrySafeWrite(ctx, webOwner, '/api/settings', { method: 'PATCH', body: { language_pref: 'en' } }, 'language_pref=en (idempotent set)')
    // the conflict setup: an agent sticky note the owner then edits (T4's 409 path)
    const n4c = await mkSession({
      name: `E2E N4 conflict ${ctx.runId}`,
      verbs: { sticky: { read: true, write: true } }, scope: 'all', approval: 'direct', expiryDays: 90,
    }, 'N4c')
    const conflictNote = await n4c.s.call('create_sticky_note', { title: 'N4 conflict sticky', text: 'agent wrote this' })
    await webOwner.fetch(`/api/notes/${conflictNote.structured.id}`, { method: 'PATCH', body: { title: 'N4 conflict sticky (owner edited)' } })
    // the clean-undo setup: an agent sticky note nobody touches
    const n4k = await mkSession({
      name: `E2E N4 clean ${ctx.runId}`,
      verbs: { sticky: { read: true, write: true } }, scope: 'all', approval: 'direct', expiryDays: 90,
    }, 'N4k')
    const cleanNote = await n4k.s.call('create_sticky_note', { title: 'N4 clean sticky', text: 'agent wrote this too' })

    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
    // the browser's own API failures ride the evidence (a transient 5xx from the
    // dev edge explains any toast the flows below had to dismiss)
    page.on('response', (r) => { if (/\/api\//.test(r.url()) && r.status() >= 400) ctx.log('n4-ui-4xx', { status: r.status(), url: r.url().slice(-70) }) })
    // login through the real form. Console listeners attach AFTER the login — the
    // login page's own pre-cookie /api/auth/me probe 401s by design (the v1
    // harness's tolerated noise; the flows under test here are all post-login).
    await page.goto(`${ctx.baseUrl}/login.html`, { waitUntil: 'domcontentloaded' })
    await page.fill('input[name="login"]', ctx.users.owner.email)
    await page.fill('input[name="password"]', ctx.users.owner.password)
    await page.click('button[type="submit"]')
    await page.waitForURL('**/app**', { timeout: 30_000 })
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      // the browser logs every non-2xx response as a console error — the login
      // probe's 401 and the undo sheet's EXPECTED 409 (the conflict flow under
      // test) are wire-correct, not JS failures; only real errors count.
      if (/Failed to load resource.*\b(401|409)\b/.test(m.text())) return
      consoleErrors.push(m.text())
    })
    page.on('pageerror', (e) => consoleErrors.push(String(e)))
    // open the Activity tab
    await page.goto(`${ctx.baseUrl}/settings.html`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#settings-mcp', { timeout: 30_000 })
    await page.click('[data-settings-tab="mcp"]')
    await page.click('#settings-mcp button:has-text("Activity")')
    const rowCount = async (timeout = 15_000) => {
      const t0 = Date.now()
      let n = 0
      while (Date.now() - t0 < timeout) {
        n = await page.locator('.mcp-act-row').count()
        if (n >= 1) return n
        await page.waitForTimeout(400)
      }
      return n
    }
    // the toast sits DEAD-CENTER over the viewport (the house design) and ERROR
    // toasts PERSIST until dismissed — after a transient API hiccup on a network
    // target it would intercept every click under it. Dismiss any standing toast
    // through its real Dismiss button (falling back to removal) before the clicks.
    const dismissToast = async () => {
      const t = page.locator('#toast:visible')
      if (!(await t.count())) return
      const btn = page.locator('#toast [aria-label="Dismiss"]')
      if (await btn.count()) await btn.click({ timeout: 2_000 }).catch(() => {})
      await page.evaluate(() => document.getElementById('toast')?.remove()).catch(() => {})
    }
    const rows = await rowCount()
    if (rows < 1) problems.push('the timeline rendered no rows')
    await page.screenshot({ path: shot('N4-activity-timeline') })
    // the actor badges render on both sides of the merge
    const agentBadges = await page.locator('.mcp-act-row .mcp-badge.is-agent').count()
    const userBadges = await page.locator('.mcp-act-row .mcp-badge.is-user').count()
    if (!agentBadges) problems.push('no agent badges rendered')
    if (!userBadges) problems.push('no user badges rendered')
    // the who chips filter the list (Agents → only agent rows visible)
    await dismissToast()
    await page.click('.mcp-act-filters .mcp-chip-row .mcp-chip:nth-child(2)') // "Agents"
    let chipOk = false
    {
      const t0 = Date.now()
      while (Date.now() - t0 < 12_000) {
        const u = await page.locator('.mcp-act-row .mcp-badge.is-user:visible').count()
        const a = await page.locator('.mcp-act-row .mcp-badge.is-agent:visible').count()
        if (u === 0 && a > 0) { chipOk = true; break }
        await page.waitForTimeout(350)
      }
    }
    if (!chipOk) problems.push('the Agents chip did not filter out user rows')
    await page.screenshot({ path: shot('N4-agents-chip') })
    // back to Everyone for the undo flows
    await page.click('.mcp-act-filters .mcp-chip-row .mcp-chip:nth-child(1)')
    await rowCount()

    // the CONFLICT flow: filter to the conflict grant's row, undo → 409 → Force restore.
    // A row COUNT is not enough on network targets — the stale previous list still
    // shows one row while the filtered fetch is in flight (the dev ride clicked the
    // STALE row and got "already"). Wait for the row whose agent BADGE names the
    // grant — that is the filtered list actually landing.
    const rowOfGrant = async (name, timeout = 15_000) => {
      const t0 = Date.now()
      while (Date.now() - t0 < timeout) {
        const badge = page.locator('.mcp-act-row:visible .mcp-badge.is-agent').first()
        if (await badge.count()) {
          const txt = ((await badge.textContent().catch(() => '')) ?? '').trim()
          if (txt.includes(name)) return true
        }
        await page.waitForTimeout(350)
      }
      return false
    }
    const tokenSelect = page.locator('.mcp-act-filters select').first()
    // <option> elements are never "visible" in the rendering sense — wait ATTACHED
    await page.locator('option', { hasText: n4c.g.name }).first().waitFor({ state: 'attached', timeout: 12_000 })
    await tokenSelect.selectOption({ label: n4c.g.name })
    const conflictRowOk = await rowOfGrant(n4c.g.name)
    if (!conflictRowOk) problems.push('the token filter did not surface the conflict grant\'s row (badge check)')
    else {
      await dismissToast()
      await page.locator('.mcp-act-row:visible button.mcp-undo-btn').first().click()
      await page.waitForSelector('.mcp-undo-modal', { timeout: 8_000 })
      await page.waitForTimeout(500) // the sheet's x-if subtree settle
      await page.screenshot({ path: shot('N4-undo-sheet') })
      await page.click('.mcp-undo-modal .mcp-modal-foot .btn') // "Restore"
      {
        const t0 = Date.now()
        while (Date.now() - t0 < 12_000) {
          if (await page.locator('.mcp-undo-conflict:visible').count()) break
          await page.waitForTimeout(350)
        }
      }
      if (!(await page.locator('.mcp-undo-conflict:visible').count())) {
        problems.push('the 409 conflict block did not appear')
      } else {
        await page.screenshot({ path: shot('N4-conflict-409') })
        const btnText = (await page.textContent('.mcp-undo-modal .mcp-modal-foot .btn')) ?? ''
        if (!/force/i.test(btnText)) problems.push(`the primary button did not become Force restore ("${btnText.trim()}")`)
        await dismissToast()
        await page.click('.mcp-undo-modal .mcp-modal-foot .btn')
        const t0 = Date.now()
        while (Date.now() - t0 < 12_000) {
          if (await page.locator('.mcp-undo-modal:visible').count() === 0) break
          await page.waitForTimeout(350)
        }
        if (await page.locator('.mcp-undo-modal:visible').count()) problems.push('the force-restore sheet never closed')
      }
      // the force flow really moved the row (the create-undo soft-deletes → trash)
      const cRow = (await ctx.db.sql([{ sql: `SELECT deleted_at FROM quick_notes WHERE id = '${conflictNote.structured.id}'` }], { fetchRows: true }))[0]
      if (!cRow?.deleted_at) problems.push('the force-restored create-undo did not trash the sticky')
    }

    // the CLEAN undo: filter to the clean grant's row, undo → 200 directly
    await page.locator('option', { hasText: n4k.g.name }).first().waitFor({ state: 'attached', timeout: 12_000 })
    await tokenSelect.selectOption({ label: n4k.g.name })
    const cleanRowOk = await rowOfGrant(n4k.g.name)
    if (!cleanRowOk) problems.push('the token filter did not surface the clean grant\'s row (badge check)')
    else {
      await dismissToast()
      await page.locator('.mcp-act-row:visible button.mcp-undo-btn').first().click()
      await page.waitForSelector('.mcp-undo-modal', { timeout: 8_000 })
      await page.waitForTimeout(500)
      await dismissToast()
      await page.click('.mcp-undo-modal .mcp-modal-foot .btn')
      const t0 = Date.now()
      while (Date.now() - t0 < 12_000) {
        if (await page.locator('.mcp-undo-modal:visible').count() === 0) break
        await page.waitForTimeout(350)
      }
      if (await page.locator('.mcp-undo-modal:visible').count()) problems.push('the clean-undo sheet never closed (non-200?)')
      const clRow = (await ctx.db.sql([{ sql: `SELECT deleted_at FROM quick_notes WHERE id = '${cleanNote.structured.id}'` }], { fetchRows: true }))[0]
      if (!clRow?.deleted_at) problems.push('the clean create-undo did not trash the sticky')
    }

    // the You chip: user rows show NO undo button (T7). The stale-list race
    // applies here too — the unfiltered list also carries user badges, so the
    // poll must wait for the AGENT rows to be GONE (the user-only list landed)
    // before counting undo buttons.
    await dismissToast()
    await tokenSelect.selectOption('') // back to All tokens (the empty value)
    await dismissToast()
    await page.click('.mcp-act-filters .mcp-chip-row .mcp-chip:nth-child(3)') // "You"
    {
      const t0 = Date.now()
      let settled = false
      while (Date.now() - t0 < 15_000) {
        const u = await page.locator('.mcp-act-row:visible .mcp-badge.is-user:visible').count()
        const a = await page.locator('.mcp-act-row:visible .mcp-badge.is-agent:visible').count()
        if (u > 0 && a === 0) { settled = true; break }
        await page.waitForTimeout(350)
      }
      if (!settled) problems.push('the You chip never settled to a user-only list')
      else {
        await page.waitForTimeout(800) // let the whole page settle
        const undoBtns = await page.locator('.mcp-act-row button.mcp-undo-btn:visible').count()
        if (undoBtns > 0) problems.push(`user rows carry visible undo buttons (${undoBtns})`)
      }
    }
    await page.screenshot({ path: shot('N4-you-chip') })
    if (consoleErrors.length) problems.push(`console errors: ${consoleErrors.slice(0, 3).join(' | ')}`)
    ctx.log('n4-ui-problems', { problems, consoleErrors: consoleErrors.slice(0, 8) })
    ctx.check('N4-ui', 'The Activity tab in a real browser: badges render, the who chips and the token filter work, the undo sheet round-trips (200), the 409 conflict flow shows what changed + Force restores, user rows carry no undo',
      'timeline + chips + both undo flows clean, zero console errors',
      problems.length === 0,
      problems.length ? problems.join(' | ') : 'rows rendered (agent+user badges); Agents/You chips filter; token filter isolates; conflict → 409 block → Force restore → trashed; clean undo → 200 → trashed; screenshots saved; console clean')
    await page.close()
  } catch (err) {
    ctx.log('n4-ui-crash', { error: String(err?.message ?? err).slice(0, 500), consoleErrors: consoleErrors.slice(0, 8) })
    ctx.fail('N4-ui', 'The Activity tab browser pass', 'badges + chips + undo + conflict flows', `${String(err?.message ?? err).slice(0, 200)}; console: ${consoleErrors.slice(0, 3).join(' | ') || 'none'}`, 'browser run crashed — see evidence')
  } finally {
    await browser.close()
  }
}
