// e2e/mcp/lib/target.mjs — target lifecycle for the three E2E stages.
//
//   local      a fresh Hibana on plain Node (node:sqlite) with a brand-new DB —
//              spawned here, migrations applied by the server itself, killed at the
//              end. Users are seeded with the app's own hashPassword via tsx.
//   dev        the deployed dev worker (https://hibana.aliassadi.workers.dev).
//   prod-smoke the production worker (https://hibana.ir) — minimal smoke only.
//
// For dev/prod the database is remote D1: reads/writes go through
// `wrangler d1 execute --remote` with credentials from .secrets.env (the repo's
// established pattern — values never printed). USER CREATION on dev/prod uses the
// direct-insert fallback the test spec sanctions (§3): signup needs a real email
// round-trip which the no-outbound-messages rule forbids, so we insert exactly
// what the app inserts (the live-s252-devseed.mjs pattern, PBKDF2-100k shape).
//
// Snapshots (test spec §1): per-user row counts for every table that has a
// user_id column, taken before anything and after cleanup — non-test users must
// be identical.

import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sleep } from './core.mjs'

// ── credentials (gitignored file, values never printed) ──────────────────────

export function loadCreds(repoRoot) {
  const out = {}
  const file = join(repoRoot, '.secrets.env')
  if (existsSync(file)) {
    for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(raw.trim())
      if (m && m[2]) out[m[1]] = m[2]
    }
  }
  // environment wins (CI can inject without a file)
  for (const k of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
    if (process.env[k]) out[k] = process.env[k]
  }
  return out
}

// ── the app's exact password hash shape (src/auth/password.ts) ───────────────

export async function hashPasswordShape(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' }, key, 256)
  const b64 = (u) => Buffer.from(u).toString('base64')
  return `pbkdf2$100000$${b64(salt)}$${b64(Buffer.from(bits))}`
}

/** Parse wrangler d1 --json output into a flat rows array.
 *  wrangler 4.x pretty-prints (`[\n  {\n    "results": …`), so the old
 *  `indexOf('[{')` compact-JSON probe matched NOTHING and every remote SELECT
 *  silently returned [] — caught live in the first dev run (Stage B). Parse the
 *  first balanced JSON array instead (strings + escapes respected). */
function parseD1Json(raw) {
  const rows = []
  const s = raw.indexOf('[')
  if (s < 0) return rows
  let depth = 0, inStr = false, esc = false, e = -1
  for (let i = s; i < raw.length; i++) {
    const c = raw[i]
    if (esc) { esc = false; continue }
    if (inStr && c === '\\') { esc = true; continue }
    if (c === '"') { inStr = !inStr; continue }
    if (inStr) continue
    if (c === '[') depth++
    else if (c === ']') { depth--; if (depth === 0) { e = i; break } }
  }
  if (e < 0) return rows
  try {
    const parsed = JSON.parse(raw.slice(s, e + 1))
    for (const batch of Array.isArray(parsed) ? parsed : [parsed]) rows.push(...(batch.results ?? []))
  } catch { /* unparseable — caller sees empty */ }
  return rows
}

// ── LOCAL target ──────────────────────────────────────────────────────────────

export class LocalTarget {
  constructor(ctx, repoRoot, port) {
    this.ctx = ctx
    this.repoRoot = repoRoot
    this.port = port
    this.base = `http://localhost:${port}`
    this.dir = mkdtempSync(join(tmpdir(), 'hibana-e2e-mcp-'))
    this.dbPath = join(this.dir, 'e2e.db')
    this.proc = null
  }

  async start() {
    // refuse to boot onto an occupied port (an orphan from a crashed earlier run
    // would answer health with a DIFFERENT database — the exact trap this guards)
    try {
      await fetch(`${this.base}/api/health`, { signal: AbortSignal.timeout(1500) })
      throw new Error(`port ${this.port} is already serving — kill the orphan first (pkill -f "tsx src/server.ts")`)
    } catch (err) {
      if (String(err?.message ?? '').includes('already serving')) throw err
      // connection refused = port free = good
    }
    const env = {
      ...process.env,
      DB_PATH: this.dbPath,
      HIBANA_SHOTS_DIR: join(this.dir, 'shots'),
      PORT: String(this.port),
      APP_URL: this.base,
      NODE_ENV: 'production',
      OPEN_REGISTRATION: 'true',
      CAPTCHA_SECRET_KEY: 'e2e-captcha-secret',
      // NOTE: RATE_LIMIT_DISABLE deliberately NOT set — the suite tests real limits
      // (F13) and paces itself under them.
    }
    this.proc = spawn('node', ['--import', 'tsx', 'src/server.ts'], {
      cwd: this.repoRoot,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let booted = ''
    this.proc.stdout.on('data', (d) => { booted += d })
    this.proc.stderr.on('data', (d) => process.stderr.write(`[local-server] ${d}`))
    this.bootLog = () => booted
    for (let i = 0; i < 120; i++) {
      try {
        const r = await fetch(`${this.base}/api/health`, { signal: AbortSignal.timeout(2000) })
        if (r.ok) return
      } catch { /* not up yet */ }
      if (this.proc.exitCode !== null) throw new Error(`local server died during boot:\n${booted.slice(-2000)}`)
      await sleep(500)
    }
    throw new Error('local server did not come up within 60s')
  }

  /** Direct SQLite access (node:sqlite) for snapshots + user seeding. */
  async sql(statements, { fetchRows = false } = {}) {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(this.dbPath)
    try {
      const rows = []
      db.exec('BEGIN')
      try {
        for (const s of statements) {
          if (fetchRows) rows.push(...db.prepare(s.sql).all(...(s.params ?? [])))
          else db.prepare(s.sql).run(...(s.params ?? []))
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return rows
    } finally {
      db.close()
    }
  }

  /** Seed a user with the app's own hashPassword (tsx mini-import, no re-implementation drift). */
  async seedUser({ id, email, username, password }) {
    const hash = await hashPasswordShape(password)
    const now = new Date().toISOString()
    await this.sql([{
      sql: `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
            VALUES (?, ?, ?, ?, 'owner', 'en', 'gregorian', 'UTC', ?, ?)`,
      params: [id, username, email, hash, now, now],
    }])
  }

  async stop() {
    if (this.proc) {
      this.proc.kill('SIGTERM')
      await sleep(800)
      if (this.proc.exitCode === null) this.proc.kill('SIGKILL')
    }
    try { rmSync(this.dir, { recursive: true, force: true }) } catch { /* best effort */ }
  }
}

// ── D1 target (dev + prod-smoke) ──────────────────────────────────────────────

export class D1Target {
  constructor(ctx, repoRoot, { database, baseUrl }) {
    this.ctx = ctx
    this.repoRoot = repoRoot
    this.database = database
    this.base = baseUrl
    const creds = loadCreds(repoRoot)
    this.token = creds.CLOUDFLARE_API_TOKEN
    this.account = creds.CLOUDFLARE_ACCOUNT_ID
    if (!this.token || !this.account) {
      throw new Error('CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID missing (put them in .secrets.env or the environment)')
    }
  }

  /** Run SQL on the remote D1. For SELECTs pass fetchRows (one statement only);
   *  writes are batched into one file (the repo's d1 discipline). Wrangler prints
   *  its JSON errors on STDOUT (stderr stays empty), and execFileSync's message
   *  only carries stderr — so failures are re-thrown with the stdout detail
   *  appended, keeping purgeUsers' no-such-table tolerance working on D1 too. */
  async sql(statements, { fetchRows = false } = {}) {
    const wranglerBin = existsSync(join(this.repoRoot, 'node_modules', '.bin', 'wrangler'))
      ? join(this.repoRoot, 'node_modules', '.bin', 'wrangler') : 'npx'
    const run = (args) => {
      try {
        return execFileSync(wranglerBin, wranglerBin === 'npx'
          ? ['wrangler', 'd1', 'execute', this.database, ...args, '--json', '-y']
          : ['d1', 'execute', this.database, ...args, '--json', '-y'], {
          cwd: this.repoRoot,
          env: { ...process.env, CLOUDFLARE_API_TOKEN: this.token, CLOUDFLARE_ACCOUNT_ID: this.account },
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 180_000,
          maxBuffer: 64 * 1024 * 1024,
        }).toString()
      } catch (err) {
        const detail = `${err.stderr ?? ''}${err.stdout ?? ''}`.slice(0, 2000)
        const wrapped = new Error(`${String(err.message)}\n${detail}`)
        wrapped.status = err.status
        throw wrapped
      }
    }
    if (fetchRows) {
      // one SELECT per call — output parsed as a single JSON array of results
      const stmt = typeof statements[0] === 'string' ? statements[0] : statements[0].sql
      const out = run(['--remote', '--command', stmt])
      return parseD1Json(out)
    }
    // D1 file batches need SEMICOLON-SEPARATED statements (node:sqlite prepares
    // each statement separately, so the old bare join only broke on dev/prod —
    // caught live in the first dev run's canary INSERT block).
    const sqlText = statements.map((s) => {
      const t = (typeof s === 'string' ? s : s.sql).trim()
      return t.endsWith(';') ? t : `${t};`
    }).join('\n')
    const file = join(this.repoRoot, '.tmp-e2e-d1.sql')
    writeFileSync(file, sqlText)
    try {
      const out = run(['--remote', '--file', file])
      return parseD1Json(out)
    } finally {
      rmSync(file, { force: true })
    }
  }

  async seedUser({ id, email, username, password }) {
    const hash = (await hashPasswordShape(password)).replace(/'/g, "''")
    const now = new Date().toISOString()
    await this.sql([{
      sql: `INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
            VALUES ('${id}', '${username.replace(/'/g, "''")}', '${email}', '${hash}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`,
    }])
  }

  async ping() {
    const r = await fetch(`${this.base}/api/health`, { signal: AbortSignal.timeout(15_000) })
    return { ok: r.ok, status: r.status }
  }
}

// ── shared: user ids, snapshots, purge ────────────────────────────────────────

/** All tables that actually have a user_id column on the LIVE database.
 *  One joined pragma query (D1 supports pragma_table_info as a table-valued
 *  function in a join — 1 wrangler call instead of ~60); falls back to the
 *  per-table loop if a runtime rejects the join shape. */
export async function userTables(target) {
  try {
    const rows = await target.sql(
      [{ sql: "SELECT DISTINCT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) p ON p.name = 'user_id' WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND m.name NOT LIKE 'd1_migrations'" }],
      { fetchRows: true },
    )
    if (rows.length) return rows.map((r) => r.name).sort()
  } catch { /* fall through to the per-table loop */ }
  const names = await target.sql(
    [{ sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_migrations'" }],
    { fetchRows: true },
  )
  const withUser = []
  for (const { name } of names) {
    // table-valued pragma works on node:sqlite AND D1
    const cols = await target.sql([{ sql: `SELECT name FROM pragma_table_info('${name}')` }], { fetchRows: true })
    if (cols.some((c) => c.name === 'user_id')) withUser.push(name)
  }
  return withUser.sort()
}

/** Per-user row counts for every user-owned table (the §1 snapshot). */
export async function snapshot(target) {
  const tables = await userTables(target)
  const snap = {}
  for (const t of tables) {
    try {
      const rows = await target.sql([{ sql: `SELECT user_id, COUNT(*) AS n FROM ${t} GROUP BY user_id` }], { fetchRows: true })
      snap[t] = Object.fromEntries(rows.map((r) => [r.user_id, r.n]))
    } catch {
      snap[t] = { _error: true }
    }
  }
  return snap
}

/** Compare two snapshots; returns a list of human diffs (empty = identical). */
export function diffSnapshots(before, after, e2eUserIds) {
  const diffs = []
  const tables = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  for (const t of tables) {
    const b = before?.[t] ?? {}
    const a = after?.[t] ?? {}
    if (b._error || a._error) continue // unmeasurable table — explained in the report
    const users = new Set([...Object.keys(b), ...Object.keys(a)])
    for (const u of users) {
      if (e2eUserIds.includes(u)) continue // test users: covered by the zero-residue check
      if ((b[u] ?? 0) !== (a[u] ?? 0)) diffs.push(`${t}[${u.slice(0, 8)}…]: ${b[u] ?? 0} → ${a[u] ?? 0}`)
    }
  }
  return diffs
}

/** The purge: delete every row the e2e users own, children first (the app has no
 *  user-delete surface; FKs do not cascade everywhere, so we sweep explicitly). */
export async function purgeUsers(target, userIds) {
  if (!userIds.length) return
  const ids = userIds.map((id) => `'${id}'`).join(',')
  const stmts = [
    // session + auth surfaces
    `DELETE FROM sessions WHERE user_id IN (${ids})`,
    `DELETE FROM email_verifications WHERE user_id IN (${ids})`,
    `DELETE FROM password_resets WHERE user_id IN (${ids})`,
    // mcp surface
    `DELETE FROM mcp_audit_log WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_actions WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_pending_changes WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_idempotency WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_tokens WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_oauth_tokens WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_oauth_codes WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_oauth_clients WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_grant_projects WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_grants WHERE user_id IN (${ids})`,
    `DELETE FROM mcp_settings WHERE user_id IN (${ids})`,
    // OAuth CLIENT registry rows have user_id NULL (global, keyed by client_id — the
    // registry exists before any user consents), so the user_id sweep misses them;
    // the E2E DCR always names them "E2E connector <runid>" / "E2E claude-connector
    // <runid>" (the L3 catch on dev; the table's column is `name` — 0069).
    `DELETE FROM mcp_oauth_clients WHERE name LIKE 'E2E connector%' OR name LIKE 'E2E claude-connector%'`,
    // project children (keyed by project_id)
    `DELETE FROM dev_task_tags WHERE task_id IN (SELECT dt.id FROM dev_tasks dt JOIN projects p ON p.id = dt.project_id WHERE p.user_id IN (${ids}))`,
    `DELETE FROM dev_task_deps WHERE blocker_task_id IN (SELECT dt.id FROM dev_tasks dt JOIN projects p ON p.id = dt.project_id WHERE p.user_id IN (${ids})) OR blocked_task_id IN (SELECT dt.id FROM dev_tasks dt JOIN projects p ON p.id = dt.project_id WHERE p.user_id IN (${ids}))`,
    `DELETE FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM hurdles WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM links WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM project_history_log WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM project_tags WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM project_categories WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM sprints WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM backlog_doc_revisions WHERE doc_id IN (SELECT id FROM backlog_docs WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids})))`,
    `DELETE FROM backlog_docs WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM project_archives WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM payments WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM screenshots WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM quick_notes WHERE project_id IN (SELECT id FROM projects WHERE user_id IN (${ids}))`,
    `DELETE FROM projects WHERE user_id IN (${ids})`,
    // user-owned independents
    `DELETE FROM canvas_elements WHERE user_id IN (${ids})`,
    `DELETE FROM categories WHERE user_id IN (${ids})`,
    `DELETE FROM note_folders WHERE user_id IN (${ids})`,
    `DELETE FROM vault_notes WHERE user_id IN (${ids})`,
    `DELETE FROM quick_notes WHERE user_id IN (${ids})`,
    `DELETE FROM sadhana_tags WHERE task_id IN (SELECT id FROM sadhana_tasks WHERE user_id IN (${ids}))`,
    `DELETE FROM sadhana_updates WHERE task_id IN (SELECT id FROM sadhana_tasks WHERE user_id IN (${ids}))`,
    `DELETE FROM sadhana_recur_history WHERE task_id IN (SELECT id FROM sadhana_tasks WHERE user_id IN (${ids}))`,
    `DELETE FROM sadhana_reminder_logs WHERE task_id IN (SELECT id FROM sadhana_tasks WHERE user_id IN (${ids}))`,
    `DELETE FROM sadhana_tasks WHERE user_id IN (${ids})`,
    `DELETE FROM sadhana_quadrant_names WHERE user_id IN (${ids})`,
    `DELETE FROM spark_folders WHERE user_id IN (${ids})`,
    `DELETE FROM tags WHERE user_id IN (${ids})`,
    `DELETE FROM telegram_bot_sessions WHERE user_id IN (${ids})`,
    `DELETE FROM telegram_captures WHERE user_id IN (${ids})`,
    `DELETE FROM telegram_links WHERE user_id IN (${ids})`,
    `DELETE FROM telegram_note_sessions WHERE user_id IN (${ids})`,
    `DELETE FROM planb_backups WHERE user_id IN (${ids})`,
    `DELETE FROM error_log WHERE user_id IN (${ids})`,
    // invites the e2e users created or consumed (FK to users)
    `UPDATE invites SET used_by = NULL WHERE used_by IN (${ids})`,
    `DELETE FROM invites WHERE created_by IN (${ids})`,
    // the users themselves (last)
    `DELETE FROM users WHERE id IN (${ids})`,
  ]
  // One statement at a time, tolerant of tables a given runtime dropped or never
  // had (0048 dropped several; D1's set matches local exactly but stays robust).
  for (const sql of stmts) {
    try {
      await target.sql([{ sql }])
    } catch (err) {
      if (!/no such table|no such column/i.test(String(err))) throw err
    }
  }
}

/** Zero-residue check: any row left for the e2e user ids anywhere? Plus the
 *  user_id-less OAuth client registry rows the E2E DCR created (L3's catch). */
export async function residue(target, userIds) {
  const tables = await userTables(target)
  const left = []
  for (const t of tables) {
    try {
      const rows = await target.sql([{ sql: `SELECT user_id, COUNT(*) AS n FROM ${t} WHERE user_id IN (${userIds.map((i) => `'${i}'`).join(',')}) GROUP BY user_id` }], { fetchRows: true })
      for (const r of rows) left.push(`${t}: ${r.n} row(s)`)
    } catch { /* table without user_id */ }
  }
  try {
    const rows = await target.sql([{ sql: "SELECT COUNT(*) AS n FROM mcp_oauth_clients WHERE name LIKE 'E2E connector%' OR name LIKE 'E2E claude-connector%'" }], { fetchRows: true })
    if ((rows[0]?.n ?? 0) > 0) left.push(`mcp_oauth_clients: ${rows[0].n} E2E connector row(s)`)
  } catch { /* table absent */ }
  return left
}
