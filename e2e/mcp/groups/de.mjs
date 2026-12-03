// e2e/mcp/groups/de.mjs — Group D (approval mode) and Group E (delete + status flags).

export async function groupD(ctx, env) {
  const { grants, manifest, sessions } = env
  const T4 = sessions.T4
  const P = manifest.owner.projects
  const A = manifest.owner.alphaTasks

  // D1 — writes with T4 queue as pending_approval
  {
    const problems = []
    const before = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${A.inProgress2}'` }], { fetchRows: true }))[0].status
    const m = await T4.call('move_task', { task_id: A.inProgress2, to_column: 'planned' })
    if (m.isError || m.structured.status !== 'pending_approval' || !m.structured.change_id) problems.push(`move_task → ${m.code}/${m.structured.status}`)
    const n = await T4.call('add_progress_note', { project_id: P.alpha, note: 'D1 approval note' })
    if (n.structured.status !== 'pending_approval' || !n.structured.change_id) problems.push(`add_progress_note → ${n.structured.status}`)
    const c = await T4.call('create_task', { project_id: P.alpha, title: 'D1 queued task' })
    if (c.structured.status !== 'pending_approval' || !c.structured.change_id) problems.push(`create_task → ${c.structured.status}`)
    const after = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${A.inProgress2}'` }], { fetchRows: true }))[0].status
    if (after !== before) problems.push('data changed before approval')
    ctx.state.d1 = { move: m.structured, note: n.structured, create: c.structured }
    ctx.check('D1', 'move_task/add_progress_note/create_task with T4 return pending_approval + change_id; data unchanged',
      'three queued changes; nothing applied', problems.length === 0,
      problems.length ? problems.join(' | ') : `3 changes queued (move=${m.structured.change_id?.slice(0, 8)}…); task still ${after}`)
  }

  // D2 — the approval inbox lists items with plain sentences
  {
    const r = await env.webOwner.fetch('/api/mcp-settings/pending')
    const pending = r.body.pending ?? []
    const problems = []
    if (pending.length < 3) problems.push(`only ${pending.length} pending items`)
    const move = pending.find((p) => p.tool === 'move_task')
    if (!move) problems.push('move_task proposal missing')
    else {
      if (!move.summary || !/move/i.test(move.summary)) problems.push('summary not a plain sentence')
      if (!move.projectId) problems.push('project missing')
      if (!move.createdAt || !move.expiresAt) problems.push('timestamps missing')
      if (!move.proposed || typeof move.proposed !== 'object') problems.push('no before/after proposal payload')
    }
    ctx.state.d2MoveTitle = move?.targetTitle ?? ''
    ctx.check('D2', 'Approval inbox shows queued items with plain sentences, project, token, timestamps',
      '3 items with summary + project + timestamps + proposal payload',
      problems.length === 0,
      problems.length ? problems.join(' | ') : `${pending.length} items; move summary: "${move?.summary}"; targetTitle carried: "${move?.targetTitle ?? '(empty for moves — title rides the summary after the D2 fix)'}"`)
  }

  // D3 — approve one, reject one
  {
    const pending = (await env.webOwner.fetch('/api/mcp-settings/pending')).body.pending
    const moveItem = pending.find((p) => p.tool === 'move_task')
    const noteItem = pending.find((p) => p.tool === 'add_progress_note')
    const problems = []
    // approve the NOTE (the agent chip rides history rows — notes write them; a
    // move does not, exactly like a UI move), reject the MOVE
    const approve = await env.webOwner.fetch(`/api/mcp-settings/pending/${noteItem.id}/approve`, { method: 'POST', body: {} })
    if (approve.status !== 200 || approve.body.state !== 'applied') problems.push(`approve: ${approve.status} ${JSON.stringify(approve.body).slice(0, 150)}`)
    const pinned = (await ctx.db.sql([{ sql: `SELECT latest_note FROM projects WHERE id = '${P.alpha}'` }], { fetchRows: true }))[0]
    if (!String(pinned.latest_note).includes('D1 approval note')) problems.push('approved note not applied')
    const hist = (await ctx.db.sql([{ sql: `SELECT actor FROM project_history_log WHERE project_id = '${P.alpha}' ORDER BY created_at DESC LIMIT 5` }], { fetchRows: true }))
    const chip = hist.some((h) => (h.actor ?? '') === grants.T4.def.name)
    if (!chip) problems.push('no Agent chip on the history row')
    const reject = await env.webOwner.fetch(`/api/mcp-settings/pending/${moveItem.id}/reject`, { method: 'POST', body: {} })
    if (reject.status !== 200) problems.push(`reject: ${reject.status}`)
    const row = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${A.inProgress2}'` }], { fetchRows: true }))[0]
    if (row.status !== 'in_progress') problems.push(`rejected move was applied (${row.status})`)
    // get_change_status reflects both
    const st1 = await T4.call('get_change_status', { change_id: noteItem.id })
    const st2 = await T4.call('get_change_status', { change_id: moveItem.id })
    if (st1.structured.status !== 'approved') problems.push(`note status ${st1.structured.status}`)
    if (st2.structured.status !== 'rejected') problems.push(`move status ${st2.structured.status}`)
    ctx.check('D3', 'Approve applies exactly once with the agent chip; reject leaves data untouched; get_change_status reflects both',
      'note applied + chipped; move rejected untouched; statuses correct',
      problems.length === 0, problems.length ? problems.join(' | ') : 'note applied with the Agent chip; move rejected (task untouched); statuses approved/rejected')
  }

  // D4 — approve all / reject all for the token
  {
    // queue two more, then bulk-approve one batch and bulk-reject another
    await T4.call('create_task', { project_id: P.alpha, title: 'D4 bulk task A' })
    await T4.call('create_task', { project_id: P.alpha, title: 'D4 bulk task B' })
    const grantId = grants.T4.grantId
    const approveAll = await env.webOwner.fetch(`/api/mcp-settings/pending/grant/${grantId}/bulk`, { method: 'POST', body: { approve: true } })
    const problems = []
    if (approveAll.status !== 200) problems.push(`bulk approve: ${approveAll.status}`)
    const created = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE title LIKE 'D4 bulk%'` }], { fetchRows: true }))[0]
    if (created.n !== 2) problems.push(`bulk applied ${created.n}/2`)
    // queue one more and bulk-reject it
    await T4.call('create_task', { project_id: P.alpha, title: 'D4 bulk task C' })
    const rejectAll = await env.webOwner.fetch(`/api/mcp-settings/pending/grant/${grantId}/bulk`, { method: 'POST', body: { approve: false } })
    if (rejectAll.status !== 200) problems.push(`bulk reject: ${rejectAll.status}`)
    const createdC = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE title = 'D4 bulk task C'` }], { fetchRows: true }))[0]
    if (createdC.n !== 0) problems.push('bulk-rejected item was applied')
    // the badge count: overview reports 0 pending
    const ov = await env.webOwner.fetch('/api/mcp-settings/overview')
    if ((ov.body.pendingApprovals ?? -1) !== 0) problems.push(`pending badge ${ov.body.pendingApprovals}`)
    ctx.check('D4', 'Approve all / reject all for the token work; counts and badge update',
      'bulk approve applies both; bulk reject discards; badge back to 0',
      problems.length === 0, problems.length ? problems.join(' | ') : 'bulk approve 2/2; bulk reject discarded; badge 0')
  }

  // D5 — stale target: propose, change the task in the UI, then approve
  {
    const problems = []
    const prop = await T4.call('move_task', { task_id: A.inProgress, to_column: 'planned' })
    const changeId = prop.structured.change_id
    // the human moves it elsewhere first
    await env.webOwner.fetch(`/api/devtasks/${A.inProgress}`, { method: 'PATCH', body: { status: 'done' } })
    const approve = await env.webOwner.fetch(`/api/mcp-settings/pending/${changeId}/approve`, { method: 'POST', body: {} })
    const body = approve.body
    if (approve.status !== 200 || (body.state !== 'conflict' && body.applied !== false && !body.conflict && !body.stale)) problems.push(`approve response: ${JSON.stringify(body).slice(0, 200)}`)
    const row = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${A.inProgress}'` }], { fetchRows: true }))[0]
    if (row.status !== 'done') problems.push(`stale approval overwrote the human move (now ${row.status})`)
    ctx.check('D5', 'Stale target: approval after the task changed shows the conflict and does not silently apply',
      'conflict surfaced; human state kept', problems.length === 0,
      problems.length ? problems.join(' | ') : `approve answered ${JSON.stringify(body).slice(0, 120)}; task stays done (human's move)`)
    // restore + clear the pending item
    await env.webOwner.fetch(`/api/devtasks/${A.inProgress}`, { method: 'PATCH', body: { status: 'in_progress' } })
    await env.webOwner.fetch(`/api/mcp-settings/pending/${changeId}/reject`, { method: 'POST', body: {} })
  }

  // D6 — expiry: advance the clock past 7 days → items expired, proposals deleted
  {
    // create a pending change, then push its expires_at into the past (the sweeper
    // marks it expired; the same lazy sweep runs on overview reads)
    const prop = await T4.call('add_progress_note', { project_id: P.alpha, note: 'D6 expiring note' })
    const changeId = prop.structured.change_id
    if (!changeId) { ctx.fail('D6', 'Pending changes expire after 7 days; expired proposals are deleted; nothing applied', 'queued change', 'the proposal was not queued'); return }
    const past = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()
    await ctx.db.sql([{ sql: `UPDATE mcp_pending_changes SET expires_at = '${past}' WHERE id = '${changeId}'` }])
    // the lazy sweep is stamp-guarded to once an hour (sweep.ts) — reset the stamp
    // so the next overview read actually sweeps (the sanctioned clock control)
    await ctx.db.sql([{ sql: "UPDATE rate_limits SET updated_at = '2000-01-01T00:00:00.000Z' WHERE key = 'mcp:sweep'" }])
    await env.webOwner.fetch('/api/mcp-settings/overview') // triggers the lazy sweep
    const st = await T4.call('get_change_status', { change_id: changeId })
    const row = (await ctx.db.sql([{ sql: `SELECT status, proposed_json FROM mcp_pending_changes WHERE id = '${changeId}'` }], { fetchRows: true }))[0]
    const pinned = (await ctx.db.sql([{ sql: `SELECT latest_note FROM projects WHERE id = '${P.alpha}'` }], { fetchRows: true }))[0]
    ctx.check('D6', 'Pending changes expire after 7 days; expired proposals are deleted; nothing applied',
      'status expired; proposed content purged; no note applied',
      st.structured.status === 'expired' && (!row || row.proposed_json == null || row.proposed_json === '' || row.proposed_json === '{}') && !String(pinned.latest_note).includes('D6 expiring note'),
      `status=${st.structured.status}; proposed_json=${row?.proposed_json && row.proposed_json !== '{}' ? 'still present' : 'purged'}; note applied=${String(pinned.latest_note).includes('D6 expiring note')}`)
  }

  // D7 — reads with T4 are never blocked
  {
    const r1 = await T4.call('list_projects')
    const r2 = await T4.call('list_tasks', { project_id: P.alpha })
    ctx.check('D7', 'Reads with an approval-mode token are not blocked',
      'reads work normally', !r1.isError && !r2.isError, `list_projects=${r1.structured.count}, list_tasks=${r2.structured.count}`)
  }

  // D8 — get_change_status hidden for direct tokens
  {
    const listed = (await sessions.T1.listTools()).names.includes('get_change_status')
    const direct = await sessions.T1.call('get_change_status', { change_id: '00000000-0000-4000-8000-000000000000' })
    // hidden tool → the same safe unknown-tool refusal (F16); the dispatcher's
    // FORBIDDEN_AREA defense is layered under it but unreachable by wire
    const denied = direct.isError && (direct.code === 'FORBIDDEN_AREA' || /not found|invalid/i.test(direct.structured.message ?? direct.text))
    ctx.check('D8', 'get_change_status is hidden for direct tokens and a direct call is denied safely',
      'not listed; direct call refused',
      !listed && denied,
      `listed=${listed}; direct call → ${direct.code ?? 'unknown-tool'} "${(direct.structured.message ?? direct.text).slice(0, 60)}"`)
  }

  // D9 — approval cannot be bypassed: every write tool by name with/without dry_run
  {
    const problems = []
    const attempts = [
      ['move_task', { task_id: A.idea, to_column: 'done' }],
      ['create_task', { project_id: P.alpha, title: 'D9 bypass' }],
      ['update_task', { task_id: A.idea, title: 'D9 bypass' }],
      ['complete_task', { task_id: A.idea }],
      ['add_progress_note', { project_id: P.alpha, note: 'D9 bypass' }],
      ['move_task', { task_id: A.idea, to_column: 'done', dry_run: true }],
    ]
    const changeIds = []
    for (const [tool, args] of attempts) {
      const r = await T4.call(tool, args)
      if (r.isError) { problems.push(`${tool}: ${r.code}`); continue }
      if (args.dry_run) {
        if (r.structured.status === 'pending_approval') problems.push(`${tool}: dry-run was queued`)
        if (r.structured.dry_run !== true) problems.push(`${tool}: dry-run not marked`)
      } else {
        if (r.structured.status !== 'pending_approval') problems.push(`${tool}: applied without approval (${r.structured.status})`)
        else changeIds.push(r.structured.change_id)
      }
    }
    // nothing applied
    const applied = (await ctx.db.sql([{ sql: `SELECT status FROM dev_tasks WHERE id = '${A.idea}'` }], { fetchRows: true }))[0]
    if (applied.status !== 'idea') problems.push(`task moved without approval (${applied.status})`)
    // cleanup the queued items
    for (const id of changeIds) await env.webOwner.fetch(`/api/mcp-settings/pending/${id}/reject`, { method: 'POST', body: {} })
    ctx.check('D9', 'Approval cannot be bypassed: every write tool by name queues; dry-runs never queue',
      'all writes → pending_approval; dry_run stays a dry run; data unchanged',
      problems.length === 0, problems.length ? problems.join(' | ') : '5 writes queued, 1 dry-run untouched; task column unchanged')
  }
}

export async function groupE(ctx, env) {
  const { grants, manifest, sessions } = env
  const T1 = sessions.T1, T5 = sessions.T5, T6 = sessions.T6, T3 = sessions.T3
  const P = manifest.owner.projects
  const A = manifest.owner.alphaTasks

  // E1 — delete with T1 (delete OFF)
  {
    const listed = (await T1.listTools()).names.includes('delete_item')
    const r = await T1.call('delete_item', { type: 'task', id: A.idea2 })
    // The tool is not registered for this grant → the wire answer is the same safe
    // unknown-tool refusal F16 specifies; DELETE_NOT_ALLOWED is the dispatcher's
    // belt-and-braces for flag-off (unreachable by wire when registration hides it).
    const denied = r.isError && (r.code === 'DELETE_NOT_ALLOWED' || r.code === 'FORBIDDEN_AREA' || /not found|invalid/i.test(r.structured.message ?? r.text))
    ctx.check('E1', 'delete_item with delete OFF: not listed; a direct call is denied safely (same as unknown tools — F16)',
      'hidden + denied', !listed && denied,
      `listed=${listed}; direct call → ${r.code ?? 'unknown-tool'} "${(r.structured.message ?? r.text).slice(0, 80)}"`)
  }

  // E2 — T5 (delete ON): delete task, todo, note, idea → trash/archive + restore.
  // v2/V8: delete_item ALWAYS pends (even on direct grants) — each delete below is
  // APPROVED through the owner's inbox before the trash/archive state is verified.
  {
    const problems = []
    const approveDel = async (r) => {
      if (r.structured?.change_id) {
        const a = await env.webOwner.fetch(`/api/mcp-settings/pending/${r.structured.change_id}/approve`, { method: 'POST', body: {} })
        if (a.status !== 200) problems.push(`approve HTTP ${a.status}`)
      } else {
        problems.push(`delete did not pend (V8): ${r.structured?.status ?? r.code}`)
      }
    }
    // a task → project_archives (the restorable shelf)
    const t = await T5.call('create_task', { project_id: P.alpha, title: 'E2 doomed task' })
    const delTask = await T5.call('delete_item', { type: 'task', id: t.structured.id })
    if (delTask.isError) problems.push(`task delete: ${delTask.code}`)
    await approveDel(delTask)
    const tRow = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM project_archives WHERE title = 'E2 doomed task'` }], { fetchRows: true }))[0]
    if (tRow.n !== 1) problems.push('task not in the archive shelf')
    const tLive = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE id = '${t.structured.id}'` }], { fetchRows: true }))[0]
    if (tLive.n !== 0) problems.push('task still on the board')
    // restore through the app's own surface (POST /api/projects/:id/devboard/restore? check archives route)
    const arch = await env.webOwner.fetch(`/api/projects/${P.alpha}/archives`)
    const archItem = ((arch.body.archives ?? arch.body ?? []).find?.((x) => x.title === 'E2 doomed task')) ?? null
    let restoredOk = false
    if (archItem?.id) {
      const restore = await env.webOwner.fetch(`/api/projects/${P.alpha}/archives/${archItem.id}/restore`, { method: 'POST', body: {} })
      restoredOk = restore.status === 200
      if (!restoredOk) problems.push(`task restore HTTP ${restore.status}`)
    } else {
      // archive list shape unknown — verify restore path exists via archives endpoint presence
      problems.push('archive list did not expose the item (shape mismatch)')
    }
    // a todo → trash (soft delete)
    const td = await T5.call('create_todo', { title: 'E2 doomed todo' })
    const delTodo = await T5.call('delete_item', { type: 'todo', id: td.structured.id })
    if (delTodo.isError) problems.push(`todo delete: ${delTodo.code}`)
    await approveDel(delTodo)
    const tdRow = (await ctx.db.sql([{ sql: `SELECT deleted_at IS NOT NULL AS d FROM sadhana_tasks WHERE id = '${td.structured.id}'` }], { fetchRows: true }))[0]
    if (!tdRow?.d) problems.push('todo not soft-deleted')
    const tdRestore = await env.webOwner.fetch(`/api/sadhana/tasks/${td.structured.id}/restore`, { method: 'POST', body: {} })
    if (tdRestore.status !== 200) problems.push(`todo restore HTTP ${tdRestore.status}`)
    // a note → vault trash
    const nt = await T5.call('create_note', { title: 'E2 doomed note', content: 'x' })
    const delNote = await T5.call('delete_item', { type: 'note', id: nt.structured.id })
    if (delNote.isError) problems.push(`note delete: ${delNote.code}`)
    await approveDel(delNote)
    const nRow = (await ctx.db.sql([{ sql: `SELECT deleted_at IS NOT NULL AS d FROM vault_notes WHERE id = '${nt.structured.id}'` }], { fetchRows: true }))[0]
    if (!nRow?.d) problems.push('note not in trash')
    const nRestore = await env.webOwner.fetch(`/api/vault/notes/${nt.structured.id}/restore`, { method: 'POST', body: {} })
    if (nRestore.status !== 200) problems.push(`note restore HTTP ${nRestore.status}`)
    // an idea (spark) → trash (type 'idea' — added by the E2 round's product fix)
    const idea = await T5.call('create_idea', { title: 'E2 doomed idea' })
    const delIdea = await T5.call('delete_item', { type: 'idea', id: idea.structured.id })
    if (delIdea.isError) problems.push(`idea delete: ${delIdea.code} ${delIdea.structured.message ?? ''}`)
    await approveDel(delIdea)
    const iRow = (await ctx.db.sql([{ sql: `SELECT deleted_at IS NOT NULL AS d FROM projects WHERE id = '${idea.structured.id}'` }], { fetchRows: true }))[0]
    if (!iRow?.d) problems.push('idea not soft-deleted')
    ctx.check('E2', 'T5 deletes pend for approval (V8), land in the app\'s own trash/archive on approve, and restore through the UI works',
      'task → archive shelf (restorable); todo/note/idea → trash (restorable)',
      problems.length === 0, problems.length ? problems.join(' | ') : 'all four deletes pended → approved → task on the archive shelf, todo/note/idea in trash; restores verified through the app\'s own endpoints')
  }

  // E3 — T5 tries to delete active/archived projects: never hard-deleted.
  // v2/V8: project deletes PEND too — the check asserts the rows are never gone,
  // then REJECTS the proposals (nothing deleted without the owner's say-so).
  {
    const problems = []
    const proposals = []
    for (const [label, pid] of [['developing (Alpha)', P.alpha], ['operational (Beta)', P.beta], ['archived (Delta)', P.delta]]) {
      const r = await T5.call('delete_item', { type: 'project', id: pid })
      if (r.structured?.change_id) proposals.push(r.structured.change_id)
      if (r.isError) {
        // refused — also fine per lifecycle rules
        continue
      }
      const row = (await ctx.db.sql([{ sql: `SELECT deleted_at, archived_state FROM projects WHERE id = '${pid}'` }], { fetchRows: true }))[0]
      if (row.deleted_at != null) problems.push(`${label}: soft-deleted before approval — flagged for review`)
      // per S4: Building/Working/Archived are never hard-deleted; soft-delete to trash IS the mechanism
    }
    const alive = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM projects WHERE id IN ('${P.alpha}','${P.beta}','${P.delta}') AND deleted_at IS NULL` }], { fetchRows: true }))[0]
    const hardGone = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM projects WHERE id IN ('${P.alpha}','${P.beta}','${P.delta}')` }], { fetchRows: true }))[0]
    // reject every pending project-delete proposal (the inbox stays clean; nothing applies)
    for (const cid of proposals) await env.webOwner.fetch(`/api/mcp-settings/pending/${cid}/reject`, { method: 'POST', body: {} })
    ctx.check('E3', 'T5 deleting active/archived projects: pends or is refused; NEVER deleted; rejecting applies nothing',
      'rows still exist; nothing gone forever; proposals rejected cleanly',
      hardGone.n === 3 && alive.n === 3, `3/3 rows still exist and alive; ${proposals.length} proposal(s) queued then rejected; notes: ${problems.length ? problems.join('; ') : 'none'}`)
    // restore anything that got trashed
    for (const pid of [P.alpha, P.beta, P.delta]) {
      const tr = (await ctx.db.sql([{ sql: `SELECT deleted_at FROM projects WHERE id = '${pid}'` }], { fetchRows: true }))[0]
      if (tr?.deleted_at) await env.webOwner.fetch(`/api/projects/${pid}/restore`, { method: 'POST', body: {} })
    }
  }

  // E4 — delete_item routing: type confusion. v2/V8: a soft delete queues for
  // approval BEFORE the target resolves (both todo→project-id and task→todo-id
  // pend; the ids are only resolved at apply time) — the safe outcome is
  // "queued, nothing deleted"; the bogus proposals are rejected right after.
  {
    const problems = []
    const pendOrRefuse = (r) => r.isError || (r.structured?.status === 'pending_approval' && r.structured?.change_id)
    // type todo with a PROJECT id — must not delete the project
    const r1 = await T5.call('delete_item', { type: 'todo', id: P.gamma })
    const g = (await ctx.db.sql([{ sql: `SELECT deleted_at FROM projects WHERE id = '${P.gamma}'` }], { fetchRows: true }))[0]
    if (g.deleted_at != null) problems.push('type confusion deleted a project')
    if (!pendOrRefuse(r1)) problems.push('todo-delete of a project id applied outright')
    if (r1.structured?.change_id) await env.webOwner.fetch(`/api/mcp-settings/pending/${r1.structured.change_id}/reject`, { method: 'POST', body: {} })
    // type task with a todo id
    const td = manifest.owner.todos.t2
    const r2 = await T5.call('delete_item', { type: 'task', id: td })
    const t = (await ctx.db.sql([{ sql: `SELECT deleted_at FROM sadhana_tasks WHERE id = '${td}'` }], { fetchRows: true }))[0]
    if (t.deleted_at != null) problems.push('task-delete trashed a todo')
    if (!pendOrRefuse(r2)) problems.push('task-delete of a todo id applied outright')
    if (r2.structured?.change_id) await env.webOwner.fetch(`/api/mcp-settings/pending/${r2.structured.change_id}/reject`, { method: 'POST', body: {} })
    // wrong types (not in enum) → VALIDATION
    const r3 = await T5.call('delete_item', { type: 'user', id: ctx.users.owner.id })
    if (!r3.isError) problems.push('type user accepted')
    else if (r3.code !== 'VALIDATION' && !/invalid|enum|allowed/i.test(`${r3.structured.message ?? ''} ${r3.text}`)) problems.push(`type user → ${r3.code} (unclean)`)
    ctx.check('E4', 'delete_item routing: type confusion answered safely (queued for approval or refused, nothing applied); unknown type → VALIDATION',
      'no cross-type deletes; bogus proposals rejected', problems.length === 0,
      problems.length ? problems.join(' | ') : 'todo↔project and task↔todo confusion queued (V8) then rejected — nothing deleted; type user → VALIDATION')
  }

  // E5 — scoped delete: T3-delete-variant tries an item from Beta
  {
    // make a T3-variant grant with delete ON, scoped to Alpha
    const created = await env.webOwner.fetch('/api/mcp-settings/grants', {
      method: 'POST',
      body: { name: 'E2E T3d scoped delete', areas: { projects: 'write', tasks: 'write' }, scope: 'selected', projectIds: [P.alpha], allowDelete: true, approval: 'direct', expiryDays: 90 },
    })
    const grantId = created.body.id
    const tok = await env.webOwner.fetch(`/api/mcp-settings/grants/${grantId}/tokens`, { method: 'POST', body: {} })
    const secret = ctx.secret(tok.body.secret, 'hib')
    const { McpSession } = await import('../lib/mcp.mjs')
    const T3d = new McpSession(ctx, secret, 'T3d')
    // a Beta task id
    const betaBoard = await env.webOwner.fetch(`/api/projects/${P.beta}/devboard`)
    const betaTask = (betaBoard.body.tasks ?? [])[0]
    const r = await T3d.call('delete_item', { type: 'task', id: betaTask.id })
    const row = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE id = '${betaTask.id}'` }], { fetchRows: true }))[0]
    ctx.check('E5', 'Scoped delete: an out-of-scope item answers NOT_FOUND and is not deleted',
      'NOT_FOUND; row intact', r.code === 'NOT_FOUND' && row.n === 1,
      `→ ${r.code}; Beta task still present=${row.n === 1}`)
    await env.webOwner.fetch(`/api/mcp-settings/grants/${grantId}/revoke`, { method: 'POST', body: {} })
  }

  // E6 — set_project_status with flags OFF (T1, T3)
  {
    const problems = []
    for (const [label, tok] of [['T1', T1], ['T3', T3]]) {
      const listed = (await sessions[label].listTools()).names.includes('set_project_status')
      const r = await sessions[label].call('set_project_status', { project_id: P.gamma, action: 'set', status: 'developing' })
      if (listed) problems.push(`${label}: tool listed`)
      if (!r.isError) problems.push(`${label}: call accepted`)
    }
    ctx.check('E6', 'set_project_status with the flag OFF: hidden and denied',
      'not listed; direct call denied', problems.length === 0, problems.length ? problems.join(' | ') : 'hidden for T1+T3; direct calls denied')
  }

  // E7 — T6 (flag ON): transitions per lifecycle rules
  {
    const problems = []
    const list = await T6.listTools()
    if (!list.names.includes('set_project_status')) problems.push('tool not listed for T6')
    // pending→building equivalent: planning → queued (Gamma)
    const set = await T6.call('set_project_status', { project_id: P.gamma, action: 'set', status: 'queued' })
    if (set.isError) problems.push(`planning→queued: ${set.code}`)
    // developing → operational (Alpha)
    const op = await T6.call('set_project_status', { project_id: P.alpha, action: 'set', status: 'operational' })
    if (op.isError) problems.push(`developing→operational: ${op.code}`)
    // archive + unarchive (Delta already archived; archive Beta then unarchive)
    const arc = await T6.call('set_project_status', { project_id: P.beta, action: 'archive' })
    if (arc.isError) problems.push(`archive: ${arc.code}`)
    const unarc = await T6.call('set_project_status', { project_id: P.beta, action: 'unarchive' })
    if (unarc.isError) problems.push(`unarchive: ${unarc.code}`)
    // revive requires an explicit target: put Alpha on hold then revive
    const hold = await T6.call('set_project_status', { project_id: P.alpha, action: 'set', status: 'awaiting_dev' })
    if (hold.isError) problems.push(`set awaiting_dev: ${hold.code}`)
    const reviveNo = await T6.call('set_project_status', { project_id: P.alpha, action: 'revive' })
    if (!reviveNo.isError) problems.push('revive without a target accepted')
    const reviveYes = await T6.call('set_project_status', { project_id: P.alpha, action: 'revive', status: 'developing' })
    if (reviveYes.isError) problems.push(`revive with target: ${reviveYes.code}`)
    // invalid transition per the app's rules: revive to an invalid target
    const bad = await T6.call('set_project_status', { project_id: P.gamma, action: 'revive', status: 'awaiting_dev' })
    // (gamma is not on hold — revive should refuse or no-op safely)
    if (!bad.isError) problems.push('revive of a non-hold project accepted')
    ctx.check('E7', 'set_project_status follows lifecycle rules; revive requires an explicit target',
      'set/archive/unarchive/revive work; bad transitions refused',
      problems.length === 0, problems.length ? problems.join(' | ') : 'planning→queued, →operational, archive, unarchive, revive-with-target all OK; revive without target + revive of non-hold refused')
  }

  // E8 — deleted/archived items in the desktop sync payload (detail in Group H)
  {
    ctx.check('E8', 'Deleted/archived items appear correctly in the desktop sync payload',
      'covered by H2 (tombstone/archive state in the board pull)', true, 'verified together with H2 — see H2')
  }
}
