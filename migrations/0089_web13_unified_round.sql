-- 0089 (WEB-13 — the unified round, the owner's thirteen): FOUR additive
-- columns + the one-time normalizations that retire the culled font slugs
-- and the retired size rung. Every column follows the 0083 family shape
-- (TEXT/INTEGER NOT NULL with a DEFAULT, PATCHed through /api/settings).
--
-- 1. THE PAPER'S OWN TEXT SIZE (the owner's #1 — "scratch paper needs font
--    sizing, only sticky has it"):
--      users.sp_font_size TEXT NOT NULL DEFAULT 'm'
--    The SAME four-rung ladder the stickies ride this round (0089's
--    re-scale): 'm' | 'l' | 'xl' | 'xxl'. The CSS consumes
--    #notebook[data-nb-paper-size] (scratchpaper.css scales the whole
--    geometric system — font, rule pitch, calibration — so the text stays
--    ON the rules at every rung).
--
-- 2. THE SIZE LADDER RE-SCALE (the owner's #2): the sticky enum drops 's'
--    and grows 'xl' + 'xxl' — the vocabulary becomes 'm' | 'l' | 'xl' |
--    'xxl'. A stored 's' maps to 'm' (the owner's mapping: Medium = the new
--    small); a stored 'l' KEEPS its name (today's l = 1.18em = the new
--    Regular). One normalization UPDATE, no value ever references a retired
--    rung.
--
-- 3. THE FONT CULL (the owner's #3): the seven faces leave every menu — the
--    five legacy Latin slugs + the pack's 'Handwriting' (pen-script) + the
--    Persian 'Digi Ein-Ghaf'. Stored rows that name a culled slug normalize
--    to the column defaults so no render ever resolves a dead face:
--      nb_font_latin: kalam | patrick-hand | indie-flower | gloria |
--                     shadows | pen-script        → '' ('' now composes
--                     'default' directly — the legacy nb_font fallback law
--                     dies with NB_FONT_SLUGS)
--      nb_font_fa:    digi-ein-ghaf               → ''
--      nb_font:       handwriting | kalam | patrick-hand | indie-flower |
--                     gloria | shadows            → 'default'
--
-- 4. THE DASHBOARD TAB (the owner's #12): the vault banner's own row + the
--    notebook's child-module order:
--      users.dash_show_vault INTEGER NOT NULL DEFAULT 1
--         (the banner's account-level truth — the render keys off it
--          INSTEAD of vaultCount-only; the per-browser localStorage
--          dismissal stays a separate, browser-local "not now")
--      users.nb_order TEXT NOT NULL DEFAULT ''
--         (the Quick Notebook's three children — scratch | notes | ld —
--          CSV like dash_order; '' = the fixed default order
--          scratch,notes,ld)
--
-- Additive + reversible (ALTER TABLE ... DROP COLUMN; the UPDATEs are
-- idempotent one-time normalizations). NOT applied to any live D1 in the
-- file itself: per AGENTS.md §6 the pre-migration bookmark ritual
-- (Changelogs §4/§9) governs the live apply.

ALTER TABLE users ADD COLUMN sp_font_size TEXT NOT NULL DEFAULT 'm';
ALTER TABLE users ADD COLUMN dash_show_vault INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN nb_order TEXT NOT NULL DEFAULT '';

-- The retired rung: 's' → 'm' (one idempotent pass; 'm'/'l' keep their names).
UPDATE users SET sticky_font_size = 'm' WHERE sticky_font_size = 's';

-- The dashboard's STALE order default self-heals: the 0022 column default
-- ('header,projects,notebook,activity') predates the To-Do section — rows still
-- carrying it never expressed an order, so they take the canonical default
-- (todo first, exactly the shipped look). Custom orders are untouched.
UPDATE users SET dash_order = 'todo,projects,notebook,activity' WHERE dash_order = 'header,projects,notebook,activity';

-- The cull: no stored row ever names a removed slug. (The three columns are
-- TEXT NOT NULL — the spec's literal `= NULL` would trip the constraint, so
-- each writes its own column default; under the post-cull render law ''
-- composes 'default' DIRECTLY, so the effect is identical.)
UPDATE users SET nb_font_latin = '' WHERE nb_font_latin IN ('kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows', 'pen-script');
UPDATE users SET nb_font_fa = '' WHERE nb_font_fa = 'digi-ein-ghaf';
UPDATE users SET nb_font = 'default' WHERE nb_font IN ('handwriting', 'kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows');
