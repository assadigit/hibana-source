-- 0073 (MCP v2 Phase 1 — HIBANA-MCP-TOKENS-SPEC.md §9, the additive-only batch).
--
-- The fine-grained token permissions + the Agent Action Journal:
--   (1) the per-area VERB MATRIX on mcp_grants (read / write / soft_delete /
--       hard_delete / status_change per area — the Cloudflare-token /
--       GitHub-PAT granularity Ali asked for);
--   (2) mcp_actions — the journal of every mutating action, agents AND the
--       user's own web/desktop writes (V10), with before/after snapshots and
--       the 7-day undo window (T3/T4).
--
-- BEFORE: grants carry areas_json (none/read/write levels) + two global flags.
-- AFTER: grants ALSO carry verbs_json (NULL = legacy shape, derived at read
-- time by the engine — T2, zero data rewrites); one NEW table mcp_actions.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • ALTER TABLE adds a NULLable column: every pre-0073 reader keeps working
--     exactly as today (NULL = legacy derivation); the v2 code writes it on
--     every grant EDIT while keeping areas_json in sync (both-columns contract).
--   • mcp_actions is a NEW table: a lagging pre-0073 worker simply has no
--     journal until the code that uses it deploys (the feature is OFF by
--     default anyway — S1).
--   • NO data rewrites, NO triggers, NO touches to any other table.
--
-- Design pins (spec §7.4 + §4 security rules):
--   • user_id on every row, indexed (rule 1/9); timestamps ISO-8601 UTC (3);
--     ids UUIDs (2).
--   • grant_id carries NO FK (the v1 mcp_audit_log precedent): journal rows
--     must outlive grant deletion; grant_name snapshots the attribution.
--   • actor_type: 'agent' (PAT or connected app) | 'user' (web UI or desktop
--     sync) — V10, the who-did-what badge.
--   • before_json/after_json hold user data only, never token secrets; the
--     snapshots live behind the same session-auth as the admin API.
--   • undo_state: user rows are born 'not_undoable' (T7); agent rows 'open'
--     with undo_expires_at stamped at action time (T3, the hard 7-day window
--     = 168h). The sweeper prunes the JSONs at undo_expires_at and deletes
--     rows at 90 days (the audit-log retention shape).
--   • kind: create / update / move / soft_delete / hard_delete / status_change /
--     undo — the journal grammar; the undo row itself is journaled (chains).
--   • hard_delete rows carry the FULL row snapshot in after_json (V8: the
--     delete applies immediately; that snapshot IS the 7-day recovery).

-- (1) the verb matrix. NULL = legacy shape — the engine derives it at read
-- time from areas_json + the v1 flags (T2); every grant EDIT writes the new
-- shape with areas_json kept in sync for old readers.
ALTER TABLE mcp_grants ADD COLUMN verbs_json TEXT;

-- (2) the Agent Action Journal (§7.4): one row per mutating action, whatever
-- the actor. Snapshots are capped at 256KB/entry by the service layer (T6);
-- the columns are plain TEXT so the cap stays a code-level rule, not a schema
-- guess.
CREATE TABLE mcp_actions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('agent','user')),
  actor_label TEXT NOT NULL,                            -- display snapshot: grant name | "You (web)" / "You (desktop)"
  grant_id TEXT,                                         -- agent rows only, NO FK (outlives the grant)
  grant_name TEXT,                                       -- agent rows only
  tool TEXT NOT NULL,                                    -- MCP tool (agents) | route name (user rows)
  kind TEXT NOT NULL CHECK (kind IN ('create','update','move','soft_delete','hard_delete','status_change','undo')),
  area TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT,
  project_id TEXT,
  before_json TEXT,                                      -- changed fields' old values; NULL on creates
  after_json TEXT,                                       -- what was written; FULL row snapshot on hard deletes (V8)
  after_version TEXT,                                    -- target updated_at at action time → undo conflict check (T4)
  summary TEXT NOT NULL DEFAULT '',                      -- the plain-language one-liner (T8)
  undo_state TEXT NOT NULL DEFAULT 'not_undoable' CHECK (undo_state IN ('open','done','expired','conflicted','not_undoable')),
  undone_by_action TEXT,                                 -- the undo row's id (chains; undo-of-undo works)
  created_at TEXT NOT NULL,
  undo_expires_at TEXT                                    -- the hard 7-day window stamp (T3)
);
CREATE INDEX idx_mcp_actions_user_created ON mcp_actions(user_id, created_at);
CREATE INDEX idx_mcp_actions_user_actor ON mcp_actions(user_id, actor_type, created_at);
CREATE INDEX idx_mcp_actions_user_undo ON mcp_actions(user_id, undo_state, undo_expires_at);
CREATE INDEX idx_mcp_actions_target ON mcp_actions(target_type, target_id);
