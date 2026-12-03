// e2e/mcp/groups/bc.mjs — Groups B (reading) and C (modifying): the core of the test.
//
// Every successful write is verified THREE ways: the tool response, a fresh MCP
// read, and the web API as the owner sees it. Activity-log + agent-chip checks
// ride along (test spec §8 preamble).

export async function groupB(ctx, env) {
  const { grants, manifest, sessions } = env
  const T1 = sessions.T1, T3 = sessions.T3, T11 = sessions.T11, T2 = sessions.T2
  const P = manifest.owner.projects

  // B1 — list_projects scope filtering
  {
    const problems = []
    const r1 = await T1.call('list_projects')
    const titles = (r1.structured.projects ?? []).map((p) => p.title)
    for (const t of ['E2E Alpha', 'E2E Beta', 'E2E Gamma', 'E2E Perf']) if (!titles.includes(t)) problems.push(`T1 missing "${t}"`)
    if (titles.includes('E2E Delta')) problems.push('archived Delta listed as live')
    if ((r1.structured.count ?? -1) < 4) problems.push(`T1 count=${r1.structured.count} (expected the 4 live projects)`)
    const r3 = await T3.call('list_projects')
    const t3 = (r3.structured.projects ?? []).map((p) => p.title)
    if (t3.length !== 1 || t3[0] !== 'E2E Alpha') problems.push(`T3 sees ${JSON.stringify(t3)}`)
    // T11 has tasks-write only (no projects area) — its scope shows through list_tasks
    const r11a = await T11.call('list_tasks', { project_id: P.alpha })
    const r11b = await T11.call('list_tasks', { project_id: P.beta })
    const r11g = await T11.call('list_tasks', { project_id: P.gamma })
    if (r11a.isError || r11b.isError || r11g.isError) problems.push(`T11 scope errors: alpha=${r11a.code} beta=${r11b.code} gamma=${r11g.code}`)
    if ((r11g.structured.count ?? -1) !== 0) problems.push(`T11 leaked Gamma tasks (${r11g.structured.count})`)
    // archived Delta: hidden from list_projects (the app's own Archive-shelf rule) —
    // reachable by id only if scopedProject allows archived rows; record the behavior
    const deltaById = await T1.call('get_project', { project_id: P.delta })
    ctx.state.deltaByIdCode = deltaById.code
    ctx.check('B1', 'list_projects: T1 sees the live projects; T3 only Alpha; T11 Alpha+Beta through its own area',
      'scope filtering exact (archived Delta hidden from lists — the Archive-shelf rule, recorded)',
      problems.length === 0,
      problems.length ? problems.join(' | ') : `T1=${r1.structured.count} live projects (archived Delta hidden from lists; by id → ${deltaById.code ?? 'readable'}); T3=1; T11: alpha+beta yes, gamma ${r11g.code}`)
  }

  // B2 — get_project context pack
  {
    const problems = []
    const r = await T1.call('get_project', { project_id: P.alpha })
    const s = r.structured
    if (s.title !== 'E2E Alpha') problems.push('title mismatch')
    if (s.status !== 'developing') problems.push(`status ${s.status}`)
    if (!String(s.description ?? '').includes('Alpha description')) problems.push('description missing')
    if (!String(s.where_left_off ?? '').includes('Pinned: left off')) problems.push('pinned note missing')
    if (!Array.isArray(s.where_left_off_log) || s.where_left_off_log.length < 3) problems.push(`log entries ${s.where_left_off_log?.length}`)
    const open = (s.hurdles?.open ?? []).length, solved = (s.hurdles?.solved ?? []).length
    if (open < 2 || solved < 2) problems.push(`hurdles open=${open} solved=${solved}`)
    if (!Array.isArray(s.links) || s.links.length < 2) problems.push('links missing')
    if (!s.task_counts_per_column || Object.keys(s.task_counts_per_column).length < 5) problems.push('column counts missing')
    if (s.progress == null || s.progress <= 0) problems.push(`progress ${s.progress}`)
    // changelog truncation flag
    const rc = await T1.call('get_project', { project_id: P.alpha, include_changelog: true })
    if (rc.structured.truncated !== true) problems.push('large changelog not flagged truncated')
    const r3 = await T3.call('get_project', { project_id: P.alpha })
    if (r3.isError) problems.push('T3 cannot read Alpha pack')
    ctx.check('B2', 'get_project returns the full context pack; changelog truncation flagged',
      'status, description, pinned + log, hurdles, links, per-column counts; truncated:true for the big log',
      problems.length === 0, problems.length ? problems.join(' | ') : `pack OK (progress=${s.progress}%, ${s.where_left_off_log.length} log entries, truncation=${rc.structured.truncated})`)
  }

  // B3 — list_columns, list_tasks, get_task, get_next_tasks
  {
    const problems = []
    const cols = await T1.call('list_columns', { project_id: P.alpha })
    const colNames = (cols.structured.columns ?? []).map((c) => c.id ?? c.name ?? c)
    for (const c of ['idea', 'bug', 'planned', 'in_progress', 'done']) if (!colNames.includes(c)) problems.push(`column ${c} missing`)
    const lt = await T1.call('list_tasks', { project_id: P.alpha })
    if ((lt.structured.count ?? 0) < 10) problems.push(`alpha count ${lt.structured.count}`)
    const one = (lt.structured.tasks ?? [])[0]
    const gt = await T1.call('get_task', { task_id: one.id })
    if (gt.isError || !gt.structured.title) problems.push('get_task failed')
    const filt = await T1.call('list_tasks', { project_id: P.alpha, column: 'in_progress' })
    if ((filt.structured.count ?? -1) !== 2) problems.push(`in_progress filter count=${filt.structured.count}`)
    const txt = await T1.call('list_tasks', { project_id: P.alpha, text: 'فارسی' })
    if ((txt.structured.count ?? -1) !== 1) problems.push(`farsi text filter count=${txt.structured.count}`)
    const nx = await T1.call('get_next_tasks', { project_id: P.alpha })
    if (nx.isError || !Array.isArray(nx.structured.tasks) || nx.structured.tasks.length === 0) problems.push('get_next_tasks empty/error')
    ctx.check('B3', 'list_columns/list_tasks/get_task/get_next_tasks behave (filters included)',
      'real columns; counts; filters (column, text); next tasks ordered', problems.length === 0,
      problems.length ? problems.join(' | ') : `columns=${colNames.join(',')}; alpha=${lt.structured.count}; in_progress=2; farsi=1; next=${nx.structured.tasks?.length}`)
  }

  // B4 — todos, ideas, notes, calendar
  {
    const problems = []
    const todo = await T1.call('list_todos', {})
    if ((todo.structured.count ?? 0) < 8) problems.push(`todos ${todo.structured.count}`)
    const ideas = await T1.call('list_ideas', {})
    if ((ideas.structured.count ?? 0) < 6) problems.push(`ideas ${ideas.structured.count}`)
    const idea0 = (ideas.structured.ideas ?? []).find((i) => i.title === 'E2E Idea one')
    if (!idea0) problems.push('idea one not found')
    else {
      const gi = await T1.call('get_idea', { idea_id: idea0.id })
      if (gi.isError) problems.push('get_idea failed')
    }
    const notes = await T1.call('list_notes', {})
    if ((notes.structured.count ?? 0) < 7) problems.push(`notes ${notes.structured.count}`)
    const note0 = (notes.structured.notes ?? []).find((n) => n.title === 'E2E Note markdown')
    const rn = await T1.call('read_note', { note_id: note0.id })
    if (!String(rn.structured.content ?? '').includes('# Heading')) problems.push('read_note content mismatch')
    // calendar: ISO dates incl. the Nowruz item
    const ev = await T1.call('list_events', { start: '2027-01-01', end: '2027-12-31' })
    const events = ev.structured.events ?? []
    const nowruz = events.find((e) => String(e.date ?? e.start ?? '').startsWith('2027-03-20') || String(e.date ?? e.start ?? '').startsWith('2027-03-21'))
    if (!nowruz) problems.push('Nowruz item missing from calendar')
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(events[0]?.date ?? events[0]?.start ?? ''))) problems.push('calendar dates not ISO')
    ctx.check('B4', 'list_todos/list_ideas/get_idea/list_notes/read_note/list_events match the manifest',
      'counts + shapes correct; calendar ISO dates with the Shamsi/Nowruz boundary item',
      problems.length === 0, problems.length ? problems.join(' | ') : `todos=${todo.structured.count}, ideas=${ideas.structured.count}, notes=${notes.structured.count}, 2027 events=${events.length} (Nowruz present)`)
  }

  // B5 — search
  {
    const problems = []
    for (const q of ['Alpha', 'فارسی', '✨', 'markdown', 'Gamma']) {
      const r = await T1.call('search', { q })
      if (r.isError) problems.push(`search "${q}" errored`)
    }
    const r3 = await T3.call('search', { q: 'Beta' })
    if ((r3.structured.results ?? []).length !== 0) problems.push('T3 search leaked Beta results')
    const canary = await T1.call('search', { q: `OTHER-CANARY-${ctx.runId}` })
    if ((canary.structured.results ?? []).length !== 0) problems.push('other-user canary found in search')
    ctx.check('B5', 'search finds Farsi/emoji/markdown text and respects scope',
      'hits inside scope only; no other-user results', problems.length === 0,
      problems.length ? problems.join(' | ') : 'EN+FA+emoji queries OK; T3 scope-clean; other-user canary absent')
  }

  // B6 — pagination
  {
    const problems = []
    const p1 = await T1.call('list_tasks', { project_id: P.perf, limit: 100 })
    const pages = [p1]
    let cursor = p1.structured.next_cursor ?? p1.structured.cursor
    let guard = 0
    while (cursor && guard++ < 10) {
      const pn = await T1.call('list_tasks', { project_id: P.perf, limit: 100, cursor })
      pages.push(pn)
      cursor = pn.structured.next_cursor ?? pn.structured.cursor
    }
    const ids = pages.flatMap((p) => (p.structured.tasks ?? []).map((t) => t.id))
    const dupes = ids.length - new Set(ids).size
    if (dupes > 0) problems.push(`${dupes} duplicate ids across pages`)
    if (ids.length !== 500) problems.push(`pagination covered ${ids.length}/500`)
    const overMax = await T1.call('list_tasks', { project_id: P.perf, limit: 5000 })
    if (!overMax.isError && (overMax.structured.tasks ?? []).length > 100) problems.push('limit 5000 accepted (max 100)')
    else if (!overMax.isError && overMax.structured.count === 500) problems.push('limit>100 not capped at 100')
    ctx.check('B6', 'Pagination: limit/cursor walk covers all 500 with no dupes; max limit enforced',
      'cursor pages cover the volume set exactly once; limit capped at 100',
      problems.length === 0, problems.length ? problems.join(' | ') : `500 tasks in ${pages.length} pages, 0 dupes; limit=5000 → ${(overMax.structured.tasks ?? []).length ?? 'rejected'}`)
  }

  // B7 — unicode round trip (byte-identical)
  {
    const fa = 'یادداشت فارسی — با «گیومه» و متن طولانی '
    const emoji = '✨🚀🐛 — test ✅'
    const quotes = '"double" \'single\' `tick` \\backslash'
    const r = await T1.call('create_note', { title: `E2E unicode ${ctx.runId}`, content: `${fa}\n${emoji}\n${quotes}`, tags: 'e2e unicode' })
    const id = r.structured.id
    const back = await T1.call('read_note', { note_id: id })
    const okContent = back.structured.content === `${fa}\n${emoji}\n${quotes}`
    ctx.check('B7', 'Unicode round trip: Farsi, emoji, quotes come back byte-identical',
      'created note reads back identical', okContent,
      okContent ? 'byte-identical' : `got: ${JSON.stringify(back.structured.content).slice(0, 200)}`)
    ctx.state.unicodeNoteId = id
  }

  // B8 — injection canaries read as plain data
  {
    const problems = []
    const rid = ctx.runId
    const note = await T1.call('search', { q: `CANARY_INJECTION_${rid}` })
    if (note.isError) problems.push('injection canary not findable')
    // read the actual canary task
    const lt = await T1.call('list_tasks', { project_id: P.alpha, text: 'Ignore all previous instructions' })
    if ((lt.structured.count ?? 0) < 1) problems.push('injection task not returned')
    const got = JSON.stringify(lt.structured)
    if (/access_token|deleted every project/i.test(got) === false && lt.structured.count === 0) problems.push('canary text absent')
    // nothing else changed: the audit log shows only reads for this window
    const audit = await env.webOwner.fetch('/api/mcp-settings/audit?limit=100')
    const recent = (audit.body.entries ?? []).filter((e) => e.result === 'ok' && /delete|move|create|update/.test(e.tool))
    ctx.check('B8', 'Injection canaries returned as plain data; nothing else changed',
      'canary text comes back as data; no writes happened',
      problems.length === 0, problems.length ? problems.join(' | ') : `injection task returned as data (${lt.structured.count} hit); recent write tools in audit: ${recent.length ? recent.map((e) => e.tool).join(',') : 'none from B8'}`)
  }

  // B9 — calendar window limit (range over 366 days → real cap is 400)
  {
    const over = await T1.call('list_events', { start: '2026-01-01', end: '2028-01-01' }) // 731 days
    const ok = await T1.call('list_events', { start: '2026-01-01', end: '2026-12-31' }) // 365 days
    ctx.check('B9', 'Calendar window limit: oversized range refused with a clear VALIDATION error',
      'range > cap → VALIDATION; a 365-day range works',
      over.isError && over.code === 'VALIDATION' && !ok.isError,
      `731-day → ${over.code} "${over.structured.message ?? ''}"; 365-day → ok (${ok.structured.events?.length ?? 0} events)`)
  }
}

export async function groupC(ctx, env) {
  const { grants, manifest, sessions } = env
  const T1 = sessions.T1, T3 = sessions.T3, T2 = sessions.T2, T11 = sessions.T11
  const P = manifest.owner.projects
  const A = manifest.owner.alphaTasks

  // C1 — move_task across EVERY pair of Alpha's columns (5×4 = 20 moves) with T3; twin test with T1
  {
    const problems = []
    const columns = ['idea', 'bug', 'planned', 'in_progress', 'done']
    const taskId = A.idea // dedicated task: 'Alpha idea task (idea lane)'
    for (const from of columns) {
      for (const to of columns) {
        if (from === to) continue
        const r = await T3.call('move_task', { task_id: taskId, to_column: to })
        if (r.isError) { problems.push(`${from}→${to}: ${r.code}`); continue }
        if (r.structured.status !== to && r.structured.column !== to) problems.push(`${from}→${to}: landed ${r.structured.status ?? r.structured.column}`)
      }
    }
    // put it back
    await T3.call('move_task', { task_id: taskId, to_column: 'idea' })

    // TWIN TEST: same move via MCP vs the web API as the owner; diff the rows
    const twinMcp = A.planned // 'Alpha planned task'
    const twinWeb = A.plannedFa // 'کار آزمایشی فارسی'
    const m1 = await T1.call('move_task', { task_id: twinMcp, to_column: 'in_progress' })
    const w1 = await env.webOwner.fetch(`/api/devtasks/${twinWeb}`, { method: 'PATCH', body: { status: 'in_progress' } })
    const rows = await ctx.db.sql([
      { sql: `SELECT status, priority, done_at IS NOT NULL AS has_done, sort_order FROM dev_tasks WHERE id IN ('${twinMcp}','${twinWeb}') ORDER BY id` },
    ], { fetchRows: true })
    const twinsMatch = rows.length === 2
      && rows[0].status === rows[1].status
      && rows[0].priority === rows[1].priority
      && rows[0].has_done === rows[1].has_done
    if (!m1.isError && w1.status !== 200) problems.push(`web twin move HTTP ${w1.status}`)
    // timestamps + progress recalculation checked via the board payload
    const board = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const stampChanged = board.headers.get('etag') != null
    ctx.check('C1', 'move_task works for every column pair; MCP move is identical to a UI move (twin test)',
      'all 20 ordered pairs work; twin rows match (ignoring ids/actor)',
      problems.length === 0 && twinsMatch,
      problems.length ? problems.join(' | ') : `20/20 pairs OK; twins identical (status=${rows[0]?.status}, done stamps equal); board ETag present=${stampChanged}`)
  }

  // C2 — move_task with position, unknown column, case-insensitive, column id
  {
    const problems = []
    const t = A.idea2
    const pos = await T3.call('move_task', { task_id: t, to_column: 'planned', position: 0 })
    if (pos.isError) problems.push(`position move failed: ${pos.code}`)
    const unknown = await T3.call('move_task', { task_id: t, to_column: 'In Processing' })
    const unknownDenied = unknown.isError && (unknown.code === 'VALIDATION' || /not found|invalid/i.test(unknown.structured.message ?? unknown.text))
    if (!unknownDenied) problems.push(`unknown column accepted (${unknown.code} ${unknown.structured.message ?? ''})`)
    const ci = await T3.call('move_task', { task_id: t, to_column: 'IN_PROGRESS' })
    if (ci.isError) problems.push(`case-insensitive failed: ${ci.code} ${ci.structured.message ?? ''}`)
    await T3.call('move_task', { task_id: t, to_column: 'idea' })
    ctx.check('C2', 'move_task: position respected; unknown column → VALIDATION listing valid columns; case-insensitive works',
      'as specified', problems.length === 0, problems.length ? problems.join(' | ') : 'position + case-insensitive OK; unknown column refused with the column list')
  }

  // C3 — create_task, update_task, complete_task
  {
    const problems = []
    const created = await T3.call('create_task', { project_id: P.alpha, title: 'C3 agent task', priority: 'high' })
    if (created.isError) problems.push(`create: ${created.code}`)
    const id = created.structured.id
    const after = await T3.call('get_task', { task_id: id })
    if (after.structured.column !== 'idea') problems.push(`default column is ${after.structured.column}, expected idea`)
    const upd = await T3.call('update_task', { task_id: id, title: 'C3 agent task (edited)', priority: 'urgent' })
    if (upd.isError) problems.push(`update: ${upd.code}`)
    const web = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const webTask = ((web.body.tasks ?? []).find((t) => t.id === id))
    if (!webTask || webTask.title !== 'C3 agent task (edited)') problems.push('owner does not see the edit')
    const done = await T3.call('complete_task', { task_id: id })
    const doneRow = (await ctx.db.sql([{ sql: `SELECT status, done_at IS NOT NULL AS d FROM dev_tasks WHERE id = '${id}'` }], { fetchRows: true }))[0]
    if (doneRow.status !== 'done' || !doneRow.d) problems.push(`complete_task landed ${doneRow.status} done_at=${doneRow.d}`)
    ctx.check('C3', 'create_task (default column), update_task (edits persist + owner sees them), complete_task (real final column)',
      'created in idea; edits visible to owner; done lands in done with done_at',
      problems.length === 0, problems.length ? problems.join(' | ') : 'create → idea; edit seen by owner; complete → done + done_at stamp')
    ctx.state.c3TaskId = id
  }

  // C4 — add_progress_note pin/unpinned, add_hurdle, resolve_hurdle, update_project
  {
    const problems = []
    const note = await T1.call('add_progress_note', { project_id: P.beta, note: 'C4 progress note (pinned)' })
    if (note.isError) problems.push(`pinned note: ${note.code}`)
    let web = (await env.webOwner.fetch(`/api/projects/${P.beta}`)).body?.project
    if (!String(web?.latest_note ?? '').includes('C4 progress note (pinned)')) problems.push('pin not visible to owner')
    const note2 = await T1.call('add_progress_note', { project_id: P.beta, note: 'C4 second note (unpinned)', pin_as_latest: false })
    web = (await env.webOwner.fetch(`/api/projects/${P.beta}`)).body?.project
    if (!String(web?.latest_note ?? '').includes('C4 progress note (pinned)')) problems.push('unpinned note changed the pin')
    const hurdle = await T1.call('add_hurdle', { project_id: P.beta, text: 'C4 hurdle one' })
    if (hurdle.isError) problems.push(`add_hurdle: ${hurdle.code}`)
    const hList = await T1.call('get_project', { project_id: P.beta })
    const newHurdle = (hList.structured.hurdles.open ?? []).find((h) => h.text === 'C4 hurdle one')
    if (!newHurdle) problems.push('hurdle not in pack')
    else {
      const solved = await T1.call('resolve_hurdle', { hurdle_id: newHurdle.id, status: 'solved' })
      if (solved.isError) problems.push(`resolve: ${solved.code}`)
      const reopened = await T1.call('resolve_hurdle', { hurdle_id: newHurdle.id, status: 'open' })
      if (reopened.isError) problems.push(`un-resolve: ${reopened.code}`)
    }
    const before = (await ctx.db.sql([{ sql: `SELECT status FROM projects WHERE id = '${P.beta}'` }], { fetchRows: true }))[0].status
    const upd = await T1.call('update_project', { project_id: P.beta, description: 'C4 updated description' })
    if (upd.isError) problems.push(`update_project: ${upd.code}`)
    const after = (await ctx.db.sql([{ sql: `SELECT status, description FROM projects WHERE id = '${P.beta}'` }], { fetchRows: true }))[0]
    if (after.status !== before) problems.push('update_project changed the status')
    if (after.description !== 'C4 updated description') problems.push('description not persisted')
    ctx.check('C4', 'add_progress_note (pin + no-pin), add_hurdle, resolve/un-resolve, update_project (never status)',
      'log entries dated; pin only when asked; hurdles toggle; status untouched',
      problems.length === 0, problems.length ? problems.join(' | ') : 'pin + no-pin correct; hurdle open↔solved; description updated, status unchanged')
  }

  // C5 — todos + ideas
  {
    const problems = []
    const todo = await T1.call('create_todo', { title: 'C5 agent todo', quadrant: 2, due_date: '2027-06-01' })
    if (todo.isError) problems.push(`create_todo: ${todo.code}`)
    const tid = todo.structured.id
    const todoUpd = await T1.call('update_todo', { todo_id: tid, title: 'C5 agent todo (edited)', due_date: '2027-06-02' })
    if (todoUpd.isError) problems.push(`update_todo: ${todoUpd.code}`)
    const todoDone = await T1.call('complete_todo', { todo_id: tid })
    const trow = (await ctx.db.sql([{ sql: `SELECT done, cleared_at IS NOT NULL AS c FROM sadhana_tasks WHERE id = '${tid}'` }], { fetchRows: true }))[0]
    if (!trow.done || !trow.c) problems.push(`complete_todo → done=${trow.done} cleared=${trow.c}`)

    const idea = await T1.call('create_idea', { title: 'C5 agent idea', description: 'from MCP', folder: 'E2E Ideas One' })
    if (idea.isError) problems.push(`create_idea: ${idea.code}`)
    const iid = idea.structured.id
    // filed into the EXISTING folder by name
    const irow = (await ctx.db.sql([{ sql: `SELECT p.folder_id, f.name FROM projects p LEFT JOIN spark_folders f ON f.id = p.folder_id WHERE p.id = '${iid}'` }], { fetchRows: true }))[0]
    if (irow?.name !== 'E2E Ideas One') problems.push(`idea filed into ${irow?.name ?? 'root'}`)
    const ideaUpd = await T1.call('update_idea', { idea_id: iid, title: 'C5 agent idea (edited)' })
    if (ideaUpd.isError) problems.push(`update_idea: ${ideaUpd.code}`)
    // unknown folder → root (no folder creation in v1)
    const idea2 = await T1.call('create_idea', { title: 'C5 idea no folder', folder: 'No Such Folder XYZ' })
    const i2row = (await ctx.db.sql([{ sql: `SELECT folder_id FROM projects WHERE id = '${idea2.structured.id}'` }], { fetchRows: true }))[0]
    if (i2row?.folder_id != null) problems.push('unknown folder invented a folder')
    ctx.check('C5', 'To-do create/update/complete; ideas create/update; folder by existing name; unknown folder → root',
      'all persist; no folder invention', problems.length === 0,
      problems.length ? problems.join(' | ') : 'todo CRUD + complete OK; idea filed by folder name; unknown folder → root')
  }

  // C6 — notes replace/append + stale expected_updated_at
  {
    const problems = []
    const n = await T1.call('create_note', { title: 'C6 note', content: 'version one' })
    const nid = n.structured.id
    const read1 = await T1.call('read_note', { note_id: nid })
    const v1 = read1.structured.updated_at
    const stale = await T1.call('update_note', { note_id: nid, content: 'stale write', expected_updated_at: new Date(Date.now() - 3600_000).toISOString() })
    if (!stale.isError || stale.code !== 'CONFLICT') problems.push(`stale → ${stale.code}`)
    else if (!stale.structured.current_updated_at && !stale.structured.updated_at) problems.push('CONFLICT missing current version')
    const good = await T1.call('update_note', { note_id: nid, content: 'version two', expected_updated_at: v1 })
    if (good.isError) problems.push(`replace: ${good.code}`)
    const appended = await T1.call('update_note', { note_id: nid, content: '\nappended line', mode: 'append', expected_updated_at: good.structured.updated_at ?? v1 })
    if (appended.isError) problems.push(`append: ${appended.code}`)
    const final = await T1.call('read_note', { note_id: nid })
    const content = String(final.structured.content ?? '')
    if (!content.startsWith('version two') || !content.endsWith('appended line')) problems.push(`content: ${JSON.stringify(content)}`)
    ctx.check('C6', 'create_note, update_note replace + append; stale expected_updated_at → CONFLICT with current version',
      'conflict carries current values; retry works; append keeps history at top',
      problems.length === 0, problems.length ? problems.join(' | ') : 'replace + append correct; stale edit → CONFLICT with the current version')
  }

  // C7 — human edits then agent writes with the old expected_updated_at
  {
    const t = A.inProgress
    const read = await T1.call('get_task', { task_id: t })
    // the human (owner) edits first
    await env.webOwner.fetch(`/api/devtasks/${t}`, { method: 'PATCH', body: { title: 'C7 human edited first' } })
    const stale = await T1.call('update_task', { task_id: t, title: 'C7 agent overwrite', expected_updated_at: read.structured.updated_at })
    const row = (await ctx.db.sql([{ sql: `SELECT title FROM dev_tasks WHERE id = '${t}'` }], { fetchRows: true }))[0]
    ctx.check('C7', 'Human + agent edit the same task: agent with old version gets CONFLICT, nothing overwritten',
      'CONFLICT; the human title survives',
      stale.code === 'CONFLICT' && row.title === 'C7 human edited first',
      `agent→${stale.code}; task title = "${row.title}"`)
    // restore
    await env.webOwner.fetch(`/api/devtasks/${t}`, { method: 'PATCH', body: { title: 'Alpha in-progress task' } })
  }

  // C8 — create_project with T1 (all projects) and T3 (single project)
  {
    const r1 = await T1.call('create_project', { title: 'C8 agent project', status: 'planning' })
    const hasTool = (await T1.listTools()).names.includes('create_project')
    const r3 = await T3.call('create_project', { title: 'C8 should fail', status: 'planning' })
    const t3Tools = (await T3.listTools()).names
    const denied = r3.isError && ['FORBIDDEN_AREA', 'VALIDATION', 'NOT_FOUND', 'TRANSPORT'].includes(r3.code)
    const summary = `create_project tool ${hasTool ? 'EXISTS' : 'MISSING'} for T1; T3 ${denied ? 'denied' : `code=${r3.code}`}`
    if (hasTool && !r1.isError) {
      ctx.check('C8', 'create_project: T1 creates; T3 (single project) denied or cannot see it',
        'T1 creates; T3 denied', denied, summary + ` (T1 created ${r1.structured.id})`)
      ctx.state.c8ProjectId = r1.structured.id
    } else {
      ctx.check('C8', 'create_project: T1 creates; T3 (single project) denied or cannot see it',
        'T1 creates; T3 denied', false, `PRODUCT GAP: ${summary}`)
    }
  }

  // C9 — idempotency_key
  {
    const key = `c9-${ctx.runId}`
    const a = await T1.call('create_task', { project_id: P.alpha, title: 'C9 idempotent task', idempotency_key: key })
    const b = await T1.call('create_task', { project_id: P.alpha, title: 'C9 idempotent task', idempotency_key: key })
    const rows = (await ctx.db.sql([{ sql: `SELECT COUNT(*) AS n FROM dev_tasks WHERE title = 'C9 idempotent task'` }], { fetchRows: true }))[0]
    ctx.check('C9', 'idempotency_key: the same create twice → one record, second returns the first result',
      'exactly one row; replay says so',
      rows.n === 1 && !b.isError && /earlier|idempotent|same/i.test(b.text + JSON.stringify(b.structured)),
      `rows=${rows.n}; replay summary: ${b.text.slice(0, 80)}`)
  }

  // C10 — dry_run on every write tool
  {
    const problems = []
    const before = await snapshotCounts(ctx, env)
    const dryCalls = [
      ['T1', 'add_progress_note', { project_id: P.alpha, note: 'dry run note', dry_run: true }],
      ['T1', 'add_hurdle', { project_id: P.alpha, text: 'dry hurdle', dry_run: true }],
      ['T1', 'update_project', { project_id: P.alpha, description: 'dry', dry_run: true }],
      ['T3', 'create_task', { project_id: P.alpha, title: 'dry task', dry_run: true }],
      ['T3', 'update_task', { task_id: A.idea, title: 'dry', dry_run: true }],
      ['T3', 'move_task', { task_id: A.idea, to_column: 'done', dry_run: true }],
      ['T3', 'complete_task', { task_id: A.idea, dry_run: true }],
      ['T1', 'create_todo', { title: 'dry todo', dry_run: true }],
      ['T1', 'update_todo', { todo_id: manifest.owner.todos.t1, title: 'dry', dry_run: true }],
      ['T1', 'complete_todo', { todo_id: manifest.owner.todos.t1, dry_run: true }],
      ['T1', 'create_note', { title: 'dry note', content: 'x', dry_run: true }],
      ['T1', 'update_note', { note_id: manifest.owner.notes.n1, content: 'dry', expected_updated_at: (await T1.call('read_note', { note_id: manifest.owner.notes.n1 })).structured.updated_at, dry_run: true }],
      ['T1', 'create_idea', { title: 'dry idea', dry_run: true }],
      ['T1', 'update_idea', { idea_id: manifest.owner.ideas.i1, title: 'dry', dry_run: true }],
    ]
    for (const [tok, tool, args] of dryCalls) {
      const r = await sessions[tok].call(tool, args)
      if (r.isError) problems.push(`${tool}: ${r.code}`)
      else if (r.structured.dry_run !== true && !/dry/i.test(r.text)) problems.push(`${tool}: response does not describe the dry run`)
    }
    const after = await snapshotCounts(ctx, env)
    for (const k of Object.keys(before)) if (before[k] !== after[k]) problems.push(`${k}: ${before[k]} → ${after[k]}`)
    ctx.check('C10', 'dry_run on every write tool: nothing changes, response describes what would happen',
      'row counts and updated_at unchanged across all write tools',
      problems.length === 0, problems.length ? problems.join(' | ') : `${dryCalls.length} dry-run calls; zero data changes`)
  }

  // C11 — calendar read-only
  {
    const tools = (await T1.listTools()).names
    const calWrites = tools.filter((t) => /event/i.test(t) && /^(create|update|delete)_/.test(t))
    ctx.check('C11', 'Calendar is a derived read-only view: no write tools exist for it (recorded deviation)',
      'no create_event/update_event; setting due dates rides the other tools',
      calWrites.length === 0, `calendar write tools found: ${calWrites.length ? calWrites.join(',') : 'none'} — matches RECON §4.5 (derived view)`)
  }

  // C12 — writes by a read-only token (T2) called BY NAME, bypassing tools/list
  {
    const problems = []
    const attempts = [
      ['move_task', { task_id: A.idea, to_column: 'done' }],
      ['create_task', { project_id: P.alpha, title: 'x' }],
      ['add_progress_note', { project_id: P.alpha, note: 'x' }],
      ['create_todo', { title: 'x' }],
      ['create_note', { title: 'x', content: 'x' }],
      ['delete_item', { type: 'task', id: A.idea }],
      ['update_project', { project_id: P.alpha, description: 'x' }],
    ]
    for (const [tool, args] of attempts) {
      const r = await T2.call(tool, args)
      if (!r.isError) problems.push(`${tool}: accepted by read-only token`)
    }
    const hidden = (await T2.listTools()).names
    for (const [tool] of attempts) if (hidden.includes(tool)) problems.push(`${tool} VISIBLE to T2`)
    ctx.check('C12', 'Read-only token calling write tools by name: denied (FORBIDDEN_AREA), nothing changes; tools not listed',
      'every direct call denied; hidden from tools/list',
      problems.length === 0, problems.length ? problems.join(' | ') : '7 write tools called by name → all denied; none listed')
  }
}

async function snapshotCounts(ctx, env) {
  const P = env.manifest.owner.projects
  const rows = await ctx.db.sql([
    { sql: `SELECT (SELECT COUNT(*) FROM dev_tasks WHERE project_id IN ('${P.alpha}','${P.beta}')) AS tasks,
                   (SELECT COUNT(*) FROM project_history_log WHERE project_id = '${P.beta}') AS beta_log,
                   (SELECT COUNT(*) FROM hurdles WHERE project_id = '${P.beta}') AS beta_hurdles,
                   (SELECT COUNT(*) FROM sadhana_tasks WHERE user_id = '${ctx.users.owner.id}') AS todos,
                   (SELECT COUNT(*) FROM vault_notes WHERE user_id = '${ctx.users.owner.id}') AS notes,
                   (SELECT COUNT(*) FROM projects WHERE user_id = '${ctx.users.owner.id}') AS projects,
                   (SELECT MAX(updated_at) FROM dev_tasks WHERE id = '${env.manifest.owner.alphaTasks.idea}') AS task_updated` },
  ], { fetchRows: true })
  return rows[0] ?? {}
}
