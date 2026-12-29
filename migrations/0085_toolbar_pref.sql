-- 0085 (WEB-9 — the owner's second polish round): one additive, zero-backfill
-- change in the 0083/0084 family shape (TEXT NOT NULL with a DEFAULT, PATCHed
-- through /api/settings).
--
--   users.sp_toolbar TEXT NOT NULL DEFAULT 'auto'  — 'auto' | 'always'
--
-- The scratch paper's rich-text toolbar reachability pref (the owner's ask:
-- "add an option to always show rich-text-editor (on quicknote setting)"):
--   'auto'   the floating pill alone — the toolbar appears over a text
--            selection (and the head's tools toggle can still dock it for
--            the session, the WEB-7 #9 behavior);
--   'always' the toolbar is DOCKED full-width under the paper's head on
--            every load — and docked means FLAT (one button per command,
--            no stacks — the owner: "when it's full-width you dont need to
--            stack items, show them one by one").
-- The head's tools toggle and the settings segment write the SAME column
-- (one truth, two entry points); #notebook carries data-nb-toolbar so both
-- faces (dashboard + whiteboard) render the docked state server-side.
--
-- Additive + reversible (ALTER TABLE ... DROP COLUMN). NOT applied to any live
-- D1 in the file itself: per AGENTS.md §6 the pre-migration bookmark ritual
-- (Changelogs §4/§9) governs the live apply.

ALTER TABLE users ADD COLUMN sp_toolbar TEXT NOT NULL DEFAULT 'auto';

-- 2. THE PAPER COLOR'S FIFTH NAME (WEB-9 — the owner's warm-paper ask): 'paper',
--    the warm-tinted paper white with blue rules. The 0081 table's CHECK constraint
--    only knows the four sticky pastel NAMES, so a 'paper' save dies at the wall
--    (CHECK constraint failed — caught live by the WEB-9 visual verification).
--    SQLite/D1 cannot ALTER a CHECK constraint: the standard rename-and-copy
--    rebuild, every column (incl. 0083's pattern) + every row carried over.
CREATE TABLE scratch_papers_v2 (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow' CHECK (color IN ('paper','yellow','green','pink','blue')),
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  pattern TEXT NOT NULL DEFAULT 'lines'
);
INSERT INTO scratch_papers_v2 (user_id, content, color, updated_at, revision, pattern)
  SELECT user_id, content, color, updated_at, revision, pattern FROM scratch_papers;
DROP TABLE scratch_papers;
ALTER TABLE scratch_papers_v2 RENAME TO scratch_papers;
