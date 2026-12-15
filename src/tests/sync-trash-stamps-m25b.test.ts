// src/tests/sync-trash-stamps-m25b.test.ts — the D-06 settings family round's
// web half (M25b, the owner's four-part order part C's first build slice): the
// two AP-32 null-out seams in settings.ts's trash purge/empty arms gain the S05
// stamp (`UPDATE quick_notes SET project_id = NULL, updated_at = ?`). The audit
// (docs/audits/2026-12-15-settings-family-audit.md §3) found both sweeps were
// the tree's ONLY unstamped null-outs — every sibling stamps (categories.ts:192,
// projects/index.ts:659, vault/folders.ts:188, mcp/undo.ts:247/:264) — and
// quick_notes is a DELTA family (delta-collections.ts:112), so a desktop holding
// an attached note never learned the attach was gone: the note's attach chip
// pointed at a purged project forever (until the note's own next edit). This
// battery is the round's own proof, the sync-detail-stamps-m21.test.ts harness
// shape verbatim (both adapters).
//
// The two arms (the spec's battery, docs/specs/d06-settings-family.md §2):
//   • the PURGE arm — after POST /api/settings/trash/purge of a soft-deleted
//     project with attached notes, the swept notes' updated_at moves past a
//     pre-pull watermark AND the delta re-serves them (project_id null on the
//     wire); a quiet attached note is NOT re-served; the answer keeps the wire's
//     own {ok,kind,id} shape.
//   • the EMPTY arm — POST /api/settings/trash/empty sweeps every attached note
//     of every purged project stamped the same way; the delta re-serves them;
//     the answer keeps the wire's own {ok,purgedProjects,purgedNotes,purgedTodos}
//     shape (the LOCAL counts the DELETEs produced).

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeTestD1Db, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import type { Db } from '../db/types'

const ORIGIN = 'http://local.test'

type AdapterKind = 'node' | 'd1'

interface ChangesBody {
  server_time: string
  upserts: Record<string, Record<string, unknown>[]>
  tombstones: { entity: string; entity_id: string; deleted_at: string }[]
  next_cursor: string | null
}

interface Harness {
  db: Db
  app: ReturnType<typeof createApp>
  userId: string
  headers: Record<string, string>
  close(): void
}

async function makeAuthedHarness(kind: AdapterKind): Promise<Harness> {
  const t = kind === 'node' ? makeTestDb() : makeTestD1Db()
  const app = createApp({ db: t.db, isProd: false, github: { owner: 'x', repo: 'y', token: '' }, emailKey: undefined, assets: undefined })
  const userId = await makeUser(t.db)
  const token = await createSession(t.db, userId)
  return {
    db: t.db, app, userId,
    headers: { Cookie: `__Host-hibana_session=${token}`, 'Content-Type': 'application/json', Origin: ORIGIN },
    close: t.close,
  }
}

// --- seeds -----------------------------------------------------------------------------------

/** A live project via the real create route (the returned row's own status). */
async function seedProject(h: Harness, title: string): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/projects`, { method: 'POST', headers: h.headers, body: JSON.stringify({ title }) })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

/** A sticky note attached to a project via the real create route (project_id set). */
async function seedAttachedNote(h: Harness, projectId: string, content: string): Promise<string> {
  const res = await h.app.request(`${ORIGIN}/api/notes`, {
    method: 'POST', headers: h.headers,
    body: JSON.stringify({ kind: 'note', content, project_id: projectId }),
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

/** Soft-delete a project through its own delete route — deleted_at set, the trash panel's row. */
async function trashProject(h: Harness, projectId: string): Promise<void> {
  const res = await h.app.request(`${ORIGIN}/api/projects/${projectId}`, { method: 'DELETE', headers: h.headers })
  expect(res.status).toBe(200)
  expect(((await res.json()) as { soft: boolean }).soft).toBe(true)
}

/** The deterministic-stamp tick: consecutive writes must differ for `>` assertions. */
const tick = () => new Promise((r) => setTimeout(r, 6))

async function pull(h: Harness, query: string): Promise<ChangesBody> {
  const res = await h.app.request(`${ORIGIN}/api/sync/changes${query}`, { headers: h.headers })
  expect(res.status).toBe(200)
  return (await res.json()) as ChangesBody
}

async function noteRow(h: Harness, id: string): Promise<{ project_id: string | null; updated_at: string }> {
  const rows = await h.db.query<{ project_id: string | null; updated_at: string }>(
    'SELECT project_id, updated_at FROM quick_notes WHERE id = ?',
    [id],
  )
  return rows[0]
}

const adapters: AdapterKind[] = ['node', 'd1']

// --- the battery -----------------------------------------------------------------------------

describe.each(adapters)('trash purge/empty AP-32 stamps (M25b) — %s adapter', (kind) => {
  it('the purge sweep stamps the swept notes and the delta re-serves them past a pre-pull watermark', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const pid = await seedProject(h, 'swept source project')
      const pidLive = await seedProject(h, 'survives the purge — its attach is untouched')
      const sweptId = await seedAttachedNote(h, pid, 'the note whose attach dies with the project')
      const quietId = await seedAttachedNote(h, pidLive, 'never swept — its project lives')
      await trashProject(h, pid)

      const before = await noteRow(h, sweptId)
      expect(before.project_id).toBe(pid) // the attach exists pre-purge

      const page1 = await pull(h, '?scope=notes')
      expect(page1.upserts.quick_notes.length).toBeGreaterThanOrEqual(2)

      await tick()
      const res = await h.app.request(`${ORIGIN}/api/settings/trash/purge`, {
        method: 'POST', headers: h.headers,
        body: JSON.stringify({ kind: 'project', id: pid }),
      })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, kind: 'project', id: pid }) // the wire's own shape

      // THE SEAM: the swept note's row now carries NULL + a moved stamp
      const after = await noteRow(h, sweptId)
      expect(after.project_id).toBeNull()
      expect(Date.parse(after.updated_at)).toBeGreaterThan(Date.parse(before.updated_at))

      // THE DELTA RE-SERVES IT: the strict-since pull answers the swept row
      const page2 = await pull(h, `?scope=notes&since=${encodeURIComponent(page1.server_time)}`)
      const served = page2.upserts.quick_notes ?? []
      const sweptAgain = served.find((n) => n.id === sweptId)
      expect(sweptAgain).toBeDefined() // without the stamp this pull would NOT carry it
      expect(sweptAgain!.project_id).toBeNull()
      expect(Date.parse(String(sweptAgain!.updated_at))).toBeGreaterThan(Date.parse(page1.server_time))
      // the quiet note is not re-served (nothing moved on it)
      expect(served.find((n) => n.id === quietId)).toBeUndefined()
    } finally {
      h.close()
    }
  })

  it('the empty sweep stamps the same way for every purged project, and the answer keeps the counts shape', async () => {
    const h = await makeAuthedHarness(kind)
    try {
      const pidA = await seedProject(h, 'emptied project A')
      const pidB = await seedProject(h, 'emptied project B')
      const pidLive = await seedProject(h, 'survives the empty — its attach is untouched')
      const sweptA = await seedAttachedNote(h, pidA, 'attach on A')
      const sweptB = await seedAttachedNote(h, pidB, 'attach on B')
      const quietId = await seedAttachedNote(h, pidLive, 'its project survives — never swept')
      await trashProject(h, pidA)
      await trashProject(h, pidB)

      const page1 = await pull(h, '?scope=notes')
      await tick()
      const res = await h.app.request(`${ORIGIN}/api/settings/trash/empty`, { method: 'POST', headers: h.headers })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, purgedProjects: 2, purgedNotes: 0, purgedTodos: 0 }) // 2 trashed projects, 0 trashed notes — the counts the LOCAL DELETEs produced

      for (const id of [sweptA, sweptB]) {
        const row = await noteRow(h, id)
        expect(row.project_id).toBeNull() // both swept
        expect(Date.parse(row.updated_at)).toBeGreaterThan(Date.parse(page1.server_time))
      }
      const quiet = await noteRow(h, quietId)
      expect(quiet.project_id).toBe(pidLive) // the surviving project's attach is untouched
      expect(Date.parse(quiet.updated_at)).toBeLessThan(Date.parse(page1.server_time) + 1) // its stamp never moved

      // the delta re-serves BOTH swept rows in ONE pull (the one sweep's one stamp)
      const page2 = await pull(h, `?scope=notes&since=${encodeURIComponent(page1.server_time)}`)
      const served = page2.upserts.quick_notes ?? []
      const servedIds = served.map((n) => String(n.id))
      expect(servedIds).toContain(sweptA)
      expect(servedIds).toContain(sweptB)
      expect(servedIds).not.toContain(quietId) // the quiet attach never moved
      for (const row of served) expect(row.project_id).toBeNull()
    } finally {
      h.close()
    }
  })
})
