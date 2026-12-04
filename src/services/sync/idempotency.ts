// src/services/sync/idempotency.ts — the client-supplied create-id guard
// (HIBANA-DESKTOP-SPEC.md §8.2.2, session S05).
//
// ONE job: answer "does this table already hold a row with the client-chosen id,
// and whose is it?" for every create that accepts an optional `id`. The contract
// (spec §8.2.2, the §15A S05 exit check):
//   • 'mine'    → the create answers 200 with the SAME body shape the fresh create
//                 returned (the offline outbox replay: the response was lost on a
//                 blip, the queue retries, the row is already there — never a 500
//                 on the primary key, never a second row).
//   • 'foreign' → the id belongs to ANOTHER user: the ownership-failure result
//                 (id_conflict 409 — the projects create's own precedent, the only
//                 pre-S05 implementation of this exact pattern). Never confirms
//                 existence: the verdict is the same error whether the foreign row
//                 exists or not.
//   • 'absent'  → no row holds the id: the create proceeds exactly as before
//                 (absent id → behavior byte-identical, the third exit check).
//
// Scoping: the create-id families split into three shapes — rows that carry
// user_id directly (sadhana_tasks, quick_notes, vault_notes, note_folders,
// spark_folders), project-scoped rows (dev_tasks, sprints, strategies — user
// through the projects join), and the task-scoped journal rows (sadhana_updates —
// user through the sadhana_tasks join). The scope picks the lookup; the table
// name is a route-side literal that TS keeps honest at the call site.
//
// Layer law: a SERVICE — a read helper routes call after their zod validation;
// no route imports (the tombstones.ts doctrine). Plain SELECT, no transaction —
// the guard is a read; the race it cannot close (two concurrent replays of the
// same id) collapses onto the PK constraint, and the outbox drains
// one-in-flight FIFO by design.

import type { Db } from '../../db/types'

export type IdempotencyVerdict = 'absent' | 'mine' | 'foreign'

export type IdScope = 'user' | 'project' | 'task'

const LOOKUP: Record<IdScope, (table: string) => string> = {
  user: (t) => `SELECT user_id FROM ${t} WHERE id = ?`,
  project: (t) => `SELECT p.user_id AS user_id FROM ${t} x JOIN projects p ON p.id = x.project_id WHERE x.id = ?`,
  task: () => 'SELECT t.user_id AS user_id FROM sadhana_updates u JOIN sadhana_tasks t ON t.id = u.task_id WHERE u.id = ?',
}

/** The one-question read: does `table` hold `id`, and is it `userId`'s row? */
export async function idempotencyVerdict(db: Db, table: string, id: string, userId: string, scope: IdScope = 'user'): Promise<IdempotencyVerdict> {
  const rows = await db.query<{ user_id: string }>(LOOKUP[scope](table), [id])
  if (!rows.length) return 'absent'
  return rows[0].user_id === userId ? 'mine' : 'foreign'
}
