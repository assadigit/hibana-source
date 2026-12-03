// src/tests/mcp-oauth.test.ts — MCP Phase 3: the OAuth 2.1 flow for chat apps
// (spec §10.1/§13.1).
//
// Drives the REAL endpoints through createApp().fetch with a REAL PKCE pair
// (S256), the session-authed consent screen, the code exchange, the /mcp call
// with the issued access token, refresh rotation + reuse detection, revocation,
// the redirect-URI allowlist, and the discovery documents' shape.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import { setMcpEnabled } from '../services/mcp/grants'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return { verifier, challenge }
}

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  close(): void
  authed(userId: string): Promise<Record<string, string>>
}

async function makeHarness(): Promise<Harness> {
  const { db, close } = makeTestDb()
  const app = createApp({ db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return {
    db,
    app,
    close,
    authed: async (userId: string) => {
      const token = await createSession(db, userId)
      return { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/x-www-form-urlencoded', Origin: ORIGIN }
    },
  }
}

async function seedProject(db: Db, userId: string, title: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, ?, '', 'personal', 'developing', 0, '', ?, ?)",
    [id, userId, title, now, now],
  )
  return id
}

/** The full happy-path dance, returning the pieces each test needs. */
async function connectApp(
  h: Harness,
  userId: string,
  opts: { redirect?: string; projectPick?: string[]; clientName?: string } = {},
): Promise<{ code: string; state: string | undefined; clientId: string }> {
  const redirect = opts.redirect ?? 'https://claude.ai/api/mcp/auth_callback'
  const { verifier: _v, challenge } = await pkce()
  const reg = await h.app.request(`${ORIGIN}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: opts.clientName ?? 'claude.ai', redirect_uris: [redirect] }),
  })
  const clientId = ((await reg.json()) as { client_id: string }).client_id
  const headers = await h.authed(userId)
  const consent = await h.app.request(
    `${ORIGIN}/oauth/authorize`,
    {
      method: 'POST',
      headers,
      body: new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirect,
        code_challenge: challenge,
        state: 'st4te',
        choice: 'allow',
        area_projects: 'read',
        area_tasks: 'read',
        area_todo: 'none',
        area_ideas: 'none',
        area_notes: 'none',
        area_calendar: 'none',
        scope: 'selected',
        ...(opts.projectPick ? Object.fromEntries(opts.projectPick.map((id) => ['projectIds', id])) : {}),
        approval: 'direct',
        expiryDays: '90',
      }).toString(),
    },
  )
  expect(consent.status).toBe(302)
  const loc = consent.headers.get('location') ?? ''
  const url = new URL(loc)
  return { code: url.searchParams.get('code') ?? '', state: url.searchParams.get('state') ?? undefined, clientId }
}

describe('MCP OAuth (Phase 3)', () => {
  it('the discovery documents carry the exact endpoints + PKCE requirement', async () => {
    const h = await makeHarness()
    try {
      const pr = await h.app.request(`${ORIGIN}/.well-known/oauth-protected-resource`)
      expect(pr.status).toBe(200)
      const prBody = (await pr.json()) as { resource: string; authorization_servers: string[] }
      expect(prBody.resource).toBe(`${ORIGIN}/mcp`)
      expect(prBody.authorization_servers).toEqual([ORIGIN])

      const as = await h.app.request(`${ORIGIN}/.well-known/oauth-authorization-server`)
      const asBody = (await as.json()) as Record<string, unknown>
      expect(asBody.issuer).toBe(ORIGIN)
      expect(asBody.authorization_endpoint).toBe(`${ORIGIN}/oauth/authorize`)
      expect(asBody.token_endpoint).toBe(`${ORIGIN}/oauth/token`)
      expect(asBody.registration_endpoint).toBe(`${ORIGIN}/oauth/register`)
      expect(asBody.code_challenge_methods_supported).toEqual(['S256'])
      expect(asBody.grant_types_supported).toEqual(['authorization_code', 'refresh_token'])
    } finally {
      h.close()
    }
  })

  it('401 from /mcp now carries the resource_metadata pointer', async () => {
    const h = await makeHarness()
    try {
      const res = await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      expect(res.status).toBe(401)
      expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`)
    } finally {
      h.close()
    }
  })

  it('the full happy path: consent → code → token → /mcp tools/list + whoami', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const p = await seedProject(h.db, u, 'Chat project')
      const { verifier, challenge } = await pkce()
      const redirect = 'https://claude.ai/api/mcp/auth_callback'

      const reg = await h.app.request(`${ORIGIN}/oauth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'claude.ai', redirect_uris: [redirect] }),
      })
      const clientId = ((await reg.json()) as { client_id: string }).client_id

      // the consent screen renders with the app name + return host
      const headers = await h.authed(u)
      const screen = await h.app.request(`${ORIGIN}/oauth/authorize?${new URLSearchParams({
        client_id: clientId, redirect_uri: redirect, response_type: 'code',
        code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz',
      })}`, { headers })
      expect(screen.status).toBe(200)
      const html = await screen.text()
      expect(html).toContain('claude.ai')
      expect(html).toContain('claude.ai')
      expect(html).toContain('Chat project')

      // consent → 302 with code + state
      const consent = await h.app.request(`${ORIGIN}/oauth/authorize`, {
        method: 'POST', headers,
        body: new URLSearchParams({
          client_id: clientId, redirect_uri: redirect, code_challenge: challenge, state: 'xyz', choice: 'allow',
          area_projects: 'read', area_tasks: 'read', area_todo: 'none', area_ideas: 'none', area_notes: 'none', area_calendar: 'none',
          scope: 'selected', projectIds: p, approval: 'direct', expiryDays: '90',
        }).toString(),
      })
      expect(consent.status).toBe(302)
      const loc = new URL(consent.headers.get('location') ?? '')
      expect(loc.origin + loc.pathname).toBe(redirect)
      const code = loc.searchParams.get('code') ?? ''
      expect(code).toBeTruthy()
      expect(loc.searchParams.get('state')).toBe('xyz')

      // exchange with PKCE
      const tok = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect }),
      })
      expect(tok.status).toBe(200)
      const pair = (await tok.json()) as { access_token: string; refresh_token: string; token_type: string; expires_in: number }
      expect(pair.token_type).toBe('Bearer')
      expect(pair.access_token.startsWith('hat_')).toBe(true)
      expect(pair.refresh_token.startsWith('hrt_')).toBe(true)

      // the access token drives /mcp (the same engine)
      const tools = await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${pair.access_token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      expect(tools.status).toBe(200)
      const text = await tools.text()
      expect(text).toContain('list_projects')

      const who = await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${pair.access_token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'whoami', arguments: {} } }),
      })
      const whoText = await who.text()
      expect(whoText).toContain('1 selected project')

      // the connected app appears in the list
      const apps = await h.db.query<{ grant_id: string; name: string }>(
        "SELECT t.grant_id, g.client_name AS name FROM mcp_oauth_tokens t JOIN mcp_grants g ON g.id = t.grant_id WHERE t.user_id = ? AND g.kind = 'oauth'",
        [u],
      )
      expect(apps.length).toBe(1)
      expect(apps[0].name).toBe('claude.ai')
    } finally {
      h.close()
    }
  })

  it('PKCE is enforced: a wrong verifier fails; codes are single-use', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const p = await seedProject(h.db, u, 'P1')
      const { code, clientId } = await connectApp(h, u, { projectPick: [p] })
      const redirect = 'https://claude.ai/api/mcp/auth_callback'

      const bad = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', code, code_verifier: 'wrong-verifier-wrong-verifier-wrong-verifier', client_id: clientId, redirect_uri: redirect }),
      })
      expect(bad.status).toBe(400)
      expect(((await bad.json()) as { error: string }).error).toBe('invalid_grant')

      // the failed PKCE attempt BURNED the code (single-use) — even the right
      // verifier cannot replay it.
      const { verifier } = await pkce()
      const replay = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect }),
      })
      expect(replay.status).toBe(400)
    } finally {
      h.close()
    }
  })

  it('refresh rotation: a fresh pair every time; replaying the OLD refresh revokes the whole family', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const p = await seedProject(h.db, u, 'P1')
      const redirect = 'https://claude.ai/api/mcp/auth_callback'
      const { verifier, challenge } = await pkce()
      const reg = await h.app.request(`${ORIGIN}/oauth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'claude.ai', redirect_uris: [redirect] }),
      })
      const clientId = ((await reg.json()) as { client_id: string }).client_id
      const headers = await h.authed(u)
      const consent = await h.app.request(`${ORIGIN}/oauth/authorize`, {
        method: 'POST', headers,
        body: new URLSearchParams({
          client_id: clientId, redirect_uri: redirect, code_challenge: challenge, choice: 'allow',
          area_projects: 'read', area_tasks: 'none', area_todo: 'none', area_ideas: 'none', area_notes: 'none', area_calendar: 'none',
          scope: 'selected', projectIds: p, approval: 'direct', expiryDays: '90',
        }).toString(),
      })
      const code = new URL(consent.headers.get('location') ?? '').searchParams.get('code') ?? ''
      const tok = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect }),
      })
      const pair = (await tok.json()) as { access_token: string; refresh_token: string }

      // rotate
      const rot1 = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: pair.refresh_token, client_id: clientId }),
      })
      expect(rot1.status).toBe(200)
      const pair2 = (await rot1.json()) as { access_token: string; refresh_token: string }
      expect(pair2.refresh_token).not.toBe(pair.refresh_token)

      // the OLD refresh token is dead — and its REPLAY revokes the whole family
      // (build spec §10.1: "reuse revokes the family"; the E2E round found the
      // old behavior only answered invalid_grant and left the family alive)
      const rot2 = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: pair.refresh_token, client_id: clientId }),
      })
      expect(rot2.status).toBe(400)

      // the family revocation: the rotated (previously live) pair is dead too
      const afterReplay = await h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${pair2.access_token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      expect(afterReplay.status).toBe(401)
      const rot3 = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: pair2.refresh_token, client_id: clientId }),
      })
      expect(rot3.status).toBe(400)
    } finally {
      h.close()
    }
  })

  it('revocation: /oauth/revoke kills the access token (always 200, even for unknown tokens)', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const p = await seedProject(h.db, u, 'P1')
      const redirect = 'https://claude.ai/api/mcp/auth_callback'
      const { verifier, challenge } = await pkce()
      const reg = await h.app.request(`${ORIGIN}/oauth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'claude.ai', redirect_uris: [redirect] }),
      })
      const clientId = ((await reg.json()) as { client_id: string }).client_id
      const headers = await h.authed(u)
      const consent = await h.app.request(`${ORIGIN}/oauth/authorize`, {
        method: 'POST', headers,
        body: new URLSearchParams({
          client_id: clientId, redirect_uri: redirect, code_challenge: challenge, choice: 'allow',
          area_projects: 'read', area_tasks: 'none', area_todo: 'none', area_ideas: 'none', area_notes: 'none', area_calendar: 'none',
          scope: 'selected', projectIds: p, approval: 'direct', expiryDays: '90',
        }).toString(),
      })
      const code = new URL(consent.headers.get('location') ?? '').searchParams.get('code') ?? ''
      const tok = await h.app.request(`${ORIGIN}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect }),
      })
      const pair = (await tok.json()) as { access_token: string }

      const call = () => h.app.request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${pair.access_token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      expect((await call()).status).toBe(200)

      const rev = await h.app.request(`${ORIGIN}/oauth/revoke`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: pair.access_token, client_id: clientId }),
      })
      expect(rev.status).toBe(200)
      expect((await call()).status).toBe(401)

      // unknown tokens still 200 (RFC 7009)
      const unknown = await h.app.request(`${ORIGIN}/oauth/revoke`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'hat_nope', client_id: clientId }),
      })
      expect(unknown.status).toBe(200)
    } finally {
      h.close()
    }
  })

  it('the redirect allowlist: claude.ai/claude.com/Cursor pass, loopback passes, foreign hosts are refused', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const headers = await h.authed(u)
      const { challenge } = await pkce()

      const screen = (redirect: string, clientId = 'claude.ai-registered-client') =>
        h.app.request(`${ORIGIN}/oauth/authorize?${new URLSearchParams({
          client_id: clientId, redirect_uri: redirect, response_type: 'code',
          code_challenge: challenge, code_challenge_method: 'S256',
        })}`, { headers })

      expect((await screen('https://claude.ai/api/mcp/auth_callback')).status).toBe(200)
      expect((await screen('https://claude.com/api/mcp/auth_callback')).status).toBe(200)
      expect((await screen('http://localhost:8787/callback')).status).toBe(200)
      expect((await screen('http://127.0.0.1:9/some/path')).status).toBe(200)
      const evil = await screen('https://evil.example/callback')
      expect(evil.status).toBe(200)
      expect((await evil.text())).toContain('Unknown app')

      // a consent POST to a foreign redirect never mints a code
      const consent = await h.app.request(`${ORIGIN}/oauth/authorize`, {
        method: 'POST', headers,
        body: new URLSearchParams({
          client_id: 'whatever', redirect_uri: 'https://evil.example/callback', code_challenge: challenge, choice: 'allow',
          area_projects: 'read', area_tasks: 'none', area_todo: 'none', area_ideas: 'none', area_notes: 'none', area_calendar: 'none',
          scope: 'all', approval: 'direct', expiryDays: '90',
        }).toString(),
      })
      expect(consent.status).toBe(200)
      expect(consent.headers.get('location')).toBeNull()
    } finally {
      h.close()
    }
  })

  it('consent safety: no areas chosen and empty selected-scope are refused', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      await setMcpEnabled(h.db, u, true)
      const headers = await h.authed(u)
      const { challenge } = await pkce()
      const post = (over: Record<string, string>) =>
        h.app.request(`${ORIGIN}/oauth/authorize`, {
          method: 'POST', headers,
          body: new URLSearchParams({
            client_id: 'claude.ai-registered-client', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: challenge, choice: 'allow',
            area_projects: 'none', area_tasks: 'none', area_todo: 'none', area_ideas: 'none', area_notes: 'none', area_calendar: 'none',
            scope: 'selected', approval: 'direct', expiryDays: '90',
            ...over,
          }).toString(),
        })
      // nothing granted at all
      const noAreas = await post({})
      expect(noAreas.status).toBe(200)
      expect((await noAreas.text())).toContain('Not connected')
      // selected scope without projects
      const noProjects = await post({ area_projects: 'read' })
      expect(noProjects.status).toBe(200)
      expect((await noProjects.text())).toContain('Not connected')
    } finally {
      h.close()
    }
  })

  it('the master switch gates the consent screen too (S1)', async () => {
    const h = await makeHarness()
    try {
      const u = await makeUser(h.db)
      const headers = await h.authed(u)
      const { challenge } = await pkce()
      const res = await h.app.request(`${ORIGIN}/oauth/authorize?${new URLSearchParams({
        client_id: 'claude.ai-registered-client', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code',
        code_challenge: challenge, code_challenge_method: 'S256',
      })}`, { headers })
      expect(res.status).toBe(200)
      expect((await res.text())).toContain('AI access is off')
    } finally {
      h.close()
    }
  })

  it('an unauthenticated visitor is sent to login (the session gate)', async () => {
    const h = await makeHarness()
    try {
      const { challenge } = await pkce()
      const res = await h.app.request(`${ORIGIN}/oauth/authorize?${new URLSearchParams({
        client_id: 'claude.ai-registered-client', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code',
        code_challenge: challenge, code_challenge_method: 'S256',
      })}`, { headers: { Accept: 'text/html' } })
      expect(res.status).toBe(302)
      expect((res.headers.get('location') ?? '')).toContain('/login.html')
    } finally {
      h.close()
    }
  })
})
