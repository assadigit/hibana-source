-- 0069 (MCP Phase 3 — HIBANA-MCP-SPEC §10.1: the OAuth server for chat apps).
--
-- Hibana acts as its own OAuth 2.1 authorization server (public clients, PKCE S256
-- required, authorization-code + refresh-token grants) so claude.ai and similar
-- browser chat apps can connect without a personal access token. Every value that
-- could act as a credential is stored HASHED (SHA-256) — codes, access tokens,
-- refresh tokens — exactly like mcp_tokens.
--
-- BEFORE: no oauth tables; mcp_grants has no kind. AFTER: three NEW tables + two
-- additive NULLable-default columns on mcp_grants.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • new tables + ALTER TABLE ... ADD COLUMN with constant defaults only.
--   • every pre-0069 reader of mcp_grants selects specific columns or * — appended
--     columns change nothing for old readers/writers.
--
-- Design pins (spec §10.1 + RECON §4.6):
--   • mcp_grants.kind separates PAT grants from connected-app grants ('pat' is
--     the DEFAULT so every existing row stays a PAT grant); client_name carries
--     the display name for the Connected apps list (NULL on PATs).
--   • codes are SINGLE-USE and live 5 minutes; the row keeps the PKCE challenge
--     and the exact redirect_uri + resource (audience, RFC 8707) it was minted for.
--   • refresh tokens ROTATE on use; refresh_family identifies the family so a
--     replayed (already-rotated) refresh token revokes the WHOLE family (reuse
--     detection, spec §10.1).
--   • client_id values are public (claude.ai registers via DCR or presents its
--     published-identity document URL) — no client secrets; PKCE is the auth.

CREATE TABLE mcp_oauth_clients (
  id TEXT PRIMARY KEY,                                -- the client_id (a UUID we mint at registration)
  name TEXT NOT NULL,                                 -- display name from registration
  redirect_uris TEXT NOT NULL DEFAULT '[]',           -- JSON array (exact-match allowlist)
  client_id_document TEXT,                            -- CIMD URL when the client presents a metadata document
  user_id TEXT,                                       -- NULL = registered via DCR (not bound to a user)
  created_at TEXT NOT NULL,
  first_seen_at TEXT NOT NULL
);
CREATE INDEX idx_mcp_oauth_clients_id ON mcp_oauth_clients(id);

CREATE TABLE mcp_oauth_codes (
  id TEXT PRIMARY KEY,                                -- the code's own uuid (the VALUE is only hashed)
  code_hash TEXT NOT NULL UNIQUE,                     -- SHA-256 of the authorization code
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  code_challenge TEXT NOT NULL,                       -- PKCE S256 challenge
  code_challenge_method TEXT NOT NULL DEFAULT 'S256' CHECK (code_challenge_method IN ('S256')),
  redirect_uri TEXT NOT NULL,                         -- the exact URI the code may return to
  resource TEXT NOT NULL,                             -- the audience (the MCP resource URL)
  expires_at TEXT NOT NULL,                           -- 5 minutes from mint
  used_at TEXT,                                       -- single-use stamp
  created_at TEXT NOT NULL
);
CREATE INDEX idx_mcp_oauth_codes_hash ON mcp_oauth_codes(code_hash);

CREATE TABLE mcp_oauth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  access_hash TEXT NOT NULL UNIQUE,                   -- SHA-256 of the current access token (1 h)
  refresh_hash TEXT,                                  -- SHA-256 of the CURRENT refresh token (rotates)
  refresh_family TEXT NOT NULL,                       -- constant across the rotation chain
  expires_at TEXT NOT NULL,
  rotated_at TEXT,                                    -- set when the refresh token was rotated
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX idx_mcp_oauth_tokens_user ON mcp_oauth_tokens(user_id, revoked_at);
CREATE INDEX idx_mcp_oauth_tokens_refresh ON mcp_oauth_tokens(refresh_hash);
CREATE INDEX idx_mcp_oauth_tokens_family ON mcp_oauth_tokens(refresh_family);

ALTER TABLE mcp_grants ADD COLUMN kind TEXT NOT NULL DEFAULT 'pat' CHECK (kind IN ('pat','oauth'));
ALTER TABLE mcp_grants ADD COLUMN client_name TEXT;   -- the connected app's display name (oauth grants)
