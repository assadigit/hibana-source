// src/services/mcp/oauth.ts — MCP Phase 3: the OAuth 2.1 server core (spec §10.1).
//
// Authorization-code + PKCE (S256, REQUIRED), public clients, refresh rotation
// with family revocation on reuse, hashed-at-rest credentials — all on the Db
// interface (D1 + node:sqlite). The HTTP routes (routes/mcp/oauth.ts) are a thin
// shell over these functions; tests drive them directly.
//
// Lifetime pins: authorization codes 5 minutes, single-use; access tokens 1 hour;
// refresh tokens rotate on every use (the old hash is cleared, the family id
// stays — a replayed refresh token revokes the whole family).

import { sha256Hex } from '../../lib/crypto'
import { uuid } from '../../lib/ids'
import type { Db } from '../../db/types'
import type { GrantInput } from './grants'
import { createGrant, loadGrant } from './grants'
import type { McpGrant } from './types'

export const CODE_TTL_MS = 5 * 60 * 1000
export const ACCESS_TTL_MS = 60 * 60 * 1000 // 1 hour (spec §10.1)
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

/** The pre-approved redirect hosts (spec §10.1): claude.ai's callback + loopback
 *  for native clients (Claude Code / the SDK's local callback). Everything else
 *  must be registered by the client AND is shown on the consent screen. */
export const PREAPPROVED_REDIRECTS = [
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
  'https://www.cursor.com/agents/mcp/oauth/callback',
]

export function isLoopbackRedirect(uri: string): boolean {
  try {
    const u = new URL(uri)
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')
  } catch {
    return false
  }
}

export function isPreapprovedRedirect(uri: string): boolean {
  return PREAPPROVED_REDIRECTS.includes(uri) || isLoopbackRedirect(uri)
}

// --- clients (DCR) -------------------------------------------------------------------

export interface OAuthClientRow {
  id: string
  name: string
  redirect_uris: string
  client_id_document: string | null
  user_id: string | null
  created_at: string
  first_seen_at: string
}

/** Dynamic client registration (spec §10.1): public clients, no secret. A
 *  client_id that looks like a metadata-document URL (CIMD — claude.ai's
 *  "published identity") is recorded as such; the registration is informational
 *  because the real gate is Ali's explicit consent. */
export async function registerClient(
  db: Db,
  input: { client_name?: string; redirect_uris?: string[]; client_id_document?: string },
): Promise<OAuthClientRow> {
  const id = uuid()
  const now = new Date().toISOString()
  const uris = (input.redirect_uris ?? []).filter((u) => typeof u === 'string' && u.length <= 500).slice(0, 20)
  await db.execute(
    'INSERT INTO mcp_oauth_clients (id, name, redirect_uris, client_id_document, user_id, created_at, first_seen_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
    [id, (input.client_name ?? 'Unnamed app').slice(0, 120), JSON.stringify(uris), input.client_id_document ?? null, now, now],
  )
  return { id, name: input.client_name ?? 'Unnamed app', redirect_uris: JSON.stringify(uris), client_id_document: input.client_id_document ?? null, user_id: null, created_at: now, first_seen_at: now }
}

export async function loadClient(db: Db, clientId: string): Promise<OAuthClientRow | null> {
  const rows = await db.query<OAuthClientRow>('SELECT * FROM mcp_oauth_clients WHERE id = ?', [clientId])
  return rows[0] ?? null
}

/** A client id that was never registered may still be honored when it is a
 *  metadata-document URL (CIMD) or any opaque id — but ONLY at the authorize
 *  step, where the consent screen is the gate. Unregistered ids are lazily
 *  recorded on first consent so the Connected apps list has a name. */
export async function ensureClient(db: Db, clientId: string, name: string, redirectUris: string[]): Promise<OAuthClientRow> {
  const existing = await loadClient(db, clientId)
  // Only PRE-APPROVED uris are ever persisted by ensureClient — a consent flow
  // must not widen a client's allowlist (the DCR endpoint is the only registrar
  // of foreign redirects, and those still need the user's explicit consent).
  const clean = redirectUris.filter((u) => isPreapprovedRedirect(u))
  if (existing) {
    const uris = new Set([...(JSON.parse(existing.redirect_uris) as string[]).filter((u) => isPreapprovedRedirect(u)), ...clean])
    await db.execute('UPDATE mcp_oauth_clients SET redirect_uris = ? WHERE id = ?', [JSON.stringify([...uris]), clientId])
    return { ...existing, redirect_uris: JSON.stringify([...uris]) }
  }
  const now = new Date().toISOString()
  await db.execute(
    'INSERT INTO mcp_oauth_clients (id, name, redirect_uris, client_id_document, user_id, created_at, first_seen_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
    [clientId, name.slice(0, 120), JSON.stringify(clean.slice(0, 20)), /^https:\/\//.test(clientId) ? clientId : null, now, now],
  )
  return { id: clientId, name: name.slice(0, 120), redirect_uris: JSON.stringify(clean.slice(0, 20)), client_id_document: /^https:\/\//.test(clientId) ? clientId : null, user_id: null, created_at: now, first_seen_at: now }
}

// --- authorization codes ----------------------------------------------------------------

export interface MintedCode {
  code: string
  codeId: string
  expiresAt: string
}

export async function mintAuthorizationCode(
  db: Db,
  input: {
    clientId: string
    userId: string
    grantId: string
    codeChallenge: string
    redirectUri: string
    resource: string
  },
): Promise<MintedCode> {
  const code = 'hac_' + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
  const now = new Date()
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString()
  await db.execute(
    `INSERT INTO mcp_oauth_codes (id, code_hash, client_id, user_id, grant_id, code_challenge, code_challenge_method, redirect_uri, resource, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'S256', ?, ?, ?, ?)`,
    [uuid(), await sha256Hex(code), input.clientId, input.userId, input.grantId, input.codeChallenge, input.redirectUri, input.resource, expiresAt, now.toISOString()],
  )
  return { code, codeId: code, expiresAt }
}

export interface CodeRow {
  id: string
  client_id: string
  user_id: string
  grant_id: string
  code_challenge: string
  redirect_uri: string
  resource: string
  expires_at: string
  used_at: string | null
}

/** Consume a code: single-use (the UPDATE's WHERE does the atomic burn — a
 *  replay finds used_at set and fails). Returns the row only on the first use. */
export async function consumeAuthorizationCode(db: Db, code: string, clientId: string): Promise<CodeRow | null> {
  const hash = await sha256Hex(code)
  const res = await db.execute(
    'UPDATE mcp_oauth_codes SET used_at = ? WHERE code_hash = ? AND client_id = ? AND used_at IS NULL',
    [new Date().toISOString(), hash, clientId],
  )
  if (res.changes === 0) return null
  const rows = await db.query<CodeRow>('SELECT * FROM mcp_oauth_codes WHERE code_hash = ? AND client_id = ?', [hash, clientId])
  const row = rows[0]
  if (!row) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) return null // expired — already burned above; caller gets null
  return row
}

/** PKCE S256 verification: challenge == BASE64URL(SHA256(verbatim verifier)). */
export async function pkceMatches(challenge: string, verifier: string): Promise<boolean> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const b64 = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return b64 === challenge
}

// --- tokens ----------------------------------------------------------------------------

export interface TokenPair {
  accessToken: string
  refreshToken: string
  accessExpiresAt: string
  tokenId: string
}

function mintSecret(prefix: string): string {
  return prefix + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
}

export async function issueTokenPair(db: Db, input: { userId: string; clientId: string; grantId: string }): Promise<TokenPair> {
  const accessToken = mintSecret('hat_')
  const refreshToken = mintSecret('hrt_')
  const now = new Date()
  const id = uuid()
  const family = uuid()
  await db.execute(
    `INSERT INTO mcp_oauth_tokens (id, user_id, client_id, grant_id, access_hash, refresh_hash, refresh_family, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.userId, input.clientId, input.grantId, await sha256Hex(accessToken), await sha256Hex(refreshToken), family, new Date(now.getTime() + ACCESS_TTL_MS).toISOString(), now.toISOString()],
  )
  // tokenId is the ROW id (the E2E round caught the refresh-token VALUE leaking
  // here, which silently broke the rotation-time family copy in rotateRefreshToken)
  return { accessToken, refreshToken, accessExpiresAt: new Date(now.getTime() + ACCESS_TTL_MS).toISOString(), tokenId: id }
}

/** Refresh rotation with reuse detection (spec §10.1): a VALID refresh token is
 *  rotated (new pair, old hashes cleared, family kept); a REPLAYED one (row
 *  exists but refresh_hash no longer matches — already rotated) revokes the
 *  whole family and fails. */
export async function rotateRefreshToken(db: Db, refreshToken: string): Promise<TokenPair | { error: 'invalid_grant' }> {
  const hash = await sha256Hex(refreshToken)
  const rows = await db.query<{ id: string; user_id: string; client_id: string; grant_id: string; refresh_family: string; revoked_at: string | null }>(
    'SELECT id, user_id, client_id, grant_id, refresh_family, revoked_at FROM mcp_oauth_tokens WHERE refresh_hash = ?',
    [hash],
  )
  if (rows.length > 0) {
    const row = rows[0]
    if (row.revoked_at) return { error: 'invalid_grant' }
    const fresh = await issueTokenPair(db, { userId: row.user_id, clientId: row.client_id, grantId: row.grant_id })
    // keep the family across rotations (the fresh row joins the issuing row's chain)
    await db.execute('UPDATE mcp_oauth_tokens SET refresh_family = (SELECT refresh_family FROM mcp_oauth_tokens WHERE id = ?) WHERE id = ?', [row.id, fresh.tokenId])
    // rotate: the old refresh hash moves to prev_refresh_hash (replay detection),
    // and the old pair RETIRES with it — one live pair per row (the comment
    // always said so; the E2E round caught the code not doing it). access_hash
    // is NOT NULL + UNIQUE, so retirement rides revoked_at (the row keeps its
    // hashes for the replay ledger; authenticateAccessToken + the live-hash
    // lookup both refuse revoked rows).
    await db.execute(
      'UPDATE mcp_oauth_tokens SET refresh_hash = NULL, prev_refresh_hash = ?, revoked_at = ?, rotated_at = ?, expires_at = ? WHERE id = ?',
      [hash, new Date().toISOString(), new Date().toISOString(), new Date(Date.now() + REFRESH_TTL_MS).toISOString(), row.id],
    )
    return fresh
  }
  // Not the live hash — is it a REPLAY of an already-rotated token? The row that
  // once carried it kept the hash in prev_refresh_hash: a match means somebody is
  // reusing a rotated refresh token → revoke the ENTIRE family (spec §10.1),
  // killing every pair ever issued in that chain.
  const replayed = await db.query<{ id: string; refresh_family: string; revoked_at: string | null }>(
    'SELECT id, refresh_family, revoked_at FROM mcp_oauth_tokens WHERE prev_refresh_hash = ?',
    [hash],
  )
  if (replayed.length > 0) {
    const nowIso = new Date().toISOString()
    await db.execute('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE refresh_family = ? AND revoked_at IS NULL', [nowIso, replayed[0].refresh_family])
    return { error: 'invalid_grant' }
  }
  return { error: 'invalid_grant' }
}

/** Revoke one token pair (RFC 7009): by access OR refresh token. Always 200. */
export async function revokeTokenValue(db: Db, token: string): Promise<void> {
  const hash = await sha256Hex(token)
  await db.execute('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE access_hash = ? OR refresh_hash = ?', [new Date().toISOString(), hash, hash])
}

/** The OAuth leg of the /mcp authenticate path: an access-token hash resolves to
 *  the grant + live state, exactly like a PAT (spec: both end in the same
 *  permission engine). */
export async function authenticateAccessToken(db: Db, accessToken: string): Promise<{ grantId: string; userId: string; tokenId: string } | null> {
  if (!accessToken.startsWith('hat_')) return null
  const hash = await sha256Hex(accessToken)
  const rows = await db.query<{ id: string; user_id: string; grant_id: string; expires_at: string; revoked_at: string | null }>(
    'SELECT id, user_id, grant_id, expires_at, revoked_at FROM mcp_oauth_tokens WHERE access_hash = ?',
    [hash],
  )
  if (!rows.length) return null
  const row = rows[0]
  if (row.revoked_at) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) return null
  return { grantId: row.grant_id, userId: row.user_id, tokenId: row.id }
}

/** Best-effort usage stamp for OAuth access tokens (the PAT twin). */
export async function stampOAuthUsed(db: Db, tokenId: string): Promise<void> {
  try {
    await db.execute('UPDATE mcp_oauth_tokens SET last_used_at = ? WHERE id = ?', [new Date().toISOString(), tokenId])
  } catch {
    // never fail a request over a usage stamp
  }
}

// --- connected-app grants ----------------------------------------------------------------

/** Create the connected-app grant at consent time (kind='oauth'). */
export async function createOAuthGrant(db: Db, userId: string, clientName: string, input: GrantInput): Promise<string> {
  const id = await createGrant(db, userId, input)
  await db.execute('UPDATE mcp_grants SET kind = ?, client_name = ? WHERE id = ?', ['oauth', clientName.slice(0, 120), id])
  return id
}

/** List connected apps (the Settings §7.4 view). */
export async function listConnectedApps(db: Db, userId: string): Promise<Array<{ grantId: string; clientId: string; name: string; lastUsed: string | null; revoked: boolean; expiresAt: string | null }>> {
  const rows = await db.query<{ grant_id: string; client_id: string; client_name: string | null; last_used: string | null; revoked_at: string | null; expires_at: string | null }>(
    `SELECT t.grant_id, t.client_id, g.client_name, MAX(t.last_used_at) AS last_used, g.revoked_at, g.expires_at
     FROM mcp_oauth_tokens t JOIN mcp_grants g ON g.id = t.grant_id
     WHERE t.user_id = ? AND g.kind = 'oauth'
     GROUP BY t.grant_id ORDER BY last_used DESC`,
    [userId],
  )
  return rows.map((r) => ({ grantId: r.grant_id, clientId: r.client_id, name: r.client_name ?? 'App', lastUsed: r.last_used, revoked: r.revoked_at != null, expiresAt: r.expires_at }))
}

/** The engine-ready grant for an OAuth token (the same engine as PATs). */
export async function grantForOAuth(db: Db, userId: string, grantId: string): Promise<McpGrant | null> {
  return loadGrant(db, userId, grantId)
}
