// src/routes/sync.ts — GET /api/sync/changes (HIBANA-DESKTOP-SPEC.md §8.2.4,
// session S06): the desktop client's delta pull — the read half of the offline
// sync design (§8). One read-only endpoint; the desktop sync engine calls it per
// cadence (startup, focus, 5-minute timer, debounced after writes, reconnect,
// manual Sync) with the watermark of its last successful pull.
//
// Contract short form (the full contract lives in docs/desktop/SYNC.md):
//   GET /api/sync/changes?since=<server_time>&cursor=<opaque>&scope=<csv>
//     since   optional ISO timestamp of the last pull's server_time. The server
//             filters STRICTLY (updated_at > since, deleted_at > since): the
//             spec's 5-second overlap is a CLIENT-side rule (§8.2.4) — this
//             server never widens the window. Absent = the initial full pull.
//     cursor  the previous page's next_cursor (continuation pages). Opaque —
//             base64url JSON owned by src/services/sync/delta.ts. Carries the
//             pull's fixed server_time, the since and the scope set; a cursor
//             that disagrees with the query's since/scope is a 400 (never a
//             silently wrong page).
//     scope   csv of projects,kanban,todo,notes,ideas,clients,reports,canvas,detail
//             (absent = all nine — the M12/M16/M17/M21 additions ride ONLY
//             their explicit requests for pre-M12/pre-M16/pre-M17/pre-M21
//             desktops; their five/six/seven/eight-scope pulls and cursors
//             stay valid).
//   → 200 { server_time, upserts: {<table>: [rows]}, tombstones: [{entity,
//     entity_id, deleted_at}], next_cursor | null }  — ETag/304 supported; the
//     ETag covers the DATA payload (not server_time, which is fresh per call),
//     so an unchanged world answers 304 (the client re-sends If-None-Match).
//   → 400 invalid_input (bad since/cursor/scope) · 401 unauthenticated ·
//     429 rate_limited. On an older deploy this route simply does not exist —
//     the app's JSON 404 — and the desktop falls back to full pulls (§8.2.5).
//
// Allow-lists: every served table's columns are explicit in
// services/sync/delta-collections.ts (never SELECT *); users/invites/sessions
// and every machinery table are never served — the quadrant order travels
// through the sync_state_markers pseudo-collection, not the users row.
//
// The endpoint NEVER purges (runPurge owns the 30-day tombstone retention,
// S04) and NEVER writes anything at all — it is a pure read.

import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import { requireAuth } from '../auth/middleware'
import { errJson, ErrorCode } from '../lib/errors'
import { clientIp, hitRateLimit, RATE_RULES } from '../services/ratelimit'
import { parseSyncCursor, readSyncChangesPage, SYNC_SCOPES, type SyncChangesPage, type SyncScope } from '../services/sync/delta'
import type { Config, UserRow } from '../types'

const changesQuerySchema = z.object({
  since: z.iso.datetime({ offset: true }).optional(),
  cursor: z.string().min(1).max(2048).optional(),
  scope: z.string().min(1).max(100).optional(),
})

/** scope=<csv> → the canonical scope set (deduped, canonical order); null = invalid. */
function parseScopeCsv(raw: string | undefined): SyncScope[] | null {
  if (!raw) return [...SYNC_SCOPES]
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean)
  const set = new Set<SyncScope>()
  for (const part of parts) {
    if (!SYNC_SCOPES.includes(part as SyncScope)) return null
    set.add(part as SyncScope)
  }
  return set.size ? SYNC_SCOPES.filter((s) => set.has(s)) : null
}

/** FNV-1a 32-bit — the lib/http.ts etag() recipe, one spelling. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/**
 * The §8.2.4 ETag, over the DATA payload (upserts + tombstones + next_cursor)
 * — deliberately NOT the response body: server_time is fresh on every call, so
 * a body-hash ETag (the stock etag() helper) could never match and 304 would
 * be dead code. Identical pulls (same since/scope/cursor, unchanged world)
 * yield identical data → identical ETag → 304 on revalidation.
 */
function syncEtag(c: Context, page: SyncChangesPage): Response {
  const tag = `W/"${fnv1a(JSON.stringify({ u: page.upserts, t: page.tombstones, n: page.next_cursor }))}"`
  if (c.req.header('If-None-Match') === tag) {
    return new Response(null, { status: 304, headers: { ETag: tag, 'Cache-Control': 'private, no-cache' } })
  }
  const res = c.json(page)
  res.headers.set('ETag', tag)
  res.headers.set('Cache-Control', 'private, no-cache')
  return res
}

export function syncRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  app.get('/changes', async (c) => {
    const user = c.get('user')
    if (await hitRateLimit(cfg.db, RATE_RULES.sync, clientIp(c))) return errJson(c, ErrorCode.rate_limited)
    const parsed = changesQuerySchema.safeParse(c.req.query())
    if (!parsed.success) return errJson(c, ErrorCode.invalid_input)
    const scopes = parseScopeCsv(parsed.data.scope)
    if (!scopes) return errJson(c, ErrorCode.invalid_input)
    const since = parsed.data.since ?? null
    const cursor = parsed.data.cursor ? parseSyncCursor(parsed.data.cursor) : null
    if (parsed.data.cursor && !cursor) return errJson(c, ErrorCode.invalid_input)
    // A cursor belongs to ONE pull: its since + scope set must match this
    // request's, or the walk indexes a different collection set.
    if (cursor && (cursor.scopes.join(',') !== scopes.join(',') || cursor.since !== since)) {
      return errJson(c, ErrorCode.invalid_input)
    }
    const page = await readSyncChangesPage(cfg.db, user.id, { since, scopes, cursor })
    return syncEtag(c, page)
  })

  return app
}
