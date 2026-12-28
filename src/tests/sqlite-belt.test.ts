import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createSqliteDb } from '../db/sqlite'

// S288 — THE THIRD SIDE OF THE BUSY_TIMEOUT BELT (the M8-gate round).
//
// The desktop probe harness (hibana-desktop S11) and its localnode CLI (S30,
// decision 122) belt their own SQLite connections against concurrent writers —
// but this adapter's connection was the third, unbelted side: any write issued
// on it (a boot-time login INSERT, a rate-limit row, a runtime write) meeting
// an external writer's held WAL write lock bounced INSTANTLY with
// "database is locked". On the desktop's S10 probe the bounce landed exactly in
// the revive window — the CLI's boot-login 500 → the boot catch SIGKILLing the
// just-revived server → the gateway's offline 503s → the stageDeadSession
// flake (the recorded M4/M7 class, hit twice at the M8 gate's pushed heads).
//
// These tests pin BOTH halves of the fix (the belt on createSqliteDb's
// connection): the shape (the pragma is set) and the behavior (a real external
// writer holding the WAL lock for ~600ms; the adapter's write WAITS and
// LANDS — the two-process proof, decision 122's own shape).

describe('node:sqlite adapter — the S288 busy_timeout belt (the third side)', () => {
  it('createSqliteDb sets busy_timeout = 8000 on its connection', async () => {
    const dir = mkdtempSync(join(tmpdir(), 's288-shape-'))
    const db = createSqliteDb(join(dir, 'shape.db'))
    try {
      // node:sqlite answers `PRAGMA busy_timeout` with the column name `timeout`
      const rows = await db.query<{ timeout: number }>('PRAGMA busy_timeout')
      expect(rows[0]?.timeout).toBe(8000)
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('a write on the adapter WAITS OUT an external writer holding the WAL lock and lands (the two-process proof)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 's288-belt-'))
    const dbPath = join(dir, 'belt.db')
    const db = createSqliteDb(dbPath)
    try {
      await db.execute('CREATE TABLE sessions (id TEXT PRIMARY KEY)')

      // The external writer (the probe's dbRun shape): holds the WAL write lock
      // for ~600ms, then commits and exits.
      const child = spawn(process.execPath, ['-e', `
        const { DatabaseSync } = require('node:sqlite')
        const db = new DatabaseSync(${JSON.stringify(dbPath)})
        db.exec('PRAGMA busy_timeout = 8000')
        db.exec('BEGIN IMMEDIATE')
        db.exec("DELETE FROM sessions")
        setTimeout(() => { db.exec('COMMIT'); db.close() }, 600)
      `], { stdio: 'ignore' })
      // let the child take the lock first
      await new Promise((r) => setTimeout(r, 150))

      // The adapter's write — WITHOUT the belt this bounces instantly with
      // "database is locked" (proven in the M8 round's repro); with the belt
      // it waits for the child's commit and lands.
      const t0 = Date.now()
      await db.execute("INSERT INTO sessions VALUES ('boot-login')")
      const waited = Date.now() - t0
      expect(waited).toBeGreaterThanOrEqual(150) // it actually waited, not a lucky gap
      const rows = await db.query<{ id: string }>('SELECT id FROM sessions')
      expect(rows.map((r) => r.id)).toEqual(['boot-login'])
      await new Promise((r) => child.on('exit', r))
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)
})
