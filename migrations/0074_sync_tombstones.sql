-- 0074 (desktop port S04 — HIBANA-DESKTOP-SPEC.md §8.2.1, the additive-only batch).
--
-- The sync tombstone ledger for the desktop port's offline sync (Phase 1, sessions
-- S04–S06): ONE new table `sync_tombstones` recording every delete of a row a
-- desktop mirror might hold, written IN THE SAME TRANSACTION as the delete itself
-- (spec §8.2.1's "single mechanism" — soft deletes that already carry deleted_at
-- write one too, so the client has exactly one way to learn a row is gone).
--
-- BEFORE: hard deletes (dev tasks, sprints, strategies, tags, categories, backlog
-- docs, project archives…) left NO trace a delta client could read; soft deletes
-- (projects…) carried deleted_at but no per-user delete event feed.
-- AFTER: every S04-wired Kanban-family delete path writes one row here; S05 wires
-- the To-do/Notes/Ideas families; S06's GET /api/sync/changes serves them.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • a NEW table: a lagging pre-0074 worker simply writes no tombstones (the
--     writes ride the same code that deploys with this migration; the 0073
--     mcp_actions precedent). No existing table, column or query changes.
--   • NO data rewrites, NO triggers, NO touches to any other table.
--
-- Design pins (spec §8.2.1 + the repo's schema rules):
--   • user_id on every row, indexed (rules 1/9); timestamps ISO-8601 UTC (3);
--     ids UUIDs (2).
--   • entity = the SINGULAR table name the row left (dev_task, sprint, strategy,
--     tag, category, project_archive, backlog_doc, project, dev_task_tag…), the
--     same vocabulary spec §8.2.4's tombstones array serves verbatim.
--   • entity_id = the row's id — for composite-key link rows (dev_task_tags)
--     it is "<task_id>:<tag_id>" (UUIDs contain no colons; unambiguous).
--   • deleted_at = the moment the row left, the same timestamp the delete path
--     stamps where the source row carries one (soft deletes: the row's own
--     deleted_at value).
--   • index on (user_id, deleted_at): the delta endpoint's per-user
--     "tombstones since <server_time>" scan (S06) is exactly this prefix.
--   • retention: rows older than 30 days are purged by the EXISTING scheduled
--     maintenance (runPurge — admin.ts; spec §8.2.1 "add to it, do not create a
--     new scheduler"), NOT by any new scheduler.
--   • NO unique constraint on (user_id, entity, entity_id): a delete → restore →
--     delete cycle legitimately produces two rows, and the delta (S06) sequences
--     tombstones against upserts by timestamp, so the extra row is the honest
--     history (a UNIQUE + ON CONFLICT would silently move deleted_at BACKWARD on
--     re-delete, which is harder to reason about than two rows).

CREATE TABLE sync_tombstones (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,                                 -- singular table name the row left (e.g. dev_task, project_archive)
  entity_id TEXT NOT NULL,                              -- the row's id; composite keys join with ':' (dev_task_tags)
  deleted_at TEXT NOT NULL                              -- ISO-8601 UTC — the moment the row left its table
);
CREATE INDEX idx_sync_tombstones_user_deleted ON sync_tombstones(user_id, deleted_at);
