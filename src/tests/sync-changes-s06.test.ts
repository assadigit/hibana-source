// src/tests/sync-changes-s06.test.ts — the desktop port S06 (HIBANA-DESKTOP-SPEC.md
// §8.2.4–§8.2.5 + §15A row S06): GET /api/sync/changes — the delta endpoint,
// on BOTH adapters (spec §8.2.6 — Node/SQLite + the D1-style batch semantics).
//
// Coverage (the §8.2.6 list, the session's exit check):
//   • user scoping of the delta — every collection + the tombstone ledger; the
//     dev_task_deps belt (a cross-user dep row is served to NEITHER user).
//   • since-paging + the strict-since contract — the spec's 5-second overlap is
//     CLIENT-side (§8.2.4), so a row stamped exactly at `since` is NOT served
//     (pinned — a server-side overlap would double-apply the window).
//   • paging — the 500-row cap, stable id / (deleted_at, id) ordering, the cursor
//     carrying the pull's fixed server_time, whole sets riding the FIRST page
//     only, union across pages exactly the full set, no dups.
//   • tombstone merging — since-filtered, user-scoped, ordered, paged; the
//     soft-delete row is STILL served (trash visibility) alongside its
//     tombstone (the "single mechanism" contract).
//   • ETag/304 — over the DATA payload (server_time excluded), stable across
//     identical pulls, invalidated by any change, different per scope.
//   • the field allow-list — the exact key set of every served collection (the
//     explicit-per-table contract; users/invites/sessions machinery can never
//     appear — the deep key scan).
//   • migration backward-compatibility — a DB built at schema 0073 upgraded by
//     the real runner to 0074+0075 (the production D1 path) serves the
//     endpoint; the endpoint never purges (runPurge owns retention).
//   • the idempotent-create + tombstone round-trip — the §8.2.6 pair the spec
//     names: a client-id create (201), its replay (200 SAME body), the row in
//     the delta, then the delete → the tombstone + the trashed row.
//   • the sync_state_markers pseudo-collection — the legacy user (no marker
//     row, pre-0075 order) still gets the live quadrant order; the rename and
//     the reorder stamp the marker (updated_at moves) and the order travels.
//   • validation + back-compat — bad since/scope/cursor 400s; a cursor that
//     disagrees with the request's since/scope 400s; /api/sync/<unknown> keeps
//     the app's JSON 404 (the §8.2.5 fallback surface); 401 unauthenticated;
//     the 429 rate limit (60/60s, the paging-burst budget).

import { describe, it, expect } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSqliteDb } from '../db/sqlite'
import { applyMigrations } from '../db/migrate-node'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { encodeSyncCursor } from '../services/sync/delta'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  userId: string
  headers: Record<string, string>
  close(): void
}

function makeHarness(kind: AdapterKind): Harness {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  return { db: t.db, app, userId: '', headers: {}, close: t.close }
}

async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const h = makeHarness(kind)
  h.userId = await makeUser(h.db)
  const token = await createSession(h.db, h.userId)
  h.headers = { 'Content-Type': 'application/json', Cookie: `__Host-hibana_session=${token}`, Origin: ORIGIN }
  return h
}

async function withHarness(kind: AdapterKind, fn: (h: Harness) => Promise<void>): Promise<void> {
  const h = await makeAuthedHarness(kind)
  try {
    await fn(h)
  } finally {
    h.close()
  }
}

interface ChangesBody {
  server_time: string
  upserts: Record<string, Record<string, unknown>[]>
  tombstones: { entity: string; entity_id: string; deleted_at: string }[]
  next_cursor: string | null
}

const ADAPTERS: AdapterKind[] = ['node', 'd1']

async function pull(h: Harness, qs: string, extra: Record<string, string> = {}): Promise<Response> {
  return h.app.request(`${ORIGIN}/api/sync/changes${qs}`, { headers: { ...h.headers, ...extra } })
}

// --- seeds (db-level, minimal NOT NULLs only — the S04/S05 shapes) ------------

const NOW = () => new Date().toISOString()

async function seedProject(db: Db, userId: string, status = 'developing'): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute(
    "INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, created_at, updated_at) VALUES (?, ?, 'S06 delta', '', 'personal', ?, 0, '', ?, ?)",
    [id, userId, status, now, now],
  )
  return id
}

async function seedDevTask(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute(
    "INSERT INTO dev_tasks (id, project_id, title, status, priority, sort_order, created_at, updated_at) VALUES (?, ?, 'S06 task', 'in_progress', 'high', 1, ?, ?)",
    [id, projectId, now, now],
  )
  return id
}

async function seedSprint(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute("INSERT INTO sprints (id, project_id, name, started_at, created_at, is_draft) VALUES (?, ?, 'S06 sprint', ?, ?, 1)", [id, projectId, now, now])
  return id
}

async function seedStrategy(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute("INSERT INTO strategies (id, project_id, name, created_at, updated_at) VALUES (?, ?, 'S06 strategy', ?, ?)", [id, projectId, now, now])
  return id
}

async function seedTag(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute("INSERT INTO tags (id, user_id, name, color, usage_count, created_at) VALUES (?, ?, 's06', '#f6d365', 0, ?)", [id, userId, NOW()])
  return id
}

async function seedCategory(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute("INSERT INTO categories (id, user_id, name, color_fill, color_text, is_archived, created_at) VALUES (?, ?, 'S06 cat', '#3A3226', '#F6D365', 0, ?)", [id, userId, NOW()])
  return id
}

async function seedArchiveRow(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute("INSERT INTO project_archives (id, project_id, title, status, priority, original_created_at, archived_at) VALUES (?, ?, 'S06 archived', 'done', 'medium', ?, ?)", [id, projectId, now, now])
  return id
}

async function seedScreenshot(db: Db, projectId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute("INSERT INTO screenshots (id, project_id, github_path, created_at) VALUES (?, ?, 'shots/s06.png', ?)", [id, projectId, NOW()])
  return id
}

async function seedSparkFolder(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute("INSERT INTO spark_folders (id, user_id, name, sort_order, created_at) VALUES (?, ?, 'S06 sparks', 0, ?)", [id, userId, NOW()])
  return id
}

async function seedSadhanaTask(db: Db, userId: string, updated: string | null = null): Promise<string> {
  const id = crypto.randomUUID()
  const now = updated ?? new Date(Date.now() - 3600_000).toISOString()
  await db.execute(
    "INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, done, recurring, recur_config, position, progress, note, created_at, updated_at) VALUES (?, ?, 1, 'S06 todo', '', 0, 0, '', 0, 'untouched', '', ?, ?)",
    [id, userId, now, now],
  )
  return id
}

async function seedQuadrantName(db: Db, userId: string, q: number): Promise<void> {
  await db.execute('INSERT INTO sadhana_quadrant_names (user_id, quadrant, name) VALUES (?, ?, ?)', [userId, q, `Custom ${q}`])
}

async function seedQuickNote(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute("INSERT INTO quick_notes (id, user_id, kind, title, content, created_at, updated_at) VALUES (?, ?, 'note', 'S06 sticky', 'text', ?, ?)", [id, userId, now, now])
  return id
}

async function seedNoteFolder(db: Db, userId: string): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute("INSERT INTO note_folders (id, user_id, name, sort_order, created_at, updated_at) VALUES (?, ?, 'S06 folder', 0, ?, ?)", [id, userId, now, now])
  return id
}

async function seedVaultNote(db: Db, userId: string, folderId: string | null): Promise<string> {
  const id = crypto.randomUUID()
  const now = NOW()
  await db.execute("INSERT INTO vault_notes (id, user_id, folder_id, title, content, created_at, updated_at) VALUES (?, ?, ?, 'S06 vault', 'body', ?, ?)", [id, userId, folderId, now, now])
  return id
}

async function seedTombstone(db: Db, userId: string, entity: string, entityId: string, deletedAt: string): Promise<void> {
  await db.execute('INSERT INTO sync_tombstones (id, user_id, entity, entity_id, deleted_at) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), userId, entity, entityId, deletedAt])
}

/** Seeds every collection with one row (the allow-list + shape fixture). */
async function seedFull(h: Harness): Promise<void> {
  const pid = await seedProject(h.db, h.userId)
  const t1 = await seedDevTask(h.db, pid)
  const t2 = await seedDevTask(h.db, pid)
  const tag = await seedTag(h.db, h.userId)
  const cat = await seedCategory(h.db, h.userId)
  await seedSprint(h.db, pid)
  await seedStrategy(h.db, pid)
  await seedArchiveRow(h.db, pid)
  await seedScreenshot(h.db, pid)
  await seedSparkFolder(h.db, h.userId)
  const todo = await seedSadhanaTask(h.db, h.userId)
  await seedQuadrantName(h.db, h.userId, 1)
  await h.db.execute('INSERT INTO project_categories (project_id, category_id) VALUES (?, ?)', [pid, cat])
  await h.db.execute('INSERT INTO project_tags (project_id, tag_id) VALUES (?, ?)', [pid, tag])
  await h.db.execute('INSERT INTO dev_task_tags (task_id, tag_id) VALUES (?, ?)', [t1, tag])
  await h.db.execute('INSERT INTO dev_task_deps (blocker_task_id, blocked_task_id, created_at) VALUES (?, ?, ?)', [t1, t2, NOW()])
  await h.db.execute("INSERT INTO sadhana_tags (task_id, tag) VALUES (?, 'w')", [todo])
  await h.db.execute("INSERT INTO sadhana_updates (id, task_id, text, created_at) VALUES (?, ?, 'S06 entry', ?)", [crypto.randomUUID(), todo, NOW()])
  await h.db.execute("INSERT INTO sadhana_recur_history (id, task_id, completed_on, created_at) VALUES (?, ?, '2026-12-01', ?)", [crypto.randomUUID(), todo, NOW()])
  await seedQuickNote(h.db, h.userId)
  const folder = await seedNoteFolder(h.db, h.userId)
  await seedVaultNote(h.db, h.userId, folder)
}

describe('sync changes endpoint S06 (spec §8.2.4–§8.2.5, both adapters)', () => {
  for (const kind of ADAPTERS) {
    it(`${kind}: unauthenticated → 401`, async () => {
      await withHarness(kind, async (h) => {
        const res = await h.app.request(`${ORIGIN}/api/sync/changes`)
        expect(res.status).toBe(401)
        expect((await res.json() as { error: string }).error).toBe('unauthorized')
      })
    })

    it(`${kind}: validation — bad since/scope/cursor → 400; unknown subpath → 404 (the §8.2.5 fallback surface is status-based)`, async () => {
      await withHarness(kind, async (h) => {
        expect((await pull(h, '?since=not-a-date')).status).toBe(400)
        expect((await pull(h, '?scope=projects,bogus')).status).toBe(400)
        expect((await pull(h, '?cursor=!!!not-base64!!!')).status).toBe(400)
        const res = await h.app.request(`${ORIGIN}/api/sync/nonexistent`, { headers: h.headers })
        expect(res.status).toBe(404) // the desktop's §8.2.5 fallback keys on this status
      })
    })

    it(`${kind}: a cursor belongs to ONE pull — since/scope mismatch → 400`, async () => {
      await withHarness(kind, async (h) => {
        await seedSadhanaTask(h.db, h.userId, NOW())
        const first = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        const base = { v: 1 as const, st: first.server_time, since: null, scopes: ['todo' as const], i: 0, id: null, t: null }
        const cur = encodeSyncCursor(base)
        // same pull, different scope → 400
        expect((await pull(h, `?scope=todo,notes&cursor=${encodeURIComponent(cur)}`)).status).toBe(400)
        // same pull, a since the cursor does not carry → 400
        expect((await pull(h, `?scope=todo&since=${encodeURIComponent(first.server_time)}&cursor=${encodeURIComponent(cur)}`)).status).toBe(400)
        // the cursor's own pull still pages cleanly
        expect((await pull(h, `?scope=todo&cursor=${encodeURIComponent(cur)}`)).status).toBe(200)
      })
    })

    it(`${kind}: first pull — shape, every collection, whole sets present (empty ones included), next_cursor null`, async () => {
      await withHarness(kind, async (h) => {
        await seedFull(h)
        const res = await pull(h, '')
        expect(res.status).toBe(200)
        expect(res.headers.get('Cache-Control')).toBe('private, no-cache')
        const body = (await res.json()) as ChangesBody
        expect(new Date(body.server_time).toString()).not.toBe('Invalid Date')
        for (const key of [
          'projects', 'dev_tasks', 'sprints', 'strategies', 'sadhana_tasks', 'quick_notes', 'note_folders', 'vault_notes',
          'tags', 'categories', 'project_categories', 'project_tags', 'dev_task_tags', 'dev_task_deps', 'project_archives', 'screenshots',
          'sadhana_tags', 'sadhana_updates', 'sadhana_recur_history', 'sadhana_quadrant_names', 'spark_folders', 'sync_state_markers',
        ]) {
          expect(body.upserts[key], key).toBeDefined()
        }
        expect(body.upserts.projects).toHaveLength(1)
        expect(body.upserts.sync_state_markers).toHaveLength(1)
        expect(body.tombstones).toEqual([])
        expect(body.next_cursor).toBeNull()
      })
    })

    it(`${kind}: whole sets that are empty are served as [] (a fresh user clears their local set)`, async () => {
      await withHarness(kind, async (h) => {
        const body = (await (await pull(h, '?scope=kanban')).json()) as ChangesBody
        expect(body.upserts.tags).toEqual([])
        expect(body.upserts.project_categories).toEqual([])
        expect(body.upserts.project_tags).toEqual([])
      })
    })

    // S08/F4 (the stage-value arm): 'archived' is a TRUE stage value now — status is
    // an existing synced column (no allow-list change), and the new value must ride
    // the whole-set pull byte-identically. The desktop mirror's warm store carries
    // the value the moment the twin lands (the sync is the value's transport, not
    // its validator — the CHECK is the DB's own).
    it(`${kind}: the archived stage value rides the sync (an existing column's new value; no allow-list change)`, async () => {
      await withHarness(kind, async (h) => {
        const pidA = await seedProject(h.db, h.userId)
        const pidB = await seedProject(h.db, h.userId, 'archived')
        void pidA
        const first = (await (await pull(h, '?scope=projects')).json()) as ChangesBody
        const archivedRow = first.upserts.projects.find((p) => p.id === pidB) as { status: string } | undefined
        expect(archivedRow).toBeDefined()
        expect(archivedRow!.status).toBe('archived')
        // The delta arm: a LATER stage move to archived rides the since-filtered pull
        // (stamped one second past the watermark — the strict-since rule serves only
        // rows that moved strictly after `since`).
        const moved = await seedProject(h.db, h.userId)
        const afterFirst = (await (await pull(h, '?scope=projects')).json()) as ChangesBody
        const t = afterFirst.server_time
        const later = new Date(Date.parse(t) + 1000).toISOString()
        await h.db.execute('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?', ['archived', later, moved])
        const delta = (await (await pull(h, `?scope=projects&since=${encodeURIComponent(t)}`)).json()) as ChangesBody
        const movedRow = delta.upserts.projects.find((p) => p.id === moved) as { status: string } | undefined
        expect(movedRow).toBeDefined()
        expect(movedRow!.status).toBe('archived')
      })
    })

    it(`${kind}: scope csv filters the collections`, async () => {
      await withHarness(kind, async (h) => {
        await seedFull(h)
        const todo = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        expect(todo.upserts.sadhana_tasks).toHaveLength(1)
        expect(todo.upserts.sadhana_updates).toHaveLength(1)
        expect(todo.upserts.sync_state_markers).toHaveLength(1)
        for (const absent of ['projects', 'dev_tasks', 'sprints', 'tags', 'quick_notes', 'spark_folders', 'vault_notes']) {
          expect(todo.upserts[absent], absent).toBeUndefined()
        }
        const ideas = (await (await pull(h, '?scope=ideas')).json()) as ChangesBody
        expect(Object.keys(ideas.upserts)).toEqual(['spark_folders'])
        const multi = (await (await pull(h, '?scope=projects,notes')).json()) as ChangesBody
        expect(multi.upserts.projects).toHaveLength(1)
        expect(multi.upserts.vault_notes).toHaveLength(1)
        expect(multi.upserts.dev_tasks).toBeUndefined()
      })
    })

    it(`${kind}: user scoping — no other user's row in any collection, the ledger, or the deps belt`, async () => {
      await withHarness(kind, async (h) => {
        const otherId = await makeUser(h.db)
        const otherToken = await createSession(h.db, otherId)
        const otherHeaders = { 'Content-Type': 'application/json', Cookie: `__Host-hibana_session=${otherToken}`, Origin: ORIGIN }
        const pidA = await seedProject(h.db, h.userId)
        const pidB = await seedProject(h.db, otherId)
        const taskA = await seedDevTask(h.db, pidA)
        const taskB = await seedDevTask(h.db, pidB)
        const tagB = await seedTag(h.db, otherId)
        const todoB = await seedSadhanaTask(h.db, otherId)
        await seedQuickNote(h.db, otherId)
        const vnB = await seedVaultNote(h.db, otherId, null)
        const sfB = await seedSparkFolder(h.db, otherId)
        await seedTombstone(h.db, otherId, 'project', pidB, NOW())
        // the deps belt: a cross-user dependency row serves NEITHER owner
        await h.db.execute('INSERT INTO dev_task_deps (blocker_task_id, blocked_task_id, created_at) VALUES (?, ?, ?)', [taskA, taskB, NOW()])
        const mine = (await (await pull(h, '')).json()) as ChangesBody
        const ids = (rows: Record<string, unknown>[] | undefined) => (rows ?? []).map((r) => r.id)
        expect(ids(mine.upserts.projects)).toEqual([pidA])
        expect(ids(mine.upserts.dev_tasks)).toEqual([taskA])
        expect(ids(mine.upserts.tags)).not.toContain(tagB)
        expect((mine.upserts.vault_notes ?? []).map((r) => r.id)).not.toContain(vnB)
        expect((mine.upserts.spark_folders ?? []).map((r) => r.id)).not.toContain(sfB)
        expect((mine.upserts.sadhana_tasks ?? []).map((r) => r.id)).not.toContain(todoB)
        expect(mine.tombstones).toEqual([])
        expect(mine.upserts.dev_task_deps).toEqual([])
        // and the other user sees their own, not ours
        const theirs = (await (await h.app.request(`${ORIGIN}/api/sync/changes`, { headers: otherHeaders })).json()) as ChangesBody
        expect((theirs.upserts.projects ?? []).map((r) => r.id)).toEqual([pidB])
        expect(theirs.tombstones).toHaveLength(1)
        expect(theirs.upserts.dev_task_deps ?? []).toHaveLength(0)
      })
    })

    it(`${kind}: since filter — only rows that moved after the watermark; whole sets still whole`, async () => {
      await withHarness(kind, async (h) => {
        await seedFull(h)
        const first = (await (await pull(h, '')).json()) as ChangesBody
        const since = first.server_time
        // a project patch (the route's own stamp), a brand-new sticky, a quiet table
        const pid = (first.upserts.projects![0]!.id as string)
        // post-watermark writes get explicit +5ms stamps — same-ms clock resolution cannot flip a strict > filter
        const later = new Date(Date.parse(since) + 5).toISOString()
        await h.db.execute('UPDATE projects SET title = ?, updated_at = ? WHERE id = ?', ['S06 delta (patched)', later, pid])
        const qnId = crypto.randomUUID()
        await h.db.execute("INSERT INTO quick_notes (id, user_id, kind, title, content, created_at, updated_at) VALUES (?, ?, 'note', 'S06 sticky', 'text', ?, ?)", [qnId, h.userId, later, later])
        const second = (await (await pull(h, `?since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        expect(second.upserts.projects).toHaveLength(1)
        expect(second.upserts.projects![0]!.title).toBe('S06 delta (patched)')
        expect(second.upserts.quick_notes).toHaveLength(1)
        for (const quiet of ['dev_tasks', 'sprints', 'strategies', 'sadhana_tasks', 'note_folders', 'vault_notes']) {
          expect(second.upserts[quiet], quiet).toBeUndefined()
        }
        expect(second.upserts.tags).toHaveLength(1) // whole sets ride every pull's first page
        expect(second.upserts.sync_state_markers).toHaveLength(1)
      })
    })

    it(`${kind}: strict since (the 5-second overlap is CLIENT-side) — a row stamped exactly at since is NOT served`, async () => {
      await withHarness(kind, async (h) => {
        const first = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        const since = first.server_time
        await seedSadhanaTask(h.db, h.userId, since) // updated_at EXACTLY == since
        const second = (await (await pull(h, `?scope=todo&since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        expect(second.upserts.sadhana_tasks).toBeUndefined()
      })
    })

    it(`${kind}: paging — the 500-row cap, stable order, fixed server_time, whole sets on page 1 only, exact union`, async () => {
      await withHarness(kind, async (h) => {
        const ids = new Set<string>()
        await h.db.transaction(async (tx) => {
          for (let i = 0; i < 502; i++) {
            const id = crypto.randomUUID()
            ids.add(id)
            const now = NOW()
            tx.sql("INSERT INTO sadhana_tasks (id, user_id, quadrant, title, emoji, done, recurring, recur_config, position, progress, note, created_at, updated_at) VALUES (?, ?, 1, 'S06 page', '', 0, 0, '', 0, 'untouched', '', ?, ?)", [id, h.userId, now, now])
          }
        })
        const p1 = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        expect(p1.upserts.sadhana_tasks).toHaveLength(500)
        expect(p1.next_cursor).toBeTruthy()
        expect(p1.upserts.sadhana_quadrant_names).toBeDefined() // whole sets ride page 1
        expect(p1.tombstones).toEqual([]) // the walk did not finish → no tombstone phase
        // continuation pages repeat the pull's scope (and since, when the pull carries one)
        const p2 = (await (await pull(h, `?scope=todo&cursor=${encodeURIComponent(p1.next_cursor!)}`)).json()) as ChangesBody
        expect(p2.upserts.sadhana_tasks).toHaveLength(2)
        expect(p2.next_cursor).toBeNull()
        expect(p2.server_time).toBe(p1.server_time) // the cursor carries the pull's watermark
        expect(p2.upserts.sadhana_quadrant_names).toBeUndefined() // whole sets do NOT repeat
        const served = [...p1.upserts.sadhana_tasks!, ...p2.upserts.sadhana_tasks!].map((r) => r.id as string)
        expect(served).toHaveLength(502)
        expect(new Set(served).size).toBe(502)
        expect(new Set(served)).toEqual(ids) // exact union, no dup, no loss
      })
    })

    it(`${kind}: tombstone paging + since filter + ordering`, async () => {
      await withHarness(kind, async (h) => {
        const first = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        const since = first.server_time
        await seedSadhanaTask(h.db, h.userId, new Date(Date.parse(since) + 5).toISOString()) // strictly AFTER the watermark (same-ms clock resolution cannot flip this)
        const base = Date.parse(since) + 1 // strictly AFTER the watermark → since-filtered in (strict >)
        await h.db.transaction(async (tx) => {
          for (let i = 0; i < 501; i++) {
            tx.sql('INSERT INTO sync_tombstones (id, user_id, entity, entity_id, deleted_at) VALUES (?, ?, ?, ?, ?)', [
              crypto.randomUUID(), h.userId, 'sadhana_task', crypto.randomUUID(), new Date(base + i).toISOString(),
            ])
          }
        })
        const p1 = (await (await pull(h, `?scope=todo&since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        expect(p1.upserts.sadhana_tasks).toHaveLength(1)
        expect(p1.tombstones).toHaveLength(499) // 500 budget − 1 upsert row
        expect(p1.next_cursor).toBeTruthy()
        const p2 = (await (await pull(h, `?scope=todo&since=${encodeURIComponent(since)}&cursor=${encodeURIComponent(p1.next_cursor!)}`)).json()) as ChangesBody
        expect(p2.tombstones).toHaveLength(2)
        expect(p2.next_cursor).toBeNull()
        const all = [...p1.tombstones, ...p2.tombstones]
        expect(all).toHaveLength(501)
        expect(new Set(all.map((t) => t.entity_id)).size).toBe(501)
        for (let i = 1; i < all.length; i++) expect(all[i].deleted_at >= all[i - 1].deleted_at).toBe(true)
      })
    })

    it(`${kind}: ETag/304 — over the data payload, stable across identical pulls, invalidated by change, per-scope`, async () => {
      await withHarness(kind, async (h) => {
        await seedFull(h)
        const r1 = await pull(h, '?scope=todo')
        const tag1 = r1.headers.get('ETag')
        expect(tag1).toBeTruthy()
        const r2 = await pull(h, '?scope=todo')
        expect(r2.headers.get('ETag')).toBe(tag1)
        const r304 = await pull(h, '?scope=todo', { 'If-None-Match': tag1! })
        expect(r304.status).toBe(304)
        expect(r304.headers.get('ETag')).toBe(tag1)
        const since = ((await r1.json()) as ChangesBody).server_time
        await seedQuickNote(h.db, h.userId)
        const r3 = await pull(h, `?scope=notes&since=${encodeURIComponent(since)}`)
        expect(r3.status).toBe(200)
        expect(r3.headers.get('ETag')).not.toBe(tag1) // different scope → different data → different validator
      })
    })

    it(`${kind}: the field allow-list — the exact key set of every collection; machinery keys never appear`, async () => {
      await withHarness(kind, async (h) => {
        await seedFull(h)
        await seedTombstone(h.db, h.userId, 'project', crypto.randomUUID(), NOW())
        const body = (await (await pull(h, '')).json()) as ChangesBody
        const expected: Record<string, string[]> = {
          projects: ['id', 'user_id', 'title', 'description', 'type', 'status', 'sort_order', 'latest_note', 'progress_percent', 'archived_state', 'client_name', 'due_date', 'reminders_enabled', 'folder_id', 'logo_path', 'cover_shot_id', 'pinned_at', 'created_at', 'updated_at', 'deleted_at', 'last_checked_at'], // P&T D1: the check-in stamp joins the delta field list (carried whenever the row's updated_at moves)
          dev_tasks: ['id', 'project_id', 'title', 'status', 'priority', 'category_id', 'sprint_id', 'sort_order', 'created_at', 'done_at', 'start_at', 'end_at', 'search_tags', 'updated_at', 'due_at', 'due_origin_at'],
          sprints: ['id', 'project_id', 'name', 'started_at', 'ended_at', 'created_at', 'is_draft', 'version', 'description', 'status', 'emoji', 'due_at', 'due_origin_at', 'updated_at', 'strategy_id'],
          strategies: ['id', 'project_id', 'name', 'description', 'priority', 'status', 'emoji', 'sort_order', 'created_at', 'updated_at'],
          sadhana_tasks: ['id', 'user_id', 'quadrant', 'title', 'emoji', 'fuzzy', 'due_date', 'due_time', 'done', 'deleted_at', 'pinned', 'cleared_at', 'position', 'progress', 'note', 'recurring', 'recur_type', 'recur_config', 'recur_last', 'created_at', 'updated_at'],
          quick_notes: ['id', 'user_id', 'kind', 'title', 'content', 'deleted_at', 'created_at', 'updated_at', 'project_id', 'sort_order', 'color', 'note_date', 'sticky', 'done'],
          note_folders: ['id', 'user_id', 'parent_id', 'name', 'sort_order', 'created_at', 'updated_at', 'icon'],
          vault_notes: ['id', 'user_id', 'folder_id', 'title', 'content', 'tags', 'starred', 'deleted_at', 'created_at', 'updated_at', 'icon', 'sort_order'],
          tags: ['id', 'user_id', 'name', 'color', 'usage_count', 'created_at'],
          categories: ['id', 'user_id', 'name', 'color_fill', 'color_text', 'is_archived', 'created_at'],
          project_categories: ['project_id', 'category_id'],
          project_tags: ['project_id', 'tag_id'],
          dev_task_tags: ['task_id', 'tag_id'],
          dev_task_deps: ['blocker_task_id', 'blocked_task_id', 'created_at'],
          project_archives: ['id', 'project_id', 'title', 'status', 'priority', 'category_id', 'sprint_id', 'done_at', 'original_created_at', 'archived_at', 'tags', 'sprint_name_snapshot'],
          screenshots: ['id', 'project_id', 'github_path', 'mime_type', 'caption', 'created_at', 'resolved', 'task_id', 'bytes', 'filename', 'updated_at'], // M21 (0078): the whole set gains the stamp column (the additive JSON-key class — pre-M21 desktops' pinned cols ignore it)
          spark_folders: ['id', 'user_id', 'name', 'sort_order', 'created_at', 'icon', 'color_fill', 'color_text', 'banner_path'],
          sadhana_tags: ['task_id', 'tag'],
          sadhana_updates: ['id', 'task_id', 'text', 'created_at'],
          sadhana_recur_history: ['id', 'task_id', 'completed_on', 'created_at'],
          sadhana_quadrant_names: ['user_id', 'quadrant', 'name', 'subtitle', 'icon_id', 'accent_color'],
          sync_state_markers: ['marker', 'updated_at', 'quadrant_order'],
        }
        // P&T D1: the check-in's own whole set — one row per live project, two
        // keys, riding the projects scope's first page (the convergence channel
        // for check-in-only moves that never touch updated_at).
        expect(body.upserts.project_checkins).toBeDefined()
        for (const row of body.upserts.project_checkins!) {
          expect(Object.keys(row).sort()).toEqual(['id', 'last_checked_at'])
        }
        for (const [table, keys] of Object.entries(expected)) {
          expect(body.upserts[table], table).toBeDefined()
          for (const row of body.upserts[table]!) {
            expect(Object.keys(row).sort(), table).toEqual([...keys].sort())
          }
        }
        for (const t of body.tombstones) expect(Object.keys(t).sort()).toEqual(['deleted_at', 'entity', 'entity_id'])
        // the deep scan: no machinery key can ever appear (users/invites/sessions/mcp)
        const seen: string[] = []
        const walkKeys = (v: unknown): void => {
          if (Array.isArray(v)) return v.forEach(walkKeys)
          if (v && typeof v === 'object') {
            for (const [k, val] of Object.entries(v)) {
              seen.push(k)
              walkKeys(val)
            }
          }
        }
        walkKeys(body)
        expect(seen.filter((k) => /password|hash|token|secret|invite|session|email|telegram|mcp/i.test(k))).toEqual([])
      })
    })

    it(`${kind}: the marker pseudo-collection — legacy order readable, rename + reorder stamp it, order travels`, async () => {
      await withHarness(kind, async (h) => {
        // legacy user: no marker row, but a pre-0075 custom order — still served
        await h.db.execute("UPDATE users SET sadhana_quadrant_order = '2,1,4,3' WHERE id = ?", [h.userId])
        const first = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        const marker = first.upserts.sync_state_markers![0]! as { marker: string; updated_at: string | null; quadrant_order: string }
        expect(marker).toEqual({ marker: 'sadhana_quadrants', updated_at: null, quadrant_order: '2,1,4,3' })
        // a rename stamps the marker (the real route)
        const ren = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/1`, { method: 'PATCH', headers: h.headers, body: JSON.stringify({ name: 'Q One' }) })
        expect(ren.status).toBe(200)
        const second = (await (await pull(h, `?scope=todo&since=${encodeURIComponent(first.server_time)}`)).json()) as ChangesBody
        const stamped = second.upserts.sync_state_markers![0]! as { marker: string; updated_at: string | null; quadrant_order: string }
        expect(stamped.updated_at).toBeTruthy()
        expect(stamped.updated_at! > first.server_time).toBe(true)
        // a reorder changes the order VALUE through the same pseudo-row
        const reor = await h.app.request(`${ORIGIN}/api/sadhana/quadrants/reorder`, { method: 'POST', headers: h.headers, body: JSON.stringify({ ids: [4, 3, 2, 1] }) })
        expect(reor.status).toBe(200)
        const third = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        expect((third.upserts.sync_state_markers![0]! as { quadrant_order: string }).quadrant_order).toBe('4,3,2,1')
      })
    })

    it(`${kind}: the check-in convergence law — a last_checked_at-only move rides the whole set, never the delta (P&T D1)`, async () => {
      await withHarness(kind, async (h) => {
        const pid = await seedProject(h.db, h.userId)
        const first = (await (await pull(h, '?scope=projects')).json()) as ChangesBody
        const since = first.server_time
        expect(first.upserts.project_checkins).toBeDefined()
        // the seeded project rides the whole set with a NULL stamp (never opened)
        const seeded = first.upserts.project_checkins!.find((r) => r.id === pid)
        expect(seeded).toBeDefined()
        expect(seeded!.last_checked_at ?? null).toBeNull()
        // a check-in stamps ONLY last_checked_at — updated_at must NOT move
        // (a check-in is not a content change; the 14-day reminder would reset
        // on every sync otherwise). Stamp it directly: the serve side is the
        // contract under test (the POST route's own behavior is pinned in
        // projects-tasks-dashboard.test.ts).
        const stamp = '2026-12-25T10:00:00.000Z'
        await h.db.execute('UPDATE projects SET last_checked_at = ? WHERE id = ?', [stamp, pid])
        const second = (await (await pull(h, `?scope=projects&since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        // the delta walk stays STRICT on updated_at: the row does NOT ride
        // the projects delta (no content change happened)
        expect((second.upserts.projects ?? []).map((r) => r.id)).not.toContain(pid)
        // the whole set carries the new stamp anyway — the convergence channel
        expect(second.upserts.project_checkins!.find((r) => r.id === pid)?.last_checked_at).toBe(stamp)
        // the delta field list carries the stamp too when a REAL content edit
        // moves updated_at (the field-list addition arm)
        const later = new Date(Date.now() + 60_000).toISOString()
        await h.db.execute('UPDATE projects SET title = ?, updated_at = ? WHERE id = ?', ['S06 delta (checked)', later, pid])
        const third = (await (await pull(h, `?scope=projects&since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        const row = third.upserts.projects!.find((r) => r.id === pid)
        expect(row?.last_checked_at).toBe(stamp)
      })
    })

    it(`${kind}: the idempotent-create + tombstone round-trip (the §8.2.6 pair)`, async () => {
      await withHarness(kind, async (h) => {
        const first = (await (await pull(h, '?scope=todo')).json()) as ChangesBody
        const since = first.server_time
        const clientId = crypto.randomUUID()
        const create = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ id: clientId, quadrant: 2, title: 'S06 delta round-trip' }) })
        expect(create.status).toBe(201)
        const replay = await h.app.request(`${ORIGIN}/api/sadhana/tasks`, { method: 'POST', headers: h.headers, body: JSON.stringify({ id: clientId, quadrant: 2, title: 'S06 delta round-trip' }) })
        expect(replay.status).toBe(200)
        expect(await replay.json()).toEqual(await create.json()) // the SAME body (the replay answers the original success)
        const afterCreate = (await (await pull(h, `?scope=todo&since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        const rows = afterCreate.upserts.sadhana_tasks!
        expect(rows.map((r) => r.id)).toEqual([clientId]) // exactly one row — the replay created nothing
        expect(rows[0]!.title).toBe('S06 delta round-trip')
        // the delete → the tombstone + the trashed row in ONE page
        const del = await h.app.request(`${ORIGIN}/api/sadhana/tasks/${clientId}`, { method: 'DELETE', headers: h.headers })
        expect(del.ok).toBe(true)
        const afterDelete = (await (await pull(h, `?scope=todo&since=${encodeURIComponent(since)}`)).json()) as ChangesBody
        expect(afterDelete.upserts.sadhana_tasks).toHaveLength(1)
        expect(afterDelete.upserts.sadhana_tasks![0]!.deleted_at).toBeTruthy() // the row rides as trash, not gone
        expect(afterDelete.tombstones).toEqual([{ entity: 'sadhana_task', entity_id: clientId, deleted_at: afterDelete.upserts.sadhana_tasks![0]!.deleted_at }])
      })
    })

    it(`${kind}: a whole set that empties out is served as [] (the delete-the-last-tag pull)`, async () => {
      await withHarness(kind, async (h) => {
        const tagId = await seedTag(h.db, h.userId)
        const first = (await (await pull(h, '?scope=kanban')).json()) as ChangesBody
        expect(first.upserts.tags).toHaveLength(1)
        const del = await h.app.request(`${ORIGIN}/api/tags/${tagId}`, { method: 'DELETE', headers: h.headers })
        expect(del.ok).toBe(true)
        const second = (await (await pull(h, `?scope=kanban&since=${encodeURIComponent(first.server_time)}`)).json()) as ChangesBody
        expect(second.upserts.tags).toEqual([])
      })
    })

    it(`${kind}: rate limit — 60/60s, the 61st within one window 429s`, async () => {
      await withHarness(kind, async (h) => {
        for (let i = 0; i < 60; i++) {
          const res = await pull(h, '?scope=ideas')
          expect(res.status).toBeLessThan(400)
        }
        const over = await pull(h, '?scope=ideas')
        expect(over.status).toBe(429)
        expect((await over.json() as { error: string }).error).toBe('rate_limited')
      })
    })
  }

  it('node: migration backward-compat — a schema-0073 DB upgraded by the real runner to 0074+0075 serves the endpoint', async () => {
    // The production upgrade path: a D1 at 0073 (pre-desktop-port) applies the
    // additive 0074/0075 and the S06 code reads them. The migration runner is
    // file-level SQL (adapter-independent) — the D1-style adapter reads the same
    // schema shape its own battery covers.
    const dir = mkdtempSync(join(tmpdir(), 'hibana-s06-upgrade-'))
    try {
      const path = join(dir, 'test.db')
      const full = join(process.cwd(), 'migrations')
      const subset = join(dir, 'migrations')
      mkdirSync(subset)
      for (const f of readdirSync(full)) {
        if (!f.endsWith('.sql')) continue
        const n = Number.parseInt(f.slice(0, 4), 10)
        if (Number.isFinite(n) && n <= 73) copyFileSync(join(full, f), join(subset, f))
      }
      applyMigrations(path, subset) // the DB a pre-S04 prod deploy would have
      applyMigrations(path, full) // + 0074 + 0075 by the real runner (the upgrade)
      const adapter = createSqliteDb(path)
      try {
        const app = createApp({ db: adapter, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
        const userId = await makeUser(adapter)
        await adapter.execute('INSERT INTO sync_tombstones (id, user_id, entity, entity_id, deleted_at) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), userId, 'project', crypto.randomUUID(), NOW()])
        const token = await createSession(adapter, userId)
        const res = await app.request(`${ORIGIN}/api/sync/changes?scope=projects`, { headers: { Cookie: `__Host-hibana_session=${token}` } })
        expect(res.status).toBe(200)
        const body = (await res.json()) as ChangesBody
        expect(body.tombstones).toHaveLength(1)
        expect(body.next_cursor).toBeNull()
      } finally {
        adapter.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
