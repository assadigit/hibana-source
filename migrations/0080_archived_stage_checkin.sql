-- 0080 (S08, the owner's five orders — F4 + F5): the Archived stage + the check-in toggle.
--
-- F4 (the owner's order, 2026-12-26): 'archived' joins the projects status vocabulary as a
-- TRUE 6th stage value — the visible category for projects that are working/operational
-- but out of the production line or obsolete ("most likely I won't develop anymore, but
-- want to keep a clue of them in Hibana"). This is NOT the archived_state hybrid: the
-- cold-storage flow (archived_state 'online'/'offline', migrations 0002/0031, the Archive
-- page, MCP archive/unarchive/revive) is UNTOUCHED — the two-tier model stands:
--   the Archived STAGE = the visible clue (the 6th dashboard box + the projects-page group);
--   archived_state     = the hidden cold storage (unchanged, the Archive page's domain).
--
-- The status CHECK constraint can't be ALTERed in SQLite, so this is the 0031/0060 rebuild
-- recipe verbatim: rows stashed aside, the table dropped and recreated under its own name
-- (children's REFERENCES clauses never see a temp name), the stash copied back with NO
-- status mapping (every existing row keeps its exact stage — the stage is born EMPTY at
-- ship; moving a project to Archived later is a normal stage set), indexes + the
-- projects_fts triggers recreated exactly as 0002/0004/0037 declared them, and the
-- external-content FTS index rebuilt from the content table afterwards.
-- Column set = 0060's table + 0037 folder_id + 0047 logo_path + 0063 pinned_at/cover_shot_id
-- + 0079 last_checked_at (the current 21-column shape, PRAGMA-verified before writing).
-- M10 guard: PRAGMA foreign_keys=OFF around the DROP (the implicit cascade would DELETE
-- child rows the stash doesn't preserve); the Node migration runner sets this OFF before
-- the batch anyway (PRAGMA is a no-op inside a transaction); D1 runs statements
-- separately so the PRAGMA here takes effect directly. Re-enabled at the end.
--
-- F5 (the same migration, the migration-0022 family pattern): users.dash_show_checkin —
-- the dashboard check-in strip's visibility toggle, DEFAULT 1 (ON, the current behavior
-- preserved). When 0: no strip on the dashboard (not even the quiet caught-up line) and
-- the due query never runs; the TIMER model is untouched (project-page visits keep
-- stamping last_checked_at silently, so re-enabling shows the true accumulated list).

PRAGMA foreign_keys = OFF;

CREATE TABLE projects_mig AS SELECT id, user_id, title, description, type, status, sort_order, latest_note, progress_percent, archived_state, client_name, due_date, reminders_enabled, folder_id, logo_path, pinned_at, cover_shot_id, last_checked_at, created_at, updated_at, deleted_at FROM projects;

DROP TABLE projects;

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'personal' CHECK (type IN ('personal', 'client')),
  status TEXT NOT NULL DEFAULT 'spark' CHECK (status IN ('spark','planning','queued','developing','awaiting_dev','operational','archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  latest_note TEXT NOT NULL DEFAULT '',
  progress_percent INTEGER,
  archived_state TEXT CHECK (archived_state IN ('online', 'offline')),
  client_name TEXT,
  due_date TEXT,
  reminders_enabled INTEGER NOT NULL DEFAULT 0,
  folder_id TEXT,          -- 0037: spark folder (NULL = «All»)
  logo_path TEXT,          -- 0047: project logo path (GitHub assets repo; NULL = none)
  pinned_at TEXT,          -- 0063: ideas shelf pin stamp
  cover_shot_id TEXT,      -- 0063: ideas shelf cover shot
  last_checked_at TEXT,   -- 0079: the check-in timestamp (P&T pack Session 3)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

INSERT INTO projects (id, user_id, title, description, type, status, sort_order, latest_note, progress_percent, archived_state, client_name, due_date, reminders_enabled, folder_id, logo_path, pinned_at, cover_shot_id, last_checked_at, created_at, updated_at, deleted_at)
  SELECT id, user_id, title, description, type, status, sort_order, latest_note, progress_percent, archived_state, client_name, due_date, reminders_enabled, folder_id, logo_path, pinned_at, cover_shot_id, last_checked_at, created_at, updated_at, deleted_at
  FROM projects_mig;

DROP TABLE projects_mig;

CREATE INDEX idx_projects_user_id ON projects(user_id);
CREATE INDEX idx_projects_user_status ON projects(user_id, status);
CREATE INDEX idx_projects_user_updated ON projects(user_id, updated_at);
CREATE INDEX idx_projects_deleted ON projects(deleted_at); -- purge scan
CREATE INDEX idx_projects_folder ON projects(folder_id);   -- 0037/0063: the folder scan

CREATE TRIGGER projects_fts_ai AFTER INSERT ON projects BEGIN
  INSERT INTO projects_fts(rowid, title, description, latest_note)
  VALUES (NEW.rowid, NEW.title, NEW.description, NEW.latest_note);
END;
CREATE TRIGGER projects_fts_ad AFTER DELETE ON projects BEGIN
  INSERT INTO projects_fts(projects_fts, rowid, title, description, latest_note)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.description, OLD.latest_note);
END;
CREATE TRIGGER projects_fts_au AFTER UPDATE ON projects BEGIN
  INSERT INTO projects_fts(projects_fts, rowid, title, description, latest_note)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.description, OLD.latest_note);
  INSERT INTO projects_fts(rowid, title, description, latest_note)
  VALUES (NEW.rowid, NEW.title, NEW.description, NEW.latest_note);
END;

-- Repopulate the external-content FTS5 index from the rebuilt content table (0004).
INSERT INTO projects_fts(projects_fts) VALUES('rebuild');

PRAGMA foreign_keys = ON;

-- F5: the check-in toggle joins the migration-0022 dash_show_* family (default ON).
ALTER TABLE users ADD COLUMN dash_show_checkin INTEGER NOT NULL DEFAULT 1;
