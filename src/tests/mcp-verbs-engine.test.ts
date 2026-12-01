// src/tests/mcp-verbs-engine.test.ts — MCP v2 Phase 1: the verb-matrix engine
// suite (HIBANA-MCP-TOKENS-SPEC.md §10 + §15 "Unit — Engine v2").
//
// Pins, in order:
//   1. normalizeVerbs — the pure normalizer's whole table (unknowns dropped,
//      T1 dependencies DOWN never up, §7.3 availability, fail-closed on
//      garbage) + the never-more-permissive property over a representative
//      input sweep.
//   2. The legacy derivation (T2) — areas_json + the v1 flags → the matrix,
//      including the deliberately-dropped v1 quirk (delete at read level).
//   3. Storage round-trips — serialize/parse + the real DB through
//      createGrant/updateGrant (both columns stay in sync on every EDIT).
//   4. authorize()'s full area × kind × verb × scope matrix, with the V8
//      semantics pinned exactly (soft delete ALWAYS needsApproval, hard delete
//      NEVER pends) and honest error codes (DELETE vs HARD_DELETE separated).
//   5. toolVisible()'s verb gating, including the V8-widened get_change_status.
//
// Pure engine tests run without a DB; the storage section rides the real
// migrations on node:sqlite (makeTestDb) — the same schema prod gets.

import { describe, it, expect } from 'vitest'
import { makeTestDb, makeUser } from './helpers'
import {
  normalizeVerbs,
  parseVerbsJson,
  serializeVerbs,
  matrixOf,
  deriveVerbsFromLegacy,
  areasViewOf,
  authorize,
  toolVisible,
  anySoftDelete,
  anyHardDelete,
  verbsOf,
} from '../services/mcp/engine'
import { parseGrant, createGrant, updateGrant, loadGrant } from '../services/mcp/grants'
import { MCP_AREAS, PRESET_VERBS, type McpArea, type McpGrant, type VerbInput } from '../services/mcp/types'
import type { Db } from '../db/types'

const NOW = new Date('2026-12-01T12:00:00.000Z')
const ALL_FALSE = { read: false, write: false, soft_delete: false, hard_delete: false, status_change: false }

function grantOf(verbs: VerbInput, over: Partial<McpGrant> = {}): McpGrant {
  const matrix = normalizeVerbs(verbs)
  return {
    id: 'g1', userId: 'u1', name: 'T',
    verbs: matrix, areas: areasViewOf(matrix),
    scope: 'all', projectIds: new Set<string>(),
    allowDelete: false, allowStatusChange: false,
    approval: 'direct', expiresAt: null, revokedAt: null,
    ...over,
  }
}

/** The §10 property: normalizeVerbs' output is never MORE permissive than its
 *  input — every true verb in the output was true in the input. */
function assertNotMorePermissive(input: VerbInput): void {
  const out = normalizeVerbs(input)
  for (const area of MCP_AREAS) {
    const inVerbs = input[area] ?? {}
    for (const verb of ['read', 'write', 'soft_delete', 'hard_delete', 'status_change'] as const) {
      if (out[area][verb]) {
        expect(inVerbs[verb], `${area}.${verb} surfaced without the input turning it on`).toBe(true)
      }
    }
  }
}

// --- 1. normalizeVerbs ------------------------------------------------------------------

describe('normalizeVerbs (the pure matrix normalizer)', () => {
  it('an empty input yields the all-closed matrix (fail closed)', () => {
    expect(normalizeVerbs(null)).toEqual(Object.fromEntries(MCP_AREAS.map((a) => [a, ALL_FALSE])))
    expect(normalizeVerbs({})).toEqual(Object.fromEntries(MCP_AREAS.map((a) => [a, ALL_FALSE])))
  })

  it('unknown areas and unknown verbs are dropped, never fatal', () => {
    const out = normalizeVerbs({ tasks: { read: true }, billing: { read: true }, notes: { read: true, teleport: true } } as never)
    expect((out as Record<string, unknown>).billing).toBeUndefined()
    expect(out.tasks.read).toBe(true)
    expect(out.notes.read).toBe(true)
    expect((out.notes as unknown as Record<string, unknown>).teleport).toBeUndefined()
    expect(out.notes.hard_delete).toBe(false)
  })

  it('non-boolean verb values are dropped (only literal true turns a verb on)', () => {
    const out = normalizeVerbs({ tasks: { read: 'yes', write: 1, soft_delete: 'true' } } as never)
    expect(out.tasks).toEqual(ALL_FALSE)
  })

  it('T1 dependencies enforced DOWN never up: write without read is dropped, not read auto-raised', () => {
    const out = normalizeVerbs({ tasks: { write: true } })
    expect(out.tasks).toEqual(ALL_FALSE) // write dropped, read NOT auto-checked
    const out2 = normalizeVerbs({ tasks: { read: true, soft_delete: true } })
    expect(out2.tasks).toEqual({ ...ALL_FALSE, read: true }) // soft_delete needs write
    const out3 = normalizeVerbs({ tasks: { read: true, hard_delete: true } })
    expect(out3.tasks).toEqual({ ...ALL_FALSE, read: true }) // hard_delete needs write
    // the full correct chain passes untouched
    const ok = normalizeVerbs({ ideas: { read: true, write: true, soft_delete: true, hard_delete: true } })
    expect(ok.ideas).toEqual({ ...ALL_FALSE, read: true, write: true, soft_delete: true, hard_delete: true })
  })

  it('§7.3 availability: projects can never hold hard_delete (V9); calendar/tags are read-only', () => {
    const p = normalizeVerbs({ projects: { read: true, write: true, soft_delete: true, hard_delete: true } })
    expect(p.projects.hard_delete).toBe(false)
    expect(p.projects.soft_delete).toBe(true)
    const cal = normalizeVerbs({ calendar: { read: true, write: true, soft_delete: true, hard_delete: true } })
    expect(cal.calendar).toEqual({ ...ALL_FALSE, read: true })
    const tags = normalizeVerbs({ tags: { read: true, write: true } })
    expect(tags.tags).toEqual({ ...ALL_FALSE, read: true })
  })

  it('status_change exists ONLY on projects (S3)', () => {
    const out = normalizeVerbs({ tasks: { read: true, write: true, status_change: true }, projects: { read: true, write: true, status_change: true } })
    expect(out.tasks.status_change).toBe(false)
    expect(out.projects.status_change).toBe(true)
  })

  it('the never-more-permissive property holds over the representative sweep', () => {
    const sweep: VerbInput[] = [
      { tasks: { read: true, write: true, soft_delete: true, hard_delete: true } },
      { projects: { read: true, write: true, hard_delete: true, status_change: true } },
      { calendar: { read: true, write: true, soft_delete: true } },
      { sticky: { read: true, write: true, soft_delete: true, hard_delete: true } },
      { notes: { write: true, hard_delete: true } },
      { ideas: { soft_delete: true } },
      { tags: { write: true, hard_delete: true } },
      PRESET_VERBS.full,
      PRESET_VERBS.kanban,
      PRESET_VERBS.readonly,
    ]
    for (const input of sweep) assertNotMorePermissive(input)
  })

  it('corrupt verbs_json parses to null → the caller falls back to the legacy derivation (fail closed)', () => {
    expect(parseVerbsJson(null)).toBeNull()
    expect(parseVerbsJson('{"tasks":')).toBeNull()
    expect(parseVerbsJson('[]')).toBeNull()
    expect(parseVerbsJson('"tasks"')).toBeNull()
    expect(parseVerbsJson('{"tasks": {"read": true}}')).not.toBeNull()
  })
})

// --- 2. the legacy derivation (T2) -------------------------------------------------------

describe('the v1 → v2 legacy derivation (T2, zero data rewrites)', () => {
  it('read → read; write → read+write; write-areas get soft_delete with allow_delete=1; read-only areas never do', () => {
    const v = deriveVerbsFromLegacy({ tasks: 'write', todo: 'read', notes: 'write' }, true, false)
    expect(v.tasks).toEqual({ ...ALL_FALSE, read: true, write: true, soft_delete: true })
    expect(v.todo).toEqual({ ...ALL_FALSE, read: true }) // read level: NO delete quirk (dropped)
    expect(v.notes).toEqual({ ...ALL_FALSE, read: true, write: true, soft_delete: true })
    expect(v.sticky).toEqual(ALL_FALSE) // the sticky area never existed in v1
    expect(v.tags).toEqual(ALL_FALSE)
  })

  it('allow_status_change=1 → projects.status_change, but only when the projects area is granted (v1 parity)', () => {
    const withArea = deriveVerbsFromLegacy({ projects: 'write' }, false, true)
    expect(withArea.projects.status_change).toBe(true)
    const withoutArea = deriveVerbsFromLegacy({ tasks: 'write' }, false, true)
    expect(withoutArea.projects.status_change).toBe(false)
    expect(withoutArea.projects).toEqual(ALL_FALSE)
  })

  it('calendar write degrades to calendar read (the derived view never exceeds §7.3)', () => {
    const v = deriveVerbsFromLegacy({ calendar: 'write' }, true, false)
    expect(v.calendar).toEqual({ ...ALL_FALSE, read: true })
  })

  it('matrixOf prefers verbs_json and falls back to the legacy derivation when NULL (corrupt included)', () => {
    const legacy = matrixOf({ verbs_json: null, areas_json: JSON.stringify({ tasks: 'write' }), allow_delete: 1, allow_status_change: 0 })
    expect(legacy.tasks.soft_delete).toBe(true)
    const stored = matrixOf({ verbs_json: JSON.stringify({ tasks: { read: true } }), areas_json: '{}', allow_delete: 1, allow_status_change: 0 })
    expect(stored.tasks).toEqual({ ...ALL_FALSE, read: true }) // stored matrix wins over the flags
    const corrupt = matrixOf({ verbs_json: '{oops', areas_json: JSON.stringify({ tasks: 'write' }), allow_delete: 0, allow_status_change: 0 })
    expect(corrupt.tasks).toEqual({ ...ALL_FALSE, read: true, write: true }) // fell back to legacy
  })

  it('parseGrant: a legacy row derives; a v2 row keeps its matrix AND keeps the areas view in sync', () => {
    const row = { id: 'g', user_id: 'u', name: 'T', areas_json: JSON.stringify({ projects: 'write', tasks: 'read' }), verbs_json: null as string | null, project_scope: 'all' as const, allow_delete: 1 as 0 | 1, allow_status_change: 1 as 0 | 1, approval_mode: 'direct' as const, expires_at: null, created_at: NOW.toISOString(), updated_at: NOW.toISOString(), revoked_at: null }
    const legacy = parseGrant(row)
    expect(verbsOf(legacy, 'projects')).toEqual({ ...ALL_FALSE, read: true, write: true, soft_delete: true, status_change: true })
    expect(verbsOf(legacy, 'tasks')).toEqual({ ...ALL_FALSE, read: true })
    expect(legacy.areas.projects).toBe('write')

    const v2 = parseGrant({ ...row, verbs_json: serializeVerbs(normalizeVerbs({ sticky: { read: true, write: true, soft_delete: true } })), areas_json: JSON.stringify({ projects: 'write' }) })
    expect(verbsOf(v2, 'sticky')).toEqual({ ...ALL_FALSE, read: true, write: true, soft_delete: true })
    expect(verbsOf(v2, 'projects')).toEqual(ALL_FALSE) // the stored matrix is the truth — the stale areas_json view is overridden
    expect(v2.areas).toEqual({ sticky: 'write' }) // the view derives FROM the matrix (both columns read consistently)
  })
})

// --- 3. storage round-trips ----------------------------------------------------------------

describe('verb-matrix storage round-trips (both columns stay in sync on every EDIT)', () => {
  it('createGrant with verbs writes verbs_json + the derived areas_json; loadGrant reads the same matrix back', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      const verbs: VerbInput = { tasks: { read: true, write: true, soft_delete: true }, notes: { read: true } }
      const gid = await createGrant(db, u, { name: 'T', verbs, scope: 'all', expiryDays: 0 })
      const row = (await db.query<{ verbs_json: string; areas_json: string }>('SELECT verbs_json, areas_json FROM mcp_grants WHERE id = ?', [gid]))[0]
      // the stored matrix normalizes identically
      expect(JSON.parse(row.verbs_json)).toEqual({ tasks: { read: true, write: true, soft_delete: true }, notes: { read: true } })
      // the v1 view stays in sync for old readers
      expect(JSON.parse(row.areas_json)).toEqual({ tasks: 'write', notes: 'read' })
      const g = await loadGrant(db, u, gid)
      expect(verbsOf(g!, 'tasks')).toEqual({ ...ALL_FALSE, read: true, write: true, soft_delete: true })
    } finally {
      close()
    }
  })

  it('updateGrant rewrites BOTH columns (a grant created through the v1 input path stores the derived matrix from day one)', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      const gid = await createGrant(db, u, { name: 'T', areas: { tasks: 'write' }, scope: 'all', allowDelete: true, expiryDays: 0 })
      // created through the legacy input path: the derived matrix is stored
      // immediately (every grant WRITE carries both columns — T2).
      const before = (await db.query<{ verbs_json: string | null }>('SELECT verbs_json FROM mcp_grants WHERE id = ?', [gid]))[0]
      expect(JSON.parse(before.verbs_json!)).toEqual({ tasks: { read: true, write: true, soft_delete: true } })
      // the v1-level EDIT path keeps both columns in sync (the flag now off)
      await updateGrant(db, u, gid, { name: 'T', areas: { tasks: 'write', notes: 'read' }, scope: 'all', allowDelete: false, expiryDays: 0 })
      const after = (await db.query<{ verbs_json: string; areas_json: string }>('SELECT verbs_json, areas_json FROM mcp_grants WHERE id = ?', [gid]))[0]
      expect(after.verbs_json).not.toBeNull()
      expect(JSON.parse(after.areas_json)).toEqual({ tasks: 'write', notes: 'read' })
      const g = await loadGrant(db, u, gid)
      expect(verbsOf(g!, 'tasks').soft_delete).toBe(false) // the flag was off on this edit
      expect(verbsOf(g!, 'notes').read).toBe(true)
    } finally {
      close()
    }
  })

  it('serialize → parse round-trip is lossless for every preset', () => {
    for (const preset of ['readonly', 'kanban', 'full'] as const) {
      const matrix = normalizeVerbs(PRESET_VERBS[preset])
      const back = parseVerbsJson(serializeVerbs(matrix))
      expect(back).toEqual(matrix)
    }
  })
})

// --- 4. authorize(): the full area × kind × verb × scope matrix ------------------------------

describe('authorize() v2 — every area × kind × verb × scope (V8 pinned)', () => {
  const kinds = ['read', 'write', 'soft_delete', 'hard_delete'] as const

  it('V8 PIN: soft_delete needsApproval is true under BOTH modes, for every writable area', () => {
    for (const area of MCP_AREAS.filter((a) => a !== 'calendar' && a !== 'tags') as McpArea[]) {
      for (const mode of ['direct', 'approval'] as const) {
        const g = grantOf({ [area]: { read: true, write: true, soft_delete: true } }, { approval: mode })
        expect(authorize(g, true, true, { kind: 'soft_delete', area }, { projectId: 'p1' }, NOW), `${area}/${mode}`)
          .toEqual({ ok: true, needsApproval: true })
      }
    }
  })

  it('V8 PIN: hard_delete needsApproval is false under BOTH modes, everywhere the verb can exist', () => {
    for (const area of ['tasks', 'todo', 'ideas', 'notes', 'sticky'] as const) {
      for (const mode of ['direct', 'approval'] as const) {
        const g = grantOf({ [area]: { read: true, write: true, hard_delete: true } }, { approval: mode })
        expect(authorize(g, true, true, { kind: 'hard_delete', area }, { projectId: 'p1' }, NOW), `${area}/${mode}`)
          .toEqual({ ok: true, needsApproval: false })
      }
    }
  })

  it('the error-code table: area closed → FORBIDDEN_AREA; verb missing → the honest per-verb code', () => {
    for (const area of MCP_AREAS) {
      // no verbs at all
      for (const kind of kinds) {
        expect(authorize(grantOf({}), true, true, { kind, area }, { projectId: 'p1' }, NOW), `${area}/${kind} closed`)
          .toEqual({ ok: false, code: 'FORBIDDEN_AREA' })
      }
      const writable = area !== 'calendar' && area !== 'tags'
      if (writable) {
        const rw = grantOf({ [area]: { read: true, write: true } })
        expect(authorize(rw, true, true, { kind: 'soft_delete', area }, { projectId: 'p1' }, NOW)).toEqual({ ok: false, code: 'DELETE_NOT_ALLOWED' })
        expect(authorize(rw, true, true, { kind: 'hard_delete', area }, { projectId: 'p1' }, NOW)).toEqual({ ok: false, code: 'HARD_DELETE_NOT_ALLOWED' })
      }
    }
    // status_change keeps its own code (S3)
    expect(authorize(grantOf({ projects: { read: true, write: true } }), true, true, { kind: 'status_change', area: 'projects' }, { projectId: 'p1' }, NOW))
      .toEqual({ ok: false, code: 'STATUS_CHANGE_NOT_ALLOWED' })
  })

  it('the full scope × area sweep: project-tied areas scope-check, global areas ride the verb', () => {
    for (const area of MCP_AREAS) {
      const projectTied = area === 'projects' || area === 'tasks'
      const g = grantOf({ [area]: { read: true } }, { scope: 'selected', projectIds: new Set(['A']) })
      const r = authorize(g, true, true, { kind: 'read', area }, { projectId: 'A' }, NOW)
      expect(r).toEqual({ ok: true, needsApproval: false })
      const out = authorize(g, true, true, { kind: 'read', area }, { projectId: 'B' }, NOW)
      if (projectTied) expect(out).toEqual({ ok: false, code: 'NOT_FOUND' })
      else expect(out).toEqual({ ok: true, needsApproval: false }) // global areas: the query filters
    }
  })
})

// --- 5. toolVisible() v2 -----------------------------------------------------------------------

describe('toolVisible() — the verb-gated tools/list filter', () => {
  it('delete_item (soft_delete) and hard_delete_item visibility per the verb matrix', () => {
    const none = grantOf({ tasks: { read: true, write: true } })
    expect(anySoftDelete(none)).toBe(false)
    expect(toolVisible(none, { area: null, kind: 'soft_delete' })).toBe(false)
    expect(toolVisible(none, { area: null, kind: 'hard_delete' })).toBe(false)

    const soft = grantOf({ tasks: { read: true, write: true, soft_delete: true } })
    expect(anySoftDelete(soft)).toBe(true)
    expect(anyHardDelete(soft)).toBe(false)
    expect(toolVisible(soft, { area: null, kind: 'soft_delete' })).toBe(true)
    expect(toolVisible(soft, { area: null, kind: 'hard_delete' })).toBe(false)

    const hard = grantOf({ notes: { read: true, write: true, hard_delete: true } })
    expect(anyHardDelete(hard)).toBe(true)
    expect(toolVisible(hard, { area: null, kind: 'soft_delete' })).toBe(false)
    expect(toolVisible(hard, { area: null, kind: 'hard_delete' })).toBe(true)
  })

  it('sticky tools ride the sticky area verbs; folder tools need notes/ideas write (the write kind)', () => {
    const g = grantOf({ sticky: { read: true }, notes: { read: true, write: true }, ideas: { read: true } })
    expect(toolVisible(g, { area: 'sticky', kind: 'read' })).toBe(true)
    expect(toolVisible(g, { area: 'sticky', kind: 'write' })).toBe(false)
    expect(toolVisible(g, { area: 'notes', kind: 'write' })).toBe(true)
    expect(toolVisible(g, { area: 'ideas', kind: 'write' })).toBe(false)
    expect(toolVisible(g, { area: 'tags', kind: 'read' })).toBe(false) // not granted
  })

  it('get_change_status (approvals): approval-mode OR any delete verb (V8 widened)', () => {
    expect(toolVisible(grantOf({ tasks: { read: true } }, { approval: 'approval' }), { area: null, kind: 'approvals' })).toBe(true)
    expect(toolVisible(grantOf({ tasks: { read: true } }), { area: null, kind: 'approvals' })).toBe(false)
    expect(toolVisible(grantOf({ tasks: { read: true, write: true, soft_delete: true } }), { area: null, kind: 'approvals' })).toBe(true)
    expect(toolVisible(grantOf({ tasks: { read: true, write: true, hard_delete: true } }), { area: null, kind: 'approvals' })).toBe(true)
  })
})

// --- 6. the serialized matrix shape (the persisted contract) --------------------------------------

describe('serializeVerbs (the persisted shape: sparse, only true verbs)', () => {
  it('stores only the on-verbs per area, and areas with none are omitted', () => {
    const m = normalizeVerbs({ tasks: { read: true, write: true }, sticky: { read: true } })
    expect(JSON.parse(serializeVerbs(m))).toEqual({ tasks: { read: true, write: true }, sticky: { read: true } })
    expect(serializeVerbs(normalizeVerbs({}))).toBe('{}')
  })

  it('the spec §7.2 example matrix normalizes and round-trips exactly', () => {
    const spec: VerbInput = {
      projects: { read: true, write: true, soft_delete: false, hard_delete: false, status_change: false },
      tasks: { read: true, write: true, soft_delete: true, hard_delete: false },
      todo: { read: false, write: false, soft_delete: false, hard_delete: false },
      ideas: { read: true, write: true, soft_delete: true, hard_delete: true },
      notes: { read: true, write: true, soft_delete: true, hard_delete: false },
      sticky: { read: true },
      calendar: { read: true },
      tags: { read: true },
    }
    const m = normalizeVerbs(spec)
    expect(m.ideas.hard_delete).toBe(true)
    expect(m.tasks.soft_delete).toBe(true)
    expect(m.sticky).toEqual({ ...ALL_FALSE, read: true })
    const back = parseVerbsJson(serializeVerbs(m))
    expect(back).toEqual(m)
  })
})

void ({} as unknown as Db) // keep the Db import tied to the storage section's typing
