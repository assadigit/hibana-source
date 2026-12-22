// src/routes/mcp/oauth.ts — MCP Phase 3: the OAuth 2.1 HTTP surface (spec §10.1).
//
//   GET  /.well-known/oauth-protected-resource       RFC 9728 (both spellings)
//   GET  /.well-known/oauth-authorization-server     RFC 8414 metadata
//   POST /oauth/register                             dynamic client registration
//   GET  /oauth/authorize                            the consent screen (session auth)
//   POST /oauth/authorize                            consent → authorization code → redirect
//   POST /oauth/token                                code+PKCE exchange / refresh rotation
//   POST /oauth/revoke                               RFC 7009 (always 200)
//
// Security shape: /oauth/authorize stays behind the app's session + CSRF gate
// (a browser flow — the ONLY way a grant is ever created for a chat app). The
// token/register/revoke endpoints are Bearer/client-credential endpoints (no
// cookies), carved out of the CSRF gate in app.ts like /mcp itself.
// Redirect URIs: exact-match — the pre-approved claude.ai/claude.com callbacks,
// Cursor's callback, loopback for native clients, or anything the client
// registered; anything else is refused. Every non-pre-approved host is spelled
// out on the consent screen.

import { Hono } from 'hono'
import { z } from 'zod'
import { jsonBody, esc } from '../../lib/http'
import { requireAuth } from '../../auth/middleware'
import { errJson, ErrorCode } from '../../lib/errors'
import type { Config, UserRow } from '../../types'
import type { Db } from '../../db/types'
import { mcpEnabled } from '../../services/mcp/grants'
import {
  consumeAuthorizationCode,
  ensureClient,
  isPreapprovedRedirect,
  issueTokenPair,
  loadClient,
  mintAuthorizationCode,
  pkceMatches,
  registerClient,
  revokeTokenValue,
  rotateRefreshToken,
  createOAuthGrant,
  PREAPPROVED_REDIRECTS,
} from '../../services/mcp/oauth'
import { MCP_AREAS, DEFAULT_EXPIRY_DAYS } from '../../services/mcp/types'
import { trL, localeOf } from '../../lib/i18n'
import type { Locale } from '../../lib/i18n'


const readConsentForm = async (c: import('hono').Context) => {
  try {
    const form = await c.req.parseBody({ all: true }) as Record<string, string | string[] | File>
    const one = (k: string): string | undefined => {
      const v = form[k]
      return Array.isArray(v) ? v[0] : typeof v === 'string' ? v : undefined
    }
    const many = (k: string): string[] => {
      const v = form[k]
      if (Array.isArray(v)) return v.filter((x) => typeof x === 'string')
      return typeof v === 'string' ? [v] : []
    }
    const areas: Record<string, string> = {}
    for (const a of MCP_AREAS) {
      const v = one(`area_${a}`)
      if (v === 'none' || v === 'read' || v === 'write') areas[a] = v
    }
    return {
      client_id: one('client_id'),
      redirect_uri: one('redirect_uri'),
      code_challenge: one('code_challenge'),
      state: one('state'),
      resource: one('resource'),
      choice: one('choice') === 'cancel' ? ('cancel' as const) : ('allow' as const),
      areas,
      scope: one('scope') === 'all' ? ('all' as const) : ('selected' as const),
      projectIds: many('projectIds').filter((x) => x.length <= 64).slice(0, 200),
      allowDelete: one('allowDelete') === '1',
      allowStatusChange: one('allowStatusChange') === '1',
      approval: one('approval') === 'approval' ? ('approval' as const) : ('direct' as const),
      expiryDays: one('expiryDays') != null ? Number(one('expiryDays')) : DEFAULT_EXPIRY_DAYS,
    }
  } catch {
    return null
  }
}

/** Validate the consent's grant shape and create the connected-app grant.
 *  Returns the grant id, or the human error when the shape is unsafe. */
async function buildConsentGrant(
  cfg: Config,
  userId: string,
  clientName: string,
  body: NonNullable<Awaited<ReturnType<typeof readConsentForm>>>,
): Promise<string | { error: string }> {
  const ids = body.projectIds ?? []
  const owned = ids.length
    ? await cfg.db.query<{ id: string }>(`SELECT id FROM projects WHERE user_id = ? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, [userId, ...ids])
    : []
  if (body.scope === 'selected' && owned.length === 0) return { error: 'Pick at least one of your own projects.' }

  const areas: Record<string, 'none' | 'read' | 'write'> = {}
  for (const a of MCP_AREAS) areas[a] = (body.areas?.[a] as 'none' | 'read' | 'write' | undefined) ?? 'none'
  if (Object.values(areas).every((v) => v === 'none')) return { error: 'Choose at least “Can read” for one area.' }

  return createOAuthGrant(cfg.db, userId, clientName, {
    name: `${clientName} (app)`,
    areas,
    scope: body.scope,
    projectIds: owned.map((r) => r.id),
    allowDelete: body.allowDelete === true,
    allowStatusChange: body.allowStatusChange === true,
    approval: body.approval === 'approval' ? 'approval' : 'direct',
    expiryDays: body.expiryDays ?? DEFAULT_EXPIRY_DAYS,
  })
}

export function registerMcpOauth(app: Hono<{ Variables: { user: UserRow; reqId?: string } }>, cfg: Config): void {
  // ---- discovery (RFC 9728 protected resource) --------------------------------------
  const resourceMetadata = (c: import('hono').Context) => {
    const origin = new URL(c.req.url).origin
    return c.json({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: ['mcp'],
      resource_documentation: `${origin}/docs/mcp/README.md`,
    })
  }
  app.get('/.well-known/oauth-protected-resource', resourceMetadata)
  app.get('/.well-known/oauth-protected-resource/mcp', resourceMetadata)

  // ---- discovery (RFC 8414 authorization server) -------------------------------------
  app.get('/.well-known/oauth-authorization-server', (c) => {
    const origin = new URL(c.req.url).origin
    return c.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'public'],
      scopes_supported: ['mcp'],
    })
  })

  // ---- dynamic client registration ------------------------------------------------------
  app.post('/oauth/register', async (c) => {
    const body = await jsonBody<{ client_name?: string; redirect_uris?: string[]; client_id_document?: string }>(
      c,
      z.object({
        client_name: z.string().max(200).optional(),
        redirect_uris: z.array(z.string().max(500)).max(20).optional(),
        client_id_document: z.string().max(500).optional(),
      }),
    )
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const client = await registerClient(cfg.db, body)
    return c.json({
      client_id: client.id,
      client_name: client.name,
      redirect_uris: JSON.parse(client.redirect_uris) as string[],
      client_id_expires_at: 0, // never (public, no secret)
      token_endpoint_auth_method: 'none',
    }, 201)
  })

  // ---- the consent screen (§7.3) ---------------------------------------------------------
  const authorizeQuerySchema = z.object({
    client_id: z.string().min(1).max(500),
    redirect_uri: z.string().min(1).max(500),
    response_type: z.literal('code'),
    code_challenge: z.string().min(10).max(200),
    code_challenge_method: z.literal('S256'),
    state: z.string().max(4000).optional(),
    resource: z.string().max(500).optional(),
    scope: z.string().max(200).optional(),
  })

  const readAuthorizeQuery = (c: import('hono').Context) => authorizeQuerySchema.safeParse(c.req.query())

  /** The redirect URI's host for the consent sentence, in plain words. */
  const hostOf = (uri: string): string => {
    try {
      return new URL(uri).host
    } catch {
      return uri
    }
  }

  app.get('/oauth/authorize', requireAuth(cfg), async (c) => {
    const q = readAuthorizeQuery(c)
    if (!q.success) return c.text('Bad request', 400)
    const user = c.get('user')
    const lang = localeOf(c)
    const enabled = await mcpEnabled(cfg.db, user.id)
    if (!enabled) {
      return c.html(consentPage(lang, 'AI access is off', '<p>Turn on “Let AI agents connect to Hibana” in Settings first, then come back here.</p>'))
    }
    // the client + redirect must be known: pre-approved, loopback, or registered.
    const client = await loadClient(cfg.db, q.data.client_id)
    const registered = client ? (JSON.parse(client.redirect_uris) as string[]) : []
    const allowed = isPreapprovedRedirect(q.data.redirect_uri) || registered.includes(q.data.redirect_uri)
    if (!allowed) {
      return c.html(consentPage(lang, 'Unknown app', '<p>This app did not register that return address with Hibana. If you trust it, ask the developer to use a standard address.</p>'))
    }
    const clientName = client?.name ?? (/^https:\/\//.test(q.data.client_id) ? hostOf(q.data.client_id) : q.data.client_id)
    const projects = await cfg.db.query<{ id: string; title: string; status: string }>(
      'SELECT id, title, status FROM projects WHERE user_id = ? AND deleted_at IS NULL ORDER BY title COLLATE NOCASE ASC LIMIT 100',
      [user.id],
    )
    return c.html(consentForm(lang, { q: q.data, clientName, host: hostOf(q.data.redirect_uri), preapproved: isPreapprovedRedirect(q.data.redirect_uri), projects }))
  })

  // ---- consent → code (POST; session + the app's CSRF gate apply) -------------------------
  // The consent is a FORM post (a browser screen), so the body is form-encoded:
  // flat keys (area_projects=read, projectIds repeated). Parsed here — not via
  // jsonBody — because repeated keys are arrays and the area map is flattened.
  app.post('/oauth/authorize', requireAuth(cfg), async (c) => {
    const body = await readConsentForm(c)
    if (!body || !body.client_id || !body.redirect_uri || !body.code_challenge) return c.text('Bad request', 400)
    const user = c.get('user')
    const origin = new URL(c.req.url).origin

    const backWith = (msg: string) => c.html(consentPage(localeOf(c), 'Not connected', `<p>${esc(msg)}</p>`))

    if (body.choice === 'cancel') {
      // RFC 6749: access_denied back to the redirect URI (only if it was a legal one).
      if (isPreapprovedRedirect(body.redirect_uri) || (await clientRedirectKnown(cfg.db, body.client_id, body.redirect_uri))) {
        const u = new URL(body.redirect_uri)
        u.searchParams.set('error', 'access_denied')
        if (body.state) u.searchParams.set('state', body.state)
        return c.redirect(u.toString())
      }
      return backWith('Connection cancelled.')
    }

    // scope must be chosen explicitly (§7.3: resist accidental allow)
    if (body.scope === 'selected' && (body.projectIds ?? []).length === 0) {
      return backWith('Pick at least one project, or choose “All my projects”.')
    }
    // The redirect must be pre-approved (claude.ai/claude.com/Cursor/loopback) or
    // ALREADY registered by the client — a consent POST can never widen the list.
    const known = await loadClient(cfg.db, body.client_id)
    const registered = known ? (JSON.parse(known.redirect_uris) as string[]) : []
    if (!isPreapprovedRedirect(body.redirect_uri) && !registered.includes(body.redirect_uri)) {
      return backWith('That return address is not registered for this app.')
    }
    const client = await ensureClient(cfg.db, body.client_id, known?.name ?? body.client_id, isPreapprovedRedirect(body.redirect_uri) ? [body.redirect_uri] : [])

    const grantId = await buildConsentGrant(cfg, user.id, client.name, body)
    if (typeof grantId !== 'string') return backWith(grantId.error)

    const minted = await mintAuthorizationCode(cfg.db, {
      clientId: client.id,
      userId: user.id,
      grantId,
      codeChallenge: body.code_challenge,
      redirectUri: body.redirect_uri,
      resource: body.resource ?? `${origin}/mcp`,
    })
    const u = new URL(body.redirect_uri)
    u.searchParams.set('code', minted.code)
    if (body.state) u.searchParams.set('state', body.state)
    u.searchParams.set('iss', origin)
    return c.redirect(u.toString())
  })

  // ---- token endpoint --------------------------------------------------------------------
  const tokenBodySchema = z.object({
    grant_type: z.enum(['authorization_code', 'refresh_token']),
    code: z.string().max(200).optional(),
    code_verifier: z.string().max(200).optional(),
    client_id: z.string().min(1).max(500),
    redirect_uri: z.string().max(500).optional(),
    refresh_token: z.string().max(200).optional(),
  })

  app.post('/oauth/token', async (c) => {
    const body = await jsonBody<z.infer<typeof tokenBodySchema>>(c, tokenBodySchema)
    if (!body) return oauthError(c, 'invalid_request', 'Malformed token request.')
    const origin = new URL(c.req.url).origin

    if (body.grant_type === 'authorization_code') {
      if (!body.code || !body.code_verifier || !body.redirect_uri) return oauthError(c, 'invalid_request', 'code, code_verifier and redirect_uri are required.')
      const row = await consumeAuthorizationCode(cfg.db, body.code, body.client_id)
      if (!row) return oauthError(c, 'invalid_grant', 'That code is unknown, already used, or expired.')
      if (row.redirect_uri !== body.redirect_uri) return oauthError(c, 'invalid_grant', 'redirect_uri does not match the authorization request.')
      if (!(await pkceMatches(row.code_challenge, body.code_verifier))) return oauthError(c, 'invalid_grant', 'PKCE verification failed.')
      const pair = await issueTokenPair(cfg.db, { userId: row.user_id, clientId: row.client_id, grantId: row.grant_id })
      return c.json({
        access_token: pair.accessToken,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: pair.refreshToken,
        scope: 'mcp',
        resource: row.resource ?? `${origin}/mcp`,
      })
    }

    // refresh_token
    if (!body.refresh_token) return oauthError(c, 'invalid_request', 'refresh_token is required.')
    const fresh = await rotateRefreshToken(cfg.db, body.refresh_token)
    if ('error' in fresh) return oauthError(c, 'invalid_grant', 'That refresh token is unknown, rotated, or revoked.')
    return c.json({
      access_token: fresh.accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: fresh.refreshToken,
      scope: 'mcp',
    })
  })

  // ---- revocation (RFC 7009: always 200) ---------------------------------------------------
  app.post('/oauth/revoke', async (c) => {
    const body = await jsonBody<{ token?: string; client_id?: string }>(c, z.object({ token: z.string().max(200).optional(), client_id: z.string().max(500).optional() }))
    if (body?.token) await revokeTokenValue(cfg.db, body.token)
    return c.json({})
  })
}

function oauthError(c: import('hono').Context, error: string, description: string) {
  return c.json({ error, error_description: description }, 400 as const)
}

async function clientRedirectKnown(db: Db, clientId: string, redirectUri: string): Promise<boolean> {
  const client = await loadClient(db, clientId)
  if (!client) return false
  return (JSON.parse(client.redirect_uris) as string[]).includes(redirectUri)
}

// --- the consent screens (server-rendered, EN+FA, RTL via logical CSS) --------------------

const SHEETS = [
  '/css/variables.css?v=27',
  '/css/base.css?v=14',
  '/css/components.css?v=10',
  '/css/mcp.css?v=1',
  '/css/rtl.css?v=5',
]

function shell(lang: Locale, title: string, body: string): string {
  const dir = lang === 'fa' ? 'rtl' : 'ltr'
  return `<!doctype html>
<html lang="${lang}" dir="${dir}" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} — Hibana</title>
  ${SHEETS.map((s) => `<link rel="stylesheet" href="${s}">`).join('\n  ')}
</head>
<body style="max-inline-size:44rem;margin:3rem auto;padding:0 1rem">
  <h1 style="font-size:1.4rem;margin-block:0 1rem">${esc(title)}</h1>
  ${body}
</body>
</html>`
}

function consentPage(lang: Locale, title: string, body: string): string {
  return shell(lang, title, body)
}

/** The per-area permission table (§7.3 — the same controls as the token editor). */
function areasFieldset(lang: Locale): string {
  const t = (en: string, fa: string) => trL(lang, en, fa)
  const note = t('Not part of any project. Off by default for single-project access.', 'جزو هیچ پروژه‌ای نیست. برای دسترسی تک‌پروژه‌ای به‌طور پیش‌فرض خاموش است.')
  const areas: Array<[string, string, string]> = [
    ['projects', t('Projects', 'پروژه‌ها'), ''],
    ['tasks', t('Kanban tasks', 'کارهای کانبان'), ''],
    ['todo', t('To-do list', 'فهرست کارها'), note],
    ['ideas', t('Ideas', 'ایده‌ها'), note],
    ['notes', t('Notes', 'یادداشت‌ها'), note],
    ['calendar', t('Calendar', 'تقویم'), note],
  ]
  return `    <fieldset style="border:1px solid #e5e0d8;border-radius:1rem;padding:1rem 1.2rem;margin-block-end:1rem">
      <legend style="font-weight:600">${t('What it may do', 'چه کاری مجاز است بکند')}</legend>
      <table class="mcp-areas">
        <thead><tr><th></th><th>${t('Off', 'خاموش')}</th><th>${t('Can read', 'می‌تواند بخواند')}</th><th>${t('Can change', 'می‌تواند تغییر بدهد')}</th></tr></thead>
        <tbody>
          ${areas.map(([key, label, n]) => `
          <tr>
            <td>${esc(label)}${n ? `<span class="mcp-area-note">${esc(n)}</span>` : ''}</td>
            <td><input type="radio" name="area_${key}" value="none" ${key === 'projects' || key === 'tasks' ? '' : 'checked'}></td>
            <td><input type="radio" name="area_${key}" value="read" ${key === 'projects' || key === 'tasks' ? 'checked' : ''}></td>
            <td><input type="radio" name="area_${key}" value="write"></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </fieldset>`
}

/** The changes + expiry controls (§7.3 steps 6-7). */
function policyFieldset(lang: Locale): string {
  const t = (en: string, fa: string) => trL(lang, en, fa)
  return `    <fieldset style="border:1px solid #e5e0d8;border-radius:1rem;padding:1rem 1.2rem;margin-block-end:1rem">
      <legend style="font-weight:600">${t('Changes', 'تغییرها')}</legend>
      <p style="margin:.2rem 0 .4rem"><label><input type="radio" name="approval" value="direct" checked> ${t('Apply immediately', 'بلافاصله اعمال شود')}</label></p>
      <p style="margin:.2rem 0 .4rem"><label><input type="radio" name="approval" value="approval"> ${t('Wait for my approval', 'منتظر تأیید من بماند')}</label></p>
      <p style="margin:.6rem 0 .2rem"><label><input type="checkbox" name="allowDelete" value="1"> ${t('Can delete things (trash/archive only)', 'می‌تواند چیزها را حذف کند (فقط سطل زباله/بایگانی)')}</label></p>
      <p style="margin:.2rem 0"><label><input type="checkbox" name="allowStatusChange" value="1"> ${t('Can change a project’s status', 'می‌تواند وضعیت پروژه را عوض کند')}</label></p>
    </fieldset>

    <label style="display:block;margin-block-end:1rem">
      <span style="display:block;font-size:.85rem;color:#9c948a;margin-block-end:.3rem">${t('Expires after', 'بعد از این مدت منقضی شود')}</span>
      <select name="expiryDays">
        <option value="7">${t('7 days', '۷ روز')}</option>
        <option value="30">${t('30 days', '۳۰ روز')}</option>
        <option value="90" selected>${t('90 days', '۹۰ روز')}</option>
        <option value="365">${t('1 year', '۱ سال')}</option>
        <option value="0">${t('Never', 'هرگز')}</option>
      </select>
    </label>`
}

/** The whole consent form (§7.3). */
function consentForm(lang: Locale, opts: {
  q: { client_id: string; redirect_uri: string; code_challenge: string; state?: string; resource?: string }
  clientName: string
  host: string
  preapproved: boolean
  projects: { id: string; title: string; status: string }[]
}): string {
  const { q, clientName, host, preapproved, projects } = opts
  const t = (en: string, fa: string) => trL(lang, en, fa)
  const hidden = `
    <input type="hidden" name="client_id" value="${esc(q.client_id)}">
    <input type="hidden" name="redirect_uri" value="${esc(q.redirect_uri)}">
    <input type="hidden" name="code_challenge" value="${esc(q.code_challenge)}">
    ${q.state ? `<input type="hidden" name="state" value="${esc(q.state)}">` : ''}
    ${q.resource ? `<input type="hidden" name="resource" value="${esc(q.resource)}">` : ''}`

  const body = `
  <p style="font-size:1.05rem;line-height:1.7">
    <strong>${esc(clientName)}</strong> ${t('wants to connect to your Hibana.', 'می‌خواهد به هیبانای تو وصل شود.')}
    ${preapproved
      ? t('This app will return you to', 'این اپ تو را برمی‌گرداند به') + ' <code>' + esc(host) + '</code>.'
      : t('Check carefully: this app will return you to', 'خوب نگاه کن: این اپ تو را برمی‌گرداند به') + ' <code>' + esc(host) + '</code> ' + t('— an address it chose itself.', '— نشانی‌ای که خودش انتخاب کرده.')}
  </p>
  <form method="post" action="/oauth/authorize" style="margin-block-start:1.5rem">
    ${hidden}
    ${areasFieldset(lang)}

    <fieldset style="border:1px solid #e5e0d8;border-radius:1rem;padding:1rem 1.2rem;margin-block-end:1rem">
      <legend style="font-weight:600">${t('Which projects', 'کدام پروژه‌ها')}</legend>
      <p style="margin:.2rem 0 .6rem"><label><input type="radio" name="scope" value="all"> ${t('All my projects', 'همهٔ پروژه‌هایم')}</label></p>
      <p style="margin:.2rem 0 .6rem"><label><input type="radio" name="scope" value="selected" checked> ${t('Only ones I pick below', 'فقط آن‌هایی که پایین انتخاب می‌کنم')}</label></p>
      <div class="mcp-projects">
        ${projects.map((p) => `<label><input type="checkbox" name="projectIds" value="${esc(p.id)}"> ${esc(p.title)}</label>`).join('')}
        ${projects.length === 0 ? `<p class="muted small">${t('No projects yet.', 'هنوز پروژه‌ای نیست.')}</p>` : ''}
      </div>
    </fieldset>

    ${policyFieldset(lang)}

    <div style="display:flex;gap:.6rem;flex-wrap:wrap">
      <button type="submit" name="choice" value="allow">${t('Allow', 'اجازه بده')}</button>
      <button type="submit" name="choice" value="cancel" style="background:none;border:1px solid #e5e0d8;color:#9c948a;border-radius:.7rem;padding:.45rem .9rem;cursor:pointer">${t('Cancel', 'لغو')}</button>
    </div>
  </form>`
  return shell(lang, t('Connect an app to Hibana', 'اتصال یک اپ به هیبانا'), body)
}

export { PREAPPROVED_REDIRECTS as OAUTH_PREAPPROVED_REDIRECTS }
