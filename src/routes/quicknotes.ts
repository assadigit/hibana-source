import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { requireAuth } from '../auth/middleware'
import { esc, jsonBody, etag, isHtmx } from '../lib/http'
import { icon } from '../lib/html'
import { localeOf, trL } from '../lib/i18n'
import { uuid } from '../lib/ids'
import { todayIn } from '../services/sadhana'
import type { Config, UserRow } from '../types'

// Dashboard quick-notebook (user request): a capture widget in two modes — free typing
// ('note') or a task list ('list'). Everything routes through /api/notes; the same handlers
// serve JSON to fetch() and the re-rendered widget body to htmx (single-origin, Q1-A).
// Lists store their items as JSON in content: [{id, t, d}] with t = text, d = done (0|1).


import {
  type QuickNote,
  createNoteSchema,
  patchNoteSchema,
  addItemSchema,
  toggleItemSchema,
  reorderSchema,
  moveNoteSchema,
  archiveQuerySchema,
  parseItems,
  decodeEntities,
  attachWidget,
  attachedTitles,
  notebookHtml,
  archiveHtml,
  notebookPrefsOf,
} from './quicknotes-helpers'
import { errJson, ErrorCode } from '../lib/errors'
// Re-export for backward compat (dashboard.ts, projects/helpers.ts, ics-export.ts import these)
export { notebookHtml, archiveHtml, attachedTitles, notebookPrefsOf, type QuickNote, type NoteColor, type TaskItem } from './quicknotes-helpers'
import { createStickyCore, patchStickyCore, deleteStickyCore, restoreStickyCore } from './quicknotes-cores'
import { journalWebAction } from './userjournal'

export function quickNotesRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  const activeNotes = async (userId: string): Promise<QuickNote[]> =>
    cfg.db.query<QuickNote>(
      // P1.2 (F-M8): newest note at the TOP. sort_order DESC so the highest value renders
      // first. New notes are created with sort_order = COUNT(*) (the current highest), so a
      // freshly-created note lands at the top automatically. The drag-reorder below writes
      // sort_order by reversed visual index so DESC stays consistent after a manual drag.
      // P5.2 (F-M2): LIMIT 100 — the notebook widget re-renders all notes on every mutation
      // (create/patch/delete/reorder). Without a cap, the re-render grows unbounded as the
      // notebook accumulates. 100 is ample for a solo owner; the full notebook lives at
      // /whiteboard.html for the complete list. The incremental-swap optimization (return
      // only the affected card on create/patch instead of the full list) is deferred — the
      // full re-render of ≤100 notes is < 50ms, not user-perceived at solo-owner scale.
      'SELECT * FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order DESC, updated_at DESC LIMIT 100',
      [userId],
    )

  const owned = async (userId: string, id: string): Promise<QuickNote | null> => {
    const rows = await cfg.db.query<QuickNote>('SELECT * FROM quick_notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [id, userId])
    return rows.length ? rows[0] : null
  }

  type Ctx = Context<{ Variables: { user: UserRow } }>
  // 0040/dashboard: the `dashboard` flag is echoed back via ?dashboard=1 so every htmx
  // re-render (create/patch/toggle/delete/reorder) preserves the collapsed-controls
  // dashboard widget layout. Same pattern as the existing ?mode= for composer mode.
  // S65: every re-render also carries the true note count so the "Show all N notes"
  // affordance survives mutations (create/delete change N — the link must track it).
  const countNotes = async (userId: string): Promise<number> =>
    (await cfg.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL', [userId]))[0]?.n ?? 0
  // WEB-3 (the Link Dump): the widget re-render carries the dump's rows + the
  // visibility pref so every htmx swap keeps the section alive (the same data the
  // dashboard's own render passes). The S57 belt: a DB without 0082 answers empty +
  // visible (the section renders empty, never a 500 on the widget).
  const linkDumpData = async (user: UserRow): Promise<{ links: { id: string; url: string; domain: string; note?: string | null; created_at: string }[]; visible: 0 | 1 }> => {
    const links = await cfg.db
      .query<{ id: string; url: string; domain: string; note: string | null; created_at: string }>(
        'SELECT id, url, domain, note, created_at FROM link_dumps WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 20',
        [user.id],
      )
      .catch(() => [] as { id: string; url: string; domain: string; note: string | null; created_at: string }[])
    return { links, visible: user.link_dump_visible === 0 ? 0 : 1 }
  }
  const widget = async (c: Ctx, notes: QuickNote[], composerMode?: 'note' | 'list', status?: ContentfulStatusCode) => {
    const u = c.get('user')
    return c.html(notebookHtml(notes, localeOf(c), composerMode, await attachedTitles(cfg.db, u.id, notes), c.req.query('dashboard') === '1', await countNotes(u.id), await linkDumpData(u),
      // WEB-6/WEB-8: the widget re-render keeps the unified settings' prefs alive
      // (the same bundle the dashboard's own render passes — every htmx swap
      // preserves the modules' visibility, the sticky default color, the writing
      // font + the sticky text size).
      notebookPrefsOf(u)), status)
  }
  // The composer keeps its Note/List mode across htmx swaps — the client echoes the current
  // mode back as ?mode= so a refresh after an action doesn't silently flip it to Note.
  const composerMode = (c: Ctx): 'note' | 'list' | undefined => {
    const m = c.req.query('mode')
    return m === 'list' ? 'list' : m === 'note' ? 'note' : undefined
  }
  const json = (c: Ctx, body: unknown, status?: ContentfulStatusCode) => c.json(body, status)

  // (Rule 1's ownership guard for note attach now lives in quicknotes-cores.ts —
  // ownProject — shared with the MCP sticky tools; the widget handlers ride it.)

  // List the notebook (JSON for API consumers, widget html for htmx).
  app.get('/', async (c) => {
    const user = c.get('user')
    const notes = await activeNotes(user.id)
    // S65: the widget's "Show all N notes" affordance needs the true total — the notes
    // list is capped (100 here, 20 on the dashboard render); without the count the link
    // can't say how much is hiding beyond the cap. One indexed COUNT, same filter.
    const total = await countNotes(user.id)
    return await etag(c, isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { notes, total }))
  })

  // S65: the ARCHIVE — every quick note ever captured, paginated, optionally anchored.
  // HTML fragment (htmx-style) consumed by the dashboard's archive dialog: light rows
  // carrying hidden full markdown renders (the note-reader modal opens without another
  // fetch). `anchor=<uuid>` centers the page on a specific note — the S64 beyond-cap
  // palette jump now lands HERE instead of a dead-end toast. Rule 10: Zod on the query.
  app.get('/archive', async (c) => {
    const q = archiveQuerySchema.safeParse(c.req.query())
    if (!q.success) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const { offset: limit_, limit } = q.data
    const userId = user.id
    const total = await countNotes(userId)
    let offset = limit_
    let anchoredId: string | undefined
    let land: string | undefined
    // S66 jump-to-date: `before` resolves to an anchor id — the newest note at-or-before
    // the timestamp — and reuses the centered-window logic below. Position in the archive
    // follows sort_order first, so a manual sticky-view reorder can make the landing
    // approximate; default (creation-order) state lands exactly on the date. No note that
    // old → fall back to the OLDEST note and say so (data-land="before-fallback" → the
    // client toasts). An explicit `anchor` (the palette deep link) wins over `before`.
    if (q.data.anchor) {
      // Window functions are fine on both node:sqlite (3.4x) and D1. Position p (0 =
      // newest) → page starting max(0, p - half) so the anchor lands mid-list, with
      // context above and below. A deleted/foreign anchor falls back to offset 0.
      const pos = await cfg.db.query<{ pos: number }>(
        `SELECT pos FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY sort_order DESC, updated_at DESC) AS pos FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL) WHERE id = ?`,
        [userId, q.data.anchor],
      )
      if (pos.length) {
        anchoredId = q.data.anchor
        offset = Math.max(0, pos[0].pos - Math.floor(limit / 2))
      } else {
        offset = 0
      }
    } else if (q.data.before) {
      const ts = new Date(q.data.before)
      if (Number.isNaN(ts.getTime()) || ts.getFullYear() < 2000 || ts.getFullYear() > 2100) {
        return errJson(c, ErrorCode.invalid_input)
      }
      const at = ts.toISOString()
      let hit = await cfg.db.query<{ id: string }>(
        'SELECT id FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL AND updated_at <= ? ORDER BY sort_order DESC, updated_at DESC LIMIT 1',
        [userId, at],
      )
      if (!hit.length) {
        hit = await cfg.db.query<{ id: string }>(
          'SELECT id FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, updated_at ASC LIMIT 1',
          [userId],
        )
        land = 'before-fallback'
      } else {
        land = 'before'
      }
      if (hit.length) {
        anchoredId = hit[0].id
        const pos = await cfg.db.query<{ pos: number }>(
          `SELECT pos FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY sort_order DESC, updated_at DESC) AS pos FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL) WHERE id = ?`,
          [userId, anchoredId],
        )
        offset = pos.length ? Math.max(0, pos[0].pos - Math.floor(limit / 2)) : 0
      }
    }
    const notes = await cfg.db.query<QuickNote>(
      'SELECT * FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order DESC, updated_at DESC LIMIT ? OFFSET ?',
      [userId, limit, offset],
    )
    const titles = await attachedTitles(cfg.db, userId, notes)
    return c.html(archiveHtml(notes, localeOf(c), titles, total, offset, limit, anchoredId, land))
  })

  // Create a note or a list (accepts an optional client id, like the quick-add flow).
  // v2 Phase 2: the DB write rides the shared core (quicknotes-cores.ts) so the MCP
  // sticky tools and this widget write through ONE data path — identical SQL/stamps.
  app.post('/', async (c) => {
    const body = await jsonBody<z.infer<typeof createNoteSchema>>(c, createNoteSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const out = await createStickyCore(cfg, user.id, {
      id: body.id, kind: body.kind, title: body.title, content: body.content,
      projectId: body.project_id, color: body.color, noteDate: body.note_date, sticky: body.sticky,
    })
    // Rule 10 + user request: an empty note/list must never be created — the client shows
    // “Write a note first” and the API agrees (defense for any direct caller).
    // S05 (§8.2.2): the foreign-id verdict answers 409 id_conflict (the ownership-
    // failure result — never confirms existence); a same-user replay answers 200
    // with the SAME {ok,id} body (the core answers {ok:true,id} for both — the
    // duplicate flag here is the ONLY difference from a fresh create's 201).
    if (!out.ok) {
      if (out.reason === 'id_conflict') return errJson(c, ErrorCode.id_conflict)
      return errJson(c, out.reason === 'project' ? ErrorCode.project_not_found : ErrorCode.invalid_input)
    }
    const replayed = !!out.duplicate
    // V10 (§12.4): the capture (note or list mode) — the composer's own text names it.
    const snippet = (body.title || body.content || '').split(/\r?\n+/)[0].trim().slice(0, 60)
    if (!replayed) {
      await journalWebAction(cfg, c, {
        route: 'POST /api/notes', kind: 'create', area: 'sticky', targetType: 'sticky',
        targetId: out.id, projectId: body.project_id ?? null,
        after: { kind: body.kind, title: snippet },
        summary: body.kind === 'list'
          ? `Sticky list captured: "${snippet}"`
          : `Sticky note captured: "${snippet}"`,
      })
    }
    const notes = await activeNotes(user.id)
    // Keep the composer in the mode that just created the note (list flow stays on List).
    // S05 (§8.2.2): a replay answers 200 (the fresh create's 201) — same body shape.
    return isHtmx(c) ? await widget(c, notes, body.kind, replayed ? 200 : 201) : json(c, { ok: true, id: out.id }, replayed ? 200 : 201)
  })

  // Edit the title or the raw content of a note/list — or attach/detach it to a project.
  // v2 Phase 2: rides the shared patchStickyCore (same validation order, same caps).
  app.patch('/:id', async (c) => {
    const body = await jsonBody<z.infer<typeof patchNoteSchema>>(c, patchNoteSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const out = await patchStickyCore(cfg, user.id, c.req.param('id'), {
      title: body.title, content: body.content, projectId: body.project_id, color: body.color,
      noteDate: body.note_date, sticky: body.sticky, done: body.done,
    })
    if (!out.ok) return errJson(c, out.reason === 'project' ? ErrorCode.project_not_found : ErrorCode.not_found)
    // V10 (§12.4): the edit/attach/detach (the title names it when the body sent one).
    await journalWebAction(cfg, c, {
      route: 'PATCH /api/notes/:id', kind: 'update', area: 'sticky', targetType: 'sticky',
      targetId: c.req.param('id'), projectId: body.project_id ?? null,
      summary: body.title !== undefined ? `Sticky note "${body.title.split(/\r?\n+/)[0].trim().slice(0, 60)}" edited` : 'Sticky note edited',
    })
    const notes = await activeNotes(user.id)
    return isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { ok: true })
  })

  // Attach-picker fragment (htmx): the user's live projects as one-tap attach buttons.
  // M34 (the 0040 close, D-178): the picker is FACE-AWARE — a request that arrives
  // flagged (?dashboard=1 — the compact card's own trigger carries it) renders its
  // option buttons' hx-patch and the cancel's hx-get with the flag echoed (plus a
  // mode echo when the request carries one), so the attach PATCH + the cancel GET
  // re-render the COMPACT widget (the two-faces law; PARITY row 13's declined arm,
  // closed). An unflagged render keeps the historical unflagged URLs byte-for-byte.
  app.get('/attach-picker', async (c) => {
    const user = c.get('user')
    const n = await owned(user.id, c.req.query('note_id') ?? '')
    if (!n) return errJson(c, ErrorCode.not_found)
    const projects = await cfg.db.query<{ id: string; title: string }>(
      'SELECT id, title FROM projects WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 40',
      [user.id],
    )
    const t = (en: string, fa: string) => trL(localeOf(c), en, fa)
    const echoParts: string[] = []
    if (c.req.query('dashboard') === '1') echoParts.push('dashboard=1')
    const m = c.req.query('mode')
    if (m === 'list' || m === 'note') echoParts.push(`mode=${m}`)
    // two echo forms: the option buttons' hx-patch base carries no query (a leading ?),
    // the cancel's hx-get already carries ?note_id= (an & join)
    const echo = echoParts.length ? '?' + echoParts.join('&') : ''
    const echoAmp = echoParts.length ? '&' + echoParts.join('&') : ''
    if (projects.length === 0) {
      return c.html(`<p class="muted small">${t('No projects to attach to yet — create one first.', 'هنوز پروژه‌ای برای اتصال نیست — اول یکی بساز.')}</p>`)
    }
    return c.html(`<div class="attach-picker">
      <div class="row spread"><strong class="small">${t('Attach to…', 'اتصال به…')}</strong>
        <button class="ghost" hx-get="/api/notes/attach?note_id=${n.id}${echoAmp}" hx-target="#attach-${n.id}" hx-swap="innerHTML" aria-label="${t('Cancel', 'انصراف')}">${icon('x')}</button></div>
      <div class="attach-options">
        ${projects
          .map(
            (p) => `<button type="button" class="attach-option" hx-patch="/api/notes/${n.id}${echo}" hx-vals='{"project_id":"${p.id}"}' hx-target="#notebook" hx-swap="morph">${esc(p.title)}</button>`,
          )
          .join('')}
      </div>
    </div>`)
  })

  // The attach widget fragment alone (button or chip) — used to cancel out of the picker.
  // M34 (the 0040 close): the fragment is face-aware — a flagged cancel (?dashboard=1)
  // renders the chip's own detach with the flag echoed, so the compact face's cancel
  // path never strands an unflagged detach (the two-faces law, closed end to end).
  app.get('/attach', async (c) => {
    const user = c.get('user')
    const n = await owned(user.id, c.req.query('note_id') ?? '')
    if (!n) return errJson(c, ErrorCode.not_found)
    const titles = await attachedTitles(cfg.db, user.id, [n])
    return c.html(attachWidget(n, titles, localeOf(c), c.req.query('dashboard') === '1'))
  })

  // Add a task to a list (works on the owning note's content JSON).
  app.post('/list/:id', async (c) => {
    const body = await jsonBody<z.infer<typeof addItemSchema>>(c, addItemSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const n = await owned(user.id, c.req.param('id'))
    if (!n || n.kind !== 'list') return errJson(c, ErrorCode.not_found)
    const items = parseItems(n.content)
    // The client drafts several lines (Enter per line) and commits them at once — the append
    // splits newline-joined text just like the create path, one item per line.
    for (const line of body.text.split(/\r?\n+/)) {
      const t = line.trim()
      if (t) items.push({ id: uuid(), t: t.slice(0, 300), d: 0 })
    }
    const now = new Date().toISOString()
    await cfg.db.execute('UPDATE quick_notes SET content = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(items), now, n.id, user.id,
    ])
    // V10 (§12.4): the list item add.
    await journalWebAction(cfg, c, {
      route: 'POST /api/notes/list/:id', kind: 'create', area: 'sticky', targetType: 'sticky',
      targetId: n.id, projectId: n.project_id,
      summary: n.title ? `Item added to sticky list "${n.title}"` : 'Item added to a sticky list',
    })
    const notes = await activeNotes(user.id)
    return isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { ok: true })
  })

  // Toggle a task done/undone (item id lives in the note's content JSON).
  app.patch('/list/:itemId', async (c) => {
    const body = await jsonBody<z.infer<typeof toggleItemSchema>>(c, toggleItemSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const rows = await cfg.db.query<{ id: string; content: string }>(
      `SELECT id, content FROM quick_notes WHERE user_id = ? AND kind = 'list' AND deleted_at IS NULL`,
      [user.id],
    )
    const note = rows.find((r) => parseItems(r.content).some((it) => it.id === c.req.param('itemId')))
    if (!note) return errJson(c, ErrorCode.not_found)
    const items = parseItems(note.content).map((it) => (it.id === c.req.param('itemId') ? { ...it, d: body.done } : it))
    const now = new Date().toISOString()
    await cfg.db.execute('UPDATE quick_notes SET content = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(items), now, note.id, user.id,
    ])
    // V10 (§12.4): the item toggle (the parsed item text names it — already loaded).
    const toggled = parseItems(note.content).find((it) => it.id === c.req.param('itemId'))
    await journalWebAction(cfg, c, {
      route: 'PATCH /api/notes/list/:itemId', kind: 'update', area: 'sticky', targetType: 'sticky',
      targetId: note.id, after: { item: toggled?.t, done: body.done },
      summary: `Sticky list item ${body.done ? 'checked off' : 'unchecked'}: "${(toggled?.t ?? '').slice(0, 60)}"`,
    })
    const notes = await activeNotes(user.id)
    return isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { ok: true })
  })

  // Remove a task from a list.
  app.delete('/list/:itemId', async (c) => {
    const user = c.get('user')
    const rows = await cfg.db.query<{ id: string; content: string }>(
      `SELECT id, content FROM quick_notes WHERE user_id = ? AND kind = 'list' AND deleted_at IS NULL`,
      [user.id],
    )
    const note = rows.find((r) => parseItems(r.content).some((it) => it.id === c.req.param('itemId')))
    if (!note) return errJson(c, ErrorCode.not_found)
    const items = parseItems(note.content).filter((it) => it.id !== c.req.param('itemId'))
    const removed = parseItems(note.content).find((it) => it.id === c.req.param('itemId'))
    const now = new Date().toISOString()
    await cfg.db.execute('UPDATE quick_notes SET content = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(items), now, note.id, user.id,
    ])
    // V10 (§12.4): the item removal (the parsed item text names it — already loaded).
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/notes/list/:itemId', kind: 'update', area: 'sticky', targetType: 'sticky',
      targetId: note.id, before: { item: removed?.t },
      summary: `Item removed from a sticky list: "${(removed?.t ?? '').slice(0, 60)}"`,
    })
    const notes = await activeNotes(user.id)
    return isHtmx(c) ? await widget(c, notes) : json(c, { ok: true })
  })

  // Soft-delete the whole note — undo-toast stays honest for 7 days (Q2), then purged.
  // The client (app.js) handles the toast + undo; this endpoint (and the MCP path) ride
  // the shared deleteStickyCore.
  app.delete('/:id', async (c) => {
    const user = c.get('user')
    const ok = await deleteStickyCore(cfg, user.id, c.req.param('id'))
    if (!ok) return errJson(c, ErrorCode.not_found)
    // V10 (§12.4): the 7-day trash path (the core answers boolean only — the row
    // is not re-loaded for the summary; best-effort cheap per T7).
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/notes/:id', kind: 'soft_delete', area: 'sticky', targetType: 'sticky',
      targetId: c.req.param('id'), summary: 'Sticky note deleted',
    })
    return c.json({ ok: true, id: c.req.param('id'), soft: true })
  })

  // S179 (advisor block 9 — "Move to…"): a dashboard sticky's MOVE. Idea → a new
  // spark project carrying the note's content (title = first line); To-do → a new
  // task in the first quadrant (title = first line). Both paths then SOFT-DELETE
  // the note (the capture leaves the notebook — it found its home) and return the
  // fresh widget. "Project note" is NOT here: it rides the existing attach flow
  // (the picker's hx-patch links the note to a project — the note STAYS, linked).
  app.post('/:id/move', async (c) => {
    const body = await jsonBody<z.infer<typeof moveNoteSchema>>(c, moveNoteSchema)
    if (!body || (body.target !== 'idea' && body.target !== 'todo')) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const n = await owned(user.id, c.req.param('id'))
    if (!n) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    // The destination title: the note's TITLE if it has one, else the first line of
    // its content (lists: the stored title) — capped like the surfaces' own inputs.
    const rawText = (n.kind === 'list' ? n.title : n.title || decodeEntities(n.content)).trim()
    const firstLine = (rawText.split(/\r?\n+/)[0] || '').trim()
    if (body.target === 'idea') {
      const pos = (await cfg.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM projects WHERE user_id = ? AND deleted_at IS NULL', [user.id]))[0]?.n ?? 0
      await cfg.db.execute(
        'INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, reminders_enabled, client_name, due_date, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [uuid(), user.id, firstLine.slice(0, 120) || 'Idea', n.kind === 'note' ? n.content.slice(0, 2000) : '', 'personal', 'spark', pos, '', 0, null, null, null, now, now],
      )
    } else {
      await cfg.db.execute(
        'INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, recur_last, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [uuid(), user.id, 1, firstLine.slice(0, 255) || 'Task', '', todayIn(user.timezone), now, now],
      )
    }
    // S05 (desktop port §8.2.1): the move's soft-delete arm rides the shared
    // deleteStickyCore — the same tx + quick_note tombstone the DELETE route
    // writes (the row leaves quick_notes; the single mechanism covers moves too).
    await deleteStickyCore(cfg, user.id, n.id)
    const notes = await activeNotes(user.id)
    // V10 (§12.4): the capture found its home — the sticky leaves the notebook
    // as a spark or a to-do (kind move per the §12.4 inventory).
    await journalWebAction(cfg, c, {
      route: 'POST /api/notes/:id/move', kind: 'move', area: 'sticky', targetType: 'sticky',
      targetId: n.id, projectId: n.project_id,
      after: { went_to: body.target },
      summary: `Sticky note moved to ${body.target === 'idea' ? 'Ideas' : 'the to-do list'}`,
    })
    return isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { ok: true, id: n.id, target: body.target })
  })

  // Undo delete (restores within the 7-day window) — shared restoreStickyCore.
  app.post('/:id/restore', async (c) => {
    const user = c.get('user')
    const ok = await restoreStickyCore(cfg, user.id, c.req.param('id'))
    if (!ok) return errJson(c, ErrorCode.not_found)
    // V10 (§12.4): the trash restore.
    await journalWebAction(cfg, c, {
      route: 'POST /api/notes/:id/restore', kind: 'update', area: 'sticky', targetType: 'sticky',
      targetId: c.req.param('id'), after: { deleted_at: null }, summary: 'Sticky note restored',
    })
    const notes = await activeNotes(user.id)
    return isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { ok: true })
  })

  // Sticky-note view reorder (2026-08-25): the client ships the full order; stray ids are
  // ignored (rule 1 + ownership), each owned id gets its position as sort_order.
  app.post('/reorder', async (c) => {
    const body = await jsonBody<z.infer<typeof reorderSchema>>(c, reorderSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const rows = await cfg.db.query<{ id: string }>(
      'SELECT id FROM quick_notes WHERE user_id = ? AND deleted_at IS NULL',
      [user.id],
    )
    const ownedIds = new Set(rows.map((r) => r.id))
    const now = new Date().toISOString()
    // P1.2 (F-M8): the client ships ids in visual order (top -> bottom). Under DESC the
    // visual-TOP must get the HIGHEST sort_order, so we reverse: the bottom item gets i=0
    // (lowest), the top item gets i=N-1 (highest) -> renders first under ORDER BY ... DESC.
    let i = 0
    for (const id of [...body.ids].reverse()) {
      if (!ownedIds.has(id)) continue
      await cfg.db.execute('UPDATE quick_notes SET sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
        i++, now, id, user.id,
      ])
    }
    const notes = await activeNotes(user.id)
    // V10 (§12.4): the sticky-view reorder is a move of the whole set.
    await journalWebAction(cfg, c, {
      route: 'POST /api/notes/reorder', kind: 'move', area: 'sticky', targetType: 'sticky',
      targetId: null, summary: `Sticky notes reordered (${body.ids.length} items)`,
    })
    return isHtmx(c) ? await widget(c, notes, composerMode(c)) : json(c, { ok: true })
  })

  return app
}