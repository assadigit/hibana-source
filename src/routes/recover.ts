import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { hashPassword } from '../auth/password'
import { createSession, sessionCookieHeader } from '../auth/sessions'
import { esc, jsonBody, requestOrigin, isHtmx } from '../lib/http'
import { recoverRequestSchema, recoverConfirmSchema } from '../validation/schemas'
import { sendAndLog, recoveryCodeEmailHtml } from '../services/email'
import { clientIp, hitRateLimit, RATE_RULES } from '../services/ratelimit'
import { createRecoveryCode, consumeRecoveryCode, RESEND_COOLDOWN_MS } from '../services/recover'
import { emailLinkOrigin } from '../lib/app-url'
import type { Config, UserRow } from '../types'
import { errJson, ErrorCode } from '../lib/errors'

// Password RECOVERY via a 6-digit emailed code (migration 0076 — the approved OTP
// channel). routes/reset.ts is the template: the code is hashed in D1, 15-minute
// expiry, 5-attempt cap, 60s resend cooldown; the ONE-STEP confirm (code + new
// password on ONE form, Q3) burns the code ATOMICALLY, swaps the password, kills
// every old session and signs this browser straight in (fresh session cookie —
// Q5). The email-LINK flow (/reset.html, /api/auth/reset/*) stays untouched and
// reachable (Q1 — both channels ship).

// htmx plumbing (reset.ts's exact pattern): the request form swaps into the
// one-step confirm form; errors are retargeted into the section's inline message
// <p> (HX-Retarget) so the form survives a failed attempt. Everything goes out as
// 2xx — htmx silently drops 4xx/5xx bodies by default.
const hxError = (c: Context, text: string) => {
  c.header('HX-Retarget', c.req.path.endsWith('/recover/confirm') ? '#recover-msg-conf' : '#recover-msg-req')
  c.header('HX-Reswap', 'innerHTML')
  return c.html(`<p class="error">${text}</p>`)
}

// Spec §15 (reset.ts's own note): this route is public and unauthenticated — the
// auth limiter (30 req/60s per IP, the same shared bucket login/signup/reset ride).
export function recoverRoutes(cfg: Config) {
  const app = new Hono()
  const recoverLimiter: MiddlewareHandler = async (c, next) => {
    if (await hitRateLimit(cfg.db, RATE_RULES.auth, clientIp(c))) {
      if (isHtmx(c)) return hxError(c, 'Too many attempts — wait a minute and try again.')
      return errJson(c, ErrorCode.rate_limited)
    }
    return next()
  }
  app.use('/recover/*', recoverLimiter)

  app.post('/recover/request', async (c) => {
    const body = await jsonBody<z.infer<typeof recoverRequestSchema>>(c, recoverRequestSchema)
    if (!body) return isHtmx(c) ? hxError(c, 'Enter a valid email address.') : errJson(c, ErrorCode.invalid_input)
    const users = await cfg.db.query<UserRow>('SELECT * FROM users WHERE email = ?', [body.email.toLowerCase()])
    // Same response whether or not the email exists — never leak account existence (the
    // reset.ts contract). The swapped-in one-step panel echoes only the address the
    // user typed themselves; a cooldown hit or an unknown address still gets it.
    const sent = oneStepFormHtml(body.email)
    if (users.length === 0) return isHtmx(c) ? c.html(sent) : c.json({ ok: true })

    // 60s resend cooldown (RESEND_COOLDOWN_MS, the createEmailCode precedent): read
    // from the LAST minted code's created_at. A cooldown hit answers the SAME generic
    // panel — a distinct response (or a 429) would leak that the account exists.
    const last = await cfg.db.query<{ created_at: string }>(
      'SELECT created_at FROM password_recovery_codes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [users[0].id],
    )
    const cooled = last.length > 0 && Date.now() - new Date(last[0].created_at).getTime() < RESEND_COOLDOWN_MS
    if (!cooled) {
      const code = await createRecoveryCode(cfg.db, users[0].id)
      try {
        await sendAndLog(cfg, {
          origin: emailLinkOrigin(cfg, requestOrigin(c)),
          to: users[0].email,
          subject: 'Password recovery — بازیابی گذرواژه',
          kind: 'recover',
          title: 'بازیابی گذرواژه — Password recovery',
          bodyHtml: recoveryCodeEmailHtml(code),
        })
      } catch {
        // reset.ts's SC-9/P1-c C1 contract: PUBLIC route — generic message only; the
        // failure reason lives in email_log for ops, never in the response body.
        if (isHtmx(c)) return hxError(c, "We couldn't send the recovery code — please try again in a minute.")
        return errJson(c, ErrorCode.email_failed)
      }
    }
    return isHtmx(c) ? c.html(sent) : c.json({ ok: true })
  })

  app.post('/recover/confirm', async (c) => {
    const body = await jsonBody<z.infer<typeof recoverConfirmSchema>>(c, recoverConfirmSchema)
    if (!body) return isHtmx(c) ? hxError(c, 'Enter the 6-digit code and a password of at least 8 characters.') : errJson(c, ErrorCode.invalid_input)
    const users = await cfg.db.query<UserRow>('SELECT * FROM users WHERE email = ?', [body.email.toLowerCase()])
    // ONE generic outcome for EVERY confirm failure (unknown email, wrong code, wrong
    // code too many times, expired code, raced burn): the same message, the same JSON
    // code — nothing an attacker can enumerate with.
    const fail = () =>
      isHtmx(c) ? hxError(c, 'That code is invalid or expired — request a new one.') : errJson(c, ErrorCode.invalid_code)
    if (users.length === 0) return fail()
    const consumed = await consumeRecoveryCode(cfg.db, users[0].id, body.code)
    if (consumed !== 'ok') return fail()
    // The code is burned (SEC-5 — rowcount decided, we exclusively own the row): one
    // transaction swaps the password and kills EVERY session for the user…
    const passwordHash = await hashPassword(body.password)
    await cfg.db.transaction(async (tx) => {
      tx.sql('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, users[0].id])
      tx.sql('DELETE FROM sessions WHERE user_id = ?', [users[0].id]) // recovery revokes old sessions
    })
    // …then this browser is signed straight in (Q5 — the one-step form is the
    // account's own proof, the reset.ts auto-login contract).
    const token = await createSession(cfg.db, users[0].id)
    c.header('Set-Cookie', sessionCookieHeader(token)) // SEC-10: __Host- attrs via the ONE helper
    if (isHtmx(c)) {
      return c.html(`<section id="recover-confirm" data-recover-done="1">
        <h3>All set ✓</h3>
        <p class="ok">Password changed. Taking you to your dashboard…</p>
        <script>setTimeout(function(){ location.href = '/app' }, 1200)<\/script>
      </section>`)
    }
    return c.json({ ok: true })
  })

  return app
}

/** The one-step confirm panel the request form swaps into (Q3): the emailed code and
 *  the new password submit TOGETHER on one form — no two-step dance. The hidden
 *  email field carries the address the user typed (escaped; never a stored one). */
function oneStepFormHtml(email: string): string {
  return `<section id="recover-confirm" data-recover-sent="1">
      <h3>Check your inbox</h3>
      <p class="ok">✓ Recovery code sent to <b>${esc(email)}</b> — it expires in 15 minutes.</p>
      <form method="post" action="/api/auth/recover/confirm" hx-post="/api/auth/recover/confirm" hx-target="#recover-confirm" hx-swap="outerHTML">
        <input type="hidden" name="email" value="${esc(email)}">
        <label><span>6-digit code</span> <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6"></label>
        <label><span>New password</span> <input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
        <button type="submit">Set new password</button>
      </form>
      <p id="recover-msg-conf"></p>
      <p class="muted small">Prefer a one-time email link? <a href="/reset.html">Use the reset link instead</a></p>
    </section>`
}
