// S72/S75 (Phase 3, CQ-6): the stale-project definition — the three in-motion stages
// plus the 14-day cutoff — was duplicated verbatim between dashboard.ts and the
// projects index (?stale=1 view). One home, both importers.
export const STALE_IN_MOTION_STATUSES = "('planning','queued','developing')"
export const STALE_CUTOFF_DAYS = 14
export const staleCutoffIso = (): string => new Date(Date.now() - STALE_CUTOFF_DAYS * 24 * 3600 * 1000).toISOString()

import { esc, identityFileUrl } from '../../lib/http'
import { queryIn } from '../../lib/inchunk'
import {
  icon,
  statusLabel,
  STATUS_BADGE,
  STATUS_ICON,
  timeAgo,
} from '../../lib/html'
import { trL, type Locale } from '../../lib/i18n'
import { faDigits } from '../../lib/jalali'
import { personalProgress, clientProgress } from '../../services/progress'
import { PROJECT_STAGES, PROJECT_STAGES_ALL } from '../../types'
import { CAT_PAIRS, type CatPair } from '../../lib/categories'
import type {
  Config,
  ProjectRow,
  ProjectStatus,
  TagRow,
  HurdleRow,
  SparkFolderRow,
} from '../../types'


// S35 (user request 2026-09): the ARCHIVE SHELF — parked ideas/projects
// (archived_state='offline', any stage — mostly sparks that won't be built in the
// foreseeable future). NOT trash: rows stay forever, restorable, browsable here.
// One row per project: stage badge, title (deep link), description one-liner,
// folder note for sparks, the archived date, and the restore action.
export function archiveShelfHtml(projects: ProjectRow[], tagsMap: Map<string, TagRow[]>, lang: Locale): string {
  if (projects.length === 0) {
    return `<div class="empty-state empty">
      <span class="empty-state-icon" aria-hidden="true">${icon('archive')}</span>
      <p class="empty-state-title">${trL(lang, 'Nothing archived yet', 'هنوز چیزی بایگانی نشده')}</p>
      <p class="empty-state-text">${trL(lang, 'Ideas and projects you archive rest here — kept safe, never deleted, ready whenever you want to look again.', 'ایده‌ها و پروژه‌هایی که بایگانی می‌کنی اینجا می‌خوابند — سالم می‌مانند، حذف نمی‌شوند، و هر وقت بخواهی دوباره سراغشان می‌روی.')}</p>
      <a class="empty-state-cta btn ghost" href="/projects.html">${trL(lang, 'Go to projects', 'رفتن به پروژه‌ها')}</a>
    </div>`
  }
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const rows = projects
    .map((p) => {
      const tags = tagsMap.get(p.id) ?? []
      const desc = p.description ? `<p class="muted small clip-2 arc-desc">${esc(p.description)}</p>` : ''
      const tagChips = tags.length
        ? `<div class="row arc-tags">${tags.map((t) => `<span class="chip pd-tag-chip" dir="auto">${esc(t.name)}</span>`).join('')}</div>`
        : ''
      return `<article class="card arc-row" id="archived-${p.id}" data-project-id="${p.id}">
        <div class="row spread arc-head">
          <span class="row arc-title-wrap">
            <a href="/project.html?id=${p.id}" class="arc-title" dir="auto">${esc(p.title)}</a>
            ${STATUS_BADGE(p.status, lang)}
          </span>
          <span class="muted small">${trL(lang, 'archived {t}', 'بایگانی {t}', { t: timeAgo(p.updated_at, lang) })}</span>
        </div>
        ${desc}
        ${tagChips}
        <div class="row arc-actions">
          <button type="button" class="btn ghost small" hx-post="/api/projects/${p.id}/unarchive?shelf=1" hx-target="#archive-list" hx-swap="innerHTML">${icon('archive')} ${trL(lang, 'Restore', 'بازگردانی')}</button>
          <a class="btn ghost small" href="/project.html?id=${p.id}">${trL(lang, 'Open', 'باز کردن')}</a>
        </div>
      </article>`
    })
    .join('')
  return `<div class="arc-list">${rows}</div><p class="muted small arc-total">${trL(lang, '{n} archived', '{n} مورد بایگانی‌شده', { n: dig(projects.length) })}</p>`
}

export async function loadTags(cfg: Config, userId: string): Promise<Map<string, TagRow[]>> {
  const rows = await cfg.db.query<TagRow & { project_id: string }>(
    `SELECT t.*, pt.project_id FROM tags t
     JOIN project_tags pt ON pt.tag_id = t.id
     WHERE t.user_id = ? ORDER BY t.name`,
    [userId],
  )
  const map = new Map<string, TagRow[]>()
  for (const r of rows) {
    const { project_id, ...tag } = r
    const list = map.get(project_id)
    if (list) list.push(tag as TagRow)
    else map.set(project_id, [tag as TagRow])
  }
  return map
}

/** Per-project signal counts for the project-row signals strip (user request 2026-09-02).
 *  Batched: one query per signal type across all visible project ids (not N queries).
 *  Signals shown: bugs (open dev_tasks status='bug'), ideas (dev_tasks status='idea'),
 *  backlog (backlog_docs count), hurdles (open hurdles). Zero-count signals are omitted
 *  from the strip (only show what's actionable). */
export interface ProjectSignals {
  bugs: number
  ideas: number
  backlog: number
  hurdles: number
  backlogUpdated: string | null
}
export async function loadProjectSignals(cfg: Config, _userId: string, projectIds: string[]): Promise<Map<string, ProjectSignals>> {
  const map = new Map<string, ProjectSignals>()
  if (projectIds.length === 0) return map
  for (const id of projectIds) map.set(id, { bugs: 0, ideas: 0, backlog: 0, hurdles: 0, backlogUpdated: null })
  // AP-20: chunked — the spark shelf can exceed 99 projects (D1 param cap).
  // dev_tasks: bugs + ideas in one query (group by status)
  const devRows = await queryIn<{ project_id: string; status: string; n: number }>(
    cfg.db,
    `SELECT project_id, status, COUNT(*) AS n FROM dev_tasks
     WHERE project_id IN {{IN}} AND status IN ('bug', 'idea')
     GROUP BY project_id, status`,
    [],
    projectIds,
  )
  for (const r of devRows) {
    const s = map.get(r.project_id)
    if (!s) continue
    if (r.status === 'bug') s.bugs = r.n
    else if (r.status === 'idea') s.ideas = r.n
  }
  // backlog_docs: count + MAX(updated_at) per project (has upcoming plan + when last touched)
  const blRows = await queryIn<{ project_id: string; n: number; latest: string | null }>(
    cfg.db,
    'SELECT project_id, COUNT(*) AS n, MAX(updated_at) AS latest FROM backlog_docs WHERE project_id IN {{IN}} GROUP BY project_id',
    [],
    projectIds,
  )
  for (const r of blRows) {
    const s = map.get(r.project_id)
    if (s) { s.backlog = r.n; s.backlogUpdated = r.latest }
  }
  // hurdles: open (unsolved) count per project
  const hRows = await queryIn<{ project_id: string; n: number }>(
    cfg.db,
    "SELECT project_id, COUNT(*) AS n FROM hurdles WHERE project_id IN {{IN}} AND status = 'open' GROUP BY project_id",
    [],
    projectIds,
  )
  for (const r of hRows) {
    const s = map.get(r.project_id)
    if (s) s.hurdles = r.n
  }
  return map
}

/** The standalone BUG notification bubble — red, rounded-square chip with the bug
 *  glyph + count (S126: the glyph NAMES what the number counts, and the rounded-
 *  square shape + red ink deliberately differ from the circular .board-count pills
 *  so the two badge roles can't be confused — the owner's badge-collision note).
 *  Placed right next to the project name so the user gets an instant visual signal
 *  that [x] things are problematic. Only renders when bugs > 0. (User request 2026-09-02.) */
export function bugBubbleHtml(signals: ProjectSignals | undefined, lang: Locale): string {
  if (!signals || signals.bugs === 0) return ''
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const title = trL(lang, `${signals.bugs} open ${signals.bugs === 1 ? 'bug' : 'bugs'}`, `${signals.bugs} باگ باز`)
  return `<span class="bug-bubble" title="${title}" aria-label="${title}">${icon('bug', 'icon')}${dig(signals.bugs)}</span>`
}

/** Render the signals strip (lighter chips — ideas, backlog, hurdles). Bugs are NOT here;
 *  they get their own solid bubble via bugBubbleHtml. Only non-zero signals render. */
export function signalsHtml(signals: ProjectSignals | undefined, lang: Locale): string {
  if (!signals) return ''
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const chips: string[] = []
  if (signals.ideas > 0) chips.push(`<span class="sig-chip sig-ideas" title="${trL(lang, `${signals.ideas} ${signals.ideas === 1 ? 'idea' : 'ideas'}`, `${signals.ideas} ایده`)}">${icon('idea', 'icon')}${dig(signals.ideas)}</span>`)
  if (signals.backlog > 0) chips.push(`<span class="sig-chip sig-backlog" title="${trL(lang, 'Has plans', 'برنامه دارد')}">${icon('list-check', 'icon')}${dig(signals.backlog)}</span>`)
  if (signals.hurdles > 0) chips.push(`<span class="sig-chip sig-hurdles" title="${trL(lang, `${signals.hurdles} open ${signals.hurdles === 1 ? 'hurdle' : 'hurdles'}`, `${signals.hurdles} مانده باز`)}">${icon('alert', 'icon')}${dig(signals.hurdles)}</span>`)
  return chips.length ? `<span class="project-signals">${chips.join('')}</span>` : ''
}

/** Latest backlog update time — small muted metadata. Shows 'Backlog: 2h ago' or similar. */
export function backlogMetaHtml(signals: ProjectSignals | undefined, lang: Locale): string {
  if (!signals || !signals.backlogUpdated) return ''
  const label = trL(lang, 'Backlog', 'برنامه')
  return `<span class="backlog-meta muted small" title="${signals.backlogUpdated}">${label}: ${timeAgo(signals.backlogUpdated, lang)}</span>`
}

export function projectProgress(p: ProjectRow, hurdles: HurdleRow[]): number {
  if (p.progress_percent !== null) return p.progress_percent
  if (p.type === 'client') return clientProgress({ total: 0, done: 0 }) // tasks land in Phase 4
  return personalProgress({
    total: hurdles.length,
    done: hurdles.filter((h) => h.status === 'solved').length,
  })
}

const tagsChips = (tags: TagRow[], _lang: Locale): string =>
  // Phase 5 item 17 (2026-09-08): tag color CHOOSING is gone — every tag chip renders the
  // same neutral grey (stored colors stay in the DB untouched, they just don't drive the
  // UI anymore). One consistent system, like conventional label UIs.
  tags.map((t) => `<span class="chip pd-tag-chip">${esc(t.name)}</span>`).join('')

// Wireframe 2026-08-30 («untitled scribbles (1)»): minimal centered card —
//   [Updated 5m ago]           [stage pill]   ← head row (.title-meta keeps the ⋯ menu hook)
//              Title of project               ← centered, largest text
//         Description — smaller font          ← centered, muted, 2-line clamp
//   ▞ hatched neutral corner at the top inline-end corner (Phase 5: no more tag colors).
// The old top accent border / tag chips / progress bar / hurdles line are gone —
// progress still lives in list view, the dashboard kanban, and the project page.
export function cardHtml(p: ProjectRow, _tags: TagRow[], lang: Locale, signals?: ProjectSignals): string {
  const updated = trL(lang, 'Updated {t}', 'به‌روزرسانی {t}', { t: timeAgo(p.updated_at, lang) })
  const sigs = signalsHtml(signals, lang)
  const bugBubble = bugBubbleHtml(signals, lang)
  const blMeta = backlogMetaHtml(signals, lang)
  // Fix 2026-09-09 (user report, normalize card height): every card now renders the SAME
  // set of fields in the SAME order, regardless of whether a field has data. The
  // description line + the backlog-meta line are always present; an empty value renders
  // an invisible placeholder row (min-block-size: 1lh) so the card's height is consistent
  // across the grid. This fixes the layout symptom (inconsistent heights) by fixing the
  // content model (same fields, always) instead of patching heights individually.
  const descHtml = p.description
    ? `<p class="muted small clip-2 pc-desc">${esc(p.description)}</p>`
    : `<p class="muted small pc-desc pc-desc-empty" aria-hidden="true">&nbsp;</p>`
  const metaHtml = blMeta
    ? `<div class="pc-meta-row">${blMeta}</div>`
    : `<div class="pc-meta-row pc-meta-empty" aria-hidden="true">&nbsp;</div>`
  return `<article class="card project-card pc-wire pc-plain" id="project-${p.id}" draggable="true" data-project-id="${p.id}" data-status="${p.status}">
    <div class="row title-meta spread pc-head">
      <span class="muted small pc-updated">${updated}</span>
      ${STATUS_BADGE(p.status, lang)}
    </div>
    <div class="row spread pc-title-row">
      <span class="pc-title-wrap"><a href="/project.html?id=${p.id}" class="project-title pc-title" data-magic data-magic-save="/api/projects/${p.id}" data-magic-field="title">${esc(p.title)}</a>${bugBubble}</span>
      ${sigs}
    </div>
    ${descHtml}
    ${metaHtml}
  </article>`
}

export function listFragment(projects: ProjectRow[], tagsMap: Map<string, TagRow[]>, view: string, lang: Locale, signalsMap?: Map<string, ProjectSignals>, statusFilter?: string, progressMap?: Map<string, number>, emptyFilter?: { q?: string; tagName?: string }): string {
  if (projects.length === 0) {
    // B2.5: illustrated empty state — icon + headline + helper + CTA.
    // Status-aware: a specific status filter with no matches gets a contextually
    // correct message instead of the generic "capture your first idea" CTA (which is
    // wrong for an empty stage). Session 19 fix.
    // S76: SEARCH/TAG-aware too — a filtered MISS used to fall through to the capture
    // CTA ("No projects yet"), which is wrong twice over when you HAVE projects: it
    // implies emptiness and nudges capture instead of recovery. The honest answer to
    // a miss is "nothing matched — here's the way back to everything".
    if (emptyFilter?.q) {
      return `<div class="empty-state empty pg-filter-empty">
        <span class="empty-state-icon" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></span>
        <p class="empty-state-title">${trL(lang, 'No matches', 'نتیجه‌ای پیدا نشد')}</p>
        <p class="empty-state-text">${trL(lang, 'Nothing matches your search — try another word, or clear the filters to see everything.', 'چیزی با جست‌وجوی تو مطابقت ندارد — واژهٔ دیگری را امتحان کن، یا فیلترها را پاک کن تا همه را ببینی.')}</p>
        <a class="empty-state-cta btn ghost" href="/projects.html">${trL(lang, 'Clear filters', 'پاک‌کردن فیلترها')}</a>
      </div>`
    }
    if (emptyFilter?.tagName) {
      return `<div class="empty-state empty pg-filter-empty">
        <span class="empty-state-icon" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></span>
        <p class="empty-state-title">${trL(lang, 'No projects with this label', 'پروژه‌ای با این برچسب نیست')}</p>
        <p class="empty-state-text">${trL(lang, 'Nothing carries this label right now — clear the filters to see everything.', 'الان چیزی این برچسب را ندارد — فیلترها را پاک کن تا همه را ببینی.')}</p>
        <a class="empty-state-cta btn ghost" href="/projects.html">${trL(lang, 'Clear filters', 'پاک‌کردن فیلترها')}</a>
      </div>`
    }
    if (statusFilter === 'awaiting_dev') {
      return `<div class="empty-state empty">
        <span class="empty-state-icon" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M12 11v4M10 13h4"/></svg></span>
        <p class="empty-state-title">${trL(lang, 'Nothing on hold right now', 'هیچ پروژه‌ای متوقف نیست')}</p>
        <p class="empty-state-text">${trL(lang, 'Projects paused mid-work live here. Ideas parked for the foreseeable future live under Archive instead.', 'پروژه‌هایی که وسط کار متوقف شده‌اند اینجا هستند. ایده‌هایی که برای آیندهٔ نامشخص کنار گذاشته‌ای در «آرشیو» می‌مانند.')}</p>
        <a class="empty-state-cta btn ghost" href="/projects.html">${trL(lang, 'Go to projects', 'رفتن به پروژه‌ها')}</a>
      </div>`
    }
    // A specific non-spark status filter with no matches (e.g. only "developing" selected, none developing).
    if (statusFilter && statusFilter !== 'spark') {
      const stageLabel = statusLabel(statusFilter as ProjectStatus, lang)
      return `<div class="empty-state empty">
        <span class="empty-state-icon" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M12 11v4M10 13h4"/></svg></span>
        <p class="empty-state-title">${trL(lang, 'Nothing at this stage yet', 'هنوز در این مرحله چیزی نیست')}</p>
        <p class="empty-state-text">${trL(lang, `No projects in “${stageLabel}” right now. Move one here from its page, or browse all.`, `هیچ پروژه‌ای در «${stageLabel}» نیست. یکی را از صفحه‌اش اینجا بیاور، یا همه را ببین.`)}</p>
        <a class="empty-state-cta btn ghost" href="/projects.html">${trL(lang, 'See all projects', 'همهٔ پروژه‌ها')}</a>
      </div>`
    }
    return `<div class="empty-state empty">
      <span class="empty-state-icon" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M12 11v4M10 13h4"/></svg></span>
      <p class="empty-state-title">${trL(lang, 'No projects yet', 'هنوز پروژه‌ای نیست')}</p>
      <p class="empty-state-text">${trL(lang, 'Capture your first idea with the ＋ button above — it stays safe here until you’re ready to build.', 'اولین ایده‌ات را با دکمه ＋ بالا ثبت کن — اینجا امن می‌ماند تا وقتی برای ساختن آماده باشی.')}</p>
      <button type="button" class="empty-state-cta btn" data-quickadd-open>${icon('idea', 'icon')} ${trL(lang, 'New idea', 'ایدهٔ جدید')}</button>
    </div>`
  }
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  if (view === 'list') {
    return `<table class="projects-table"><thead><tr><th>${trL(lang, 'Title', 'عنوان')}</th><th>${trL(lang, 'Status', 'وضعیت')}</th><th>${trL(lang, 'Tags', 'برچسب‌ها')}</th><th>${trL(lang, 'Updated', 'به‌روزرسانی')}</th><th>${trL(lang, 'Signals', 'سیگنال‌ها')}</th></tr></thead>
      <tbody>${projects
        .map((p) => {
          const tags = tagsMap.get(p.id) ?? []
          const sigs = signalsMap?.get(p.id)
          const sigChips = signalsHtml(sigs, lang)
          const bugBubble = bugBubbleHtml(sigs, lang)
          const blMeta = backlogMetaHtml(sigs, lang)
          return `<tr id="project-${p.id}" draggable="true" data-project-id="${p.id}" data-status="${p.status}">
            <td><a href="/project.html?id=${p.id}">${esc(p.title)}</a>${bugBubble}</td>
            <td>${STATUS_BADGE(p.status, lang)}</td>
            <td>${tagsChips(tags, lang)}</td>
            <td class="muted small">${timeAgo(p.updated_at, lang)}${blMeta ? `<br>${blMeta}` : ''}</td>
            <td class="signals-cell">${sigChips || '<span class="muted small">—</span>'}</td>
          </tr>`
        })
        .join('')}</tbody></table>`
  }
  if (view === 'sticky') {
    // Corkboard-style grid of notes — title + one-liner only (spec §5.3).
    return `<div class="sticky-board">${projects
      .map((p) => {
        return `<article class="sticky-note" draggable="true" data-project-id="${p.id}" data-nav-url="/project.html?id=${p.id}">
        <strong>${esc(p.title)}</strong>
        ${p.description ? `<span class="muted small">${esc(p.description.slice(0, 80))}…</span>` : ''}
      </article>`
      })
      .join('') || '<div class="empty">' + trL(lang, 'No projects here yet.', 'هنوز هیچ پروژه‌ای نیست.') + '</div>'}</div>`
  }
  if (view === 'kanban') {
    // Columns = the project stages; drag between columns to change status (AJAX).
    const cols = PROJECT_STAGES
    return `<div class="kanban">${cols.map((s) => {
      const inCol = projects.filter((p) => p.status === s)
      // S137 (owner redesign): the column head joins the ov-box head pattern (misc.css) —
      // [status dot] [label] [count pill] — one colored dot per status referenced by the
      // SAME --st-* token the badges and the overview donut wear, so the board, the
      // badges and the chart can never drift into two shades of one status. The count
      // rides the shared dark .board-count pill (the summary cards' count badge).
      return `<div class="kanban-col" data-status="${s}">
        <h4 class="kanban-col-head"><span class="kanban-dot" data-status="${s}" aria-hidden="true"></span><span class="kanban-col-label">${statusLabel(s, lang)}</span><b class="board-count">${dig(inCol.length)}</b></h4>
        ${inCol.map((p) => {
          const sigObj = signalsMap?.get(p.id)
          const sigs = signalsHtml(sigObj, lang)
          const bugBubble = bugBubbleHtml(sigObj, lang)
          const blMeta = backlogMetaHtml(sigObj, lang)
          // S29 (agenda 5 — color weights): a bucket-tinted progress strip rides the card's
          // bottom edge — the board reads each project's weight at a glance.
          const pct = progressMap?.get(p.id) ?? 0
          return `<div class="card kanban-card" draggable="true" data-project-id="${p.id}" data-status="${s}" data-nav-url="/project.html?id=${p.id}">
          <div class="row spread"><strong>${esc(p.title)}</strong>${bugBubble}</div>
          ${sigs}
          <div class="muted small">${timeAgo(p.updated_at, lang)}${blMeta ? ` · ${blMeta}` : ''}</div>
          <div class="kanban-progress ${progressBucket(pct)}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(trL(lang, 'Progress', 'پیشرفت'))}"><span style="inline-size:${pct}%"></span></div>
        </div>`
        }).join('') || `<div class="kanban-empty">${trL(lang, 'Drop here', 'اینجا رها کن')}</div>`}
      </div>`
    }).join('')}</div>`
  }

  return `<div class="card-grid">${projects
    .map((p) => cardHtml(p, tagsMap.get(p.id) ?? [], lang, signalsMap?.get(p.id)))
    .join('')}</div>`
}

// Projects-at-a-glance (Phase 5): one tappable box per stage with its live count. It is
// the grid view's whole content (asMain) and gets prepended above a filtered list so the
// counts stay visible while browsing a stage.
// Session 14 (user request): empty boxes (count 0) carry .is-empty — app.css hides them
// on phones (≤560px) where they are dead weight. The class is only applied when at least
// one stage has projects, so a fresh account never renders a hollow glance group.
// S08 (the owner's order F4): the rail gains the SIXTH box — Archived, after Operational,
// the projects-page twin of the dashboard's 6th carousel box (both surfaces, the owner's
// answer). It follows the existing group pattern exactly: same tap target, same count
// pill, same .is-empty empty-stage behavior (no new grammar), and its click lands on
// the generic ?status=archived&view=cards flow the page already serves.
export function glanceStrip(counts: Map<string, number>, activeStatus: ProjectStatus | undefined, lang: Locale, asMain = false): string {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const STAGES = PROJECT_STAGES_ALL
  const anyNonEmpty = STAGES.some((s) => (counts.get(s) ?? 0) > 0)
  const boxes = STAGES.map((s) => {
    const isActive = activeStatus === s
    const isEmpty = anyNonEmpty && (counts.get(s) ?? 0) === 0
    // data-nav-local (S44): the page's own click handler filters the list IN PLACE
    // (htmx fragment swap) — nav.js's interceptor stands down for these anchors. The
    // href stays as the no-JS fallback (a bare full load with the status param).
    return `<a class="pglance-box${isActive ? ' is-active' : ''}${isEmpty ? ' is-empty' : ''}" href="/projects.html?status=${s}&view=cards" data-pglance="${s}" data-nav-local title="${esc(statusLabel(s, lang))}">
      <span class="pglance-icon" aria-hidden="true">${icon(STATUS_ICON[s])}</span>
      <span class="pglance-count" title="${esc(trL(lang, '{n} projects', '{n} پروژه', { n: String(counts.get(s) ?? 0) }))}">${dig(counts.get(s) ?? 0)}</span>
      <span class="pglance-label">${statusLabel(s, lang)}</span>
    </a>`
  }).join('')
  return `<div class="pglance${asMain ? ' pglance-grid' : ''}" role="group" aria-label="${trL(lang, 'Projects by type', 'پروژه‌ها بر اساس نوع')}">${boxes}</div>`
}

// S121 (owner wireframe, 2026-09-24): the projects home becomes a true OVERVIEW —
// "an overall view of all projects". Server-rendered, speaking the EXISTING status
// vocabulary (the wireframe's labels were draft placeholders — the owner confirmed:
// use idea / planned / in_progress / bug and the six stage labels):
//   1. Overall project tasks — an SVG donut of every OPEN dev task across all active
//      projects by status, center = the open total, ring segments in the BOARD's
//      status palette (devboard.css S48p: idea blue, planned yellow, in-progress
//      orange, bug red — one visual language for task statuses everywhere).
//   2. Four recent boxes — the newest items of each open status (Problems / In
//      Progress / Ideas / Plans), each linking to its project (two jobs: never lose
//      your place — the overview answers "where was I" before the first click).
// S123 (owner report): the S121 project-states CAROUSEL (one card per project) is
// RETIRED at the owner's request — the donut + boxes ARE the overview they wanted;
// the per-project cards duplicated what the views below the overview already show.
// Data: one grouped-count query + four 5-row recent queries, all user_id-scoped
// (rule 1). Renders server-side — 0 new client i18n keys (the S118 silent-restore
// pattern; parity count unchanged).
export interface OvCounts { idea: number; planned: number; in_progress: number; bug: number }
// S126: project_status (the owning project's stage) feeds the metadata dot's accent
// color (the --stage-bar-* system the Planning/Queued/Developing rows wear);
// updated_at is the last-updated stamp the recent feeds sort by (0061).
export interface OvTask { id: string; title: string; project_id: string; project_title: string; project_status: string; updated_at: string | null }

// The donut slice order = the lifecycle order (an idea becomes a plan becomes work;
// bugs live in the exception lane at the end) — matches the board column order.
// S126: exported — the ov-tasks page (tasks.ts) speaks the same four buckets.
export const OV_STATUSES = ['idea', 'planned', 'in_progress', 'bug'] as const
export type OvStatus = (typeof OV_STATUSES)[number]
// The rail's group labels (i18n-en/fa 'rail.g.*') are the owner's OWN words for these
// four buckets — the overview borrows them verbatim (server-side inline pairs).
// S126: exported for the ov-tasks page's heading + status switcher.
export const ovLabel = (st: OvStatus, lang: Locale): string =>
  st === 'idea' ? trL(lang, 'Ideas', 'ایده‌ها')
  : st === 'planned' ? trL(lang, 'Plans', 'برنامه‌ها')
  : st === 'in_progress' ? trL(lang, 'In Progress', 'در حال انجام')
  : trL(lang, 'Problems', 'مشکلات')

export async function loadOverviewData(
  cfg: Config,
  userId: string,
  // P&T pack (Session 4): the preview cap is a PER-SURFACE argument — the dashboard's
  // Tasks subsection asks for 5 (the pack's ceiling); the projects home + the
  // ov-tasks page keep S126's own 3 (the no-internal-scroller design). One loader,
  // one ordering, one scope — only the cap differs, so the surfaces can never
  // drift apart (the S124 "one vocabulary" doctrine).
  cap: number = 3,
): Promise<{ counts: OvCounts; recent: Record<OvStatus, OvTask[]> }> {
  const scope = "p.user_id = ? AND p.deleted_at IS NULL AND (p.archived_state IS NULL OR p.archived_state != 'offline')"
  const statusPh = OV_STATUSES.map(() => '?').join(',')
  const counts: OvCounts = { idea: 0, planned: 0, in_progress: 0, bug: 0 }
  const [statusRows, ...recentLists] = await Promise.all([
    // the pie: open tasks across ALL the user's active projects (the home's scope —
    // deleted + parked-offline excluded, exactly like the glance rail above it)
    cfg.db.query<{ status: string; n: number }>(
      `SELECT t.status, COUNT(*) AS n FROM dev_tasks t JOIN projects p ON p.id = t.project_id
       WHERE ${scope} AND t.status IN (${statusPh}) GROUP BY t.status`,
      [userId, ...OV_STATUSES],
    ),
    // S126 (owner): the four recent feeds — the most recently UPDATED items each
    // ("recent" = last-updated, NOT last-born: an old item edited today outranks a
    // newer untouched one), capped per surface (the dashboard asks for 5 — P&T S4;
    // the home keeps 3) so the box never needs an internal scroller (the header's
    // View all link carries the rest → /tasks.html?status=…).
    // S57 deploy-ahead-of-D1 belt: a D1 that hasn't applied 0061 yet has no
    // dev_tasks.updated_at — the catch falls back to the pre-S126 born-order query
    // (same shape minus project_status/updated_at ordering) until the column lands.
    ...OV_STATUSES.map((st) =>
      cfg.db
        .query<OvTask>(
          `SELECT t.id, t.title, t.project_id, p.title AS project_title, p.status AS project_status, t.updated_at
         FROM dev_tasks t JOIN projects p ON p.id = t.project_id
         WHERE ${scope} AND t.status = ?
         ORDER BY COALESCE(t.updated_at, t.created_at) DESC LIMIT ?`,
          [userId, st, cap],
        )
        .catch(() =>
          cfg.db.query<OvTask>(
            `SELECT t.id, t.title, t.project_id, p.title AS project_title, p.status AS project_status, NULL AS updated_at
         FROM dev_tasks t JOIN projects p ON p.id = t.project_id
         WHERE ${scope} AND t.status = ?
         ORDER BY t.created_at DESC LIMIT ?`,
            [userId, st, cap],
          ),
        ),
    ),
  ])
  const isOv = (s: string): s is OvStatus => (OV_STATUSES as readonly string[]).includes(s)
  for (const r of statusRows) if (isOv(r.status)) counts[r.status] = r.n
  const recent = {} as Record<OvStatus, OvTask[]>
  OV_STATUSES.forEach((st, i) => { recent[st] = recentLists[i] })
  return { counts, recent }
}

// S124: the pie card and the recent-box card are EXTRACTED builders — overallTasksHtml
// (the projects home) and dashboardOverviewRowHtml (the dashboard's unified projects
// container) compose the SAME cards from them, so both pages speak one overview
// vocabulary (same classes, same palette, same i18n pairs — one definition).
const ovPieHtml = (counts: OvCounts, lang: Locale): string => {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const total = OV_STATUSES.reduce((s, st) => s + counts[st], 0)
  // Donut geometry: r=15.9155 → circumference EXACTLY 100, so every slice's
  // dasharray is its percentage. The <g> (ring + segments) rotates -90° so the
  // accumulation starts at 12 o'clock; the center <text> stays upright outside it.
  let acc = 0
  const segs = OV_STATUSES
    .map((st) => {
      const f = total ? (counts[st] / total) * 100 : 0
      const seg = f > 0
        ? `<circle class="ov-seg" data-st="${st}" r="15.9155" cx="21" cy="21" stroke-dasharray="${f.toFixed(3)} ${(100 - f).toFixed(3)}" stroke-dashoffset="${(25 - acc).toFixed(3)}"></circle>`
        : ''
      acc += f
      return seg
    })
    .join('')
  return `<div class="card ov-pie-card">
      <svg class="ov-donut" viewBox="0 0 42 42" role="img" aria-label="${esc(trL(lang, '{n} open tasks across all projects', '{n} کار باز در همهٔ پروژه‌ها', { n: dig(total) }))}">
        <g transform="rotate(-90 21 21)">
          <circle class="ov-ring" r="15.9155" cx="21" cy="21"></circle>
          ${segs}
        </g>
        <text class="ov-total" x="21" y="21" text-anchor="middle" dominant-baseline="central">${dig(total)}</text>
        <text class="ov-total-label" x="21" y="28.2" text-anchor="middle">${trL(lang, 'open', 'باز')}</text>
      </svg>
      <ul class="ov-legend">
        ${OV_STATUSES.map((st) => `<li class="ov-leg" data-st="${st}"><span class="ov-dot" data-st="${st}" aria-hidden="true"></span><span class="ov-leg-label">${ovLabel(st, lang)}</span><b class="ov-leg-n">${dig(counts[st])}</b></li>`).join('')}
      </ul>
    </div>`
}

// S179 (advisor block 13 — one color, one meaning) → S181 (the /color-palette-advisor
// hex pass DELIVERED): the PROJECT IDENTITY HUE set is now a DEDICATED twelve-token
// family — the --ident-* tokens in variables.css — no longer the borrowed quadrant
// accent swatches. The borrowed set carried three defects this pass retires (all
// machine-measured, see qa/s181-ident-palette.mjs + identity-palette.test.ts):
// accent-1 wore the BRAND teal (a dot reading as "selected/current"), accent-teal sat
// ΔE2000 6.0 from accent-1 (two projects reading as one identity), and accent-purple
// sat ΔE 3.8 from the On Hold status violet (identity reading as a state). The
// dedicated family obeys five laws: ≥3:1 on BOTH theme cards (1.4.11 non-text), no
// red/orange/yellow family, pairwise ΔE2000 ≥10, ≥10 from the brand, ≥8 from every
// --st-* status token. A project's hue stays its id's stable hash → one of the twelve.
const PROJECT_HUE_TOKENS = [
  'ident-leaf', 'ident-fern', 'ident-moss', 'ident-jade', 'ident-ocean', 'ident-azure',
  'ident-cornflower', 'ident-iris', 'ident-orchid', 'ident-mulberry', 'ident-rose', 'ident-blush',
] as const
export function projectHueVar(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return `var(--${PROJECT_HUE_TOKENS[h % PROJECT_HUE_TOKENS.length]})`
}

// P&T CORRECTIVE ROUND (spec §5): the generic "Nothing here" empty line retires —
// each category speaks its OWN quiet fact + one shared helper register (a restrained
// empty state, never broken-looking). Shared by all three surfaces (the dashboard's
// Tasks subsection + the projects home + the tasks page) — one vocabulary.
// P&T SESSION 07 (§4): the DASHBOARD passes quiet=true — the helper sentence
// ("Capture and organize work…") is longer than the dashboard card needs; the
// empty category reads its own quiet fact alone there, consistent with the
// other cards, never error-like. The full surfaces keep title + helper.
const OV_EMPTY: Record<OvStatus, { en: string; fa: string }> = {
  idea: { en: 'No ideas yet.', fa: 'هنوز ایده‌ای نیست.' },
  bug: { en: 'No problems.', fa: 'مشکلی نیست.' },
  planned: { en: 'No plans yet.', fa: 'هنوز برنامه‌ای نیست.' },
  in_progress: { en: 'No tasks in progress.', fa: 'کاری در حال انجام نیست.' },
}

const ovBoxHtml = (st: OvStatus, counts: OvCounts, recent: Record<OvStatus, OvTask[]>, lang: Locale, quiet = false): string => {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  // S126: each item's full text rides BOTH the native title (mouse hover — the
  // truncation stays) and data-full, which the CSS :focus-visible tooltip reads
  // (title attrs are not reliably announced to keyboard users). The metadata line
  // carries the OWNING PROJECT'S IDENTITY HUE (S179 block 13: --proj-hue — the
  // project's stable hash accent; the old stage-keyed dot gave the same dot two
  // meanings, stage dots speak status everywhere else).
  // M43/H05 (D-216, the row-direction law — the owner's v0.1.109 order: "the
  // subheading keeps ltr, while the main heading is rtl, make them both rtl, or
  // ltr"): dir="auto" moves to the ROW — the anchor's first strong character IS
  // the title's (the row's first content), so the pair follows the heading's own
  // language and the meta line renders on the SAME start edge as its title (the
  // old per-span dir="auto" resolved each line independently: a Latin project
  // name rendered LTR under its RTL Persian task title — the split the owner
  // reported, measured live with the house VLM).
  // P&T pack (Session 5): every preview row deep-links to the parent project's
  // board AND carries the task's stable ID (?task=) — project-page.js locates the
  // exact card, reveals its column and flashes it. Never the title as a key.
  const items = recent[st]
    .map((t) => `<li><a class="ov-item" dir="auto" href="/project.html?id=${t.project_id}&task=${t.id}" data-full="${esc(t.title)}">
          <span class="ov-item-title" title="${esc(t.title)}">${esc(t.title)}</span>
          <span class="ov-item-proj muted small"><span class="ov-proj-dot" style="--proj-hue: ${projectHueVar(t.project_id)}" aria-hidden="true"></span>${esc(t.project_title)}</span>
        </a></li>`)
    .join('')
  // S126: the header joins the stage cards' convention — [dot] [label] [count pill]
  // on the reading-start edge, View all on the inline-end edge. The link lands on
  // the ov-tasks page (ALL items of this status across projects — the cap-3 cards'
  // reachable path for everything past the 3 shown).
  return `<div class="card ov-box" data-ov-box="${st}">
      <div class="row spread ov-box-head">
        <span class="row ov-box-title"><span class="ov-dot" data-st="${st}" aria-hidden="true"></span><span class="ov-box-label">${ovLabel(st, lang)}</span><b class="board-count ov-box-n">${dig(counts[st])}</b></span>
        <a class="ov-viewall small muted" href="/tasks.html?status=${st}">${trL(lang, 'View all', 'مشاهده همه')}</a>
      </div>
      ${items ? `<ul class="ov-items">${items}</ul>` : `<p class="ov-empty muted"><span class="ov-empty-title">${trL(lang, OV_EMPTY[st].en, OV_EMPTY[st].fa)}</span>${quiet ? '' : `<span class="ov-empty-sub small">${trL(lang, 'Capture and organize work from your projects — it will gather here.', 'کارهایی که در پروژه‌هایت ثبت می‌کنی این‌جا جمع می‌شوند.')}</span>`}</p>`}
    </div>`
}

export function overallTasksHtml(counts: OvCounts, recent: Record<OvStatus, OvTask[]>, lang: Locale): string {
  // Box order = the wireframe's reading order (what's burning first): Problems,
  // In Progress, then the capture lanes Ideas / Plans.
  const boxes = `<div class="ov-boxes">${ovBoxHtml('bug', counts, recent, lang)}${ovBoxHtml('in_progress', counts, recent, lang)}${ovBoxHtml('idea', counts, recent, lang)}${ovBoxHtml('planned', counts, recent, lang)}</div>`
  // S140 (owner request): the head is a COLLAPSE toggle — the dashboard-todo house
  // recipe ([data-dash-collapse] → .is-collapsed on the section, app.js
  // initCollapseButtons wires + re-applies it after every htmx swap, the shared
  // 'hibana-dash-collapsed' store persists it). The id 'ov-tasks' is the SAME on the
  // dashboard's panel (dashboard.ts) — one store entry collapses both surfaces. The
  // chevron is the todo head's inline house path; misc.css owns the ov-context button
  // styles + the .is-collapsed hides (these pages never load dashboard-todo.css).
  return `<section class="ov ov-tasks" id="ov-tasks" aria-labelledby="ov-tasks-h">
    <div class="ov-head"><h2 id="ov-tasks-h"><button type="button" class="dash-collapse-btn" data-dash-collapse="ov-tasks" aria-label="${trL(lang, 'Collapse section', 'جمع کردن بخش')}"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button> ${trL(lang, 'Overall project tasks', 'کارهای همهٔ پروژه‌ها')}</h2></div>
    <div class="ov-grid">${ovPieHtml(counts, lang)}${boxes}</div>
  </section>`
}

// S124 (owner wireframe): the DASHBOARD's unified projects container — the same
// overview cards. S179 (advisor block 12): the dashboard's row DROPS THE DONUT —
// the total moved to text in the section head ("{n} open", dashboard.ts), an IDEAS
// card joins the set (built exactly like Plans/Problems/In Progress), and the FOUR
// cards ride ONE fixed order — the progress board's own column order
// (Ideas → Problems → Plans → In Progress) — on every render.
export function dashboardOverviewRowHtml(counts: OvCounts, recent: Record<OvStatus, OvTask[]>, lang: Locale): string {
  // SESSION 07 (§4): quiet empties — the dashboard's empty categories read their
  // own quiet fact alone (no helper sentence).
  return `${ovBoxHtml('idea', counts, recent, lang, true)}${ovBoxHtml('bug', counts, recent, lang, true)}${ovBoxHtml('planned', counts, recent, lang, true)}${ovBoxHtml('in_progress', counts, recent, lang, true)}`
}

export function sparkEmptyHtml(lang: Locale): string {
  // Fix 2026-09-09 (Phase 6 deviation #6): the CTA now carries the bulb icon (the audit
  // flagged it as text-only). The icon rides inline-start of the label.
  // S41 (user report: "doesn't show … adding a new folder"): the 0-folders-0-ideas boot
  // state used to offer ONLY capture — a fresh account literally had no way to create
  // its first folder. The New-folder CTA rides the same data-sf-new delegation as the
  // grid's dashed card, so it opens the folder dialog (with the emoji picker).
  return `<div class="empty-state empty">
    <span class="empty-state-icon" aria-hidden="true">${icon('idea')}</span>
    <p class="empty-state-title">${trL(lang, 'No ideas yet!', 'هنوز ایده ای رو ثبت نکردی!')}</p>
    <p class="empty-state-text">${trL(lang, 'Capture your first idea — it stays safe here until the moment is right to pursue it.', 'اولین ایده‌ات را ثبت کن، اینجا امن می‌ماند تا وقتی برای فرصت کنی به آن بپردازی.')}</p>
    <div class="empty-state-actions">
      <button type="button" class="empty-state-cta btn" data-quickadd-open>${icon('idea', 'icon')} ${trL(lang, 'Capture a new idea', 'ثبت ایده جدید')}</button>
      <button type="button" class="empty-state-cta btn ghost" data-sf-new>${icon('folder-plus', 'icon')} ${trL(lang, 'New folder', 'پوشهٔ جدید')}</button>
    </div>
  </div>`
}

// ---- S161 (0063): the Ideas redesign renderers ----------------------------------

/** Spec #3: a folder's pastel pair — the stored curated tile, or the hash-of-id
 *  DEFAULT when none was ever picked (a stable pseudo-random member of CAT_PAIRS:
 *  every folder gets a distinct, deterministic identity color from birth). */
export function folderPair(f: Pick<SparkFolderRow, 'id' | 'color_fill' | 'color_text'>): CatPair {
  if (f.color_fill && f.color_text) return { fill: f.color_fill, ink: f.color_text }
  let h = 0
  for (let i = 0; i < f.id.length; i++) h = (h * 31 + f.id.charCodeAt(i)) >>> 0
  return CAT_PAIRS[h % CAT_PAIRS.length]
}

export interface SparkThumbMeta { shotId: string | null; isManual: boolean }
/** Spec #4 (batched): each idea's card thumb — the MANUAL cover when one is set (and
 *  its row still lives), else the most-recent image upload. One query for all rows,
 *  newest-first; the first row per project is its latest. */
export async function loadSparkThumbs(cfg: Config, projects: ProjectRow[]): Promise<Map<string, SparkThumbMeta>> {
  const map = new Map<string, SparkThumbMeta>(projects.map((p) => [p.id, { shotId: null, isManual: false }]))
  const ids = projects.map((p) => p.id)
  if (!ids.length) return map
  // AP-20: chunked (spark shelf can exceed 99 ids).
  const rows = await queryIn<{ id: string; project_id: string }>(
    cfg.db,
    `SELECT id, project_id FROM screenshots WHERE project_id IN {{IN}} AND mime_type LIKE 'image/%' ORDER BY created_at DESC, id DESC`,
    [],
    ids,
  )
  const latest = new Map<string, string>()
  for (const r of rows) if (!latest.has(r.project_id)) latest.set(r.project_id, r.id)
  const coverIds = [...new Set(projects.filter((p) => p.cover_shot_id).map((p) => p.cover_shot_id!))]
  const liveCovers = new Set(
    coverIds.length
      ? (await queryIn<{ id: string }>(cfg.db, 'SELECT id FROM screenshots WHERE id IN {{IN}}', [], coverIds)).map((r) => r.id)
      : [],
  )
  for (const p of projects) {
    if (p.cover_shot_id && liveCovers.has(p.cover_shot_id)) map.set(p.id, { shotId: p.cover_shot_id, isManual: true })
    else if (latest.has(p.id)) map.set(p.id, { shotId: latest.get(p.id)!, isManual: false })
  }
  return map
}

export interface SparkPresence { links: number; images: number }

/** S171 (backlog): the search's per-row match reasons — WHY this row is in the
 *  result set. title/desc are matched in-process (indexOf on the lowercased text —
 *  SQLite LIKE folds ASCII case only, and toLowerCase() reproduces exactly that for
 *  ASCII; Persian has no case); tags/links/folder come from the server's matched-name
 *  queries in index.ts. Rendered as the honest badges on every spark view. */
export interface SparkHit {
  title?: boolean
  desc?: boolean
  tags?: string[]
  links?: string[]
  folder?: string
}

/** S171: the search highlight — wrap the query's substring in a <mark> so the eye
 *  sees WHERE the query landed. Each slice is HTML-escaped independently (an
 *  escaped entity can never be split — the palette hl()'s contract). A query that
 *  doesn't substring-match the text (matched via another field) renders plain. */
export function hlSpark(text: string | null | undefined, q: string | undefined): string {
  const safe = String(text ?? '')
  if (!q) return esc(safe)
  const idx = safe.toLowerCase().indexOf(q.toLowerCase())
  if (idx < 0) return esc(safe)
  return esc(safe.slice(0, idx)) + '<mark class="spark-hit">' + esc(safe.slice(idx, idx + q.length)) + '</mark>' + esc(safe.slice(idx + q.length))
}

/** S171: the match badges — one small pill per reason (Title/Description/Tag: x/
 *  Link: y/Folder: z), capped at 4 + a “+N” overflow so a broad query can't bury the
 *  card under its own badges. Empty hit → no badges (a title match alone stays clean). */
export function sparkHitBadgesHtml(hit: SparkHit | undefined, lang: Locale): string {
  if (!hit) return ''
  const badges: string[] = []
  if (hit.title) badges.push(trL(lang, 'Title', 'عنوان'))
  if (hit.desc) badges.push(trL(lang, 'Description', 'توضیح'))
  const extra = (hit.tags?.length || 0) + (hit.links?.length || 0) + (hit.folder ? 1 : 0)
  if (extra > 4) {
    badges.push(trL(lang, '{n} more fields', '{n} زمینهٔ دیگر', { n: faDigitsIf(lang, extra) }))
    return `<span class="spark-hit-badges" dir="auto">${badges.map((b) => `<span class="spark-hit-badge">${esc(b)}</span>`).join('')}</span>`
  }
  for (const t of hit.tags || []) badges.push(trL(lang, 'Tag: {n}', 'برچسب: {n}', { n: t }))
  for (const l of hit.links || []) badges.push(trL(lang, 'Link: {n}', 'پیوند: {n}', { n: l }))
  if (hit.folder) badges.push(trL(lang, 'Folder: {n}', 'پوشه: {n}', { n: hit.folder }))
  if (!badges.length) return ''
  return `<span class="spark-hit-badges" dir="auto">${badges.map((b) => `<span class="spark-hit-badge">${esc(b)}</span>`).join('')}</span>`
}

const faDigitsIf = (lang: Locale, n: number): string => (lang === 'fa' ? faDigits(String(n)) : String(n))
/** Spec #9's icon column (batched): per-idea link + image counts — the glyphs that
 *  replace the dead Signals column and the always-empty Tags column. */
export async function loadSparkLinkPresence(cfg: Config, projectIds: string[]): Promise<Map<string, SparkPresence>> {
  const map = new Map<string, SparkPresence>(projectIds.map((id) => [id, { links: 0, images: 0 }]))
  if (!projectIds.length) return map
  // AP-20: chunked (spark shelf can exceed 99 ids).
  const linkRows = await queryIn<{ project_id: string; n: number }>(
    cfg.db,
    'SELECT project_id, COUNT(*) AS n FROM links WHERE project_id IN {{IN}} GROUP BY project_id',
    [],
    projectIds,
  )
  const imgRows = await queryIn<{ project_id: string; n: number }>(
    cfg.db,
    'SELECT project_id, COUNT(*) AS n FROM screenshots WHERE project_id IN {{IN}} AND mime_type LIKE \'image/%\' GROUP BY project_id',
    [],
    projectIds,
  )
  for (const r of linkRows) { const e = map.get(r.project_id); if (e) e.links = r.n }
  for (const r of imgRows) { const e = map.get(r.project_id); if (e) e.images = r.n }
  return map
}

/** Spec #1/#2/#3: the folder header — banner (uploaded image or the folder's own pastel
 *  as a solid placeholder) + the centered upload prompt, then the name + count +
 *  "Updated {t} ago" metrics. The banner is capped (CSS: min(240px, 32vh) — a wide
 *  image must never dominate a laptop viewport); the prompt pill mixes the banner's
 *  OWN fill so the curated AA pair holds in BOTH themes (the S163 dark-mode lesson,
 *  folded at birth). data-sfh-* hooks ride the client's upload/crop/remove flow. */
export function sparkFolderHeaderHtml(
  folder: SparkFolderRow,
  count: number,
  lastUpdated: string | null,
  lang: Locale,
): string {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const pair = folderPair(folder)
  const banner = folder.banner_path
    ? `<img class="sfh-banner-img" src="${identityFileUrl(`/api/projects/sparks/folders/${folder.id}/banner/file`, folder.banner_path)}" alt="" data-sfh-img loading="lazy">`
    : ''
  const prompt = folder.banner_path
    ? `<div class="sfh-actions" data-sfh-actions>
        <button type="button" class="sfh-act" data-sfh-change>${icon('image', 'icon')} <span>${trL(lang, 'Change banner', 'تعویض بنر')}</span></button>
        <button type="button" class="sfh-act sfh-act-x" data-sfh-remove aria-label="${trL(lang, 'Remove banner', 'حذف بنر')}" title="${trL(lang, 'Remove banner', 'حذف بنر')}">${icon('x')}</button>
      </div>`
    : `<button type="button" class="sfh-prompt" data-sfh-upload>${icon('image', 'icon')} <span>${trL(lang, 'Upload a banner', 'بارگذاری بنر')}</span></button>`
  const metrics = trL(lang, '{n} ideas', '{n} ایده', { n: dig(count) })
    + (lastUpdated ? ` · ${trL(lang, 'Updated {t}', 'به‌روزرسانی {t}', { t: timeAgo(lastUpdated, lang) })}` : '')
  return `<header class="sfh" data-sfh-folder="${folder.id}" style="--folder-fill:${pair.fill};--folder-ink:${pair.ink}">
    <div class="sfh-banner${folder.banner_path ? ' has-banner' : ''}">${banner}${prompt}</div>
    <div class="sfh-meta">
      <h2 class="sfh-name">${folder.icon ? `<span class="sfh-emoji" aria-hidden="true">${esc(folder.icon)} </span>` : ''}<span dir="auto">${esc(folder.name)}</span></h2>
      <p class="sfh-metrics muted small">${metrics}</p>
    </div>
  </header>`
}

/** Spec #12's honest miss — a search that matched nothing says so (and points at the
 *  ✕ — the client owns the escape hatch; no hard-nav CTA here). */
export function sparkSearchEmptyHtml(lang: Locale): string {
  return `<div class="empty-state empty spark-search-empty">
    <span class="empty-state-icon" aria-hidden="true">${icon('search')}</span>
    <p class="empty-state-title">${trL(lang, 'No matches', 'نتیجه‌ای پیدا نشد')}</p>
    <p class="empty-state-text">${trL(lang, 'Nothing matches your search — try another word, or clear it with the ✕ to see every idea.', 'چیزی با جست‌وجوی تو مطابقت ندارد — واژهٔ دیگری را امتحان کن، یا با ✕ جست‌وجو را پاک کن تا همهٔ ایده‌ها را ببینی.')}</p>
  </div>`
}

const sparkThumbHtml = (shotId: string, isManual: boolean, cls: string, lang: Locale): string =>
  `<span class="${cls}"><img src="/api/media/screenshots/${shotId}/file?variant=thumb" alt="" loading="lazy" data-fallback>${isManual ? `<span class="spark-cover-mark" role="img" aria-label="${trL(lang, 'Cover image', 'تصویر جلد')}">${icon('star')}</span>` : ''}</span>`

const sparkPinBtn = (p: ProjectRow, lang: Locale): string =>
  `<button type="button" class="spark-pin${p.pinned_at ? ' is-on' : ''}" data-spark-pin="${p.id}" data-nav-local aria-pressed="${p.pinned_at ? 'true' : 'false'}" aria-label="${p.pinned_at ? trL(lang, 'Unpin idea', 'برداشتن سنجاق ایده') : trL(lang, 'Pin idea', 'سنجاق‌کردن ایده')}" title="${p.pinned_at ? trL(lang, 'Unpin idea', 'برداشتن سنجاق ایده') : trL(lang, 'Pin idea', 'سنجاق‌کردن ایده')}"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"${p.pinned_at ? ' fill="currentColor"' : ''}><path d="M12 17v4M8.5 3.5h7l-.8 7.2 2.8 2.8v1.5H6.5v-1.5l2.8-2.8-.8-7.2Z"/></svg></button>`

const sparkPresenceGlyphs = (presence: SparkPresence | undefined, lang: Locale): string => {
  if (!presence || (!presence.links && !presence.images)) return ''
  const out: string[] = []
  if (presence.links) out.push(`<span class="spark-glyph" title="${trL(lang, '{n} links', '{n} پیوند', { n: String(presence.links) })}">${icon('link')}</span>`)
  if (presence.images) out.push(`<span class="spark-glyph" title="${trL(lang, '{n} images', '{n} تصویر', { n: String(presence.images) })}">${icon('image')}</span>`)
  return `<span class="spark-glyphs">${out.join('')}</span>`
}

/** Spec #4/#5/#14: the spark CARD — cover-or-latest thumb (star-marked when a manual
 *  cover), title + description + Updated meta, the pin toggle, and the whole body is
 *  the open link to the LEAN page. Mobile (≤640px) condenses to title + thumb and
 *  tap-expands (the client). */
export function sparkCardHtml(
  p: ProjectRow,
  thumb: SparkThumbMeta | undefined,
  presence: SparkPresence | undefined,
  lang: Locale,
  hit?: SparkHit,
  q?: string,
): string {
  const th = thumb?.shotId
    ? sparkThumbHtml(thumb.shotId, thumb.isManual, 'spark-card-thumb', lang)
    : `<span class="spark-card-thumb is-empty" aria-hidden="true">${icon('image')}</span>`
  const desc = p.description
    ? `<span class="spark-card-desc muted small clip-2" dir="auto">${hlSpark(p.description, q)}</span>`
    : ''
  return `<article class="card spark-card${p.pinned_at ? ' is-pinned' : ''}" draggable="true" data-project-id="${p.id}" data-pinned="${p.pinned_at ? '1' : '0'}">
    <a class="spark-card-link" href="/spark.html?id=${p.id}" data-spark-expand>
      ${th}
      <span class="spark-card-body">
        <span class="spark-card-title" dir="auto" data-magic data-magic-save="/api/projects/${p.id}" data-magic-field="title">${hlSpark(p.title, q)}</span>
        ${desc}
        <span class="spark-card-meta muted small">${sparkPresenceGlyphs(presence, lang)}<span>${trL(lang, 'Updated {t}', 'به‌روزرسانی {t}', { t: timeAgo(p.updated_at, lang) })}</span>${sparkHitBadgesHtml(hit, lang)}</span>
      </span>
    </a>
    ${sparkPinBtn(p, lang)}
  </article>`
}

/** The spark shelf's CARDS / LIST / STICKY bodies (kanban composes its own columns).
 *  Spec #9: the list drops the dead Signals + always-empty Tags columns for an icon
 *  column (pin toggle + link/image glyphs + row thumbs). Spec #5: >5 pins collapses
 *  the pinned rows' height (pins-compact). */
export function sparkListFragment(
  projects: ProjectRow[],
  view: string,
  lang: Locale,
  thumbs: Map<string, SparkThumbMeta>,
  presence: Map<string, SparkPresence>,
  hits?: Map<string, SparkHit>,
  q?: string,
): string {
  const pinnedCount = projects.filter((p) => p.pinned_at).length
  if (view === 'list') {
    if (!projects.length) return ''
    return `<table class="projects-table spark-table${pinnedCount > 5 ? ' pins-compact' : ''}"><thead><tr>
      <th>${trL(lang, 'Title', 'عنوان')}</th>
      <th class="spark-ico-h" aria-label="${trL(lang, 'Pin, links, images', 'سنجاق، پیوند، تصویر')}"></th>
      <th>${trL(lang, 'Updated', 'به‌روزرسانی')}</th>
    </tr></thead><tbody>${projects.map((p) => {
      const t = thumbs.get(p.id)
      const th = t?.shotId ? sparkThumbHtml(t.shotId, t.isManual, 'spark-row-thumb', lang) : ''
      return `<tr draggable="true" data-project-id="${p.id}" data-pinned="${p.pinned_at ? '1' : '0'}">
        <td class="spark-row-title">${th}<a href="/spark.html?id=${p.id}" dir="auto" data-magic data-magic-save="/api/projects/${p.id}" data-magic-field="title">${hlSpark(p.title, q)}</a>${sparkHitBadgesHtml(hits?.get(p.id), lang)}</td>
        <td class="spark-row-ico">${sparkPinBtn(p, lang)}${sparkPresenceGlyphs(presence.get(p.id), lang)}</td>
        <td class="muted small">${timeAgo(p.updated_at, lang)}</td>
      </tr>`
    }).join('')}</tbody></table>`
  }
  if (view === 'sticky') {
    if (!projects.length) return ''
    return `<div class="sticky-board${pinnedCount > 5 ? ' pins-compact' : ''}">${projects.map((p) => {
      const t = thumbs.get(p.id)
      const th = t?.shotId ? sparkThumbHtml(t.shotId, t.isManual, 'spark-sticky-thumb', lang) : ''
      const desc = p.description ? `<span class="muted small">${hlSpark(p.description.slice(0, 80), q)}…</span>` : ''
      return `<article class="sticky-note${p.pinned_at ? ' is-pinned' : ''}" draggable="true" data-project-id="${p.id}" data-nav-url="/spark.html?id=${p.id}">
        ${th}<strong dir="auto" data-magic data-magic-save="/api/projects/${p.id}" data-magic-field="title">${hlSpark(p.title, q)}</strong>${desc}${sparkHitBadgesHtml(hits?.get(p.id), lang)}
        ${sparkPinBtn(p, lang)}
      </article>`
    }).join('') || '<div class="empty">' + trL(lang, 'No ideas here yet.', 'هنوز ایده‌ای اینجا نیست.') + '</div>'}</div>`
  }
  // cards (the default)
  if (!projects.length) return ''
  return `<div class="card-grid spark-grid${pinnedCount > 5 ? ' pins-compact' : ''}">${projects
    .map((p) => sparkCardHtml(p, thumbs.get(p.id), presence.get(p.id), lang, hits?.get(p.id), q))
    .join('')}</div>`
}

export function sparkKanbanHtml(projects: ProjectRow[], folders: (SparkFolderRow & { n: number })[], lang: Locale, hits?: Map<string, SparkHit>, q?: string): string {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  // S41: a folder with an emoji leads its column with the emoji (not folder-plus).
  // S161: every column head carries the folder's PASTEL DOT (its identity color —
  // the same pair the banner/chips/grid tiles wear; one color per folder everywhere),
  // and every card deep-links the LEAN page (spec #6).
  const col = (key: string, label: string, rows: ProjectRow[], glyph: string, fill: string) => `<div class="kanban-col" data-spark-folder="${key}">
    <h4 class="kanban-col-head"><span class="spark-kb-glyph" aria-hidden="true">${glyph}</span><span class="kanban-col-label">${esc(label)}</span><span class="sf-dot" style="background:${fill}" aria-hidden="true"></span><b class="board-count">${dig(rows.length)}</b></h4>
    ${rows.map((p) => `<div class="card kanban-card" draggable="true" data-project-id="${p.id}" data-nav-url="/spark.html?id=${p.id}">
      <strong dir="auto" data-magic data-magic-save="/api/projects/${p.id}" data-magic-field="title">${hlSpark(p.title, q)}</strong>
      <div class="muted small">${timeAgo(p.updated_at, lang)}</div>${sparkHitBadgesHtml(hits?.get(p.id), lang)}
    </div>`).join('') || `<div class="kanban-empty">${trL(lang, 'Drop here', 'اینجا رها کن')}</div>`}
  </div>`
  const byFolder = (fid: string | null) => projects.filter((p) => (p.folder_id ?? null) === fid)
  return `<div class="kanban">${folders.map((f) => col(f.id, f.name, byFolder(f.id), f.icon ? esc(f.icon) : icon('folder-plus', 'icon'), folderPair(f).fill)).join('')}${col('', trL(lang, 'No folder', 'بدون پوشه'), byFolder(null), icon('folder-plus', 'icon'), 'transparent')}</div>`
}

export function sparkFolderBar(folders: (SparkFolderRow & { n: number })[], unfiled: number, activeFolder: string | undefined, lang: Locale): string {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const chip = (key: string, label: string, count: number) => `<button type="button" class="sf-chip${activeFolder === key ? ' is-active' : ''}" data-sf="${key}"><span class="sf-label">${esc(label)}</span> <span class="sf-n">${dig(count)}</span></button>`
  // S41: the HOME chip — «پوشه‌ها» rides first in the bar. Before it, a session that
  // entered a folder could never return to the file-manager grid (the only other exit,
  // «همه», is the flat all-ideas list — folders vanish from view; the owner's mobile
  // report: "doesn't show already made folders"). data-sf="" rides the EXISTING
  // delegation: input.value='' + pref cleared + a folder-less fetch = the grid home.
  const homeChip = `<button type="button" class="sf-chip sf-home" data-sf="" title="${trL(lang, 'All folders', 'همهٔ پوشه‌ها')}">${icon('folder', 'icon')} <span class="sf-label">${trL(lang, 'Folders', 'پوشه‌ها')}</span></button>`
  // "All" chip: active when activeFolder is 'all' or '' (back-compat)
  const allActive = activeFolder === 'all' || activeFolder === '' ? ' is-active' : ''
  const parts = [homeChip, `<button type="button" class="sf-chip${allActive}" data-sf="all"><span class="sf-label">${trL(lang, 'All', 'همه')}</span> <span class="sf-n">${dig(unfiled + folders.reduce((a, f) => a + f.n, 0))}</span></button>`]
  for (const f of folders) {
    // S41: the folder's emoji rides inline-start of the chip label (data-sf-icon feeds
    // the rename dialog's prefill — same pattern as the grid card). S161: folders
    // without an emoji carry their PASTEL DOT instead (the sf-item wrapper keeps the ⋯
    // menu; data-sf-pair feeds the folder dialog's swatch prefill).
    const pair = folderPair(f)
    parts.push(
      `<span class="sf-item" data-sf-icon="${esc(f.icon ?? '')}" data-sf-pair="${pair.fill}|${pair.ink}"><button type="button" class="sf-chip${activeFolder === f.id ? ' is-active' : ''}" data-sf="${f.id}" title="${esc(f.name)}">${f.icon ? `<span class="sf-emoji" aria-hidden="true">${esc(f.icon)}</span>` : `<span class="sf-dot" style="background:${pair.fill}" aria-hidden="true"></span>`}<span class="sf-label">${esc(f.name)}</span> <span class="sf-n">${dig(f.n)}</span></button><button type="button" class="sf-more" data-sf-menu="${f.id}" aria-label="${trL(lang, 'Folder actions', 'کارهای پوشه')}" title="${trL(lang, 'Folder actions', 'کارهای پوشه')}">${icon('more-h')}</button></span>`,
    )
  }
  if (folders.length > 0) parts.push(chip('none', trL(lang, 'No folder', 'بدون پوشه'), unfiled))
  parts.push(
    `<button type="button" class="sf-chip sf-new" data-sf-new title="${trL(lang, 'New folder', 'پوشه جدید')}" aria-label="${trL(lang, 'New folder', 'پوشه جدید')}">${icon('plus')}</button>`,
  )
  return `<div class="sf-bar" data-sf-bar role="group" aria-label="${trL(lang, 'Folders', 'پوشه‌ها')}">${parts.join('')}</div>`
}

// Folder grid view (user request 2026-09): when no folder is selected on the Ideas page,
// show folders as large cards (like a file manager). Clicking a folder filters to its ideas.
// Each card shows the folder name, idea count, and a menu button.
export function sparkFolderGrid(folders: (SparkFolderRow & { n: number })[], unfiled: number, lang: Locale): string {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  const totalIdeas = unfiled + folders.reduce((a, f) => a + f.n, 0)
  if (folders.length === 0 && totalIdeas === 0) {
    // No folders + no ideas — show the empty state with a "create folder" hint
    return sparkEmptyHtml(lang)
  }
  const cards = folders.map((f) => {
    const pair = folderPair(f)
    return `<div class="spark-folder-card" data-sf="${f.id}" data-sf-icon="${esc(f.icon ?? '')}" data-sf-pair="${pair.fill}|${pair.ink}" style="--folder-fill:${pair.fill};--folder-ink:${pair.ink}" draggable="false">
      <span class="spark-folder-bar" aria-hidden="true"></span>
      <div class="spark-folder-icon"${f.icon ? ` style="background:${pair.fill};color:${pair.ink}"` : ''}>${f.icon ? `<span class="spark-folder-emoji" role="img" aria-label="${esc(f.name)}">${esc(f.icon)}</span>` : icon('folder-plus')}</div>
      <div class="spark-folder-name" dir="auto">${esc(f.name)}</div>
      <div class="spark-folder-count">${dig(f.n)} ${trL(lang, f.n === 1 ? 'idea' : 'ideas', f.n === 1 ? 'ایده' : 'ایده')}</div>
      <button type="button" class="ghost small spark-folder-menu" data-sf-menu="${f.id}" aria-label="${trL(lang, 'Folder actions', 'کارهای پوشه')}" title="${trL(lang, 'Folder actions', 'کارهای پوشه')}">${icon('more-h')}</button>
    </div>`
  }).join('')
  const unfiledCard = unfiled > 0
    ? `<div class="spark-folder-card spark-folder-unfiled" data-sf="none">
      <div class="spark-folder-icon">${icon('folder-plus')}</div>
      <div class="spark-folder-name">${trL(lang, 'No folder', 'بدون پوشه')}</div>
      <div class="spark-folder-count">${dig(unfiled)} ${trL(lang, unfiled === 1 ? 'idea' : 'ideas', unfiled === 1 ? 'ایده' : 'ایده')}</div>
    </div>`
    : ''
  const allCard = `<div class="spark-folder-card spark-folder-all" data-sf="all">
      <div class="spark-folder-icon">${icon('list-check')}</div>
      <div class="spark-folder-name">${trL(lang, 'All ideas', 'همهٔ ایده‌ها')}</div>
      <div class="spark-folder-count">${dig(totalIdeas)} ${trL(lang, totalIdeas === 1 ? 'idea' : 'ideas', totalIdeas === 1 ? 'ایده' : 'ایده')}</div>
    </div>`
  const newBtn = `<button type="button" class="spark-folder-card spark-folder-new" data-sf-new title="${trL(lang, 'New folder', 'پوشه جدید')}">
      <div class="spark-folder-icon">${icon('plus')}</div>
      <div class="spark-folder-name">${trL(lang, 'New folder', 'پوشه جدید')}</div>
    </button>`
  return `<div class="spark-folder-grid">${allCard}${cards}${unfiledCard}${newBtn}</div>`
}

// S40 (user report: "I can't enter a folder which I made and add an idea there"):
// a deliberately opened view (folder uuid / 'none' / 'all') that matches ZERO sparks
// still owes the user a visible destination — the folder bar + this scoped empty
// state. The capture CTA keeps working because the page's #spark-folder hidden input
// still carries the selection; a capture from here files straight into the folder.
// kind: 'folder' (a named folder), 'none' (unfiled), 'all' (everything, nothing yet).
// S161 (spec #16): the folder-kind copy is the owner's VERBATIM neutral line — and
// NO "Folder: X" title (the S161 header above already speaks the name; a third
// repetition was noise — the S163 polish, folded at birth; the folderName param
// retired with it).
export function sparkFolderEmptyHtml(
  kind: 'folder' | 'none' | 'all',
  folderIcon: string | null,
  folders: (SparkFolderRow & { n: number })[],
  lang: Locale,
): string {
  const where =
    kind === 'folder'
      ? trL(lang, 'No ideas yet in this folder.', 'هنوز ایده‌ای در این پوشه نیست.')
      : kind === 'none'
        ? trL(lang, 'No unfiled ideas — everything lives in a folder.', 'ایدهٔ بدون پوشه‌ای نیست — همه در پوشه‌ها هستند.')
        : folders.length > 0
          ? trL(lang, 'No ideas yet — folders are ready and waiting.', 'هنوز ایده‌ای نیست — پوشه‌ها آماده‌اند.')
          : trL(lang, 'No ideas yet!', 'هنوز ایده‌ای نیست!')
  const iconHtml = kind === 'folder' ? (folderIcon ? `<span aria-hidden="true">${esc(folderIcon)}</span>` : icon('folder-plus')) : icon('idea')
  return `<div class="empty-state empty spark-folder-empty" data-spark-empty="${kind}">
    <span class="empty-state-icon" aria-hidden="true">${iconHtml}</span>
    <p class="empty-state-text">${where}</p>
    <div class="empty-state-actions">
      <button type="button" class="empty-state-cta btn" data-quickadd-open>${icon('idea', 'icon')} ${trL(lang, 'Capture a new idea', 'ثبت ایده جدید')}</button>
    </div>
  </div>`
}


// S29 (agenda 5 — kanban color weights): batched per-project progress for the board
// renderers. One dev-task aggregate + one hurdle aggregate across ALL visible ids (the
// same batched pattern as loadProjectSignals), then pct = manual override (0002) ?? the
// computed formula (dev tasks once they exist → hurdles). Buckets tint the kanban strip.
export async function loadProjectProgress(
  cfg: Config,
  projects: ProjectRow[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  const ids = projects.map((p) => p.id)
  if (ids.length === 0) return map
  // AP-20: chunked (project list can exceed 99 ids).
  const devRows = await queryIn<{ project_id: string; total: number; done: number }>(
    cfg.db,
    'SELECT project_id, COUNT(*) AS total, SUM(CASE WHEN status = \'done\' THEN 1 ELSE 0 END) AS done FROM dev_tasks WHERE project_id IN {{IN}} GROUP BY project_id',
    [],
    ids,
  )
  const devMap = new Map(devRows.map((r) => [r.project_id, r]))
  const hRows = await queryIn<{ project_id: string; total: number; done: number }>(
    cfg.db,
    'SELECT project_id, COUNT(*) AS total, SUM(CASE WHEN status = \'solved\' THEN 1 ELSE 0 END) AS done FROM hurdles WHERE project_id IN {{IN}} GROUP BY project_id',
    [],
    ids,
  )
  const hMap = new Map(hRows.map((r) => [r.project_id, r]))
  for (const p of projects) {
    if (p.progress_percent !== null) {
      map.set(p.id, p.progress_percent)
      continue
    }
    const dev = devMap.get(p.id)
    if (dev && dev.total > 0) {
      map.set(p.id, Math.round((dev.done / dev.total) * 100))
      continue
    }
    const h = hMap.get(p.id)
    map.set(p.id, h && h.total > 0 ? Math.round((h.done / h.total) * 100) : 0)
  }
  return map
}

// The kanban strip's bucket class — same thresholds as the timeline badges (pd-pl-pct),
// so one visual language reads across the board and the Activity tab.
export const progressBucket = (pct: number): string =>
  pct >= 100 ? 'is-done' : pct >= 75 ? 'is-high' : pct >= 50 ? 'is-mid' : pct >= 25 ? 'is-low' : 'is-zero'


// S75: the FULL stale view (GET /api/projects?stale=1 → /projects.html?stale=1) — the
// S72 dashboard nudge caps at 3 chips; its "View all" link lands here. The banner rides
// the SAME visual language as the dashboard's .dash-stale-row (amber = waiting, not an
// alarm) and states the two facts the user needs: how many, and the order (oldest first
// = what you left hanging longest). data-stale-clear is the client's exit hatch (the
// no-JS fallback is the plain /projects.html link below the list — the empty state's
// CTA and every project card link out regardless).
export function staleBannerHtml(count: number, lang: Locale): string {
  const dig = (n: number) => (lang === 'fa' ? faDigits(String(n)) : String(n))
  return `<div class="dash-stale-row pg-stale-banner" role="status">
    <span class="dash-stale-flag">${icon('clock', 'icon')} ${trL(lang, 'Untouched for 2+ weeks', 'دو هفته بدون تغییر')}</span>
    <span class="pg-stale-count">${trL(lang, '{n} projects · oldest first', '{n} پروژه · قدیمی‌ترین اول', { n: dig(count) })}</span>
    <button type="button" class="pg-stale-clear" data-stale-clear title="${esc(trL(lang, 'Leave this view — back to all projects', 'ترک این نما — بازگشت به همهٔ پروژه‌ها'))}">
      ${icon('x', 'icon')} ${trL(lang, 'Show all projects', 'همهٔ پروژه‌ها')}
    </button>
  </div>`
}

// The stale view's honest empty state — distinct from "No projects yet" (the user HAS
// projects; none are hanging). Serves job #2 ("never lose your place"): the absence of
// stale work is itself information worth saying out loud.
export function staleEmptyHtml(lang: Locale): string {
  return `<div class="empty-state empty pg-stale-empty">
    <span class="empty-state-icon" aria-hidden="true">${icon('clock')}</span>
    <p class="empty-state-title">${trL(lang, 'Nothing is hanging', 'هیچ چیزی معلق نمانده')}</p>
    <p class="empty-state-text">${trL(lang, 'Every project in motion was touched within the last two weeks. Whatever you leave hanging shows up here — and on the dashboard.', 'هر پروژهٔ در جریان طی دو هفتهٔ گذشته دست‌کاری شده. هرچه رها کنی اینجا — و روی پیشخوان — دیده می‌شود.')}</p>
    <a class="empty-state-cta btn ghost" href="/projects.html">${trL(lang, 'See all projects', 'همهٔ پروژه‌ها')}</a>
  </div>`
}
