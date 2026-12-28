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
// IDEMPOTENCY (WEB-5, the owner's order — "new add: db add, with delete: db delete,
// new add: no problem… there must not be limitation"):
//   1. the CLIENT-SUPPLIED id (offline-creatable class, rule 2): a replay answers
//      200 with the EXISTING row (never a second row, never a PK 500) — this is the
//      ONLY idempotency key now, and it is what makes Undo + the offline queue
//      safe (a re-POST of a live row's own id is a replay, not a duplicate).
//   2. the OLD "same URL by the same user within 5 minutes" window is REMOVED
//      (owner bug 7, 2026-12-27): a re-captured URL — deliberately re-pasted, or
//      re-added after a delete — MUST land as a new row. The accidental
//      double-Enter stays impossible client-side (the one-in-flight guard swallows
//      Enters while a capture is pending); duplicate VISIBLE rows are the owner's
//      expressed freedom ("even deleted and repeated urls").

const LIST_CAP_DEFAULT = 50
const LIST_CAP_MAX = 100

// WEB-8 (the owner's #12): the DOMAIN-SHAPE wall — a hostname must be real domain
// labels (≥2, dot-separated, each label alphanumeric/hyphen, the TLD ≥2 letters):
// google.com · www.google.com · blog.example.co.uk all pass; "localhost", "1.2",
// "test" die (no domain, no capture). Exported for the unit tests.
const DOMAIN_SHAPE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i

/** WEB-8 (the owner's #12): EVERY URL SHAPE WITH A DOMAIN captures — a scheme-less
 *  input (google.com · www.google.com · sub.domain.co.ir) gets https:// prepended
 *  before parsing, so the client's freedom is the route's own law. The P1-b IO-1
 *  law stays intact: javascript:/data:/file: have schemes and NEVER match http(s)
 *  after the parse — they die here, never in a render. The VERBATIM law stays too
 *  (SPEC §6.3): only the scheme is ever prepended — the rest of the URL rides
 *  byte-for-byte as pasted (no host lowercasing, no path munging, no trailing
 *  slash). Returns the normalized string or null. */
export function normalizeCaptureUrl(raw: string): string | null {
  let u = String(raw || '').trim()
  if (!u || u.length > 2000) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u // scheme-less → the web
  try {
    const p = new URL(u)
    if (p.protocol !== 'http:' && p.protocol !== 'https:') return null
    if (!p.hostname || !DOMAIN_SHAPE.test(p.hostname)) return null
    return u
  } catch {
    return null
  }
}

/** WEB-8 (the owner's ask): the optional NOTE riding a captured link — trimmed,
 *  control-char-free, capped. Display-only user content (always esc'd at render). */
function cleanNote(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const n = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500)
  return n || null
}

const captureSchema = z.object({
  // rule 2 — client-generated for offline-creatable things; the same id is the
  // undo/replay identity (SPEC §6.6/§6.7).
  id: z.string().uuid().optional(),
  // WEB-8: the RAW url (any shape with a domain — the normalizer is the wall now,
  // not the regex; a bare "google.com" must capture, the owner's law).
  url: z.string().min(1).max(2000),
  // WEB-8 (the owner's ask): the optional "why I saved this" note. Nullable +
  // optional: the client always sends the key (null when note-less) — the
  // transport never hard-fails on an honest null.
  note: z.string().max(600).nullable().optional(),
  // The capture moment (offline honesty: a queued capture keeps its TRUE moment so
  // the newest-first order is the user's real history; absent → the server stamps
  // now). Undo re-POSTs carry the ORIGINAL created_at so a restored collection
  // keeps its exact ordering (SPEC §6.6).
  created_at: z.iso.datetime({ offset: true }).optional(),
})

const clearSchema = z.object({
  // The Undo re-capture arm: the whole collection rides back in one request, each
  // row its own {id, url, note?, created_at} — the exact identity + ordering law
  // (the note rides the row it belongs to, the owner's WEB-8 ask).
  restore: z.array(z.object({
    id: z.string().uuid(),
    url: z.string().min(1).max(2000),
    note: z.string().max(600).nullable().optional(),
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
  note: string | null // WEB-8: the optional "why I saved this" line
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
  // note?, created_at?} and both must answer the existing row on a replay.
  const capture = async (user: UserRow, bodyRaw: z.infer<typeof captureSchema>) => {
    // WEB-8 (the owner's #12): EVERY URL SHAPE WITH A DOMAIN captures — the
    // normalizer is the wall (scheme-less gets https:// prepended, the domain
    // shape is required, javascript:/data: die with a 400). An unparseable
    // answer never reaches SQL.
    const url = normalizeCaptureUrl(bodyRaw.url)
    if (!url) return { status: 400 as const, row: null }
    const note = cleanNote(bodyRaw.note)
    // Idempotency key 1 — the client id (the offline replay / the Undo re-capture).
    if (bodyRaw.id) {
      const existing = await cfg.db.query<LinkDumpRow>('SELECT * FROM link_dumps WHERE id = ?', [bodyRaw.id])
      if (existing.length) {
        if (existing[0].user_id !== user.id) {
          // Another account holds the id — never confirm existence (the projects
          // create's id_conflict precedent).
          return { status: 409 as const, row: null }
        }
        return { status: 200 as const, row: existing[0], deduped: true }
      }
    }
    // WEB-5 (owner bug 7): NO same-URL window — a re-added URL (deliberate re-paste
    // or re-capture after a delete) always lands a NEW row with its own uuid + its
    // own created_at. The only duplicate guard left is the client's one-in-flight
    // Enter swallow (a true accidental double-fire); the uuid key above still
    // collapses genuine replays (Undo / the offline queue's drain).
    const now = new Date().toISOString()
    const row: LinkDumpRow = {
      id: bodyRaw.id ?? uuid(),
      user_id: user.id,
      url,
      domain: domainOf(url),
      title: null,
      favicon_url: null,
      thumb_url: null,
      meta_status: 'pending',
      note,
      created_at: bodyRaw.created_at ?? now,
      updated_at: now,
    }
    await cfg.db.execute(
      'INSERT INTO link_dumps (id, user_id, url, domain, title, favicon_url, thumb_url, meta_status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [row.id, row.user_id, row.url, row.domain, row.title, row.favicon_url, row.thumb_url, row.meta_status, row.note, row.created_at, row.updated_at],
    )
    return { status: 200 as const, row, deduped: false }
  }

  app.post('/', async (c) => {
    const body = await jsonBody<z.infer<typeof captureSchema>>(c, captureSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const out = await capture(c.get('user'), body)
    if (out.status === 409) return errJson(c, ErrorCode.id_conflict)
    if (out.status === 400 || !out.row) return errJson(c, ErrorCode.invalid_input)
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
        // WEB-8 (the owner's #12): the restore rides the SAME normalizer — a bare
        // domain re-captures exactly like a fresh paste; an entry that could never
        // re-validate dies quietly (the rest of the collection still restores).
        const url = normalizeCaptureUrl(r.url)
        if (!url) continue
        await cfg.db.execute(
          'INSERT OR IGNORE INTO link_dumps (id, user_id, url, domain, title, favicon_url, thumb_url, meta_status, note, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?)',
          [r.id, user.id, url, domainOf(url), 'pending', cleanNote(r.note), r.created_at, now],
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
    return c.json({ ok: true, cleared: every.length, links: every.map((r) => ({ id: r.id, url: r.url, note: r.note, created_at: r.created_at })) })
  })

  return app
}
