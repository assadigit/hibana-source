import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth } from '../auth/middleware'
import { jsonBody } from '../lib/http'
import { errJson, ErrorCode } from '../lib/errors'
import type { Config, UserRow } from '../types'
import { PAPER_COLORS } from './quicknotes-helpers'

// Scratch Paper routes (WEB-2 — the Quick Notebook Expansion pack, SPEC §4.6 + §7):
// the account-level row behind WEB-1's surface. ONE row per account (user_id PK),
// whole-object upsert semantics — the canvas_elements LWW law verbatim, never a second
// sync framework:
//   · GET    → {content, color, updated_at, revision} — the row or the honest defaults
//              for an account that never wrote ({'', 'yellow', null, 0}; a READ never
//              creates the row);
//   · PUT/PATCH {content?, color?, updated_at?} → the whole-row replace with a
//              revision bump. Ownership is the authed user ONLY (rule 1: the user_id
//              is the PK and never client-suppliable — the body has no such field, so
//              Zod's strip drops any attempt). The T6 origin gate covers the writes
//              globally (app.ts).
//
// CONFLICT POLICY (D-W2-2, the canvas Q4-A precedent): `updated_at` is the CLIENT's edit
// moment when supplied (UTC ISO, rule 3) — the server stores it as-is, so a long-offline
// queued edit keeps its TRUE moment and a newer row on the server wins the compare. An
// incoming write applies only when its stamp is STRICTLY newer than the stored row's;
// an equal stamp (the queue's double-drain / beacon replay — the same op flushed twice)
// is an idempotent no-op, and an OLDER stamp is skipped (applied:false) — both answer
// 200 with the row's CURRENT truth so the losing writer can reconcile without a second
// fetch. `revision` bumps only on applied writes and breaks the same-millisecond tie a
// stamp-only compare cannot. Never a 409: the queue's flush drops 4xx items, and a lost
// LWW race is the established resolution, not an error.

// WEB-9 (the owner's warm-paper ask): 'paper' joins the palette — the warm-tinted
// paper white with blue rules. Single source: quicknotes-helpers' PAPER_COLORS
// (the settings modal's swatches + the JS PALETTE read the same names).
const SP_COLORS = PAPER_COLORS
// WEB-6 (the owner's pattern ask): the paper's ruling style — ruled lines (the
// original), a blue-squared checkered grid, or squared dots (wireframe paper).
// The pattern is part of the paper's OWN row (it paints with the content), not a
// users pref — same shape as color.
const SP_PATTERNS = ['lines', 'grid', 'dots'] as const

const putSchema = z.object({
  content: z.string().max(20_000).optional(), // the quick_notes content cap, one spelling
  color: z.enum(SP_COLORS).optional(),
  pattern: z.enum(SP_PATTERNS).optional(), // WEB-6: lines | grid | dots
  // The client's edit moment (the LWW key). Absent → the server stamps now (an online
  // debounced save), which is newer than any stored stamp and always applies.
  updated_at: z.iso.datetime({ offset: true }).optional(),
})

type PaperRow = { content: string; color: string; pattern: string; updated_at: string | null; revision: number }

export function scratchPaperRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  const readRow = async (userId: string): Promise<PaperRow | null> => {
    const rows = await cfg.db.query<PaperRow>(
      'SELECT content, color, pattern, updated_at, revision FROM scratch_papers WHERE user_id = ?',
      [userId],
    )
    return rows.length ? rows[0] : null
  }

  /** The whole-row replace: merge over the current row (or the born defaults), apply
   *  only when the LWW stamp is strictly newer, bump revision on the applied write. */
  const writeRow = async (user: UserRow, body: z.infer<typeof putSchema>) => {
    const prev = await readRow(user.id)
    const defaults: PaperRow = { content: '', color: 'yellow', pattern: 'lines', updated_at: null, revision: 0 }
    if (body.content === undefined && body.color === undefined && body.pattern === undefined) {
      // A field-less body carries no edit — answer the stored truth untouched (a
      // "touch" write would bump the stamp and reorder the whole-set serve for nothing).
      return { row: prev ?? defaults, applied: false }
    }
    const incoming = body.updated_at ?? new Date().toISOString()
    if (prev && prev.updated_at && incoming <= prev.updated_at) { // a NULL stamp (a pre-0083 NULL-pattern twin) always loses — the write applies
      // Older (a stale queued edit) or equal (a replay) — skip, answer the stored truth.
      return { row: prev, applied: false }
    }
    // WEB-6: a pre-0083 row has pattern NULL (SQLite's ALTER ADD COLUMN wrote NULL
    // before DEFAULT applied to it on D1's snapshot) — read it as the born 'lines'.
    const prevPattern = !prev?.pattern ? 'lines' : prev.pattern
    const next: PaperRow = {
      content: body.content ?? prev?.content ?? '',
      color: body.color ?? prev?.color ?? 'yellow',
      pattern: body.pattern ?? prevPattern,
      updated_at: incoming,
      revision: (prev?.revision ?? 0) + 1,
    }
    await cfg.db.execute(
      `INSERT INTO scratch_papers (user_id, content, color, pattern, updated_at, revision) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         content = excluded.content, color = excluded.color, pattern = excluded.pattern,
         updated_at = excluded.updated_at, revision = excluded.revision`,
      [user.id, next.content, next.color, next.pattern, next.updated_at, next.revision],
    )
    return { row: next, applied: true }
  }

  app.get('/', async (c) => {
    const row = await readRow(c.get('user').id)
    // No row yet → the honest defaults, not a 404: WEB-1's localStorage hydration and
    // the desktop mirror both treat "never written" as a valid, empty paper.
    if (row && !row.pattern) row.pattern = 'lines' // the pre-0083 row's NULL (above)
    return c.json(row ?? { content: '', color: 'yellow', pattern: 'lines', updated_at: null, revision: 0 })
  })

  app.put('/', async (c) => {
    const body = await jsonBody<z.infer<typeof putSchema>>(c, putSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const out = await writeRow(c.get('user'), body)
    return c.json({ ok: true, applied: out.applied, ...out.row })
  })

  // PATCH rides the same whole-row replace: the paper is ONE object, the body fields are
  // just the parts that moved this edit (the client always sends content+color together
  // — the offline op is the whole-object upsert; a field-less body is a read-only no-op).
  app.patch('/', async (c) => {
    const body = await jsonBody<z.infer<typeof putSchema>>(c, putSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const out = await writeRow(c.get('user'), body)
    return c.json({ ok: true, applied: out.applied, ...out.row })
  })

  return app
}
