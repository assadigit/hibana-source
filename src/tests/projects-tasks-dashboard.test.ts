import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { CHECK_IN_INTERVAL_DAYS, checkInDueCutoffIso, isCheckInDue } from '../lib/checkin'
import type { Db } from '../db/types'

// P&T pack (Sessions 1–5): the Projects & Tasks dashboard redesign's own battery —
// the check-in rule + route + render (S3), the due policy for legacy NULL stamps
// (migration 0079), and the page-entry reset contract (project-page.js's once-guard).

const DAY = 24 * 3600 * 1000

async function makeClient(db: Db, userId: string) {
  const app = createApp({ db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  const token = await createSession(db, userId)
  return { app, auth: { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: 'http://local' } }
}

async function createProject(app: ReturnType<typeof createApp>, auth: Record<string, string>, title: string, status: string) {
  const res = await app.fetch(new Request('http://local/api/projects', { method: 'POST', headers: auth, body: JSON.stringify({ title, status }) }))
  const body = (await res.json()) as { id: string }
  return body.id
}

async function dashHtml(app: ReturnType<typeof createApp>, auth: Record<string, string>) {
  const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
  expect(res.status).toBe(200)
  return (await res.text()) as string
}

const readPublic = (p: string) => readFileSync(join(process.cwd(), 'public', p), 'utf8')

describe('P&T S3 — the check-in domain rule (lib/checkin)', () => {
  it('the interval is the pack-fixed 14 days', () => {
    expect(CHECK_IN_INTERVAL_DAYS).toBe(14)
  })

  it('isDue boundary: exactly 14 days old is due; one minute younger is not', () => {
    const now = new Date('2026-12-25T12:00:00.000Z')
    const justUnder = new Date(now.getTime() - (CHECK_IN_INTERVAL_DAYS * DAY - 60_000)).toISOString()
    const exactly = new Date(now.getTime() - CHECK_IN_INTERVAL_DAYS * DAY).toISOString()
    expect(isCheckInDue(justUnder, null, now)).toBe(false)
    expect(isCheckInDue(exactly, null, now)).toBe(true)
  })

  it('NULL last_checked_at reads created_at (the never-opened policy): a fresh project is NOT due, an old one is', () => {
    const now = new Date('2026-12-25T12:00:00.000Z')
    const createdYesterday = new Date(now.getTime() - 1 * DAY).toISOString()
    const createdLongAgo = new Date(now.getTime() - 40 * DAY).toISOString()
    expect(isCheckInDue(null, createdYesterday, now)).toBe(false)
    expect(isCheckInDue(null, createdLongAgo, now)).toBe(true)
    expect(isCheckInDue(null, null, now)).toBe(true) // neither stamp: malformed reads due
  })

  it('a real stamp wins over created_at, and a malformed stamp reads due', () => {
    const now = new Date('2026-12-25T12:00:00.000Z')
    const fresh = new Date(now.getTime() - 2 * DAY).toISOString()
    expect(isCheckInDue(fresh, '2020-01-01T00:00:00.000Z', now)).toBe(false) // checked recently — creation date is irrelevant
    expect(isCheckInDue('not-a-date', null, now)).toBe(true)
  })

  it('the SQL cutoff and isCheckInDue agree at the boundary', () => {
    const now = new Date('2026-12-25T12:00:00.000Z')
    const cutoff = checkInDueCutoffIso(now)
    const exactlyCutoff = new Date(now.getTime() - CHECK_IN_INTERVAL_DAYS * DAY).toISOString()
    expect(exactlyCutoff <= cutoff).toBe(true) // the SQL twin's <= admits the same stamp isCheckInDue calls due
  })
})

describe('P&T S3 — POST /api/projects/:id/check-in', () => {
  it('stamps ONLY last_checked_at (updated_at untouched), answers ok, and 404s for foreign/missing projects', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const stranger = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const { auth: strangerAuth } = await makeClient(db, stranger)
      const pid = await createProject(app, auth, 'Check Me', 'developing')

      const before = (await db.query<{ updated_at: string; last_checked_at: string | null }>('SELECT updated_at, last_checked_at FROM projects WHERE id = ?', [pid]))[0]
      expect(before.last_checked_at).toBeNull()

      const res = await app.fetch(new Request(`http://local/api/projects/${pid}/check-in`, { method: 'POST', headers: auth }))
      expect(res.status).toBe(200)
      const body = (await res.json()) as { ok: boolean; lastCheckedAt: string }
      expect(body.ok).toBe(true)
      expect(Date.parse(body.lastCheckedAt)).toBeGreaterThan(0)

      const after = (await db.query<{ updated_at: string; last_checked_at: string | null }>('SELECT updated_at, last_checked_at FROM projects WHERE id = ?', [pid]))[0]
      expect(after.last_checked_at).not.toBeNull()
      expect(after.updated_at).toBe(before.updated_at) // a check-in is not a content change

      expect((await app.fetch(new Request(`http://local/api/projects/${pid}/check-in`, { method: 'POST', headers: strangerAuth }))).status).toBe(404)
      expect((await app.fetch(new Request('http://local/api/projects/no-such-id/check-in', { method: 'POST', headers: auth }))).status).toBe(404)
    } finally {
      close()
    }
  })

  it('a task edit does NOT reset the stamp (the pack: only page entry does)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const pid = await createProject(app, auth, 'Task Edit', 'planning')

      // The page entry stamp.
      await app.fetch(new Request(`http://local/api/projects/${pid}/check-in`, { method: 'POST', headers: auth }))
      const stamped = (await db.query<{ last_checked_at: string }>('SELECT last_checked_at FROM projects WHERE id = ?', [pid]))[0].last_checked_at
      expect(stamped).not.toBeNull()

      // A real task edit on the board (the strongest non-reset trigger).
      const taskRes = await app.fetch(new Request(`http://local/api/projects/${pid}/devtasks`, {
        method: 'POST', headers: auth,
        body: JSON.stringify({ title: 'A task', status: 'idea', priority: 'medium' }),
      }))
      expect(taskRes.status).toBe(201)

      const afterEdit = (await db.query<{ last_checked_at: string; updated_at: string }>('SELECT last_checked_at, updated_at FROM projects WHERE id = ?', [pid]))[0]
      expect(afterEdit.last_checked_at).toBe(stamped) // the stamp survives the task write
      expect(afterEdit.updated_at >= stamped).toBe(true) // …while the content stamp did move
    } finally {
      close()
    }
  })

  it('project-page.js performs the reset ONCE per entry (the once-guard + the POST seam)', () => {
    const js = readPublic('js/project-page.js')
    expect(js.includes("'/api/projects/' + id + '/check-in'")).toBe(true)
    expect(js.includes('let checkInDone = false')).toBe(true)
    // The once-guard guards the FIRST #project-body swap only — page refreshes,
    // task edits and board moves (other requests / later swaps) can never re-fire.
    expect(js.includes('if (!checkInDone)')).toBe(true)
  })
})

describe('P&T S3 — the dashboard control + due list', () => {
  it('renders beside the Projects heading with the honest count; NULL rows read "Not checked yet"; oldest leads', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const old = await createProject(app, auth, 'Oldest One', 'planning')
      const newer = await createProject(app, auth, 'Newer One', 'developing')
      await createProject(app, auth, 'Fresh Spark', 'spark') // spark is NOT a dashboard stage — never in the list
      const iso = (days: number) => new Date(Date.now() - days * DAY).toISOString()
      // Both projects never opened (NULL stamp) but created long ago → both due; "Oldest" older.
      await db.execute('UPDATE projects SET created_at = ? WHERE id = ?', [iso(40), old])
      await db.execute('UPDATE projects SET created_at = ? WHERE id = ?', [iso(20), newer])

      const html = await dashHtml(app, auth)
      // The control rides beside the Projects h3, with the count pill.
      expect(html).toContain('data-checkin-toggle')
      expect(html).toContain('checkin-toggle')
      expect(html).toContain('Project check-in')
      expect(html).toContain('aria-label="2 projects to check"')
      // The popover: server-rendered list, oldest first, "Not checked yet" for NULL stamps.
      const pop = html.slice(html.indexOf('data-checkin-pop'), html.indexOf('</ul>', html.indexOf('data-checkin-pop')))
      expect(pop.indexOf('Oldest One')).toBeLessThan(pop.indexOf('Newer One'))
      expect(pop).toContain('Not checked yet')
      expect(pop).not.toContain('Fresh Spark')
      // Every due row opens the dedicated project page.
      expect(pop).toContain(`/project.html?id=${old}`)
      expect(pop).toContain(`/project.html?id=${newer}`)
    } finally {
      close()
    }
  })

  it('all five lifecycle states are eligible; a checked-in project leaves the list; zero due reads quiet with the empty line', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const ids: Record<string, string> = {}
      for (const st of ['planning', 'queued', 'developing', 'awaiting_dev', 'operational']) {
        ids[st] = await createProject(app, auth, `P-${st}`, st)
      }
      const old = new Date(Date.now() - 30 * DAY).toISOString()
      for (const st of Object.keys(ids)) {
        await db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [old, ids[st]])
      }

      const withDue = await dashHtml(app, auth)
      expect(withDue).toContain('aria-label="5 projects to check"')
      for (const st of Object.keys(ids)) expect(withDue).toContain(`/project.html?id=${ids[st]}`)

      // The page entry resets: after ALL five check in, the control goes quiet and the
      // popover carries the caught-up line (no count pill, no warning).
      for (const st of Object.keys(ids)) {
        await app.fetch(new Request(`http://local/api/projects/${ids[st]}/check-in`, { method: 'POST', headers: auth }))
      }
      const quiet = await dashHtml(app, auth)
      expect(quiet).toContain('checkin-toggle is-quiet')
      expect(quiet).not.toContain('aria-label="5 projects to check"')
      expect(quiet).toContain('All caught up')
      expect(quiet).not.toContain('checkin-count') // no count pill at zero
    } finally {
      close()
    }
  })

  it('archived-offline and deleted projects stay out (the projects section\u2019s own scope)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const parked = await createProject(app, auth, 'Parked P', 'operational')
      const gone = await createProject(app, auth, 'Gone P', 'developing')
      const old = new Date(Date.now() - 30 * DAY).toISOString()
      await db.execute("UPDATE projects SET last_checked_at = ?, archived_state = 'offline' WHERE id = ?", [old, parked])
      await db.execute('UPDATE projects SET last_checked_at = ?, deleted_at = ? WHERE id = ?', [old, old, gone])

      const html = await dashHtml(app, auth)
      expect(html).toContain('All caught up')
      expect(html).not.toContain('Parked P')
      expect(html).not.toContain('Gone P')
    } finally {
      close()
    }
  })
})
