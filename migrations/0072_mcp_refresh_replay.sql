-- 0072_mcp_refresh_replay.sql — OAuth refresh-token REPLAY detection with family
-- revocation (build spec §10.1: "Refresh token rotation with reuse detection
-- (reuse revokes the family)").
--
-- The E2E round caught the gap: rotation cleared refresh_hash, so a replayed
-- (already-rotated) refresh token answered invalid_grant — but nothing linked it
-- back to its row and NOTHING revoked the family: the attacker holding the old
-- refresh token lost it (good) yet the previously-issued ACCESS tokens kept
-- working until their 1h expiry, and the family stayed alive.
--
-- Additive column: each row keeps the PREVIOUS refresh hash after a rotation.
-- A token whose hash matches a row's prev_refresh_hash is a REPLAY → the whole
-- refresh_family is revoked on the spot (every pair ever issued in that chain).

ALTER TABLE mcp_oauth_tokens ADD COLUMN prev_refresh_hash TEXT;

CREATE INDEX idx_mcp_oauth_prev_refresh ON mcp_oauth_tokens(prev_refresh_hash);
