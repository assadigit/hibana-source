// e2e/mcp/lib/cleanup-orphans.mjs — one-off tester utility (NOT part of the suite):
// purge every leftover e2e-* user from a remote D1 target (a crashed/killed run's
// residue — the suite's own Group L only sweeps the CURRENT run's ids).
// Usage: node e2e/mcp/lib/cleanup-orphans.mjs dev|prod
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { D1Target, purgeUsers, residue } from './target.mjs'

const which = process.argv[2] ?? 'dev'
if (!['dev', 'prod'].includes(which)) { console.error('usage: node cleanup-orphans.mjs dev|prod'); process.exit(2) }
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const db = which === 'dev' ? 'pm-app-dev' : 'pm-app-prod'
const base = which === 'dev' ? 'https://hibana.aliassadi.workers.dev' : 'https://hibana.ir'

const target = new D1Target({}, repoRoot, { database: db, baseUrl: base })

// find every e2e-* user id
const rows = await target.sql(
  [{ sql: "SELECT id, email, username FROM users WHERE email LIKE 'e2e-%@%' OR username LIKE 'e2e-%'" }],
  { fetchRows: true },
)
if (!rows.length) { console.log(`[${which}] no e2e-* users found — clean`); process.exit(0) }
for (const r of rows) console.log(`[${which}] orphan user: ${r.username} (${r.email.slice(0, 30)}…)`)

await purgeUsers(target, rows.map((r) => r.id))
const left = await residue(target, rows.map((r) => r.id))
console.log(`[${which}] purged ${rows.length} user(s); residue after: ${left.length ? left.join('; ') : 'ZERO'}`)
process.exit(left.length ? 1 : 0)
