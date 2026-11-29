// src/services/mcp/tokens.ts — the personal access token registry (spec §5.6.1).
//
// Secrets discipline (§4): 32 CSPRNG bytes, recognizable `hib_` prefix, base64url
// body (47 chars total); only the SHA-256 hash is stored; the plaintext is
// returned exactly once at creation/rotation and never logged or audited. Auth is
// hash-then-lookup (the sessions.ts precedent — the unique index on token_hash is
// the constant-time comparator's backstop; no plaintext string is ever compared).
//
// Permissions are NOT baked into the token: authenticate() re-loads the grant +
// the master switch + the user's live status on EVERY request, so editing or
// revoking takes effect immediately (spec §4).

import { sha256Hex } from '../../lib/crypto'
import { uuid } from '../../lib/ids'
import type { Db } from '../../db/types'
import type { McpAuth, McpTokenRow } from './types'
import { TOKEN_PREFIX } from './types'
import { loadGrant, mcpEnabled } from './grants'
import { grantAlive } from './engine'

/** Mint a fresh secret: `hib_` + 43 base64url chars (32 bytes CSPRNG). */
export function mintTokenSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const raw = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return TOKEN_PREFIX + raw
}

export function isPlausibleToken(secret: string): boolean {
  // Shape gate only — never a validity claim (the hash lookup decides).
  return secret.startsWith(TOKEN_PREFIX) && secret.length === 47 && /^[\w-]+$/.test(secret)
}

export interface CreatedToken {
  tokenRowId: string
  grantId: string
  secret: string
  prefix: string
  last4: string
}

/** Create a token for a grant. The secret is returned ONCE. */
export async function createToken(db: Db, userId: string, grantId: string): Promise<CreatedToken | null> {
  const owned = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM mcp_grants WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [grantId, userId])
  if (!owned[0]?.n) return null
  const secret = mintTokenSecret()
  const hash = await sha256Hex(secret)
  const id = uuid()
  await db.execute(
    'INSERT INTO mcp_tokens (id, grant_id, user_id, token_hash, prefix, last4, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, grantId, userId, hash, secret.slice(0, 8), secret.slice(-4), new Date().toISOString()],
  )
  return { tokenRowId: id, grantId, secret, prefix: secret.slice(0, 8), last4: secret.slice(-4) }
}

/** Rotate: mint a new secret for the same grant and revoke the old one (spec
 *  §7.2 — the grant/permissions are untouched). Returns the new secret ONCE. */
export async function rotateToken(db: Db, userId: string, tokenId: string): Promise<CreatedToken | null> {
  const rows = await db.query<McpTokenRow>(
    'SELECT * FROM mcp_tokens WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    [tokenId, userId],
  )
  if (!rows.length) return null
  const fresh = await createToken(db, userId, rows[0].grant_id)
  if (!fresh) return null
  await db.execute('UPDATE mcp_tokens SET revoked_at = ? WHERE id = ?', [new Date().toISOString(), tokenId])
  return fresh
}

/** Revoke one token (immediate — the next request's hash lookup misses). */
export async function revokeToken(db: Db, userId: string, tokenId: string): Promise<boolean> {
  const res = await db.execute('UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [
    new Date().toISOString(), tokenId, userId,
  ])
  return res.changes > 0
}

/**
 * Authenticate one MCP request from its `Authorization: Bearer hib_…` secret.
 * Everything is loaded LIVE: the token row, the grant (with scope rows), the
 * master switch, and the user's ban status. Any miss → null (deny, code
 * UNAUTHENTICATED — the caller must not distinguish why, so existence never leaks).
 * `last_used_at` is stamped best-effort by the transport layer, not here (keep the
 * hot path read-only).
 */
export async function authenticate(db: Db, secret: string): Promise<McpAuth | null> {
  if (!isPlausibleToken(secret)) return null
  const hash = await sha256Hex(secret)
  const tokens = await db.query<McpTokenRow>(
    'SELECT * FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL',
    [hash],
  )
  if (!tokens.length) return null
  const token = tokens[0]
  const grant = await loadGrant(db, token.user_id, token.grant_id)
  if (!grant || grant.revokedAt !== null) return null
  // Spec §9 check 1: the GRANT's own expiry (the token row has none — S2 puts
  // expiry on the grant) — an expired grant fails the whole request closed.
  if (!grantAlive(grant, new Date())) return null
  const enabled = await mcpEnabled(db, token.user_id)
  const users = await db.query<{ banned_until: string | null }>(
    'SELECT banned_until FROM users WHERE id = ?',
    [token.user_id],
  )
  const userActive = users.length > 0 && !(users[0].banned_until !== null && (users[0].banned_until === 'forever' || new Date(users[0].banned_until).getTime() > Date.now()))
  return { token, grant, enabled, userActive }
}

/** Best-effort usage stamp (fire-and-forget from the transport). */
export async function stampUsed(db: Db, tokenId: string): Promise<void> {
  try {
    await db.execute('UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?', [new Date().toISOString(), tokenId])
  } catch {
    // never fail a request over a usage stamp
  }
}

/** List a grant's tokens for the Settings UI (masked — prefix/last4 only). */
export async function listTokens(db: Db, userId: string, grantId: string): Promise<McpTokenRow[]> {
  return db.query<McpTokenRow>(
    'SELECT * FROM mcp_tokens WHERE grant_id = ? AND user_id = ? ORDER BY created_at DESC',
    [grantId, userId],
  )
}
