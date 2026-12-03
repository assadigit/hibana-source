-- 0068 (MCP Phase 1 — HIBANA-MCP-SPEC.md §10, the non-OAuth tables).
--
-- MCP access for AI agents (local + remote), controlled from Settings. This batch:
-- the master switch, the GRANT model (what an agent may see/change, for which
-- projects, with which extra flags and approval mode), the PAT registry, the
-- approval inbox for "Needs approval" tokens, and the activity log. OAuth tables
-- (clients/codes/tokens) arrive with Phase 3 in their own numbered migration.
--
-- BEFORE: no mcp_* tables. AFTER: six NEW tables — no existing table is touched.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • every table here is NEW; every pre-0068 reader/writer is unaffected.
--   • a lagging pre-0068 D1 simply has no MCP feature until the deploy that
--     carries the code arrives (the feature is OFF by default anyway — S1).
--
-- Design pins (spec §10 + §4 security rules):
--   • every table carries user_id (rule 1) and is indexed for user-scoped reads;
--     rule 9: user_id indexed everywhere, status/project_id where present.
--   • mcp_tokens.token_hash is UNIQUE — the SHA-256 hex of the full secret is the
--     ONLY lookup key; the plaintext exists once at creation (shown to the user
--     once, never stored). prefix (first 8 chars) + last4 are recognition aids.
--   • areas_json holds the area → none/read/write map (TEXT JSON) — additive:
--     unknown areas in old rows read as 'none' by the engine (fail closed).
--   • timestamps are ISO-8601 UTC strings (rule 3); ids are UUIDs (rule 2).
--   • mcp_pending_changes.proposed_json keeps ONLY what the approval view needs
--     (the tool + its arguments + a plain-language summary) — decided/expired
--     rows are deleted by the sweeper, never archived (spec §10 data-hygiene).
--   • mcp_audit_log.grant_id carries NO FK: audit rows must outlive grant
--     deletion (the summary column snapshots the grant name instead).

-- The per-user master switch (S1: MCP is OFF until Ali turns it on).
CREATE TABLE mcp_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  updated_at TEXT NOT NULL
);

-- One grant = the saved permission record shared by PATs and connected apps
-- (spec §5.5). Editing a grant changes access on the very next request (§9).
CREATE TABLE mcp_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  areas_json TEXT NOT NULL DEFAULT '{}',                 -- { "projects": "read", "tasks": "write", … }
  project_scope TEXT NOT NULL DEFAULT 'all' CHECK (project_scope IN ('all','selected')),
  allow_delete INTEGER NOT NULL DEFAULT 0 CHECK (allow_delete IN (0,1)),          -- D8: OFF by default
  allow_status_change INTEGER NOT NULL DEFAULT 0 CHECK (allow_status_change IN (0,1)), -- S3: OFF by default
  approval_mode TEXT NOT NULL DEFAULT 'direct' CHECK (approval_mode IN ('direct','approval')),
  expires_at TEXT,                                       -- NULL = never (S2: default set by the service layer)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX idx_mcp_grants_user ON mcp_grants(user_id, revoked_at);

-- The selected-projects list for a scoped grant (D5). Denormalized user_id keeps
-- rule 1 enforceable even on this join table; ON DELETE CASCADE cleans both ends.
CREATE TABLE mcp_grant_projects (
  grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (grant_id, project_id)
);
CREATE INDEX idx_mcp_gp_project ON mcp_grant_projects(project_id);

-- Personal access tokens (§5.6.1). Rotate = insert a new row + revoke the old one
-- (same grant). Revoke = stamp revoked_at (kept for the audit trail, never reused).
CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  last4 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX idx_mcp_tokens_grant ON mcp_tokens(grant_id, revoked_at);
CREATE INDEX idx_mcp_tokens_user ON mcp_tokens(user_id);

-- The approval inbox (§5.4/§7.5): every write from an approval-mode token becomes
-- one pending row. status stays 'pending' until Ali decides or the 7-day expiry
-- sweeper flips it to 'expired' (the stale-target conflict is DETECTED at approve
-- time via before_version — surfaced in the UI, not a stored status).
CREATE TABLE mcp_pending_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  tool TEXT NOT NULL,
  target_type TEXT NOT NULL,                             -- project | task | todo | note | idea | link | hurdle
  target_id TEXT NOT NULL,
  target_title TEXT NOT NULL DEFAULT '',
  project_id TEXT,
  proposed_json TEXT NOT NULL,
  before_version TEXT,                                   -- the target's updated_at when proposed (§7.5 conflict check)
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX idx_mcp_pending_user ON mcp_pending_changes(user_id, status, created_at);
CREATE INDEX idx_mcp_pending_grant ON mcp_pending_changes(grant_id, status);
CREATE INDEX idx_mcp_pending_expiry ON mcp_pending_changes(status, expires_at);

-- The activity log (§7.6): one row per MCP call. NEVER tokens or secrets; note
-- bodies are never stored (summary carries a short excerpt only). 90-day retention
-- via the lazy sweeper (expires on the existing cron tick).
CREATE TABLE mcp_audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id TEXT,                                         -- no FK: audit outlives grant deletion (name snapshotted in summary)
  tool TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT,
  project_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('ok','denied','pending','error')),
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_mcp_audit_user ON mcp_audit_log(user_id, created_at);
CREATE INDEX idx_mcp_audit_grant ON mcp_audit_log(grant_id, created_at);
CREATE INDEX idx_mcp_audit_created ON mcp_audit_log(created_at);
