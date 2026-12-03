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

---

**If something does not connect:** open Settings → AI Access, press **Test** on the token —
the checklist tells you exactly which step failed and what to do.
