// Projects routes — extracted from projects.ts Phase 4.
// CRUD + detail render + dev tasks + tags + logo (17 routes total).
import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth } from '../../auth/middleware'
import { etag, jsonBody, extForMime, mimeForPath, sniffImageMime, isHtmx, identityCacheControl } from '../../lib/http'
import { trFor, localeOf, type Locale } from '../../lib/i18n'
import { githubClient, type GitHubConfig } from '../../services/github'
import { purgeShotBytes, shotStoreFor } from '../../services/shotstore'
import { hitRateLimit, RATE_RULES, clientIp } from '../../services/ratelimit'
import { uuid } from '../../lib/ids'
import { queryIn } from '../../lib/inchunk'
import { isValidCatPair } from '../../lib/categories'
import type { Config, ProjectRow, UserRow } from '../../types'
import { toastHtml, getOwnedProject, STATUS_LABEL } from '../../lib/html'
import { noteSchema, projectReorderSchema, sparkFolderSchema, updateProjectSchema, createProjectSchema, listProjectsSchema, uuidSchema } from '../../validation/schemas'
import { writeTombstone } from '../../services/sync/tombstones' // S05 (desktop port §8.2.1)
import { idempotencyVerdict } from '../../services/sync/idempotency' // S05 (§8.2.2)
import type { SparkFolderRow } from '../../types'
import { loadProjectProgress, STALE_IN_MOTION_STATUSES, staleCutoffIso } from './helpers'
import type { SparkHit } from './helpers'
import {
  loadTags, loadProjectSignals,
  listFragment, glanceStrip,
  loadOverviewData, overallTasksHtml,
  sparkKanbanHtml, sparkFolderBar, sparkFolderGrid, sparkFolderEmptyHtml,
  sparkFolderHeaderHtml, sparkSearchEmptyHtml, sparkListFragment,
  loadSparkThumbs, loadSparkLinkPresence,
  archiveShelfHtml, staleBannerHtml, staleEmptyHtml,
} from './helpers'
import { loadDetail, detailHtml } from './detail-helpers'
import { errJson, ErrorCode } from '../../lib/errors'
import type { Context } from 'hono'
import { journalWebAction } from '../userjournal'

// S257 (audit BE-16 — the Phase 6 devboard split's same-change dedups): the two
// byte-identical upload-rate-limit bodies (folder banner + project logo) and the two
// byte-identical glance status-count queries (grid view + filtered fragment) fold
// into these module-level helpers — same statements, same responses, one home each.
const uploadRateLimited = async (c: Context, db: Config['db']) =>
  (await hitRateLimit(db, RATE_RULES.upload, clientIp(c)))
    ? c.json({ error: ErrorCode.rate_limited, message: 'Too many uploads — wait a minute and try again.' }, 429)
    : null
const glanceCountRows = (db: Config['db'], userId: string) =>
  db.query<{ status: string; n: number }>(
    "SELECT status, COUNT(*) AS n FROM projects WHERE user_id = ? AND deleted_at IS NULL AND status != 'spark' AND (archived_state IS NULL OR archived_state != 'offline') GROUP BY status",
    [userId],
  )
/** S161 folder header for a specific folder view (Phase 3 M3: extracted from the
 *  GET / handler — was the 5-deep branch). spec #3: "last updated" = the newest
 *  updated_at among the FOLDER's ideas (any field edit bumps it — links/tags/
 *  screenshot adds ride the same column now), not just the visible window.
 *  Unknown folder id → '' (no header row). */
async function sparkFolderHead(cfg: Config, userId: string, folderParam: string, folderRows: Array<SparkFolderRow & { n: number }>, visibleCount: number, lang: Locale): Promise<string> {
  const folder = folderRows.find((f) => f.id === folderParam)
  if (!folder) return ''
  const maxRow = await cfg.db.query<{ m: string | null }>(
    "SELECT MAX(updated_at) AS m FROM projects WHERE user_id = ? AND folder_id = ? AND deleted_at IS NULL AND status = 'spark' AND (archived_state IS NULL OR archived_state != 'offline')",
    [userId, folder.id],
  )
  return sparkFolderHeaderHtml(folder, visibleCount, maxRow[0]?.m ?? null, lang)
}

// S04 (desktop port §8.2.1) — the DELETE handler's two write arms, extracted so the
// handler stays under the fn-shape bar (the sprints.ts pattern). Both arms write the
// project's sync tombstone IN THE SAME TRANSACTION as the delete: hard or soft, the
// client has exactly ONE mechanism to learn the row is gone (spec §8.2.1).

/** The force arm (spark-only): screenshot BYTES first (best-effort — the row cascade
 *  would orphan them), then archive rows + the project row + the tombstone in ONE tx.
 *  The tombstone covers the cascading children — the client removes them with the
 *  project. */
async function forceDeleteSpark(cfg: Config, userId: string, p: ProjectRow): Promise<void> {
  await purgeShotBytes(cfg, [p.id])
  // S253 (audit DB-3): project_archives carries NO FK (0046 predates the FK
  // discipline) — delete its rows explicitly BEFORE the projects row, so a purged
  // project's history goes with it (CASCADE-consistent with every other child table).
  await cfg.db.transaction(async (tx) => {
    tx.sql('DELETE FROM project_archives WHERE project_id = ?', [p.id])
    tx.sql('DELETE FROM projects WHERE id = ? AND user_id = ?', [p.id, userId])
    writeTombstone(tx, userId, 'project', p.id)
  })
}

/** The default arm: soft delete + the tombstone in ONE tx. The tombstone's deleted_at
 *  mirrors the row's own deleted_at stamp; a later restore's fresh updated_at is what
 *  supersedes the tombstone (S06 sequences tombstones against upserts by timestamp).
 *  Returns the stamp both the row and the tombstone carry. */
async function softDeleteProject(cfg: Config, userId: string, p: ProjectRow): Promise<string> {
  const ts = new Date().toISOString()
  await cfg.db.transaction(async (tx) => {
    tx.sql('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?', [ts, ts, p.id, userId])
    writeTombstone(tx, userId, 'project', p.id, ts)
  })
  return ts
}

export function projectsRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  app.get('/', async (c) => {
    const query = listProjectsSchema.safeParse(c.req.query())
    const view = query.success ? query.data.view : 'cards'
    const lang = localeOf(c)
    const user = c.get('user')
    const conds = ['deleted_at IS NULL', 'user_id = ?']
    const params: unknown[] = [user.id]
    // S35: the archive shelf. archived=1 → ONLY parked rows (archived_state='offline');
    // every other view EXCLUDES them (they are not deleted, just not being worked on).
    const archivedOnly = query.success && query.data.archived === '1'
    if (archivedOnly) {
      conds.push("archived_state = 'offline'")
    } else {
      conds.push("(archived_state IS NULL OR archived_state != 'offline')")
    }
    // S75: the FULL stale view (?stale=1) — the S72 dashboard nudge caps at 3 chips;
    // its "View all" link lands here. SAME semantics as the dashboard's query (one
    // source of truth — the 14-day cutoff and the three in-motion stages are duplicated
    // verbatim from dashboard.ts; change them together): in-motion = planning /
    // queued / developing; awaiting_dev = deliberately paused, operational =
    // done, spark = raw capture — all excluded by design.
    const staleMode = query.success && query.data.stale === '1'
    if (staleMode) {
      conds.push(`status IN ${STALE_IN_MOTION_STATUSES}`, 'updated_at < ?')
      params.push(staleCutoffIso())
    }
    if (query.success && query.data.status) {
      conds.push('status = ?')
      params.push(query.data.status)
    } else if (!archivedOnly) {
      // Sparks live on their own shelf (the Ideas page) — every other view excludes
      // them. The ARCHIVE shelf is exempt: parked SPARKS are exactly the use case
      // (ideas not being implemented in the foreseeable future).
      conds.push("status != 'spark'")
    }
    if (query.success && query.data.tag) {
      conds.push(
        'id IN (SELECT pt.project_id FROM project_tags pt JOIN tags t ON t.id = pt.tag_id WHERE t.id = ? AND t.user_id = ?)',
      )
      params.push(query.data.tag, user.id)
    }
    if (query.success && query.data.q) {
      const q = query.data.q
      // S161 (spec #12): the SPARK shelf's search spans title/description/links/tags/
      // folder-name — a fragment of ANY of them must find the idea. The projects FTS
      // index covers title/desc/note only, so sparks get their own LIKE+EXISTS match
      // (user-scoped subqueries — rule 1 rides inside every EXISTS). A search also
      // OVERRIDES the folder scope below: the results own the view.
      if (query.data.status === 'spark') {
        const like = `%${q.replace(/[\%_\\]/g, (m) => '\\' + m)}%`
        conds.push(
          `(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR id IN (
             SELECT l.project_id FROM links l WHERE l.label LIKE ? ESCAPE '\\' OR l.url LIKE ? ESCAPE '\\'
           ) OR id IN (
             SELECT pt.project_id FROM project_tags pt JOIN tags t ON t.id = pt.tag_id WHERE t.name LIKE ? ESCAPE '\\' AND t.user_id = ?
           ) OR folder_id IN (
             SELECT sf.id FROM spark_folders sf WHERE sf.user_id = ? AND sf.name LIKE ? ESCAPE '\\'
           ))`,
        )
        params.push(like, like, like, like, like, user.id, user.id, like)
      } else {
        const match = `"${q.replace(/"/g, '""')}"`
        conds.push('rowid IN (SELECT rowid FROM projects_fts WHERE projects_fts MATCH ?)')
        params.push(match)
      }
    }
    const folderParam = query.success ? query.data.folder : undefined
    // S161: a search overrides the folder scope — the matched results own the view,
    // whatever folder was open when the user typed (spec #12: a folder-name fragment
    // must be findable from ANYWHERE on the shelf).
    const searching = !!(query.success && query.data.q && query.data.status === 'spark')
    if (!searching && folderParam && folderParam !== 'all' && query.success && query.data.status === 'spark') {
      // Session 28 (user report: "نمایش همه ایده‌ها — the ideas don't appear"): 'all'
      // used to fall into the else branch and filter `folder_id = 'all'` — a literal
      // that matches nothing (ids are UUIDs) — so the shelf came back EMPTY and the
      // grid branch rendered the folder grid again. 'all' now skips the filter entirely.
      if (folderParam === 'none') conds.push('folder_id IS NULL')
      else {
        conds.push('folder_id = ?')
        params.push(folderParam)
      }
    }
    // S45: user-facing sort (see listProjectsSchema). 'stage' (default/absent) keeps the
    // historical ORDER BY exactly — status groups, sort_order, recency. The stale view
    // overrides every sort choice: OLDEST first — the whole point is "what you left
    // hanging longest" (a stale list sorted by recency would bury the offenders).
    const sort = query.success ? query.data.sort : undefined
    const sparkMode = query.success && query.data.status === 'spark' && !archivedOnly && !staleMode
    // S161 (spec #5/#13): the spark shelf's order — pins float (most-recently-pinned
    // first), the rest by most-recently-updated. Manual drag-reorder is RETIRED for
    // ideas (spec #13's deliberate exception), so sort_order is dead here.
    const orderBy = staleMode
      ? 'updated_at ASC'
      : sparkMode
        ? '(pinned_at IS NULL), pinned_at DESC, updated_at DESC'
        : sort === 'recent'
          ? 'updated_at DESC'
          : sort === 'title'
            ? 'title COLLATE NOCASE ASC, updated_at DESC'
            : 'status, sort_order, updated_at DESC'
    const projects = await cfg.db.query<ProjectRow>(
      `SELECT * FROM projects WHERE ${conds.join(' AND ')} ORDER BY ${orderBy}`,
      params,
    )
    const tagsMap = await loadTags(cfg, user.id)
    if (isHtmx(c)) {
      // S75: the stale view renders FIRST — it is a dedicated landing surface (banner +
      // the list), not a variation of the grid/glance flows below. The stage glance
      // rail is deliberately absent: the banner IS the context. view=grid degrades to
      // cards (the stages home makes no sense for a filtered special view — the page
      // mount forces cards on arrival too); every other view (list/kanban/sticky)
      // composes normally with the stale filter.
      if (staleMode) {
        const effView = view === 'grid' ? 'cards' : view
        if (projects.length === 0) return await etag(c, c.html(staleEmptyHtml(lang)))
        const signalsMap = await loadProjectSignals(cfg, user.id, projects.map((p) => p.id))
        const progressMap = await loadProjectProgress(cfg, projects)
        return await etag(c, c.html(
          staleBannerHtml(projects.length, lang) +
          listFragment(projects, tagsMap, effView, lang, signalsMap, undefined, progressMap),
        ))
      }
      // S35: the ARCHIVE SHELF fragment — one row per parked idea/project with its
      // stage badge, a one-line description, and the restore action (htmx POST that
      // re-renders this same fragment). Distinct from listFragment on purpose: the
      // shelf is a browsing surface, not a working surface.
      if (archivedOnly) {
        return await etag(c, c.html(archiveShelfHtml(projects, tagsMap, lang)))
      }
      const activeStatus = query.success ? query.data.status : undefined
      // S122: the overview sections (overall-tasks donut and the four recent boxes)
      // extracted so the pure home can open with them in EVERY view. S121 rendered
      // them only under view=grid — but the client remembers the view preference
      // (hibana-projects-view: "list stays list, kanban stays kanban"), so an owner
      // whose browser had stored cards/kanban landed on their view and the wireframe's
      // overview was nowhere in sight (the report: "I don't see the new consolidated
      // projects section"). One closure, two call sites — grid keeps its
      // rail-then-overview order, the other views prepend it above their body.
      // S123 (owner report): the project-states CAROUSEL is retired — the donut +
      // boxes ARE the overview; the per-project cards duplicated the views below.
      const ovHomeHtml = async () => {
        const ov = await loadOverviewData(cfg, user.id)
        return overallTasksHtml(ov.counts, ov.recent, lang)
      }
      if (view === 'grid') {
        // S257 (BE-16): the shared glance count query (was the first of two identical copies)
        const countRows = await glanceCountRows(cfg.db, user.id)
        const counts = new Map<string, number>(countRows.map((r) => [r.status, r.n]))
        // S45 (owner directive: the projects home finally shows WORK, not just counts).
        // - The pure home (no status/q/tag): the compact glance rail + «Recently active»
        //   (top 6 by updated_at — the main query already fetched every non-spark row,
        //   zero extra queries) — or the capture empty state when nothing exists yet.
        // - grid+status (no-JS fallback / hard reload): the rail with its active box +
        //   that stage's cards below — the old render left the no-JS user on a rail-only
        //   dead end with no way to see the stage's projects.
        // - A q/tag-filtered grid keeps the rail alone (filters are the focus; matches
        //   render in the other views — the glance click flow flips to cards anyway).
        if (activeStatus && activeStatus !== 'spark') {
          const signalsMap = await loadProjectSignals(cfg, user.id, projects.map((p) => p.id))
          const progressMap = await loadProjectProgress(cfg, projects)
          return await etag(c, c.html(
            glanceStrip(counts, activeStatus, lang, true) +
            listFragment(projects, tagsMap, 'cards', lang, signalsMap, activeStatus, progressMap),
          ))
        }
        if (query.success && (query.data.q || query.data.tag)) {
          return await etag(c, c.html(glanceStrip(counts, activeStatus, lang, true)))
        }
        // S121 (owner wireframe): the pure home is now the OVERVIEW — glance rail,
        // then the overall tasks donut + the four recent boxes (S123: the carousel
        // card strip is retired at the owner's request). Retires the S45 «Recently
        // active» list: the boxes keep the "where was I" job at portfolio scale.
        if (projects.length === 0) {
          return await etag(c, c.html(
            glanceStrip(counts, activeStatus, lang, true) +
            listFragment([], tagsMap, 'cards', lang),
          ))
        }
        return await etag(c, c.html(
          glanceStrip(counts, activeStatus, lang, true) +
          await ovHomeHtml(),
        ))
      }
      // P-signals: batch-load per-project signal counts (bugs, ideas, backlog, hurdles).
      // S161: the SPARK shelf skips these — its own renderers (thumbs, pin/icon columns)
      // speak sparkListFragment's data, not the project fragments' signals/progress.
      const signalsMap = sparkMode ? undefined : await loadProjectSignals(cfg, user.id, projects.map((p) => p.id))
      // S29 (agenda 5): batched progress per project — powers the kanban color weights.
      const progressMap = sparkMode ? undefined : await loadProjectProgress(cfg, projects)
      // S76: the honest filtered-miss empty state — WHEN the list is empty AND a
      // search/tag filter is active, describe the MISS (not "No projects yet"). The
      // tag NAME needs a lookup only on this cold path (one indexed row).
      let emptyFilter: { q?: string; tagName?: string } | undefined
      if (projects.length === 0 && query.success && (query.data.q || query.data.tag)) {
        emptyFilter = { q: query.data.q }
        if (!emptyFilter.q && query.data.tag) {
          const tagRow = await cfg.db.query<{ name: string }>('SELECT name FROM tags WHERE id = ? AND user_id = ?', [query.data.tag, user.id])
          if (tagRow.length) emptyFilter = { tagName: tagRow[0].name }
        }
      }
      // S161 (spec #9): the Ideas shelf's cards/list/sticky are SPARK renderers now —
      // thumbnail cards (cover-or-latest), the icon-column list (pin/link/image glyphs
      // replace the dead Signals + always-empty Tags columns), sticky notes with thumbs.
      // kanban is composed in the spark branch below (columns = folders).
      // S171 (backlog): an ACTIVE search also computes the per-row match REASONS —
      // title/desc in-process (indexOf mirrors SQLite LIKE's ASCII-only case fold),
      // tags/links/folder-names via the same LIKE over the matched rows' children —
      // so the shelf renders the highlight (<mark>) + the honest match badges.
      let sparkHits: Map<string, SparkHit> | undefined
      let sparkQ: string | undefined
      if (sparkMode && searching && projects.length) {
        sparkQ = String(query.data.q)
        sparkHits = new Map()
        const lowerQ = sparkQ.toLowerCase()
        for (const p of projects) {
          const h: SparkHit = {}
          if (p.title && p.title.toLowerCase().includes(lowerQ)) h.title = true
          if (p.description && p.description.toLowerCase().includes(lowerQ)) h.desc = true
          sparkHits.set(p.id, h)
        }
        const likeS = `%${sparkQ.replace(/[\%_\\]/g, (m) => '\\' + m)}%`
        // AP-20: chunked — the spark shelf feeding tag search can exceed 99 ids (D1 param cap).
        const tagRows = await queryIn<{ project_id: string; name: string }>(
          cfg.db,
          `SELECT pt.project_id, t.name FROM project_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.project_id IN {{IN}} AND t.user_id = ? AND t.name LIKE ? ESCAPE '\\' ORDER BY t.name COLLATE NOCASE LIMIT 48`,
          [],
          projects.map((p) => p.id),
          [user.id, likeS],
        ).catch(() => [] as { project_id: string; name: string }[])
        for (const r of tagRows) {
          const h = sparkHits.get(r.project_id)
          if (h) (h.tags ||= []).push(r.name)
        }
        const linkRows = await queryIn<{ project_id: string; label: string | null }>(
          cfg.db,
          `SELECT project_id, label FROM links WHERE project_id IN {{IN}} AND (label LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\') LIMIT 48`,
          [],
          projects.map((p) => p.id),
          [likeS, likeS],
        ).catch(() => [] as { project_id: string; label: string | null }[])
        for (const r of linkRows) {
          const h = sparkHits.get(r.project_id)
          if (h) (h.links ||= []).push(String(r.label ?? ''))
        }
        const folderRows = await cfg.db.query<{ id: string; name: string }>(
          `SELECT id, name FROM spark_folders WHERE user_id = ? AND name LIKE ? ESCAPE '\\'`,
          [user.id, likeS],
        ).catch(() => [] as { id: string; name: string }[])
        const folderNames = new Map(folderRows.map((f) => [f.id, f.name]))
        // Phase 3 (M3 nesting): flat single-guard form (was a 5-deep chain with the
        // spark-mode and query guards above). Map values are strings — get() ===
        // undefined is exactly the old has() check.
        for (const p of projects) {
          const name = p.folder_id ? folderNames.get(p.folder_id) : undefined
          const h = sparkHits.get(p.id)
          if (name !== undefined && h) h.folder = name
        }
      }
      let fragment = sparkMode
        ? sparkListFragment(
            projects,
            view === 'kanban' ? 'cards' : view,
            lang,
            await loadSparkThumbs(cfg, projects),
            await loadSparkLinkPresence(cfg, projects.map((p) => p.id)),
            sparkHits,
            sparkQ,
          )
        : listFragment(projects, tagsMap, view, lang, signalsMap, activeStatus, progressMap, emptyFilter)
      // S94 (owner item 4): the glance strip is SKIPPED under view=kanban — the stage
      // columns already encode the same status+count information one screen-inch below
      // it, so the strip read as redundancy (owner report). Cards/list/sticky keep it.
      if (c.req.query('view') !== undefined && view !== 'kanban' && activeStatus !== 'spark') {
        // S257 (BE-16): the shared glance count query (was the second of two identical copies)
        const countRows = await glanceCountRows(cfg.db, user.id)
        const counts = new Map<string, number>(countRows.map((r) => [r.status, r.n]))
        if (countRows.some((r) => r.n > 0)) fragment = glanceStrip(counts, activeStatus, lang) + fragment
      }
      // S122 (owner report: "I don't see the new consolidated projects section"): the
      // overview IS the projects home — a remembered non-grid view preference rode the
      // pure home to cards/list/kanban/sticky and S121's grid-only overview never
      // showed. The unfiltered home now OPENS with the overview in every view, the
      // chosen view's body below it; filtered/special homes (status/q/tag/stale/
      // archive/spark) keep their focused render, and the empty home keeps its capture
      // state (the S121 empty contract, mirrored here).
      const pureHome = !staleMode && !archivedOnly && !activeStatus && !(query.success && !!(query.data.q || query.data.tag))
      if (pureHome && projects.length > 0) {
        // S137 (owner redesign): the KANBAN home leads with the BOARD — the overview
        // (donut + four status cards) follows below it as the summary section. Every
        // other view keeps the S122 order (overview first: it IS the wireframe's home
        // header); the board is the working surface the owner reads first on kanban.
        fragment = view === 'kanban'
          ? fragment + await ovHomeHtml()
          : await ovHomeHtml() + fragment
      }
      if (activeStatus === 'spark') {
        const folderRows = await cfg.db.query<SparkFolderRow & { n: number }>(
          `SELECT f.id, f.name, f.icon, f.color_fill, f.color_text, f.banner_path, (SELECT COUNT(*) FROM projects p WHERE p.folder_id = f.id AND p.user_id = ? AND p.deleted_at IS NULL AND p.status = 'spark' AND (p.archived_state IS NULL OR p.archived_state != 'offline')) AS n
           FROM spark_folders f WHERE f.user_id = ? ORDER BY f.sort_order, f.created_at`,
          [user.id, user.id],
        )
        const unfiledRows = await cfg.db.query<{ n: number }>(
          "SELECT COUNT(*) AS n FROM projects WHERE user_id = ? AND deleted_at IS NULL AND status = 'spark' AND folder_id IS NULL AND (archived_state IS NULL OR archived_state != 'offline')",
          [user.id],
        )
        // S40 (user report: "I can't enter a folder which I made and add an idea there"
        // + "نمایش همه ایده‌ها shows nothing"): a request that CARRIES a folder param
        // (uuid / 'none' / 'all') is a deliberate folder view — the user clicked
        // something and must SEE the result, even when it matches zero sparks. Only the
        // NO-param request (initial load, no search) keeps the folder grid as the Ideas
        // page's home view.
        //
        // S161: a folder view opens with the FOLDER HEADER (banner/pastel placeholder +
        // upload prompt + name + count + Updated metrics — spec #1/#2/#3); an ACTIVE
        // SEARCH overrides the folder scope (spec #12) so no chip is marked active and
        // no header renders — the matches own the view.
        const unfiled = unfiledRows[0]?.n ?? 0
        const barFolder = searching ? undefined : folderParam
        if (view === 'kanban') {
          // S159: the bar rides the folder board ALWAYS. Kanban home carries NO active
          // chip (no filter is applied — the columns already show every folder's ideas).
          fragment = sparkFolderBar(folderRows, unfiled, barFolder, lang) + sparkKanbanHtml(projects, folderRows, lang, sparkHits, sparkQ)
        } else if (!folderParam && !searching) {
          // Initial load, nothing selected — the folder grid (file-manager home),
          // exactly as before (sparkFolderGrid itself degrades to the capture empty
          // state when there are no folders AND no ideas at all).
          fragment = sparkFolderGrid(folderRows, unfiled, lang)
        } else {
          const bar = sparkFolderBar(folderRows, unfiled, barFolder, lang)
          const wantsFolderHead = !searching && folderParam !== undefined && folderParam !== 'all' && folderParam !== 'none'
          const head = wantsFolderHead ? await sparkFolderHead(cfg, user.id, folderParam, folderRows, projects.length, lang) : ''
          const body = projects.length === 0
            ? (searching
                ? sparkSearchEmptyHtml(lang)
                : folderParam === 'none'
                  ? sparkFolderEmptyHtml('none', null, folderRows, lang)
                  : folderParam === 'all'
                    ? sparkFolderEmptyHtml('all', null, folderRows, lang)
                    : sparkFolderEmptyHtml('folder', folderRows.find((f) => f.id === folderParam)?.icon ?? null, folderRows, lang))
            : fragment
          fragment = bar + head + body
        }
      }
      return await etag(c, c.html(fragment))
    }
    return await etag(c, c.json({ projects: projects.map((p) => ({ ...p, tags: tagsMap.get(p.id) ?? [] })) }))
  })

  app.post('/', async (c) => {
    const body = await jsonBody<z.infer<typeof createProjectSchema>>(c, createProjectSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const now = new Date().toISOString()
    const id = body.id ?? uuid()
    // Offline replay safety: a quick-add whose id already landed (response lost on a blip)
    // must not 500 on the primary key — the queue would retry it forever and the
    // “unsynced changes” badge would never clear. Same user + same id = already synced.
    const existing = await cfg.db.query<{ id: string; user_id: string }>('SELECT id, user_id FROM projects WHERE id = ?', [id])
    if (existing.length > 0) {
      if (existing[0].user_id === user.id) return c.json({ ok: true, duplicate: true }, 200)
      return errJson(c, ErrorCode.id_conflict) // UUID collision across users — never 500
    }
    // Session 28 (user request: capture INTO the open folder): a spark born on the Ideas
    // page while a folder is open files itself there. Mirrors the PATCH path's ownership
    // check — the FK alone can't scope users — and only applies while the record is a
    // spark (a promoted/created project ignores the folder entirely).
    let folderId: string | null = null
    if (body.folder_id && body.status === 'spark') {
      const folderRow = await cfg.db.query<{ id: string }>(
        'SELECT id FROM spark_folders WHERE id = ? AND user_id = ?',
        [body.folder_id, user.id],
      )
      if (folderRow.length > 0) folderId = folderRow[0].id
    }
    await cfg.db.execute(
      `INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, client_name, due_date, folder_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?, ?, ?)`,
      [id, user.id, body.title, body.description, body.type, body.status, body.reminders_enabled ?? 0, body.client_name ?? null, body.due_date ?? null, folderId, now, now],
    )
    // Optional tags on create (quick-add modal, spec §5.5): find-or-create per user, then link.
    // H1 fix (2026-09-10): resolve tag IDs atomically via INSERT ... ON CONFLICT ... RETURNING
    // BEFORE the transaction. The old read-then-write pattern (SELECT inside the transaction)
    // raced on concurrent same-name tag creation — both requests saw no existing tag, both
    // tried INSERT, and the UNIQUE(user_id, name) violation rolled back the whole batch.
    if (body.tags && body.tags.length > 0) {
      const tagIds: string[] = []
      for (const t of body.tags ?? []) {
        const name = t.name.trim()
        if (!name) continue
        const rows = await cfg.db.query<{ id: string }>(
          `INSERT INTO tags (id, user_id, name, color, usage_count, created_at)
           VALUES (?, ?, ?, ?, 0, ?)
           ON CONFLICT(user_id, name) DO UPDATE SET usage_count = tags.usage_count
           RETURNING id`,
          [uuid(), user.id, name, t.color ?? '#f6d365', now],
        )
        if (rows[0]) tagIds.push(rows[0].id)
      }
      await cfg.db.transaction(async (tx) => {
        for (const tagId of tagIds) {
          tx.sql('INSERT OR IGNORE INTO project_tags (project_id, tag_id) VALUES (?, ?)', [id, tagId])
        }
      })
    }
    if (isHtmx(c)) {
      // S161 (spec #6): a captured spark lands on the LEAN detail page — /spark.html —
      // not the heavy project template (the whole point of the redesign).
      c.header('HX-Redirect', body.status === 'spark' ? `/spark.html?id=${id}` : `/project.html?id=${id}`)
      return c.html('')
    }
    // V10 (§12.4): one journal.user() row per web create — a spark lands in the
    // ideas area, a project in the projects area.
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects', kind: 'create',
      area: body.status === 'spark' ? 'ideas' : 'projects',
      targetType: body.status === 'spark' ? 'idea' : 'project',
      targetId: id, projectId: id,
      after: { title: body.title, status: body.status, type: body.type },
      summary: body.status === 'spark' ? `Spark "${body.title}" captured` : `Project "${body.title}" created`,
    })
    return c.json({ ok: true, id }, 201)
  })

  app.post('/reorder', async (c) => {
    const body = await jsonBody<z.infer<typeof projectReorderSchema>>(c, projectReorderSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    // Reorder is always within a single status group (rule 1 + status coherence): an id of
    // another status (or another user's) is simply never updated.
    // AP-30: reordering must NOT masquerade as an edit — the old UPDATE re-stamped
    // updated_at for the whole group, flooding recency views and silently curing
    // the 14-day stale nudge (the vault's reorder never does this; devtasks' neither).
    await cfg.db.transaction(async (tx) => {
      body.ids.forEach((id, i) => {
        tx.sql('UPDATE projects SET sort_order = ? WHERE id = ? AND user_id = ? AND status = ?', [
          i, id, user.id, body.status,
        ])
      })
    })
    // V10 (§12.4): reorder is a move of the whole status group.
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/reorder', kind: 'move', area: 'projects', targetType: 'project',
      targetId: null, summary: `Projects reordered in "${body.status}" (${body.ids.length} items)`,
    })
    if (isHtmx(c)) return c.html('')
    return c.json({ ok: true })
  })

  app.get('/sparks/folders', async (c) => {
    const user = c.get('user')
    const folders = await cfg.db.query<SparkFolderRow & { n: number }>(
      `SELECT f.id, f.name, f.icon, f.color_fill, f.color_text, f.sort_order, f.created_at,
              (SELECT COUNT(*) FROM projects p WHERE p.folder_id = f.id AND p.user_id = ? AND p.deleted_at IS NULL AND p.status = 'spark') AS n
       FROM spark_folders f WHERE f.user_id = ? ORDER BY f.sort_order, f.created_at`,
      [user.id, user.id],
    )
    return c.json({ folders })
  })

  app.post('/sparks/folders', async (c) => {
    const body = await jsonBody<z.infer<typeof sparkFolderSchema> & { id?: string }>(c, sparkFolderSchema.extend({ id: uuidSchema.optional() }))
    if (!body) return errJson(c, ErrorCode.invalid_input)
    // S161 (spec #3): the pastel pair must arrive WHOLE — both halves of the SAME
    // curated tile — or not at all (absent = the hash-of-id default, an explicit
    // null pair = back to that default).
    const pairGiven = body.color_fill !== undefined || body.color_text !== undefined
    if (pairGiven && !(body.color_fill && body.color_text) && !(body.color_fill === null && body.color_text === null)) {
      return errJson(c, ErrorCode.invalid_pair)
    }
    if (body.color_fill && body.color_text && !isValidCatPair(body.color_fill, body.color_text)) {
      return errJson(c, ErrorCode.invalid_pair)
    }
    const user = c.get('user')
    const now = new Date().toISOString()
    // S05 (desktop port §8.2.2): the optional client-supplied id — same user + same
    // id → 200 with the SAME body shape ({folder:{id,name,icon,n}} — n re-counted
    // from the live rows); another user's id → the ownership-failure result;
    // absent id → byte-identical.
    if (body.id) {
      const verdict = await idempotencyVerdict(cfg.db, 'spark_folders', body.id, user.id)
      if (verdict === 'mine') {
        const existing = await cfg.db.query<{ id: string; name: string; icon: string | null }>('SELECT id, name, icon FROM spark_folders WHERE id = ? AND user_id = ?', [body.id, user.id])
        const n = (await cfg.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM projects WHERE folder_id = ? AND user_id = ?', [body.id, user.id]))[0]?.n ?? 0
        return c.json({ folder: { id: existing[0].id, name: existing[0].name, icon: existing[0].icon, n } }, 200)
      }
      if (verdict === 'foreign') return errJson(c, ErrorCode.id_conflict)
    }
    const id = body.id ?? uuid()
    const max = await cfg.db.query<{ m: number }>('SELECT COALESCE(MAX(sort_order), -1) AS m FROM spark_folders WHERE user_id = ?', [user.id])
    // S41: icon rides the insert (emoji-only, schema-validated; NULL = folder-plus glyph).
    // S161: the curated pair rides too (NULLs = the hash-of-id default at render time).
    await cfg.db.execute(
      'INSERT INTO spark_folders (id, user_id, name, icon, color_fill, color_text, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, user.id, body.name, body.icon ?? null, body.color_fill ?? null, body.color_text ?? null, (max[0]?.m ?? -1) + 1, now],
    )
    // V10 (§12.4): spark-folder ops journal as ideas-area folder updates.
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/sparks/folders', kind: 'update', area: 'ideas', targetType: 'folder',
      targetId: id, after: { name: body.name }, summary: `Idea folder "${body.name}" created`,
    })
    return c.json({ folder: { id, name: body.name, icon: body.icon ?? null, n: 0 } }, 201)
  })

  app.patch('/sparks/folders/:id', async (c) => {
    const body = await jsonBody<z.infer<typeof sparkFolderSchema>>(c, sparkFolderSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    // S161: same whole-tile pair contract as POST (null pair = back to the default).
    const pairGiven = body.color_fill !== undefined || body.color_text !== undefined
    if (pairGiven && !(body.color_fill && body.color_text) && !(body.color_fill === null && body.color_text === null)) {
      return errJson(c, ErrorCode.invalid_pair)
    }
    if (body.color_fill && body.color_text && !isValidCatPair(body.color_fill, body.color_text)) {
      return errJson(c, ErrorCode.invalid_pair)
    }
    const user = c.get('user')
    // S41 icon PATCH semantics: undefined = keep the current icon, null = clear it,
    // string = set it. The column list is built from `icon`'s presence so a
    // rename-only PATCH never touches the emoji. S161: the pair follows the same
    // presence discipline.
    const setIcon = body.icon !== undefined
    const setPair = pairGiven
    const sets = ['name = ?']
    const vals: unknown[] = [body.name]
    if (setIcon) { sets.push('icon = ?'); vals.push(body.icon) }
    if (setPair) { sets.push('color_fill = ?'); vals.push(body.color_fill ?? null); sets.push('color_text = ?'); vals.push(body.color_text ?? null) }
    vals.push(c.req.param('id'), user.id)
    const res = await cfg.db.execute(
      `UPDATE spark_folders SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
      vals,
    )
    if (!res.changes) return errJson(c, ErrorCode.not_found)
    // V10 (§12.4): the folder rename/move journal (icon/pair changes ride the summary).
    await journalWebAction(cfg, c, {
      route: 'PATCH /api/projects/sparks/folders/:id', kind: 'update', area: 'ideas', targetType: 'folder',
      targetId: c.req.param('id'), after: { name: body.name }, summary: `Idea folder renamed to "${body.name}"`,
    })
    return c.json({ ok: true })
  })

  app.delete('/sparks/folders/:id', async (c) => {
    const user = c.get('user')
    const folder = await cfg.db.query<{ id: string; name: string; banner_path: string | null }>('SELECT id, name, banner_path FROM spark_folders WHERE id = ? AND user_id = ?', [
      c.req.param('id'), user.id,
    ])
    if (!folder.length) return errJson(c, ErrorCode.not_found)
    // S161 (0063's dangling-FK fix — 0060's table rebuild dropped the FK): the
    // folder's ideas sweep back to UNFILED instead of keeping a dead folder_id.
    // The banner's bytes go with the folder (best-effort — the row delete proceeds
    // regardless; an orphaned object is a space leak, never a data-loss risk).
    if (folder[0].banner_path) {
      try { await shotStoreFor(cfg).deleteObject(folder[0].banner_path) } catch { /* already gone */ }
    }
    // S05 (desktop port §8.2.1 + §8.2.3): the ideas sweep (now STAMPING the swept
    // projects — RECON §6.7 gap 9: the sweep is visible state of those rows), the
    // folder delete and the spark_folder tombstone ride ONE transaction.
    const now = new Date().toISOString()
    await cfg.db.transaction(async (tx) => {
      tx.sql('UPDATE projects SET folder_id = NULL, updated_at = ? WHERE folder_id = ? AND user_id = ?', [now, folder[0].id, user.id])
      tx.sql('DELETE FROM spark_folders WHERE id = ? AND user_id = ?', [folder[0].id, user.id])
      writeTombstone(tx, user.id, 'spark_folder', folder[0].id)
    })
    // V10 (§12.4): the folder delete — its ideas sweep back to UNFILED, never destroyed.
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/projects/sparks/folders/:id', kind: 'update', area: 'ideas', targetType: 'folder',
      targetId: folder[0].id, before: { name: folder[0].name },
      summary: `Idea folder "${folder[0].name}" deleted (its ideas are now unfiled)`,
    })
    return c.json({ ok: true })
  })

  // ---- S161 (spec #1/#2): the folder BANNER — the project-logo upload pattern, on
  // the SHARED object-store chain (kv → r2 → github; the disk store locally — the
  // same store screenshots ride, no second byte pipeline). Path root: folder-banners/.
  const bannerUploadSchema = z.object({
    dataBase64: z.string().min(1).max(3_500_000),
    mimeType: z.string().regex(/^image\/(png|jpeg|webp)$/),
  })
  app.put('/sparks/folders/:id/banner', async (c) => {
    // S257 (BE-16): the shared rate-limit body (was the first of two identical copies)
    const limited = await uploadRateLimited(c, cfg.db)
    if (limited) return limited
    const body = await jsonBody<z.infer<typeof bannerUploadSchema>>(c, bannerUploadSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const folder = await cfg.db.query<{ id: string; banner_path: string | null }>(
      'SELECT id, banner_path FROM spark_folders WHERE id = ? AND user_id = ?',
      [c.req.param('id'), user.id],
    )
    if (!folder.length) return errJson(c, ErrorCode.not_found)
    const store = shotStoreFor(cfg)
    // SEC-9: the same magic-byte sniff as avatar/logo — the banner is the third member
    // of the client-mime upload class.
    const sniffed = sniffImageMime(Uint8Array.from(atob(body.dataBase64.slice(0, 64)), (ch) => ch.charCodeAt(0)))
    if (sniffed !== body.mimeType) return errJson(c, ErrorCode.invalid_image)
    const path = `folder-banners/${folder[0].id}/banner-${Date.now()}-${uuid().slice(0, 8)}${extForMime(body.mimeType)}`
    if (folder[0].banner_path) {
      try { await store.deleteObject(folder[0].banner_path) } catch { /* the old banner may be gone */ }
    }
    await store.putObject(path, body.dataBase64, body.mimeType)
    await cfg.db.execute('UPDATE spark_folders SET banner_path = ? WHERE id = ?', [path, folder[0].id])
    // V10 (§12.4): the banner swap (bytes live on the shared object store — summary only).
    await journalWebAction(cfg, c, {
      route: 'PUT /api/projects/sparks/folders/:id/banner', kind: 'update', area: 'ideas', targetType: 'folder',
      targetId: folder[0].id, summary: 'Idea folder banner image set',
    })
    return c.json({ ok: true, path })
  })

  app.get('/sparks/folders/:id/banner/file', async (c) => {
    const user = c.get('user')
    const folder = await cfg.db.query<{ banner_path: string | null }>(
      'SELECT banner_path FROM spark_folders WHERE id = ? AND user_id = ?',
      [c.req.param('id'), user.id],
    )
    if (!folder.length || !folder[0].banner_path) return errJson(c, ErrorCode.not_found)
    let bytes: ArrayBuffer | null = null
    try {
      bytes = await shotStoreFor(cfg).getObject(folder[0].banner_path)
    } catch {
      bytes = null
    }
    if (!bytes) return errJson(c, ErrorCode.not_found)
    // M40/S1 (A1): the two-way identity cache law — the banner is the family's third
    // member (D-192), same header contract as the logo/avatar routes.
    return new Response(bytes, { headers: { 'Content-Type': mimeForPath(folder[0].banner_path), 'Cache-Control': identityCacheControl(c.req.query('v'), folder[0].banner_path) } })
  })

  app.delete('/sparks/folders/:id/banner', async (c) => {
    const user = c.get('user')
    const folder = await cfg.db.query<{ id: string; banner_path: string | null }>(
      'SELECT id, banner_path FROM spark_folders WHERE id = ? AND user_id = ?',
      [c.req.param('id'), user.id],
    )
    if (!folder.length) return errJson(c, ErrorCode.not_found)
    if (folder[0].banner_path) {
      try { await shotStoreFor(cfg).deleteObject(folder[0].banner_path) } catch { /* may be gone */ }
    }
    await cfg.db.execute('UPDATE spark_folders SET banner_path = NULL WHERE id = ?', [folder[0].id])
    // V10 (§12.4): the banner removal.
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/projects/sparks/folders/:id/banner', kind: 'update', area: 'ideas', targetType: 'folder',
      targetId: folder[0].id, summary: 'Idea folder banner removed',
    })
    return c.json({ ok: true })
  })

  app.get('/duplicate-check', async (c) => {
    // Soft warning (spec §5.3): near-duplicate titles are flagged, never blocked.
    const user = c.get('user')
    const title = z.string().min(1).max(200).safeParse(c.req.query('title'))
    if (!title.success) return errJson(c, ErrorCode.invalid_input)
    const rows = await cfg.db.query<{ id: string; title: string }>(
      'SELECT id, title FROM projects WHERE user_id = ? AND deleted_at IS NULL AND lower(title) = lower(?)',
      [user.id, title.data],
    )
    return c.json({ duplicate: rows.length > 0, existing: rows[0] ?? null })
  })

  app.get('/:id', async (c) => {
    const lang = localeOf(c)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    const d = await loadDetail(cfg, p)
    // S161 (spec #6): a spark's HX detail request hands off to the LEAN page — the
    // heavy template renders projects only. The JSON path is unaffected (the rail
    // + quick-add still read sparks as rows).
    if (isHtmx(c)) {
      if (p.status === 'spark') {
        c.header('HX-Redirect', `/spark.html?id=${p.id}`)
        return c.html('')
      }
      return await etag(c, c.html(detailHtml(p, d, lang)))
    }
    return await etag(c, c.json({ project: { ...p, ...d } }))
  })

  app.patch('/:id', async (c) => {
    const t = trFor(c)
    const lang = localeOf(c)
    const body = await jsonBody<z.infer<typeof updateProjectSchema>>(c, updateProjectSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    // batch (s) — folder_id only rides along while the project stays a spark: a folder
    // reference on a non-spark project is meaningless, so it is dropped; a non-null move
    // must point at one of the user's own folders.
    if (body.folder_id !== undefined) {
      const staysSpark = p.status === 'spark' || body.status === 'spark'
      if (!staysSpark) delete body.folder_id
      else if (body.folder_id !== null) {
        const own = await cfg.db.query<{ id: string }>('SELECT id FROM spark_folders WHERE id = ? AND user_id = ?', [
          body.folder_id, user.id,
        ])
        if (!own.length) return errJson(c, ErrorCode.folder_not_found)
      }
    }
    // S161 (spec #4): a non-null cover must be one of the idea's OWN image shots —
    // ownership + existence + image-ness (a doc/video tile can't be a cover).
    if (body.cover_shot_id) {
      const shotRow = await cfg.db.query<{ id: string }>(
        "SELECT id FROM screenshots WHERE id = ? AND project_id = ? AND mime_type LIKE 'image/%'",
        [body.cover_shot_id, p.id],
      )
      if (!shotRow.length) return errJson(c, ErrorCode.shot_not_found)
    }
    const now = new Date().toISOString()
    // S161 (spec #5): pinned is a SERVER-stamped boolean — true stamps pinned_at now,
    // false clears it. The raw column never rides a client body (ordering integrity).
    if (body.pinned !== undefined) {
      const stamped = body.pinned ? now : null
      ;(body as Record<string, unknown>).pinned_at = stamped
      delete (body as Record<string, unknown>).pinned
    }
    const sets: string[] = []
    const params: unknown[] = []
    for (const [k, v] of Object.entries(body)) {
      sets.push(`${k} = ?`)
      params.push(v === undefined ? null : v)
    }
    sets.push('updated_at = ?')
    params.push(now)
    params.push(p.id, user.id)
    await cfg.db.execute(`UPDATE projects SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params)
    if (body.status && body.status !== p.status) {
      await cfg.db.execute(
        'INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)',
        [uuid(), p.id, `Status → ${STATUS_LABEL[body.status]}`, now],
      )
    }
    if (body.latest_note !== undefined && body.latest_note !== p.latest_note) {
      await cfg.db.execute(
        'INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)',
        [uuid(), p.id, body.latest_note, now],
      )
    }
    // V10 (§12.4): the generic edit journals the changed fields' old+new values
    // (best-effort cheap — the body's keys against the row the route loaded).
    const changedBefore: Record<string, unknown> = {}
    for (const k of Object.keys(body)) changedBefore[k] = (p as unknown as Record<string, unknown>)[k] ?? null
    await journalWebAction(cfg, c, {
      route: 'PATCH /api/projects/:id', kind: 'update',
      area: p.status === 'spark' ? 'ideas' : 'projects',
      targetType: p.status === 'spark' ? 'idea' : 'project',
      targetId: p.id, projectId: p.id, before: changedBefore, after: { ...(body as Record<string, unknown>) },
      summary: `${p.status === 'spark' ? 'Spark' : 'Project'} "${p.title}" edited`,
    })
    if (isHtmx(c)) return c.html(toastHtml(t('Saved', 'ذخیره شد'), lang, undefined, 'ok'))
    return c.json({ ok: true })
  })

  app.delete('/:id', async (c) => {
    const t = trFor(c)
    const lang = localeOf(c)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    // 0060: hard delete stays spark-ONLY — 'unreviewed' (the old second hard-deletable
    // stage) folded into planning, which can carry real work; the safe direction is
    // soft-delete + purge for everything that left the Ideas shelf. Hard delete needs
    // the force confirm on top (spec §4.15 + 0060).
    const canHardDelete = p.status === 'spark'
    const force = c.req.query('force') === '1'
    if (canHardDelete && force) {
      await forceDeleteSpark(cfg, user.id, p)
      // V10 (§12.4): the force arm is a REAL row destruction — it journals kind
      // hard_delete with the full-row snapshot (the RECON note's principle), not
      // the soft_delete the default arm carries.
      await journalWebAction(cfg, c, {
        route: 'DELETE /api/projects/:id', kind: 'hard_delete', area: 'ideas', targetType: 'idea',
        targetId: p.id, projectId: p.id, after: { ...(p as unknown as Record<string, unknown>) },
        summary: `Spark "${p.title}" deleted forever`,
      })
    } else {
      // Soft delete — undo-toast stays honest for 7 days (Q2 decision), then the cron purges.
      const ts = await softDeleteProject(cfg, user.id, p)
      // V10 (§12.4): the default arm is the module trash path.
      await journalWebAction(cfg, c, {
        route: 'DELETE /api/projects/:id', kind: 'soft_delete',
        area: p.status === 'spark' ? 'ideas' : 'projects',
        targetType: p.status === 'spark' ? 'idea' : 'project',
        targetId: p.id, projectId: p.id, before: { deleted_at: null }, after: { deleted_at: ts },
        summary: `${p.status === 'spark' ? 'Spark' : 'Project'} "${p.title}" moved to trash`,
      })
    }
    if (isHtmx(c)) {
      return c.html(toastHtml(t('Deleted "{title}".', '«{title}» حذف شد', { title: p.title }), lang, canHardDelete && force ? undefined : `/api/projects/${p.id}/restore`, 'ok'))
    }
    return c.json({ ok: true, soft: !(canHardDelete && force) })
  })

  app.post('/:id/restore', async (c) => {
    const t = trFor(c)
    const lang = localeOf(c)
    const user = c.get('user')
    // AP-31: a purged (hard-deleted) id used to return a false 200 + "Restored" toast.
    // Only a row actually IN trash is restorable — every sibling surface 404s.
    const row = await cfg.db.query<{ deleted_at: string; title: string; status: string }>(
      'SELECT deleted_at, title, status FROM projects WHERE id = ? AND user_id = ?',
      [c.req.param('id'), user.id],
    )
    if (row.length === 0 || row[0].deleted_at === null) return errJson(c, ErrorCode.not_found)
    await cfg.db.execute('UPDATE projects SET deleted_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?', [
      new Date().toISOString(), c.req.param('id'), user.id,
    ])
    // V10 (§12.4): the trash restore (status rides along so a trashed spark lands
    // back in the ideas area).
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/:id/restore', kind: 'update',
      area: row[0].status === 'spark' ? 'ideas' : 'projects',
      targetType: row[0].status === 'spark' ? 'idea' : 'project',
      targetId: c.req.param('id'), projectId: c.req.param('id'),
      before: { deleted_at: row[0].deleted_at }, after: { deleted_at: null },
      summary: `${row[0].status === 'spark' ? 'Spark' : 'Project'} "${row[0].title}" restored from trash`,
    })
    if (isHtmx(c)) return c.html(toastHtml(t('Restored', 'بازگردانی شد'), lang, undefined, 'ok'))
    return c.json({ ok: true })
  })

  app.post('/:id/revive', async (c) => {
    // Halted revive (spec §5.6): asks every time which status fits — never assumes.
    const body = await jsonBody<{ status: 'planning' | 'queued' | 'developing' | 'operational' }>(c, z.object({ status: z.enum(['planning', 'queued', 'developing', 'operational']) }))
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p || p.status !== 'awaiting_dev') return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    await cfg.db.execute('UPDATE projects SET status = ?, archived_state = NULL, updated_at = ? WHERE id = ? AND user_id = ?', [
      body.status, now, p.id, user.id,
    ])
    await cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)', [
      uuid(), p.id, `Revived → ${STATUS_LABEL[body.status]}`, now,
    ])
    // V10 (§12.4): revive is a lifecycle transition.
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/:id/revive', kind: 'status_change', area: 'projects', targetType: 'project',
      targetId: p.id, projectId: p.id, before: { status: p.status, archived_state: p.archived_state },
      after: { status: body.status, archived_state: null },
      summary: `Halted project "${p.title}" revived`,
    })
    if (isHtmx(c)) {
      c.header('HX-Redirect', `/project.html?id=${p.id}`)
      return c.html('')
    }
    return c.json({ ok: true })
  })

  // ---- S35 (user request 2026-09): the ARCHIVE — parked ideas/projects ------------
  // archived_state='offline' takes a row off every working surface (list, glance,
  // ideas shelf, dashboard) and parks it on the Archive page. NOT the 7-day
  // soft-delete (that is trash); NOT halted (that is paused mid-work). The row keeps
  // its status, folder, notes, tasks — restore is one click, any time, forever.
  app.post('/:id/archive', async (c) => {
    const t = trFor(c)
    const lang = localeOf(c)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    if (p.archived_state === 'offline') return errJson(c, ErrorCode.already_archived)
    const now = new Date().toISOString()
    await cfg.db.execute("UPDATE projects SET archived_state = 'offline', updated_at = ? WHERE id = ? AND user_id = ?", [
      now, p.id, user.id,
    ])
    await cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)', [
      uuid(), p.id, t('Archived — parked, not deleted', 'بایگانی شد — کنار گذاشته، نه حذف'), now,
    ])
    // V10 (§12.4): archive is a lifecycle transition (parked, never deleted).
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/:id/archive', kind: 'status_change', area: 'projects', targetType: 'project',
      targetId: p.id, projectId: p.id, before: { archived_state: p.archived_state }, after: { archived_state: 'offline' },
      summary: `Project "${p.title}" archived (parked, not deleted)`,
    })
    if (isHtmx(c)) return c.html(toastHtml(t('Archived "{title}". Find it under Archive.', '«{title}» بایگانی شد. در «آرشیو» پیدایش می‌کنی.', { title: p.title }), lang, `/api/projects/${p.id}/unarchive`, 'ok'))
    return c.json({ ok: true, archived: true })
  })

  app.post('/:id/unarchive', async (c) => {
    const t = trFor(c)
    const lang = localeOf(c)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    await cfg.db.execute("UPDATE projects SET archived_state = 'online', updated_at = ? WHERE id = ? AND user_id = ?", [
      now, p.id, user.id,
    ])
    await cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)', [
      uuid(), p.id, t('Restored from archive', 'از آرشیو بازگردانی شد'), now,
    ])
    // The Archive shelf's restore button re-renders the SHELF fragment (shelf=1) so
    // the row disappears in place; other callers get the undo toast.
    if (isHtmx(c) && c.req.query('shelf') === '1') {
      const conds = ["archived_state = 'offline'", 'deleted_at IS NULL', 'user_id = ?']
      const rest = await cfg.db.query<ProjectRow>(`SELECT * FROM projects WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC`, [user.id])
      const tagsMap = await loadTags(cfg, user.id)
      return c.html(archiveShelfHtml(rest, tagsMap, lang))
    }
    if (isHtmx(c)) return c.html(toastHtml(t('Restored "{title}"', '«{title}» بازگردانی شد', { title: p.title }), lang, undefined, 'ok'))
    // V10 (§12.4): unarchive is a lifecycle transition back onto the working surfaces.
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/:id/unarchive', kind: 'status_change', area: 'projects', targetType: 'project',
      targetId: p.id, projectId: p.id, before: { archived_state: p.archived_state }, after: { archived_state: 'online' },
      summary: `Project "${p.title}" restored from archive`,
    })
    return c.json({ ok: true, archived: false })
  })

  app.post('/:id/note', async (c) => {
    const t = trFor(c)
    const lang = localeOf(c)
    const body = await jsonBody<z.infer<typeof noteSchema>>(c, noteSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    // L2 fix (2026-09-10): add AND user_id = ? as belt-and-suspenders defense-in-depth.
    // The project p was pre-validated via getOwnedProject, but rule #1 says every user-owned
    // query should filter on user_id — consistency closes the "what if the pre-check regresses" gap.
    await cfg.db.execute('UPDATE projects SET latest_note = ?, updated_at = ? WHERE id = ? AND user_id = ?', [body.note, now, p.id, p.user_id])
    // Autosave can fire many times with the same text — only log a history entry when the
    // note actually changed, so the trail stays meaningful (user request: save as you type).
    if (body.note !== p.latest_note) {
      await cfg.db.execute('INSERT INTO project_history_log (id, project_id, note, created_at) VALUES (?, ?, ?, ?)', [
        uuid(), p.id, body.note, now,
      ])
    }
    // V10 (§12.4): the where-left-off note (the projects area's write path).
    await journalWebAction(cfg, c, {
      route: 'POST /api/projects/:id/note', kind: 'update', area: 'projects', targetType: 'project',
      targetId: p.id, projectId: p.id, before: { latest_note: p.latest_note }, after: { latest_note: body.note },
      summary: `Progress note updated on "${p.title}"`,
    })
    if (isHtmx(c)) return c.html(toastHtml(t('Note saved', 'یادداشت ذخیره شد'), lang, undefined, 'ok'))
    return c.json({ ok: true })
  })

  // P&T pack (Session 3): the project check-in stamp. The dedicated project page's
  // own successful ENTRY fires this exactly once per page load (project-page.js's
  // afterSwap once-guard) — task edits, board moves, notes and background refreshes
  // never do. The write touches ONLY last_checked_at: a check-in is not a content
  // change, so updated_at (the recents/activity ordering + the sync content delta)
  // must stay untouched. No journal entry for the same reason — it is a read-path
  // signal, not a user content action.
  app.post('/:id/check-in', async (c) => {
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    await cfg.db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ? AND user_id = ?', [now, p.id, user.id])
    return c.json({ ok: true, lastCheckedAt: now })
  })

  // --- Project logo upload (user request 2026-09) ---
  // Same pattern as user avatars: base64 PNG/JPEG → GitHub assets repo → logo_path on
  // the projects row. Served via GET /api/projects/:id/logo/file.
  const logoUploadSchema = z.object({
    dataBase64: z.string().min(1).max(3_500_000),
    mimeType: z.string().regex(/^image\/(png|jpeg|webp)$/),
  })
  app.put('/:id/logo', async (c) => {
    // T2 (SWOT Session 26): wire the upload rate limiter — logo uploads push bytes
    // into the GitHub assets repo, same as avatar uploads. 30 req/60s per IP.
    // S257 (BE-16): the shared rate-limit body (was the second of two identical copies)
    const limited = await uploadRateLimited(c, cfg.db)
    if (limited) return limited
    const body = await jsonBody<z.infer<typeof logoUploadSchema>>(c, logoUploadSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    if (!cfg.github.token) return errJson(c, ErrorCode.github_not_configured)
    const gh = githubClient(cfg.github as GitHubConfig)
    // SEC-9 (S198/S199): sniff the leading bytes — the declared mimeType must match
    // the actual container (a mislabeled or scripted payload dies here, before any push).
    const sniffed = sniffImageMime(Uint8Array.from(atob(body.dataBase64.slice(0, 64)), (ch) => ch.charCodeAt(0)))
    if (sniffed !== body.mimeType) return errJson(c, ErrorCode.invalid_image)
    const path = `project-logos/${p.id}/logo-${Date.now()}-${uuid().slice(0, 8)}${extForMime(body.mimeType)}`
    // Remove the old logo if there was one
    if (p.logo_path) {
      try { await gh.deleteFile(p.logo_path) } catch { /* old logo may be gone */ }
    }
    await gh.pushFile(path, body.dataBase64, `Hibana project logo: ${p.title}`)
    await cfg.db.execute('UPDATE projects SET logo_path = ?, updated_at = ? WHERE id = ?', [path, new Date().toISOString(), p.id])
    // V10 (§12.4): the logo swap (bytes live on the assets repo — summary only).
    await journalWebAction(cfg, c, {
      route: 'PUT /api/projects/:id/logo', kind: 'update', area: 'projects', targetType: 'project',
      targetId: p.id, projectId: p.id, summary: `Project logo changed on "${p.title}"`,
    })
    return c.json({ ok: true, path })
  })


  // Serve the logo bytes (rule 7: raw Accept header for files over 1MB).
  app.get('/:id/logo/file', async (c) => {
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p?.logo_path) return errJson(c, ErrorCode.not_found)
    if (!cfg.github.token) return errJson(c, ErrorCode.github_not_configured)
    const gh = githubClient(cfg.github as GitHubConfig)
    // S116 (the media-route 404 contract): a logo row whose GitHub object is gone
    // (deleted upstream, a token hiccup) degrades to the same 404 the missing row
    // speaks — readBinary throws on storage errors; the unhandled throw used to 500.
    let bytes: Awaited<ReturnType<typeof gh.readBinary>> | null = null
    try {
      bytes = await gh.readBinary(p.logo_path)
    } catch {
      bytes = null
    }
    if (!bytes) return errJson(c, ErrorCode.not_found)
    // M40/S1 (A1): the two-way identity cache law — ?v equal to the row's current path
    // basename answers immutable (the bytes at that path never change); anything else
    // keeps the 1h private law (P1-a-2/S69: never public-cacheable). S116's
    // dead-GitHub-read→404 degradation above is untouched.
    return new Response(bytes, { headers: { 'Content-Type': mimeForPath(p.logo_path), 'Cache-Control': identityCacheControl(c.req.query('v'), p.logo_path) } })
  })

  // Remove the logo
  app.delete('/:id/logo', async (c) => {
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('id'))
    if (!p) return errJson(c, ErrorCode.not_found)
    if (p.logo_path && cfg.github.token) {
      const gh = githubClient(cfg.github as GitHubConfig)
      try { await gh.deleteFile(p.logo_path) } catch { /* may be gone */ }
    }
    await cfg.db.execute('UPDATE projects SET logo_path = NULL, updated_at = ? WHERE id = ?', [new Date().toISOString(), p.id])
    // V10 (§12.4): the logo removal.
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/projects/:id/logo', kind: 'update', area: 'projects', targetType: 'project',
      targetId: p.id, projectId: p.id, before: { logo_path: p.logo_path }, after: { logo_path: null },
      summary: `Project logo removed from "${p.title}"`,
    })
    return c.json({ ok: true })
  })

  return app
}
