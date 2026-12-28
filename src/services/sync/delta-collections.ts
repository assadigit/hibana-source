// src/services/sync/delta-collections.ts — the per-table read definitions for
// GET /api/sync/changes (HIBANA-DESKTOP-SPEC.md §8.2.4, session S06; RECON §7).
//
// The registry behind the delta endpoint's two collection kinds:
//   • delta — rows keyed on a trustworthy `updated_at` (RECON §7.1): served when
//     updated_at > since (strict >; the spec's 5-second overlap is CLIENT-side,
//     §8.2.4 — the server never widens the window), paged by a stable id keyset.
//   • whole — tables with no trustworthy updated_at (RECON §7.2: link tables,
//     tags, categories, journal text, quadrant names, archive shelf rows,
//     screenshot metadata, spark folders): the FULL user-scoped set rides the
//     FIRST page of every pull (correctness over cleverness, spec §8.2.4). An
//     empty whole set is still served (as []) — the client replaces its whole
//     local set with whatever the set says, so "absent" and "empty" must never
//     be confusable. Delta collections with no rows since the watermark are
//     OMITTED (absent = no change).
//
// FIELD ALLOW-LISTS (the S06 watch-out): every select below is an explicit
// column list — never SELECT *. The mirrored families carry only their own user
// content; `users` (password hashes, emails, session material), `invites`,
// `sessions`, `mcp_*`, `telegram_*` and every other machinery table are not in
// any registry and can never be served by the delta. The one users-row value
// the desktop needs — the To-do quadrant order — travels through the
// sync_state_markers pseudo-collection (delta.ts readQuadrantMarker), never as
// a users row.
//
// USER SCOPING (rule 1): every collection's WHERE filters user_id — directly
// (user-owned tables) or through the projects/sadhana_tasks join that owns the
// row. dev_task_deps scopes BOTH ends (a dependency is only served when both
// tasks belong to the caller).
//
// Layer law: a SERVICE — pure read definitions, no route imports (the
// tombstones.ts doctrine). The route that serves them lives in routes/sync.ts.

import type { SyncScope } from './delta'

export interface DeltaCollection {
  /** The upserts key = the table name the client mirrors. */
  name: string
  scope: SyncScope
  kind: 'delta' | 'whole'
  /** The explicit field allow-list (aliased to bare column names). */
  select: string
  /** FROM + the ownership joins. */
  from: string
  /** The user-scope predicate(s) — one placeholder per userParams count. */
  where: string
  /** How many ? placeholders `where` carries (all bound to the caller's id). */
  userParams: number
  /** The stable-order keyset column (qualified) — every delta table has an id. */
  id: string
  /** The delta watermark column (delta kind only). */
  updatedAt: string
}

const col = (
  name: string,
  scope: SyncScope,
  kind: 'delta' | 'whole',
  select: string,
  from: string,
  where: string,
  id: string,
  updatedAt = '',
  userParams = 1,
): DeltaCollection => ({ name, scope, kind, select, from, where, userParams, id, updatedAt })

// --- the delta walk (RECON §7.1 — array order is the paging walk order) ------

export const DELTA_COLLECTIONS: DeltaCollection[] = [
  col(
    'projects', 'projects', 'delta',
    `p.id AS id, p.user_id AS user_id, p.title AS title, p.description AS description,
     p.type AS type, p.status AS status, p.sort_order AS sort_order, p.latest_note AS latest_note,
     p.progress_percent AS progress_percent, p.archived_state AS archived_state, p.client_name AS client_name,
     p.due_date AS due_date, p.reminders_enabled AS reminders_enabled, p.folder_id AS folder_id,
     p.logo_path AS logo_path, p.cover_shot_id AS cover_shot_id, p.pinned_at AS pinned_at,
     p.created_at AS created_at, p.updated_at AS updated_at, p.deleted_at AS deleted_at,
     p.last_checked_at AS last_checked_at`,
    'projects p', 'p.user_id = ?', 'p.id', 'p.updated_at',
  ),
  col(
    'dev_tasks', 'kanban', 'delta',
    `t.id AS id, t.project_id AS project_id, t.title AS title, t.status AS status, t.priority AS priority,
     t.category_id AS category_id, t.sprint_id AS sprint_id, t.sort_order AS sort_order,
     t.created_at AS created_at, t.done_at AS done_at, t.start_at AS start_at, t.end_at AS end_at,
     t.search_tags AS search_tags, t.updated_at AS updated_at, t.due_at AS due_at, t.due_origin_at AS due_origin_at`,
    'dev_tasks t JOIN projects p ON p.id = t.project_id', 'p.user_id = ?', 't.id', 't.updated_at',
  ),
  col(
    'sprints', 'kanban', 'delta',
    `s.id AS id, s.project_id AS project_id, s.name AS name, s.started_at AS started_at, s.ended_at AS ended_at,
     s.created_at AS created_at, s.is_draft AS is_draft, s.version AS version, s.description AS description,
     s.status AS status, s.emoji AS emoji, s.due_at AS due_at, s.due_origin_at AS due_origin_at,
     s.updated_at AS updated_at, s.strategy_id AS strategy_id`,
    'sprints s JOIN projects p ON p.id = s.project_id', 'p.user_id = ?', 's.id', 's.updated_at',
  ),
  col(
    'strategies', 'kanban', 'delta',
    `g.id AS id, g.project_id AS project_id, g.name AS name, g.description AS description, g.priority AS priority,
     g.status AS status, g.emoji AS emoji, g.sort_order AS sort_order, g.created_at AS created_at, g.updated_at AS updated_at`,
    'strategies g JOIN projects p ON p.id = g.project_id', 'p.user_id = ?', 'g.id', 'g.updated_at',
  ),
  col(
    'sadhana_tasks', 'todo', 'delta',
    `k.id AS id, k.user_id AS user_id, k.quadrant AS quadrant, k.title AS title, k.emoji AS emoji, k.fuzzy AS fuzzy,
     k.due_date AS due_date, k.due_time AS due_time, k.done AS done, k.deleted_at AS deleted_at, k.pinned AS pinned,
     k.cleared_at AS cleared_at, k.position AS position, k.progress AS progress, k.note AS note,
     k.recurring AS recurring, k.recur_type AS recur_type, k.recur_config AS recur_config, k.recur_last AS recur_last,
     k.created_at AS created_at, k.updated_at AS updated_at`,
    'sadhana_tasks k', 'k.user_id = ?', 'k.id', 'k.updated_at',
  ),
  col(
    'quick_notes', 'notes', 'delta',
    `q.id AS id, q.user_id AS user_id, q.kind AS kind, q.title AS title, q.content AS content,
     q.deleted_at AS deleted_at, q.created_at AS created_at, q.updated_at AS updated_at,
     q.project_id AS project_id, q.sort_order AS sort_order, q.color AS color, q.note_date AS note_date,
     q.sticky AS sticky, q.done AS done`,
    'quick_notes q', 'q.user_id = ?', 'q.id', 'q.updated_at',
  ),
  col(
    'note_folders', 'notes', 'delta',
    `f.id AS id, f.user_id AS user_id, f.parent_id AS parent_id, f.name AS name, f.sort_order AS sort_order,
     f.created_at AS created_at, f.updated_at AS updated_at, f.icon AS icon`,
    'note_folders f', 'f.user_id = ?', 'f.id', 'f.updated_at',
  ),
  col(
    'vault_notes', 'notes', 'delta',
    `v.id AS id, v.user_id AS user_id, v.folder_id AS folder_id, v.title AS title, v.content AS content,
     v.tags AS tags, v.starred AS starred, v.deleted_at AS deleted_at, v.created_at AS created_at,
     v.updated_at AS updated_at, v.icon AS icon, v.sort_order AS sort_order`,
    'vault_notes v', 'v.user_id = ?', 'v.id', 'v.updated_at',
  ),
  // --- M12 (the Tier-3 clients round's stamping half) — the `clients` scope's
  // two delta collections (RECON §39.2: the family measured 7-col tasks + 8-col
  // payments, unstamped in 0006; migration 0007 adds the stamp + the backfill,
  // module.ts's S05 seams keep it moving on every visible mutation). The
  // dev_tasks precedent verbatim: project-owned rows scope through the JOIN
  // (p.user_id = ?), NO projects.deleted_at filter — the project row itself
  // carries the trash state, and a trashed project's rows stay mirrored until
  // the project's own tombstone removes the family (the S04 cascade law). No
  // whole-table collections ride this scope (the family is delta-shaped now).
  col(
    'tasks', 'clients', 'delta',
    `t.id AS id, t.project_id AS project_id, t.title AS title, t.done AS done, t.due_date AS due_date,
     t.created_at AS created_at, t.completed_at AS completed_at, t.updated_at AS updated_at`,
    'tasks t JOIN projects p ON p.id = t.project_id', 'p.user_id = ?', 't.id', 't.updated_at',
  ),
  col(
    'payments', 'clients', 'delta',
    `y.id AS id, y.project_id AS project_id, y.label AS label, y.amount AS amount, y.currency AS currency,
     y.status AS status, y.paid_at AS paid_at, y.created_at AS created_at, y.updated_at AS updated_at`,
    'payments y JOIN projects p ON p.id = y.project_id', 'p.user_id = ?', 'y.id', 'y.updated_at',
  ),
  // --- M16 (the reports/hurdles family's stamping half) — the `reports` scope's
  // two delta collections (RECON §48's evaluation: hurdles was the family's one
  // unstamped table [0003-born, no updated_at, bare deletes — migration 0077 +
  // the S05 seams close it]; backlog_docs was born stamped [0033's
  // updated_at NOT NULL] and its DELETE already carried the S04 tombstone —
  // it needed only this registry entry). The clients/dev_tasks precedent
  // verbatim: project-owned rows scope through the JOIN (p.user_id = ?), NO
  // projects.deleted_at filter — a trashed project's rows stay mirrored until
  // the project's own tombstone removes the family (the S04 cascade law). No
  // whole-table collections ride this scope (both families are delta-shaped).
  col(
    'hurdles', 'reports', 'delta',
    `h.id AS id, h.project_id AS project_id, h.text AS text, h.status AS status,
     h.sort_order AS sort_order, h.created_at AS created_at, h.solved_at AS solved_at,
     h.updated_at AS updated_at`,
    'hurdles h JOIN projects p ON p.id = h.project_id', 'p.user_id = ?', 'h.id', 'h.updated_at',
  ),
  col(
    'backlog_docs', 'reports', 'delta',
    `b.id AS id, b.project_id AS project_id, b.title AS title, b.content AS content,
     b.created_at AS created_at, b.updated_at AS updated_at`,
    'backlog_docs b JOIN projects p ON p.id = b.project_id', 'p.user_id = ?', 'b.id', 'b.updated_at',
  ),
  // --- M17 (the canvas/whiteboard family's round) — the `canvas` scope's ONE
  // delta collection. RECON §49's evaluation verdict: canvas_elements is BORN
  // STAMPED — 0005's own updated_at NOT NULL is the LWW protocol's key
  // (POST /api/canvas/sync upserts WHERE the stored row is older; the promote
  // arm stamps now; the pages' soft-delete always sends a fresh stamp with
  // deleted=1), so NO migration + NO backfill: this registry entry IS the
  // family's whole stamping story. user_id scoping is DIRECT (the table carries
  // its own user_id — the quick_notes precedent, no projects JOIN): the two
  // boards (canvas + notebook) share the one table, the board column
  // distinguishes them, and BOTH boards ride this one collection. deleted=1
  // rows ARE served — a soft delete is visible row state the mirror must hold
  // (the page reads filter deleted=0); the 7-day sweep's hard DELETE writes
  // the canvas_element tombstone (core/canvas.ts, the S04-class seam this
  // round adds — pre-read-gated, same-tx) so a desktop that misses the whole
  // soft-delete window still converges (SYNC.md §4's sequencing rule keeps a
  // NEWER local edit over the tombstone — the resurrect semantic the web's
  // own long-offline queue flush already has). Appended LAST (decision 149b):
  // every pre-M17 desktop's explicit seven-scope pulls + cursors stay valid
  // verbatim. No whole-table collections ride this scope.
  col(
    'canvas_elements', 'canvas', 'delta',
    `c.id AS id, c.user_id AS user_id, c.type AS type, c.x AS x, c.y AS y,
     c.width AS width, c.height AS height, c.color AS color, c.content AS content,
     c.font_size AS font_size, c.text_align AS text_align,
     c.promoted_project_id AS promoted_project_id, c.z_index AS z_index,
     c.deleted AS deleted, c.locked AS locked, c.angle AS angle,
     c.board AS board, c.created_at AS created_at, c.updated_at AS updated_at`,
    'canvas_elements c', 'c.user_id = ?', 'c.id', 'c.updated_at',
  ),
  // --- M21 (the project-detail family's stamping half — the mirror-v12 round,
  // decision 66's named revisit) — the `detail` scope's THREE delta collections
  // (docs/audits/2026-12-15-mirror-v12-audit.md's evaluation): links +
  // screenshots were the family's unstamped tables (migration 0078 + the S05
  // seams close them); project_history_log is born-stamped append-only —
  // INSERT-only at every site, so created_at IS the delta watermark (aliased
  // below), the M17 canvas-elements class needing NO migration. All three
  // scope through the projects JOIN (p.user_id = ? — the hurdles/backlog_docs
  // precedent: the tables carry no user_id by their 0002/0003/0004 birth,
  // ownership flows through project_id), NO projects.deleted_at filter — a
  // trashed project's rows stay mirrored until the project's own tombstone
  // removes the family (the S04 cascade law). The tombstone coverage: links'
  // one explicit hard-DELETE gained its seam this round (core/links.ts, the
  // hurdles pattern); screenshots' two delete arms already write the S25-era
  // 'screenshot' entity; history has no explicit delete (the cascade rides
  // the project tombstone). Appended LAST (decision 149b's law, now carried
  // as D-159): every pre-M21 desktop's explicit eight-scope pulls + cursors
  // stay valid verbatim. No whole-table collections ride this scope.
  col(
    'links', 'detail', 'delta',
    `l.id AS id, l.project_id AS project_id, l.label AS label, l.url AS url,
     l.created_at AS created_at, l.updated_at AS updated_at`,
    'links l JOIN projects p ON p.id = l.project_id', 'p.user_id = ?', 'l.id', 'l.updated_at',
  ),
  // --- WEB-3 (the Quick Notebook Expansion pack): the Link Dump's delta family —
  // the linkdump scope's ONE delta collection, appended LAST (D-W3-3, the
  // decision-149b law the scratch scope rode in D-W2-1: link_dumps is born
  // delta-shaped [uuid id keyset + trustworthy updated_at NOT NULL], but its
  // table ships ahead of the owner-approved 0082 apply, so its own scope keeps
  // every pre-WEB-3 desktop's explicit ten-scope pulls + cursors valid verbatim
  // AND the deploy-ahead-of-live-D1 window cannot 500 an existing pull. The
  // quick_notes precedent: DIRECT user_id scoping (the table carries its own
  // user_id, no projects JOIN). The field allow-list carries the whole row the
  // desktop mirror needs — the WEB-4 metadata columns (title/favicon_url/
  // thumb_url/meta_status) included so the mirror sees enriched rows without a
  // registry change. Deletes are HARD + the 'link_dump' tombstone (the route
  // writes them same-tx); an Undo re-POST restores the SAME id, so the mirror
  // converges on either side of the delete-restore window.
  col(
    'link_dumps', 'linkdump', 'delta',
    `d.id AS id, d.user_id AS user_id, d.url AS url, d.domain AS domain, d.title AS title,
     d.favicon_url AS favicon_url, d.thumb_url AS thumb_url, d.meta_status AS meta_status,
     d.note AS note,
     d.created_at AS created_at, d.updated_at AS updated_at`,
    'link_dumps d', 'd.user_id = ?', 'd.id', 'd.updated_at',
  ),
  col(
    'screenshots', 'detail', 'delta',
    `s.id AS id, s.project_id AS project_id, s.github_path AS github_path,
     s.mime_type AS mime_type, s.caption AS caption, s.resolved AS resolved,
     s.task_id AS task_id, s.bytes AS bytes, s.filename AS filename,
     s.created_at AS created_at, s.updated_at AS updated_at`,
    'screenshots s JOIN projects p ON p.id = s.project_id', 'p.user_id = ?', 's.id', 's.updated_at',
  ),
  col(
    'project_history_log', 'detail', 'delta',
    `h.id AS id, h.project_id AS project_id, h.note AS note, h.actor AS actor,
     h.created_at AS created_at, h.created_at AS updated_at`,
    'project_history_log h JOIN projects p ON p.id = h.project_id', 'p.user_id = ?', 'h.id', 'h.created_at',
  ),
]

// --- the whole-table families (RECON §7.2 — served in full, first page only) --

export const WHOLE_COLLECTIONS: DeltaCollection[] = [
  // P&T pack (D1, the desktop half): the project check-in's own convergence
  // channel. The check-in write stamps ONLY last_checked_at — never updated_at
  // (a check-in is not a content change; it must not reorder activity or ride
  // the content delta) — so the projects delta's strict `updated_at > since`
  // walk would never carry a check-in-only move, and a desktop that checked in
  // on the web would keep showing the project as due until some unrelated edit
  // moved the row. The quadrant-marker precedent's answer, scaled to a set:
  // one tiny whole set (a row per live project, two keys) rides the projects
  // scope's first page on EVERY pull — correctness over cleverness (RECON
  // §7.2's own vocabulary), tens of rows per user, idempotent to re-apply.
  // The desktop's applier takes the NEWEST stamp (monotonic — a queued local
  // check-in's newer truth stands until its own op drains; the server's stamp
  // lands after). Pre-D1 desktops simply ignore the unknown key (the additive
  // JSON-key class) — they keep today's behavior, no break.
  col(
    'project_checkins', 'projects', 'whole',
    'p.id AS id, p.last_checked_at AS last_checked_at',
    'projects p', 'p.user_id = ? AND p.deleted_at IS NULL', 'p.id',
  ),
  col(
    'tags', 'kanban', 'whole',
    `t.id AS id, t.user_id AS user_id, t.name AS name, t.color AS color, t.usage_count AS usage_count, t.created_at AS created_at`,
    'tags t', 't.user_id = ?', 't.id',
  ),
  col(
    'categories', 'kanban', 'whole',
    `t.id AS id, t.user_id AS user_id, t.name AS name, t.color_fill AS color_fill, t.color_text AS color_text,
     t.is_archived AS is_archived, t.created_at AS created_at`,
    'categories t', 't.user_id = ?', 't.id',
  ),
  col(
    'project_categories', 'kanban', 'whole',
    'pc.project_id AS project_id, pc.category_id AS category_id',
    'project_categories pc JOIN projects p ON p.id = pc.project_id', 'p.user_id = ?', 'pc.project_id',
  ),
  // RECON §7.1's note says "the delta never needs project_tags as a separate
  // feed" — that held only while the switcher's tag chips were re-read live
  // through the bridge (today's Kanban). The port's local-first Lane B (S15+)
  // must rebuild GET /api/projects' inline `tags: [...]` from the mirror
  // OFFLINE: the attach/detach stamp says WHEN a project's tags moved, only
  // this link set says WHAT they are. Same whole-table class as
  // project_categories/dev_task_tags (S06 RECON addendum; recorded in
  // docs/desktop/PROGRESS.md).
  col(
    'project_tags', 'kanban', 'whole',
    'pt.project_id AS project_id, pt.tag_id AS tag_id',
    'project_tags pt JOIN projects p ON p.id = pt.project_id', 'p.user_id = ?', 'pt.project_id',
  ),
  col(
    'dev_task_tags', 'kanban', 'whole',
    'dt.task_id AS task_id, dt.tag_id AS tag_id',
    'dev_task_tags dt JOIN dev_tasks t ON t.id = dt.task_id JOIN projects p ON p.id = t.project_id', 'p.user_id = ?', 'dt.task_id',
  ),
  col(
    'dev_task_deps', 'kanban', 'whole',
    'd.blocker_task_id AS blocker_task_id, d.blocked_task_id AS blocked_task_id, d.created_at AS created_at',
    'dev_task_deps d JOIN dev_tasks b ON b.id = d.blocker_task_id JOIN projects p1 ON p1.id = b.project_id JOIN dev_tasks k ON k.id = d.blocked_task_id JOIN projects p2 ON p2.id = k.project_id',
    'p1.user_id = ? AND p2.user_id = ?', 'd.blocker_task_id', '', 2,
  ),
  col(
    'project_archives', 'kanban', 'whole',
    `a.id AS id, a.project_id AS project_id, a.title AS title, a.status AS status, a.priority AS priority,
     a.category_id AS category_id, a.sprint_id AS sprint_id, a.done_at AS done_at,
     a.original_created_at AS original_created_at, a.archived_at AS archived_at, a.tags AS tags,
     a.sprint_name_snapshot AS sprint_name_snapshot`,
    'project_archives a JOIN projects p ON p.id = a.project_id', 'p.user_id = ?', 'a.id',
  ),
  col(
    // M21 (0078, the mirror-v12 round): the whole set gains the stamp column —
    // the ADDITIVE JSON-KEY class (the M12/M16 wire-delta precedent: a pre-M21
    // desktop's pinned whole-set cols simply ignore the extra key; the M22
    // desktop's registry gains it). The `detail` scope's screenshots delta serves
    // the same stamp — the two serves (the kanban whole refresh + the detail
    // delta) agree on the row's LWW key; without this line a whole-set refresh
    // would land rows the mirror reads as stamp-less (NULL), and the offline-
    // write conflict model's bases would read wrong.
    'screenshots', 'kanban', 'whole',
    `sc.id AS id, sc.project_id AS project_id, sc.github_path AS github_path, sc.mime_type AS mime_type,
     sc.caption AS caption, sc.created_at AS created_at, sc.resolved AS resolved, sc.task_id AS task_id,
     sc.bytes AS bytes, sc.filename AS filename, sc.updated_at AS updated_at`,
    'screenshots sc JOIN projects p ON p.id = sc.project_id', 'p.user_id = ?', 'sc.id',
  ),
  col(
    'sadhana_tags', 'todo', 'whole',
    'st.task_id AS task_id, st.tag AS tag',
    'sadhana_tags st JOIN sadhana_tasks k ON k.id = st.task_id', 'k.user_id = ?', 'st.task_id',
  ),
  col(
    'sadhana_updates', 'todo', 'whole',
    'su.id AS id, su.task_id AS task_id, su.text AS text, su.created_at AS created_at',
    'sadhana_updates su JOIN sadhana_tasks k ON k.id = su.task_id', 'k.user_id = ?', 'su.id',
  ),
  col(
    'sadhana_recur_history', 'todo', 'whole',
    'rh.id AS id, rh.task_id AS task_id, rh.completed_on AS completed_on, rh.created_at AS created_at',
    'sadhana_recur_history rh JOIN sadhana_tasks k ON k.id = rh.task_id', 'k.user_id = ?', 'rh.id',
  ),
  col(
    'sadhana_quadrant_names', 'todo', 'whole',
    `qn.user_id AS user_id, qn.quadrant AS quadrant, qn.name AS name, qn.subtitle AS subtitle,
     qn.icon_id AS icon_id, qn.accent_color AS accent_color`,
    'sadhana_quadrant_names qn', 'qn.user_id = ?', 'qn.quadrant',
  ),
  col(
    'spark_folders', 'ideas', 'whole',
    `sf.id AS id, sf.user_id AS user_id, sf.name AS name, sf.sort_order AS sort_order, sf.created_at AS created_at,
     sf.icon AS icon, sf.color_fill AS color_fill, sf.color_text AS color_text, sf.banner_path AS banner_path`,
    'spark_folders sf', 'sf.user_id = ?', 'sf.id',
  ),
  // WEB-2 (the Quick Notebook Expansion pack): the Scratch Paper's ONE-row whole set —
  // the project_checkins/sadhana_quadrant_names class (a tiny per-user set whose truth
  // must ride every pull of its scope, correctness over cleverness). It rides its OWN
  // `scratch` scope APPENDED LAST (D-W2-1), never the notes family: whole sets serve on
  // the FIRST page of every pull of their scope, and pre-WEB-2 desktops never name this
  // scope — so their nine-scope pulls + cursors stay valid verbatim AND the live
  // deploy-ahead-of-D1 window (the migration is owner-gated) cannot 500 their notebook
  // pulls. The serve carries the LWW pair (updated_at + revision) so the desktop applier
  // takes the newest stamp (the checkins law); the row NEVER deletes (Clear writes ''),
  // so no tombstone entity exists and "absent" (never wrote → the empty set) can never
  // be confused with "cleared" — the whole-set replace semantic holds both.
  col(
    'scratch_papers', 'scratch', 'whole',
    'sp.user_id AS user_id, sp.content AS content, sp.color AS color, sp.updated_at AS updated_at, sp.revision AS revision',
    'scratch_papers sp', 'sp.user_id = ?', 'sp.user_id',
  ),
]
