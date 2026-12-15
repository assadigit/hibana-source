// Core — hurdle routes (Phase 4 split from routes/core.ts).
//
// Purpose: the project hurdle checklist — list (htmx fragment + JSON), the
// multi-line composer (one hurdle per non-empty line, batched in one tx),
// drag-reorder, toggle/edit PATCH, DELETE. Every query user-scoped (rule 1).
//
// Public API: registerCoreHurdles(app, cfg) — registered by core/index.ts.
import { z } from 'zod'
import { jsonBody, esc, isHtmx } from '../../lib/http'
import { getOwnedProject, icon } from '../../lib/html'
import { localeOf, trL, type Locale } from '../../lib/i18n'
import { uuid } from '../../lib/ids'
import { createHurdleSchema, hurdleReorderSchema, updateHurdleSchema } from '../../validation/schemas'
import { touchProject } from '../devboard-helpers' // S257 (BE-16): the one project-stamp helper
import { writeTombstone } from '../../services/sync/tombstones' // M16 (desktop port §8.2.1): the hard-DELETE's tombstone seam
import { idempotencyVerdict } from '../../services/sync/idempotency' // M23 (spec docs/specs/create-dedupe-409.md): the client-id guard
import { errJson, ErrorCode } from '../../lib/errors'
import { ownedProjectId } from './ownership'
import type { Config, HurdleRow, UserRow } from '../../types'

/** M23 (the create-dedupe round, spec docs/specs/create-dedupe-409.md — the S05
 *  §8.2.2 contract): the hurdles create's client-id replay arm, module-level so
 *  the handler stays under the fn-shape bar (the devTaskReplay shape, tasks.ts).
 *  'mine' (the id already landed — the transport lost the first response)
 *  answers the fresh create's own shapes: the list fragment at 200 for htmx,
 *  the JSON body + duplicate:true otherwise — never a second row, never a 500
 *  on the primary key, and no phantom project re-stamp. 'foreign' answers the
 *  ownership failure without confirming existence. 'absent' → null: the create
 *  proceeds with the client id canonical. */
async function hurdleReplayArm(
  cfg: Config,
  c: import('hono').Context,
  userId: string,
  projectId: string,
  id: string,
  renderList: (hurdles: HurdleRow[], lang: Locale) => string,
): Promise<Response | null> {
  const verdict = await idempotencyVerdict(cfg.db, 'hurdles', id, userId, 'project')
  if (verdict === 'mine') {
    if (isHtmx(c)) {
      const hurdles = await cfg.db.query<HurdleRow>('SELECT * FROM hurdles WHERE project_id = ? ORDER BY sort_order, created_at', [projectId])
      return c.html(renderList(hurdles, localeOf(c)), 200)
    }
    return c.json({ ok: true, id, ids: [id], duplicate: true }, 200)
  }
  if (verdict === 'foreign') return errJson(c, ErrorCode.id_conflict)
  return null
}

export function registerCoreHurdles(app: import('hono').Hono<{ Variables: { user: UserRow; reqId?: string } }>, cfg: Config) {
  // ---- hurdles ---------------------------------------------------------------
  const hurdlesHtml = (hurdles: HurdleRow[], lang: Locale): string =>
    hurdles
      .map(
        (h) => `<li class="hurdle ${h.status === 'solved' ? 'done' : ''}" id="hurdle-${h.id}" draggable="true" data-hurdle-id="${h.id}">
        <button class="ghost toggle" hx-patch="/api/hurdles/${h.id}" hx-vals='{"status":"${h.status === 'solved' ? 'open' : 'solved'}"}' hx-target="#hurdles" hx-swap="innerHTML" aria-label="${trL(lang, 'toggle', 'تغییر وضعیت')}">${icon(h.status === 'solved' ? 'check' : 'unchecked')}</button>
        <span class="hurdle-text">${esc(h.text)}</span>
        <button type="button" class="ghost hurdle-edit" data-hurdle-edit="${h.id}" aria-label="${trL(lang, 'Edit hurdle', 'ویرایش مانع')}" title="${trL(lang, 'Edit hurdle', 'ویرایش مانع')}">${icon('pencil')}</button>
        <button class="ghost danger" hx-delete="/api/hurdles/${h.id}" hx-target="#hurdles" hx-swap="innerHTML" aria-label="${trL(lang, 'delete', 'حذف')}">${icon('x')}</button>
      </li>`,
      )
      .join('') || `<li class="muted">${trL(lang, 'No hurdles — add the first one below.', 'هنوز هیچ مانعی نیست — اولین مورد را از پایین اضافه کن.')}</li>`
  app.get('/api/projects/:projectId/hurdles', async (c) => {
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('projectId'))
    if (!p) return errJson(c, ErrorCode.not_found)
    const hurdles = await cfg.db.query<HurdleRow>('SELECT * FROM hurdles WHERE project_id = ? ORDER BY sort_order, created_at', [p.id])
    if (isHtmx(c)) return c.html(hurdlesHtml(hurdles, localeOf(c)))
    return c.json({ hurdles })
  })

  app.post('/api/projects/:projectId/hurdles', async (c) => {
    const body = await jsonBody<{ id?: string; text: string }>(c, createHurdleSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('projectId'))
    if (!p) return errJson(c, ErrorCode.not_found)
    // The composer works like the Quick Notebook (user request): Enter (or a pasted block)
    // can carry several lines — each non-empty line becomes its own hurdle.
    const lines = body.text
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 50)
    if (!lines.length) return errJson(c, ErrorCode.invalid_input)
    // M23 (the create-dedupe round — the S05 §8.2.2 contract the schema always
    // implied, now carried): the optional client-supplied id rides ONE op → ONE
    // row → ONE id (decision D-162 in the desktop PROGRESS) — a multi-line text
    // with an id is ambiguous and answers invalid_input. The desktop's drained
    // create ops are always single-line (one queued op per line); the web UI
    // never sends ids. A landed id replays through the module-level arm below.
    if (body.id && lines.length > 1) return errJson(c, ErrorCode.invalid_input)
    if (body.id) {
      const replay = await hurdleReplayArm(cfg, c, user.id, p.id, body.id, hurdlesHtml)
      if (replay) return replay
    }
    const sort = await cfg.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM hurdles WHERE project_id = ?', [p.id])
    const now = new Date().toISOString()
    const ids: string[] = []
    let sortOrder = sort[0].n
    // P3.2 (F-M3): wrap the multi-line INSERTs + the projects.updated_at touch in ONE
    // transaction. Was up to 50 sequential round trips, not atomic — a failure mid-loop
    // left partial rows AND the UPDATE still ran. Now batched: all-or-nothing.
    // M16 (the S05 stamp law, migration 0077): every visible mutation of a
    // mirrored row moves updated_at — the create stamps the birth moment (the
    // same `now` as created_at, the 0061 backfill law's semantic).
    await cfg.db.transaction(async (tx) => {
      for (const line of lines) {
        const id = body.id ?? uuid()
        ids.push(id)
        tx.sql('INSERT INTO hurdles (id, project_id, text, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
          id, p.id, line.slice(0, 500), 'open', sortOrder++, now, now,
        ])
      }
      tx.sql('UPDATE projects SET updated_at = ? WHERE id = ?', [now, p.id])
    })
    if (isHtmx(c)) {
      // Re-render the list fragment so the htmx swap is deterministic (no HX-Retarget dance).
      const hurdles = await cfg.db.query<HurdleRow>('SELECT * FROM hurdles WHERE project_id = ? ORDER BY sort_order, created_at', [p.id])
      return c.html(hurdlesHtml(hurdles, localeOf(c)), 201)
    }
    return c.json({ ok: true, id: ids[0], ids }, 201)
  })

  // Drag-reorder within a project (spec §4.3): the owning project is already user-scoped (rule 1)
  // and every UPDATE is additionally bound to that project, so callers can only reorder their own.
  app.post('/api/projects/:projectId/hurdles/reorder', async (c) => {
    const body = await jsonBody<z.infer<typeof hurdleReorderSchema>>(c, hurdleReorderSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const p = await getOwnedProject(cfg, user.id, c.req.param('projectId'))
    if (!p) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    // M16 (the S05 stamp law): the drag-reorder is a visible mutation of every
    // moved row (the mirror's list order is the clients' rendered order) — each
    // UPDATE stamps the row it moves, inside the same tx as the project touch.
    await cfg.db.transaction(async (tx) => {
      body.ids.forEach((id, i) => {
        tx.sql('UPDATE hurdles SET sort_order = ?, updated_at = ? WHERE id = ? AND project_id = ?', [i, now, id, p.id])
      })
      tx.sql('UPDATE projects SET updated_at = ? WHERE id = ?', [now, p.id])
    })
    return c.json({ ok: true })
  })

  app.patch('/api/hurdles/:id', async (c) => {
    const body = await jsonBody<{ status?: 'open' | 'solved'; text?: string }>(c, updateHurdleSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const projectId = await ownedProjectId(cfg, user.id, 'hurdles', c.req.param('id'))
    if (!projectId) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    // M16 (the S05 stamp law): both PATCH arms move the row's updated_at — the
    // delta's "what moved since the watermark" scan keys on it.
    if (body.status) {
      await cfg.db.execute('UPDATE hurdles SET status = ?, solved_at = ?, updated_at = ? WHERE id = ?', [
        body.status, body.status === 'solved' ? now : null, now, c.req.param('id'),
      ])
      await touchProject(cfg, projectId, now) // S257 (BE-16): the one project-stamp helper
    }
    if (body.text) await cfg.db.execute('UPDATE hurdles SET text = ?, updated_at = ? WHERE id = ?', [body.text, now, c.req.param('id')])
    if (isHtmx(c)) {
      const hurdles = await cfg.db.query<HurdleRow>('SELECT * FROM hurdles WHERE project_id = ? ORDER BY sort_order, created_at', [projectId])
      return c.html(hurdlesHtml(hurdles, localeOf(c)))
    }
    return c.json({ ok: true })
  })

  app.delete('/api/hurdles/:id', async (c) => {
    const user = c.get('user')
    const owned = await cfg.db.query<{ project_id: string }>(
      'SELECT project_id FROM hurdles WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ?)',
      [c.req.param('id'), user.id],
    )
    // Phase 1 (isolation suite): a foreign/missing id is a 404 like the PATCH above —
    // the old rowcount-agnostic {ok:true} answered a no-op delete with a false 200.
    if (owned.length === 0) return errJson(c, ErrorCode.not_found)
    // M16 (desktop port §8.2.1, the dev_task precedent): the DELETE and its sync
    // tombstone ride ONE transaction — commit or roll back together. The pre-read
    // above gates the tombstone to rows that really existed (the 404 contract
    // for a missing row is unchanged — the htmx arms may re-fire).
    await cfg.db.transaction(async (tx) => {
      tx.sql('DELETE FROM hurdles WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ?)', [
        c.req.param('id'), user.id,
      ])
      writeTombstone(tx, user.id, 'hurdle', c.req.param('id'))
    })
    if (isHtmx(c)) {
      const hurdles = owned.length
        ? await cfg.db.query<HurdleRow>('SELECT * FROM hurdles WHERE project_id = ? ORDER BY sort_order, created_at', [owned[0].project_id])
        : []
      return c.html(hurdlesHtml(hurdles, localeOf(c)))
    }
    return c.json({ ok: true })
  })
}
