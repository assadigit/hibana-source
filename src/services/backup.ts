import { githubClient, type GitHubClient, type GitHubConfig } from './github'
import { categoriesUserScoped } from '../lib/categories'
import { log } from '../lib/log'
import type { Db } from '../db/types'

// Database protection (user priority). Full snapshot of every user-owned table, committed
// to the GitHub assets repo by a scheduled cron. Rule 8: users.password_hash is excluded
// and sessions is excluded entirely — credentials never touch git history.
// §15: the file carries schema_version so old snapshots stay interpretable after changes.
//
// C3 fix (2026-09-10): when BACKUP_ENCRYPTION_KEY is set, the snapshot is encrypted with
// AES-GCM (256-bit, 12-byte IV, GCM tag) BEFORE base64. The encrypted blob carries a
// magic prefix so restore auto-detects encrypted vs legacy plaintext. Without the key
// the app falls back to plaintext (dev/test convenience) — production MUST set the secret.

// Magic prefix for encrypted backups: lets restore.mjs auto-detect the format.
// Layout: b64( "HIBENC1" + 0x00 + IV(12 bytes) + ciphertext+tag )
const ENCRYPTED_MAGIC = 'HIBENC1'
const MAGIC_SEPARATOR = 0x00
const IV_BYTES = 12

/** Import a base64-encoded 32-byte key into a Web Crypto AES-GCM CryptoKey.
 * Exported since 0044: the Plan B Telegram channel (backup-planb.ts) reuses the exact
 * same key import + blob format — one encryption format across every channel. */
export async function importAesKey(b64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(b64Key)
  if (raw.byteLength !== 32) throw new Error(`BACKUP_ENCRYPTION_KEY must be 32 bytes (base64), got ${raw.byteLength}`)
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

/** Encrypt UTF-8 plaintext bytes → returns the full encrypted blob (magic + separator + IV + ciphertext).
 * Exported since 0044 for the Plan B channel (same HIBENC1 format, fresh IV per channel send). */
export async function encryptBackup(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext as BufferSource))
  // Assemble: magic string + 0x00 + IV + ciphertext (which includes the 16-byte GCM tag)
  const magicBytes = new TextEncoder().encode(ENCRYPTED_MAGIC)
  const out = new Uint8Array(magicBytes.length + 1 + iv.length + cipher.length)
  out.set(magicBytes, 0)
  out[magicBytes.length] = MAGIC_SEPARATOR
  out.set(iv, magicBytes.length + 1)
  out.set(cipher, magicBytes.length + 1 + iv.length)
  return out
}

/** Decrypt an encrypted blob back to UTF-8 plaintext bytes. */
export async function decryptBackup(key: CryptoKey, blob: Uint8Array): Promise<Uint8Array> {
  const magicBytes = new TextEncoder().encode(ENCRYPTED_MAGIC)
  if (blob.length < magicBytes.length + 1 + IV_BYTES + 16) throw new Error('encrypted blob too short')
  const sepIdx = magicBytes.length
  const ivStart = sepIdx + 1
  const cipherStart = ivStart + IV_BYTES
  const iv = blob.subarray(ivStart, cipherStart)
  const cipher = blob.subarray(cipherStart)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, cipher as BufferSource))
}

/** Does this decoded blob start with the encrypted magic prefix? */
export function isEncryptedBlob(bytes: Uint8Array): boolean {
  const magicBytes = new TextEncoder().encode(ENCRYPTED_MAGIC)
  if (bytes.length < magicBytes.length + 1) return false
  for (let i = 0; i < magicBytes.length; i++) {
    if (bytes[i] !== magicBytes[i]) return false
  }
  return bytes[magicBytes.length] === MAGIC_SEPARATOR
}

/** Decode a base64 string into bytes (handles standard + URL-safe, strips padding). */
function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')
  const bin = atob(cleaned)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Encode bytes → standard base64. btoa() throws on any codepoint above 0xFF — Persian
 * content in snapshots hits that constantly — so build the binary string in 8k chunks
 * (a spread String.fromCharCode on the whole array would blow the stack). Exported
 * since 0044: the Plan B Telegram channel writes the SAME base64 blob text into its
 * documents that this function writes into GitHub snapshot files (one format). */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(bin)
}

// Every user-owned table + support tables. FTS virtual tables are excluded on purpose
// (they rebuild from triggers). Projects_fts/changelogs_fts carry no source data of their own.
// 2026-08-28: quick_notes + the sadhana board tables were silently missing here — the daily
// backup did not cover the notebook or the to-do board ("never lose an idea" tables). Added.
// Phase 5 (§15, 2026-09-09): spark_folders (idea folders) + the dev-board tables
// (dev_tasks, task_categories, sprints, backlog_docs, backlog_doc_revisions) joined the
// snapshot — the whole-DB shape change is what the version bump below marks.
// P2.5 (F-L14+F-L15, 2026-09-02): dropped 'password_resets' (transient — like sessions,
// which is already excluded) and 'changelogs' (dead table — feature removed per
// RECOVERED.md, table intentionally left in DB but carries no live data). Shrinks the
// snapshot and stops backing up throwaway/transient rows. 0076: password_recovery_codes
// joins the same transient class (auth codes — never user content; excluded from
// SNAPSHOT_TABLES below and from the personal export classes below).
export const SNAPSHOT_TABLES = [
  'users', 'invites', 'spark_folders', 'projects', 'project_history_log', 'hurdles', 'tags', 'project_tags',
  'links', 'screenshots', 'tasks', 'payments', 'canvas_elements',
  'telegram_captures', 'telegram_links',
  'quick_notes', 'sadhana_tasks', 'sadhana_tags', 'sadhana_updates',
  'sadhana_recur_history', 'sadhana_quadrant_names',
  // WEB-2 (0081, the Quick Notebook Expansion pack): the Scratch Paper's ONE row per
  // account — user content by the pack's own first principle ("never lose an idea";
  // the row never deletes, Clear writes ''). Caught by the backup-audit drift guard
  // the moment the table materialized. FK-safe: user_id FKs users (restored above).
  'scratch_papers',
  // WEB-3 (0082, the Quick Notebook Expansion pack): the Link Dump's rows — the
  // same "never lose an idea" class (a dumped URL is an idea parked for later).
  // FK-safe: user_id FKs users (restored above).
  'link_dumps',
  // Notes Vault (0057, S53): the /notes knowledge base — folders BEFORE notes
  // (vault_notes.folder_id is FK'd to note_folders; the list stays restore-safe).
  // Caught by the backup-audit drift guard the moment the tables materialized.
  'note_folders', 'vault_notes',
  // Session 20 (backup-coverage audit): task_categories + sprints are FK PARENTS of
  // dev_tasks (category_id, sprint_id) — they now precede it so the list is truly
  // FK-safe for restores that enforce constraints. dev_task_tags (0029) and
  // project_archives (0046) were missing from the snapshot entirely — archived dev
  // tasks and task-tag links would have been silently lost on restore ("never lose an
  // idea" tables). Both are project-scoped children, so they sit after their parents.
  // S152 (0062): the GLOBAL category library + the per-project join are FK parents of
  // dev_tasks.category_id too — categories BEFORE project_categories BEFORE dev_tasks.
  'categories', 'project_categories', 'task_categories',
  // S250 (0066 — STRATEGIES-SPEC §3): the strategy registry — an FK PARENT of
  // sprints.strategy_id, so it precedes sprints (FK-safe restore order). Caught by
  // the backup-audit drift guard the moment the table materialized — a strategy is
  // user content ("never lose an idea").
  'strategies',
  'sprints', 'dev_tasks', 'dev_task_tags',
  // S240 (0065 — spec pack §14): the task-dependency edges — BOTH columns FK dev_tasks,
  // so they sit after it (FK-safe restore order). Caught by the backup-audit drift
  // guard the moment the table materialized — a dependency edge is user content.
  'dev_task_deps',
  'project_archives',
  'backlog_docs', 'backlog_doc_revisions',
  // MCP (0068, HIBANA-MCP-SPEC §10): the permission CONFIG is user content — the
  // grants Ali carefully shaped (areas/scope/flags/approval), their selected-project
  // lists, the master switch, and the approval inbox's queued agent writes
  // ("never lose your place"). FK-safe order: grants before grant_projects (which
  // also FKs projects, already above) before pending_changes. mcp_tokens is
  // deliberately NOT here — auth credentials are the sessions class (rule 8):
  // a restore re-issues tokens; the audit log is 90-day diagnostics (email_log class).
  'mcp_settings', 'mcp_grants', 'mcp_grant_projects', 'mcp_pending_changes',
  // MCP v2 (0073, HIBANA-MCP-TOKENS-SPEC §9): the Agent Action Journal — its
  // before/after snapshots ARE user content (the 7-day undo recovery state:
  // "agent deleted something by mistake → restore from the log"). User rows
  // carry attribution + light summaries; agent rows carry the undo payloads.
  // The 90-day/7-day sweeps prune on their own schedule; a restore keeps
  // whatever window remains. FK-safe: user_id FKs users (restored above);
  // grant_id deliberately has NO FK (rows must outlive grants).
  'mcp_actions',
  // MCP OAuth (0069): the client registry (names + registered redirects) is the
  // config half of the connected-apps list; codes + issued tokens are transient
  // auth state, EXCLUDED (the drift guard's documented classes).
  'mcp_oauth_clients',
  // S30 (2026-09-12): project_progress_log REMOVED — 0051 dropped the table with the
  // manual progress box (user request "remove the whole thing"). Old snapshots that
  // still carry a project_progress_log key restore harmlessly: restore.mjs only writes
  // tables it finds in the target schema (IF-EXISTS guarded), and the table no longer
  // exists, so the key is skipped.
] as const

interface Snapshot {
  schema_version: number
  exported_at: string
  missing_tables?: string[] // S53 race guard: tables absent at snapshot time (migration pending)
  data: Record<string, unknown[]>
}

export async function buildSnapshot(db: Db): Promise<Snapshot> {
  const data: Record<string, unknown[]> = {}
  // S53 (2026-09-16): deploy-vs-migrate race guard. A migration can land in the repo
  // (and deploy via CD) BEFORE the owner applies it to a remote D1 — the snapshot then
  // crashed on its first SELECT against the missing table and the WHOLE daily backup
  // failed (worse than a partial one). Now: a missing table is skipped and recorded in
  // `missing_tables` so the gap is loud and visible (never silently absent) — restore
  // scripts key on tables present in `data`, so an older snapshot restores cleanly.
  const missing: string[] = []
  for (const table of SNAPSHOT_TABLES) {
    let rows: Record<string, unknown>[] = []
    try {
      rows = await db.query(`SELECT * FROM ${table}`)
    } catch {
      missing.push(table)
      continue
    }
    if (table === 'users') {
      // Rule 8: never backup password hashes.
      data[table] = rows.map((r) => {
        const { password_hash: _drop, ...safe } = r
        return safe
      })
    } else {
      data[table] = rows
    }
  }
  if (missing.length) {
    // Loud, not silent: the errorlog row makes the gap visible to the admin panel,
    // and missing_tables rides in the snapshot itself.
    log.warn('backup_missing_tables', { tables: missing.join(','), hint: 'migration not applied?' })
  }
  return {
    schema_version: 20261228,
    // Session 20 (backup-coverage audit): bumped 20260910 → 20260920 (snapshot shape
    // changed: +project_archives, +dev_task_tags; dev-board cluster reordered FK-safe).
    // Old snapshots stay interpretable — the restore scripts key on table names present
    // in the data, not on the table list. WEB-2 (0081): +scratch_papers → 20261227. WEB-3 (0082): +link_dumps → 20261228.
    exported_at: new Date().toISOString(),
    missing_tables: missing,
    data,
  }
}

// ---------------------------------------------------------------------------------
// Personal export scope (security fix 2026-08-28). GET /api/export?format=json used to
// call buildSnapshot() — the WHOLE-DB shape the owner's backup cron uses — which meant any
// authenticated member could download every other user's data under open registration.
// buildUserSnapshot() returns only the requesting user's rows:
//   - users: the user's own row (password_hash stripped, rule 8)
//   - user_id-scoped tables: WHERE user_id = ?
//   - project-scoped tables: WHERE project_id IN (the user's projects, soft-deleted included)
//   - sadhana-children: WHERE task_id IN (the user's sadhana tasks)
// Deliberately EXCLUDED from a personal export: invites + password_resets +
// password_recovery_codes (0076 — platform/auth state, not user content), sessions
// (rule 8), email_verifications/rate_limits/
// telegram_note_sessions/sadhana_reminder_logs (transient server state).
// ---------------------------------------------------------------------------------

/** Tables scoped directly by user_id. S57: note_folders BEFORE vault_notes (the
 * folder is the FK parent — the restore order stays constraint-safe), and NO
 * deleted_at filter: a personal backup carries the Trash too (the whole-DB
 * buildSnapshot has never filtered soft-deleted rows; "trash is not content" applies
 * to the Obsidian READ export, not to backups). */
const USER_SCOPED_EXPORT_TABLES = [
  'projects', 'spark_folders', 'tags', 'quick_notes',
  'note_folders', 'vault_notes',
  'canvas_elements',
  'telegram_captures', 'telegram_links', 'sadhana_tasks', 'sadhana_quadrant_names',
  // WEB-2 (0081): the account's Scratch Paper rides the personal export too.
  'scratch_papers',
  // WEB-3 (0082): the account's dumped links ride the personal export too.
  'link_dumps',
] as const
/** Tables that scope through projects.project_id (the user's projects, incl. soft-deleted). */
const PROJECT_SCOPED_EXPORT_TABLES = [
  'project_history_log', 'hurdles', 'links', 'screenshots',
  'tasks', 'payments', 'project_tags',
  // Session 20: archived dev tasks + the dev-board cluster are user content too — a
  // personal export without them loses archived work ("never lose an idea").
  'project_archives', 'dev_tasks',
  'project_categories', 'task_categories', 'strategies', 'sprints', 'backlog_docs',
] as const
/** Tables that scope through dev_tasks.task_id (no project_id column of their own). */
const DEV_TASK_CHILD_EXPORT_TABLES = ['dev_task_tags'] as const
/** S240 (0065): task-dependency edges in the personal export — scoped by EITHER
 * endpoint (blocker_task_id/blocked_task_id; the service layer enforces same-project
 * so one endpoint suffices in practice — the OR is the belt). */
const DEV_DEP_EXPORT_TABLES = ['dev_task_deps'] as const
/** Tables that scope through backlog_docs.doc_id (no project_id column of their own). */
const BACKLOG_CHILD_EXPORT_TABLES = ['backlog_doc_revisions'] as const
/** Tables that scope through sadhana_tasks.task_id. */
const SADHANA_CHILD_EXPORT_TABLES = [
  'sadhana_tags', 'sadhana_updates', 'sadhana_recur_history',
] as const

export async function buildUserSnapshot(db: Db, userId: string): Promise<Snapshot> {
  const data: Record<string, unknown[]> = {}
  const missing: string[] = []

  // S57 schema-race guard (the same window buildSnapshot guards): a remote D1 can lag
  // the deployed code by migrations — the first SELECT against a not-yet-migrated
  // table then took the WHOLE personal JSON export down with a 500 (the user's
  // "download my data" button). A missing table is skipped + recorded in
  // missing_tables; only "no such table" counts as missing — real errors propagate.
  const guardedQuery = async (
    table: string,
    sql: string,
    params: unknown[] = [],
  ): Promise<Record<string, unknown>[] | null> => {
    try {
      return (await db.query(sql, params)) as Record<string, unknown>[]
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!/no such table/i.test(msg)) throw err
      missing.push(table)
      return null
    }
  }

  // Own profile row, rule 8 applied.
  const users = await db.query('SELECT * FROM users WHERE id = ?', [userId])
  data.users = users.map((r) => {
    const { password_hash: _drop, ...safe } = r
    return safe
  })

  for (const table of USER_SCOPED_EXPORT_TABLES) {
    const rows = await guardedQuery(table, `SELECT * FROM ${table} WHERE user_id = ?`, [userId])
    if (rows) data[table] = rows
  }
  for (const table of PROJECT_SCOPED_EXPORT_TABLES) {
    const rows = await guardedQuery(
      table,
      `SELECT * FROM ${table} WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?)`,
      [userId],
    )
    if (rows) data[table] = rows
  }
  for (const table of SADHANA_CHILD_EXPORT_TABLES) {
    const rows = await guardedQuery(
      table,
      `SELECT * FROM ${table} WHERE task_id IN (SELECT id FROM sadhana_tasks WHERE user_id = ?)`,
      [userId],
    )
    if (rows) data[table] = rows
  }
  for (const table of DEV_TASK_CHILD_EXPORT_TABLES) {
    const rows = await guardedQuery(
      table,
      `SELECT * FROM ${table} WHERE task_id IN (SELECT id FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?))`,
      [userId],
    )
    if (rows) data[table] = rows
  }
  // S240 (0065): deps ride the personal export — both endpoints scoped to the user's
  // own dev_tasks (guardedQuery keeps the S57 lagging-D1 partial-export shape).
  for (const table of DEV_DEP_EXPORT_TABLES) {
    const rows = await guardedQuery(
      table,
      `SELECT * FROM ${table} WHERE blocker_task_id IN (SELECT id FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?))
         OR blocked_task_id IN (SELECT id FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?))`,
      [userId, userId],
    )
    if (rows) data[table] = rows
  }
  for (const table of BACKLOG_CHILD_EXPORT_TABLES) {
    const rows = await guardedQuery(
      table,
      `SELECT * FROM ${table} WHERE doc_id IN (SELECT id FROM backlog_docs WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?))`,
      [userId],
    )
    if (rows) data[table] = rows
  }
  // S152 → S181 (0064): the category library is USER-SCOPED — a personal export is
  // simply the caller's own rows (user_id). The legacy slice query (used-projects
  // subselects) still serves a not-yet-migrated D1 so exports never break in the
  // deploy-ahead window.
  const catScoped = await categoriesUserScoped(db)
  const catRows = catScoped
    ? await guardedQuery('categories', 'SELECT * FROM categories WHERE user_id = ?', [userId])
    : await guardedQuery(
        'categories',
        `SELECT DISTINCT c.* FROM categories c
         WHERE c.id IN (SELECT category_id FROM project_categories WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?))
            OR c.id IN (SELECT category_id FROM dev_tasks WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?))`,
        [userId, userId],
      )
  if (catRows) data.categories = catRows

  return {
    // Session 20: bumped 20260828 → 20260920 (shape changed: +project_archives, dev_tasks,
    // dev_task_tags, task_categories, sprints, backlog_docs, backlog_doc_revisions —
    // the personal export now covers the whole dev-board cluster + archives).
    // S57: shape changed again (+note_folders, +vault_notes — the Notes Vault joins the
    // personal export; soft-deleted notes included). Restore scripts key on table
    // names present in `data`, so older readers simply don't see the new keys.
    // S152: +categories (the used slice) +project_categories → 20260926.
    // S240 (0065): +dev_task_deps (the dependency edges) → 20261105.
    // S250 (0066): +strategies (the strategy tier) → 20261107.
    // WEB-2 (0081): +scratch_papers (the account's Scratch Paper joins the personal
    // export) → 20261227. WEB-3 (0082): +link_dumps (the dumped links) → 20261228.
    schema_version: 20261228,
    exported_at: new Date().toISOString(),
    missing_tables: missing,
    data,
  }
}

export async function backupToGitHub(db: Db, gh: GitHubConfig, _ownerUserId?: string, keepN = BACKUP_RETENTION_DEFAULT, encryptionKey?: string): Promise<{ path: string; url: string; retained: string[] }> {
  const snapshot = await buildSnapshot(db)
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const path = `backups/snapshot-${ts}.json`
  const client = githubClient(gh)
  // btoa() throws on any codepoint above 0xFF — Persian content in the snapshot JSON
  // would kill the nightly backup. Encode to UTF-8 bytes and build the binary string in
  // 8k chunks (a spread String.fromCharCode on the whole array would blow the stack).
  //
  // C3 fix (2026-09-10): if an encryption key is configured, the UTF-8 bytes are
  // encrypted with AES-GCM before base64 — the GitHub repo never holds plaintext.
  // Without a key (dev/test) the behavior is unchanged (plaintext base64, auto-detected
  // by restore on read via the HIBENC1 magic prefix).
  const jsonBytes = new TextEncoder().encode(JSON.stringify(snapshot, null, 2))
  let bytesForBase64: Uint8Array = jsonBytes
  let encrypted = false
  if (encryptionKey) {
    const key = await importAesKey(encryptionKey)
    bytesForBase64 = await encryptBackup(key, jsonBytes)
    encrypted = true
  }
  const b64 = bytesToBase64(bytesForBase64)
  const pushed = await client.pushFile(path, b64, encrypted ? 'Hibana automated backup (encrypted)' : 'Hibana automated backup')
  const retained = await enforceRetention(client, keepN)
  return { path, url: pushed.html_url, retained }
}

// Backup retention (ROADMAP P2): snapshots accumulate daily forever; without cleanup the
// assets repo grows without bound. Keep only the newest N. Filenames carry ISO-8601 UTC
// timestamps, so lexicographic order == chronological order — "newest" is the highest name.
export const BACKUP_RETENTION_DEFAULT = 120 // 4×/day × 2 workers (dev+prod) = 8/day → 120 ≈ 15 days of snapshots

/** Pure convenience for tests/blob expectations: which snapshot files are older than the newest `keepN`? */
export function selectOldBackups(paths: string[], keepN: number): string[] {
  const n = Math.max(1, Math.floor(keepN))
  const snapshots = paths
    .filter((p) => p.split('/').pop()?.startsWith('snapshot-') && p.endsWith('.json'))
    .sort()
  return snapshots.slice(0, Math.max(0, snapshots.length - n))
}

/**
 * Best-effort prune of backups/snapshot-*.json beyond the newest `keepN`.
 * Never throws: a failed prune must never fail the backup itself — snapshots merely
 * accumulate until the next successful run (safe direction).
 */
export async function enforceRetention(gh: GitHubClient, keepN = BACKUP_RETENTION_DEFAULT): Promise<string[]> {
  const n = Math.max(1, Math.floor(keepN))
  let entries
  try {
    entries = await gh.listDir('backups')
  } catch {
    return [] // cannot list — skip pruning this run
  }
  const byName = entries
    .filter((e) => e.name.startsWith('snapshot-') && e.name.endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name))
  const doomed = byName.slice(0, Math.max(0, byName.length - n))
  const deleted: string[] = []
  for (const entry of doomed) {
    try {
      await gh.deleteFile(entry.path, entry.sha)
      deleted.push(entry.path)
    } catch {
      // leave it; the next run tries again
    }
  }
  return deleted
}