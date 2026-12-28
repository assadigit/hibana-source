-- 0075 (desktop port S05 — HIBANA-DESKTOP-SPEC.md §8.2.3 item 3, the additive-only batch).
--
-- The per-user sync state marker: a tiny keyed timestamp table the delta endpoint
-- (S06) reads for state that has NO trustworthy updated_at of its own. The S05 use
-- is the To-do quadrant state — sadhana_quadrant_names rows (no updated_at, PK
-- (user_id, quadrant)) and the user's quadrant ORDER (users.sadhana_quadrant_order,
-- a column on the users row that a delta must never serve wholesale). Every write
-- to either stamps ONE marker row ('sadhana_quadrants') in the SAME transaction as
-- the write; S06 serves it as a pseudo-collection: "marker moved → re-pull the
-- quadrant names + order".
--
-- BEFORE: quadrant renames/styles/reorders changed visible state with no
-- delta-readable timestamp at all (RECON §6.7 gap 10).
-- AFTER: one UPSERT per change, same tx, both the whole-table set and the order
-- become delta-readable through the marker.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • a NEW table: a lagging pre-0075 worker simply writes no markers (the writes
--     ride the same code that deploys with this migration; the 0074 precedent).
--     No existing table, column or query changes.
--   • NO data rewrites, NO triggers, NO touches to any other table.
--
-- Design pins:
--   • PK (user_id, marker): one row per user per marker — the UPSERT moves
--     updated_at FORWARD only in practice (writes stamp "now"; a clock skew can
--     move it backward, which the S06 5-second overlap window absorbs — the same
--     tolerance the spec prescribes for every delta row).
--   • user_id on every row (rules 1/9); timestamps ISO-8601 UTC (3).
--   • EXCLUDED from backup snapshots (server-side sync machinery, the sync_tombstones
--     class — a restore re-pulls; a stale marker would only cause one harmless
--     re-pull, but the class boundary stays clean).
--   • No scheduler/retention: markers are bounded (one row per user per marker
--     kind — at most a handful), unlike the 30-day tombstone ledger.

CREATE TABLE sync_state_markers (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  marker TEXT NOT NULL,                                 -- the keyed state family ('sadhana_quadrants')
  updated_at TEXT NOT NULL,                             -- ISO-8601 UTC — the last change to that family
  PRIMARY KEY (user_id, marker)                         -- ONE row per user per family — the UPSERT target
);
CREATE INDEX idx_sync_state_markers_user ON sync_state_markers(user_id, updated_at);
