// e2e/mcp/lib/oauth.mjs — M3: a scripted OAuth 2.1 client (test spec §6/Group G).
//
// Drives the COMPLETE flow the way claude.ai's connector fleet would: discovery →
// dynamic client registration → authorize (with a real logged-in web session) →
// consent FORM submission with a chosen grant → code exchange with PKCE → calls
// with the access token → refresh with rotation → reuse detection → revoke.
// Uses the real claude.ai redirect URI rules.

import { rawRpc } from './mcp.mjs'

const b64url = (buf) => Buffer.from(buf).toString('base64url')

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: b64url(digest) }
}

export class OauthClient {
  constructor(ctx, web, opts = {}) {
    this.ctx = ctx
    this.web = web // the OWNER's logged-in WebClient (session for /oauth/authorize)
    this.redirectUri = opts.redirectUri ?? 'https://claude.ai/api/mcp/auth_callback'
    this.clientName = opts.clientName ?? `E2E connector ${ctx.runId}`
    this.clientId = null
    this.accessToken = null
    this.refreshToken = null
  }

  base() { return this.ctx.baseUrl }

  // ---- G1: discovery -----------------------------------------------------------
  async protectedResourceMetadata() {
    const res = await rawRpc(this.ctx, { path: '/.well-known/oauth-protected-resource', method: 'GET' })
    return { status: res.status, json: res.json }
  }
  async authorizationServerMetadata() {
    const res = await rawRpc(this.ctx, { path: '/.well-known/oauth-authorization-server', method: 'GET' })
    return { status: res.status, json: res.json }
  }

  // ---- G2: dynamic client registration ------------------------------------------
  async register(redirectUris) {
    const res = await rawRpc(this.ctx, {
      path: '/oauth/register',
      method: 'POST',
      body: { client_name: this.clientName, redirect_uris: redirectUris ?? [this.redirectUri] },
    })
    if (res.json?.client_id) this.clientId = res.json.client_id
    return { status: res.status, json: res.json }
  }

  // ---- G4/G5: authorize + consent (a real browser-equivalent session flow) -------
  /** GET the consent screen (must be logged in; returns HTML or a redirect to login). */
  async consentScreen({ codeChallenge, state, resource, redirectUri } = {}) {
    const url = new URL('/oauth/authorize', this.base())
    url.searchParams.set('client_id', this.clientId)
    url.searchParams.set('redirect_uri', redirectUri ?? this.redirectUri)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('code_challenge', codeChallenge)
    url.searchParams.set('code_challenge_method', 'S256')
    if (state) url.searchParams.set('state', state)
    if (resource) url.searchParams.set('resource', resource)
    const res = await this.web.fetch(url.pathname + url.search)
    return { status: res.status, html: res.text, location: res.headers.get('location') }
  }

  /** POST the consent form (form-encoded, the browser's exact shape). */
  async submitConsent({ codeChallenge, state, resource, areas, scope, projectIds, approval, allowDelete, allowStatusChange, choice = 'allow', redirectUri } = {}) {
    const form = new URLSearchParams()
    form.set('client_id', this.clientId)
    form.set('redirect_uri', redirectUri ?? this.redirectUri)
    form.set('code_challenge', codeChallenge)
    if (state) form.set('state', state)
    if (resource) form.set('resource', resource)
    form.set('choice', choice)
    for (const [k, v] of Object.entries(areas ?? {})) form.set(`area_${k}`, v)
    form.set('scope', scope ?? 'selected')
    for (const id of projectIds ?? []) form.append('projectIds', id)
    if (allowDelete) form.set('allowDelete', '1')
    if (allowStatusChange) form.set('allowStatusChange', '1')
    form.set('approval', approval ?? 'direct')
    form.set('expiryDays', '90')
    const res = await this.web.fetch('/oauth/authorize', { method: 'POST', body: form.toString(), rawBody: true, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    // success = 302 redirect to the callback with ?code=… ; cancel = redirect with error=access_denied
    const loc = res.headers.get('location') ?? ''
    const params = loc ? new URL(loc).searchParams : new URLSearchParams()
    return {
      status: res.status, location: loc, html: res.text,
      code: params.get('code'), error: params.get('error'), state: params.get('state'), iss: params.get('iss'),
    }
  }

  // ---- the full happy-path flow ---------------------------------------------------
  /** Full connect: register → consent (owner session) → exchange → tokens. */
  async connectFull({ areas, scope, projectIds, approval, redirectUri } = {}) {
    const { verifier, challenge } = await pkcePair()
    const state = 'e2e-' + this.ctx.runId
    const resource = new URL('/mcp', this.base()).toString()
    const reg = await this.register(redirectUri ? [redirectUri] : undefined)
    const screen = await this.consentScreen({ codeChallenge: challenge, state, resource, redirectUri })
    const consent = await this.submitConsent({ codeChallenge: challenge, state, resource, areas, scope, projectIds, approval, redirectUri })
    if (!consent.code) return { reg, screen, consent, tokens: null }
    const tokens = await this.exchange(consent.code, verifier, redirectUri)
    return { reg, screen, consent, tokens }
  }

  // ---- G6/G8: token endpoint -------------------------------------------------------
  async exchange(code, verifier, redirectUri) {
    const res = await rawRpc(this.ctx, {
      path: '/oauth/token',
      method: 'POST',
      body: {
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: this.clientId,
        redirect_uri: redirectUri ?? this.redirectUri,
      },
    })
    if (res.json?.access_token) {
      this.accessToken = this.ctx.secret(res.json.access_token, 'hat')
      this.refreshToken = this.ctx.secret(res.json.refresh_token, 'hrt')
    }
    return { status: res.status, json: res.json }
  }

  async refresh(refreshToken) {
    const res = await rawRpc(this.ctx, {
      path: '/oauth/token',
      method: 'POST',
      body: { grant_type: 'refresh_token', refresh_token: refreshToken ?? this.refreshToken, client_id: this.clientId },
    })
    if (res.json?.access_token && !refreshToken) {
      // rotation: keep the NEW pair only when refreshing with the current token
      this.accessToken = this.ctx.secret(res.json.access_token, 'hat')
      this.refreshToken = this.ctx.secret(res.json.refresh_token, 'hrt')
    }
    return { status: res.status, json: res.json }
  }

  // ---- G9: revocation ---------------------------------------------------------------
  async revoke(token) {
    const res = await rawRpc(this.ctx, {
      path: '/oauth/revoke',
      method: 'POST',
      body: { token: token ?? this.accessToken, client_id: this.clientId },
    })
    return { status: res.status, json: res.json }
  }
}
