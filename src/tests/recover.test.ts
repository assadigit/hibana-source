import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser, stubAuthNetwork } from './helpers'
import { createApp } from '../app'
import { createSession } from '../auth/sessions'
import { createRecoveryCode, RECOVERY_CODE_MAX_ATTEMPTS, RESEND_COOLDOWN_MS } from '../services/recover'
import type { Db } from '../db/types'

// Password recovery (0076 — the 6-digit OTP channel beside the link flow):
// /api/auth/recover/request mints + mails a 6-digit code (60s cooldown),
// /api/auth/recover/confirm is the ONE-STEP form (code + new password) that burns
// the code atomically, swaps the password, kills every old session and signs the
// browser straight in. Mirrors verification.test.ts (the code side) + the reset
// cases in registration.test.ts (the password side).

function makeApp(db: Db, over: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    db,
    isProd: false,
    github: { owner: 'x', repo: 'y', token: '' },
    emailKey: 'test-key',
    openRegistration: true,
    captchaSecretKey: 'test-secret',
    assets: undefined,
    ...over,
  })
}

const post = (path: string, body: unknown) =>
  new Request('http://local' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://local' },
    body: JSON.stringify(body),
  })

const hx = (path: string, body: unknown) =>
  new Request('http://local' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'HX-Request': 'true', Origin: 'http://local' },
    body: JSON.stringify(body),
  })

/** Extracts the 6-digit recovery code from the last captured email — the
 *  lastVerificationCode pattern at 6 digits (the bare 6-digit text node between
 *  tags; a naive /\d{6}/ would false-match hex palette colors like #3A3226). */
function lastRecoveryCode(net: { calls: { url: string; body?: { html?: string } }[] }): string {
  const mail = [...net.calls].reverse().find((c) => c.url.includes('api.resend.com'))
  const m = (mail?.body?.html ?? '').match(/>(\d{6})</)
  if (!m) throw new Error('no 6-digit code in captured email')
  return m[1]
}

const REQUEST = '/api/auth/recover/request'
const CONFIRM = '/api/auth/recover/confirm'

describe('password recovery codes (0076 — the 6-digit OTP channel)', () => {
  it('createRecoveryCode emits uniform 6-digit codes and stores only the hash', async () => {
    const { db, close } = makeTestDb()
    try {
      const userId = await makeUser(db)
      const seen = new Set<string>()
      for (let i = 0; i < 40; i++) {
        const code = await createRecoveryCode(db, userId)
        expect(code).toMatch(/^\d{6}$/)
        seen.add(code)
      }
      // 40 draws over 10^6 codes — collisions are possible but rare; distinctness is
      // a sanity signal, not the pin (the pin is the shape).
      expect(seen.size).toBeGreaterThan(30)
      const rows = await db.query<{ code_hash: string; attempts: number; used_at: string | null }>(
        'SELECT code_hash, attempts, used_at FROM password_recovery_codes',
      )
      expect(rows).toHaveLength(40)
      for (const r of rows) expect(r.code_hash).not.toMatch(/^\d{6}$/) // hashed, never raw
    } finally {
      close()
    }
  })

  it('a prior pending code is marked used when a new one is minted', async () => {
    const { db, close } = makeTestDb()
    try {
      const userId = await makeUser(db)
      await createRecoveryCode(db, userId)
      await createRecoveryCode(db, userId)
      const rows = await db.query<{ used_at: string | null }>(
        'SELECT used_at FROM password_recovery_codes ORDER BY created_at',
      )
      expect(rows).toHaveLength(2)
      expect(rows[0].used_at).not.toBeNull() // older row burned
      expect(rows[1].used_at).toBeNull() // exactly one pending
    } finally {
      close()
    }
  })
})

describe('the full one-step recovery round (request → confirm → signed in)', () => {
  it('mints + mails the code, then confirm swaps the password and auto-logins', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      const oldToken = await createSession(db, a)

      // 1. request → the one-step confirm form swaps in (htmx) with the expiry note
      const req = await app.fetch(hx(REQUEST, { email: user[0].email }))
      expect(req.status).toBe(200)
      const reqHtml = await req.text()
      expect(reqHtml).toContain('id="recover-confirm"')
      expect(reqHtml).toContain('hx-post="/api/auth/recover/confirm"')
      expect(reqHtml).toContain('name="code"')
      expect(reqHtml).toContain('name="password"')
      expect(reqHtml).toContain('expires in 15 minutes')
      expect(reqHtml).toContain(`Recovery code sent to <b>${user[0].email}</b>`)

      // 2. the email is branded, bilingual, and logs kind='recover'
      const code = lastRecoveryCode(net)
      const mail = net.calls.find((c) => c.url.includes('api.resend.com'))
      expect((mail?.body?.subject ?? '')).toContain('Password recovery')
      const logs = await db.query<{ kind: string; status: string }>('SELECT kind, status FROM email_log')
      expect(logs).toHaveLength(1)
      expect(logs[0].kind).toBe('recover')
      expect(logs[0].status).toBe('sent')

      // 3. ONE-STEP confirm: code + new password together → password changed + cookie
      const done = await app.fetch(hx(CONFIRM, { email: user[0].email, code, password: 'brandnewpass99' }))
      expect(done.status).toBe(200)
      const doneHtml = await done.text()
      expect(doneHtml).toContain('Password changed')
      expect(doneHtml).toContain(`location.href = '/app'`)
      const cookie = (done.headers.get('set-cookie') ?? '').split(';')[0]
      expect(cookie.startsWith('__Host-hibana_session=')).toBe(true) // auto-login (Q5)

      // 4. the fresh cookie really is a live session
      const me = await app.fetch(new Request('http://local/api/auth/me', { headers: { Cookie: cookie } }))
      expect(me.status).toBe(200)

      // 5. the OLD session is revoked (recovery kills every session)
      const oldMe = await app.fetch(new Request('http://local/api/auth/me', { headers: { Cookie: `__Host-hibana_session=${oldToken}` } }))
      expect(oldMe.status).toBe(401)

      // 6. the password really changed: old fails, new works
      const badLogin = await app.fetch(post('/api/auth/login', { login: user[0].email, password: 'test-password-123' }))
      expect(badLogin.status).toBe(401)
      const goodLogin = await app.fetch(post('/api/auth/login', { login: user[0].email, password: 'brandnewpass99' }))
      expect(goodLogin.status).toBe(200)
    } finally {
      net.restore()
      close()
    }
  })

  it('Persian digits in the code field are normalized (the F-M20 contract at 6 digits)', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      await app.fetch(post(REQUEST, { email: user[0].email }))
      const faDigits = '۰۱۲۳۴۵۶۷۸۹'
      const fa = lastRecoveryCode(net).split('').map((d) => faDigits[Number(d)]).join('')
      const res = await app.fetch(post(CONFIRM, { email: user[0].email, code: fa, password: 'brandnewpass99' }))
      expect(res.status).toBe(200)
      expect(res.headers.get('set-cookie')).toContain('__Host-hibana_session=')
    } finally {
      net.restore()
      close()
    }
  })

  it('atomic single-use: a second confirm with the same code cannot double-spend', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      await app.fetch(post(REQUEST, { email: user[0].email }))
      const code = lastRecoveryCode(net)

      const first = await app.fetch(post(CONFIRM, { email: user[0].email, code, password: 'brandnewpass99' }))
      expect(first.status).toBe(200)
      const cookie1 = (first.headers.get('set-cookie') ?? '').split(';')[0]

      // the replay: same code, same form → the generic failure, never a second session
      const replay = await app.fetch(post(CONFIRM, { email: user[0].email, code, password: 'anotherpass77' }))
      expect(replay.status).toBe(400)
      expect(((await replay.json()) as { error: string }).error).toBe('invalid_code')
      expect(replay.headers.get('set-cookie')).toBeNull()

      // the burned row is used, and the FIRST cookie still works (nothing rolled back)
      const rows = await db.query<{ used_at: string | null }>('SELECT used_at FROM password_recovery_codes')
      expect(rows[0].used_at).not.toBeNull()
      const me = await app.fetch(new Request('http://local/api/auth/me', { headers: { Cookie: cookie1 } }))
      expect(me.status).toBe(200)
    } finally {
      net.restore()
      close()
    }
  })
})

describe('the guard rails (TTL, attempts, cooldown, enumeration)', () => {
  it('an expired code is refused with the generic message', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      await app.fetch(post(REQUEST, { email: user[0].email }))
      const code = lastRecoveryCode(net)
      await db.execute('UPDATE password_recovery_codes SET expires_at = ?', [new Date(Date.now() - 1000).toISOString()])
      const res = await app.fetch(post(CONFIRM, { email: user[0].email, code, password: 'brandnewpass99' }))
      expect(res.status).toBe(400)
      expect(((await res.json()) as { error: string }).error).toBe('invalid_code')
    } finally {
      net.restore()
      close()
    }
  })

  it('five wrong attempts kill the code — even the CORRECT code is dead afterwards', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      await app.fetch(post(REQUEST, { email: user[0].email }))
      const code = lastRecoveryCode(net)

      for (let i = 0; i < RECOVERY_CODE_MAX_ATTEMPTS; i++) {
        const res = await app.fetch(post(CONFIRM, { email: user[0].email, code: '000000', password: 'brandnewpass99' }))
        expect(res.status).toBe(400)
      }
      // the row invalidated at the cap → the correct code no longer works
      const dead = await app.fetch(post(CONFIRM, { email: user[0].email, code, password: 'brandnewpass99' }))
      expect(dead.status).toBe(400)

      // a resend (aged out of the cooldown) issues a FRESH code that works
      await db.execute('UPDATE password_recovery_codes SET created_at = ?', [new Date(Date.now() - RESEND_COOLDOWN_MS - 1000).toISOString()])
      await app.fetch(post(REQUEST, { email: user[0].email }))
      const fresh = lastRecoveryCode(net)
      expect(fresh).not.toBe(code)
      const ok = await app.fetch(post(CONFIRM, { email: user[0].email, code: fresh, password: 'brandnewpass99' }))
      expect(ok.status).toBe(200)
    } finally {
      net.restore()
      close()
    }
  })

  it('the 60s resend cooldown mints nothing on an immediate second request', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      await app.fetch(post(REQUEST, { email: user[0].email }))
      const first = lastRecoveryCode(net)
      const sent1 = net.calls.filter((c) => c.url.includes('api.resend.com')).length

      // immediate second request → SAME generic {ok:true}, but NO new row + NO send
      const res = await app.fetch(post(REQUEST, { email: user[0].email }))
      expect(res.status).toBe(200)
      expect(((await res.json()) as { ok: boolean }).ok).toBe(true)
      const rows = await db.query('SELECT id FROM password_recovery_codes')
      expect(rows).toHaveLength(1)
      expect(net.calls.filter((c) => c.url.includes('api.resend.com')).length).toBe(sent1)

      // aged past the cooldown → a fresh code is minted + mailed
      await db.execute('UPDATE password_recovery_codes SET created_at = ?', [new Date(Date.now() - RESEND_COOLDOWN_MS - 1000).toISOString()])
      const again = await app.fetch(post(REQUEST, { email: user[0].email }))
      expect(again.status).toBe(200)
      expect(net.calls.filter((c) => c.url.includes('api.resend.com')).length).toBe(sent1 + 1)
      expect(lastRecoveryCode(net)).not.toBe(first)
    } finally {
      net.restore()
      close()
    }
  })

  it('known and unknown emails get IDENTICAL responses — no account enumeration', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])

      const known = await app.fetch(post(REQUEST, { email: user[0].email }))
      const ghost = await app.fetch(post(REQUEST, { email: 'ghost@test.dev' }))
      expect(known.status).toBe(ghost.status)
      expect(await known.json()).toEqual(await ghost.json())

      // htmx: the same panel shape, echoing only the TYPED address (split/join = every
      // occurrence — the visible <b> and the hidden input field both carry it)
      const knownHx = await app.fetch(hx(REQUEST, { email: user[0].email }))
      const ghostHx = await app.fetch(hx(REQUEST, { email: 'ghost@test.dev' }))
      const k = await knownHx.text()
      const g = await ghostHx.text()
      expect(k.split(user[0].email).join('X')).toBe(g.split('ghost@test.dev').join('X'))

      // nothing was minted for the ghost
      const rows = await db.query('SELECT id FROM password_recovery_codes')
      expect(rows).toHaveLength(1) // only the known user's code

      // confirm with a ghost email → the SAME generic failure as a wrong code
      const ghostConfirm = await app.fetch(post(CONFIRM, { email: 'ghost@test.dev', code: '123456', password: 'brandnewpass99' }))
      const wrongCode = await app.fetch(post(CONFIRM, { email: user[0].email, code: '000000', password: 'brandnewpass99' }))
      expect(ghostConfirm.status).toBe(wrongCode.status)
      expect(((await ghostConfirm.json()) as { error: string }).error).toBe('invalid_code')
      expect(((await wrongCode.json()) as { error: string }).error).toBe('invalid_code')
    } finally {
      net.restore()
      close()
    }
  })

  it('a provider failure answers a generic message; the detail lives in email_log only', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork({ resendOk: false })
    try {
      const a = await makeUser(db)
      const b = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      const userB = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [b])

      const res = await app.fetch(post(REQUEST, { email: user[0].email }))
      expect(res.status).toBe(502)
      expect(((await res.json()) as { error: string }).error).toBe('email_failed')

      // htmx: a generic fragment — never the Resend provider body (a SECOND account:
      // the first mint now sits inside its 60s cooldown — the failed send still minted
      // a row, so an immediate retry for the SAME account rides the cooldown instead)
      const htmxRes = await app.fetch(hx(REQUEST, { email: userB[0].email }))
      expect(htmxRes.status).toBe(200)
      const text = await htmxRes.text()
      expect(text).toContain('class="error"')
      expect(text).toContain("couldn't send the recovery code")
      expect(text).not.toContain('api.resend.com')
      expect(text).not.toContain('500')

      // the failure reason IS in email_log (ops-only) — one row per failed send
      const logs = await db.query<{ kind: string; status: string; error: string | null }>('SELECT kind, status, error FROM email_log')
      expect(logs).toHaveLength(2)
      for (const row of logs) {
        expect(row.kind).toBe('recover')
        expect(row.status).toBe('failed')
        expect(row.error).toContain('Resend')
      }
    } finally {
      net.restore()
      close()
    }
  })

  it('the shared auth limiter throttles after 30 requests in the window (429 JSON / fragment htmx)', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const app = makeApp(db)
      for (let i = 0; i < 30; i++) {
        const res = await app.fetch(post(REQUEST, { email: 'ghost@test.dev' }))
        expect(res.status).toBe(200)
      }
      const limited = await app.fetch(post(REQUEST, { email: 'ghost@test.dev' }))
      expect(limited.status).toBe(429)
      expect(((await limited.json()) as { error: string }).error).toBe('rate_limited')

      const limitedHx = await app.fetch(hx(REQUEST, { email: 'ghost@test.dev' }))
      expect(limitedHx.status).toBe(200) // 2xx fragment — htmx drops 4xx bodies
      expect(await limitedHx.text()).toContain('Too many attempts')
      expect(limitedHx.headers.get('HX-Retarget')).toBe('#recover-msg-req')
    } finally {
      net.restore()
      close()
    }
  })

  it('htmx error retarget: failures land in the section message <p>, the form survives', async () => {
    const { db, close } = makeTestDb()
    const net = stubAuthNetwork()
    try {
      const a = await makeUser(db)
      const app = makeApp(db)
      const user = await db.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [a])
      await app.fetch(post(REQUEST, { email: user[0].email })) // mint + send (code unused below)

      // confirm failure → retargeted into #recover-msg-conf (the one-step form's slot)
      const bad = await app.fetch(hx(CONFIRM, { email: user[0].email, code: '000000', password: 'brandnewpass99' }))
      expect(bad.status).toBe(200)
      expect(bad.headers.get('HX-Retarget')).toBe('#recover-msg-conf')
      expect(bad.headers.get('HX-Reswap')).toBe('innerHTML')
      expect(await bad.text()).toContain('invalid or expired')

      // a malformed request body → the request form's own slot
      const badEmail = await app.fetch(hx(REQUEST, { email: 'not-an-email' }))
      expect(badEmail.status).toBe(200)
      expect(badEmail.headers.get('HX-Retarget')).toBe('#recover-msg-req')
      expect(await badEmail.text()).toContain('valid email')

      // a 5-digit code → the confirm-validation message
      const badCode = await app.fetch(hx(CONFIRM, { email: user[0].email, code: '12345', password: 'brandnewpass99' }))
      expect(badCode.status).toBe(200)
      expect(badCode.headers.get('HX-Retarget')).toBe('#recover-msg-conf')
      expect(await badCode.text()).toContain('6-digit code and a password')
    } finally {
      net.restore()
      close()
    }
  })
})
