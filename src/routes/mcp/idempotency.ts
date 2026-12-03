// src/routes/mcp/idempotency.ts — MCP Phase 4: the create-idempotency store
// (spec §8.1: "Repeating the same key returns the first result instead of
// creating a duplicate"). Rides migration 0071's mcp_idempotency table — a
// small keyed memo per user, TTL-swept with the audit retention.

import type { Db } from '../../db/types'
import { uuid } from '../../lib/ids'

const TTL_MS = 24 * 60 * 60 * 1000 // a repeat within a day returns the memo

export async function rememberIdempotent(db: Db, userId: string, key: string, response: Record<string, unknown>): Promise<void> {
  if (!key) return
  await db.execute(
    'INSERT OR IGNORE INTO mcp_idempotency (id, user_id, key_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?)',
    [uuid(), userId, key.slice(0, 200), JSON.stringify(response), new Date().toISOString()],
  )
}

export async function recallIdempotent(db: Db, userId: string, key: string): Promise<Record<string, unknown> | null> {
  if (!key) return null
  const rows = await db.query<{ response_json: string; created_at: string }>(
    'SELECT response_json, created_at FROM mcp_idempotency WHERE user_id = ? AND key_hash = ?',
    [userId, key.slice(0, 200)],
  )
  if (!rows.length) return null
  if (new Date(rows[0].created_at).getTime() + TTL_MS < Date.now()) return null // stale — treat as new
  try {
    return JSON.parse(rows[0].response_json) as Record<string, unknown>
  } catch {
    return null
  }
}
