import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth } from '../auth/middleware'
import { esc, etag, jsonBody, isHtmx } from '../lib/http'
import { icon } from '../lib/html'
import { trFor } from '../lib/i18n'
import { uuid } from '../lib/ids'
import { refreshTagUsage, syncTaskSearchTagsBatch } from './devboard-helpers'
import { writeTombstone } from '../services/sync/tombstones' // S04 (desktop port §8.2.1)
import { createTagSchema, hexColorSchema } from '../validation/schemas'
import type { Config, TagRow, UserRow } from '../types'
import { errJson, ErrorCode } from '../lib/errors'

// Tags — the ONE home for /api/tags (S43 consolidation).
//
// History: this file used to be shadowed by devboard.ts's S30-batch-4 label-manager
// routes (app.route('/', devboardRoutes) registers BEFORE app.route('/api/tags',
// tagsRoutes) and Hono keeps the first match) — so settings.html's
// hx-get="/api/tags" (expects CHIP HTML when HX-Request is set) received devboard's
// JSON instead. The raw JSON string — an unbreakable 497px token — was dumped into
// #taglist, overflowing the settings page sideways on phones (the S43 mobile audit's
// "container out of box" on settings: doc h-scroll +107, the whole layout zoomed to
// fit). The devboard duplicates are deleted; this file now carries the FULL
// label-manager semantics (rename-collision-merge, search_tags FTS rewrite,
// delete with force-cascade for used tags) plus the HX branches the settings
// page needs.

const tagUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  color: hexColorSchema.optional(),
})

/** S05 (desktop port §8.2.3, RECON §6.7 gap 11): the merge/force-delete flows
 *  rewrite the visible labels of every task that carried the source tag — stamp
 *  those tasks' updated_at (owner-scoped; chunked under the D1 param cap). A
 *  no-op (no affected tasks) writes nothing. */
async function stampAffectedTasks(cfg: import('../types').Config, userId: string, taskIds: string[]): Promise<void> {
  if (!taskIds.length) return
  const now = new Date().toISOString()
  for (let i = 0; i < taskIds.length; i += 97) {
    const part = taskIds.slice(i, i + 97)
    const marks = part.map(() => '?').join(',')
    await cfg.db.execute(
      `UPDATE dev_tasks SET updated_at = ? WHERE id IN (${marks}) AND project_id IN (SELECT id FROM projects WHERE user_id = ?)`,
      [now, ...part, userId],
    )
  }
}
const tagMergeSchema = z.object({ into: z.string().max(64) })

export function tagsRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  // The chip row the settings page swaps into #taglist (hx-swap="innerHTML"). Every
  // chip carries the delete affordance — a USED one rides hx-confirm (the count is
  // baked into the message server-side) and sends ?force=1 so the endpoint cascades
  // the unlink; an unused one deletes outright, exactly as before.
  const chipsHtml = (tags: TagRow[], t: (en: string, fa: string) => string) =>
    tags
      .map((tag) => {
        const used = (tag.usage_count ?? 0) > 0
        const deleteBtn = used
          ? ` <button class="ghost danger" hx-confirm="${esc(
              t(
                `Delete "${tag.name}"? It is used by ${tag.usage_count} tasks — it will be removed from those tasks.`,
                `«${tag.name}» حذف شود؟ در ${tag.usage_count} کار استفاده شده و از همان کارها هم حذف خواهد شد.`,
              ),
            )}" hx-delete="/api/tags/${tag.id}?force=1" hx-target="#taglist" hx-swap="innerHTML">${icon('x')}</button>`
          : ` <button class="ghost danger" hx-delete="/api/tags/${tag.id}" hx-target="#taglist" hx-swap="innerHTML">${icon('x')}</button>`
        return `<span class="chip" style="background:${tag.color}33"><span style="color:${tag.color}">●</span> ${esc(tag.name)} · ${tag.usage_count}${deleteBtn}</span>`
      })
      .join('') +
      `<div class="muted small">${t(
        'Rename/merge for tags lives on the board (Labels). Deleting a used label also removes it from its tasks.',
        'تغییر نام و ادغام برچسب‌ها در برد (برچسب‌ها) انجام می‌شود. حذف برچسبِ در حال استفاده، آن را از کارهایش هم حذف می‌کند.',
      )}</div>`

  app.get('/', async (c) => {
    const user = c.get('user')
    const t = trFor(c)
    const tags = await cfg.db.query<TagRow>(
      'SELECT t.* FROM tags t WHERE t.user_id = ? ORDER BY t.usage_count DESC, t.name',
      [user.id],
    )
    if (isHtmx(c)) {
      const res = c.html(chipsHtml(tags, t))
      // The SAME url serves JSON (fetch clients) and HTML (htmx) — the browser HTTP
      // cache must never cross-serve them (the S43 bug class this route closed).
      res.headers.set('Vary', 'HX-Request')
      return await etag(c, res)
    }
    return await etag(c, c.json({ tags }))
  })

  app.post('/', async (c) => {
    const body = await jsonBody<z.infer<typeof createTagSchema>>(c, createTagSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const id = uuid()
    try {
      await cfg.db.execute('INSERT INTO tags (id, user_id, name, color, usage_count, created_at) VALUES (?, ?, ?, ?, 0, ?)', [
        id, user.id, body.name.trim(), body.color ?? '#f6d365', new Date().toISOString(),
      ])
    } catch {
      return errJson(c, ErrorCode.duplicate_tag)
    }
    return c.json({ ok: true, id }, 201)
  })

  app.patch('/:id', async (c) => {
    const body = await jsonBody<z.infer<typeof tagUpdateSchema>>(c, tagUpdateSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const tag = await cfg.db.query<{ id: string; name: string }>('SELECT id, name FROM tags WHERE id = ? AND user_id = ?', [c.req.param('id'), user.id])
    if (!tag.length) return errJson(c, ErrorCode.not_found)
    const tagRow = tag[0]

    // RENAME with collision = MERGE (the manager's rename doubles as a merge when the
    // target name already exists): "Refactor" → "Tech-Debt" moves every link onto the
    // existing Tech-Debt tag and deletes Refactor. Exact + NOCASE collisions only.
    if (body.name !== undefined && body.name !== tagRow.name) {
      const clash = await cfg.db.query<{ id: string }>('SELECT id FROM tags WHERE user_id = ? AND name = ? COLLATE NOCASE AND id != ?', [user.id, body.name, tagRow.id])
      if (clash.length) {
        const target = clash[0].id
        // The link snapshot for the FTS rewrite reads BEFORE any write (the Db
        // transaction convention — reads stay outside the write batch).
        const affected = await cfg.db.query<{ task_id: string }>('SELECT task_id FROM dev_task_tags WHERE tag_id = ?', [tagRow.id])
        // S04 (desktop port §8.2.1): the whole merge — link retargets, source-row
        // deletes, and the source tag's sync tombstone — rides ONE transaction:
        // commit or roll back together. (dev-task links: INSERT OR IGNORE — a task
        // linked to both keeps ONE row, the PK; then the source rows go.)
        await cfg.db.transaction(async (tx) => {
          tx.sql(
            `INSERT OR IGNORE INTO dev_task_tags (task_id, tag_id) SELECT task_id, ? FROM dev_task_tags WHERE tag_id = ?`,
            [target, tagRow.id],
          )
          tx.sql(
            `INSERT OR IGNORE INTO project_tags (project_id, tag_id) SELECT project_id, ? FROM project_tags WHERE tag_id = ?`,
            [target, tagRow.id],
          )
          tx.sql('DELETE FROM dev_task_tags WHERE tag_id = ?', [tagRow.id])
          tx.sql('DELETE FROM project_tags WHERE tag_id = ?', [tagRow.id])
          tx.sql('DELETE FROM tags WHERE id = ?', [tagRow.id])
          writeTombstone(tx, user.id, 'tag', tagRow.id)
        })
        // rewrite search_tags for every task that carried the old tag
        await syncTaskSearchTagsBatch(cfg, affected.map((row) => row.task_id))
        // S05 (desktop port §8.2.3, RECON §6.7 gap 11): the merged-away label is
        // visible state of every task that carried it — stamp them (the search_tags
        // rewrite + the stamp are the delta's signal; chunked under the D1 cap).
        await stampAffectedTasks(cfg, user.id, affected.map((row) => row.task_id))
        await refreshTagUsage(cfg, [tagRow.id, target])
        return c.json({ ok: true, merged_into: target })
      }
      await cfg.db.execute('UPDATE tags SET name = ? WHERE id = ?', [body.name, tagRow.id])
    }
    if (body.color !== undefined) {
      await cfg.db.execute('UPDATE tags SET color = ? WHERE id = ?', [body.color, tagRow.id])
    }
    // a plain rename/color change rewrites every affected task's FTS text
    if (body.name !== undefined) {
      const affected = await cfg.db.query<{ task_id: string }>('SELECT task_id FROM dev_task_tags WHERE tag_id = ?', [tagRow.id])
      // S200 (PERF-12): batched — see syncTaskSearchTagsBatch.
      await syncTaskSearchTagsBatch(cfg, affected.map((row) => row.task_id))
    }
    return c.json({ ok: true })
  })

  // Explicit merge: { into: targetTagId } — moves every link, deletes the source.
  app.post('/:id/merge', async (c) => {
    const body = await jsonBody<z.infer<typeof tagMergeSchema>>(c, tagMergeSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const src = await cfg.db.query<{ id: string }>('SELECT id FROM tags WHERE id = ? AND user_id = ?', [c.req.param('id'), user.id])
    const dst = await cfg.db.query<{ id: string }>('SELECT id FROM tags WHERE id = ? AND user_id = ?', [body.into, user.id])
    if (!src.length || !dst.length || src[0].id === dst[0].id) return errJson(c, ErrorCode.not_found)
    const srcId = src[0].id
    const dstId = dst[0].id
    const affected = await cfg.db.query<{ task_id: string }>('SELECT task_id FROM dev_task_tags WHERE tag_id = ?', [srcId])
    // S04 (desktop port §8.2.1): the whole merge in ONE transaction with the source
    // tag's sync tombstone — the rename-collision twin above, same shape.
    await cfg.db.transaction(async (tx) => {
      tx.sql('INSERT OR IGNORE INTO dev_task_tags (task_id, tag_id) SELECT task_id, ? FROM dev_task_tags WHERE tag_id = ?', [dstId, srcId])
      tx.sql('INSERT OR IGNORE INTO project_tags (project_id, tag_id) SELECT project_id, ? FROM project_tags WHERE tag_id = ?', [dstId, srcId])
      tx.sql('DELETE FROM dev_task_tags WHERE tag_id = ?', [srcId])
      tx.sql('DELETE FROM project_tags WHERE tag_id = ?', [srcId])
      tx.sql('DELETE FROM tags WHERE id = ?', [srcId])
      writeTombstone(tx, user.id, 'tag', srcId)
    })
    // S200 (PERF-12): batched — see syncTaskSearchTagsBatch.
    await syncTaskSearchTagsBatch(cfg, affected.map((row) => row.task_id))
    // S05 (§8.2.3 gap 11): the merge rewrote every affected task's labels — stamp them.
    await stampAffectedTasks(cfg, user.id, affected.map((row) => row.task_id))
    await refreshTagUsage(cfg, [srcId, dstId])
    return c.json({ ok: true })
  })

  // Delete a tag (S232 — the owner's "two labels that can't be deleted"). UNUSED tags
  // delete outright; a USED tag answers 409 tag_in_use UNLESS the client confirms
  // with ?force=1 — then the delete cascades exactly like a merge with no target:
  // every dev-task + project link drops, and every affected task's search_tags is
  // rewritten so FTS forgets the name (the S200 PERF-12 batched tail). HX requests
  // get the refreshed chip row back (settings' hx-target="#taglist" swap).
  app.delete('/:id', async (c) => {
    const user = c.get('user')
    const tagId = c.req.param('id')
    const rows = await cfg.db.query<{ usage_count: number }>('SELECT usage_count FROM tags WHERE id = ? AND user_id = ?', [tagId, user.id])
    if (!rows.length) return errJson(c, ErrorCode.not_found)
    if ((rows[0].usage_count ?? 0) > 0 && c.req.query('force') !== '1') return errJson(c, ErrorCode.tag_in_use)
    const affected = await cfg.db.query<{ task_id: string }>('SELECT task_id FROM dev_task_tags WHERE tag_id = ?', [tagId])
    // S04 (desktop port §8.2.1): the cascade + the tag's sync tombstone in ONE
    // transaction (a merge with no target: every dev-task + project link drops).
    await cfg.db.transaction(async (tx) => {
      tx.sql('DELETE FROM dev_task_tags WHERE tag_id = ?', [tagId])
      tx.sql('DELETE FROM project_tags WHERE tag_id = ?', [tagId])
      tx.sql('DELETE FROM tags WHERE id = ?', [tagId])
      writeTombstone(tx, user.id, 'tag', tagId)
    })
    // the FTS tail: every task that carried the tag forgets its name
    await syncTaskSearchTagsBatch(cfg, affected.map((row) => row.task_id))
    // S05 (§8.2.3 gap 11): the dropped label is visible state of every task that
    // carried it — stamp them (same as the merges above).
    await stampAffectedTasks(cfg, user.id, affected.map((row) => row.task_id))
    if (isHtmx(c)) {
      const t = trFor(c)
      const tags = await cfg.db.query<TagRow>(
        'SELECT t.* FROM tags t WHERE t.user_id = ? ORDER BY t.usage_count DESC, t.name',
        [user.id],
      )
      const res = c.html(chipsHtml(tags, t))
      res.headers.set('Vary', 'HX-Request')
      return res
    }
    return c.json({ ok: true, removed_from: affected.length })
  })

  return app
}
