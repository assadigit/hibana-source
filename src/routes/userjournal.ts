// src/routes/userjournal.ts — MCP v2 Phase 3: the V10 user-action journal hook
// (HIBANA-MCP-TOKENS-SPEC.md §6 v2 addition + §8 "Web + desktop routes", the
// RECON §12.4 inventory).
//
// The six MCP areas' mutating web handlers each gain ONE journal.user() call after
// success. The contract (spec §6, pinned):
//   • ADDITIVE — it must never change a route's response, status, or timing
//     behavior: on Workers the write rides ctx.waitUntil (the tools.ts durable
//     precedent — a floating promise is cancelled once the response returns), on
//     Node it is awaited (deterministic for tests);
//   • SWALLOWED — a broken activity row must never break the user's action
//     (journalUser's own catch covers this; nothing here can throw either);
//   • ATTRIBUTED (V10/§12.2) — "You (web)" unless the X-Hibana-Client header or
//     the Go-http-client UA says the desktop app made the call ("You (desktop)").
//
// Summaries are plain-language EN one-liners (the journal's stored language — the
// agent rows' and undo rows' precedent; the Phase 4 timeline renders badges and
// times through i18n, the sentence stays as stored).

import type { Context } from 'hono'
import type { Config } from '../types'
import type { UserRow } from '../types'
import { journalUser, userActorFromSignals, type JournalKind } from '../services/mcp/journal'

/** The durable-write seam (the tools.ts `durable` precedent, kept local so the
 *  web route files never import the MCP tool registry): on Workers hand the
 *  promise to ctx.waitUntil — the response never waits on the journal; on Node
 *  there is no ExecutionContext, so await (promises always finish; tests get
 *  deterministic rows). */
function durableJournal(cfg: Config, p: Promise<unknown>): Promise<void> {
  if (cfg.waitUntil) {
    cfg.waitUntil(p)
    return Promise.resolve()
  }
  return p as Promise<void>
}

export interface WebJournalInput {
  /** The route's own name, e.g. "PATCH /api/projects/:id" (§7.4: user rows carry route names). */
  route: string
  kind: JournalKind
  area: string
  targetType: string
  targetId: string | null
  projectId?: string | null
  summary: string
  /** Best-effort cheap snapshots — whatever the route already loaded (T7). */
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
}

/** ONE journal.user() call per mutating web handler (V10). Fire after success,
 *  never inside a branch that can still fail, and never between the mutation and
 *  a response that depends on reads it could disturb. */
export async function journalWebAction(cfg: Config, c: Context<{ Variables: { user: UserRow } }>, input: WebJournalInput): Promise<void> {
  const user = c.get('user')
  if (!user?.id) return // never authed-less (requireAuth ran) — belt only
  await durableJournal(cfg, journalUser(cfg.db, {
    userId: user.id,
    route: input.route,
    kind: input.kind,
    area: input.area,
    targetType: input.targetType,
    targetId: input.targetId,
    projectId: input.projectId ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
    summary: input.summary,
    via: userActorFromSignals(c.req.header('X-Hibana-Client'), c.req.header('User-Agent')),
  }))
}
