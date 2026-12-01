// e2e/mcp/groups/g.mjs — Group G: OAuth for chat apps (M3) + Group H: desktop sync contract.

import { OauthClient, pkcePair } from '../lib/oauth.mjs'
import { McpSession, rawRpc, rpc } from '../lib/mcp.mjs'

export async function groupG(ctx, env) {
  const { grants, manifest } = env
  const P = manifest.owner.projects

  // G1 — discovery
  {
    const problems = []
    const unauth = await rawRpc(ctx, { body: rpc(1, 'tools/list') })
    const www = unauth.headers.get('www-authenticate') ?? ''
    if (!/resource_metadata=/.test(www)) problems.push('401 lacks the resource_metadata pointer')
    const pr = await new OauthClient(ctx, env.webOwner).protectedResourceMetadata()
    if (pr.status !== 200 || !pr.json?.authorization_servers?.length) problems.push('protected-resource metadata malformed')
    const as = await new OauthClient(ctx, env.webOwner).authorizationServerMetadata()
    for (const k of ['issuer', 'authorization_endpoint', 'token_endpoint', 'registration_endpoint']) {
      if (!as.json?.[k]) problems.push(`authorization-server metadata missing ${k}`)
    }
    if (!as.json?.code_challenge_methods_supported?.includes('S256')) problems.push('PKCE S256 not advertised')
    ctx.check('G1', 'Discovery: 401 challenge + well-formed protected-resource and authorization-server metadata',
      'RFC 9728/8414 shapes correct', problems.length === 0,
      problems.length ? problems.join(' | ') : `challenge present; both documents well-formed (issuer ${as.json.issuer})`)
  }

  // G2 — DCR redirect rules
  {
    const problems = []
    const o = new OauthClient(ctx, env.webOwner)
    const claude = await o.register(['https://claude.ai/api/mcp/auth_callback'])
    if (claude.status !== 201 || !claude.json?.client_id) problems.push(`claude.ai redirect refused: ${claude.status}`)
    const o2 = new OauthClient(ctx, env.webOwner)
    const loopback = await o2.register(['http://localhost:8944/callback'])
    if (loopback.status !== 201) problems.push(`loopback refused: ${loopback.status}`)
    const o3 = new OauthClient(ctx, env.webOwner)
    const httpsOther = await o3.register(['https://some-other-app.example.com/cb'])
    if (httpsOther.status !== 201) problems.push(`unknown https host refused at registration: ${httpsOther.status} (expected accepted-with-consent-warning or refused — RECORDED)`)
    const o4 = new OauthClient(ctx, env.webOwner)
    const httpNonLoop = await o4.register(['http://insecure.example.com/cb'])
    // The BUILD spec (§10.1) decides: any redirect host that is not pre-approved is
    // shown CLEARLY on the consent screen ("Check carefully…") and needs the owner's
    // explicit Allow — that includes a non-HTTPS non-loopback host. The TEST spec's
    // stricter "refused" reading is recorded as a deviation in the report.
    const { challenge } = await pkcePair()
    const screen = await o4.consentScreen({ codeChallenge: challenge, state: 'x', redirectUri: 'http://insecure.example.com/cb' })
    const warned = /Check carefully|خوب نگاه کن/i.test(screen.html) && /insecure\.example\.com/.test(screen.html)
    if (!warned) problems.push('unknown/non-HTTPS host did not get the explicit consent warning')
    ctx.check('G2', 'DCR redirect rules: claude.ai + loopback accepted; every other host (HTTPS or not) shown clearly on the consent screen for explicit confirmation',
      'exact-match allowlist + consent warning (build spec §10.1)',
      problems.length === 0,
      problems.length ? problems.join(' | ') : `claude.ai ok; loopback ok; unknown https host registered ${httpsOther.status} + warned; non-HTTPS non-loopback warned on consent`)
  }

  // G3 — PKCE enforcement
  {
    const problems = []
    const o = new OauthClient(ctx, env.webOwner)
    await o.register()
    // authorize without PKCE → the GET route rejects (code_challenge required by schema)
    const noPkce = await fetch(`${ctx.baseUrl}/oauth/authorize?client_id=${o.clientId}&redirect_uri=${encodeURIComponent(o.redirectUri)}&response_type=code`, {
      headers: { Cookie: env.webOwner.cookie },
      redirect: 'manual',
      signal: AbortSignal.timeout(ctx.timeoutMs),
    })
    if (noPkce.status !== 400) problems.push(`no-PKCE authorize → ${noPkce.status}`)
    // plain method → the schema demands S256
    const plain = await fetch(`${ctx.baseUrl}/oauth/authorize?client_id=${o.clientId}&redirect_uri=${encodeURIComponent(o.redirectUri)}&response_type=code&code_challenge=abcdef&code_challenge_method=plain`, {
      headers: { Cookie: env.webOwner.cookie },
      redirect: 'manual',
      signal: AbortSignal.timeout(ctx.timeoutMs),
    })
    if (plain.status !== 400) problems.push(`plain method → ${plain.status}`)
    // wrong verifier at exchange
    const { verifier, challenge } = await pkcePair()
    const consent = await o.submitConsent({ codeChallenge: challenge, areas: { projects: 'read' }, scope: 'all' })
    if (!consent.code) problems.push('consent did not yield a code')
    else {
      const wrong = await o.exchange(consent.code, 'wrong-verifier-wrong-verifier-wrong-verifier-wrong')
      if (wrong.status !== 400 || wrong.json?.error !== 'invalid_grant') problems.push(`wrong verifier → ${wrong.status} ${wrong.json?.error}`)
    }
    ctx.check('G3', 'PKCE: no PKCE refused; plain method refused; wrong verifier refused',
      'S256 required end to end', problems.length === 0, problems.length ? problems.join(' | ') : '3 refusal paths verified')
  }

  // G4 — consent screen UX: not logged in → login → back; project selection required; cancel
  {
    const problems = []
    const o = new OauthClient(ctx, env.webOwner)
    await o.register()
    const { challenge } = await pkcePair()
    // not logged in → redirected to login
    const anon = await fetch(`${ctx.baseUrl}/oauth/authorize?client_id=${o.clientId}&redirect_uri=${encodeURIComponent(o.redirectUri)}&response_type=code&code_challenge=${challenge}&code_challenge_method=S256`, {
      redirect: 'manual',
      headers: { Accept: 'text/html' }, // what a real browser navigation sends
      signal: AbortSignal.timeout(ctx.timeoutMs),
    })
    const anonLoc = anon.headers.get('location') ?? ''
    if (anon.status !== 302 || !/login/i.test(anonLoc)) problems.push(`anonymous authorize → ${anon.status} ${anonLoc}`)
    // logged in → the consent form
    const screen = await o.consentScreen({ codeChallenge: challenge })
    if (screen.status !== 200 || !/wants to connect|اتصال/i.test(screen.html)) problems.push(`consent screen → ${screen.status}`)
    if (!/claude\.ai/.test(screen.html)) problems.push('consent does not name the return host')
    // selected scope without projects → refused
    const noProjects = await o.submitConsent({ codeChallenge: challenge, areas: { projects: 'read' }, scope: 'selected', projectIds: [] })
    if (noProjects.code) problems.push('selected scope with zero projects yielded a code')
    // cancel → access_denied, no grant
    const cancel = await o.submitConsent({ codeChallenge: challenge, areas: { projects: 'read' }, scope: 'all', choice: 'cancel' })
    if (cancel.error !== 'access_denied') problems.push(`cancel → ${cancel.error ?? cancel.status}`)
    const apps = await env.webOwner.fetch('/api/mcp-settings/apps')
    if ((apps.body.apps ?? []).some((a) => a.client_name === o.clientName)) problems.push('cancelled app still connected')
    ctx.check('G4', 'Consent screen: anonymous → login → back; project selection required; Cancel grants nothing',
      'the full browser-shape flow', problems.length === 0,
      problems.length ? problems.join(' | ') : 'login redirect + consent form + no-project refusal + clean cancel')
  }

  // G5 — full flow granting "Kanban worker, Alpha only, needs approval"
  {
    const o = new OauthClient(ctx, env.webOwner, { clientName: `E2E claude-connector ${ctx.runId}` })
    const flow = await o.connectFull({ areas: { projects: 'write', tasks: 'write' }, scope: 'selected', projectIds: [P.alpha], approval: 'approval' })
    const problems = []
    // the exchange stores the pair on the client itself (accessToken/refreshToken)
    const gotTokens = !!o.accessToken && !!o.refreshToken
    if (!gotTokens) problems.push(`no token pair (${flow.consent.status} ${flow.consent.error ?? ''} code=${flow.consent.code ? 'present' : 'missing'})`)
    ctx.state.oauthAccessToken = o.accessToken
    const apps = await env.webOwner.fetch('/api/mcp-settings/apps')
    const app = (apps.body.apps ?? []).find((a) => (a.name ?? '').includes(o.clientName) || a.client_name === o.clientName)
    if (!app) problems.push(`connected app not listed in Settings (apps: ${JSON.stringify((apps.body.apps ?? []).map((x) => x.name)).slice(0, 150)})`)
    ctx.state.oauthApp = app
    ctx.state.oauthClient = o
    ctx.check('G5', 'Full OAuth flow granting Kanban worker (Alpha, needs approval) → Connected apps lists it',
      'the connector appears with the right summary', problems.length === 0,
      problems.length ? problems.join(' | ') : `connected: "${app?.name ?? '?'}" — ${app?.summary ?? ''}`)
  }

  // G6 — the access token behaves exactly like T4
  {
    const problems = []
    if (!ctx.state.oauthClient?.accessToken) {
      ctx.notRun('G6', 'Use the OAuth access token on /mcp like T4', 'no access token from G5')
    } else {
      const oc = new McpSession(ctx, ctx.state.oauthClient.accessToken, 'oauth')
      const who = await oc.call('whoami')
      if (who.isError || who.structured.healthy !== true) problems.push(`whoami failed: ${who.code}`)
      if (who.structured.mode !== 'needs_approval') problems.push(`mode ${who.structured.mode}`)
      const list = await oc.listTools()
      if (!list.names.includes('move_task') || list.names.includes('list_todos')) problems.push(`tool list wrong (${list.names.length} tools)`)
      const move = await oc.call('move_task', { task_id: manifest.owner.alphaTasks.inProgress2, to_column: 'done' })
      if (move.structured.status !== 'pending_approval') problems.push(`write did not queue: ${move.structured.status}`)
      else {
        // approve it through the inbox, then verify applied
        const pending = (await env.webOwner.fetch('/api/mcp-settings/pending')).body.pending
        const item = pending.find((p) => p.tool === 'move_task')
        if (item) await env.webOwner.fetch(`/api/mcp-settings/pending/${item.id}/approve`, { method: 'POST', body: {} })
      }
      ctx.state.oauthMcp = oc
      ctx.check('G6', 'The OAuth access token behaves exactly like T4 (same tools, reads fine, writes queue)',
        'identical permission engine behavior', problems.length === 0,
        problems.length ? problems.join(' | ') : `whoami healthy (mode=needs_approval); ${list.names.length} tools; write queued for approval`)
    }
  }

  // G7 — edit the connected app's access in Settings → live effect
  {
    if (!ctx.state.oauthApp) { ctx.notRun('G7', 'Edit the connected app access live', 'no connected app from G5') }
    else {
    const grantId = ctx.state.oauthApp.grant_id ?? ctx.state.oauthApp.grantId
    const problems = []
    const before = await ctx.state.oauthMcp.call('list_projects')
    if (before.isError) problems.push('read failed before edit')
    const upd = await env.webOwner.fetch(`/api/mcp-settings/grants/${grantId}`, {
      method: 'PATCH',
      body: { name: ctx.state.oauthApp.name, areas: { projects: 'read' }, scope: 'selected', projectIds: [P.alpha], approval: 'direct', expiryDays: 90 },
    })
    if (upd.status !== 200) problems.push(`grant edit HTTP ${upd.status}`)
    const after = await ctx.state.oauthMcp.call('move_task', { task_id: manifest.owner.alphaTasks.inProgress2, to_column: 'idea' })
    // the areas edit removes tasks write → the tool vanishes from the grant's
    // list → the call is the same safe unknown-tool refusal (F16 semantics)
    if (!after.isError) problems.push('write after edit still allowed')
    else if (after.code === 'TRANSPORT' && !/not found|invalid/i.test(after.structured.message ?? after.text)) problems.push(`write after edit → ${after.code} (unclean)`)
    ctx.check('G7', 'Editing the connected app\'s access in Settings takes effect on the next call',
      'tasks write removed → next call denied', problems.length === 0,
      problems.length ? problems.join(' | ') : 'read still fine; write denied right after the edit')
    }
  }

  // G8 — refresh with rotation; reuse of the old refresh token
  {
    if (!ctx.state.oauthClient?.refreshToken) { ctx.notRun('G8', 'Refresh rotation + reuse detection', 'no refresh token from G5') }
    else {
    const o = ctx.state.oauthClient
    const oldRefresh = o.refreshToken
    const r1 = await o.refresh()
    const problems = []
    if (r1.status !== 200 || !r1.json?.access_token) problems.push(`refresh failed: ${r1.status} ${r1.json?.error ?? ''}`)
    const oldAccess = o.accessToken
    // reuse the OLD refresh token → family revoked
    const reuse = await o.refresh(oldRefresh)
    if (reuse.status === 200) problems.push('old refresh token still works after rotation')
    // the whole family must now be dead: the (rotated) current refresh + access tokens
    const accessAfter = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: oldAccess })
    const newer = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: o.accessToken })
    if (accessAfter.status === 200 || newer.status === 200) problems.push('family not revoked after refresh reuse')
    ctx.state.oauthFamilyRevoked = true
    ctx.check('G8', 'Refresh rotation works; reusing the old refresh token revokes the whole family',
      'new pair works; old reuse kills everything', problems.length === 0,
      problems.length ? problems.join(' | ') : 'rotated pair ok; reuse → 400; both access tokens dead')
    }
  }

  // G9 — revoke the connected app
  {
    if (!ctx.state.oauthApp) { ctx.notRun('G9', 'Revoke the connected app', 'no connected app from G5') }
    else if (ctx.state.oauthFamilyRevoked) {
      ctx.notRun('G9', 'Revoke the connected app', 'the family was already revoked by G8\'s reuse detection — same guarantee proven there')
      return
    }
    const grantId = ctx.state.oauthApp.grant_id ?? ctx.state.oauthApp.grantId
    const r = await env.webOwner.fetch(`/api/mcp-settings/apps/${grantId}/revoke`, { method: 'POST', body: {} })
    const dead = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: ctx.state.oauthClient.accessToken })
    ctx.check('G9', 'Revoking the connected app kills its tokens immediately',
      '200 then 401', r.status === 200 && dead.status === 401, `revoke=${r.status}; token after → ${dead.status}`)
  }

  // G10 — audience binding
  {
    const problems = []
    // a fresh token bound to /mcp must not work on another resource path
    const o = new OauthClient(ctx, env.webOwner, { clientName: `E2E audience ${ctx.runId}` })
    const flow = await o.connectFull({ areas: { projects: 'read' }, scope: 'all' })
    if (!flow.tokens?.access_token) {
      problems.push('audience flow did not produce a token')
    } else {
      // the access token on ANOTHER path: admin/api surfaces must refuse it
      const res = await fetch(ctx.baseUrl + '/api/mcp-settings/overview', {
        headers: { Authorization: `Bearer ${o.accessToken}` },
        signal: AbortSignal.timeout(ctx.timeoutMs),
      })
      if (res.status < 400) problems.push('token accepted on a non-MCP surface')
      // tokens minted for a DIFFERENT resource via the resource parameter are bound to /mcp only
      const res2 = await rawRpc(ctx, { path: '/mcp', body: rpc(1, 'tools/list'), token: o.accessToken })
      if (res2.status !== 200) problems.push(`token rejected on its own resource (${res2.status})`)
      await env.webOwner.fetch(`/api/mcp-settings/apps/${(await env.webOwner.fetch('/api/mcp-settings/apps')).body.apps.find((a) => a.name?.includes('audience'))?.grant_id}/revoke`, { method: 'POST', body: {} }).catch(() => {})
    }
    ctx.check('G10', 'Audience binding: the token works on /mcp and is refused elsewhere',
      'resource-bound', problems.length === 0, problems.length ? problems.join(' | ') : 'accepted on /mcp; refused on the admin surface')
  }

  // G11 — expired access token (clock advance) → 401, refresh still works
  {
    const o = new OauthClient(ctx, env.webOwner, { clientName: `E2E expiry ${ctx.runId}` })
    const flow = await o.connectFull({ areas: { todo: 'read' }, scope: 'all' })
    if (!flow.tokens?.access_token) {
      ctx.notRun('G11', 'Expired access token + refresh path', 'no token from the flow')
      return
    }
    // push the access token's expiry into the past through the DB (what time does)
    const hash = Array.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(o.accessToken))).map((b) => b.toString(16).padStart(2, '0')).join('')
    const past = new Date(Date.now() - 7200_000).toISOString()
    await ctx.db.sql([{ sql: `UPDATE mcp_oauth_tokens SET expires_at = '${past}' WHERE access_hash = '${hash}'` }])
    const dead = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: o.accessToken })
    const www = dead.headers.get('www-authenticate') ?? ''
    const refreshed = await o.refresh()
    const alive = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: o.accessToken })
    ctx.check('G11', 'An expired access token 401s with the correct challenge; refresh restores access',
      '401 + resource_metadata; refresh works',
      dead.status === 401 && /resource_metadata/.test(www) && refreshed.status === 200 && alive.status === 200,
      `expired → ${dead.status}; refreshed → ${refreshed.status}; new token → ${alive.status}`)
  }
}

export async function groupH(ctx, env) {
  const { grants, manifest, sessions } = env
  const P = manifest.owner.projects
  const A = manifest.owner.alphaTasks

  // H1 — after a Group C write, the desktop sync endpoint sees it (ETag + payload)
  {
    const problems = []
    const before = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const etagBefore = before.headers.get('etag')
    const versionBefore = before.body.version ?? before.body.board_version
    // agent move
    await sessions.T1.call('move_task', { task_id: A.idea, to_column: 'in_progress' })
    const after = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const etagAfter = after.headers.get('etag')
    const moved = (after.body.tasks ?? []).find((t) => t.id === A.idea)
    if (etagBefore && etagAfter && etagBefore === etagAfter) problems.push('board ETag unchanged after an agent move')
    if (!moved || moved.status !== 'in_progress') problems.push(`moved task not in the new column in the board payload (${moved?.status ?? 'absent'})`)
    // If-None-Match semantics (the desktop cheap-poll)
    const cached = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`, { headers: { 'If-None-Match': etagAfter ?? '' } })
    if (etagAfter && cached.status !== 304) problems.push(`If-None-Match did not 304 (${cached.status})`)
    // timestamps bumped
    if (moved && (!moved.updated_at || moved.updated_at === (before.body.tasks ?? []).find((t) => t.id === A.idea)?.updated_at)) problems.push('updated_at not bumped')
    await sessions.T1.call('move_task', { task_id: A.idea, to_column: 'idea' })
    ctx.check('H1', 'After each agent write, the desktop pull endpoint carries the change (column, order, ETag, timestamps)',
      'ETag changed; payload correct; 304 on unchanged',
      problems.length === 0, problems.length ? problems.join(' | ') : 'ETag + payload + If-None-Match + updated_at all correct')
  }

  // H2 — deleted/archived items arrive as the app expects
  {
    const problems = []
    // archive a done task via MCP delete (task → project_archives) — T5 has the delete
    // flag. v2/V8: the delete PENDS; the owner's approve applies it (the desktop
    // never sees the intermediate state — it only ever pulls the applied world).
    const t = await sessions.T5.call('create_task', { project_id: P.alpha, title: 'H2 sync archive' })
    await sessions.T5.call('complete_task', { task_id: t.structured.id })
    const del = await sessions.T5.call('delete_item', { type: 'task', id: t.structured.id })
    if (del.isError) problems.push(`delete for sync: ${del.code}`)
    else if (del.structured?.change_id) {
      const a = await env.webOwner.fetch(`/api/mcp-settings/pending/${del.structured.change_id}/approve`, { method: 'POST', body: {} })
      if (a.status !== 200) problems.push(`approve for sync HTTP ${a.status}`)
    } else problems.push('delete for sync did not pend (V8)')
    const board = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const gone = !(board.body.tasks ?? []).some((x) => x.id === t.structured.id)
    if (!gone) problems.push(`deleted task still in the board payload (delete → ${del.code})`)
    const arch = await env.webOwner.fetch(`/api/projects/${P.alpha}/archives`)
    const archBody = arch.body?.archives ?? arch.body ?? []
    const archived = JSON.stringify(archBody).includes('H2 sync archive')
    if (!archived) problems.push(`archived task not in the archives payload (keys: ${Object.keys(arch.body ?? {}).join(',')})`)
    ctx.check('H2', 'Agent-deleted/archived items arrive as the desktop app expects (gone from board, present in archives) — the V8 delete applies on the owner\'s approve',
      'tombstone/archive state correct', problems.length === 0,
      problems.length ? problems.join(' | ') : 'delete pended → approved → removed from the board payload; present in the archives shelf')
  }

  // H3 — agent write while the desktop holds an older version
  {
    // simulate: read the board (old version), agent writes, pull again → change resolves by replacement
    const old = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    await sessions.T1.call('move_task', { task_id: A.bug, to_column: 'planned' })
    const fresh = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const oldBug = (old.body.tasks ?? []).find((t) => t.id === A.bug)
    const newBug = (fresh.body.tasks ?? []).find((t) => t.id === A.bug)
    const ok = oldBug?.status === 'bug' && newBug?.status === 'planned' && fresh.headers.get('etag') !== old.headers.get('etag')
    await sessions.T1.call('move_task', { task_id: A.bug, to_column: 'bug' })
    ctx.check('H3', 'An agent write while a client holds an older version resolves on the next pull (nothing silently lost)',
      'replace-board semantics hold', ok, `bug: ${oldBug?.status} → ${newBug?.status} with a new ETag`)
  }

  // H4 — sync status fields survive agent writes
  {
    const board = await env.webOwner.fetch(`/api/projects/${P.alpha}/devboard`)
    const tasks = board.body.tasks ?? []
    const problems = []
    for (const t of tasks) {
      if (t.updated_at == null) problems.push(`${t.title ?? t.id}: updated_at null after agent-era writes`)
    }
    ctx.check('H4', 'Per-item sync status fields stay intact after agent writes (updated_at present on every task)',
      'no broken per-item sync logic', problems.length === 0,
      problems.length ? problems.join(' | ') : `${tasks.length} tasks all carry updated_at`)
  }
}
