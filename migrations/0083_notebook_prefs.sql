-- 0083_notebook_prefs.sql — WEB-6 (the unified Quick Notebook round, the owner's order)
-- The Quick Notebook becomes a SETTINGS-DRIVEN module family: every module's
-- visibility + the paper's pattern + the sticky notes' default color live in ONE
-- place (the unified ⋯ modal), all account-level prefs on `users` (the migration-
-- 0022 dash_show_* family's exact shape: INTEGER NOT NULL with a DEFAULT, PATCHed
-- through /api/settings, zero backfill — every existing row adopts the default).
--
--   users.scratch_visible     INTEGER NOT NULL DEFAULT 1  — the Scratch Paper module (0 = hidden)
--   users.notes_visible       INTEGER NOT NULL DEFAULT 1  — the Sticky notes module (0 = hidden)
--   users.sticky_default_color TEXT   NOT NULL DEFAULT 'yellow' — the palette name for NEW notes
--   scratch_papers.pattern    TEXT   NOT NULL DEFAULT 'lines' — the paper's ruling style
--                                                          (lines | grid | dots)
--
-- Additive + reversible (ALTER TABLE ... DROP COLUMN on both engines; SQLite's
-- DROP COLUMN is 3.35+, D1 is far newer). The Link Dump's own visibility column
-- (link_dump_visible, 0082) is untouched — it JOINS this family's modal now.

ALTER TABLE users ADD COLUMN scratch_visible INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notes_visible INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN sticky_default_color TEXT NOT NULL DEFAULT 'yellow';
ALTER TABLE scratch_papers ADD COLUMN pattern TEXT NOT NULL DEFAULT 'lines';
