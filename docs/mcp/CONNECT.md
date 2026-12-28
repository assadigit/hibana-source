# Connecting an AI client to Hibana

Every block below is copy-paste ready. **Steps marked "you do this"** need Ali's own accounts
(browsers, app UIs) — everything else is already in place on the server.

Before any of them: open **Hibana → Settings → AI Access (MCP)**, switch on
*"Let AI agents connect to Hibana"*, and create a token with the access you want
(the secret is shown once — copy it right away).

The remote endpoint is:

```
https://hibana.ir/mcp
```

---

## Claude Code (you do this — your terminal)

```bash
claude mcp add --transport http hibana https://hibana.ir/mcp \
  --header "Authorization: Bearer hib_PASTE_YOUR_TOKEN_HERE"
```

Verify it lights up:

```bash
claude mcp list
```

You should see `hibana: https://hibana.ir/mcp (HTTP) - ✔ Connected`.
(Verified with Claude Code 2.1.332: no OAuth fallback quirk — the Bearer header is honored
even though the server also advertises OAuth, so the extra `/mcp/token` route was not needed.)

## Cursor (you do this — your Cursor settings)

Add to `~/.cursor/mcp.json` (or the project's `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "hibana": {
      "url": "https://hibana.ir/mcp",
      "headers": { "Authorization": "Bearer hib_PASTE_YOUR_TOKEN_HERE" }
    }
  }
}
```

## Codex (you do this — your Codex config)

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.hibana]
url = "https://hibana.ir/mcp"

[mcp_servers.hibana.headers]
Authorization = "Bearer hib_PASTE_YOUR_TOKEN_HERE"
```

## The local bridge, for stdio-only clients

Any client that only speaks stdio (older setups, local scripts) can use the bridge in the
Hibana repo. It forwards to the same `/mcp` with your token — permissions are identical.

```json
{
  "mcpServers": {
    "hibana": {
      "command": "node",
      "args": ["/PATH/TO/hibana-source/mcp/bridge/hibana-mcp.mjs"],
      "env": {
        "HIBANA_URL": "https://hibana.ir",
        "HIBANA_TOKEN": "hib_PASTE_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

Claude Code's stdio form:

```bash
claude mcp add hibana --env HIBANA_URL=https://hibana.ir \
  --env HIBANA_TOKEN=hib_PASTE_YOUR_TOKEN_HERE -- node /PATH/TO/hibana-source/mcp/bridge/hibana-mcp.mjs
```

The self-check (run from the repo root):

```bash
HIBANA_URL=https://hibana.ir HIBANA_TOKEN=hib_PASTE_YOUR_TOKEN_HERE \
  node mcp/bridge/hibana-mcp.mjs doctor
```

It prints the whole connectivity checklist in the terminal. Works against a locally running
Hibana too (`HIBANA_URL=http://localhost:8787`).

## claude.ai in the browser (you do this — your claude.ai account)

One-time, in claude.ai:

1. Open **Settings → Connectors → Add custom connector**.
2. URL: `https://hibana.ir/mcp`
3. It opens a Hibana sign-in page: log in with your Hibana account.
4. The consent screen shows what the connector may do — pick the access (read-only is the
   safe start; choose the projects explicitly).
5. **Allow**. The connector appears in claude.ai and in Hibana under
   **Settings → AI Access → Connected apps** (edit or disconnect there at any time).

Notes: claude.ai connects through Hibana's own OAuth sign-in — no token pasting. The consent
screen names the app and the host it returns to, and warns you to look carefully at anything
that is not claude.ai.

## ChatGPT (you do this — your ChatGPT account)

One-time, in ChatGPT:

1. Open **Settings → Apps & Connectors** (on some accounts the custom-connector option
   lives behind **Developer mode** under the connector settings' advanced section — if your
   plan does not offer custom connectors at all, that is the answer: the account cannot
   add them yet).
2. **Create / Add a custom connector**.
3. URL: `https://hibana.ir/mcp`
4. It opens a Hibana sign-in page: log in with your Hibana account.
5. The consent screen shows what the connector may do and the host it returns to
   (`chatgpt.com` — read it the same careful way you would any app). Pick the access
   (read-only is the safe start; choose the projects explicitly) and **Allow**.
6. The connector appears in ChatGPT and in Hibana under
   **Settings → AI Access → Connected apps** (edit or disconnect there at any time).

Notes: the same OAuth sign-in as claude.ai — no token pasting.

## Other chat apps — Z.ai, Grok, and anything that speaks MCP

Any chat app with MCP support connects the same way. Find its MCP / AI connections /
apps setting, then use whichever recipe fits what the app asks for:

**Recipe A — the sign-in flow (no pasting).** Add the server URL `https://hibana.ir/mcp`.
If the app opens a Hibana sign-in page: log in, pick the access on the consent screen,
**Allow**. The app then appears in Hibana under **Settings → AI Access → Connected apps**.

**Recipe B — a token in a header.** If the app asks for headers instead of a sign-in:
in Hibana → **Settings → AI Access**, create a token with the access you want (the secret
is shown once — copy it right away), then add the MCP server with header name
`Authorization` and value `Bearer hib_PASTE_YOUR_TOKEN_HERE`.

(The click-by-click steps for a given app land here once a first connection is verified
on that app — if what you see differs from these recipes, trust the app's own MCP settings
page and follow whichever recipe matches it.)

## After connecting — the one-message health check

Paste this into a chat with the connected AI. It works with any client, any grant that can
read projects and move Kanban cards, and it proves the whole connection end to end:

```text
You are connected to my Hibana through MCP. Run a full health check now, then report a
short table of what worked and what failed. Do exactly this, in order:
1. Call whoami and tell me who you are acting as.
2. List my projects and their statuses.
3. Read the project "PROJECT NAME" in full, then tell me the real Kanban column names and
   how many tasks sit in each column.
4. Find the task whose title contains "KEYWORD" and tell me its current column.
5. Create one new task titled "KEYWORD ok from <this app's name>" in the project's default
   first column.
6. Add a progress note to "PROJECT NAME" reading "Litmus check from <this app's name> —
   connected and working" with today's date.
7. Do not delete or move anything. Do not touch any other project.
Then give me: one line per step (worked / failed and what it said), and one final line:
"Hibana connection: healthy" or "Hibana connection: broken".
```

Replace `PROJECT NAME` and `KEYWORD` with a real project and a word from a real task of
yours (the example above is exactly what the automated benchmark runs, with its own test
project). If every line comes back "worked" and the last line says
**Hibana connection: healthy**, the connection is proven — reads live, writes land. If a
line fails, its error names the broken step.

---

**If something does not connect:** open Settings → AI Access, press **Test** on the token —
the checklist tells you exactly which step failed and what to do.
