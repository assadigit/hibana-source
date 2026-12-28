import { Hono } from 'hono'
import { requireAuth } from '../auth/middleware'
import { parseQuadrantOrder, todayIn } from '../services/sadhana'
import type { Config, UserRow } from '../types'

// AP-26: 'YYYY-MM-DD' + N days in pure date space (user-tz day key arithmetic).
const addIsoDays = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// S88 — the navigation rail's SECONDARY PANEL (the VS Code Activity-Bar + Side-Bar
// pattern the owner specced): selecting a rail icon opens a list panel beside it,
// populated with that section's items under collapsible group headers. One endpoint
// serves every section in a single round trip — the panel flips between sections
// with zero additional latency, and the payload stays small (bounded lists, no
// content bodies, no excerpts).
//
// Shape (all lists user-scoped, soft-delete respected — Rule 1):
//   projects    — live (non-spark, non-parked) rows: id/title/status/due_date
//   sparks      — the Ideas shelf: id/title/folder_id (S89: grouped under folders
//                 client-side, mirroring the Notes panel's shelf anatomy). S131:
//                 window 60 → 400 — the Ideas panel must list EVERY folder's ideas,
//                 so a folder whose ideas aged past the old top-60 window must not
//                 render empty (the rows are tiny: id/title/folder_id).
//   sparkFolders— the Ideas shelves themselves: id/name/icon (S89)
//   folders     — note_folders + live note counts
//   notes       — vault note cards: id/title/icon/folder_id/starred/updated_at
//   todos       — sadhana tasks (open first, dated first): id/title/done/due_date/quadrant
//   todoNames   — the user's RENAMED quadrant names + picked accent token (S89 groups
//                 tasks under their quadrant/box name; the S93 owner round tints the
//                 quadrant groups with the user's pastel color)
//   todoOrder   — the user's saved quadrant order, parsed server-side via the ONE
//                 canonical parser (parseQuadrantOrder — '1,3,2,4' → [1,3,2,4])
//   tasks       — S93 (owner round, item 15): project tasks carrying a due_date in the
//                 next 14 days (id/title/due_date/project_id) — the calendar panel's
//                 "planned work" list draws them beside project deadlines + to-dos
//                 (the same `tasks` source /api/calendar aggregates). S100: scoped to
//                 CLIENT projects (the tasks table's only writer is the clients UI —
//                 the rows deep-link to /clients.html#task-<id>).
//   projectTasks— S94 (owner item 6): each live project's progress-BOX tasks — the
//                 projects panel's deeper tree: stage → project → box → items.
//                 S95 r2 (owner item 1): EVERY box the board renders rides now
//                 (idea/bug/planned/in_progress/done — a box with ≥1 item shows),
//                 not just the idea/bug pair. S188 (owner, CHANGE 1): UNCAPPED —
//                 every section lists ALL of its items (no “show more” row; the
//                 panel's internal scroll + sticky headers own the long lists).
//
// Grouping (status groups / quadrants / folders…) happens client-side in
// nav.js — the same rows feed several sections' views. no-store: this is live
// navigation data, never an edge/browser cache candidate (the S72 nav lesson).
interface RailProject { id: string; title: string; status: string; due_date: string | null }
interface RailSpark { id: string; title: string; folder_id: string | null }
interface RailSparkFolder { id: string; name: string; icon: string | null }
interface RailFolder { id: string; name: string; icon: string | null; note_count: number }
interface RailNote { id: string; title: string; icon: string | null; folder_id: string | null; starred: 0 | 1; updated_at: string }
interface RailTodo { id: string; title: string; done: number; due_date: string | null; quadrant: number }
interface RailTodoName { quadrant: number; name: string; accent_color: string | null }
interface RailTask { id: string; title: string; due_date: string; project_id: string }
interface RailProjectTask { id: string; title: string; status: string; project_id: string }
// S100: the client-checklist task rows — the tasks table's ONLY writer is the
// clients UI (POST /api/projects/:id/tasks from the client checklist form), so
// the Coming-up rows deep-link to /clients.html#task-<id>. The query is scoped
// to p.type='client' (a non-client row would be a dead link the UI cannot even
// produce — the checklist lives on /clients.html only, module.ts; the old
// project-page href pointed at a page that NEVER renders these rows).

export function railRoutes(cfg: Config): Hono<{ Variables: { user: UserRow } }> {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  app.get('/', async (c) => {
    const user = c.get('user')
    // AP-26: due-soon windows in the USER's timezone (was the UTC day — see notifications).
    const today = todayIn(user.timezone)
    const in14 = addIsoDays(today, 14)
    const [projects, sparks, sparkFolders, folders, notes, todos, todoNames, tasks, projectTasks] = await Promise.all([
      // S08 (the owner's order F4): the rail is planned ACTIVE work — the archived
      // STAGE joins spark in the exclusion (an out-of-production clue lives on the
      // dashboard's 6th box + the projects page's Archived group, not the rail).
      cfg.db.query<RailProject>(
        `SELECT id, title, status, due_date FROM projects
         WHERE user_id = ? AND deleted_at IS NULL AND status NOT IN ('spark', 'archived')
           AND (archived_state IS NULL OR archived_state != 'offline')
         ORDER BY updated_at DESC LIMIT 400`,
        [user.id],
      ),
      // S131 (owner: "clicking the Ideas icon must show all ideas folders"): the
      // window rides at 400 so the client's per-folder grouping stays HONEST — the
      // old 60-row window silently emptied folders whose ideas aged out of it, and
      // those folders then vanished from the panel outright (nav.js drops empty
      // groups by default). Idea rows are ~100 bytes; 400 keeps the payload a
      // navigation summary, not a content dump.
      cfg.db.query<RailSpark>(
        `SELECT id, title, folder_id FROM projects
         WHERE user_id = ? AND deleted_at IS NULL AND status = 'spark'
           AND (archived_state IS NULL OR archived_state != 'offline')
         ORDER BY updated_at DESC LIMIT 400`,
        [user.id],
      ),
      cfg.db.query<RailSparkFolder>(
        `SELECT id, name, icon FROM spark_folders WHERE user_id = ?
         ORDER BY sort_order, name COLLATE NOCASE`,
        [user.id],
      ),
      cfg.db.query<RailFolder>(
        `SELECT f.id, f.name, f.icon,
                (SELECT COUNT(*) FROM vault_notes n WHERE n.folder_id = f.id AND n.deleted_at IS NULL) AS note_count
         FROM note_folders f WHERE f.user_id = ?
         ORDER BY f.sort_order, f.name COLLATE NOCASE`,
        [user.id],
      ),
      cfg.db.query<RailNote>(
        `SELECT id, title, icon, folder_id, starred, updated_at FROM vault_notes
         WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY updated_at DESC LIMIT 40`,
        [user.id],
      ),
      cfg.db.query<RailTodo>(
        `SELECT id, title, done, due_date, quadrant FROM sadhana_tasks
         WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY done ASC, (due_date IS NULL), due_date ASC, position ASC LIMIT 60`,
        [user.id],
      ),
      cfg.db.query<RailTodoName>(
        'SELECT quadrant, name, accent_color FROM sadhana_quadrant_names WHERE user_id = ?',
        [user.id],
      ),
      cfg.db.query<RailTask>(
        `SELECT t.id, t.title, t.due_date, t.project_id FROM tasks t
         JOIN projects p ON p.id = t.project_id
         WHERE p.user_id = ? AND p.deleted_at IS NULL AND p.type = 'client'
           AND t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?
         ORDER BY t.due_date ASC LIMIT 15`,
        [user.id, today, in14],
      ),
      // S94 (owner item 6) + S95 r2 (owner item 1): the projects panel's deeper tree —
      // each live project's progress-BOX tasks, EVERY box the board renders (a box
      // with ≥1 item grows its branch). Scoped by the JOIN (Rule 1), soft-delete +
      // offline-parked respected, priority-first like the board (urgent → low).
      // S188 (owner, CHANGE 1 — "Show ALL items in every section. Do not cap the
      // list."): the old LIMIT 200 is RETIRED — a section with 300 ideas lists all
      // 300 (the panel scrolls internally with sticky headers now, so a long list
      // stays readable; the rows are tiny id/title/status rows, and this is a
      // solo-user app — the payload stays a navigation summary by its SHAPE, not
      // by a row cap). The projects window above rides at 400 (the S131 sparks
      // precedent — every stage's projects fit).
      cfg.db.query<RailProjectTask>(
        `SELECT t.id, t.title, t.status, t.project_id FROM dev_tasks t
         JOIN projects p ON p.id = t.project_id
         WHERE p.user_id = ? AND p.deleted_at IS NULL
           AND p.status NOT IN ('spark', 'archived') AND (p.archived_state IS NULL OR p.archived_state != 'offline')
           AND t.status IN ('idea','bug','planned','in_progress','done')
         ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                  t.sort_order, t.created_at DESC`,
        [user.id],
      ),
    ])
    return c.json(
      {
        projects,
        sparks,
        sparkFolders,
        folders,
        notes,
        todos,
        todoNames,
        todoOrder: parseQuadrantOrder(user.sadhana_quadrant_order),
        tasks,
        projectTasks,
      },
      200,
      { 'Cache-Control': 'no-store' },
    )
  })

  return app
}
