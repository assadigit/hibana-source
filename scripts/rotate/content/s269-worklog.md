## Session S269 — MCP Phases 4-7: writes, the approval inbox, the remaining areas, the local bridge, the docs (2026-11-30)

**The round:** the continuation of the MCP build (HIBANA-MCP-SPEC.md §14) — Phase 2/3 had
landed in the interrupted session; this session picked up its uncommitted Phase 4 WIP,
reconciled a THREE-WAY version/migration race with the parallel S268 evergreen session, and
carried the feature to the Definition of Done.

**The race, reconciled:** the parallel session and this one both took migration 0070, sw
v469-ish, i18n v115/168/109 and package .57 within the same hour (both additive, disjoint
objects, both applied to both D1s). The evergreen 0070 pushed first and keeps the number; the
MCP migration renumbered to **0071_mcp_writes** with the d1_migrations ledger rows reconciled
by a bookkeeping-only UPDATE on pm-app-dev + pm-app-prod (name only, applied_at preserved,
zero user data; both DBs verified 70 rows = a fresh Node build's 70-file ledger). My own
third-round sw.js resolution also left a duplicate `const VERSION` — a real SyntaxError the
parallel session caught and fixed live (3deaf30f); the lesson is now a GATE: `npm run verify`
opens with `node --check public/sw.js`.

**Phase 4 (migration 0071 + ec8c1207/a17b70f2):** ONE dispatcher (authorize → approval
queue | apply) behind the same /mcp, riding the same domain cores the UI and the desktop
outbox use; the write tools (progress notes, hurdles, update_project, set_project_status
under the S3 flag, create/update/move/complete task, the to-do family, delete_item under
the D8 flag with S4 lifecycle + per-type area routing, get_change_status); expected_updated_at
concurrency, dry_run (NEVER queues — approval grants get would_be_sent_to_approval),
idempotency keys (the 0071 memo table); §7.6 attribution — project_history_log gained an
additive actor column, agent entries carry the grant's name, the project page's history feed
shows the Agent chip (EN+FA), get_project exposes it; the Approval inbox (admin API +
Settings UI + the conflict surfacing); the §7.7 write check now a REAL wire-level dry-run.

**Phase 5 (18786ccd):** the notes (vault), ideas (sparks) and calendar areas — the vault
cores with the app's own caps/normalization, sparks through the projects grammar (folder by
NAME, unknown → root; only sparks answer), the calendar as the DERIVED read-only view
(RECON §4.5: the four real sources, 400-day bound, project dues scope-filtered);
list/read/create/update per area with the same dispatcher rules.

**Phase 6 (5a10b036):** `mcp/bridge/hibana-mcp.mjs` — a zero-dependency stdio→HTTPS proxy
(config at the top, plain-language failures, token never printed) + `doctor` (the §7.7
checklist in the terminal). Verified against hibana.ir (7/7) AND a fresh local Node Hibana
(all 71 migrations on node:sqlite, 7/7, 144ms); the stdio protocol proven by hand-fed
JSON-RPC AND by the real MCP Inspector over stdio (16 tools for a kanban grant).

**Phase 7 (2338d581):** the docs/mcp/ set (README owner guide + permission matrix, CONNECT
copy-paste setups, AGENT-RULES-SNIPPET, the AGENTS.md doc-map pointer) + the sw gate +
the hardening pass (get_change_status now approval-mode-only even when named by hand;
secrets scan clean; scope lookups verified indexed — the mcp_grant_projects PK covers the
grant_id path; the CI npm-audit lane covers deps; zero new dependencies).

**Live verification (prod, the S263 probe pattern, full cleanup each time):** the Phase 4
milestone — a PAT moves a card in_progress → done through /mcp (the UI's exact stamps:
done_at + updated_at + the project touch), the board ETag moves (the §10.3 desktop-sync
signal), an approval-mode token's identical move queues → the inbox lists it → approve
applies it, the Agent chip renders in the served HTMX fragment, isolation holds (foreign
ids NOT_FOUND, read-only scoped grants see no write tools), 18/20 then 6/7 then 7/7 with
the probe's own bugs fixed (the kanban-preset grant had projects:read — correctly denied;
the chip check needed the HTMX fragment not the static shell). Real clients: Claude Code
2.1.332 `mcp add --transport http` → **✔ Connected** (no OAuth fallback quirk — /mcp/token
not needed, §6.3 resolved); the MCP Inspector over HTTPS (tools/list filtered exactly by
grant) and over the stdio bridge. A full grant sees 29 tools live; list_notes reads the
owner's real notes; list_events answers the derived view. MCP left OFF on the account
(switch restored after every probe); probe projects trashed, probe grants revoked.

**Desktop parity (hibana-desktop fdccde6):** the island re-pin to web 5a10b036 @ v0.4.1.57
on top of the M3 invite block — the pinned i18n trio now carries the invites + evergreen +
MCP keys wholesale (the M3 copyCode generation-patch retired), the M3 block survives
(probe-settings ALL GREEN incl. the invite leg), --check byte-identical idempotent. The
MCP feature itself needs NO island surface by design: AI Access lives in the unpinned
settings.html, and agent writes reach the desktop through its existing board sync.

**Ladder (each phase):** vitest 1102→1110/1102 · tsc · eslint 0 · build · portability ·
fn-shape (per-area splits; the FN-ALLOWLIST row for the S268 trigger-flip's 66-line
scheduled handler — their CI had gone red on main and was blocking every deploy behind it)
· boundaries · cache-bust · i18n 1823/1823 · escape-lint · bundle-size · precache ·
css-bundles · workers smoke · node --check sw (new). CI green on every pushed code commit;
CD deployed dev → prod each time (both workers at schema 70, sw v470, health ok).

**Honest limits:** the sandbox cannot boot the Windows desktop app (the §10.3 desktop
arrival is proven by the ETag/board-payload contract + the automated sync test, not by
watching the exe repaint); claude.ai's own connector page needs the owner's browser session
(the OAuth flow itself was HTTP-verified in Phase 3; the exact clicks live in CONNECT.md);
the dev worker's test-account copy has a stale password hash (prod is the live-probe
surface; the S268 close rotated the password — future probes need the new one from the
owner). The e2e suite is CI's lane (7/7 on the pushed commits' lanes as reported by CI).
