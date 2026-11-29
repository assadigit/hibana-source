## Session S266 — MCP Phase 0 + Phase 1: recon + foundation (2026-11-30)

**The round:** executing HIBANA-MCP-SPEC.md (the approved MCP feature — AI agents
read/write Hibana through MCP, controlled from Settings) phase by phase per its
§14, on top of v0.4.1.53 @ c12493b6.

**Phase 0 (docs/mcp/RECON.md, commit 329db301):** the full repo map — areas →
real modules (todo=sadhana_tasks, ideas=sparks, notes=vault_notes, kanban=dev_tasks,
calendar=derived due-date view), the status taxonomy correction
(spark/planning/queued/developing/awaiting_dev/operational + archived_state +
soft-delete ≠ Pending/Building/Working/Archived), the FIVE fixed kanban columns
(idea/bug/planned/in_progress/done — 'done' final), no service layer exists (routes
carry the logic; shared helpers in routes/*-helpers.ts), desktop sync = ETag board
pull + outbox through the same REST routes, existing per-entity trash reused (no
mcp_trash), MCP SDK v2 chosen (@modelcontextprotocol/server 2.4.0 +
@modelcontextprotocol/hono 2.0.2 — serves BOTH protocol eras, web-standard fetch,
Workers+Node), the CSRF carve-out scoped for token-authed endpoints only
(/oauth/authorize keeps the gate), free-tier budget verified. Baseline before any
code: vitest 1003/1003.

**Phase 1 (this commit):**
- `migrations/0068_mcp_tables.sql` — six NEW tables (mcp_settings, mcp_grants,
  mcp_grant_projects, mcp_tokens, mcp_pending_changes, mcp_audit_log), all with
  user_id + indexes, token_hash UNIQUE, purely additive.
- `src/services/mcp/` — types (areas/presets/columns), engine (authorize():
  the §9 check order, fail-closed, NOT_FOUND for out-of-scope), grants (CRUD +
  master switch + audit + 90d/7d sweeper), tokens (hib_ 47-char secrets, SHA-256
  at rest, create/rotate/revoke, live per-request authenticate).
- `src/routes/devboard-write.ts` — the behavior-neutral extraction of the devtask
  POST/PATCH cores (S257 precedent); routes/devboard/tasks.ts re-pointed; the
  s247 source-pin re-pointed with it. The MCP write tools will call the same
  functions the board UI + desktop outbox use (§6.1 one engine).
- Backup classification: mcp_settings/grants/grant_projects/pending_changes
  SNAPSHOT (user content, FK-safe order); mcp_tokens + mcp_audit_log excluded
  (the sessions/email_log classes) — the backup-audit drift guard forced the
  conscious decision, as designed.
- Tests: `src/tests/mcp-foundation.test.ts` — 22 tests: the full permission
  matrix (area × level × action × flags × scope × approval), token lifecycle
  (hash-only storage, rotate/revoke/expiry, live permission change, user
  isolation), master switch, audit + sweeper.

**Ladder (all green):** tsc --noEmit · eslint 0 warnings · vitest **1025/1025**
(+22) · prod build · portability · fn-shape (updateDevTaskCore split into
pushDoneAtRule/pushDeadlineRules to stay ≤60) · boundaries · smoke ALL PASS ·
escape-lint · bundle-size (+0.0%) · precache · cache-bust · css-bundles · i18n
1711/1711 · workers smoke (real wrangler dev + local D1).

**Notes:** the MCP service modules are not yet wired into any entry point (no
route consumes them until Phase 2) — dist bytes unchanged; the e2e suite is
CI's to run on push (no public/ changes). Deploy rides the normal CI→CD chain.
Next: Phase 2 (the /mcp endpoint + read tools + Settings UI v1 + Test
connectivity + MCP Inspector/Claude Code checks), then Phase 3 (OAuth).
