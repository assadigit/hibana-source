import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync, readdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { applyMigrations } from '../db/migrate-node'
import type { Db } from '../db/types'

// S08 (the owner's five orders, web half) — the round's own battery:
//   F4 — the Archived STAGE: migration 0080's rebuild (the CHECK gains 'archived'),
//         the API round-trip (create/set through the stage vocabulary), the
//         LEGACY_STATUS passthrough ('archived' → itself now; 'halted' keeps its
//         fold), the projects page's SIX-box glance rail + the Archived group's
//         browse flow (?status=archived), the rail's exclusion, the reports counts,
//         and the TWO-TIER separation (the archived_state cold storage stays
//         untouched — an offline archived-stage project never surfaces).
//   F5 — dash_show_checkin's migration arm (the column exists, DEFAULT 1) is pinned
//         in projects-tasks-dashboard.test.ts's toggle arm; here we pin the
//         schema-0079 → 0080 upgrade path itself.

const DAY = 24 * 3600 * 1000
const ORIGIN = 'http://local'

async function makeClient(db: Db, userId: string) {
  const app = createApp({ db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  const token = await createSession(db, userId)
  return { app, auth: { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN } }
}

async function createProject(app: ReturnType<typeof createApp>, auth: Record<string, string>, title: string, status: string) {
  const res = await app.fetch(new Request(`${ORIGIN}/api/projects`, { method: 'POST', headers: auth, body: JSON.stringify({ title, status }) }))
  expect(res.status).toBeLessThan(300)
  const body = (await res.json()) as { id: string }
  return body.id
}

describe('S08/F4 — migration 0080: the Archived stage joins the CHECK (the 0031/0060 rebuild recipe)', () => {
  it('a schema-0079 DB upgraded by the real runner keeps EVERY projects row + column byte-identical, and the rebuilt CHECK accepts the archived stage', async () => {
    // The production upgrade path: a D1 at 0079 (pre-S08) applies 0080 by the real
    // runner — the 0060/0031 rebuild recipe's discipline: stash, recreate, copy
    // back, indexes + FTS triggers + the FTS rebuild, ZERO row data changes.
    const dir = mkdtempSync(join(tmpdir(), 'hibana-s08-upgrade-'))
    try {
      const path = join(dir, 'test.db')
      const full = join(process.cwd(), 'migrations')
      const subset = join(dir, 'migrations')
      const { mkdirSync } = await import('node:fs')
      mkdirSync(subset)
      for (const f of readdirSync(full)) {
        if (!f.endsWith('.sql')) continue
        const n = Number.parseInt(f.slice(0, 4), 10)
        if (Number.isFinite(n) && n <= 79) copyFileSync(join(full, f), join(subset, f))
      }
      applyMigrations(path, subset) // the DB a pre-S08 prod deploy would have
      // Seed one RICH project row on the 0079 schema — every column that 0080's
      // stash must carry (0063's pinned_at/cover_shot_id + 0079's last_checked_at).
      const raw = new DatabaseSync(path)
      const uid = 's08mig-user-0001'
      raw.exec(`INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at) VALUES ('${uid}', 's08mig', 's08mig@test.local', 'x', 'owner', 'en', 'gregorian', 'UTC', '2026-12-01T00:00:00.000Z')`)
      raw.exec(`INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, progress_percent, archived_state, client_name, due_date, reminders_enabled, folder_id, logo_path, pinned_at, cover_shot_id, last_checked_at, created_at, updated_at, deleted_at)
        VALUES ('s08-mig-p1', '${uid}', 'Rich Row', 'kept description', 'client', 'operational', 7, 'a note', 45, NULL, 'Client Co', '2026-12-15', 1, NULL, '/logos/x.png', '2026-11-01T00:00:00.000Z', 'shot-1', '2026-11-20T00:00:00.000Z', '2026-10-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', NULL)`)
      raw.close()

      applyMigrations(path, full) // + 0080 by the real runner (the upgrade)

      const db = new DatabaseSync(path)
      // The row survived the rebuild with EVERY column intact.
      const row = db.prepare('SELECT * FROM projects WHERE id = ?').get('s08-mig-p1') as Record<string, unknown>
      expect(row.title).toBe('Rich Row')
      expect(row.description).toBe('kept description')
      expect(row.type).toBe('client')
      expect(row.status).toBe('operational') // no row data changes at ship
      expect(row.sort_order).toBe(7)
      expect(row.latest_note).toBe('a note')
      expect(row.progress_percent).toBe(45)
      expect(row.client_name).toBe('Client Co')
      expect(row.due_date).toBe('2026-12-15')
      expect(row.reminders_enabled).toBe(1)
      expect(row.logo_path).toBe('/logos/x.png')
      expect(row.pinned_at).toBe('2026-11-01T00:00:00.000Z')
      expect(row.cover_shot_id).toBe('shot-1')
      expect(row.last_checked_at).toBe('2026-11-20T00:00:00.000Z')
      expect(row.created_at).toBe('2026-10-01T00:00:00.000Z')
      expect(row.updated_at).toBe('2026-12-02T00:00:00.000Z')
      // The CHECK now accepts the archived stage (raw INSERT — the constraint itself).
      db.prepare("INSERT INTO projects (id, user_id, title, status, created_at, updated_at) VALUES ('s08-mig-p2', ?, 'Clue Row', 'archived', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z')").run(uid)
      // The FTS triggers ride the rebuilt table (the search index sees the new row).
      const fts = db.prepare("SELECT COUNT(*) AS n FROM projects_fts WHERE projects_fts MATCH 'Clue'").get() as { n: number }
      expect(fts.n).toBe(1)
      // The indexes ride the rebuilt table (the query plan uses idx_projects_user_status).
      const plan = db.prepare("EXPLAIN QUERY PLAN SELECT id FROM projects WHERE user_id = ? AND status = 'archived'").all(uid) as unknown[]
      expect(JSON.stringify(plan)).toContain('idx_projects_user_status')
      // F5's column: present, NOT NULL, DEFAULT 1 (the 0022 family's shape).
      const col = db.prepare("SELECT name, \"notnull\" AS nn, dflt_value FROM pragma_table_info('users') WHERE name = 'dash_show_checkin'").get() as { name: string; nn: number; dflt_value: string }
      expect(col).toEqual({ name: 'dash_show_checkin', nn: 1, dflt_value: '1' })
      const fresh = db.prepare("INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at) VALUES ('s08mig-u2', 's08mig2', 's08mig2@test.local', 'x', 'owner', 'en', 'gregorian', 'UTC', '2026-12-04T00:00:00.000Z')").run()
      void fresh
      const dflt = db.prepare("SELECT dash_show_checkin AS v FROM users WHERE id = 's08mig-u2'").get() as { v: number }
      expect(dflt.v).toBe(1)
      db.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('S08/F4 — the Archived stage through the app', () => {
  it('create + set round-trip the stage; LEGACY_STATUS passes archived through while halted still folds; the history log records the move', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      // Create at the 6th stage through the API (validation accepts it).
      const clue = await createProject(app, auth, 'Clue One', 'archived')
      const row = await db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [clue])
      expect(row[0].status).toBe('archived')
      // LEGACY passthrough: the OLD 'archived' value (a legacy client's write) now
      // stays 'archived' — the fold into awaiting_dev is retired.
      const oldStyle = await createProject(app, auth, 'Old Style', 'archived')
      const row2 = await db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [oldStyle])
      expect(row2[0].status).toBe('archived')
      // 'halted' keeps its legacy fold.
      const halted = await createProject(app, auth, 'Halted One', 'halted')
      const row3 = await db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [halted])
      expect(row3[0].status).toBe('awaiting_dev')
      // A normal stage set moves into archived; un-archiving = moving back through
      // the same vocabulary (a PATCH, not the cold-storage archive route).
      const wip = await createProject(app, auth, 'Wip One', 'developing')
      const setRes = await app.fetch(new Request(`${ORIGIN}/api/projects/${wip}`, { method: 'PATCH', headers: auth, body: JSON.stringify({ status: 'archived' }) }))
      expect(setRes.status).toBeLessThan(300)
      const moved = await db.query<{ status: string; archived_state: string | null }>('SELECT status, archived_state FROM projects WHERE id = ?', [wip])
      expect(moved[0].status).toBe('archived')
      expect(moved[0].archived_state).toBeNull() // the two-tier law: stage moves NEVER touch archived_state
      const backRes = await app.fetch(new Request(`${ORIGIN}/api/projects/${wip}`, { method: 'PATCH', headers: auth, body: JSON.stringify({ status: 'planning' }) }))
      expect(backRes.status).toBeLessThan(300)
      const restored = await db.query<{ status: string }>('SELECT status FROM projects WHERE id = ?', [wip])
      expect(restored[0].status).toBe('planning')
      // The history log records the stage moves (the normal set grammar).
      const hist = await db.query<{ note: string }>('SELECT note FROM project_history_log WHERE project_id = ? ORDER BY created_at DESC', [wip])
      expect(JSON.stringify(hist)).toContain('Status → Archived')
      expect(JSON.stringify(hist)).toContain('Status → Planning')
    } finally {
      close()
    }
  })

  it('the projects page: SIX glance boxes (Archived last with its count) + the ?status=archived browse flow', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'Active A', 'planning')
      await createProject(app, auth, 'Clue One', 'archived')
      await createProject(app, auth, 'Clue Two', 'archived')
      // The grid home (the pure home renders the glance rail server-side).
      const home = await (await app.fetch(new Request(`${ORIGIN}/api/projects?view=grid`, { headers: { ...auth, 'HX-Request': 'true' } }))).text()
      expect(home).toContain('class="pglance-box" href="/projects.html?status=archived&view=cards"')
      expect(home).toContain('data-pglance="archived"')
      expect(home).toContain('>Archived<')
      // The rail is SIX boxes (S08/F4: archived rides last, after Operational).
      const glanceOrder = [...home.matchAll(/data-pglance="(\w+)"/g)].map((m) => m[1])
      expect(glanceOrder.slice(0, 6)).toEqual(['planning', 'queued', 'developing', 'awaiting_dev', 'operational', 'archived'])
      // The count pill reads the archived group's own count (2).
      const archivedCount = /data-pglance="archived"[\s\S]*?pglance-count"[^>]*>2</.exec(home)
      expect(archivedCount).toBeTruthy()
      // The Archived group's browse flow: ?status=archived lists its projects' cards.
      const cards = await (await app.fetch(new Request(`${ORIGIN}/api/projects?status=archived&view=cards`, { headers: { ...auth, 'HX-Request': 'true' } }))).text()
      expect(cards).toContain('Clue One')
      expect(cards).toContain('Clue Two')
      expect(cards).not.toContain('Active A')
      // The editor dropdown + the projects.html filter select carry the 6th option
      // (source pins — the client vocabulary sweep's own teeth).
      const projectsPage = (await import('node:fs')).readFileSync(join(process.cwd(), 'public', 'js', 'projects-page.js'), 'utf8')
      expect(projectsPage).toContain("'spark','planning','queued','developing','awaiting_dev','operational','archived'")
      expect(projectsPage).not.toContain("archived: 'awaiting_dev'")
      const projectsHtml = (await import('node:fs')).readFileSync(join(process.cwd(), 'public', 'projects.html'), 'utf8')
      expect(projectsHtml).toContain('<option value="archived" data-i18n="status.archived">Archived</option>')
    } finally {
      close()
    }
  })

  it('the rail excludes the archived stage (planned ACTIVE work only) while the dashboard 6th box shows it', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'Rail Wip', 'developing')
      await createProject(app, auth, 'Rail Clue', 'archived')
      // The rail's projects list: the archived-stage project never rides it.
      const rail = await (await app.fetch(new Request(`${ORIGIN}/api/rail`, { headers: auth }))).json() as { projects: { id: string; title: string }[] }
      expect(rail.projects.map((p) => p.title)).toEqual(['Rail Wip'])
      // The dashboard's 6th box DOES show it (both surfaces — the owner's answer).
      const dash = await (await app.fetch(new Request(`${ORIGIN}/api/dashboard`, { headers: { ...auth, 'HX-Request': 'true' } }))).text()
      expect(dash).toContain('data-status="archived"')
      expect(dash).toContain('Rail Clue')
    } finally {
      close()
    }
  })

  it('the two-tier law: an archived_state=offline project stays out of BOTH tiers\' visible surfaces (the cold storage is untouched)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const onlineClue = await createProject(app, auth, 'Online Clue', 'archived')
      const parkedClue = await createProject(app, auth, 'Parked Clue', 'archived')
      await db.execute("UPDATE projects SET archived_state = 'offline' WHERE id = ?", [parkedClue])
      const dash = await (await app.fetch(new Request(`${ORIGIN}/api/dashboard`, { headers: { ...auth, 'HX-Request': 'true' } }))).text()
      expect(dash).toContain('Online Clue')
      expect(dash).not.toContain('Parked Clue') // the archived_state guard keeps the cold storage hidden
      // The cold-storage tier itself is untouched: the archive/unarchive route pair
      // still answers (POST /:id/archive parks the row; unarchive restores it).
      const parkRes = await app.fetch(new Request(`${ORIGIN}/api/projects/${onlineClue}/archive`, { method: 'POST', headers: auth }))
      expect(parkRes.status).toBeLessThan(300)
      const parked = await db.query<{ archived_state: string | null; status: string }>('SELECT archived_state, status FROM projects WHERE id = ?', [onlineClue])
      expect(parked[0].archived_state).toBe('offline')
      expect(parked[0].status).toBe('archived') // the cold-storage move NEVER rewrites the stage
    } finally {
      close()
    }
  })

  it('the reports summary counts the archived stage', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'Rep A', 'planning')
      await createProject(app, auth, 'Rep Clue', 'archived')
      const rep = await (await app.fetch(new Request(`${ORIGIN}/api/reports/summary`, { headers: auth }))).json() as { status: Record<string, number> }
      expect(rep.status.archived).toBe(1)
      expect(rep.status.planning).toBe(1)
    } finally {
      close()
    }
  })
})

void DAY
