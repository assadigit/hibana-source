-- 0082 (WEB-3 — the Quick Notebook Expansion pack, Hibana-Quick-Notebook-Expansion
-- docs/SPEC.md §6 + §7): the Link Dump's account-level store — one row per captured
-- link, plus the per-account visibility preference on users.
--
-- The links table (one row per link, the SPEC §7 conceptual shape):
--   id          TEXT PRIMARY KEY — a stable uuid. CLIENT-generated for captures born
--               offline (rule 2's offline-creatable class — Canvas/Spark/quick_notes),
--               server-generated otherwise; the same id answers an idempotent replay
--               and an Undo re-capture (identity NEVER changes — SPEC §6.6/§6.7's
--               "undo + sync never duplicate" law);
--   user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE — ownership
--               (rule 1); every query filters on it (index idx_link_dumps_user);
--   url         TEXT NOT NULL — the ORIGINAL url, stored verbatim after HTTP/HTTPS
--               scheme validation (never normalized into a different destination,
--               SPEC §6.3);
--   domain      TEXT NOT NULL — the fallback preview's label (hostname, lowercased,
--               stripped of credentials); WEB-3 stores url+domain ONLY — WEB-4 owns
--               rich metadata + SSRF;
--   title       TEXT — optional (WEB-4);
--   favicon_url TEXT — optional (WEB-4; validated http(s) before any render);
--   thumb_url   TEXT — optional (WEB-4; same law);
--   meta_status TEXT NOT NULL DEFAULT 'pending' — the metadata fetch state
--               ('pending' | 'fetched' | 'failed'; WEB-4 moves it, WEB-3 births
--               every row 'pending');
--   created_at  TEXT NOT NULL — the capture moment (UTC ISO, rule 3) — the
--               collection's canonical NEWEST-FIRST ordering key;
--   updated_at  TEXT NOT NULL — the delta watermark (delta-collections.ts's
--               strict updated_at > since walk; a WEB-4 metadata write bumps it so
--               the desktop mirror sees the enriched row).
--
-- Deletes are HARD (DELETE) + a sync_tombstones row (the 'link_dump' entity): the
-- Link Dump has no trash/archive concept (SPEC §6.1 — no read/unread, no folders, no
-- expiration), and an Undo re-POSTs the SAME id (idempotent), so a soft-delete column
-- would only add a filter every read must remember.
--
-- The visibility preference (the migration-0022 dash_show_* family shape, per the
-- pack's session prompt): users.link_dump_visible INTEGER NOT NULL DEFAULT 1 —
-- account-level + synchronized through the users row itself (the family's own
-- convention: settings.ts's prefsSchema PATCH arm + the GET prefs echo). The toggle
-- REMOVES the section from the dashboard layout entirely (SPEC §6.2 option B) and
-- NEVER touches the link rows (hiding is not deleting).
--
-- Additive + reversible (DROP TABLE link_dumps; ALTER TABLE users DROP COLUMN
-- link_dump_visible), zero backfill (born empty; a user who never captured has no
-- rows and the pref defaults visible). NOT applied to any live D1 in this session:
-- per AGENTS.md §14 rule 4 the schema change needs the owner's explicit written
-- approval first — the file ships so local dev/e2e + the approval ask have the exact
-- artifact. The pre-migration bookmark ritual (Changelogs §4/§9) governs the live
-- apply. Indexes per rule 9: user_id (the ownership filter) + created_at (the
-- newest-first walk) + updated_at (the delta keyset).

CREATE TABLE link_dumps (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  domain TEXT NOT NULL,
  title TEXT,
  favicon_url TEXT,
  thumb_url TEXT,
  meta_status TEXT NOT NULL DEFAULT 'pending' CHECK (meta_status IN ('pending', 'fetched', 'failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_link_dumps_user ON link_dumps (user_id);
CREATE INDEX idx_link_dumps_user_created ON link_dumps (user_id, created_at DESC);
CREATE INDEX idx_link_dumps_updated ON link_dumps (updated_at);

ALTER TABLE users ADD COLUMN link_dump_visible INTEGER NOT NULL DEFAULT 1;
