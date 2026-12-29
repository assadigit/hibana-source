import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Db } from '../db/types'

// Dashboard (Phase 5, 2026-09-08): the stat boxes ride a horizontal stage carousel
// (stat-carousel + chevrons + dots) over the ACTIVE stages — PROJECT_STAGES minus
// spark; sparks live on the projects page's Ideas shelf, not here. S08 (the owner's
// order F4): the carousel is SIX boxes now — the five active stages + ARCHIVED last
// (the true 6th stage value, its own fetch + quiet empty state; the archived_state
// cold storage stays a separate tier). Each stage box shows stage icon + live count
// + statusLabel, a “View all” link to the stage's cards view, and ALL of its projects
// as compact rows. Counts for all 7 statuses stay in the JSON. Creation entrypoints
// live in the single FAB (2026-08-25).

// The carousel's stage order (0060 rename + S08/F4): work stages first, then the
// paused/terminal pair, then the archived drawer — the clue category, LAST.
const CAROUSEL = ['planning', 'queued', 'developing', 'awaiting_dev', 'operational', 'archived'] as const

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

async function createSadhanaTask(db: Db, userId: string, over: { quadrant: number; title: string; pinned?: number; done?: number; note?: string; progress?: string; deleted_at?: string | null; cleared_at?: string | null; updated_at?: string }) {
  const id = crypto.randomUUID()
  const created = '2026-08-01T00:00:00.000Z'
  await db.execute(
    `INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, progress, pinned, done, deleted_at, cleared_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, '📌', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, over.quadrant, over.title, over.note ?? '', over.progress ?? 'untouched', over.pinned ?? 0, over.done ?? 0, over.deleted_at ?? null, over.cleared_at ?? null, created, over.updated_at ?? created],
  )
  return id
}

describe('dashboard stat boxes', () => {
  it('shows the stage carousel over the 6 active stages with skc-row cards; spark has no box, no solved box, no create controls', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const ideaA = await createProject(app, auth, 'Idea A', 'spark')
      await createProject(app, auth, 'Idea B', 'spark')
      const planning = await createProject(app, auth, 'Planning P', 'planning')
      const developing = await createProject(app, auth, 'Developing D', 'developing')
      await createProject(app, auth, 'AwaitingDev A', 'awaiting_dev')
      const operational = await createProject(app, auth, 'Operational O', 'operational')
      // S08/F4: the 6th stage seeds ONE archived project — the box must list it like
      // every sibling (same row grammar, its own count).
      const archived = await createProject(app, auth, 'Kept Clue K', 'archived')

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      expect(res.status).toBe(200)
      const html = await res.text()
      // Scoped to the carousel shell — slice from the carousel wrapper to the notebook
      // section below. S42 (owner: "make handles over them") → S184 (the layout audit,
      // item 5): the handles LEFT the stage overlay for the NAV ROW (static siblings
      // flanking the dots, below the strip) — an overlay handle sat ON the last visible
      // column's rows + badges (the "arrow overlaps the red badge" / "Developing column
      // cut off" reports). The snap rail (x mandatory + start) owns column-edge stops.
      const strip = html.slice(html.indexOf('stat-carousel'), html.indexOf('class="card notebook'))

      // The carousel shell: stage anchor + track + the nav row (dots flanked by the
      // prev/next handles).
      expect(strip).toContain('stat-carousel')
      expect(strip).toContain('stat-stage')
      expect(strip).toContain('data-stat-track')
      expect(strip).toContain('data-stat-prev')
      expect(strip).toContain('data-stat-next')
      expect(strip).toContain('data-stat-dots')
      // Order pin: the stage wraps the track only now; the handles ride the NAV row
      // (prev → dots → next), after the stage in the DOM.
      const stageAt = strip.indexOf('stat-stage')
      const trackAt = strip.indexOf('data-stat-track')
      const navAt = strip.indexOf('stat-carousel-nav')
      const prevAt = strip.indexOf('data-stat-prev')
      const dotsAt = strip.indexOf('data-stat-dots')
      const nextAt = strip.indexOf('data-stat-next')
      expect(stageAt).toBeGreaterThan(-1)
      expect(trackAt).toBeGreaterThan(stageAt)
      expect(navAt).toBeGreaterThan(trackAt)
      expect(prevAt).toBeGreaterThan(navAt)
      expect(dotsAt).toBeGreaterThan(prevAt)
      expect(nextAt).toBeGreaterThan(dotsAt)

      // One box per ACTIVE stage, in carousel order; the boxes carry no status badges
      // (icon-chip + stat-count + stat-label replaced them). Session 14: empty stages
      // (queued here) carry .is-empty — app.css hides them on phones. S08/F4: the
      // sixth box (archived, seeded with ONE project here) is a first-class sibling.
      // Splitting on the tag PREFIX so both plain and is-empty boxes are captured.
      const boxes = strip.split('<div class="stat stat-box').slice(1)
      expect(boxes.map((b) => (b.match(/data-status="(\w+)"/) ?? [])[1])).toEqual([...CAROUSEL])
      expect((strip.match(/class="stat stat-box is-empty"/g) ?? []).length).toBe(1)
      // S08/F4 pins: the archived box's label + row + view-all link; the archived
      // project rides it like every sibling row.
      expect(strip).toContain('data-status="archived"')
      expect(strip).toContain('>Archived<')
      expect(strip).toContain('href="/projects.html?status=archived&view=cards"')
      expect(strip).toContain('Kept Clue K')
      expect(strip).toContain(`/project.html?id=${archived}`)
      expect(strip).toContain('class="stat stat-box is-empty" data-status="queued"')
      expect(strip).not.toContain('data-status="spark"')
      expect(strip).toContain('class="icon-chip board-col-ico"')
      // 2026-09-09: the stat-count now carries a title="N projects" tooltip; the test
      // matches the opening tag prefix so it survives the added attribute.
      // S85: the count is now a shared board pill (stat-count board-count) placed
      // AFTER the label — the unified icon+label+count header convention.
      expect(strip).toContain('<b class="stat-count board-count"')
      expect(strip).toContain('class="stat-label board-col-label"')
      // S137 renames: Queued → Up Next, Awaiting Development → On Hold.
      for (const label of ['Planning', 'Up Next', 'Developing', 'On Hold', 'Operational']) {
        expect(strip).toContain(`>${label}<`)
      }
      expect(strip).not.toContain('badge-')

      // P&T SESSION 07 (§3): the project entries are PLAIN ROWS — the bordered
      // mini-card chrome retired (corrective round) and the per-row DATE line
      // (.spr-when — "Checked {x}" / "Updated {x}") RETIRES with it: the two
      // vocabularies never share a surface again, the check-in panel owns all
      // freshness language, and the row reads the bold name + the bug bubble.
      // S08 (§F2, the owner's order): the identity-hue accent bar (.spr-bar) is
      // REMOVED from the carousel rows — the minimalist view; the absence pin is the
      // unit teeth (dashboard.css retired the block with it). The whole row still
      // navigates via data-nav-url and drag still changes status (the drag tooltip
      // carries the instruction alone).
      expect(strip).toContain('class="spr-main"')
      expect(strip).not.toContain('spr-bar')
      expect(strip).not.toContain('spr-when')
      expect(strip).not.toContain('class="skc-open"')
      expect(strip).not.toContain('skc-signals')
      expect(strip).not.toContain('sig-chip')
      expect(strip).not.toContain('skc-updated')
      expect(strip).not.toContain('stat-kanban-card') // the bordered mini-card is gone
      expect(strip).not.toContain('· Updated ')
      expect(strip).not.toContain('· Checked ')
      expect(strip).toContain('data-nav-url="/project.html?id=')
      expect(strip).toContain(`/project.html?id=${planning}`)
      expect(strip).toContain(`/project.html?id=${developing}`)
      expect(strip).toContain(`/project.html?id=${operational}`)

      // Sparks never render here — they live on the projects page's shelf. S08/F4:
      // the archived row DOES render here (the 6th box is the clue's home).
      expect(strip).not.toContain('Idea A')
      expect(strip).not.toContain(`/project.html?id=${ideaA}`)
      expect((strip.match(/class="stat-proj-row"/g) ?? []).length).toBe(5)

      // Each merged box keeps only its “view all” link — the per-status quick-add buttons
      // were removed in favour of the single creation FAB (user request 2026-08-25), so no
      // box carries a create control anymore. S129 (owner request): the container's own
      // floating "New project" button is retired too — the slice carries ZERO
      // data-projectquickadd (creation lives in the global capture FAB's menu).
      expect(strip).not.toContain('data-quickadd-open')
      expect((strip.match(/data-projectquickadd/g) ?? []).length).toBe(0)
      // S115: the demoted cards-view hop — muted text, the arrow icon is gone.
      // S08/F4: SIX view-all links now (the archived box carries its own).
      expect((strip.match(/class="muted small stat-viewall"/g) ?? []).length).toBe(6)
      // S184: the no-arrow pin re-scopes to the STAGE (the boxes' region) — the slice
      // beyond it now legitimately carries arrows: the overview head's new card-level
      // "Go to tasks" link + this carousel's nav-row handles' chevrons.
      const stage = strip.slice(strip.indexOf('stat-strip'), strip.indexOf('stat-carousel-nav'))
      expect(stage).not.toContain('icon arrow')
      for (const s of CAROUSEL) expect(strip).toContain(`/projects.html?status=${s}&view=cards`)

      // Order: to-do → stat boxes → notebook → recent activity. The Ideas shelf is gone.
      expect(html.indexOf('dash-todo-section')).toBeLessThan(html.indexOf('stat-strip stat-boxes'))
      expect(html.indexOf('stat-strip stat-boxes')).toBeLessThan(html.indexOf('class="card notebook'))
      expect(html.indexOf('class="card notebook')).toBeLessThan(html.indexOf('Recent activity'))
      expect(html).not.toContain('Ideas shelf')
      expect(html).not.toContain('spark-chip')

      // The obsolete solved-this-week stat box is gone (nothing solved here, so not even
      // the to-do strip chip renders) — the metric survives only in the JSON for API
      // compatibility.
      expect(html).not.toContain('dash-solved')
      expect(html).not.toContain('this week')

      // The section heading carries the same go-to pattern as the to-do list (Phase 5).
      // S179 (advisor block 5): the heading joined the ONE section pattern — the
      // title wears .dash-sec-title with the go-to link at the inline-end.
      // S184 (the layout audit, item 4): every card-level head link wears the ONE
      // .dash-sec-link grammar ("Go to [page]" + trailing arrow).
      // P&T pack (Session 1): ONE parent head (h2 "Projects & Tasks") rides the section
      // grid above the two sibling panels; the panels' subsection titles are h3s
      // (.dash-sub-title) one ladder rung down — Projects + Tasks, stacked and distinct.
      expect(html).toContain('<h2 class="dash-sec-title">Projects &amp; Tasks</h2>')
      expect(html).toContain('<h3 class="dash-sec-title dash-sub-title">Projects</h3>')
      expect(html).toContain('<h3 id="ov-tasks-h" class="dash-sec-title dash-sub-title">Tasks')
      expect(html).toContain('<a class="dash-sec-link" href="/projects.html">')
      expect(html).toContain('Go to projects')

      // JSON branch: counts cover ALL 7 statuses (spark included + S08/F4's archived),
      // `recents` is the ACTIVE-stages query (sparks AND archived excluded — the five
      // active stages only), solvedThisWeek rides along for API compat.
      const json = await app.fetch(new Request('http://local/api/dashboard', { headers: auth }))
      const data = (await json.json()) as { counts: Record<string, number>; recents: { status: string }[]; solvedThisWeek: number }
      expect(data.counts).toEqual({ spark: 2, planning: 1, queued: 0, developing: 1, awaiting_dev: 1, operational: 1, archived: 1 })
      expect(data.recents.every((p) => p.status !== 'spark')).toBe(true)
      expect(data.recents.every((p) => p.status !== 'archived')).toBe(true)
      expect(data.recents).toHaveLength(4)
      expect(data.solvedThisWeek).toBe(0)
    } finally {
      close()
    }
  })

  it('columns list ALL their projects — no "3 recent" cap (2026-08-25), one column per carousel stage', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      for (let i = 0; i < 6; i++) await createProject(app, auth, `Research ${i}`, 'planning')
      for (let i = 0; i < 5; i++) await createProject(app, auth, `Build ${i}`, 'developing')

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      const strip = html.slice(html.indexOf('stat-strip stat-boxes'), html.indexOf('class="card notebook'))
      // One stage column per carousel stage, in order; each lists ALL its projects.
      // S08/F4: SIX columns now — the archived drawer last.
      const cols = strip.split('<div class="stat-kanban">').slice(1)
      expect(cols.length).toBe(6)
      const cards = (s: string) => (s.match(/class="stat-proj-row"/g) ?? []).length
      expect(cards(cols[0])).toBe(6) // Planning lists all six
      expect(cards(cols[1])).toBe(0) // Queued is empty
      expect(cards(cols[2])).toBe(5) // Developing lists them all
      expect(cards(cols[3])).toBe(0)
      expect(cards(cols[4])).toBe(0)
      expect(cards(cols[5])).toBe(0) // S08/F4: the archived box (empty here)
      expect(strip).toContain('Research 5') // the 6th item — no cap
      expect(strip).toContain('Build 4')
      // empty stages carry the professional per-stage empty state (the corrective
      // spec §4: the stage's own quiet fact + the shared helper line), not a drop zone
      expect(cols[1]).toContain('stat-stage-empty')
      expect(cols[1]).toContain('No projects up next.')
      expect(cols[1]).toContain('Projects you move to this stage will appear here.')
      // S08/F4: the archived box's OWN quiet empty state — the clue register.
      expect(cols[5]).toContain('stat-stage-empty')
      expect(cols[5]).toContain('No archived projects yet.')
    } finally {
      close()
    }
  })

  it('merge: one box per stage with view-all; no per-box create buttons; every project listed exactly once, no kanban markup', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'Solo Planning', 'planning')
      await createProject(app, auth, 'Solo Developing', 'developing')
      await createProject(app, auth, 'Solo Operational', 'operational')

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      const strip = html.slice(html.indexOf('stat-strip stat-boxes'), html.indexOf('class="card notebook'))

      // Exactly one box per active stage, each with a view-all link and NO create button
      // (user request 2026-08-25). Session 14: the two stages without projects
      // (queued/awaiting_dev) are marked .is-empty. S129 (owner request): the unified
      // container's floating New-project FAB is retired — the slice spans it with ZERO
      // data-projectquickadd inside (the boxes stay create-free; the global capture
      // FAB's menu is the creation path).
      expect((strip.match(/class="stat stat-box[^"]*" data-status="/g) ?? []).length).toBe(6)
      expect((strip.match(/class="stat stat-box is-empty" data-status="/g) ?? []).length).toBe(3)
      expect(strip).not.toContain('data-quickadd-open')
      expect((strip.match(/data-projectquickadd/g) ?? []).length).toBe(0)
      expect(strip).toContain('>View all</a>')
      expect(strip).toContain('/projects.html?status=planning&view=cards')
      expect(strip).toContain('/projects.html?status=developing&view=cards')
      expect(strip).toContain('/projects.html?status=operational&view=cards')
      // S08/F4: the archived box carries the same hop.
      expect(strip).toContain('/projects.html?status=archived&view=cards')

      // Every project appears exactly once — no more stat-box + kanban duplication.
      expect((strip.match(/class="stat-proj-row"/g) ?? []).length).toBe(3)
      expect(html).not.toContain('mini-kanban')
      expect(html).not.toContain('kanban-col')

      // S115: zero secondary lines — the skc-updated meta line is retired everywhere.
      expect(strip).not.toContain('skc-updated')
    } finally {
      close()
    }
  })
})

describe('dashboard to-do preview', () => {
  it('renders shared active tasks with custom names, pinned-first + newest-created ordering (S106), prog-dots, note chips, and the per-card 4-visible cap', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const other = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Pinned old', pinned: 1, updated_at: '2026-08-01T01:00:00.000Z' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Newest open', updated_at: '2026-08-02T01:00:00.000Z' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Older open', updated_at: '2026-08-01T02:00:00.000Z' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Fourth open', updated_at: '2026-08-01T01:30:00.000Z' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Fifth preview', updated_at: '2026-08-01T01:15:00.000Z' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Sixth hidden', updated_at: '2026-08-01T01:10:00.000Z' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Task with note', note: 'Remember the supporting detail', progress: 'in_progress' })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Completed', done: 1 })
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Deleted', deleted_at: '2026-08-03T00:00:00.000Z' })
      await createSadhanaTask(db, other, { quadrant: 1, title: 'Foreign task' })
      await app.fetch(new Request('http://local/api/sadhana/quadrants/1', { method: 'PATCH', headers: auth, body: JSON.stringify({ name: 'My focus' }) }))
      const styleRes = await app.fetch(new Request('http://local/api/sadhana/quadrants/1', { method: 'PATCH', headers: auth, body: JSON.stringify({ name: 'My focus', icon_id: '🎯', accent_color: 'accent-purple' }) }))
      expect(styleRes.status).toBe(200)
      await app.fetch(new Request('http://local/api/sadhana/quadrants/reorder', { method: 'POST', headers: auth, body: JSON.stringify({ ids: [4, 2, 1, 3] }) }))
      // S106 (owner: "the newest come on top"): the reorder above writes manual
      // POSITIONS — the dashboard must IGNORE them now (the board's own order). The
      // display order is pinned-first, then NEWEST CREATED (all seeds share one
      // created_at, so the updated_at tiebreak decides): Pinned old → Newest open →
      // Older open → Fourth open visible; Fifth preview, Sixth hidden, Task with note
      // ship hidden behind the frost pill. If position ever leaks back into the
      // dashboard sort, this exact-sequence pin breaks.

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html.indexOf('dash-todo-section')).toBeLessThan(html.indexOf('stat-strip stat-boxes'))
      expect(html).toContain('To-Do List')
      expect(html).toContain('Go to to-do list')
      expect(html).toContain('My focus')
      // 2026-09 neutral quadrants: a user-PICKED accent still renders (the accentAttr)…
      expect(html).toContain('style="--dash-q-accent: var(--accent-purple)"')
      // S93 (owner round, item 6): the 16 pastel swatches are BACK in the dashboard
      // popover (data-dash-accent rides every swatch button) — the minimalist-era
      // 'no accent anywhere' assertion retired with them. The emoji symbol
      // rides the Phase 7 item 1 picker button's data-current.
      expect(html).toContain('data-current="🎯"')
      // S101 (QA-found regression pin): the swatch map once shipped as a PLAIN string
      // inside html`` — every button escaped, the popover rendered a wall of
      // &lt;button&gt; text and the dashboard's 16-color picker was UNUSABLE (live
      // since S93; the sadhana board's client-built picker was the working one).
      // 17 real swatch buttons per quadrant (16 colors + the ∅ clear) × 4 quadrants,
      // the picked accent-purple swatch rides ' is-selected', NEVER an escaped tag.
      expect((html.match(/<button type="button" class="dash-style-swatch[ "]/g) ?? []).length).toBe(68)
      expect(html).toContain('class="dash-style-swatch is-selected" data-dash-accent="accent-purple"')
      // The bug signature: the swatch row's own content starting with an ESCAPED tag
      // (user content elsewhere may legitimately escape — this pin is scoped).
      expect(html).not.toMatch(/dash-style-swatches"[^>]*>&lt;/)
      // S85: the "Active N" text counter is the shared board-count PILL now — bare
      // digits + title/aria meaning, same convention as the stage columns' counts.
      expect(html).toContain('data-dash-quadrant-count="1"')
      expect(html).toMatch(/class="dash-todo-counter board-count"[^>]*title="Active count"[^>]*>7</)
      const dashboardQuadrants = [...html.matchAll(/data-dash-quadrant="(\d)"/g)].map((match) => Number(match[1]))
      expect(dashboardQuadrants).toEqual([4, 2, 1, 3])
      // S182 (owner: "add a background for to-do list section, like the one quick note
      // has"): the section body rides inside ONE .card panel — the Quick Notebook's
      // section-card grammar. S183 (the depth audit — the owner's 4-layer model):
      // the HEAD rides INSIDE the panel as its header strip (L2 realized as part of
      // L3 — the S179 above-card placement retires), and every quadrant list rides in
      // its own .dash-todo-listwrap (the fade-edge anchor). The projects + overview +
      // activity bodies join the same panel grammar.
      expect(html).toContain('<div class="dash-todo-panel card">')
      expect(html).toMatch(/<div class="dash-todo-panel card">\s*<header class="dash-todo-head dash-sec-head">/)
      expect(html).toContain('<div class="dash-todo-listwrap">')
      // P&T corrective round (spec §2): the projects + tasks sibling panels are ONE
      // merged parent card (.dash-pt-panel) — head strip → Projects body → hairline
      // divider → the Tasks subsection (#ov-tasks, .dash-ov) inside it.
      expect(html).toContain('<div class="dash-pt-panel card">')
      expect(html).toContain('<section class="dash-ov ov" id="ov-tasks" aria-labelledby="ov-tasks-h">')
      expect(html).not.toContain('dash-projects-panel')
      expect(html).not.toContain('dash-ov-panel')
      expect(html).toContain('<div class="dash-activity-panel card">')
      // S184 (the layout audit, item 4): the overview head gains its card-level link
      // (/tasks.html — the S126 destination page built for exactly this surface), the
      // activity head's "View all" retires into the "Go to [page]" grammar (its honest
      // destination is the projects page — the feed IS the recently-updated projects
      // list), and every head link wears .dash-sec-link.
      expect(html).toContain('<a class="dash-sec-link" href="/tasks.html">')
      expect(html).toContain('Go to tasks')
      expect(html).toContain('<a class="dash-sec-link" href="/to-do-list">')
      expect(html).toContain('Go to to-do list')
      expect(html).not.toContain('<a class="small" href="/projects.html">')
      // The notebook's head joins the same grammar (quicknotes-helpers.ts).
      expect(html).toMatch(/<section class="card notebook notebook-dashboard">\s*<div class="dash-notebook-head dash-sec-head">/)
      // WEB-11 (#12): "Go to notebook" RETIRES from the Quick Notebook head (the
      // whiteboard page it pointed at is gone — the canvas owns the boards). The head
      // keeps the ⋯ settings button alone; the archive "View all (N)" button still
      // rides the sticky heading's own line (.dash-note-headrow, WEB-7).
      expect(html).not.toContain('Go to notebook')
      expect(html).not.toContain('href="/whiteboard.html"')
      expect(html).toContain('data-nb-settings')
      // S182 (owner: "same height… the rest gets scroll"): the S106 frost pill + the
      // hidden-row shipping RETIRE — no reveal button ships, and every rendered row
      // is visible in the DOM (the fixed 3-row window + the list's scroll own the
      // reveal).
      expect(html).not.toContain('data-dash-see-more')
      expect(html).not.toContain('dash-todo-more-pill')
      // 2026-09-06 (k): the quick-add moved out of the customize popover into a circular
      // + FAB on the quadrant's corner + its hidden inline form.
      expect(html).toContain('data-dash-quickadd-fab="1"')
      expect(html).toContain('data-dash-quickadd-form="1"')
      expect((html.match(/<li class="dash-todo-task[^"]*" data-dash-task-id/g) ?? []).length).toBe(7)
      // S182: ZERO hidden rows — all 7 ship visible (was 4 + 3 hidden behind the pill).
      expect(html).not.toMatch(/<li class="dash-todo-task[^"]*"[^>]*hidden/)
      expect(html).toContain('Fifth preview')
      expect(html).toContain('Sixth hidden')
      // The exact S106 display order (position-agnostic): titles in DOCUMENT order —
      // the pinned first, then newest-updated via the shared created_at tiebreak.
      const titleOrder = [...html.matchAll(/data-task-title="[^"]*">([^<]*)<\/span>/g)].map((m) => m[1])
      expect(titleOrder.slice(0, 4)).toEqual(['Pinned old', 'Newest open', 'Older open', 'Fourth open'])
      expect(titleOrder.slice(4)).toEqual(['Fifth preview', 'Sixth hidden', 'Task with note'])

      // Phase 5: the progress control is the same 3-dot prog-track as the board page —
      // one dot per state (current one p-active) + the state label; 'Task with note'
      // is in_progress.
      expect((html.match(/class="prog-track /g) ?? []).length).toBe(7)
      expect((html.match(/class="prog-dot /g) ?? []).length).toBe(21)
      expect(html).toContain('prog-dot p-inprog p-active')
      expect(html).toContain('<span class="prog-lbl">In progress</span>')

      // Phase 5: the latest task note rides the row as a chip (data-note/count) — the
      // client's note panel opens from it without another fetch. 'Task with note'
      // carries exactly one (its legacy note column).
      expect((html.match(/class="dash-note-chip"/g) ?? []).length).toBe(1)
      expect(html).toContain('data-note="Remember the supporting detail"')
      expect(html).toContain('data-note-count="1"')

      // Phase 5: the per-task ⋯ menu (edit / notes / delete) + the inline edit form.
      expect((html.match(/class="dash-todo-menu"/g) ?? []).length).toBe(7)
      expect((html.match(/data-dash-edit-open="/g) ?? []).length).toBe(7)
      expect((html.match(/data-dash-note-panel="/g) ?? []).length).toBe(7)
      expect((html.match(/data-dash-delete="/g) ?? []).length).toBe(7)
      expect((html.match(/data-dash-edit-form="/g) ?? []).length).toBe(7)

      // One customize popover per quadrant; the icon button AND the hover pen
      // (2026-09-02 rename affordance) are both triggers for it → 2 per quadrant.
      expect((html.match(/data-dash-style-pop="\d"/g) ?? []).length).toBe(4)
      expect((html.match(/data-dash-style="\d"/g) ?? []).length).toBe(8)
      expect((html.match(/class="dash-todo-pen"/g) ?? []).length).toBe(4)
      expect(html.indexOf('Pinned old')).toBeLessThan(html.indexOf('Newest open'))
      expect(html.indexOf('Newest open')).toBeLessThan(html.indexOf('Older open'))
      expect(html).not.toContain('Foreign task')
      expect(html).not.toContain('Completed')
      expect(html).not.toContain('Deleted')
    } finally {
      close()
    }
  })

  // S97 (the quadrant deep links): the over-cap "+N more" link lands ON THE
  // QUADRANT it overflows (/to-do-list#Q<id>, the board's arrival system) instead
  // of the board top. 10 quadrant-2 tasks → 8 rendered + 2 over → the link pins
  // its href + tooltip + copy; exactly ONE link rides (the other quadrants are
  // empty → placeholder rows, never the link).
  // S100 (the goto-chip language): the link carries the ↗ chip glyph inline (the
  // →/← text-arrow ::after pair retired) — the same SVG path the rail panel's
  // goto chips speak.
  it('renders the over-cap link deep-linked to its quadrant, with the ↗ chip glyph', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      for (let i = 1; i <= 10; i++) await createSadhanaTask(db, user, { quadrant: 2, title: `Strategic ${i}` })

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html).toContain('href="/to-do-list#Q2"')
      expect(html).toContain('title="Open this box on the board"')
      expect(html).toContain('+2 more on the board')
      expect((html.match(/class="dash-todo-more dash-todo-more-link"/g) ?? []).length).toBe(1)
      // S182: the link rides INSIDE the scrollable list as its LAST row (was: a sibling
      // below the ul) — reached by the same scroll that walks rows 4–8.
      expect(html).toMatch(/<li class="dash-todo-more-row"><a class="dash-todo-more dash-todo-more-link"/)
      expect(html).toContain('<path d="M7 7h10v10M7 17 17 7"/>')
    } finally {
      close()
    }
  })

  // S94 (owner item 10): an empty quadrant shows the CENTERED placeholder row — the
  // server ships it (before, an empty quadrant rendered a literally empty <ul>; the
  // :empty::before fallback read attr(data-empty-hint), which nothing ever set).
  it('renders the empty-quadrant placeholder copy for quadrants with zero tasks', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createSadhanaTask(db, user, { quadrant: 1, title: 'Only task' })

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      // Quadrant 1 has its task; the other three quadrants carry the placeholder.
      // S179 (advisor block 8) → S182 → S187 (owner: the to-do empty-state round):
      // the placeholder is ONE quiet STATUS LINE — per-quadrant copy, NO action
      // inside it (the "Add a task" text button is retired; the header ＋, now named
      // "Add task to {quadrant}", is the one add path) — on the .dash-todo-empty row
      // INSIDE the list window, and the card keeps the SAME fixed height as its
      // siblings ("whether filled or empty", the owner's words).
      expect((html.match(/class="dash-todo-empty"/g) ?? []).length).toBe(3)
      expect(html).toContain('Nothing scheduled ahead.')
      expect(html).toContain('Nothing pressing right now.')
      expect(html).toContain('Nothing urgent right now.')
      expect(html).not.toContain('Nothing waiting here.')
      expect(html).not.toContain('class="dash-todo-add-text"')
      // The S187 a11y pin: the header ＋ carries the quadrant's own name (Q1 is the
      // filled one here — its label names the DEFAULT title; the three empty ones
      // name theirs). WEB-12 (#4): the defaults are the four new titles.
      expect(html).toContain('aria-label="Add task to Urgent"')
      // The strip rides INSIDE the quadrant's list.
      expect(html).toMatch(/<ul class="dash-todo-list">\s*<li class="dash-todo-empty">/)
      // S182: the empty-quadrant collapse hook RETIRED — every card ships the plain
      // .dash-todo-quadrant class (one fixed-height shape, filled or empty).
      expect(html).not.toContain('is-quadrant-empty')
    } finally {
      close()
    }
  })
})

describe('dashboard view options (2026-08-26)', () => {
  it('reorders sections per dash_order (notebook can be first)', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'P', 'spark')
      await app.fetch(
        new Request('http://local/api/settings', { method: 'PATCH', headers: auth, body: JSON.stringify({ dash_order: 'notebook,header,projects,activity' }) }),
      )

      // PATCH persists; GET round-trips the new column.
      const got = await app.fetch(new Request('http://local/api/settings', { headers: auth }))
      const { prefs } = (await got.json()) as { prefs: { dash_order: string } }
      expect(prefs.dash_order).toBe('notebook,header,projects,activity')

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html.indexOf('class="card notebook')).toBeLessThan(html.indexOf('stat-strip stat-boxes'))
      expect(html.indexOf('stat-strip stat-boxes')).toBeLessThan(html.indexOf('Recent activity'))
    } finally {
      close()
    }
  })

  it('hides sections whose dash_show_* is 0', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'P', 'spark')
      await app.fetch(
        new Request('http://local/api/settings', { method: 'PATCH', headers: auth, body: JSON.stringify({ dash_show_activity: 0, dash_show_notebook: 0 }) }),
      )

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html).not.toContain('Recent activity')
      expect(html).not.toContain('class="card notebook')
      expect(html).toContain('stat-strip stat-boxes')
    } finally {
      close()
    }
  })

  it('shows an empty state when every section is hidden', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await app.fetch(
        new Request('http://local/api/settings', {
          method: 'PATCH',
          headers: auth,
          body: JSON.stringify({ dash_show_header: 0, dash_show_projects: 0, dash_show_todo: 0, dash_show_notebook: 0, dash_show_activity: 0 }),
        }),
      )

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html).toContain('dash-empty')
    } finally {
      close()
    }
  })
})
describe('dashboard merged "Continue where you left off" component (S85)', () => {
  // S85 (owner redesign instruction #1): the server "Resume work" card was REMOVED —
  // it and the client "Pick up where you left off" strip used to both surface the
  // same project with two different timestamps (updated_at vs open-time) and no
  // explanation of the difference. The ONE surface left is the client component
  // (js/resume.js — hero + chips from the hibana-resume localStorage store, the
  // single "last touched = last OPENED" definition). These tests pin the server
  // contract: no duplicate resume card renders, whatever the data.
  it('never renders the old dash-resume card — even with a fresh doing project', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, "Older developing", "developing")
      // a tiny delay so the second one has a newer updated_at (the query orders by updated_at DESC)
      await new Promise((r) => setTimeout(r, 20))
      const doing2 = await createProject(app, auth, 'Latest developing', 'developing')
      await createProject(app, auth, 'A spark', 'spark')
      await createProject(app, auth, 'A awaiting_dev', 'awaiting_dev')

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      expect(res.status).toBe(200)
      const html = await res.text()
      // The server card is gone — no "Resume work" surface, no updated_at timestamp
      // competing with the client's last-opened one.
      expect(html).not.toContain('dash-resume')
      expect(html).not.toContain('Resume work')
      // The dashboard shell itself still renders (the doing projects appear in the
      // stage carousel as before — nothing else regressed with the card's removal).
      expect(html).toContain(`/project.html?id=${doing2}`)
      expect(html).toContain('Latest developing')
      // No other "resume" surface rides the fragment either (the client component
      // injects itself from localStorage at runtime — never server HTML).
    } finally {
      close()
    }
  })

  it('renders no resume card markup at all when there is no developing project', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      await createProject(app, auth, 'Just an idea', 'spark')
      await createProject(app, auth, 'Planning', 'planning')
      await createProject(app, auth, 'AwaitingDev', 'awaiting_dev')

      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html).not.toContain('dash-resume')
    } finally {
      close()
    }
  })

  it('is user-scoped: another user\'s developing project never appears in the dashboard html', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      // Another user's doing project (created directly in the DB, never via the authed app)
      const other = await makeUser(db, { email: 'other@x.local', username: 'other' })
      await db.execute(
        "INSERT INTO projects (id, user_id, title, status, type, sort_order, created_at, updated_at) VALUES (?, ?, 'Other user secret', 'developing', 'personal', 0, ?, ?)",
        [crypto.randomUUID(), other, new Date().toISOString(), new Date().toISOString()],
      )
      // user has no doing project → no resume card
      const res = await app.fetch(new Request('http://local/api/dashboard', { headers: { ...auth, 'HX-Request': 'true' } }))
      const html = await res.text()
      expect(html).not.toContain('dash-resume')
      expect(html).not.toContain('Other user secret')
    } finally {
      close()
    }
  })
})

// S180 (owner block 7): the resume SEED — the strip's server fallback for a
// browser whose hibana-resume store is empty. Contract: the 4 most recently
// EDITED items (projects — sparks mapped to k='spark' — + vault notes, by
// updated_at DESC), user-scoped, in the exact entry shape the client store
// records. The seed is display-only on the client (never written to the store —
// the S105 recording rule stands).
describe('resume seed (S180) — GET /api/dashboard/resume-seed', () => {
  it('returns the 4 most recently edited projects + vault notes, newest first, sparks mapped', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const now = Date.now()
      const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
      // Two projects via the API (created ~now)…
      const sparkId = await createProject(app, auth, 'A spark idea', 'spark')
      const projId = await createProject(app, auth, 'Website rebuild', 'developing')
      // …then backdate their updated_at + add vault notes with a known ladder:
      // noteNew (1h) > project (8h) > spark (20h) > noteOld (2d) > beyond-cap (5d).
      await db.execute('UPDATE projects SET updated_at = ? WHERE id = ?', [iso(8 * 3600_000), projId])
      await db.execute('UPDATE projects SET updated_at = ? WHERE id = ?', [iso(20 * 3600_000), sparkId])
      const ins = (id: string, title: string, msAgo: number) =>
        db.execute(
          'INSERT INTO vault_notes (id, user_id, title, content, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, user, title, 'x', '', iso(msAgo), iso(msAgo)],
        )
      await ins('vn-new', 'Reading list', 3600_000)
      await ins('vn-old', 'Old scratch', 2 * 86400_000)
      await ins('vn-cap', 'Beyond the cap', 5 * 86400_000)

      const res = await app.fetch(new Request('http://local/api/dashboard/resume-seed', { headers: auth }))
      expect(res.status).toBe(200)
      const { entries } = (await res.json()) as { entries: Array<{ k: string; id: string; t: string; ts: number; b?: string }> }
      expect(entries).toHaveLength(4)
      // Newest first, cross-table, the beyond-cap note dropped.
      expect(entries.map((e) => e.id)).toEqual(['vn-new', projId, sparkId, 'vn-old'])
      // The spark rides k='spark' (the client's urlFor → /spark.html); the project
      // keeps its stage badge; notes carry no badge.
      expect(entries[1]).toMatchObject({ k: 'project', t: 'Website rebuild', b: 'developing' })
      expect(entries[2]).toMatchObject({ k: 'spark', t: 'A spark idea', b: 'spark' })
      expect(entries[0]).toMatchObject({ k: 'note', t: 'Reading list' })
      expect(entries[0].b).toBeUndefined()
      // ts = epoch millis of updated_at (the client's timeAgo contract).
      expect(Math.abs(entries[0].ts - (now - 3600_000))).toBeLessThan(2000)
    } finally {
      close()
    }
  })

  it('is user-scoped — another user’s items never seed the strip', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const other = await makeUser(db, { email: 'seed-other@x.local', username: 'seed-other' })
      const ts = new Date().toISOString()
      await db.execute(
        "INSERT INTO projects (id, user_id, title, status, type, sort_order, created_at, updated_at) VALUES (?, ?, 'Other secret project', 'developing', 'personal', 0, ?, ?)",
        [crypto.randomUUID(), other, ts, ts],
      )
      await db.execute(
        "INSERT INTO vault_notes (id, user_id, title, content, tags, created_at, updated_at) VALUES (?, ?, 'Other secret note', 'x', '', ?, ?)",
        [crypto.randomUUID(), other, ts, ts],
      )
      const res = await app.fetch(new Request('http://local/api/dashboard/resume-seed', { headers: auth }))
      expect(res.status).toBe(200)
      const { entries } = (await res.json()) as { entries: unknown[] }
      expect(entries).toEqual([]) // the user has nothing — the seed says nothing
    } finally {
      close()
    }
  })

  // S181 (the owner's promised additions): the seed carries each project-kind
  // entry's task progress (done vs all dev_tasks) for the hero's summary line +
  // progress bar. Notes never appear in the map; task-less projects stay absent
  // (the client renders no bar when there is nothing to measure).
  it('carries per-project progress (done vs total dev_tasks) — notes and task-less rows stay out of the map', async () => {
    const { db, close } = makeTestDb()
    try {
      const user = await makeUser(db)
      const { app, auth } = await makeClient(db, user)
      const projId = await createProject(app, auth, 'Progress project', 'developing')
      const now = new Date().toISOString()
      const insTask = (status: string) =>
        db.execute(
          "INSERT INTO dev_tasks (id, project_id, title, status, priority, created_at, updated_at) VALUES (?, ?, 'T', ?, 'medium', ?, ?)",
          [crypto.randomUUID(), projId, status, now, now],
        )
      await insTask('done')
      await insTask('done')
      await insTask('in_progress')
      await db.execute(
        'INSERT INTO vault_notes (id, user_id, title, content, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['vn-prog', user, 'A note', 'x', '', now, now],
      )

      const res = await app.fetch(new Request('http://local/api/dashboard/resume-seed', { headers: auth }))
      expect(res.status).toBe(200)
      const { entries, progress } = (await res.json()) as {
        entries: Array<{ id: string; k: string }>
        progress: Record<string, { done: number; total: number }>
      }
      // The project (1 task-touched) rides the map at 2 of 3 done; the note never does.
      expect(progress[projId]).toEqual({ done: 2, total: 3 })
      expect(Object.keys(progress)).toEqual([projId])
      expect(entries.some((e) => e.id === 'vn-prog')).toBe(true)
    } finally {
      close()
    }
  })
})
