// e2e/mcp/lib/core.mjs — the shared machinery of the MCP E2E suite.
//
// TEST-SPEC: HIBANA-MCP-E2E-TEST-SPEC.md §16 — one command, evidence per scenario,
// tokens redacted everywhere, non-zero exit on failure, safe to run twice.
//
// This file is TEST TOOLING ONLY: it is never part of the production bundle
// (nothing in e2e/ is imported by src/, and the build only wires public/).

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// ─────────────────────────────────────────────────────────────────────────────
// The run context (created once by run.mjs)
// ─────────────────────────────────────────────────────────────────────────────

export class Ctx {
  constructor(opts) {
    this.target = opts.target // 'local' | 'dev' | 'prod-smoke'
    this.baseUrl = opts.baseUrl // no trailing slash
    this.runId = opts.runId // short id, unique per run
    this.repoRoot = opts.repoRoot
    this.evidenceDir = opts.evidenceDir
    this.screenshotDir = opts.screenshotDir
    this.timeoutMs = opts.timeoutMs ?? 30_000
    this.results = [] // { id, what, expected, actual, status, reason?, evidence? }
    this.capture = [] // evidence lines for the scenario being recorded
    this.tokensSeen = new Set() // every secret value ever seen, for redaction
    this._meta = {} // secret -> { kind, last4 }
    this.startTime = Date.now()
    this.users = {} // role -> { id, email, password }
    this.state = {} // scratch space shared by groups (seed manifest, grant ids…)
  }

  // ---- secrets bookkeeping ----------------------------------------------------
  /** Register a secret so every later evidence write redacts it. */
  secret(value, kind = 'token') {
    if (!value) return value
    const s = String(value)
    this.tokensSeen.add(s)
    this._meta[s] = { kind, last4: s.slice(-4) }
    return value
  }

  // ---- evidence ---------------------------------------------------------------
  /** Record one wire line for the current scenario (redacted when flushed). */
  log(direction, detail) {
    let copy
    try { copy = JSON.parse(JSON.stringify(detail)) } catch { copy = String(detail) }
    this.capture.push({ at: new Date().toISOString(), direction, detail: copy })
  }

  /** Finish a scenario: write its evidence file and push the result row. */
  rec(id, row) {
    const status = row.status
    const file = join(this.evidenceDir, `${id}.json`)
    const body = {
      id,
      what: row.what,
      expected: row.expected,
      actual: row.actual,
      status,
      reason: row.reason ?? null,
      target: this.target,
      runId: this.runId,
      captured: this.redact(this.capture),
    }
    writeFileSync(file, JSON.stringify(body, null, 2))
    this.results.push({
      id, what: row.what, expected: row.expected, actual: row.actual, status,
      reason: row.reason ?? null,
      evidence: `docs/mcp/e2e/evidence/${this.target}-${this.runId}/${id}.json`,
    })
    this.capture = []
    const mark = status === 'PASS' ? ' ok ' : status === 'FAIL' ? 'FAIL' : '----'
    console.log(`  [${mark}] ${id} — ${row.what}${status !== 'PASS' ? `  (${status}${row.reason ? ': ' + row.reason : ''})` : ''}`)
    return status
  }

  /** PASS shorthand. */
  pass(id, what, expected, actual) { return this.rec(id, { what, expected, actual, status: 'PASS' }) }
  fail(id, what, expected, actual, reason) { return this.rec(id, { what, expected, actual, status: 'FAIL', reason }) }
  notRun(id, what, reason) { return this.rec(id, { what, expected: '(see the test spec)', actual: 'NOT RUN', status: 'NOT RUN', reason }) }

  /** Assert helper: records PASS/FAIL for `id` from a boolean. */
  check(id, what, expected, cond, actualText) {
    if (cond) return this.pass(id, what, expected, actualText ?? 'as expected')
    return this.fail(id, what, expected, actualText ?? 'did not match', 'assertion failed')
  }

  // ---- redaction --------------------------------------------------------------
  redact(value) {
    const seen = new Set()
    const walk = (v) => {
      if (typeof v === 'string') return redactString(v, this.tokensSeen, this._meta)
      if (Array.isArray(v)) return v.map(walk)
      if (v && typeof v === 'object') {
        if (seen.has(v)) return '[circular]'
        seen.add(v)
        const out = {}
        for (const [k, val] of Object.entries(v)) out[k] = walk(val)
        return out
      }
      return v
    }
    return walk(value)
  }

  summary() {
    const by = { PASS: 0, FAIL: 0, 'NOT RUN': 0 }
    for (const r of this.results) by[r.status] += 1
    return by
  }
}

/** Replace every registered secret inside a string. Unregistered hib_/hat_ values
 *  (e.g. a token that only appeared inside a response body) are masked by prefix. */
function redactString(s, secrets, meta) {
  let out = s
  for (const secret of secrets) {
    const m = meta[secret]
    const label = m ? `${m.kind}****${m.last4}` : `secret****${secret.slice(-4)}`
    out = out.split(secret).join(label)
  }
  // Belt and braces: any remaining hib_/hat_ shaped value.
  out = out.replace(/\b(hib|hat)_[A-Za-z0-9_-]{10,}\b/g, (m) => `${m.slice(0, 4)}****${m.slice(-4)}`)
  // Session cookies captured in headers.
  out = out.replace(/(__Host-hibana_session=)[^;"\s]+/g, '$1****redacted')
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP helpers (the web app surface: session cookie + Origin for the CSRF gate)
// ─────────────────────────────────────────────────────────────────────────────

export class WebClient {
  constructor(ctx, baseUrl) {
    this.ctx = ctx
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.cookie = null
  }

  async login(login, password) {
    const res = await this.fetch('/api/auth/login', { method: 'POST', body: { login, password } })
    if (res.status !== 200) throw new Error(`login failed (${res.status}): ${JSON.stringify(res.body).slice(0, 300)}`)
    this.ctx.log('login', { login, status: res.status, body: res.body })
    return res.body.user ?? res.body
  }

  logout() { this.cookie = null }

  async fetch(path, { method = 'GET', body, headers = {}, rawBody = false } = {}) {
    const url = path.startsWith('http') ? path : this.baseUrl + path
    const h = {
      Accept: 'application/json',
      Origin: this.baseUrl,
      Referer: this.baseUrl + '/',
      ...headers,
    }
    if (this.cookie) h.Cookie = this.cookie
    if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json'
    const payload = body === undefined ? undefined : rawBody ? body : JSON.stringify(body)
    const res = await fetch(url, {
      method,
      headers: h,
      body: payload,
      redirect: 'manual',
      signal: AbortSignal.timeout(this.ctx.timeoutMs),
    })
    const setCookie = res.headers.getSetCookie?.() ?? []
    for (const c of setCookie) {
      const m = /^(__Host-hibana_session=[^;]+)/.exec(c)
      if (m) this.cookie = m[1]
    }
    let parsed = null
    const text = await res.text()
    try { parsed = text ? JSON.parse(text) : null } catch { parsed = { _raw: text.slice(0, 2000) } }
    this.ctx.log('http', { method, path, status: res.status, location: res.headers.get('location') ?? null, requestBody: body, response: parsed })
    return { status: res.status, headers: res.headers, body: parsed, text }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Small utilities
// ─────────────────────────────────────────────────────────────────────────────

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function shortId() {
  return Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6)
}

/** Random password for throwaway users (kept in memory only, redacted in evidence). */
export function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return 'e2e-' + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
}

export function ensureDir(dir) { mkdirSync(dir, { recursive: true }) }
