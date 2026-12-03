# HIBANA-MCP-TOKENS-SPEC.md

**Project:** Hibana (repo `assadigit/hibana-source`, desktop island `assadigit/hibana-desktop`)
**Feature:** MCP v2 — fine-grained token permissions (per-area verb matrix) + the Agent Action Journal with 7-day undo
**Owner:** Ali
**Status:** CEMENTED — Ali answered all clarifying questions on 2026-12-01 (answers folded into §3 as V7–V12; §4 keeps the record). This file is the source of truth for the v2 build. Read all of it before writing code.
**Supersedes:** nothing. `HIBANA-MCP-SPEC.md` (v1) stays valid for everything it already shipped; this spec evolves the grant model, adds areas, and adds the journal. Where the two disagree, THIS file wins for v2 behavior.

---

## 0. How to use this file (for the coding agent)

1. This spec was written WITH full access to the repo at commit `ba6fcfc` (v1 MCP shipped, E2E green: dev 95/0/8, prod-smoke 17/0/0). Facts in Section 2 were verified in code on 2026-11-30. Re-verify anything you rely on in Phase 0 and record drift in `docs/mcp/RECON.md` under a v2 heading.
2. When the repo and the spec disagree, the repo wins for facts (what exists), and the spec wins for behavior (what must happen).
3. Never invent an API, flag, package, or file path. Check the installed versions and current official docs before using anything new.
4. Work phase by phase (Section 16). Each phase ends with the house milestone: `tsc 0 · eslint 0 · vitest green · fn-shape PASS` (where applicable), commit, push, worklog + Changelogs ritual.
5. Ali cannot read or patch code. Do everything yourself. Leave no manual steps except Ali's-own-account steps, which go in `docs/mcp/CONNECT.md`-style copy-paste lists.
6. The standing law: every Hibana web change lands in `hibana-desktop` too (Section 15).

---

## 1. Goal in one paragraph

Hibana's MCP access (v1) protects the agent behind six coarse areas with none/read/write levels, one global delete flag, and a read-only activity log. Ali wants v2 to be **as customizable as a Cloudflare API token or a GitHub fine-grained PAT**: a panel where EVERY part of Hibana (Kanban, Projects, Notes, Sticky notes, Ideas, To-do, …) gets its own **read / write / soft-delete / hard-delete** checkboxes, plus a **clear action log of everything the agent did** with a **one-click undo for up to 1 week** — so if an agent deletes or rewrites something by mistake, Ali restores it himself, from one place, without touching the module's own trash views.

---

## 2. What exists today (v1 baseline — verified in the repo)

| Fact | Where |
|---|---|
| Areas: `projects, tasks, todo, ideas, notes, calendar`; levels `none/read/write` | `src/services/mcp/types.ts` (`MCP_AREAS`), `mcp_grants.areas_json` (migration 0068) |
| Two global flags: `allow_delete`, `allow_status_change`; approval mode `direct/approval`; expiry 7/30/90/365/never (default 90) | `mcp_grants` columns, `EXPIRY_CHOICES` |
| Project scope `all/selected` via `mcp_grant_projects` | migration 0068 |
| ONE permission engine, pure function, fail-closed, live from DB each request | `src/services/mcp/engine.ts` |
| ONE delete tool `delete_item` (target task/todo/note/idea/link/hurdle) — every path is RECOVERABLE: projects/todos/notes → soft `deleted_at` (trash 7 days), tasks → `project_archives` shelf | `src/routes/mcp/writes.ts` `delete*Core` |
| Audit log `mcp_audit_log`: one row per MCP call, summary only, NO before/after, NO undo, 90-day sweep; UI = last 50 rows | migration 0068, `routes/mcp/admin.ts` `/audit`, `public/js/mcp-settings.js` |
| Approval inbox `mcp_pending_changes` (7-day expiry, `before_version` conflict detection at approve time) | migration 0068 |
| Idempotency keys `mcp_idempotency`; agent attribution `project_history_log.actor` | migration 0071 |
| OAuth connected apps + PATs (`hib_` prefix, SHA-256 hash, shown once) | migrations 0068/0069, `services/mcp/tokens.ts` |
| Settings UI "AI Access" (Alpine, `mcp-settings.js`, EN+FA, RTL) | `public/js/mcp-settings.js` |
| Calendar is a derived read-only view (recorded deviation C11); no folder creation for notes/ideas in v1 (recorded deviation) | `docs/mcp/e2e/REPORT.md` |
| Sticky notes module EXISTS but is NOT an MCP area: dashboard quick-notebook, table `quick_notes`, modes `note`/`list` (items JSON), soft delete via trash | migration 0010/0017, `src/routes/quicknotes.ts` |
| Desktop island: AI Access lives in the desktop's unpinned `settings.html`; agent writes arrive via the board-sync ETag contract | prior session records |

---

## 3. Decisions already made by Ali (do not reopen)

| # | Decision |
|---|---|
| V1 | Every area gets its own **read / write / soft-delete / hard-delete** checkboxes — per module, not global. |
| V2 | A **clear logging system** shows what MCP/agents did, and every action is **reversible for up to 1 week** from the log ("agent deleted something by mistake → I restore it"). |
| V3 | Token customization must be fine-grained like **Cloudflare API tokens / GitHub fine-grained PATs** (example given: a token that only allows `kanban read`). |
| V4 | The panel covers at least: Kanban, Projects, Notes, **Sticky notes**, Ideas — "etc." (open set, see Q5). |
| V5 | Multi-session implementation: spec → cement → phased build. |
| V6 | Everything ships to BOTH `hibana-source` (web) and `hibana-desktop`. |
| V7 | Sticky notes = the dashboard quick-notebook; agents get full read/write/soft-delete/hard-delete on it. |
| V8 | **Hard delete is immediate and log-recoverable; SOFT delete is the approval-gated path.** When an agent holding the hard-delete verb calls `hard_delete_item`, the item is deleted AT ONCE — no approval step, on ANY grant mode (the verb checkbox is the explicit trust grant; the V9 amber warnings frame exactly that). The full-row snapshot is journaled in the same operation, and that snapshot — recoverable from the activity log for the 7-day window — is the safety net, not approval. Soft delete (`delete_item`, item → module trash) ALWAYS becomes a pending change Ali must approve, even on direct-mode grants: approve moves the item to trash (its own 7-day recovery + the journal's undo), reject leaves everything untouched. *(Corrected 2026-12-01 per Ali's second message — the first phrasing had this exactly backwards; fixed before any code existed.)* |
| V9 | Projects are never hard-deleted (checkbox disabled). The editor carries a "Protected areas" explainer, and the UI actively nudges users away from granting hard delete anywhere (amber warning state on those checkboxes). |
| V10 | The activity log records BOTH agent actions AND the user's own web/desktop actions, clearly attributed — it must always be obvious who did what. |
| V11 | Folder management (notes + ideas) opens via the write verb; tags/categories open read-only; calendar stays a derived read-only view. |
| V12 | Per-token IP allowlist is deferred to v3. |

## 4. Clarifying questions — ANSWERED (record; do not reopen)

Asked 2026-11-30, answered 2026-12-01. The answers became decisions V7–V12 above.

| # | Question | Ali's answer |
|---|---|---|
| Q1 | "Sticky notes" = the dashboard quick-notebook? | Yes — agents can add/delete those. |
| Q2 | Hard delete recoverable from the log, or instantly irreversible? | Hard delete deletes immediately and is recoverable from the log for the 7-day window; ONLY soft delete needs approval (Ali's correction, second message — supersedes the first phrasing this table originally recorded). |
| Q3 | Keep the projects-never-hard-deleted guardrail? | Keep it; UI must show protected areas and nudge users away from hard-delete grants (V9). |
| Q4 | Log agents only, or also the user's own actions? | Both — attribution must distinguish agent vs user (V10). |
| Q5 | Open folders / tags / calendar-write in v2? | As recommended: folders yes, tags read-only yes, calendar write no (V11). |
| Q6 | Per-token IP allowlist? | Defer to v3 (V12). |

---

## 5. Decisions made by the spec author (defaults; Ali can change later)

| # | Default | Why |
|---|---|---|
| T1 | Verb dependencies are enforced everywhere (editor UI, admin API, engine): `write ⇒ read`, `soft_delete ⇒ write`, `hard_delete ⇒ write`. Checking a box auto-checks its prerequisites; unchecking removes dependents. The server normalizes any hand-crafted matrix the same way. | Prevents nonsense grants like "delete but no read"; one rule in three places, all identical. |
| T2 | Legacy grants migrate by derivation, not by data rewrite: `verbs_json` is NULL on old rows and the engine derives the v2 matrix from `areas_json` + the v1 flags (read → read; write → read+write; `allow_delete=1` → soft_delete on write-areas; `allow_status_change=1` → projects.status_change). Every grant EDIT writes the new shape (both columns stay in sync). | Zero-migration-risk, additive-only, old readers keep working, and the quirk "v1 allowed delete at read level" is deliberately dropped (fail closed; no live token relied on it — verified: prod grants were all revoked in the e2e cleanup). |
| T3 | The undo window is **7 days (168h), hard**, per action, stamped `undo_expires_at` at action time. After expiry the entry's snapshots are PRUNED (JSONs nulled) and the row keeps only its summary for the 90-day audit view. | Matches your "up to 1 week" exactly; keeps D1 rows lean after the window. |
| T4 | Undo is version-checked like the approval inbox: each journal row stores `after_version` (the target's `updated_at` at action time). If the item changed since, undo returns a conflict with what changed, and you can force-restore — the force first journals the CURRENT state, so even a force-undo is itself undoable. | Same conflict pattern Ali's approval inbox already uses; nothing destructive is ever silent. |
| T5 | `delete_item` keeps its name and stays the SOFT delete (backward compatible for connected agents) — and per V8 it ALWAYS pends for Ali's approval, even on direct-mode grants (approve → the module trash path exactly as today; reject → nothing; the response carries `{ status: "pending_approval", change_id }`). A new `hard_delete_item` tool appears only when the verb is granted and applies IMMEDIATELY on any grant mode, journaling the full-row snapshot for the 7-day log recovery. | Agents in the wild keep working; the routine delete is supervised, the destructive one is explicit-trust + log-recoverable. |
| T6 | Journal snapshots are capped at 256 KB per entry (notes are ≤200 KB by `NOTE_BODY_LIMIT`, so everything fits today). Oversized (future) entries are marked `not_undoable` with the reason in the log. | D1 row safety; honest degradation. |
| T7 | The journal records state-mutating actions of BOTH actors (V10): agent actions (direct OR approval-applied) with full before/after + undo; user actions (web UI + desktop sync) with attribution and a light summary — before/after for user rows is best-effort cheap (whatever the route already loaded), because user rows are NOT undoable in v2 (their module trash views cover recovery). Reads, denials, and errors stay in the lightweight `mcp_audit_log` (as today). The Activity view MERGES everything into one attributed timeline. | The heavy snapshot machinery exists only where undo needs it; attribution exists for everything. |
| T8 | The activity timeline keeps the plain-language house style: "Kanban card 'Fix login' moved from In Progress to Implemented — by Claude (agent) · 2 hours ago · Undo" / "Note 'Spec draft' edited — by you (web) · yesterday". Dual calendar (Gregorian + Shamsi), EN + FA, RTL logical properties. | Ali is not technical; the log must read like a sentence, not a diff. The agent/user badge is the whole point of V10. |
| T9 | Presets stay and gain v2 shapes: Read-only (all areas read), Kanban worker, Full access (all verbs except hard delete + project-status, which stay unchecked even in "Full"), Custom. | "Full access" must never silently include the two most dangerous verbs. |

## 6. Non-negotiable rules (carried from v1 §4, still in force)

Everything in `HIBANA-MCP-SPEC.md` §4 remains binding: additive-only schema changes (numbered migrations, dev first), free tier only, portability (Workers/D1 AND Node `node:sqlite` through one `Db` interface), `user_id` scoping on every query, secrets never stored/logged (hash-only tokens, shown once), deny-by-default live permissions, fail-closed engine, parameterized SQL, prompt-injection data rule, rate limits, plain-language UI, EN+FA i18n, RTL, dual calendar, mobile-friendly, dark/light.
**v2 additions:**
- The verb matrix is validated server-side on every read (engine normalization, T1/T2) — a corrupt or hand-edited `verbs_json` must degrade to the LEAST privilege, never to more.
- The journal NEVER stores token secrets; snapshots contain user data only (they live behind the same session-auth as the rest of the admin API).
- Undo runs through the SAME cores the tools use (never raw table writes), so validation, ownership checks, and histories stay identical.
- Hard delete is only ever reachable through the verb-gated tool — never through soft-delete fallbacks. It applies IMMEDIATELY by design (V8) and MUST journal the full-row snapshot in the same operation — the snapshot is the recovery contract. Soft delete never auto-applies: it always pends for Ali's approval (V8).
- User-action journaling is additive and mechanical: one `journal.user()` call per mutating web handler, in the six MCP areas only. It must never change a route's response, status, or timing behavior (fire after success; failures of the journal itself are logged and swallowed — a broken activity row must never break the user's action).

---

## 7. Concepts (v2)

### 7.1 Access areas (v2 list)

| Area | Covers | Project-tied? | New in v2? |
|---|---|---|---|
| `projects` | Project record, status, where-left-off, hurdles, links, progress, changelog (read) | yes | — |
| `tasks` (Kanban) | Dev tasks, columns, order, categories, checklists | yes | — |
| `todo` | The global to-do list (sadhana board) | no | — |
| `ideas` | Sparks, folders, pins | no (spark rows) | — |
| `notes` | Vault notes + (V11) vault folders | no | folders verb in v2 |
| `sticky` | Dashboard sticky notes / quick-notebook (`quick_notes`, note + list modes) | no (optional `project_id` link is ignored for scoping) | **YES** (V7) |
| `calendar` | Derived view (project dues, todos, notes reminders) | derived | — |
| `tags` / `categories` | Global tag + task-category libraries | no | **YES** (V11, read-only) |
| not exposed | canvas, client work, billing, settings, account, tokens, backups, integrations, admin | — | carried from v1 (S5–S7) |

### 7.2 The verb matrix

A grant's `verbs_json`:

```json
{
  "projects": { "read": true,  "write": true,  "soft_delete": false, "hard_delete": false, "status_change": false },
  "tasks":    { "read": true,  "write": true,  "soft_delete": true,  "hard_delete": false },
  "todo":     { "read": false, "write": false, "soft_delete": false, "hard_delete": false },
  "ideas":    { "read": true,  "write": true,  "soft_delete": true,  "hard_delete": true },
  "notes":    { "read": true,  "write": true,  "soft_delete": true,  "hard_delete": false },
  "sticky":   { "read": true,  "write": false, "soft_delete": false, "hard_delete": false },
  "calendar": { "read": true },
  "tags":     { "read": true }
}
```

- Missing area = all-false. Unknown area/verb keys are dropped (fail closed).
- `status_change` exists only on `projects` (S3 carried: separate flag, OFF by default even with write).
- Dependency rules T1. Calendar/tags accept `read` only (write keys dropped).

### 7.3 Verb availability per area (the guardrails baked into UI + engine)

| Area | read | write | soft delete | hard delete | Notes |
|---|---|---|---|---|---|
| projects | ✓ | ✓ | ✓ → approval → trash (v1 lifecycle) | **✗ (V9)** — checkbox rendered disabled inside the Protected-areas card | status_change extra flag |
| tasks | ✓ | ✓ | ✓ → approval → project_archives shelf | ✓ immediate (V8) | hard delete skips the archive shelf |
| todo | ✓ | ✓ | ✓ → approval → trash 7d | ✓ immediate (V8) | |
| ideas | ✓ | ✓ | ✓ → approval | ✓ immediate (V8) | |
| notes | ✓ | ✓ | ✓ → approval → vault trash | ✓ immediate (V8) (= the vault "delete forever") | folders: create/rename via write verb (V11) |
| sticky | ✓ | ✓ | ✓ → approval → trash | ✓ immediate (V8) | NEW (V7) |
| calendar | ✓ | — | — | — | derived (C11, V11) |
| tags | ✓ | — | — | — | read-only (V11) |

### 7.4 The Action Journal (`mcp_actions`) — agents AND the user

One row per mutating action, whatever the actor:

| Column | Meaning |
|---|---|
| `id, user_id` | ownership |
| `actor_type` | `'agent'` (PAT or OAuth app) or `'user'` (web UI or desktop sync) — V10 |
| `actor_label` | display snapshot: the grant name for agents; "You (web)" / "You (desktop)" for user rows |
| `grant_id (no FK), grant_name` | agent attribution only (audit-outlives-grant, like v1); NULL for user rows |
| `tool, kind` | tool name for agents (route name for user rows); kind ∈ `create / update / move / soft_delete / hard_delete / status_change / undo` |
| `area, target_type, target_id, project_id` | what |
| `before_json` | the changed fields' old values (updates/moves/deletes/status); null for creates |
| `after_json` | what was written (creates/updates); for hard deletes: the FULL row snapshot (V8) |
| `after_version` | target `updated_at` at action time → undo conflict check (T4) |
| `summary` | plain-language one-liner (T8) |
| `undo_state` | `open / done / expired / conflicted / not_undoable` — user rows are born `not_undoable` (T7) |
| `undone_by_action` | the undo row's id (chains; undo-of-undo works — agent rows only) |
| `created_at, undo_expires_at` | the 7-day window (T3) |

**Undo semantics per kind:**

| kind | undo = | conflict rule |
|---|---|---|
| create | soft-delete the created row (it then lives in the module trash too) | row changed since → warn, allow force |
| update | restore the `before_json` field values (only the fields the agent touched) | version check |
| move | restore previous column + order | version check |
| soft_delete | restore (`deleted_at = NULL`) — same as the module trash restore | version check |
| hard_delete | re-insert from the full snapshot (V8: the delete applied immediately; the snapshot IS the recovery) | none (row is gone; re-insert wins) |
| status_change | restore previous status (lifecycle guards re-checked) | version check |
| undo | journaled as kind=`undo` with its own before/after — restorable the same way | version check |

**Undo applies to agent rows only in v2** (T7). User rows carry attribution and a light summary; their recovery stays in the module trash views (user-row undo is a v3 candidate, §17).

### 7.5 What does NOT change

Project scope (all/selected, `NOT_FOUND` for out-of-scope), expiry choices, master switch, token format/security model, OAuth consent flow (the consent screen renders the v2 matrix), Test connectivity, idempotency keys, the local bridge, rate limits.

**Approval semantics after V8 (the one deliberate v1 behavior change, ordered by Ali):** approval mode (direct/needs-approval) keeps governing create/update/move/status writes exactly as in v1 (approved writes journal at APPLY time). The DELETE verbs carry their own FIXED semantics instead: soft delete always pends (even on direct grants — a v1 change), hard delete never pends (even on approval-mode grants — the checkbox is the trust grant). Consequences the build must honor: the approval inbox now also receives soft-delete proposals from direct-mode grants (each marked with its grant name + mode), and `get_change_status` becomes listable whenever the grant holds ANY delete verb, not only in approval mode. Ali's own UNDO actions are never approval-gated (they are the owner's, applied directly through the cores).

---

## 8. Architecture delta

```
Settings → AI Access (web + desktop)
  ├─ Tokens & apps (list + editor)        → /api/mcp-settings/*   [verb-matrix editor]
  ├─ Approval inbox                        (unchanged)
  ├─ Activity (audit + journal MERGED)     → /api/mcp-settings/activity
  │    filters: token/app · area · kind · result · date (dual calendar)
  │    per-entry: plain summary, before→after, UNDO (7d window), conflict flow
  └─ Test connectivity                     (unchanged)

/mcp (Streamable HTTP) — tools v2:
  same tool names where agents depend on them; + hard_delete_item; + sticky tools;
  + folder tools (notes/ideas, V11); every mutating tool JOURNALS through
  the journal service on success.

ONE permission engine v2 (pure): authorize(grant, {kind: read|write|soft_delete|hard_delete|status_change, area}, target)
  reads verbs_json → falls back to v1 derivation (T2) → normalizes (T1) → deny by default.

Web + desktop routes (session-authed) — the six areas' mutating handlers each gain ONE
journal.user() call after success (V10): projects, devboard tasks, sadhana todo, vault notes,
sticky quick-notes. Desktop-sync writes arrive on these same routes → attributed "You (desktop)".
(How a desktop request is identified — UA/header — is a Phase 0 RECON item.)
```

No new Worker, no new binding, no new package. The journal is tables + a service module + instrumentation at the existing write cores.

---

## 9. Data model (migration `0073_mcp_verbs_actions.sql` — additive only)

1. `ALTER TABLE mcp_grants ADD COLUMN verbs_json TEXT;` (NULL = legacy shape, derived at read time — T2; edits write it and keep `areas_json` in sync for old readers).
2. `CREATE TABLE mcp_actions (` per §7.4 — including `actor_type` and `actor_label` `)` + indexes: `(user_id, created_at)`, `(user_id, actor_type, created_at)`, `(user_id, undo_state, undo_expires_at)`, `(target_type, target_id)`.
3. No other table changes. `quick_notes` already exists (0010/0017). Sweeper work (expiry pruning) rides the existing cron tick + `sweep.ts` pattern (audit's 90-day sweep extended to also prune journal JSONs at `undo_expires_at` and delete rows at 90 days).
4. D1 write-budget note: journaling adds ~1 row per mutating tool call AND per user web mutation (+1 per undo). The e2e rides must count this against the known D1 daily write limit — size the rides accordingly (the v1 lesson); user-action rows also mean normal daily use writes journal rows, fine on the free tier at human scale but part of the sweep math.

## 10. Permission engine v2 (`src/services/mcp/engine.ts` evolution)

- `McpActionKind` becomes `read | write | soft_delete | hard_delete | status_change`.
- `normalizeVerbs(grant)` — pure: parses `verbs_json`, drops unknown areas/verbs, enforces T1 dependencies (down, never up), enforces §7.3 availability (drops hard_delete for projects, write for calendar/tags), falls back to v1 derivation when `verbs_json` is NULL. Unit-tested to death; property: output is never MORE permissive than input.
- `authorize()` — same signature/order as v1 (switch → liveness → verb+area → scope → approval mode). New error code `HARD_DELETE_NOT_ALLOWED` (kept separate from `DELETE_NOT_ALLOWED` for honest logs).
- `toolVisible()` — verb-gated: `delete_item` needs soft_delete on the area; `hard_delete_item` needs hard_delete; folder tools need notes/ideas write; sticky tools need the sticky area; `get_change_status` is listable for approval-mode grants AND for any grant holding a delete verb (direct grants now produce pending soft deletes — V8).
- Full unit matrix re-run: every area × verb × scope × legacy-derived grant.

## 11. MCP tools v2 (`src/routes/mcp/tools.ts`)

Carried 30-tool set unchanged in name/shape, plus:
- `hard_delete_item(target_type, target_id)` — mirrors `delete_item`; no trash, no archive shelf; **applies IMMEDIATELY (V8)** — the item is deleted in the same call on any grant mode, and the FULL row snapshot is journaled with it (the 7-day log recovery is the safety net, not approval). The tool needs the `hard_delete` verb to be listed/callable at all.
- `sticky` area: `list_sticky_notes`, `get_sticky_note`, `create_sticky_note(mode, text|items, project_id?)`, `update_sticky_note`, (delete rides `delete_item` with `target_type: 'sticky'`) — the same `/api/notes` cores the dashboard widget uses. Full verb set per V7.
- (V11) `create_folder(area: notes|ideas, name)`, `rename_folder` — the recorded v1 gap.
- `delete_item` gains `target_type: 'sticky'`; per V8 it now ALWAYS pends for approval — even on direct-mode grants the response is `{ status: "pending_approval", change_id }`, approve routes to the module trash exactly as today, reject changes nothing (the v1 direct-mode instant-trash behavior is deliberately superseded).
- Every mutating tool success path calls `journal.agent(...)` — one place, in the dispatch layer where audit already hooks, so approval-applied writes journal at APPLY time (a soft-delete approval journals at its apply moment; a hard delete journals at call time with the full snapshot).
- `DATA_RULE` prompt-injection text carried onto every new tool description.

## 12. Admin API v2 (`/api/mcp-settings/*`, session-authed)

| Route | Change |
|---|---|
| `GET /grants`, `POST /grants`, `PATCH /grants/:id` | accept/return the normalized verb matrix (+ legacy view for display); validation mirrors T1/§7.3 |
| `GET /activity?actor&grantId&area&kind&result&from&to&cursor&limit` | merged timeline: journal rows (agent + user, with actor badges and undo state) + audit rows (reads/denials), newest-first, cursor-paginated (replaces the flat 50-row `/audit` view; `/audit` stays for compatibility) |
| `POST /activity/:id/undo` `{ force?: boolean }` | agent rows only (rejected for user rows): `200` restored (+ what happened) · `409` conflict (+ current version + what changed since) · `410` expired/not_undoable · runs through cores, journals the undo itself |
| `GET /overview` | gains `reversibleNow` count (the undo badge) |
| Consent screen model | renders the v2 matrix (plain-language rows per area) |

The approval inbox (`GET /pending`) now also lists soft-delete proposals from DIRECT-mode grants (V8) — each row marked with its grant name + mode so Ali always knows which token is asking.

## 13. Settings UI v2 (`public/js/mcp-settings.js` + the settings page fragment)

**Token editor — the matrix (the Cloudflare/GitHub feel, in Hibana's plain language):**

```
  What can this agent do?
                       Read      Write     Soft delete   Hard delete
  Projects             [x]       [x]       (lifecycle)   —  [ ] Change status
  Kanban (tasks)       [x]       [x]       [ ]           [ ]
  To-do list           [ ]       [ ]       [ ]           [ ]
  Ideas                [ ]       [ ]       [ ]           [ ]
  Notes                [ ]       [ ]       [ ]           [ ]
  Sticky notes         [ ]       [ ]       [ ]           [ ]
  Calendar             [ ]  (view only)
  Tags                 [ ]  (view only)

  Quick sets:  Nothing  ·  Read everything  ·  Full access
  Scope: All my projects / Only selected (picker)      Approval: Direct / Needs approval
  Expires: 7 / 30 / 90 / 365 / never
```

- Checkbox dependencies animate (T1): checking Write checks Read; unchecking Read clears Write+deletes.
- **Protected areas card (V9):** a distinct callout above or beside the matrix — "Protected areas: Projects are the spine of Hibana — agents can never hard-delete them (they archive instead). We recommend keeping hard delete off everywhere: soft-deleted items are always recoverable from trash, and hard-deleted ones only from this activity log for 7 days." The Projects hard-delete cell renders disabled inside this framing; every ENABLED hard-delete checkbox (tasks/todo/ideas/notes/sticky) carries an amber warning tone + the same nudge on hover/tap, and checking any of them adds one explicit line to the live summary: "⚠ Hard delete skips the trash and applies immediately — no approval step. Recoverable for 7 days only from this log. Grant it only to agents you fully trust." (plain language, EN+FA).
- The two delete columns explain themselves in one line each (visible on the column headers, EN+FA): Soft delete — "the agent asks you first; when you approve, the item goes to trash (recoverable)". Hard delete — "deleted immediately; recoverable 7 days only from the activity log".
- A live plain-language summary under the matrix: "This token can read Projects and Kanban, move cards, and delete tasks (recoverable). It cannot touch Notes or change project status." — the GitHub-style effective-permission sentence, extended with the hard-delete warning line whenever a hard-delete box is checked.
- Presets (T9) fill the matrix; Custom = any manual change.

**Activity tab (replaces the current audit list):**
- Filter chips: **who (agent / you)**, token/app, area, kind, result, date (dual-calendar picker), clear-filters.
- Rows: icon per kind · plain sentence (T8) · **actor badge** — "agent · <grant name>" or "you · web/desktop" (V10) · result badge · relative + absolute (Shamsi/Gregorian) time · **Undo** button on agent rows with `undo_state = open` (user rows show no undo — their trash views cover recovery).
- Undo confirm sheet: what will be restored (before → after), conflict warning when applicable, "Restore" / "Force restore" / "Cancel". Hard-delete rows show their provenance: "deleted after your approval on <date>".
- Badge on the AI Access nav: count of `reversibleNow`.
- EN + FA, RTL logical properties, mobile-friendly, sticky-footer house layout, long lists max-height + custom scrollbar.

## 14. Desktop sync (hibana-desktop)

- The desktop's unpinned `settings.html` + its JS bundle receive the same editor matrix and activity tab (same assets pattern as the v1 AI Access sync).
- Agent writes continue arriving through the board-sync ETag contract; hard-deleted tasks never reaching the desktop (row gone) is the expected sync outcome — verify with a desktop-side probe in Phase 6 (same pattern as the H5 desktop sync check).
- The desktop's own writes ride the same web routes → journaled as "You (desktop)" rows (V10) — no extra desktop instrumentation needed; Phase 0 verifies how desktop requests are distinguishable (UA/header).
- The activity/undo surface is owner-only (session auth); no desktop-specific auth changes.

## 15. Tests and acceptance

**Unit (vitest, local SQLite):**
- Engine v2: full verb matrix × areas × scopes; legacy derivation table; normalization property (never more permissive); fail-closed on corrupt JSON; **V8 semantics pinned: soft-delete actions ALWAYS `needsApproval` (any grant mode), hard-delete actions NEVER pend (immediate, any grant mode)**.
- Journal: record on every mutating path; undo round-trips per kind (create→undo→row in trash; update→undo→fields restored; move→undo→column+order back; soft_delete→undo→restored; hard_delete→undo→re-inserted; status→undo→status back); conflict detection + force flow (force journals current state); expiry sweep prunes JSONs; undo-of-undo chain; **user-action rows (V10):** web-route mutation → `actor_type='user'`, no undo endpoint acceptance, journal failure swallowed (route response unchanged).
- Admin API: matrix validation; activity merge order + pagination + actor filter; undo status codes.

**E2E (extend `e2e/mcp`, new group N — verb matrix & journal):**
- N1 editor: save/load a least-privilege matrix (kanban read-only token → exactly the read tools listed, per `tools/list`).
- N2 hard-delete tool hidden without the verb; with it (on a DIRECT-mode grant): the call APPLIES immediately (V8) → journal row `hard_delete` with the full snapshot → gone from every screen → undo re-inserts; `delete_item` on the SAME direct grant PENDS instead (approve → trash; reject → nothing deleted) — both directions of V8 proven on the wire.
- N3 sticky area: create/list/update/delete through a sticky-scoped token; isolation (notes token can't see sticky).
- N4 activity: filters (incl. the who filter), merged timeline with agent + user rows, undo from the UI, conflict flow (touch the item after the agent write → 409 path in the sheet); a user web-UI mutation appears as a "you (web)" row with no undo button (V10).
- N5 legacy grant: a v1-shaped grant derives correctly on the wire (write→read+write; allow_delete→soft_delete).
- N6 sweep: expiry pruning (direct expiry-stamp fixture — app-level time-travel, noted as a deviation from D1 time-travel which cannot rewind app tables).
- N7 user attribution: create a sticky note through the WEB UI → journal row `actor_type='user'`; the same mutation through a token → `actor_type='agent'`; both visible in the merged timeline with the right badges.
- Full rides per the house e2e spec: dev (all groups + N) and prod-smoke (§15 minimal set + N1/N4 smoke), both exit 0, orphans zero, residue zero.

**Definition of done:** all of the above green on dev and prod, REPORT.md updated with a v2 section, desktop island synced, docs (`docs/mcp/README.md` permission matrix) match the wire exactly, Changelogs + worklog ritual done, no secrets in the diff.

## 16. Phases (multi-session, in order)

| Phase | Session | Deliverable | Milestone |
|---|---|---|---|
| 0 | 0.5 | RECON v2 (spec vs repo drift; desktop island state; desktop-request identification; web-route inventory for user-action journaling) | RECON.md v2 section |
| 1 | 1 | Migration 0073 + engine v2 + normalization + full unit matrix | vitest green, commit+push |
| 2 | 1 | Journal service + undo cores + agent instrumentation of every mutating tool + sticky tools + folder tools + `hard_delete_item` (V8: immediate + snapshot) and the always-pending soft-delete path + the inbox/get_change_status V8 changes | local e2e smoke, commit+push |
| 3 | 1 | User-action instrumentation (six areas' web routes, V10) + admin API v2 (matrix, activity, undo) + unit tests | commit+push |
| 4 | 1 | Web UI (editor matrix + activity + undo) + i18n EN/FA + RTL | manual pass + commit+push |
| 5 | 1 | E2E group N + full dev ride + prod smoke | REPORT v2 section |
| 6 | 0.5 | Desktop sync + docs + deploy + final ritual | both islands live |

Sessions are sized for the sandbox reality (context limits, D1 daily write budget for rides — schedule rides after the UTC-midnight reset, the v1 lesson).

## 17. Explicitly out of scope for v2

Canvas exposure, client-work/billing, calendar write tools (needs a real events table — v3 candidate), per-token IP allowlist (V12 — v3), per-token custom rate limits, user-row undo from the activity log (V10 rows are attribution-only in v2; trash views cover user recovery — v3 candidate), agent-facing journal tools (the journal is Ali's control surface, not the agent's), bulk undo ("restore everything this token did in the last hour" — v3 candidate after v2 proves the single-undo model).

## 18. Final report (end of Phase 6)

Extend `docs/mcp/e2e/REPORT.md` with a v2 section: verdict-first safe-to-use list, the honest journey table (rides + what failures taught), the verb-matrix wire numbers (tools visible per preset), undo round-trip evidence, deviations (calendar still derived; project hard-delete guardrail; anything cut), Ali's copy-paste steps if any, and the desktop sync proof.
