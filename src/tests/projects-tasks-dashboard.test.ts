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

describe('P&T S4 — the Tasks subsection: five previews, full counts, per-row attribution', () => {
  it('previews up to FIVE rows per category on the dashboard while the count shows the FULL scope, and each row carries its OWN project name + hue', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const pidA = await createProject(app, auth, 'Project Alpha', 'developing')
      const pidB = await createProject(app, auth, 'Project Beta', 'planning')
      // 7 ideas across TWO projects in ONE category — the count must read 7 while
      // the preview caps at 5, and the rows must mix the two project attributions.
      const mk = (pid: string, title: string) => app.fetch(new Request(`http://local/api/projects/${pid}/devtasks`, {
        method: 'POST', headers: auth, body: JSON.stringify({ title, status: 'idea', priority: 'medium' }),
      }))
      for (let i = 1; i <= 4; i++) await mk(pidA, `Alpha idea ${i}`)
      for (let i = 1; i <= 3; i++) await mk(pidB, `Beta idea ${i}`)
      expect((await mk(pidA, 'extra')).status).toBe(201)

      const html = await dashHtml(app, auth)
      const ideaBox = html.slice(html.indexOf('data-ov-box="idea"'), html.indexOf('data-ov-box="bug"'))
      // The cap: exactly 5 preview rows ship (the anchor + its title/proj children share
      // the ov-item prefix, so the anchor tag is the honest row count).
      expect((ideaBox.match(/<a class="ov-item"/g) ?? []).length).toBe(5)
      // The count is the FULL matching scope (8 ideas at render time), not the cap.
      expect(ideaBox).toContain('>8</b>')
      // Per-row attribution: BOTH projects appear inside the SAME category card, each
      // row under its own title, with its own project's identity hue (no shared footer).
      expect(ideaBox).toContain('Project Alpha')
      expect(ideaBox).toContain('Project Beta')
      expect((ideaBox.match(/ov-proj-dot/g) ?? []).length).toBe(5)
      expect(ideaBox).toContain('--proj-hue:')
      // The View-all hop stays (the cap's reachable path for everything past the 5).
      expect(ideaBox).toContain('/tasks.html?status=idea')
    } finally {
      close()
    }
  })

  it('the per-surface cap split: the projects home keeps S126\u2019s own 3; the tasks page lists EVERYTHING', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const pid = await createProject(app, auth, 'Cap Project', 'developing')
      for (let i = 1; i <= 5; i++) {
        await app.fetch(new Request(`http://local/api/projects/${pid}/devtasks`, {
          method: 'POST', headers: auth, body: JSON.stringify({ title: `plan ${i}`, status: 'planned', priority: 'medium' }),
        }))
      }
      // The PROJECTS HOME fragment keeps its own 3 (loadOverviewData's default — the
      // dashboard's 5 is the dashboard's own ask, the pack's per-surface cap). The
      // home's box order is the wireframe's (bug → in_progress → idea → planned), so
      // the planned box's slice runs to its own list close.
      const homeRes = await app.fetch(new Request('http://local/api/projects', { headers: { ...auth, 'HX-Request': 'true' } }))
      expect(homeRes.status).toBe(200)
      const homeHtml = await homeRes.text()
      const plannedAt = homeHtml.indexOf('data-ov-box="planned"')
      const homePlanned = homeHtml.slice(plannedAt, homeHtml.indexOf('</ul>', plannedAt))
      expect((homePlanned.match(/<a class="ov-item"/g) ?? []).length).toBe(3)
      // The tasks page (the View-all destination) lists EVERY open item — no cap.
      const res = await app.fetch(new Request('http://local/api/ov-tasks?status=planned', { headers: { ...auth, 'HX-Request': 'true' } }))
      expect(res.status).toBe(200)
      const pageHtml = await res.text()
      expect((pageHtml.match(/<a class="ov-item ovt-row"/g) ?? []).length).toBe(5)
    } finally {
      close()
    }
  })

  it('the responsive grid: four columns desktop, two tablet, stacked mobile (source pins)', () => {
    const css = readPublic('css/dashboard.css')
    const gridBlockStart = css.indexOf('.dash-proj-lower {', css.indexOf('P&T pack Session 4'))
    const block = css.slice(gridBlockStart, css.indexOf('.dash-ov {', gridBlockStart))
    expect(block).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))')
    expect(block).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))')
    expect(block).toContain('grid-template-columns: minmax(0, 1fr)')
    // The old horizontal scroller is retired — no sideways swipe on any width.
    expect(block).not.toContain('overflow-x: auto')
    expect(block).not.toContain('scroll-snap-type')
  })
})

describe('P&T S5 — the task deep-link: parent board + stable-ID locate + flash', () => {
  it('every preview row links to the parent project AND carries the task\u2019s stable id (dashboard + tasks page)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const pid = await createProject(app, auth, 'Deep Project', 'developing')
      const mk = (title: string, status: string) => app.fetch(new Request(`http://local/api/projects/${pid}/devtasks`, {
        method: 'POST', headers: auth, body: JSON.stringify({ title, status, priority: 'medium' }),
      }))
      await mk('target task', 'in_progress')

      const html = await dashHtml(app, auth)
      const inProg = html.slice(html.indexOf('data-ov-box="in_progress"'))
      // The href = parent project + the task's stable ID (never the title as a key).
      expect(inProg).toMatch(/\/project\.html\?id=[0-9a-f-]+&task=[0-9a-f-]+/)

      const res = await app.fetch(new Request('http://local/api/ov-tasks?status=in_progress', { headers: { ...auth, 'HX-Request': 'true' } }))
      const pageHtml = await res.text()
      expect(pageHtml).toMatch(/\/project\.html\?id=[0-9a-f-]+&task=[0-9a-f-]+/)
    } finally {
      close()
    }
  })

  it('project-page.js locates by stable ID, unfolds a folded column, flashes + degrades quietly (source pins)', () => {
    const js = readPublic('js/project-page.js')
    expect(js.includes('function pdLocateDeepTask()')).toBe(true)
    expect(js.includes('URLSearchParams(location.search).get(\'task\')')).toBe(true)
    // The stable-ID card selector — never the title.
    expect(js.includes('.pd-task-wrap[data-pd-task=')).toBe(true)
    expect(js.includes('CSS.escape(wanted)')).toBe(true)
    // The restrained temporary highlight + its removal.
    expect(js.includes("classList.add('pd-task-flash')")).toBe(true)
    expect(js.includes("classList.remove('pd-task-flash')")).toBe(true)
    // A folded column unfolds to reveal (the pdConsumeColHash doctrine).
    expect(js.includes("col.hasAttribute('data-collapsed')")).toBe(true)
    // Missing task = the board still opened + a quiet toast (never a blocking error).
    expect(js.includes("'project.taskGone'")).toBe(true)
    // Reduced motion: the scroll is instant (no smooth glide).
    expect(js.includes('prefers-reduced-motion')).toBe(true)
  })

  it('project-header.css carries the task-arrival flash with its reduced-motion twin (source pins)', () => {
    const css = readPublic('css/project-header.css')
    expect(css).toContain('.pd-task-wrap.pd-task-flash .pd-task')
    expect(css).toContain('@keyframes pdTaskFlash')
    const reduced = css.slice(css.indexOf('.pd-task-wrap.pd-task-flash'))
    expect(reduced).toContain('@media (prefers-reduced-motion: reduce)')
  })
})

describe('P&T S3 — the dashboard control + due list (SESSION 07 shape)', () => {
  it('renders COLLAPSED by default with the honest count; the panel carries EVERY due row; NULL rows read "Not checked yet"; never-checked leads', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const old = await createProject(app, auth, 'Oldest One', 'planning')
      const newer = await createProject(app, auth, 'Newer One', 'developing')
      const stamped = await createProject(app, auth, 'Stamped One', 'operational')
      await createProject(app, auth, 'Fresh Spark', 'spark') // spark is NOT a dashboard stage — never in the list
      const iso = (days: number) => new Date(Date.now() - days * DAY).toISOString()
      // Both never-opened (NULL stamp) projects are due; "Oldest" created earlier.
      await db.execute('UPDATE projects SET created_at = ? WHERE id = ?', [iso(40), old])
      await db.execute('UPDATE projects SET created_at = ? WHERE id = ?', [iso(20), newer])
      // A stamped project checked 16d ago is ALSO due — but the never-checked pair leads.
      await db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [iso(16), stamped])

      const html = await dashHtml(app, auth)
      // SESSION 07 §2: the compact strip — one toggle, COLLAPSED by default (the
      // top-3 inline list + the "+N more" row are gone; the panel ships hidden).
      expect(html).toContain('data-checkin-toggle')
      expect(html).toContain('aria-expanded="false"')
      expect(html).toContain('Project check-in')
      expect(html).toContain('aria-label="3 projects to check"')
      expect(html).toContain('>3 to check</b>')
      expect(html).not.toContain('checkin-inline')
      expect(html).not.toContain('data-checkin-pop')
      expect(html).not.toContain('Review projects')
      // The disclosure panel: server-rendered, hidden until the toggle opens it.
      const panelIdx = html.indexOf('data-checkin-panel')
      expect(panelIdx).toBeGreaterThan(0)
      expect(html.slice(panelIdx, panelIdx + 80)).toContain('hidden') // ships collapsed
      const panel = html.slice(panelIdx, html.indexOf('</ul>', panelIdx))
      // EVERY due project is present in the one list — all three, no "+N more".
      expect((panel.match(/class="checkin-item"/g) ?? []).length).toBe(3)
      expect(panel).toContain('Not checked yet')
      expect(panel).toContain('Checked ')
      expect(panel).not.toContain('Fresh Spark')
      // SESSION 07 §2 sorting: never-checked projects first (oldest creation
      // leading them), then the oldest check-in.
      const posOld = panel.indexOf('Oldest One')
      const posNewer = panel.indexOf('Newer One')
      const posStamped = panel.indexOf('Stamped One')
      expect(posOld).toBeGreaterThan(0)
      expect(posOld).toBeLessThan(posNewer) // never-checked: older creation first
      expect(posNewer).toBeLessThan(posStamped) // never-checked pair beats the stamped row
      // Every due row opens the dedicated project page.
      expect(panel).toContain(`/project.html?id=${old}`)
      expect(panel).toContain(`/project.html?id=${newer}`)
      expect(panel).toContain(`/project.html?id=${stamped}`)
      // The Review disclosure control is present.
      expect(html).toContain('checkin-review')
    } finally {
      close()
    }
  })

  it('all five lifecycle states are eligible; a checked-in project leaves the list; zero due reads the quiet caught-up line with NO toggle', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const ids: Record<string, string> = {}
      for (const st of ['planning', 'queued', 'developing', 'awaiting_dev', 'operational']) {
        ids[st] = await createProject(app, auth, `P-${st}`, st)
      }
      // S08/F4: an ARCHIVED-stage project with a 30-day-stale stamp — it NEVER nags
      // (out of the production line by definition; the due query's ACTIVE-five
      // scope keeps it out with zero query change). It still shows on the
      // dashboard's 6th box — the clue is visible, just silent.
      const keptClue = await createProject(app, auth, 'Kept Clue', 'archived')
      const old = new Date(Date.now() - 30 * DAY).toISOString()
      for (const st of Object.keys(ids)) {
        await db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [old, ids[st]])
      }
      await db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [old, keptClue])

      const withDue = await dashHtml(app, auth)
      expect(withDue).toContain('aria-label="5 projects to check"')
      for (const st of Object.keys(ids)) expect(withDue).toContain(`/project.html?id=${ids[st]}`)
      // S08/F4: the archived project is in the 6th box but NEVER in the due list.
      expect(withDue).toContain('Kept Clue')
      expect(withDue).not.toContain('aria-label="6 projects to check"')
      expect(withDue.indexOf('Kept Clue')).toBeGreaterThan(withDue.indexOf('data-status="archived"'))
      expect(withDue.indexOf('data-checkin-panel')).toBeGreaterThan(0)
      const duePanel = withDue.slice(withDue.indexOf('data-checkin-panel'), withDue.indexOf('</ul>', withDue.indexOf('data-checkin-panel')))
      expect(duePanel).not.toContain(`/project.html?id=${keptClue}`)

      // The page entry resets: after ALL five check in, the wrap reads QUIET —
      // no toggle, no pill, no panel; the caught-up line alone (never a warning).
      for (const st of Object.keys(ids)) {
        await app.fetch(new Request(`http://local/api/projects/${ids[st]}/check-in`, { method: 'POST', headers: auth }))
      }
      const quiet = await dashHtml(app, auth)
      expect(quiet).toContain('checkin-wrap is-quiet')
      expect(quiet).toContain('All caught up')
      expect(quiet).not.toContain('data-checkin-toggle')
      expect(quiet).not.toContain('checkin-count') // no count pill at zero
      expect(quiet).not.toContain('aria-label="5 projects to check"')
      expect(quiet).not.toContain('data-checkin-panel') // no panel to expand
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

  it('SESSION 07 §2 — app.js wires the DISCLOSURE (hidden panel + aria sync + Escape focus restore), never a popover (source pins)', () => {
    const js = readPublic('js/app.js')
    expect(js.includes('[data-checkin-panel]')).toBe(true)
    expect(js.includes('[data-checkin-toggle][aria-expanded="true"]')).toBe(true)
    // Escape closes + restores focus to the toggle (the pack §4.3 law, kept).
    expect(js.includes('setCheckInOpen(open, false)')).toBe(true)
    expect(js.includes('open.focus()')).toBe(true)
    // The popover register is gone.
    expect(js.includes('[data-checkin-pop]')).toBe(false)
  })

  it('SESSION 07 §3/§4 — the CSS pins: neutral stage surfaces, lighter task cards + the two-line title window, the disclosure grid (source pins)', () => {
    const css = readPublic('css/dashboard.css')
    // §3: ONE neutral recipe for all stage boxes — no per-status tinted surface.
    expect(css).toContain('.stat-carousel .stat-box {')
    expect(css).not.toContain(".stat-carousel .stat-box[data-status='queued'] { background:")
    expect(css).not.toContain('--st-planning) 8%')
    // §4: the task cards step DOWN from the corrective 46% grey to a subtle tint + ring.
    expect(css).not.toContain('var(--line) 46%')
    // §4: the two-line title window.
    expect(css).toContain('-webkit-line-clamp: 2')
    // §2: the disclosure list's two-column desktop grid.
    expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))')
    // S08/F1 (the owner's order — border parity): the stage boxes carry the exact
    // .ov-box surface — the 1px var(--line) hairline + NO ring.
    expect(css).toContain('border: 1px solid var(--line)')
    expect(css).not.toMatch(/\.stat-carousel \.stat-box \{[^}]*border: none/)
    // S08/F2: the identity-hue bar is RETIRED from the carousel rows.
    expect(css).not.toContain('.spr-bar {')
  })

  // S08 (the owner's order F5): the check-in strip's visibility toggle —
  // dash_show_checkin joins the migration-0022 family. Default ON (the current
  // behavior); off = the WHOLE feature is dark on the dashboard (no strip, not even
  // the quiet caught-up line) and the due query never runs; the timer model is
  // untouched (re-enabling shows the true accumulated list).
  it('S08/F5 — the check-in toggle: default ON renders the strip; PATCH dash_show_checkin=0 hides the WHOLE strip (not even the quiet line); re-enabling restores the true accumulated due list', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const due1 = await createProject(app, auth, 'Due One', 'planning')
      const due2 = await createProject(app, auth, 'Due Two', 'operational')
      const old = new Date(Date.now() - 30 * DAY).toISOString()
      await db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [old, due1])
      await db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [old, due2])

      // Default ON (migration 0080's DEFAULT 1): the strip renders with the true count.
      const on = await dashHtml(app, auth)
      expect(on).toContain('checkin-wrap')
      expect(on).toContain('aria-label="2 projects to check"')

      // The prefs contract: GET /api/settings carries the new field (default 1).
      const prefsBefore = (await (await app.fetch(new Request('http://local/api/settings', { headers: auth }))).json()) as { prefs: { dash_show_checkin: number } }
      expect(prefsBefore.prefs.dash_show_checkin).toBe(1)

      // PATCH the toggle off (the 0022 family's write arm — the generic SET builder).
      const patch = await app.fetch(new Request('http://local/api/settings', { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ dash_show_checkin: 0 }) }))
      expect(patch.status).toBe(200)
      const prefsAfter = (await (await app.fetch(new Request('http://local/api/settings', { headers: auth }))).json()) as { prefs: { dash_show_checkin: number } }
      expect(prefsAfter.prefs.dash_show_checkin).toBe(0)

      // OFF: the ENTIRE feature is dark — no toggle strip, no pill, no panel, and
      // not even the is-quiet caught-up line (the owner's "never see it").
      const off = await dashHtml(app, auth)
      expect(off).not.toContain('checkin-wrap')
      expect(off).not.toContain('checkin-toggle')
      expect(off).not.toContain('data-checkin-panel')
      expect(off).not.toContain('Project check-in')
      expect(off).not.toContain('All caught up')
      // The carousel + the rest of the dashboard render as always.
      expect(off).toContain('stat-strip stat-boxes')

      // The timers keep recording silently: a fresh check-in lands while the strip
      // is off, and re-enabling shows the HONEST post-check-in state (1 due, not 2).
      await app.fetch(new Request(`http://local/api/projects/${due1}/check-in`, { method: 'POST', headers: auth }))
      const back = await app.fetch(new Request('http://local/api/settings', { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ dash_show_checkin: 1 }) }))
      expect(back.status).toBe(200)
      const restored = await dashHtml(app, auth)
      expect(restored).toContain('checkin-wrap')
      expect(restored).toContain('aria-label="1 projects to check"')
      expect(restored).toContain('Due Two')
      expect(restored).not.toContain('aria-label="2 projects to check"')
    } finally {
      close()
    }
  })
})
