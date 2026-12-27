import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth } from '../auth/middleware'
import { jsonBody } from '../lib/http'
import { errJson, ErrorCode } from '../lib/errors'
import { uuid } from '../lib/ids'
import { writeTombstone } from '../services/sync/tombstones'
import type { Config, UserRow } from '../types'
import type { Db } from '../db/types'

// Link Dump routes (WEB-3 — the Quick Notebook Expansion pack, SPEC §6 + §7): the
// account-level URL holding area behind the dashboard's #notebook fragment. A fast
// capture surface, NOT a bookmark manager (SPEC §6.1): newest first, no read/unread,
// no folders/tags, no expiration. WEB-3 stores url + domain ONLY (the fallback
// preview); WEB-4 owns rich metadata + the SSRF-hardened fetch.
//
// Routes (all auth-gated, the T6 origin gate applies globally, Zod at the route
// level, ownership from the authed user ONLY — no client-supplied user_id exists in
// any schema):
//   · GET    /            → { links: [...newest first], total } — bounded (the
//                           dashboard renders the first page; ?limit caps at 100);
//   · POST   /            → capture. HTTP/HTTPS ONLY (the createLinkSchema law: a
//                           javascript:/data:/file: URL must die at the route level,
//                           never in a render); never changes the destination (no
//                           redirect-following, no path normalization — the URL is
//                           stored verbatim after scheme+shape validation, only the
//                           DOMAIN is derived for the fallback label);
//   · DELETE /:id         → one link (hard DELETE + the sync tombstone); the client's
//                           Undo re-POSTs the SAME row (idempotent by id — identity
//                           and ordering are preserved by construction, SPEC §6.6);
//   · POST   /clear       → the whole visible collection (each row tombstoned);
//                           Undo re-POSTs every row with its own id + created_at
//                           (order preserved, SPEC §6.6's collection law).
//
// IDEMPOTENCY (SPEC §6.3 "prevent accidental duplicate submissions" — D-W3-2, the
// double key):
//   1. the CLIENT-SUPPLIED id (offline-creatable class, rule 2): a replay answers
//      200 with the EXISTING row (never a second row, never a PK 500) — the
//      idempotencyVerdict shape inlined here because link_dumps carries user_id
//      directly and the verdict's whole body is one SELECT;
//   2. the SAME URL by the SAME user within the DUPE_WINDOW (5 minutes): a rapid
//      double-Enter/double-click (two requests racing before the first answers)
//      lands the same normalized-URL row — the second request answers the first's
//      row, so the collection can never hold an accidental pair. Beyond the window
//      the same URL may be re-captured deliberately (a re-dump of the same link is
//      a legitimate user action; only the ACCIDENT is prevented).

const DUPE_WINDOW_MS = 5 * 60 * 1000
const LIST_CAP_DEFAULT = 50
const LIST_CAP_MAX = 100

const captureSchema = z.object({
  // rule 2 — client-generated for offline-creatable things; the same id is the
  // undo/replay identity (SPEC §6.6/§6.7).
  id: z.string().uuid().optional(),
  // The P1-b IO-1 law (createLinkSchema): http(s) only, case-insensitive — Zod's
  // bare .url() accepts javascript:/data: and neither may ever become an href.
  url: z.string().url().max(2000).regex(/^https?:\/\//i, 'Links must use http(s)'),
  // The capture moment (offline honesty: a queued capture keeps its TRUE moment so
  // the newest-first order is the user's real history; absent → the server stamps
  // now). Undo re-POSTs carry the ORIGINAL created_at so a restored collection
  // keeps its exact ordering (SPEC §6.6).
  created_at: z.iso.datetime({ offset: true }).optional(),
})

const clearSchema = z.object({
  // The Undo re-capture arm: the whole collection rides back in one request, each
  // row its own {id, url, created_at} — the exact identity + ordering law.
  restore: z.array(z.object({
    id: z.string().uuid(),
    url: z.string().url().max(2000).regex(/^https?:\/\//i, 'Links must use http(s)'),
    created_at: z.iso.datetime({ offset: true }),
  })).max(200).optional(),
})

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(LIST_CAP_MAX).default(LIST_CAP_DEFAULT),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
})

export type LinkDumpRow = {
  id: string
  user_id: string
  url: string
  domain: string
  title: string | null
  favicon_url: string | null
  thumb_url: string | null
  meta_status: 'pending' | 'fetched' | 'failed'
  created_at: string
  updated_at: string
}

/** The fallback-preview label: the URL's hostname, lowercased, credentials stripped
 *  (a userinfo-bearing URL never paints its password into the DOM). Pure + total:
 *  any parse failure answers '' and the row paints the URL itself. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function linkDumpRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  const listRows = (db: Db, userId: string, limit: number, offset: number) =>
    db.query<LinkDumpRow>(
      'SELECT * FROM link_dumps WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?',
      [userId, limit, offset],
    )
  const countRows = (db: Db, userId: string) =>
    db.query<{ n: number }>('SELECT COUNT(*) AS n FROM link_dumps WHERE user_id = ?', [userId])

  app.get('/', async (c) => {
    const q = listQuerySchema.safeParse({ limit: c.req.query('limit'), offset: c.req.query('offset') })
    if (!q.success) return errJson(c, ErrorCode.invalid_input)
    const userId = c.get('user').id
    const [links, total] = await Promise.all([listRows(cfg.db, userId, q.data.limit, q.data.offset), countRows(cfg.db, userId)])
    return c.json({ links, total: total[0]?.n ?? 0 })
  })

  // The capture + the Undo re-capture share ONE arm: both arrive as {id?, url,
  // created_at?} and both must answer the existing row on a replay.
  const capture = async (user: UserRow, body: z.infer<typeof captureSchema>) => {
    // Idempotency key 1 — the client id (the offline replay / the Undo re-capture).
    if (body.id) {
      const existing = await cfg.db.query<LinkDumpRow>('SELECT * FROM link_dumps WHERE id = ?', [body.id])
      if (existing.length) {
        if (existing[0].user_id !== user.id) {
          // Another account holds the id — never confirm existence (the projects
          // create's id_conflict precedent).
          return { status: 409 as const, row: null }
        }
        return { status: 200 as const, row: existing[0], deduped: true }
      }
    }
    // Idempotency key 2 — the same URL by the same user within the window (the
    // accidental double-Enter). The compare is on the VERBATIM url: two spellings
    // of one destination are two captures (normalizing them would change what the
    // user sees re-captured — SPEC §6.3's "never change the destination" shadow).
    const since = new Date(Date.now() - DUPE_WINDOW_MS).toISOString()
    const dupe = await cfg.db.query<LinkDumpRow>(
      'SELECT * FROM link_dumps WHERE user_id = ? AND url = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1',
      [user.id, body.url, since],
    )
    if (dupe.length) return { status: 200 as const, row: dupe[0], deduped: true }
    const now = new Date().toISOString()
    const row: LinkDumpRow = {
      id: body.id ?? uuid(),
      user_id: user.id,
      url: body.url,
      domain: domainOf(body.url),
      title: null,
      favicon_url: null,
      thumb_url: null,
      meta_status: 'pending',
      created_at: body.created_at ?? now,
      updated_at: now,
    }
    await cfg.db.execute(
      'INSERT INTO link_dumps (id, user_id, url, domain, title, favicon_url, thumb_url, meta_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [row.id, row.user_id, row.url, row.domain, row.title, row.favicon_url, row.thumb_url, row.meta_status, row.created_at, row.updated_at],
    )
    return { status: 200 as const, row, deduped: false }
  }

  app.post('/', async (c) => {
    const body = await jsonBody<z.infer<typeof captureSchema>>(c, captureSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const out = await capture(c.get('user'), body)
    if (out.status === 409) return errJson(c, ErrorCode.id_conflict)
    return c.json({ ok: true, deduped: out.deduped, link: out.row })
  })

  app.delete('/:id', async (c) => {
    const user = c.get('user')
    const id = c.req.param('id')
    // Ownership is the WHERE itself (rule 1) — a foreign row answers 404, never a leak.
    const rows = await cfg.db.query<LinkDumpRow>('SELECT * FROM link_dumps WHERE id = ? AND user_id = ?', [id, user.id])
    if (!rows.length) return errJson(c, ErrorCode.not_found)
    await cfg.db.transaction(async (tx) => {
      tx.sql('DELETE FROM link_dumps WHERE id = ? AND user_id = ?', [id, user.id])
      writeTombstone(tx, user.id, 'link_dump', id)
    })
    return c.json({ ok: true, link: rows[0] })
  })

  app.post('/clear', async (c) => {
    const user = c.get('user')
    const body = await jsonBody<z.infer<typeof clearSchema>>(c, clearSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    if (body.restore?.length) {
      // The Clear-All UNDO arm: every row returns with its OWN id + created_at —
      // the exact identity + ordering (SPEC §6.6). Rows are independent: a row that
      // somehow returned on its own (the user re-dumped it during the toast's life)
      // is skipped by the INSERT OR IGNORE, never duplicated.
      const now = new Date().toISOString()
      for (const r of body.restore) {
        await cfg.db.execute(
          'INSERT OR IGNORE INTO link_dumps (id, user_id, url, domain, title, favicon_url, thumb_url, meta_status, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)',
          [r.id, user.id, r.url, domainOf(r.url), 'pending', r.created_at, now],
        )
      }
      const total = await countRows(cfg.db, user.id)
      return c.json({ ok: true, restored: body.restore.length, total: total[0]?.n ?? 0 })
    }
    // The clear arm: the whole visible collection leaves (hard DELETE + one
    // tombstone per row), each row answered back so the client's Undo holds the
    // exact collection. NOT the same as hiding — the rows are really gone (SPEC
    // §6.6's "Clear All is not equivalent to hiding").
    const rows = await listRows(cfg.db, user.id, LIST_CAP_MAX, 0)
    const total = await countRows(cfg.db, user.id)
    const all = total[0]?.n ?? 0
    // The full collection (not just the first page) — a collection larger than the
    // page cap must clear entirely and restore entirely.
    const every = all > rows.length ? await cfg.db.query<LinkDumpRow>('SELECT * FROM link_dumps WHERE user_id = ? ORDER BY created_at DESC, rowid DESC', [user.id]) : rows
    await cfg.db.transaction(async (tx) => {
      tx.sql('DELETE FROM link_dumps WHERE user_id = ?', [user.id])
      for (const r of every) writeTombstone(tx, user.id, 'link_dump', r.id)
    })
    return c.json({ ok: true, cleared: every.length, links: every.map((r) => ({ id: r.id, url: r.url, created_at: r.created_at })) })
  })

  return app
}
