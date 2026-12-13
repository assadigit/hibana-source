-- 0077 (desktop port M16 — the reports/hurdles family's S05-class stamping
-- half, RECON §48's evaluation verdict: hurdles carries NO updated_at in 0003
-- and its delete paths were bare — the exact gap class migrations 0061
-- (dev_tasks), 0007 (tasks/payments) and 0074 (the ledger) closed before it).
--
-- hurdles (the per-project blocker checklist, born in 0003) is the last
-- user-content table the reports family reads with no trustworthy updated_at:
-- the reports page's summary (totalHurdles), activity (hurdlesCompleted via
-- solved_at) + heatmap arms, the projects page's signals strip (open-hurdle
-- count) and progress bar (solved/total) all aggregate it. The desktop port's
-- `reports` sync scope (this round's delta-collections.ts addition) keys the
-- rows on updated_at and needs a tombstone per hard delete.
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • a NEW nullable column: a lagging pre-0077 worker never references it
--     (every 0003-era query is either an explicit column list or SELECT *),
--     and the deploy order is migrations-ahead-of-code anyway (the 0074
--     ritual: both D1s carry the column before the first worker that writes
--     it ships). The 0061/0007 precedent verbatim.
--   • Backfill: read-only-then-fill in ONE statement — the COALESCE law: a
--     SOLVED hurdle's last meaningful moment is solved_at, otherwise
--     created_at. No fabricated clock — every legacy row keeps a moment it
--     really had (a re-opened hurdle's solved_at is NULL again; its creation
--     is the last stamped moment it honestly carries — the same window 0061
--     recorded).
--   • NO data rewrites beyond the backfill, NO triggers, NO touches to any
--     other table.
--
-- Design pins (the repo's schema rules + the S05 precedent):
--   • ISO-8601 UTC stamps (rule 3); every writer stamps "now" (core/hurdles.ts
--     + the MCP cores' S05 seams — create/reorder/PATCH status/PATCH text),
--     so updated_at is trustworthy from the deploy moment on (the "task edits
--     only bumped the project" era is what this ends — the exact 0061 shape:
--     every hurdle route today stamps the PROJECT row, never the hurdle).
--   • Index on updated_at (rule 9 — the delta's "moved since the watermark"
--     scan is the hot filter; the same shape as idx_tasks_updated).
--   • updated_at stays NULLABLE: rows created between the migration and the
--     code deploy keep NULL (the backfill already ran; the delta's strict
--     updated_at > since simply never serves them until their first
--     post-deploy mutation re-stamps them — the same honest window 0061
--     had).
--   • DELETEs still cascade with their project (the projects tombstone covers
--     the children — the S04 cascade law); only the two explicit hard-DELETE
--     paths (core/hurdles.ts's route + the MCP undo of an add_hurdle) write
--     their own tombstones, in the same transaction as the DELETE (S04
--     §8.2.1).

ALTER TABLE hurdles ADD COLUMN updated_at TEXT;

-- Backfill (the COALESCE law): a row's last meaningful transition, never a
-- fabricated clock.
UPDATE hurdles SET updated_at = COALESCE(solved_at, created_at);

CREATE INDEX idx_hurdles_updated ON hurdles(updated_at);
