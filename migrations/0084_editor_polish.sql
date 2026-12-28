-- 0084 (WEB-8 — the editor polish round): two additive, zero-backfill changes.
--
-- 1. READ-LATER NOTES (the owner's ask): link_dumps.note TEXT NULL — the optional
--    "why I saved this" line that rides a captured link (the owner's sketch:
--    [paste link] [optional note] [+], e.g. [google.com] [best search engine] [+]).
--    NULL = no note (every existing row); the capture + the clear-all restore arms
--    carry it, the row renders it under the URL, Undo preserves it (the same
--    id + created_at identity law as the url itself). Capped at 500 chars at the
--    route (the Zod wall), trimmed; it is DISPLAY-ONLY user content, always esc'd
--    at render (SPEC §6.4's untrusted-data law).
--
-- 2. THE NOTEBOOK FONT PREFS (the owner's #8 + #10 asks, the unified settings
--    modal's newest members — the 0083 family shape verbatim: TEXT NOT NULL with
--    a DEFAULT, PATCHed through /api/settings, zero backfill):
--      users.nb_font          TEXT NOT NULL DEFAULT 'default'   — 'default' |
--                        'handwriting' (Caveat, the OFL handwriting face: the
--                        scratch paper + the sticky notes write by hand)
--      users.sticky_font_size TEXT NOT NULL DEFAULT 'm'         — 's' | 'm' | 'l'
--                        (the sticky notes' text size, the owner's #10)
--
-- Additive + reversible (ALTER TABLE ... DROP COLUMN on both engines). NOT applied
-- to any live D1 in the file itself: per AGENTS.md §6 the pre-migration bookmark
-- ritual (Changelogs §4/§9) governs the live apply.

ALTER TABLE link_dumps ADD COLUMN note TEXT;
ALTER TABLE users ADD COLUMN nb_font TEXT NOT NULL DEFAULT 'default';
ALTER TABLE users ADD COLUMN sticky_font_size TEXT NOT NULL DEFAULT 'm';
