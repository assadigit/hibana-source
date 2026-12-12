-- 0007 (desktop port M12 — the Tier-3 clients round's S05-class stamping half,
-- HIBANA-DESKTOP-SPEC.md §8.2.3's stamp law + RECON §39.2's recorded need).
--
-- tasks + payments (client work, born in 0006) are the last two user-content
-- tables with NO trustworthy updated_at and hard DELETEs that leave no trace a
-- delta client could read. The desktop port's `clients` sync scope (this round's
-- delta-collections.ts addition) keys both rows on updated_at and needs a
-- tombstone per hard delete — the exact gap class migrations 0061 (dev_tasks)
-- and 0074 (the ledger) closed for the kanban family.
--
-- The 0007 number: the gap is ORIGINAL (0006 → 0008 since the first era;
-- AGENTS.md rule 4 records it). Filling it lands the client family's stamps
-- directly beside the migration that created the family — the file-order walk
-- applies it right after 0006 on fresh databases, and the live D1s apply it by
-- name (d1-migrate.mjs) exactly like any later migration. Recorded in
-- Changelogs §1 this round.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • a NEW nullable column per table: a lagging pre-0007 worker never
--     references it (every 0006-era query is either an explicit column list
--     or SELECT *), and the deploy order is migrations-ahead-of-code anyway
--     (the 0074 ritual: both D1s carry the column before the first worker that
--     writes it ships). The 0061 precedent verbatim.
--   • Backfill: read-only-then-fill in ONE statement each — the 0061 law: a
--     DONE task's last meaningful moment is completed_at, otherwise created_at;
--     a PAID payment's is paid_at, otherwise created_at. No fabricated clock —
--     every legacy row keeps a moment it really had.
--   • NO data rewrites beyond the two backfills, NO triggers, NO touches to
--     any other table.
--
-- Design pins (the repo's schema rules + the S05 precedent):
--   • ISO-8601 UTC stamps (rule 3); every writer stamps "now" (module.ts's
--     S05 seams — create/PATCH/toggle), so updated_at is trustworthy from the
--     deploy moment on (the 0061 "task edits only bumped the project" era is
--     what this ends).
--   • Index on updated_at per table (rule 9 — the delta's "moved since the
--     watermark" scan is the hot filter; the same shape as
--     idx_dev_tasks_updated).
--   • updated_at stays NULLABLE: rows created between the migration and the
--     code deploy keep NULL (the backfill already ran; the delta's strict
--     updated_at > since simply never serves them until their first
--     post-deploy mutation re-stamps them — the same honest window 0061 had).
--   • DELETEs still cascade with their project (the projects tombstone covers
--     the children — the S04 cascade law, projects/index.ts's recorded
--     precedent); only the two explicit hard-DELETE routes (module.ts) write
--     their own tombstones, in the same transaction as the DELETE (S04 §8.2.1).

ALTER TABLE tasks ADD COLUMN updated_at TEXT;
ALTER TABLE payments ADD COLUMN updated_at TEXT;

-- Backfill (the 0061 COALESCE law): a row's last meaningful transition, never a
-- fabricated clock.
UPDATE tasks SET updated_at = COALESCE(completed_at, created_at);
UPDATE payments SET updated_at = COALESCE(paid_at, created_at);

CREATE INDEX idx_tasks_updated ON tasks(updated_at);
CREATE INDEX idx_payments_updated ON payments(updated_at);
