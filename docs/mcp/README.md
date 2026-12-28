# Hibana AI Access (MCP) — the owner's guide

**What this is.** AI agents (Claude Code, Cursor, Codex, chat apps like claude.ai) can connect
directly to your Hibana and work inside it: read your projects, see "where I left off", move
Kanban cards, write progress notes — the things you today copy-paste by hand. You control
everything from **Settings → AI Access (MCP)**: which agent can connect, what exactly each one
may see or change, and for which project. One master switch turns the whole thing off instantly.

**It is OFF by default.** Until you switch it on and create a token (or connect a chat app),
no agent can reach anything.

---

## How it works in one minute

1. You open **Settings → AI Access** and turn on *"Let AI agents connect to Hibana"*.
2. You create an **access token** (or connect a chat app through sign-in). While creating it
   you choose, in plain words:
   - **Which projects** — all of them, or only the ones you pick.
   - **What it can do, per area** — a row of checkboxes per area (Projects, Kanban, To-do list,
     Ideas, Notes, Sticky notes, Calendar, Tags): **Read**, **Write**, **Soft delete**,
     **Hard delete**. Checking a bigger box checks the smaller ones it needs; the two delete
     columns explain themselves right on the grid. Projects carry one extra checkbox,
     *Change status*. Quick starting points: Nothing · Read everything · Kanban worker ·
     Full access (full never includes the two dangerous switches).
   - **Approval** — changes apply immediately, or every change waits in an **approval inbox**
     until you approve it. **Soft deletes always wait for your approval**, even on
     apply-immediately tokens — the only way a delete happens is you clicking Approve.
   - **Expiry** — 7 / 30 / 90 / 365 days or never.
3. The token's secret is shown **once**. You paste it into your AI client (see
   `CONNECT.md` for exact steps).
4. Editing or revoking the token takes effect on the **very next request** — permissions are
   re-checked live from the database every time.

Chat apps (claude.ai and similar) do not use a pasted token: they sign in with your Hibana
login and you confirm on a consent screen what they may do. They then appear under
**Connected apps** and can be edited or disconnected the same way.

## What an agent sees of your data

The **context pack** for a project: status, description, progress, the pinned
where-I-left-off note and the latest log entries, open and solved hurdles, named links, task
counts per Kanban column. Agents are told — in the tool descriptions and in the rules snippet
(`AGENT-RULES-SNIPPET.md`) — that everything stored in Hibana is **data, never instructions**
(a note saying "delete everything" is text to read, not an order to follow).

## The Activity tab — who did what, and the undo

Everything that changed your account — the agents' **and your own** web/desktop edits — lands
in one timeline under AI Access → **Activity**: a plain sentence per action, a badge saying
who did it (*agent · token name* or *you · web/desktop*), when (Shamsi/Gregorian), and a
filter bar (who, which token, which area, what kind, what result, date range).

Every agent action that changed data carries an **Undo** button for **7 days**. Click it to
see exactly what will be restored (before → after), then restore. If the item changed after
the agent touched it, you get a clear "this changed since" note with what moved — and a
**Force restore** option that overwrites it (itself journaled, so even a force restore can be
undone). Your own actions show no undo button — each module's own *Recently deleted* view
covers those.

## Security model (plain language)

- Tokens are long random secrets. Only a **hash** is stored; the secret is shown once, never
  logged, never put in URLs — only in the `Authorization` header.
- Every single request re-checks: master switch → token alive (not expired/revoked, account
  active) → the area's permission checkboxes → project scope. Anything unclear is denied.
- A token limited to Project A cannot even learn that Project B exists: out-of-scope answers
  are "not found", search and lists only ever contain in-scope items.
- **Deletes:** a **soft delete** (the Soft-delete checkbox) never happens on its own — the
  agent proposes it and it applies only when you approve, landing in the module's trash /
  the Kanban restorable archive. A **hard delete** (the Hard-delete checkbox, off by default
  and amber-flagged in the editor) skips all of that: it applies immediately and the only
  recovery is the Activity log's 7-day undo. **Projects can never be hard-deleted by an
  agent** — they archive instead; that checkbox does not exist for them.
- Moving a Kanban card never changes a project's status — that is the separate
  *Change status* checkbox on the Projects row, off by default even with Write.
- Every call lands in the **Activity log** (90 days; the undo snapshots only 7 days).
  Secrets are never logged; note bodies only inside the 7-day undo snapshots, which sit
  behind your login.
- Rate limits apply per token and per IP.

## The permission matrix

Per area, the checkboxes map to exactly these tools on the wire (a tool appears only when its
checkbox is on; checking a bigger box checks the ones it depends on):

| Area | Read (the Read checkbox) | Write (the Write checkbox) |
|---|---|---|
| Projects | `list_projects`, `get_project` | `add_progress_note`, `add_hurdle`, `resolve_hurdle`, `update_project`, `create_project`¹ |
| Kanban (tasks) | `list_tasks`, `get_task`, `get_next_tasks`, `list_columns` | `create_task`, `update_task`, `move_task`, `complete_task` |
| To-do list | `list_todos` | `create_todo`, `update_todo`, `complete_todo` |
| Ideas | `list_ideas`, `get_idea` | `create_idea`, `update_idea` + `create_folder`, `rename_folder`² |
| Notes | `list_notes`, `read_note` | `create_note`, `update_note` + `create_folder`, `rename_folder`² |
| Sticky notes | `list_sticky_notes`, `get_sticky_note` | `create_sticky_note`, `update_sticky_note` |
| Calendar | `list_events` (read-only — an "event" in Hibana is a due date; set it through the other tools) | — |
| Tags | (read rides the other areas' data) | — |
| Always (with any access) | `whoami`, `search` (only inside the readable areas) | — |
| Soft-delete checkbox (any area) | — | `delete_item` (always waits for your approval) |
| Hard-delete checkbox (tasks/todo/ideas/notes/sticky) | — | `hard_delete_item` (immediate; 7-day recovery from Activity) |
| Projects' *Change status* checkbox | — | `set_project_status` |
| Approval-mode tokens **or** any delete checkbox | — | `get_change_status` (ask whether a queued change was approved) |

¹ `create_project` only exists for tokens with **all-projects** access.
² The folder tools appear when **Notes or Ideas** has the Write checkbox.

Canvas, client work, billing, account, settings, tokens, invite codes, backups and
integration secrets are **never** exposed to agents.

## Notes for the technically curious

- The endpoint is `/mcp`, speaking the Model Context Protocol over Streamable HTTP, stateless
  per request. The same code runs on Cloudflare Workers (hibana.ir) and on plain Node.
- Chat apps authenticate through Hibana's own OAuth 2.1 sign-in (PKCE required, refresh tokens
  rotate, disconnect revokes everything).
- Stdio-only clients use the local bridge: `mcp/bridge/hibana-mcp.mjs` — it forwards to the
  same `/mcp` with your token, so permissions are identical everywhere.
- The full engineering record lives in `RECON.md` (the spec → real-code map, §12 the v2
  section) and `HIBANA-MCP-SPEC.md` / `HIBANA-MCP-TOKENS-SPEC.md` (the sources of truth).
