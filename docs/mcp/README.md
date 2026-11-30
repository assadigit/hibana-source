# Hibana AI Access (MCP) — the owner's guide

**What this is.** AI agents (Claude Code, Cursor, Codex, chat apps like claude.ai) can connect
directly to your Hibana and work inside it: read your projects, see "where I left off", move
Kanban cards, write progress notes — the things you today copy-paste by hand. You control
everything from **Settings → AI Access (MCP)**: which agent can connect, what each one may see
or change, and for which project. One master switch turns the whole thing off instantly.

**It is OFF by default.** Until you switch it on and create a token (or connect a chat app),
no agent can reach anything.

---

## How it works in one minute

1. You open **Settings → AI Access** and turn on *"Let AI agents connect to Hibana"*.
2. You create an **access token** (or connect a chat app through sign-in). While creating it
   you choose, in plain words:
   - **Which projects** — all of them, or only the ones you pick.
   - **What it can do, per area** — Projects, Kanban, To-do list, Ideas, Notes, Calendar:
     nothing / read / read and change.
   - **Two extra switches** (both off by default): *can delete things*, *can change a
     project's status*.
   - **Approval** — changes apply immediately, or every change waits in an **approval inbox**
     until you approve it.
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

Changes an agent makes appear in your history feed with a small **"Agent: <name>"** chip, so
you can always tell your own entries from an agent's.

## Security model (plain language)

- Tokens are long random secrets. Only a **hash** is stored; the secret is shown once, never
  logged, never put in URLs — only in the `Authorization` header.
- Every single request re-checks: master switch → token alive (not expired/revoked, account
  active) → area permission → project scope → the delete/status flags. Anything unclear is
  denied.
- A token limited to Project A cannot even learn that Project B exists: out-of-scope answers
  are "not found", search and lists only ever contain in-scope items.
- Deletes follow Hibana's own safe rules: projects and to-dos go to the **trash** (restorable),
  Kanban tasks go to the **restorable archive**. Nothing is ever hard-deleted by an agent.
- Moving a Kanban card never changes a project's status — that is the separate
  status-change permission, off by default.
- Every call lands in the **activity log** (90 days): who, what tool, what target, what
  result. Secrets and full note bodies are never logged.
- Rate limits apply per token and per IP.

## The permission matrix

| Area | Read tools | Write tools (level "read and change") |
|---|---|---|
| Projects | `list_projects`, `get_project` | `add_progress_note`, `add_hurdle`, `resolve_hurdle`, `update_project`, `create_project` |
| Kanban (tasks) | `list_tasks`, `get_task`, `get_next_tasks`, `list_columns` | `create_task`, `update_task`, `move_task`, `complete_task` |
| To-do list | `list_todos` | `create_todo`, `update_todo`, `complete_todo` |
| Ideas | `list_ideas`, `get_idea` | `create_idea`, `update_idea` |
| Notes | `list_notes`, `read_note` | `create_note`, `update_note` |
| Calendar | `list_events` (read-only — an "event" in Hibana is a due date; set it through the other tools) | — |
| Always (with any access) | `whoami`, `search` (only inside the readable areas) | — |
| With the delete flag | — | `delete_item` |
| With the status flag | — | `set_project_status` |
| Needs-approval tokens | — | `get_change_status` (ask whether a queued change was approved) |

Canvas, client work, billing, account, settings, tokens, invite codes, backups and
integration secrets are **never** exposed to agents.

## Notes for the technically curious

- The endpoint is `/mcp`, speaking the Model Context Protocol over Streamable HTTP, stateless
  per request. The same code runs on Cloudflare Workers (hibana.ir) and on plain Node.
- Chat apps authenticate through Hibana's own OAuth 2.1 sign-in (PKCE required, refresh tokens
  rotate, disconnect revokes everything).
- Stdio-only clients use the local bridge: `mcp/bridge/hibana-mcp.mjs` — it forwards to the
  same `/mcp` with your token, so permissions are identical everywhere.
- The full engineering record lives in `RECON.md` (the Phase-0 map of spec → real code) and
  `HIBANA-MCP-SPEC.md` (the source of truth).
