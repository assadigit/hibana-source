-- 0081 (WEB-2 — the Quick Notebook Expansion pack, Hibana-Quick-Notebook-Expansion
-- docs/SPEC.md §4.6 + §7): the Scratch Paper's account row. WEB-1 shipped the surface
-- local-only (localStorage, never claimed cross-device); this is the one-row-per-account
-- store behind /api/scratchpaper + the queue's offline op.
--
-- Shape (the pack's WEB-0 recon §4, byte-for-byte):
--   user_id   TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE — ONE row per
--             account (the paper is account-level, shared web/desktop; the PK IS the
--             ownership filter — rule 1 holds by construction and rule 9's user_id
--             index is the PK itself, no second index needed);
--   content   TEXT NOT NULL DEFAULT '' — plain multiline text, natural line breaks;
--             Clear writes '' (the row NEVER deletes, so no tombstone and the
--             whole-collection serve can never confuse "absent" with "empty");
--   color     TEXT NOT NULL DEFAULT 'yellow' CHECK (color IN ('yellow','green','pink',
--             'blue')) — the four exact sticky palette NAMES (quicknotes-helpers
--             NOTE_COLORS), never a hex;
--   updated_at TEXT NOT NULL — the LWW key (the canvas_elements law verbatim: the
--             client's edit moment, UTC ISO, rule 3);
--   revision  INTEGER NOT NULL DEFAULT 1 — the monotonic per-row counter that breaks
--             the same-moment tie the queue's double-drain can produce (a replayed op
--             carries the same stamp; an applied write always moves revision) and gives
--             the desktop applier a second monotonic key beside the stamp.
--
-- Additive + reversible (DROP TABLE scratch_papers), zero backfill (born empty — a
-- user who never wrote has NO row; GET answers the defaults, the whole-set serves []).
-- NOT applied to any live D1 in this session: per AGENTS.md §14 rule 4 the schema
-- change needs the owner's explicit written approval first — the file ships so local
-- dev/e2e + the approval ask have the exact artifact. The pre-migration bookmark
-- ritual (Changelogs §4/§9) governs the live apply.

CREATE TABLE scratch_papers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow' CHECK (color IN ('yellow','green','pink','blue')),
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
