import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth } from '../auth/middleware'
import { jsonBody, extForMime, mimeForPath, sniffImageMime, isHtmx, identityCacheControl } from '../lib/http'
import { toastHtml } from '../lib/html'
import { localeOf, trFor } from '../lib/i18n'
import { calendarFor } from '../lib/jalali'
import { uuid } from '../lib/ids'
import { githubClient, type GitHubConfig } from '../services/github'
import { getRegistry } from '../services/ai-catalog'
import { TELEGRAM_BOT } from './integrations/telegram-helpers'
import { purgeShotBytes } from '../services/shotstore'
import { NB_FONT_LATIN_CHOICES, NB_FONT_FA_CHOICES } from './quicknotes-helpers'
import { clientIp, hitRateLimit, RATE_RULES } from '../services/ratelimit'
import type { Config, UserRow, InviteRow } from '../types'
import { errJson, ErrorCode } from '../lib/errors'
import { uuidSchema } from '../validation/schemas'

// Settings (spec §5.8): language/calendar/timezone live on the user record (multi-device).
// Theme is a per-device preference and stays in localStorage (§14) — no schema change needed.
// Profile picture (user request): bytes go to the GitHub assets repo like screenshots (§8);
// D1 keeps only `users.avatar_path`. The Worker proxies reads so the token never reaches the
// browser, and every lookup is scoped to the authenticated user (rule 1).

const prefsSchema = z
  .object({
    language_pref: z.enum(['en', 'fa']).optional(),
    calendar_pref: z.enum(['gregorian', 'shamsi']).optional(),
    timezone: z.string().max(64).optional(),
    // Dashboard view options (user request 2026-08-26) — columns added in migration 0022.
    dash_show_header: z.union([z.literal(0), z.literal(1)]).optional(),
    dash_show_projects: z.union([z.literal(0), z.literal(1)]).optional(),
    dash_show_todo: z.union([z.literal(0), z.literal(1)]).optional(),
    dash_show_notebook: z.union([z.literal(0), z.literal(1)]).optional(),
    dash_show_activity: z.union([z.literal(0), z.literal(1)]).optional(),
    // S08/F5: the check-in strip's toggle — the newest member of the 0022 family
    // (same shape, same PATCH arm, the generic SET builder below does the write).
    dash_show_checkin: z.union([z.literal(0), z.literal(1)]).optional(),
    // WEB-3 (migration 0082): the Link Dump section's dashboard visibility — same
    // 0022 family shape (0 = hidden, 1 = shown; hiding never touches the rows).
    link_dump_visible: z.union([z.literal(0), z.literal(1)]).optional(),
    // WEB-6 (migration 0083): the unified Quick Notebook settings — the module
    // visibility toggles + the sticky notes' default color (one modal, the owner's
    // order). Same family shape as the dash_show_* columns.
    scratch_visible: z.union([z.literal(0), z.literal(1)]).optional(),
    notes_visible: z.union([z.literal(0), z.literal(1)]).optional(),
    sticky_default_color: z.enum(['yellow', 'green', 'pink', 'blue']).optional(),
    // WEB-8 (migration 0084): the notebook's font prefs — the handwriting face for
    // the scratch paper + the sticky notes, and the sticky text size (the settings
    // modal's newest members, the 0083 family shape verbatim).
    // WEB-10: nb_font widens to the FIVE-face picker (the owner's "give option to
    // user to choose it themselves"); 'handwriting' stays legal (the WEB-8/9
    // stored value — notebookPrefsOf normalizes it to 'kalam' at render).
    nb_font: z.enum(['default', 'handwriting', 'kalam', 'patrick-hand', 'indie-flower', 'gloria', 'shadows']).optional(),
    // WEB-12 (migration 0088 — the owner's font pack): the handwriting pair — a
    // LATIN face and a PERSIAN face chosen independently (two dropdowns in the
    // settings modal). '' (never written) falls to the legacy nb_font slug at
    // render; an explicit 'default' overrides it. The Persian side has no legacy
    // face — '' renders as 'default'.
    nb_font_latin: z.enum(NB_FONT_LATIN_CHOICES).optional(),
    nb_font_fa: z.enum(NB_FONT_FA_CHOICES).optional(),
    sticky_font_size: z.enum(['s', 'm', 'l']).optional(),
    // WEB-9 (migration 0085): the scratch paper's toolbar reachability — 'auto'
    // (the floating selection pill alone) | 'always' (docked full-width + flat).
    sp_toolbar: z.enum(['auto', 'always']).optional(),
    // WEB-10 (migration 0086): the notebook's writing weight — 'regular' (the 400
    // base, the bold-toggle fix) | 'bold' (600 on the paper + stickies + composer).
    nb_weight: z.enum(['regular', 'bold']).optional(),
    // WEB-11 (migration 0087): the scratch paper's window height — 's' (4 ruled
    // rows) | 'm' (the 6-row default) | 'l' (10 rows). The CSS keys off the
    // #notebook[data-nb-sp-height] attr (scratchpaper.css owns the counts).
    sp_height: z.enum(['s', 'm', 'l']).optional(),
    dash_order: z
      .string()
      .regex(/^[a-z]+(,[a-z]+)*$/)
      .max(120)
      .optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'empty update' })

// The client normalizes the picture to a 256×256 PNG before sending (canvas cover-crop),
// so the payload is tiny and the MIME is pinned.
const avatarUploadSchema = z.object({
  dataBase64: z.string().min(1).max(3_500_000), // ≪ GitHub's 100MB cap (spec §8); a 256px PNG is a few KB
  mimeType: z.string().regex(/^image\/(png|jpeg|webp)$/),
})

// S75: the trash listing, extracted from GET /trash so the settings OVERVIEW (below)
// composes the exact same rows without a self-fetch. user_id-scoped (rule 1); the
// purge cutoff is duplicated in days, not SQL, because the listing must NOT filter by
// age — an item at day 7 minus one hour still shows (days_left 0 = "purges today")
// right up until the cron runs.
async function collectTrashItems(cfg: Config, userId: string): Promise<{ id: string; kind: 'project' | 'note' | 'todo'; title: string; snippet: string | null; deleted_at: string; days_left: number }[]> {
  const DAY = 24 * 3600 * 1000
  const now = Date.now()
  const daysLeft = (deletedAt: string) => Math.max(0, 7 - Math.floor((now - Date.parse(deletedAt)) / DAY))
  const items: { id: string; kind: 'project' | 'note' | 'todo'; title: string; snippet: string | null; deleted_at: string; days_left: number }[] = []

  const projects = await cfg.db.query<{ id: string; title: string; deleted_at: string }>(
    'SELECT id, title, deleted_at FROM projects WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 50',
    [userId],
  )
  for (const p of projects) items.push({ id: p.id, kind: 'project', title: p.title, snippet: null, deleted_at: p.deleted_at, days_left: daysLeft(p.deleted_at) })

  const notes = await cfg.db.query<{ id: string; title: string | null; content: string; kind: string; deleted_at: string }>(
    'SELECT id, title, content, kind, deleted_at FROM quick_notes WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 50',
    [userId],
  )
  for (const n of notes) {
    // List notes store their tasks as JSON items — surface the first line either way;
    // the UI truncates to one row, this is a recognition hint, not the full content.
    let first = n.content
    if (n.kind === 'list') {
      try {
        const arr = JSON.parse(n.content) as { t?: string }[]
        if (Array.isArray(arr) && arr.length) first = String(arr[0]?.t ?? '')
      } catch { /* unparseable list — fall back to raw content */ }
    }
    items.push({ id: n.id, kind: 'note', title: n.title || first.slice(0, 80) || '(untitled)', snippet: first.slice(0, 120), deleted_at: n.deleted_at, days_left: daysLeft(n.deleted_at) })
  }

  const todos = await cfg.db.query<{ id: string; title: string; deleted_at: string }>(
    'SELECT id, title, deleted_at FROM sadhana_tasks WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 50',
    [userId],
  )
  for (const t of todos) items.push({ id: t.id, kind: 'todo', title: t.title, snippet: null, deleted_at: t.deleted_at, days_left: daysLeft(t.deleted_at) })

  items.sort((a, b) => Date.parse(b.deleted_at) - Date.parse(a.deleted_at))
  return items.slice(0, 100)
}

export function settingsRoutes(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow } }>()
  app.use('*', requireAuth(cfg))

  const gh = () => githubClient(cfg.github as GitHubConfig)

  // Remove a remote file (best-effort): the Contents API needs the current SHA to delete,
  // so list the dir to find it. Failures just leave the old file — never fatal.
  async function removeRemote(path: string | null | undefined): Promise<void> {
    if (!path) return
    const parts = path.split('/').filter(Boolean)
    const name = parts[parts.length - 1] ?? ''
    const dir = parts.slice(0, -1).join('/')
    try {
      const entries = await gh().listDir(dir)
      const entry = entries.find((e) => e.name === name)
      if (entry) await gh().deleteFile(entry.path, entry.sha)
    } catch {
      /* best-effort */
    }
  }

  app.get('/', async (c) => {
    const u = c.get('user')
    return c.json({
      prefs: {
        language_pref: u.language_pref,
        calendar_pref: calendarFor(u.language_pref),
        timezone: u.timezone,
        dash_show_header: u.dash_show_header,
        dash_show_projects: u.dash_show_projects,
        dash_show_todo: u.dash_show_todo,
        dash_show_notebook: u.dash_show_notebook,
        dash_show_activity: u.dash_show_activity,
        dash_show_checkin: u.dash_show_checkin,
        link_dump_visible: u.link_dump_visible,
        scratch_visible: u.scratch_visible,
        notes_visible: u.notes_visible,
        sticky_default_color: u.sticky_default_color,
        nb_font: u.nb_font,
        // WEB-12 (0088): the pair's RAW columns ('' = never written; the SSR's
        // notebookPrefsOf owns the effective-slug fallback law).
        nb_font_latin: u.nb_font_latin,
        nb_font_fa: u.nb_font_fa,
        sticky_font_size: u.sticky_font_size,
        sp_toolbar: u.sp_toolbar,
        nb_weight: u.nb_weight,
        sp_height: u.sp_height,
        dash_order: u.dash_order,
      },
    })
  })

  // S75 (§10-F4, the named perf candidate): the settings OVERVIEW — one request
  // composes every READ the settings page needs on load: prefs, me, invites, the AI
  // model registry, telegram link status, and the trash listing. The page previously
  // fired 8 parallel JSON GETs (three of them literal duplicates: /api/settings ×2
  // for prefs+views, /api/auth/me ×2 for account+avatar, /api/ai/models ×2 via the
  // soft-nav safety re-run) — S69 measured the shotgun at ~1s summed apiMs cold.
  // Each slice keeps its standalone endpoint's EXACT response shape, so every legacy
  // consumer (and every post-mutation refresh, which stays targeted on purpose)
  // keeps working unchanged. user_id-scoped (rule 1); Zod-validated queryless GET.
  app.get('/overview', async (c) => {
    const user = c.get('user')
    const [trashItems, inviteRows] = await Promise.all([
      collectTrashItems(cfg, user.id),
      user.role === 'owner'
        ? cfg.db.query<InviteRow>('SELECT * FROM invites ORDER BY created_at DESC')
        : cfg.db.query<InviteRow>('SELECT * FROM invites WHERE created_by = ? ORDER BY created_at DESC', [user.id]),
    ])
    return c.json({
      prefs: {
        language_pref: user.language_pref,
        calendar_pref: calendarFor(user.language_pref),
        timezone: user.timezone,
        dash_show_header: user.dash_show_header,
        dash_show_projects: user.dash_show_projects,
        dash_show_todo: user.dash_show_todo,
        dash_show_notebook: user.dash_show_notebook,
        dash_show_activity: user.dash_show_activity,
        dash_show_checkin: user.dash_show_checkin,
        link_dump_visible: user.link_dump_visible,
        scratch_visible: user.scratch_visible,
        notes_visible: user.notes_visible,
        sticky_default_color: user.sticky_default_color,
        nb_font: user.nb_font,
        // WEB-12 (0088): the pair's RAW columns ('' = never written — the client
        // only reads these for the settings page's own display; the SSR's
        // notebookPrefsOf owns the effective-slug fallback law).
        nb_font_latin: user.nb_font_latin,
        nb_font_fa: user.nb_font_fa,
        sticky_font_size: user.sticky_font_size,
        sp_toolbar: user.sp_toolbar,
        nb_weight: user.nb_weight,
        sp_height: user.sp_height,
        dash_order: user.dash_order,
      },
      // Same shape as GET /api/auth/me.
      me: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          avatar_path: user.avatar_path,
          language_pref: user.language_pref,
          calendar_pref: calendarFor(user.language_pref),
          timezone: user.timezone,
          created_at: user.created_at,
        },
      },
      // Same shape as GET /api/auth/invites (JSON path).
      invites: inviteRows,
      // Same shape as GET /api/ai/models (S267 M2: the evergreen registry — models +
      // default keep their pre-M2 meaning; fetchedAt + source are additive).
      ai: await getRegistry(cfg.db),
      // Same shape as GET /api/telegram/status.
      telegram: { ok: true, bot: TELEGRAM_BOT.handle, botUrl: TELEGRAM_BOT.url, linked: !!user.telegram_chat_id, chat_id: user.telegram_chat_id },
      // Same shape as GET /api/settings/trash.
      trash: { items: trashItems },
    })
  })

  app.patch('/', async (c) => {
    const body = await jsonBody<z.infer<typeof prefsSchema>>(c, prefsSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    const t = trFor(c)
    const sets: string[] = []
    const params: unknown[] = []
    for (const [k, v] of Object.entries(body)) {
      sets.push(`${k} = ?`)
      params.push(v)
    }
    // Calendar always follows language (user decision 2026-08-25): fa → shamsi, en →
    // gregorian. A submitted calendar_pref is ignored; we store the derived value so any
    // stale reader still sees the truth.
    sets.push('calendar_pref = ?')
    params.push(calendarFor(body.language_pref ?? c.get('user').language_pref))
    params.push(user.id)
    await cfg.db.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params)
    if (isHtmx(c)) return c.html(toastHtml(t('Preferences saved', 'ترجیحات ذخیره شد'), localeOf(c), undefined, 'ok'))
    return c.json({ ok: true })
  })

  // Upload/replace the profile picture. Replaces the previous remote file (best-effort).
  app.put('/avatar', async (c) => {
    // M8 fix (2026-09-10): wire the upload rate limiter — avatar uploads push bytes into
    // the GitHub assets repo. 30 req/60s per IP.
    if (await hitRateLimit(cfg.db, RATE_RULES.upload, clientIp(c))) {
      return c.json({ error: ErrorCode.rate_limited, message: 'Too many uploads — wait a minute and try again.' }, 429)
    }
    const body = await jsonBody<z.infer<typeof avatarUploadSchema>>(c, avatarUploadSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const user = c.get('user')
    if (!cfg.github.token) return errJson(c, ErrorCode.github_not_configured)
    // SEC-9 (S198/S199): sniff the leading bytes — the declared mimeType must match
    // the actual container (a mislabeled or scripted payload dies here, before any push).
    const sniffed = sniffImageMime(Uint8Array.from(atob(body.dataBase64.slice(0, 64)), (ch) => ch.charCodeAt(0)))
    if (sniffed !== body.mimeType) return errJson(c, ErrorCode.invalid_image)
    const path = `avatars/${user.id}/avatar-${Date.now()}-${uuid().slice(0, 8)}${extForMime(body.mimeType)}`
    await removeRemote(user.avatar_path)
    await gh().pushFile(path, body.dataBase64, 'Hibana profile picture')
    await cfg.db.execute('UPDATE users SET avatar_path = ? WHERE id = ?', [path, user.id])
    return c.json({ ok: true, path })
  })

  // Serve the avatar bytes (rule 7: raw Accept header for files over 1MB — cheap here).
  app.get('/avatar/file', async (c) => {
    const user = c.get('user')
    if (!user.avatar_path) return errJson(c, ErrorCode.not_found)
    const bytes = await gh().readBinary(user.avatar_path)
    // M40/S1 (A1): the two-way identity cache law — ?v equal to the row's current path
    // basename answers immutable (the bytes at that path never change); anything else
    // keeps the 1h private law (P1-a-2/S69: never public-cacheable).
    return new Response(bytes, {
      headers: { 'Content-Type': mimeForPath(user.avatar_path), 'Cache-Control': identityCacheControl(c.req.query('v'), user.avatar_path) },
    })
  })

  app.delete('/avatar', async (c) => {
    const user = c.get('user')
    await removeRemote(user.avatar_path)
    await cfg.db.execute('UPDATE users SET avatar_path = NULL WHERE id = ?', [user.id])
    return c.json({ ok: true })
  })

  // Trash (S50): the user-facing view of the 7-day soft-delete window. Notes, to-dos and
  // projects deleted in the UI keep deleted_at set and stay invisible everywhere until
  // the daily cron (admin.ts scheduledPurge — same cutoff) hard-deletes them. Until now
  // the ONLY recovery path was the 5-6s undo toast at delete time; a missed toast meant
  // the item was unrecoverable in practice even though the row still existed. This route
  // lists what is still recoverable, newest first. The restore POSTs ride the EXISTING
  // per-entity endpoints (POST /api/notes/:id/restore, /api/sadhana/tasks/:id/restore,
  // /api/projects/:id/restore) — this file adds no write path of its own. Read-only;
  // S75: the row collection itself moved into collectTrashItems (shared with /overview).
  app.get('/trash', async (c) => {
    const user = c.get('user')
    return c.json({ items: await collectTrashItems(cfg, user.id) })
  })

  // S71: user-facing "delete forever" — the explicit companion to Restore in the Trash
  // view. The 7-day cron remains the default; this is the user CHOOSING to free an item
  // now. Mirrors the admin purge's safety order exactly: screenshot BYTES first (best
  // effort — the row delete proceeds on failure, same as the cron), then the rows via
  // FK cascade (children of projects and the sadhana journal/tags/logs all cascade).
  // Only rows already soft-deleted are reachable (a live item must go through its own
  // delete flow first), everything is user_id-scoped (rule 1), and the vault's OWN
  // notes keep their dedicated /api/vault/notes/:id/purge (they are not in this panel).
  const PURGE_TABLES = { project: 'projects', note: 'quick_notes', todo: 'sadhana_tasks' } as const
  const purgeSchema = z.object({ kind: z.enum(['project', 'note', 'todo']), id: uuidSchema })

  app.post('/trash/purge', async (c) => {
    const user = c.get('user')
    const body = await jsonBody<z.infer<typeof purgeSchema>>(c, purgeSchema)
    if (!body) return errJson(c, ErrorCode.invalid_input)
    const { kind, id } = body
    const table = PURGE_TABLES[kind]
    const row = await cfg.db.query<{ id: string }>(
      `SELECT id FROM ${table} WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL`,
      [id, user.id],
    )
    if (!row.length) return errJson(c, ErrorCode.not_found)
    if (kind === 'project') await purgeShotBytes(cfg, [id]) // best-effort, same order as the cron
    const sweepStamp = new Date().toISOString()
    await cfg.db.transaction(async (tx) => {
      tx.sql(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`, [id, user.id])
      // AP-32: attached notes must not keep a dead project id (the attach chip and
      // deep link degrade silently otherwise — spark-folder delete nulls folder_id,
      // category delete nulls dev_tasks; this is the same discipline).
      // S05 (desktop port §8.2.3, M25b): the null-out is VISIBLE state of those notes
      // (quick_notes is a delta family) — the same statement stamps their updated_at
      // exactly like every sibling null-out (categories.ts, projects/index.ts:659,
      // vault/folders.ts, mcp/undo.ts), so the desktop delta re-serves the swept rows
      // and the stale attach chip dies instead of living forever in the mirror.
      if (kind === 'project') tx.sql('UPDATE quick_notes SET project_id = NULL, updated_at = ? WHERE project_id = ?', [sweepStamp, id])
    })
    return c.json({ ok: true, kind, id })
  })

  // S71: "Empty trash" — the same delete, every soft-deleted row of THIS user at once.
  // Returns counts so the UI can confirm what was freed. Identical safety order.
  app.post('/trash/empty', async (c) => {
    const user = c.get('user')
    const goneProjects = await cfg.db.query<{ id: string }>(
      'SELECT id FROM projects WHERE user_id = ? AND deleted_at IS NOT NULL',
      [user.id],
    )
    const goneNotes = await cfg.db.query<{ id: string }>(
      'SELECT id FROM quick_notes WHERE user_id = ? AND deleted_at IS NOT NULL',
      [user.id],
    )
    const goneTodos = await cfg.db.query<{ id: string }>(
      'SELECT id FROM sadhana_tasks WHERE user_id = ? AND deleted_at IS NOT NULL',
      [user.id],
    )
    await purgeShotBytes(cfg, goneProjects.map((g) => g.id)) // best-effort; delete proceeds
    const sweepStamp = new Date().toISOString()
    await cfg.db.transaction(async (tx) => {
      // AP-32: same null-out as the single purge — no dangling note attach ids. Runs
      // BEFORE the projects DELETE (the subquery reads the rows being removed).
      // S05 (desktop port §8.2.3, M25b): the stamp — same class as the single purge's
      // sweep; the delta re-serves the swept rows (quick_notes is a delta family).
      tx.sql('UPDATE quick_notes SET project_id = NULL, updated_at = ? WHERE user_id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ? AND deleted_at IS NOT NULL)', [sweepStamp, user.id, user.id])
      // S253 (audit DB-3): project_archives has NO FK (0046) — sweep this user's
      // purged projects' archive rows BEFORE the projects DELETE (the subquery reads
      // the rows being removed). CASCADE-consistent with every other child table;
      // the audit plan's only destructive-semantics change (flagged in the Changelogs).
      tx.sql('DELETE FROM project_archives WHERE project_id IN (SELECT id FROM projects WHERE user_id = ? AND deleted_at IS NOT NULL)', [user.id])
      tx.sql('DELETE FROM projects WHERE user_id = ? AND deleted_at IS NOT NULL', [user.id]) // children cascade
      tx.sql('DELETE FROM quick_notes WHERE user_id = ? AND deleted_at IS NOT NULL', [user.id])
      tx.sql('DELETE FROM sadhana_tasks WHERE user_id = ? AND deleted_at IS NOT NULL', [user.id]) // journal/tags/logs cascade
    })
    return c.json({
      ok: true,
      purgedProjects: goneProjects.length,
      purgedNotes: goneNotes.length,
      purgedTodos: goneTodos.length,
    })
  })

  return app
}
