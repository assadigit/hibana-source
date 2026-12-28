// src/services/sync/delta.ts — the desktop port's delta read: the engine behind
// GET /api/sync/changes (HIBANA-DESKTOP-SPEC.md §8.2.4–§8.2.5, session S06;
// RECON §7.4's contract).
//
// ONE job: read one page of the signed-in user's changes. The route (routes/
// sync.ts) owns auth, validation, rate limiting and ETag; this service owns the
// walk. Contract highlights (spec §8.2.4):
//   • Response shape { server_time, upserts: {<table>: [rows]}, tombstones:
//     [{entity, entity_id, deleted_at}], next_cursor | null }.
//   • Paged: at most SYNC_PAGE_CAP rows across the delta walk + tombstones
//     (whole-table sets ride the FIRST page uncapped — they are small per-user
//     sets by design, RECON §7). Stable ordering: every delta collection by id,
//     tombstones by (deleted_at, id). next_cursor is opaque (base64url JSON)
//     and carries the FIRST page's server_time so every page of one pull
//     reports the same watermark; the client stores it as its next `since` only
//     after the whole page set is applied (spec §8.4).
//   • `since` filtering is STRICT (updated_at > since, deleted_at > since).
//     The spec's 5-second overlap is applied CLIENT-side (§8.2.4's wording) —
//     this server never widens the window.
//   • The sync_state_markers pseudo-collection (todo scope): ONE row carrying
//     the live quadrant order (users.sadhana_quadrant_order — a users-row
//     VALUE, never a users row) + the marker's updated_at (null when the user
//     never stamped one — pre-migration-0075 users keep their order readable).
//     Served on the first page of every todo-scope pull: the quadrant family
//     (names + order) is whole-table by nature (RECON §7.2), so it rides every
//     pull rather than being since-filtered — which also absorbs the marker's
//     clock-skew backward moves without any max() guard (the S05 risk note).
//   • Back-compat (§8.2.5): an older deploy simply lacks the route → the app's
//     JSON 404; the desktop then falls back to full pulls. Nothing here to
//     build — the fallback is a client-side rule (docs/desktop/SYNC.md).
//
// The endpoint NEVER purges: runPurge owns the 30-day tombstone retention (S04).
//
// Layer law: a SERVICE — pure DB reads, no route imports (tombstones.ts doctrine).

import type { Db } from '../../db/types'
import { DELTA_COLLECTIONS, WHOLE_COLLECTIONS, type DeltaCollection } from './delta-collections'

/** The scope vocabulary (spec §8.2.4's csv). Order here is the canonical order.
 * The M12 addition: `clients` — the client-work family (tasks + payments,
 * delta-collections.ts). Appended LAST so every pre-M12 client's explicit scope
 * csv and cursor stays valid verbatim; absent = all scopes (now seven).
 * The M16 addition: `reports` — the reports family (hurdles + backlog_docs,
 * delta-collections.ts). Appended LAST for the same reason: every pre-M16
 * desktop's explicit six-scope csv and cursor stays valid verbatim.
 * The M17 addition: `canvas` — the canvas/whiteboard family (canvas_elements,
 * delta-collections.ts). Appended LAST for the same reason: every pre-M17
 * desktop's explicit seven-scope csv and cursor stays valid verbatim.
 * The M21 addition: `detail` — the project-detail family's fold (links +
 * screenshots + project_history_log, delta-collections.ts — the mirror-v12
 * round, decision 66's named revisit). Appended LAST for the same reason:
 * every pre-M21 desktop's explicit eight-scope pulls and cursors stay valid
 * verbatim.
 * The WEB-2 addition: `scratch` — the Scratch Paper's one-row whole family
 * (D-W2-1: the pack's session prompt floated the notes scope, but the recon of
 * delta-collections.ts + the desktop's pull.go settled it — whole-table sets
 * ride the FIRST page of EVERY pull of their scope, and the paper's table
 * ships ahead of the owner-approved live migration, so a notes-scope entry
 * would 500 every existing desktop's notebook pull in the deploy-before-D1
 * window. A dedicated scope APPENDED LAST keeps every pre-WEB-2 desktop's
 * explicit nine-scope pulls + cursors valid verbatim — the desktop's own
 * pull engine sends one explicit scope per pull, never scope-less, verified
 * in hibana-desktop internal/sync/pull.go this session).
 * The WEB-3 addition: `linkdump` — the Link Dump's multi-row delta family
 * (D-W3-3: the SAME live-window law — link_dumps is delta-shaped [ trustworthy
 * updated_at, id keyset] but its table ships ahead of the owner-approved 0082
 * apply, so its own scope appended LAST never touches a pre-WEB-3 desktop's
 * pulls; the notes family again stays untouched). */
export type SyncScope = 'projects' | 'kanban' | 'todo' | 'notes' | 'ideas' | 'clients' | 'reports' | 'canvas' | 'detail' | 'scratch' | 'linkdump'

export const SYNC_SCOPES: readonly SyncScope[] = ['projects', 'kanban', 'todo', 'notes', 'ideas', 'clients', 'reports', 'canvas', 'detail', 'scratch', 'linkdump']

/** Rows per page across the delta walk + the tombstone phase (the cap §8.2.4 names). */
export const SYNC_PAGE_CAP = 500

export interface SyncTombstone {
  entity: string
  entity_id: string
  deleted_at: string
}

export interface SyncChangesPage {
  server_time: string
  upserts: Record<string, Record<string, unknown>[]>
  tombstones: SyncTombstone[]
  next_cursor: string | null
}

/** The opaque cursor's payload (v1). Opaque to the client: base64url JSON. */
export interface SyncCursor {
  v: 1
  st: string // the pull's server_time — fixed at the first page
  since: string | null
  scopes: SyncScope[]
  i: number // the delta-walk index to continue from
  id: string | null // the last id served inside collection i
  t: [string, string] | null // the tombstone keyset (deleted_at, id)
}

export function encodeSyncCursor(cur: SyncCursor): string {
  // ASCII-only by construction (ids, scope names, ISO stamps) — btoa is exact.
  return btoa(JSON.stringify(cur)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** null = malformed (the route answers 400). Absent cursors never reach here. */
export function parseSyncCursor(raw: string): SyncCursor | null {
  try {
    const cur = JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/'))) as Partial<SyncCursor>
    if (cur.v !== 1 || typeof cur.st !== 'string' || !cur.st) return null
    if (cur.since !== null && typeof cur.since !== 'string') return null
    if (!Array.isArray(cur.scopes) || !cur.scopes.length) return null
    if (!cur.scopes.every((s) => SYNC_SCOPES.includes(s))) return null
    if (typeof cur.i !== 'number' || !Number.isInteger(cur.i) || cur.i < 0 || cur.i > DELTA_COLLECTIONS.length) return null
    if (cur.id !== null && typeof cur.id !== 'string') return null
    if (cur.t !== null && !(Array.isArray(cur.t) && cur.t.length === 2 && cur.t.every((x) => typeof x === 'string'))) return null
    return cur as SyncCursor
  } catch {
    return null
  }
}

// --- one collection read (the allow-listed select + the keyset predicates) ---

async function fetchCollection(
  db: Db,
  c: DeltaCollection,
  userId: string,
  since: string | null,
  afterId: string | null,
  limit: number | null,
): Promise<Record<string, unknown>[]> {
  const preds = [c.where]
  const params: unknown[] = []
  for (let i = 0; i < c.userParams; i++) params.push(userId)
  if (c.kind === 'delta' && since) {
    preds.push(`${c.updatedAt} > ?`)
    params.push(since)
  }
  if (afterId) {
    preds.push(`${c.id} > ?`)
    params.push(afterId)
  }
  const cap = limit === null ? '' : ' LIMIT ?'
  if (limit !== null) params.push(limit)
  return db.query(`SELECT ${c.select} FROM ${c.from} WHERE ${preds.join(' AND ')} ORDER BY ${c.id}${cap}`, params)
}

// --- the whole-table sets + the quadrant pseudo-collection (first page only) -

/** The users-row VALUE travels through the pseudo-collection — never a users row. */
async function readQuadrantMarker(db: Db, userId: string): Promise<Record<string, unknown>> {
  const rows = await db.query<{ quadrant_order: string; updated_at: string | null }>(
    `SELECT u.sadhana_quadrant_order AS quadrant_order, m.updated_at AS updated_at
     FROM users u LEFT JOIN sync_state_markers m ON m.user_id = u.id AND m.marker = 'sadhana_quadrants'
     WHERE u.id = ?`,
    [userId],
  )
  const row = rows[0] ?? { quadrant_order: '1,3,2,4', updated_at: null }
  return { marker: 'sadhana_quadrants', updated_at: row.updated_at, quadrant_order: row.quadrant_order }
}

async function readWholeSets(
  db: Db,
  userId: string,
  scopes: SyncScope[],
): Promise<Record<string, Record<string, unknown>[]>> {
  const cols = WHOLE_COLLECTIONS.filter((c) => scopes.includes(c.scope))
  const sets = await Promise.all(cols.map((c) => fetchCollection(db, c, userId, null, null, null)))
  const out: Record<string, Record<string, unknown>[]> = {}
  cols.forEach((c, i) => {
    out[c.name] = sets[i] as Record<string, unknown>[]
  })
  if (scopes.includes('todo')) out.sync_state_markers = [await readQuadrantMarker(db, userId)]
  return out
}

// --- the delta walk (stable id order, budget-capped) --------------------------

interface WalkResult {
  upserts: Record<string, Record<string, unknown>[]>
  /** false = more upserts OR the tombstone phase still pending (a resume exists). */
  done: boolean
  resume: { i: number; id: string | null } | null
  budget: number
}

async function walkDelta(
  db: Db,
  userId: string,
  walk: DeltaCollection[],
  since: string | null,
  start: number,
  startId: string | null,
  budget: number,
): Promise<WalkResult> {
  const upserts: Record<string, Record<string, unknown>[]> = {}
  for (let i = start; i < walk.length; i++) {
    if (budget <= 0) return { upserts, done: false, resume: { i, id: null }, budget }
    const rows = await fetchCollection(db, walk[i], userId, since, i === start ? startId : null, budget + 1)
    if (rows.length > budget) {
      upserts[walk[i].name] = rows.slice(0, budget)
      return { upserts, done: false, resume: { i, id: String(rows[budget - 1].id) }, budget: 0 }
    }
    if (rows.length) upserts[walk[i].name] = rows
    budget -= rows.length
  }
  // Exact-budget completion (the last collection consumed the whole page) must NOT
  // declare the pull finished — the tombstone phase still needs its own page. The
  // extra round trip only happens on the exact-budget edge.
  if (budget <= 0) return { upserts, done: false, resume: { i: walk.length, id: null }, budget: 0 }
  return { upserts, done: true, resume: null, budget }
}

// --- the tombstone phase (stable (deleted_at, id) order, budget-capped) -------

const stripLedger = (r: { entity: string; entity_id: string; deleted_at: string; _t: string }): SyncTombstone =>
  ({ entity: r.entity, entity_id: r.entity_id, deleted_at: r.deleted_at })

async function walkTombstones(
  db: Db,
  userId: string,
  since: string | null,
  pos: [string, string] | null,
  budget: number,
): Promise<{ rows: SyncTombstone[]; resume: [string, string] | null }> {
  const preds = ['user_id = ?']
  const params: unknown[] = [userId]
  if (since) {
    preds.push('deleted_at > ?')
    params.push(since)
  }
  if (pos) {
    preds.push('(deleted_at > ? OR (deleted_at = ? AND id > ?))')
    params.push(pos[0], pos[0], pos[1])
  }
  const rows = await db.query<{ entity: string; entity_id: string; deleted_at: string; _t: string }>(
    `SELECT entity, entity_id, deleted_at, id AS _t FROM sync_tombstones
     WHERE ${preds.join(' AND ')} ORDER BY deleted_at, id LIMIT ?`,
    [...params, budget + 1],
  )
  if (rows.length > budget) {
    const serve = rows.slice(0, budget)
    const last = serve[serve.length - 1]
    return { rows: serve.map(stripLedger), resume: [last.deleted_at, last._t] }
  }
  return { rows: rows.map(stripLedger), resume: null }
}

// --- the page assembly (the route's one call) ----------------------------------

/**
 * Reads one page. Pass cursor = null for the first page of a pull (the
 * whole-table sets + the marker ride it); pass the decoded cursor for
 * continuation pages (whole sets do NOT repeat — the client applies pages in
 * order, and the next pull's first page re-carries them anyway).
 */
export async function readSyncChangesPage(
  db: Db,
  userId: string,
  q: { since: string | null; scopes: SyncScope[]; cursor: SyncCursor | null },
): Promise<SyncChangesPage> {
  const serverTime = q.cursor ? q.cursor.st : new Date().toISOString()
  const upserts: Record<string, Record<string, unknown>[]> = {}
  if (!q.cursor) Object.assign(upserts, await readWholeSets(db, userId, q.scopes))
  const walk = DELTA_COLLECTIONS.filter((c) => q.scopes.includes(c.scope))
  const delta = await walkDelta(db, userId, walk, q.since, q.cursor ? q.cursor.i : 0, q.cursor ? q.cursor.id : null, SYNC_PAGE_CAP)
  Object.assign(upserts, delta.upserts)
  let tombstones: SyncTombstone[] = []
  let tPos: [string, string] | null = q.cursor ? q.cursor.t : null
  if (delta.done) {
    const page = await walkTombstones(db, userId, q.since, tPos, delta.budget)
    tombstones = page.rows
    tPos = page.resume
  }
  const base = { v: 1 as const, st: serverTime, since: q.since, scopes: q.scopes }
  let next: string | null = null
  if (!delta.done && delta.resume) next = encodeSyncCursor({ ...base, i: delta.resume.i, id: delta.resume.id, t: null })
  else if (tPos) next = encodeSyncCursor({ ...base, i: walk.length, id: null, t: tPos })
  return { server_time: serverTime, upserts, tombstones, next_cursor: next }
}
