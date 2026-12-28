// src/services/sync/state-markers.ts — the desktop port's per-user sync state marker
// (HIBANA-DESKTOP-SPEC.md §8.2.3 item 3, session S05; migration 0075).
//
// ONE job: stamp "this state family changed at <time>" so the delta endpoint (S06)
// can serve state that carries no trustworthy updated_at of its own. The S05 family
// is the To-do quadrant state: sadhana_quadrant_names rows (no updated_at) AND the
// user's quadrant order (users.sadhana_quadrant_order — a users-row column the
// delta must never serve wholesale). ONE marker row covers both: when it moves,
// the client re-pulls the whole quadrant-names set + the order (a pseudo-collection
// in RECON §7.2's vocabulary — tiny per-user state, correctness over cleverness).
//
// Layer law: a SERVICE — a pure DB writer, no route imports (the tombstones.ts
// doctrine). The writers that call it live in routes/.
//
// Same-transaction discipline (the decision-18 rule): the helper takes the Tx,
// NEVER the Db — the marker ride the caller's write batch so a marker can never
// land without its state change (and a failed marker write rolls the change back,
// which the S05 battery's rollback phase proves on both adapters).

import type { Tx } from '../../db/types'

/** The marker vocabulary: the keyed state families the delta serves as
 *  pseudo-collections. Compile-time membership keeps typos out. */
export type SyncMarker = 'sadhana_quadrants' // quadrant names + styles + order (S05)

/** The UPSERT every marker writer shares. One statement, queued on the caller's
 *  transaction — the same batch semantics as the state change next to it, on BOTH
 *  adapters. No standalone transaction by design (the writeTombstone doctrine). */
export function stampSyncMarker(
  tx: Tx,
  userId: string,
  marker: SyncMarker,
  updatedAt: string = new Date().toISOString(),
): void {
  tx.sql(
    'INSERT INTO sync_state_markers (user_id, marker, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id, marker) DO UPDATE SET updated_at = excluded.updated_at',
    [userId, marker, updatedAt],
  )
}
