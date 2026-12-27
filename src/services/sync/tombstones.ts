// src/services/sync/tombstones.ts — the desktop port's sync tombstone writer
// (HIBANA-DESKTOP-SPEC.md §8.2.1, session S04).
//
// ONE job: record "this row left its table" for the offline client's delta pull
// (S06's GET /api/sync/changes serves these rows as the tombstones array). Every
// delete path of a mirrored table calls writeTombstone INSIDE the same
// cfg.db.transaction as the DELETE itself — the delete and the tombstone commit
// or roll back together (spec §15A S04's exit check; the journalAgentTx
// precedent from MCP v2 Phase 2, same shape, same reason).
//
// Layer law: this is a SERVICE — a pure DB writer, no route imports (the
// journal.ts doctrine). The delete paths that call it live in routes/.
//
// Why the helper takes the Tx and never the Db: D1's transaction() is a queued
// batch — statements that bypass tx.sql() (a plain d1.prepare().run()) execute
// OUTSIDE the batch, i.e. in a SEPARATE transaction. A db-shaped helper would be
// same-transaction on Node (AsyncLocalStorage joins the open BEGIN) but NOT on
// D1 — the exact trap the exit check's "same transaction" wording exists for.
// Taking the Tx makes the atomicity structural: if the caller has no
// transaction, it must open one around delete + tombstone together.

import { uuid } from '../../lib/ids'
import type { Tx } from '../../db/types'

/** The tombstone grammar: the SINGULAR name of the table the row left (spec
 *  §8.2.1's entity vocabulary; S05 extends this union with the To-do/Notes/Ideas
 *  families). Compile-time membership keeps typos out of the ledger. */
export type TombstoneEntity =
  | 'dev_task' // dev_tasks: single delete, clear-done, MCP hard delete
  | 'dev_task_tag' // dev_task_tags: the label-unlink row (composite id "task:tag")
  | 'sprint' // sprints: sprint delete (planned/paused)
  | 'strategy' // strategies: strategy delete
  | 'tag' // tags: rename-collision merge, explicit merge, force-delete
  | 'category' // categories: hard delete (the archive flip keeps its row — no tombstone)
  | 'project_archive' // project_archives: permanent archive-row delete (+ MCP restore's row removal)
  | 'backlog_doc' // backlog_docs: plan-doc delete (spec §5.3 names it)
  | 'project' // projects: soft delete (single mechanism), spark force-delete, MCP delete cores
  // --- S05 (spec §8.2.1 "every delete path"; RECON §6.3–§6.6 + §7.4's whole-table
  // families get belt-and-braces tombstones — one mechanism for the client) ---
  | 'sadhana_task' // sadhana_tasks: soft delete, hard delete (satellites ride), archive purge, MCP cores
  | 'sadhana_update' // sadhana_updates: journal-note/entry deletes (whole-table family, belt-and-braces)
  | 'sadhana_recur_history' // recur-history clear (rows leave; the task's stamp fix is the delta signal)
  | 'sadhana_quadrant_name' // quadrant restore-default row delete (entity_id = the quadrant number)
  | 'quick_note' // quick_notes: soft delete + the move path's leave (single mechanism)
  | 'vault_note' // vault_notes: soft delete (trash) + purge from trash, MCP cores
  | 'note_folder' // note_folders: folder delete (subtree rows each get one)
  | 'spark_folder' // spark_folders: folder delete + MCP undo's folder-create removal
  | 'screenshot' // screenshots: gallery mass purge + single delete
  // --- M12 (the Tier-3 clients round's stamping half; RECON §39.2's recorded gap:
  // the two hard-DELETE routes in module.ts were bare — no tombstone write) ---
  | 'task' // tasks: the client-work hard delete (module.ts) — children ride the
  //          project cascade; only the explicit route writes one
  | 'payment' // payments: the client-work hard delete (module.ts)
  // --- M16 (the reports/hurdles family's stamping half; RECON §48's evaluation
  // verdict: hurdles' two hard-DELETE paths were bare) ---
  | 'hurdle' // hurdles: the blocker-list hard delete (core/hurdles.ts) + the
  //           MCP undo of an add_hurdle — children ride the project cascade;
  //           only the explicit paths write one
  // --- M17 (the canvas/whiteboard family's round; RECON §49's evaluation
  // verdict: the 7-day sweep was the family's one bare hard-DELETE path) ---
  | 'canvas_element' // canvas_elements: the 7-day deleted sweep (core/canvas.ts) —
  //           the only hard DELETE the family has (the user-facing delete is a
  //           soft deleted=1 upsert, visible row state the delta serves); the
  //           sweep pre-reads the swept ids and tombstones each one same-tx so
  //           a desktop that misses the whole soft-delete window converges
  // --- M21 (the project-detail family's stamping half, the mirror-v12 round;
  // the audit's evaluation verdict: links' ONE explicit hard-DELETE path was
  // bare — screenshots' two delete arms already wrote the S25-era entity) ---
  | 'link' // links: the project link hard delete (core/links.ts) — children
  //          ride the project cascade; only the explicit route writes one
  // --- WEB-3 (the Quick Notebook Expansion pack): the Link Dump's own entity
  // (the family's rows hard-DELETE on the single delete + Clear All — no
  // trash/archive concept, SPEC §6.1; the desktop mirror converges through the
  // tombstone, the undo re-POST restores the SAME id) ---
  | 'link_dump' // link_dumps: the per-link delete + the Clear All sweep (routes/linkdump.ts)

/** The INSERT every delete path shares. One statement, queued on the caller's
 *  transaction — the same batch semantics as the DELETE next to it, on BOTH
 *  adapters (Node BEGIN/COMMIT, D1 batch()). No standalone transaction by
 *  design: this function must never be the thing that opens one.
 *
 *  deletedAt: the moment the row left — pass the delete path's own timestamp
 *  where the source row carries one (soft deletes stamp the row's deleted_at;
 *  the tombstone mirrors it), otherwise omit for "now". */
export function writeTombstone(
  tx: Tx,
  userId: string,
  entity: TombstoneEntity,
  entityId: string,
  deletedAt: string = new Date().toISOString(),
): void {
  tx.sql('INSERT INTO sync_tombstones (id, user_id, entity, entity_id, deleted_at) VALUES (?, ?, ?, ?, ?)', [
    uuid(), userId, entity, entityId, deletedAt,
  ])
}
