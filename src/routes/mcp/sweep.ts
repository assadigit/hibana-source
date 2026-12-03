// src/routes/mcp/sweep.ts — the MCP retention sweeper's cron wiring (spec §7.5/§7.6).
//
// The Workers cron's daily tick (src/index.ts scheduled handler) calls
// sweepMcpDaily. Cheap + idempotent (two DELETEs + two UPDATEs on indexed
// columns): audit rows older than 90 days go, pending approvals whose own 7-day
// expires_at passed flip to 'expired', and decided/expired proposals have their
// proposed_json purged (spec §10's data-hygiene note). The Node self-host path
// gets the same sweep lazily — sweepMcpDaily is also safe to call opportunistically
// (the admin API's overview call runs it at most once per hour via the stamp).

import type { Db } from '../../db/types'
import { mcpSweep } from '../../services/mcp/grants'

const SWEEP_INTERVAL_MS = 60 * 60 * 1000

/** The daily cron job (idempotent, cheap). */
export async function sweepMcpDaily(db: Db): Promise<void> {
  await mcpSweep(db)
}

/** The lazy hourly path for the Node self-host (no cron there): stamp-guarded
 *  so hot overview reads cost one SELECT, not a sweep. Uses the rate_limits
 *  table as the shared clock — a plain keyed row, FK-free, present on both
 *  runtimes since 0014. */
export async function sweepMcpLazy(db: Db): Promise<void> {
  const nowIso = new Date().toISOString()
  const res = await db.execute(
    `INSERT INTO rate_limits (key, window_start, count, updated_at) VALUES ('mcp:sweep', 0, 1, ?)
     ON CONFLICT(key) DO UPDATE SET count = rate_limits.count + 1, updated_at = excluded.updated_at
     WHERE rate_limits.updated_at < ?`,
    [nowIso, new Date(Date.now() - SWEEP_INTERVAL_MS).toISOString()],
  )
  if (res.changes === 0) return // swept within the hour — another request owns it
  await mcpSweep(db)
}
