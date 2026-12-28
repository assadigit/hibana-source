import type { Db } from '../db/types'
import { uuid } from '../lib/ids'
import { timingSafeEqualStr } from '../lib/crypto'
import { sha256Hex } from './reset'

// Email-code password RECOVERY (migration 0076 — the approved 6-digit OTP flow).
// The SECOND recovery channel beside the link flow (routes/reset.ts): a 6-digit code
// is mailed, and ONE-STEP confirm (code + new password on one form) changes the
// password AND signs the browser straight in. 6 digits — NOT the signup code's 4 —
// because the risk tier is account takeover (Q2): 10^6 codes, a 15-minute TTL, a
// 5-attempt cap and a 60s resend cooldown make brute force impractical while
// keeping the UX fast. The code is hashed at rest (same guarantee as reset tokens
// and signup codes), and exactly one row per user is pending at a time (the
// createEmailCode precedent: prior pending rows are marked used when a new code
// is minted).

const RECOVERY_CODE_TTL_MS = 15 * 60 * 1000
export const RECOVERY_CODE_MAX_ATTEMPTS = 5
export const RESEND_COOLDOWN_MS = 60 * 1000

type RecoverResult = 'ok' | 'invalid' | 'expired' | 'too_many_attempts'

interface RecoveryRow {
  id: string
  code_hash: string
  attempts: number
  created_at: string
  expires_at: string
}

function markUsed(db: Db, id: string): Promise<unknown> {
  return db.execute('UPDATE password_recovery_codes SET used_at = ? WHERE id = ?', [new Date().toISOString(), id])
}

/** Generates a fresh 6-digit code, invalidating any earlier pending one. Returns the RAW code.
 *  The unbiased generator is the createEmailCode precedent (verify.ts P2.4/F-L13),
 *  generalized from 4 to 6 digits: rejection sampling over 8 random bytes — accept
 *  values < 250 (floor(256/10)*10) so each accepted byte maps uniformly to 0-9, and
 *  re-fetch if (astronomically unlikely) fewer than 6 digits survived the rejections. */
export async function createRecoveryCode(db: Db, userId: string): Promise<string> {
  let code = ''
  while (code.length < 6) {
    const randBytes = crypto.getRandomValues(new Uint8Array(8))
    for (let i = 0; i < randBytes.length && code.length < 6; i++) {
      if (randBytes[i] < 250) code += randBytes[i] % 10 // 250 = floor(256/10)*10 → uniform
    }
  }
  const hash = await sha256Hex(code)
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    tx.sql('UPDATE password_recovery_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId])
    tx.sql(
      'INSERT INTO password_recovery_codes (id, user_id, code_hash, attempts, created_at, expires_at) VALUES (?, ?, ?, 0, ?, ?)',
      [uuid(), userId, hash, now, new Date(Date.now() + RECOVERY_CODE_TTL_MS).toISOString()],
    )
  })
  return code
}

/** Checks a submitted code against the user's latest pending recovery row — the
 *  verifyEmailCode contract at 6 digits. Side effects: wrong attempts count up
 *  (and invalidate the row at the cap); expiry/over-limit invalidate; on a MATCH
 *  the row burns via the SEC-5 atomic conditional UPDATE whose rowcount decides —
 *  single-use under concurrency, the reset.ts token-burn pattern (two racing
 *  requests with the same correct code: exactly one UPDATE sees used_at IS NULL
 *  and wins; the loser answers 'invalid' and never spends anything). */
export async function consumeRecoveryCode(db: Db, userId: string, code: string): Promise<RecoverResult> {
  const rows = await db.query<RecoveryRow>(
    'SELECT * FROM password_recovery_codes WHERE user_id = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1',
    [userId],
  )
  if (rows.length === 0) return 'invalid'
  const row = rows[0]
  if (row.attempts >= RECOVERY_CODE_MAX_ATTEMPTS) {
    await markUsed(db, row.id)
    return 'too_many_attempts'
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await markUsed(db, row.id)
    return 'expired'
  }
  const hash = await sha256Hex(code)
  // Constant-time compare (the P2.3/F-L12 discipline): both sides are SHA-256 hex
  // (64 chars, fixed length) so the length-leak is not exploitable — identical to
  // verify.ts and reset.ts.
  if (!timingSafeEqualStr(hash, row.code_hash)) {
    const attempts = row.attempts + 1
    await db.execute('UPDATE password_recovery_codes SET attempts = ? WHERE id = ?', [attempts, row.id])
    if (attempts >= RECOVERY_CODE_MAX_ATTEMPTS) await markUsed(db, row.id)
    return 'invalid'
  }
  // SEC-5: the success burn is ONE atomic statement — the row dies only if it is
  // still pending AND unexpired at execution time; rowcount 1 = we exclusively own
  // it (a concurrent spend already flipped used_at and this UPDATE matches nothing).
  const burned = await db.execute(
    'UPDATE password_recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?',
    [new Date().toISOString(), row.id, new Date().toISOString()],
  )
  if (burned.changes !== 1) return 'invalid' // raced/expired between the read and the burn
  return 'ok'
}
