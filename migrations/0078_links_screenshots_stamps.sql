-- 0078 (desktop port M21 — the project-detail family's S05-class stamping
-- half, the mirror-v12 round: the named revisit of decision 66's fold,
-- docs/audits/2026-12-15-mirror-v12-audit.md's evaluation verdict. The
-- fold is the M12/M16 class HYBRID: links and screenshots carry NO
-- updated_at and have update arms, the exact gap class migrations 0061
-- (dev_tasks), 0007 (tasks/payments), 0074 (the ledger) and 0077 (hurdles)
-- closed before it; project_history_log is born-stamped append-only
-- (INSERT-only at every site — created_at IS the delta watermark, aliased
-- in the 'detail' collection; NO migration for it).
--
-- The fold (the detail payload's still-unmirrored tables, FINAL-REPORT's
-- ruled-out register): links (the project link list — create/PATCH/delete,
-- the PATCH at core/links.ts:76 being the table's one UPDATE arm since
-- S161) + screenshots (the media/problem-report rows — upload + four UPDATE
-- arms [caption/resolved/task-pin/bytes-self-heal]; both DELETE arms
-- already write the S25-era 'screenshot' tombstone). The `detail` sync
-- scope (this round's delta-collections.ts addition) keys both on
-- updated_at; links' bare DELETE gains its tombstone seam this round
-- (core/links.ts — the hurdles pattern, same-tx, pre-read-gated).
--
-- ADDITIVE ONLY (the standing migration law — safe in BOTH deploy orders):
--   • two NEW nullable columns: a lagging pre-0078 worker never references
--     them (every 0003/0004-era query is either an explicit column list or
--     SELECT *), and the deploy order is migrations-ahead-of-code anyway
--     (the 0074 ritual: both D1s carry the columns before the first worker
--     that writes them ships). The 0061/0007/0077 precedent verbatim.
--   • Backfill: read-only-then-fill, ONE statement per table. links and
--     screenshots carry exactly ONE honest legacy moment — created_at — so the
--     backfill is a direct copy (links has no solved_at analogue; screenshots'
--     resolved flips and task pins carry no timestamp column of their own).
--     No fabricated clock — every legacy row keeps a moment it really had.
--     (SQLite's COALESCE demands two arguments — 0077 had two candidate moments
--     per row; these tables have one, so the copy is the honest form.)
--   • NO data rewrites beyond the backfills, NO triggers, NO touches to any
--     other table.
--
-- Design pins (the repo's schema rules + the S05/0077 precedent):
--   • ISO-8601 UTC stamps (rule 3); every writer stamps "now" (core/links.ts
--     + core/media.ts's S05 seams — links' create + PATCH; screenshots'
--     upload + caption/resolved/task_id PATCH arms + the bytes self-heal),
--     so updated_at is trustworthy from the deploy moment on (the "field
--     edits only bumped the project" era is what this ends for the fold).
--   • Index on updated_at (rule 9 — the delta's "moved since the watermark"
--     scan is the hot filter; the same shape as idx_hurdles_updated).
--   • updated_at stays NULLABLE: rows created between the migration and the
--     code deploy keep NULL (the backfill already ran; the delta's strict
--     updated_at > since simply never serves them until their first
--     post-deploy mutation re-stamps them — the same honest window 0061/
--     0077 had).
--   • DELETEs still cascade with their project (the projects tombstone
--     covers the children — the S04 cascade law); links' ONE explicit
--     hard-DELETE path writes its own tombstone this round, in the same
--     transaction as the DELETE (S04 §8.2.1); screenshots' two explicit
--     deletes already tombstone (S25-era, belt-and-braces unchanged).
--
-- Owner approval: Ali's written answer at M21's ask-clarify ritual
-- (2026-12-15, recorded as decision 158 in the desktop's PROGRESS.md):
-- "Approve 0078: additive updated_at + COALESCE(created_at) backfills +
-- rule-9 indexes on links and screenshots — the 0007/0077 class."

ALTER TABLE links ADD COLUMN updated_at TEXT;

-- Backfill: the row's creation is the last moment it honestly carries —
-- links' field edits never stamped the row (a direct copy; see the header).
UPDATE links SET updated_at = created_at;

CREATE INDEX idx_links_updated ON links(updated_at);

ALTER TABLE screenshots ADD COLUMN updated_at TEXT;

-- Backfill: same verdict — resolved flips and task pins carry no timestamp
-- column; the upload moment is the row's own truth (a direct copy).
UPDATE screenshots SET updated_at = created_at;

CREATE INDEX idx_screenshots_updated ON screenshots(updated_at);
