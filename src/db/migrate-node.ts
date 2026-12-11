import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Local / self-hosted migration runner — mirrors `wrangler d1 migrations apply`
// (rule 4: the same numbered SQL files drive every environment).
// Imported only by Node entry points and tests — never by the Worker entry.
export function applyMigrations(dbPath: string, migrationsDir: string): void {
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL')
  // S288: the same 8s belt on the migration runner's connection — the third
  // side of the busy_timeout discipline (an external writer holding the WAL
  // lock mid-batch would bounce a migration statement; the belt serializes
  // the two writers instead). See src/db/sqlite.ts's S288 note.
  db.exec('PRAGMA busy_timeout = 8000')
  // M10 fix (2026-09-10): disable FK enforcement during the migration batch. The whole
  // batch runs inside one BEGIN (below), and PRAGMA foreign_keys is a no-op inside a
  // transaction — so it must be set HERE, before BEGIN. Migrations 0031/0034 DROP and
  // recreate FK-parent tables (projects, dev_tasks); with FK=ON the implicit cascade
  // would destroy child rows the stash doesn't preserve. D1 has FK off by default so it
  // was never affected; the Node path was. Matches the restore.mjs pattern.
  db.exec('PRAGMA foreign_keys = OFF')
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied = new Set(
    (db.prepare('SELECT name FROM _migrations').all() as { name: string }[]).map((r) => r.name),
  )
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()

  db.exec('BEGIN')
  try {
    for (const f of files) {
      if (applied.has(f)) continue
      db.exec(readFileSync(join(migrationsDir, f), 'utf8'))
      db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(f, new Date().toISOString())
      console.log(`applied ${f}`)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  db.exec('PRAGMA foreign_keys = ON') // re-enable for the app's normal operation
  db.close()
}