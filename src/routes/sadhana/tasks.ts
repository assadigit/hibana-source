// Sadhana board — task routes (Phase 4 split from routes/sadhana.ts).
//
// Purpose: the task lifecycle — create (board + focus add forms), the inline
// editor fragment, PATCH (field-diff UPDATE), complete/uncomplete (immediate
// archive; recurring tasks loop), move, manual reorder, soft-delete → 7-day
// undo window, hard delete (satellite rows in one tx), restore, and the
// recurring completion-log clear.
//
// Public API: registerSadhanaTasks(app, cfg) — registered by sadhana/index.ts.
import { z } from 'zod'
import { jsonBody } from '../../lib/http'
import { uuid } from '../../lib/ids'
import { errJson, ErrorCode } from '../../lib/errors'
import type { Context } from 'hono'
import type { Config, UserRow } from '../../types'
import { createTaskSchema, patchTaskSchema, moveSchema, reorderSchema } from '../sadhana-helpers'
import { loadAll, ownedTask } from './data'
import { ctxOf, zone, isHx, boardZoneHtml } from './render'
import { editFormHtml, focusZone } from './fragments'
import { journalWebAction } from '../userjournal'
import { writeTombstone } from '../../services/sync/tombstones' // S05 (desktop port §8.2.1)
import { idempotencyVerdict } from '../../services/sync/idempotency' // S05 (§8.2.2)

export function registerSadhanaTasks(app: import('hono').Hono<{ Variables: { user: UserRow } }>, cfg: Config) {
  app.post('/tasks', async (c) => {
    const ctx = ctxOf(c)
    const body = await jsonBody<z.infer<typeof createTaskSchema>>(c, createTaskSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    // S05 (desktop port §8.2.2): the optional client-supplied id — same user + same
    // id → 200 with the SAME body shape (the offline replay); another user's id →
    // the ownership-failure result (never confirms existence); absent id → the
    // create proceeds exactly as before (byte-identical behavior).
    if (body.id) {
      const verdict = await idempotencyVerdict(cfg.db, 'sadhana_tasks', body.id, ctx.user.id)
      if (verdict === 'mine') return c.json({ ok: true, id: body.id }, 200)
      if (verdict === 'foreign') return errJson(c, ErrorCode.id_conflict)
    }
    const id = body.id ?? uuid()
    const now = new Date().toISOString()
    const recurring = body.recurring === true
    await cfg.db.transaction(async (tx) => {
      tx.sql(
        `INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, note, fuzzy, due_date, due_time, recurring, recur_type, recur_config, recur_last, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, ctx.user.id, body.quadrant, body.title.trim(), body.emoji || '', body.note,
          body.fuzzy ?? null, body.due_date ?? null, body.due_time ?? null,
          recurring ? 1 : 0, body.recur_type ?? null, body.recur_config ?? '', recurring ? ctx.today : null,
          now, now,
        ],
      )
      for (const tg of body.tags ?? []) tx.sql('INSERT INTO sadhana_tags (task_id, tag) VALUES (?, ?)', [id, tg])
    })
    const data = await loadAll(cfg.db, ctx.user.id)
    // V10 (§12.4): the board/focus add.
    await journalWebAction(cfg, c, {
      route: 'POST /api/sadhana/tasks', kind: 'create', area: 'todo', targetType: 'todo',
      targetId: id, after: { title: body.title.trim(), quadrant: body.quadrant },
      summary: `To-do "${body.title.trim()}" added`,
    })
    if (isHx(c)) {
      // The focus view adds through the same route — keep the overlay in place with a
      // freshly rendered focus zone instead of swapping in the whole board (§5.10).
      if (body.focus === true) return c.html(focusZone(body.quadrant, data, ctx))
      return c.html(boardZoneHtml(data, ctx))
    }
    return c.json({ ok: true, id }, 201)
  })

  app.get('/tasks/:id/edit', async (c) => {
    const ctx = ctxOf(c)
    const task = await ownedTask(cfg.db, ctx.user.id, c.req.param('id'))
    if (!task) return errJson(c, ErrorCode.not_found)
    return c.html(zone(editFormHtml(task, ctx)))
  })
  app.patch('/tasks/:id', async (c) => {
    const ctx = ctxOf(c)
    const task = await ownedTask(cfg.db, ctx.user.id, c.req.param('id'))
    if (!task) return errJson(c, ErrorCode.not_found)
    const body = await jsonBody<z.infer<typeof patchTaskSchema>>(c, patchTaskSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const sets: string[] = []
    const params: unknown[] = []
    if (body.title !== undefined) { sets.push('title = ?'); params.push(body.title.trim()) }
    if (body.emoji !== undefined) { sets.push('emoji = ?'); params.push(body.emoji) }
    if (body.note !== undefined) { sets.push('note = ?'); params.push(body.note) }
    if (body.fuzzy !== undefined) { sets.push('fuzzy = ?'); params.push(body.fuzzy) }
    if (body.due_date !== undefined) {
      sets.push('due_date = ?'); params.push(body.due_date)
      if (!body.due_date && body.due_time === undefined) { sets.push('due_time = ?'); params.push(null) }
    }
    if (body.due_time !== undefined) { sets.push('due_time = ?'); params.push(body.due_time) }
    if (body.pinned !== undefined) { sets.push('pinned = ?'); params.push(body.pinned ? 1 : 0) }
    if (body.progress !== undefined) { sets.push('progress = ?'); params.push(body.progress) }
    if (body.recurring !== undefined) {
      const recurring = body.recurring === true
      sets.push('recurring = ?'); params.push(recurring ? 1 : 0)
      if (recurring) {
        sets.push('recur_type = ?'); params.push(body.recur_type ?? 'daily')
        sets.push('recur_config = ?'); params.push(body.recur_config ?? '')
        if (task.recur_last === null) { sets.push('recur_last = ?'); params.push(ctx.today) }
      } else {
        sets.push('recur_type = ?'); params.push(null)
        sets.push('recur_config = ?'); params.push('')
        sets.push('recur_last = ?'); params.push(null)
      }
    } else if (body.recur_type !== undefined) { sets.push('recur_type = ?'); params.push(body.recur_type) }
    if (sets.length) {
      sets.push('updated_at = ?')
      params.push(new Date().toISOString())
      await cfg.db.execute(`UPDATE sadhana_tasks SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, [...params, task.id, ctx.user.id])
    }
    const data = await loadAll(cfg.db, ctx.user.id)
    // V10 (§12.4): the inline editor save (the changed fields the route loaded).
    if (sets.length > 0) {
      const before: Record<string, unknown> = {}
      for (const k of ['title', 'emoji', 'note', 'due_date', 'due_time', 'pinned', 'progress', 'recurring']) {
        if ((body as Record<string, unknown>)[k] !== undefined) before[k] = (task as unknown as Record<string, unknown>)[k] ?? null
      }
      await journalWebAction(cfg, c, {
        route: 'PATCH /api/sadhana/tasks/:id', kind: 'update', area: 'todo', targetType: 'todo',
        targetId: task.id, before, summary: `To-do "${(body.title ?? task.title).trim()}" edited`,
      })
    }
    return isHx(c) ? c.html(boardZoneHtml(data, ctx)) : c.json({ ok: true })
  })

  const completeTask = async (c: Context<{ Variables: { user: UserRow } }>, id: string, done: number) => {
    const ctx = ctxOf(c)
    const task = await ownedTask(cfg.db, ctx.user.id, id)
    if (!task) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    if (done === 1) {
      // Immediate archive (user request 2026-08-29): completing a task moves it to the
      // Archive right away — no more waiting for the Monday sweep to see the change.
      // Recurring tasks still loop on the board (spec §8 Q1): completion is logged,
      // the clock restamps, and they reopen on schedule.
      await cfg.db.transaction(async (tx) => {
        if (task.recurring === 1) {
          tx.sql('UPDATE sadhana_tasks SET done = 1, updated_at = ? WHERE id = ? AND user_id = ?', [now, task.id, ctx.user.id])
          tx.sql('INSERT INTO sadhana_recur_history (id, task_id, completed_on, created_at) VALUES (?, ?, ?, ?)', [uuid(), task.id, ctx.today, now])
          tx.sql('UPDATE sadhana_tasks SET recur_last = ? WHERE id = ? AND user_id = ?', [ctx.today, task.id, ctx.user.id])
        } else {
          tx.sql('UPDATE sadhana_tasks SET done = 1, cleared_at = ?, updated_at = ? WHERE id = ? AND user_id = ?', [ctx.today, now, task.id, ctx.user.id])
        }
      })
    } else {
      // Un-completing also revives an archived task (the Archive's ↩ button lands here):
      // done=0 AND cleared_at=NULL puts it back on the board.
      await cfg.db.execute('UPDATE sadhana_tasks SET done = 0, cleared_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?', [now, task.id, ctx.user.id])
    }
    const data = await loadAll(cfg.db, ctx.user.id)
    // V10 (§12.4): complete/uncomplete — the immediate archive (recurring loop) is an
    // update of the task's own state.
    await journalWebAction(cfg, c, {
      route: done === 1 ? 'POST /api/sadhana/tasks/:id/complete' : 'POST /api/sadhana/tasks/:id/uncomplete',
      kind: 'update', area: 'todo', targetType: 'todo', targetId: task.id,
      before: { done: task.done, cleared_at: task.cleared_at }, after: { done },
      summary: `To-do "${task.title}" ${done === 1 ? 'completed' : 'reopened'}`,
    })
    return isHx(c) ? c.html(boardZoneHtml(data, ctx)) : c.json({ ok: true })
  }
  app.post('/tasks/:id/complete', async (c) => completeTask(c, c.req.param('id'), 1))
  app.post('/tasks/:id/uncomplete', async (c) => completeTask(c, c.req.param('id'), 0))

  app.post('/tasks/:id/move', async (c) => {
    const ctx = ctxOf(c)
    const task = await ownedTask(cfg.db, ctx.user.id, c.req.param('id'))
    if (!task) return errJson(c, ErrorCode.not_found)
    const body = await jsonBody<z.infer<typeof moveSchema>>(c, moveSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    await cfg.db.execute('UPDATE sadhana_tasks SET quadrant = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
      body.quadrant, new Date().toISOString(), task.id, ctx.user.id,
    ])
    const data = await loadAll(cfg.db, ctx.user.id)
    // V10 (§12.4): the quadrant move.
    await journalWebAction(cfg, c, {
      route: 'POST /api/sadhana/tasks/:id/move', kind: 'move', area: 'todo', targetType: 'todo',
      targetId: task.id, before: { quadrant: task.quadrant }, after: { quadrant: body.quadrant },
      summary: `To-do "${task.title}" moved`,
    })
    return isHx(c) ? c.html(boardZoneHtml(data, ctx)) : c.json({ ok: true })
  })

  app.post('/tasks/reorder', async (c) => {
    const ctx = ctxOf(c)
    const body = await jsonBody<z.infer<typeof reorderSchema>>(c, reorderSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    // Only the user's own OPEN, non-deleted cards in the stated quadrant get new positions;
    // stray ids are ignored (spec §6.16).
    const rows = await cfg.db.query<{ id: string }>(
      'SELECT id FROM sadhana_tasks WHERE user_id = ? AND quadrant = ? AND done = 0 AND deleted_at IS NULL',
      [ctx.user.id, body.quadrant],
    )
    const ownedIds = new Set(rows.map((r) => r.id))
    const now = new Date().toISOString()
    let position = 0
    for (const id of body.ids) {
      if (!ownedIds.has(id)) continue
      await cfg.db.execute('UPDATE sadhana_tasks SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
        position++, now, id, ctx.user.id,
      ])
    }
    const data = await loadAll(cfg.db, ctx.user.id)
    // V10 (§12.4): the manual reorder is a move of the quadrant's set.
    await journalWebAction(cfg, c, {
      route: 'POST /api/sadhana/tasks/reorder', kind: 'move', area: 'todo', targetType: 'todo',
      targetId: null, summary: `To-do list reordered (${body.ids.length} items)`,
    })
    return isHx(c) ? c.html(boardZoneHtml(data, ctx)) : c.json({ ok: true })
  })

  app.delete('/tasks/:id', async (c) => {
    const ctx = ctxOf(c)
    const task = await ownedTask(cfg.db, ctx.user.id, c.req.param('id'))
    if (!task) return errJson(c, ErrorCode.not_found)
    const now = new Date().toISOString()
    // S05 (desktop port §8.2.1): the soft delete and its sync tombstone ride ONE
    // transaction (the deleteProjectCore shape) — the tombstone mirrors the row's
    // own deleted_at stamp (the "single mechanism" for the delta client).
    await cfg.db.transaction(async (tx) => {
      tx.sql('UPDATE sadhana_tasks SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
        now, now, task.id, ctx.user.id,
      ])
      writeTombstone(tx, ctx.user.id, 'sadhana_task', task.id, now)
    })
    // V10 (§12.4): the 7-day trash path.
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/sadhana/tasks/:id', kind: 'soft_delete', area: 'todo', targetType: 'todo',
      targetId: task.id, before: { deleted_at: null }, after: { deleted_at: now },
      summary: `To-do "${task.title}" moved to trash`,
    })
    return c.json({ ok: true, id: task.id, soft: true })
  })

  // Hard delete (0039): purge the task AND its satellite rows (tags, updates journal,
  // recurrence history) in one transaction — the soft-delete trail stays for the 7-day
  // undo window; this is the explicit "erase it for real" path.
  app.delete('/tasks/:id/hard', async (c) => {
    const ctx = ctxOf(c)
    const task = await ownedTask(cfg.db, ctx.user.id, c.req.param('id'))
    if (!task) return errJson(c, ErrorCode.not_found)
    await cfg.db.transaction(async (tx) => {
      tx.sql('DELETE FROM sadhana_tags WHERE task_id = ?', [task.id])
      tx.sql('DELETE FROM sadhana_updates WHERE task_id = ?', [task.id])
      tx.sql('DELETE FROM sadhana_recur_history WHERE task_id = ?', [task.id])
      tx.sql('DELETE FROM sadhana_tasks WHERE id = ? AND user_id = ?', [task.id, ctx.user.id])
      // S05 (desktop port §8.2.1): the task's tombstone rides the SAME tx — the
      // satellites (tags, updates, recur history) ride it like S04's cascades: the
      // whole-table families reconcile from their full sets, one ledger row per task.
      writeTombstone(tx, ctx.user.id, 'sadhana_task', task.id)
    })
    // V10 (§12.4): the real erase — kind hard_delete with the full-row snapshot
    // (the RECON note; user rows are attribution-only).
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/sadhana/tasks/:id/hard', kind: 'hard_delete', area: 'todo', targetType: 'todo',
      targetId: task.id, after: { ...(task as unknown as Record<string, unknown>) },
      summary: `To-do "${task.title}" deleted forever`,
    })
    return c.json({ ok: true, id: task.id })
  })

  app.post('/tasks/:id/restore', async (c) => {
    const ctx = ctxOf(c)
    const rows = await cfg.db.query<{ id: string; title: string }>(
      'SELECT id, title FROM sadhana_tasks WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL',
      [c.req.param('id'), ctx.user.id],
    )
    if (!rows.length) return errJson(c, ErrorCode.not_found)
    await cfg.db.execute('UPDATE sadhana_tasks SET deleted_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?', [
      new Date().toISOString(), rows[0].id, ctx.user.id,
    ])
    const data = await loadAll(cfg.db, ctx.user.id)
    // V10 (§12.4): the trash restore.
    await journalWebAction(cfg, c, {
      route: 'POST /api/sadhana/tasks/:id/restore', kind: 'update', area: 'todo', targetType: 'todo',
      targetId: rows[0].id, before: { deleted_at: 'trashed' }, after: { deleted_at: null },
      summary: `To-do "${rows[0].title}" restored from trash`,
    })
    return isHx(c) ? c.html(boardZoneHtml(data, ctx)) : c.json({ ok: true })
  })

  // Clear a recurring task's completion log (0039) — resets the {n}× counter; the task
  // itself is untouched. NOTE: the deployed read out.meta?.changes, which is always
  // undefined on this Db abstraction ({changes, lastRowId}) — we report the real count.
  app.delete('/recur-history/:taskId', async (c) => {
    const ctx = ctxOf(c)
    const rows = await cfg.db.query<{ id: string; title: string }>(
      `SELECT st.id, st.title FROM sadhana_tasks st WHERE st.id = ? AND st.user_id = ?`,
      [c.req.param('taskId'), ctx.user.id],
    )
    if (!rows.length) return errJson(c, ErrorCode.not_found)
    // S05: the rows that leave are pre-read (the count doubles as the removed number —
    // the tx returns no changes); the clear + the per-row belt-and-braces tombstones
    // (sadhana_recur_history is a whole-table family, RECON §7.4) + the TASK's
    // updated_at stamp (§8.2.3/RECON §6.7 gap 7 — the counter is visible state) ride
    // ONE transaction.
    const history = await cfg.db.query<{ id: string }>('SELECT id FROM sadhana_recur_history WHERE task_id = ?', [rows[0].id])
    const now = new Date().toISOString()
    await cfg.db.transaction(async (tx) => {
      tx.sql('DELETE FROM sadhana_recur_history WHERE task_id = ?', [rows[0].id])
      for (const h of history) writeTombstone(tx, ctx.user.id, 'sadhana_recur_history', h.id)
      tx.sql('UPDATE sadhana_tasks SET updated_at = ? WHERE id = ? AND user_id = ?', [now, rows[0].id, ctx.user.id])
    })
    // V10 (§12.4): the completion-log clear (the task itself is untouched).
    await journalWebAction(cfg, c, {
      route: 'DELETE /api/sadhana/recur-history/:taskId', kind: 'update', area: 'todo', targetType: 'todo',
      targetId: rows[0].id, after: { cleared_log: history.length },
      summary: `Completion log cleared on to-do "${rows[0].title}"`,
    })
    return c.json({ ok: true, id: rows[0].id, removed: history.length })
  })
}
