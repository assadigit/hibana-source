-- 0076 (password recovery — the approved 6-digit OTP recovery flow, Q1–Q6 decisions).
--
-- BEFORE: the ONLY password-recovery channel was the email LINK flow (/reset.html +
-- /api/auth/reset/*, migration 0041's password_resets) — one-shot, 1-hour expiry,
-- no attempt cap (a mistyped link never burns the token, but there is no code form).
-- AFTER: a SECOND, faster channel joins it — a 6-DIGIT emailed code (account-takeover
-- risk tier, hence 6 digits — the signup verification code's 4 digits stay 4: that
-- tier caps at 5 attempts + a 60s resend cooldown too, but a signup code guards a
-- FRESH account, while a recovery code guards an EXISTING one). ONE-STEP confirm
-- (code + new password on one form, Q3), 15-minute TTL, 5-attempt cap, 60s resend
-- cooldown, and AUTO-LOGIN on success (fresh session cookie, all old sessions
-- revoked — the same contract the link flow has since SEC-10). The link flow is
-- UNTOUCHED and still reachable (Q1: keep both).
--
-- ADDITIVE ONLY for the new table (the standing migration law — safe in BOTH deploy
-- orders): a lagging pre-0076 worker simply never writes recovery-code rows (the
-- writes ride the code that deploys with this migration; the 0074/0075 precedent).
-- No existing table, column or query changes — EXCEPT the email_log kind CHECK
-- widening below, which is a REBUILD (SQLite cannot ALTER a CHECK; the 0041/0058
-- pattern) and is safe for the same reason 0058 was: email_log is a write-only log
-- (no inbound REFERENCES, no queries that key on it beyond status/sent_at — the
-- index is recreated identically).
--
-- Design pins (the repo's schema rules):
--   • user_id on every row, indexed (rules 1/9); timestamps ISO-8601 UTC (3);
--     ids UUIDs (2); ON DELETE CASCADE like password_resets/email_verifications.
--   • code_hash: the RAW 6-digit code is never stored, never logged (the same
--     guarantee password_resets.token_hash and email_verifications.code_hash
--     already carry) — only the SHA-256 hex lives in D1.
--   • attempts: the 5-wrong-attempts counter (the email_verifications precedent).
--   • expiry: 15 minutes (the email_verifications precedent; the link flow's 1h
--     stays 1h — a code the user is about to type RIGHT NOW needs less runway
--     than a link they might click later).
--   • No unique constraint on user_id: createRecoveryCode marks prior pending rows
--     used (the createEmailCode precedent), so at most one pending row per user by
--     convention, and a resend during a race just leaves an older row unused —
--     never a constraint failure on the auth path.
--   • Retention: expired rows are swept by the EXISTING scheduled purge (runPurge,
--     the 0045/0074 precedent — no new scheduler).
--   • EXCLUDED from backup snapshots/personal exports (transient auth state, the
--     password_resets class — the backup-audit drift guard's TRANSIENT_STATE set).

CREATE TABLE password_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,              -- SHA-256 hex of the raw 6-digit code — the raw code never lands in D1
  attempts INTEGER NOT NULL DEFAULT 0,   -- wrong-code counter; the row dies at the 5-attempt cap
  created_at TEXT NOT NULL,             -- ISO-8601 UTC — the 60s resend cooldown reads this
  expires_at TEXT NOT NULL,             -- ISO-8601 UTC — 15 minutes after created_at
  used_at TEXT                          -- NULL = pending; set = burned (consumed OR invalidated)
);
CREATE INDEX idx_recovery_codes_user_id ON password_recovery_codes(user_id);

-- ----------------------------------------------------------------------------
-- email_log kind CHECK widening (the 0058 pattern, verbatim mechanics): the new
-- recovery emails log kind='recover' — sendAndLog's email_log row would otherwise
-- be silently rejected by the CHECK (the pre-0058 bug class: a sent email that
-- leaves ZERO log rows reads as "the path is dead" in forensics). SQLite cannot
-- ALTER a CHECK constraint, so the table is rebuilt: rename + copy + drop, inside
-- the migration runner's own transaction. email_log has no inbound REFERENCES
-- (write-only log), so the rebuild is clean. The index is recreated identically.
-- ----------------------------------------------------------------------------

ALTER TABLE email_log RENAME TO email_log_old;

CREATE TABLE email_log (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('verify', 'reset', 'custom', 'broadcast', 'reminder', 'invite', 'test', 'backup_failed', 'recover')),
  subject TEXT,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  error TEXT,
  sent_at TEXT NOT NULL
);

INSERT INTO email_log (id, to_email, kind, subject, status, error, sent_at)
  SELECT id, to_email, kind, subject, status, error, sent_at FROM email_log_old;

DROP TABLE email_log_old;

CREATE INDEX idx_email_log_status_sent ON email_log(status, sent_at);
