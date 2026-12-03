-- 0071 (MCP Phase 4 — HIBANA-MCP-SPEC §8.1 + §7.6).
--
-- NUMBER NOTE: this migration was BORN as 0070 and applied to both D1s under
-- that number in a same-hour race with the S268-evergreen session 0070
-- (ai_models_cache — pushed first, it keeps the number). The d1_migrations
-- ledger rows on pm-app-dev + pm-app-prod were reconciled to this name
-- (0071_mcp_writes) with a bookkeeping-only UPDATE; the schema objects are
-- unchanged and were applied exactly once each.
--
-- Part 1: create-tool idempotency keys (§8.1: "Create tools accept an optional
--  idempotency_key. Repeating the same key returns the first result instead of
--  creating a duplicate"). A tiny keyed memo per user: the tool's structured
--  response is stored under the key; a repeat within the TTL replays it.
--  Swept with the 90-day audit retention.
--
-- Part 2: the "by Agent" attribution (§7.6: "Changes made by agents also show a
--  small 'by Agent: <name>' badge in the project's history / where-left-off
--  log in the main UI"). project_history_log (0002) has no author column —
--  NULL (the column default) keeps meaning "the owner in the web/desktop UI",
--  exactly what every existing row is; MCP writes stamp the agent grant's name.
--
-- ADDITIVE ONLY: one NEW table + one NEW nullable column. Nothing dropped,
-- nothing renamed; every existing row reads identically.

CREATE TABLE mcp_idempotency (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL,                  -- the caller's key (a label, not a credential — kept raw, capped at 200 chars)
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_mcp_idem_user_key ON mcp_idempotency(user_id, key_hash);
CREATE INDEX idx_mcp_idem_created ON mcp_idempotency(created_at);

ALTER TABLE project_history_log ADD COLUMN actor TEXT;
