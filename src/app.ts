import { Hono } from 'hono'
import { ApiError, errorBody, internalErrorResponse, errJson, ErrorCode } from './lib/errors'
import { log, withReqId } from './lib/log'
import { recordError } from './services/errorlog'
import { authRoutes } from './routes/auth'
import { devRoutes } from './routes/dev'
import { projectsRoutes } from './routes/projects/index'
import { coreRoutes } from './routes/core'
import { devboardRoutes } from './routes/devboard'
import { tagsRoutes } from './routes/tags'
import { categoriesRoutes } from './routes/categories'
import { searchRoutes } from './routes/search'
import { dashboardRoutes } from './routes/dashboard'
import { quickNotesRoutes } from './routes/quicknotes'
import { scratchPaperRoutes } from './routes/scratchpaper' // WEB-2: the Scratch Paper's account row (/api/scratchpaper)
import { linkDumpRoutes } from './routes/linkdump' // WEB-3: the Link Dump's account-level collection (/api/linkdump)
import { vaultRoutes } from './routes/vault'
import { sadhanaRoutes } from './routes/sadhana'
import { registrationRoutes } from './routes/registration'
import { resetRoutes } from './routes/reset'
import { recoverRoutes } from './routes/recover' // 0076: the 6-digit OTP recovery channel beside the link flow
import { adminRoutes } from './routes/admin'
import { reportsRoutes } from './routes/reports'
import { settingsRoutes } from './routes/settings'
import { moduleRoutes } from './routes/module'
import { exportRoutes } from './routes/export'
import { calendarRoutes } from './routes/calendar'
import { timelineRoutes } from './routes/timeline'
import { ovTasksRoutes } from './routes/tasks'
import { notificationsRoutes } from './routes/notifications'
import { syncRoutes } from './routes/sync'
import { registerTelegram } from './routes/integrations/telegram'
import { registerImport } from './routes/integrations/import'
import { registerHealth } from './routes/health'
import { registerNavChrome } from './routes/nav-chrome' // S72: nav partial via /api/nav (edge-cache-proof; see its header)
import { registerMcp } from './routes/mcp' // MCP Phase 2: the /mcp endpoint (Bearer tokens, no session)
import { registerMcpOauth } from './routes/mcp/oauth' // MCP Phase 3: the OAuth surface for chat apps
import { mcpSettingsRoutes } from './routes/mcp/admin' // MCP Phase 2: the Settings admin API (session auth)
import { aiRoutes } from './routes/ai'
import { railRoutes } from './routes/rail'
import { requireAuth } from './auth/middleware'
import type { Config, UserRow } from './types'

// The entire app — one Hono instance. Three layers:
//   1. API routes (JSON, or HTML fragments when HX-Request is present — Q1-A)
//   2. The protected /app shell (asset, but only for authenticated sessions)
//   3. Static asset fallback (login.html, css, js, …)
// Both runtime entries (Workers in src/index.ts, Node in src/server.ts) call this.
export function createApp(cfg: Config) {
  const app = new Hono<{ Variables: { user: UserRow; reqId?: string } }>()

  // P3.1 (F-M12): per-request id, generated first so every subsequent middleware + route
  // + onError log line carries it. crypto.randomUUID() on Workers/Node 20+. Set on c.var
  // so handlers can read it via c.get('reqId'); withReqId scopes the log module to it.
  app.use('*', async (c, next) => {
    const reqId = crypto.randomUUID()
    c.set('reqId', reqId)
    await next()
  })

  // Force HTTPS: prod sets the session cookie `Secure`, so any request arriving over plain
  // HTTP cannot hold a session — the user gets kicked back to login. Cloudflare sends the
  // original scheme in `x-forwarded-proto` (or `cf-visitor`). Local Node dev has neither
  // header, so it keeps working over http://localhost. Redirect once at the edge of every.
  app.use('*', async (c, next) => {
    let proto = c.req.header('x-forwarded-proto') ?? ''
    if (!proto) {
      const cf = c.req.header('cf-visitor')
      if (cf) { try { proto = (JSON.parse(cf) as { scheme?: string }).scheme ?? '' } catch {} }
    }
    if (proto === 'http') {
      const url = new URL(c.req.url)
      url.protocol = 'https:'
      url.port = ''
      return c.redirect(url.toString(), 301)
    }
    return next()
  })

  // Security headers (hardening 2026-08-28) on every Worker-generated response — API JSON,
  // htmx fragments, proxied media, redirects. Static pages are covered by public/_headers
  // (the assets binding serves those before the Worker runs — the same set lives there).
  // CSP notes: 'unsafe-inline' + 'unsafe-eval' are required by the no-build frontend (inline
  // <script> blocks, Alpine.js expression evaluation); the CSP still allows only the app's
  // own scripts plus the one pinned CF-analytics origin, and still blocks plugins
  // (object-src), foreign form targets, framing (clickjacking) and base-tag hijack —
  // defense in depth behind the escaping discipline, not a substitute for it.
  // 2026-09-06 (k): img-src gains https: — the canvas/notebook image-from-link tools
  // hotlink user-pasted picture URLs; 'self'-only blocked every external image (lockstep
  // with public/_headers; https only — no mixed-content http:).
  // 2026-09-16: script-src + connect-src gain the two exact Cloudflare Web-Analytics
  // origins (beacon script on static.cloudflareinsights.com; telemetry on
  // cloudflareinsights.com) — owner decision executing the S49 probe finding: CF
  // auto-injects the beacon on every page and the 'self'-only policy killed it (one
  // console error per page, analytics never ran). Exact https hosts, no wildcards,
  // nothing else unlocked (lockstep with public/_headers).
  const CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://cloudflareinsights.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ')
  app.use('*', async (c, next) => {
    await next()
    // Assets-binding responses arrive with IMMUTABLE headers — decorating them in place
    // throws "Can't modify immutable headers" (regression caught on /to-do-list + /app,
    // 2026-08-28: those routes return env.ASSETS.fetch() responses directly). Clone such
    // responses once, then set the header set on the mutable copy.
    const decorate = (h: Headers) => {
      h.set('X-Content-Type-Options', 'nosniff')
      h.set('Referrer-Policy', 'strict-origin-when-cross-origin')
      h.set('X-Frame-Options', 'SAMEORIGIN')
      h.set('Cross-Origin-Opener-Policy', 'same-origin')
      h.set('Cross-Origin-Resource-Policy', 'same-origin') // SWOT #8: prevents cross-origin resource loads
      h.set('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=()') // microphone stays enabled: voice quick-add
      h.set('Strict-Transport-Security', 'max-age=15552000; preload') // SWOT #8: HSTS preload-ready (no includeSubDomains: mail.hibana.ir is DNS-only)
      h.set('Content-Security-Policy', CSP)
    }
    try {
      decorate(c.res.headers)
    } catch {
      const res = c.res
      c.res = new Response(res.body, { status: res.status, statusText: res.statusText, headers: new Headers(res.headers) })
      decorate(c.res.headers)
    }
  })

  // S69 (perf §10-B): default Cache-Control for /api GETs. Most JSON/fragment endpoints
  // send NO cache header — browsers then apply HEURISTIC caching to cookie-authenticated
  // responses (no CC + no validator usually means uncached, but it is policy-by-accident,
  // and the HTTP cache does not key on cookies: a response cached under one session could
  // in principle be reused under another). Explicit default: `private, no-cache` — the
  // SAME convention etag() already uses on the hot read paths. (First attempt used
  // no-store, which turned out to hang unconsumed fetch bodies open in Chromium: the auth
  // guard in hib-init.js checks me.status without reading the body, and a no-store
  // response is never buffered → the request stays pending → networkidle never fires —
  // caught by the vault-banner/viewport e2e networkidle waits. no-cache stores + always
  // revalidates: identical wire behavior (no validators → full refetch), bodies buffer,
  // requests complete.) Endpoints that opt into real caching keep their own header —
  // the media file route's `private, max-age=3600` (content-keyed by screenshot id) is
  // untouched.
  app.use('/api/*', async (c, next) => {
    await next()
    if (c.req.method !== 'GET') return
    try {
      if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'private, no-cache')
    } catch {
      const res = c.res
      if (!res.headers.has('Cache-Control')) {
        const headers = new Headers(res.headers)
        headers.set('Cache-Control', 'private, no-cache')
        c.res = new Response(res.body, { status: res.status, statusText: res.statusText, headers })
      }
    }
  })

  // CSRF hardening: every state-changing request must originate from the app's own origin
  // — or, since v0.3.2, from an explicitly configured mirror origin (MIRROR_ORIGIN, see
  // docs/edge-mirror.md: a CDN front like ArvanCloud rewrites the Host to the origin at
  // pull time, so the browser's Origin (https://fast.hibana.ir) can never equal the
  // request's own origin; the allow-list is exact-string, empty by default, and
  // SameSite=Lax still drops the cookie for every other cross-site caller). Browsers
  // always attach an `Origin` (or `Referer`) to cross-site POST/PUT/PATCH/DELETE, so a
  // mismatched header is rejected before any route runs — this covers the form-encoded
  // htmx surface that the JSON-content-type argument can't, on top of SameSite=Lax already
  // dropping the session cookie cross-site (defense in depth).
  //
  // 2026-09-11 (SWOT T6): tightened the headerless-caller carve-out. Previously, a request
  // with NEITHER Origin NOR Referer was allowed (intentional for server-side callers).
  // Now at least one header must be present and trusted — a request with neither is
  // rejected with 403. The Telegram webhook is exempted (rule 11 governs via secret-token).
  // Server-side automation callers that need access should send an explicit Origin header.
  //
  // MCP (Phase 2, RECON §4.8): the Bearer-token MCP endpoint + the non-cookie OAuth
  // token endpoints are exempted the same way — they carry no session cookie, so CSRF
  // does not apply, and non-browser MCP clients (Claude Code, Cursor, Codex, the local
  // bridge) send neither Origin nor Referer. /oauth/authorize (GET+POST) STAYS behind
  // this gate — it is a browser + session flow.
  const mcpOpen = (path: string) =>
    path === '/mcp' || path === '/mcp/token' || path === '/oauth/token' || path === '/oauth/register' || path === '/oauth/revoke' || path.startsWith('/.well-known/')
  app.use('*', async (c, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) return next()
    if (c.req.path === '/api/telegram/webhook') return next() // rule 11 governs it
    if (mcpOpen(c.req.path)) return next() // Bearer-token surface — no cookie, no CSRF
    const self = new URL(c.req.url).origin
    const mirrors = cfg.mirrorOrigins ?? []
    const trusted = (o: string) => o === self || mirrors.includes(o)
    const origin = c.req.header('Origin')
    const referer = c.req.header('Referer')
    // T6: require at least one header to be present AND trusted (was: allow if neither present)
    if (origin) {
      if (!trusted(origin)) return errJson(c, ErrorCode.forbidden)
    } else if (referer) {
      try {
        if (!trusted(new URL(referer, self).origin)) return errJson(c, ErrorCode.forbidden)
      } catch {
        return errJson(c, ErrorCode.forbidden)
      }
    } else {
      // Neither Origin nor Referer present — reject (was: allowed pre-T6)
      return errJson(c, ErrorCode.forbidden)
    }
    return next()
  })

  app.onError(async (err, c) => {
    // Structured ApiError → serialize at its own status with { error, message? }.
    // Any other throw → the legacy { error: 'internal_error' } 500, so existing
    // routes (and the existing frontend error handling) keep their exact shape.
    //
    // dr-integrity session (0045): every error is also PERSISTED to error_log (7-day
    // retention, owner-only viewer in the admin console) — errors were previously only
    // visible during a live `wrangler tail` session. recordError is self-guarded (never
    // throws, own try/catch) so observability can never break the response itself.
    const reqId = c.get('reqId')
    const path = c.req.path
    const userId = c.get('user')?.id
    if (err instanceof ApiError) {
      withReqId(reqId, () => log.warn('api_error', { code: err.code, detail: err.detail ?? '', path }))
      await recordError(cfg.db, {
        reqId,
        userId,
        path,
        status: err.status,
        code: err.code,
        message: err.detail,
      })
      return c.json(errorBody(err), err.status)
    }
    withReqId(reqId, () => log.error('unhandled_error', { err: err instanceof Error ? { message: err.message, stack: err.stack } : String(err), path }))
    const stack = err instanceof Error ? err.stack : undefined
    await recordError(cfg.db, {
      reqId,
      userId,
      path,
      status: 500,
      code: 'internal_error',
      message: err instanceof Error ? err.message : String(err),
      stack,
    })
    return c.json(internalErrorResponse, 500)
  })

  // Root-level routes first: the webhook is public (no auth) and must not be captured by
  // coreRoutes' global requireAuth wildcard. Registering on the root app guarantees this.
  registerTelegram(app, cfg)
  registerImport(app, cfg)
  registerHealth(app, cfg)
  // S72: public root-level (before coreRoutes' auth wildcard) — the topbar chrome is
  // static markup, same exposure as the old static /partials/nav.html path.
  registerNavChrome(app, cfg)
  // MCP (Phase 2): the remote endpoint — Bearer-token auth (no session), so it must
  // sit before coreRoutes' requireAuth wildcard exactly like the webhook above.
  registerMcp(app, cfg)
  // MCP (Phase 3): the OAuth surface — discovery + register + token + revoke are
  // credential endpoints (no cookies, carved out of the CSRF gate); /oauth/authorize
  // is a browser+session flow that KEEPS the gate (requireAuth inside).
  registerMcpOauth(app, cfg)

  app.route('/api/auth', authRoutes(cfg))
  app.route('/api/auth', registrationRoutes(cfg))
  app.route('/api/auth', resetRoutes(cfg))
  app.route('/api/auth', recoverRoutes(cfg)) // 0076: /api/auth/recover/* — the OTP channel (Q1: reset link flow stays too)
  app.route('/api/projects', projectsRoutes(cfg))

  // Worker-served page routes (2026-09-06 (k)): the GETs below are served by Worker routes,
  // not the assets binding — the 404 branch of the assets middleware checks this set so they
  // fall through to their routes (and /api/* likewise) instead of hitting the branded 404 page.
  const WORKER_PAGE_ROUTES = new Set([
    '/app',
    '/whiteboard', // WEB-11: the retired notebook page — the redirect below owns it (the assets 404 must not win)
    '/whiteboard.html',
    '/register',
    '/register.html',
    '/verify',
    '/verify.html',
    '/signup',
    '/confirm',
    '/to-do-list',
    '/to-do-list.html',
    '/timeline',
    '/timeline.html',
    // S205 (Kanban entry-point spec §3.1): the dedicated project-Kanban entry — served by
    // the /kanban route below (board.html through the assets binding, auth-gated).
    '/kanban',
    '/kanban.html',
  ])

  const assetsFirst = cfg.assets

  // Branded 404 page (2026-09-06 (k)): fetch /404.html through the assets binding and
  // re-stamp it as a real 404 (the binding serves hits with its own status). Any miss or
  // throw → null, and the caller falls back to plain next() / the raw response.
  const notFoundPage = async (reqUrl: string): Promise<Response | null> => {
    if (!assetsFirst) return null
    try {
      const res = await assetsFirst(new URL('/404.html', reqUrl))
      if (res.status === 404) return null
      return new Response(res.body, { status: 404, statusText: 'Not Found', headers: res.headers })
    } catch {
      return null
    }
  }

  // Assets-first static serving, mirroring the Cloudflare edge model (where the assets
  // binding serves files BEFORE the Worker's auth middleware runs). Static files carry no
  // user data — every data route is separately auth'd — so the login page, css/js and the
  // /vendor libs must stay reachable unauthenticated on the Node path too. This must be
  // registered before coreRoutes' global requireAuth wildcard; the final app.get('*')
  // fallback stays last so specific routes keep priority. Missing files serve the branded
  // /404.html (2026-09-06 (k)); /api/* and the Worker-served page routes fall through.
  //
  // S108 (v0.3.41.1): HTML responses leaving this middleware are stamped no-store.
  // WHY (the whole chain, verified live): the Workers assets layer serves page HTML from
  // an internal edge cache that revalidates lazily (cf-cache-status: HIT persisted across
  // a zone purge_cache — the zone purge does not touch the assets layer), and the
  // _headers /*.html rule only matches .html REQUEST paths, never the extensionless
  // /notes-style pretty URLs — those served `public, max-age=0, must-revalidate`. During
  // any stale window the page references dist hashes a newer build has already purged →
  // 404 stylesheets → the "first 1–2 opens render unloaded" class of report (this
  // project's own history: S72 nav.html stale for hours; the /register+/verify corrupted
  // variants; the /sadhana blank page). run_worker_first (wrangler.toml) now routes page
  // paths through this Worker — Worker-served HTML bypasses the assets cache entirely
  // (the S72 /api/nav pattern, zero stale incidents since) — and no-store guarantees
  // every open fetches fresh HTML carrying the current hashes. Non-HTML assets keep
  // whatever policy the assets layer gave them (dist is immutable; css/js are ?v=
  // versioned and CI's check-cache-bust guards the bumps).
  const stampHtmlNoStore = (res: Response): Response => {
    if (!res.ok) return res
    const type = res.headers.get('content-type') ?? ''
    if (!type.includes('text/html')) return res
    const headers = new Headers(res.headers)
    headers.set('cache-control', 'no-store')
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  }
  if (assetsFirst) {
    app.use('*', async (c, next) => {
      if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next()
      const url = new URL(c.req.url)
      if (url.pathname === '/app') return next() // authenticated shell, handled below
      const res = await assetsFirst(url, c.req.raw)
      if (res.status !== 404) return stampHtmlNoStore(res)
      if (url.pathname.startsWith('/api/') || WORKER_PAGE_ROUTES.has(url.pathname)) return next()
      const nf = await notFoundPage(c.req.url)
      if (nf) return nf
      return next()
    })
  }

  // The signup/confirm pages live at /signup + /confirm (rename, 2026-08-24): the assets
  // binding's extensionless machinery had cached WRONG variants under /register + /verify
  // (a 9-byte body and an attribute-stripped page that failed the app.js public-page check
  // and bounced guests to login). The old URLs now 301 here; the new ones are plain files.
  app.get('/register', (c) => c.redirect('/signup', 301))
  app.get('/register.html', (c) => c.redirect('/signup', 301))
  app.get('/verify', (c) => c.redirect('/confirm', 301))
  app.get('/verify.html', (c) => c.redirect('/confirm', 301))
  // WEB-11 (#11 — the owner's "obsolete this page completely, since we have canvas"):
  // the Fabric NOTEBOOK page (/whiteboard.html) is retired — public/whiteboard.html and
  // whiteboard.js are gone from the tree. Old bookmarks and any stale link land on the
  // dashboard (the Quick Notebook lives there; the canvas owns the free-form boards).
  app.get('/whiteboard', (c) => c.redirect('/dashboard.html', 301))
  app.get('/whiteboard.html', (c) => c.redirect('/dashboard.html', 301))
  // Canonical pages at their exact file names (the assets-first middleware above already
  // serves the .html files; these routes cover extensionless URLs wherever the assets
  // layer doesn't map them — e.g. the Node path, which has no extensionless redirect).
  app.get('/signup', async (c) => (cfg.assets ? cfg.assets(new URL('/signup.html', c.req.url), c.req.raw) : c.redirect('/signup.html', 302)))
  app.get('/confirm', async (c) => (cfg.assets ? cfg.assets(new URL('/confirm.html', c.req.url), c.req.raw) : c.redirect('/confirm.html', 302)))
  // The to-do list board moved URL (2026-08-25): /sadhana served a corrupted edge-cache
  // variant to some visitors (blank page that survived cache busts), so the canonical URL
  // is now /to-do-list, served from the same asset. The old path keeps working for links;
  // the .html variant 301s to the short form.
  app.get('/to-do-list', async (c) => (cfg.assets ? cfg.assets(new URL('/sadhana.html', c.req.url), c.req.raw) : c.redirect('/sadhana.html', 302)))
  app.get('/to-do-list.html', (c) => c.redirect('/to-do-list', 301))
  // Activity merged into Reports (user request 2026-08-29): the standalone page is gone;
  // old links land on the Reports page, where the activity feed now lives.
  app.get('/timeline', (c) => c.redirect('/reports.html', 301))
  app.get('/timeline.html', (c) => c.redirect('/reports.html', 301))
  // S205: the .html spelling of the Kanban entry point 301s to the canonical short form
  // (the /to-do-list.html pattern — one canonical URL, old-style links keep working).
  app.get('/kanban.html', (c) => c.redirect('/kanban', 301))
  // S205 (Kanban entry-point spec §3.1): /kanban is the dedicated project-Kanban entry
  // point — the SAME board.html the /board.html URL serves (one file, one cache-bust
  // surface, zero duplication), auth-gated so no shell HTML reaches anonymous visitors.
  // Registered BEFORE coreRoutes' global requireAuth wildcard (the /signup + /to-do-list
  // pattern) so OUR gate owns the redirect — loginNext preserves the full entry URL
  // through the login round-trip (hib-init.js safeNext honors ?next=/kanban?project=…
  // after sign-in), so a bookmarked board survives an expired session. The response is
  // stamped no-store (the S108 page-freshness contract — Worker-served page HTML must
  // never sit in a cache referencing dist hashes a newer build already purged; the
  // assets middleware only stamps responses it serves itself, and here the binding
  // 404'd /kanban at the middleware level so the stamp is ours to make).
  // The page JS (board-page.js) owns the rest of the spec's §3.2 contract: default-project
  // resolution, the project switcher, and the empty state. Deep links
  // (?project=&task=&add=) ride the query untouched.
  app.get(
    '/kanban',
    requireAuth(cfg, { loginNext: true }),
    async (c) => {
      if (!cfg.assets) return c.redirect('/board.html', 302)
      const res = await cfg.assets(new URL('/board.html', c.req.url), c.req.raw)
      if (res.status === 404) return c.redirect('/board.html', 302)
      const type = res.headers.get('content-type') ?? ''
      if (res.ok && type.includes('text/html')) {
        const headers = new Headers(res.headers)
        headers.set('cache-control', 'no-store')
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
      }
      return res
    },
  )

  app.route('/', coreRoutes(cfg))
  app.route('/', moduleRoutes(cfg))
  // Dev-board + sprints (0029): full-path /api/… routes; mounted with the other
  // auth'd sub-apps, AFTER the assets middleware (its requireAuth wildcard must
  // never see static file paths).
  app.route('/', devboardRoutes(cfg))
  app.route('/api/tags', tagsRoutes(cfg))
  app.route('/', categoriesRoutes(cfg)) // S152: the global task-category library
  app.route('/api/search', searchRoutes(cfg))
  app.route('/api/dashboard', dashboardRoutes(cfg))
  app.route('/api/notes', quickNotesRoutes(cfg))
  // WEB-2 (the Quick Notebook Expansion pack): the Scratch Paper's account-level row —
  // GET/PUT/PATCH, whole-object LWW upsert beside the notes family (never a second
  // sync system: the queue's offline op + the delta registry's whole set both map here).
  app.route('/api/scratchpaper', scratchPaperRoutes(cfg))
  // WEB-3 (the Quick Notebook Expansion pack): the Link Dump's account-level
  // collection — GET (newest first, bounded), POST capture (http(s)-only + the
  // double idempotency key), DELETE one + POST /clear (tombstoned hard deletes;
  // the client's Undo re-POSTs the SAME ids). Visibility rides /api/settings'
  // link_dump_visible pref (the 0022 family).
  app.route('/api/linkdump', linkDumpRoutes(cfg))
  // Notes Vault (0057, S53): the /notes knowledge base rides /api/vault — /api/notes
  // is quick_notes' mount (0010) and stays untouched.
  app.route('/api/vault', vaultRoutes(cfg))
  app.route('/api/sadhana', sadhanaRoutes(cfg))
  app.route('/api/admin', adminRoutes(cfg))
  app.route('/api/dev', devRoutes(cfg))
  app.route('/api/reports', reportsRoutes(cfg))
  app.route('/api/settings', settingsRoutes(cfg))
  app.route('/api/export', exportRoutes(cfg))
  app.route('/api/calendar', calendarRoutes(cfg))
  app.route('/api/timeline', timelineRoutes(cfg))
  // S126: the overview status cards' "View all" destination (tasks.html fragment)
  app.route('/api/ov-tasks', ovTasksRoutes(cfg))
  app.route('/api/notifications', notificationsRoutes(cfg))
  app.route('/api/sync', syncRoutes(cfg)) // S06 (desktop port §8.2.4): GET /api/sync/changes — the desktop's delta pull
  // Magic Button (idea §1, green-lit): POST /api/ai/text — polish/rewrite/translate via the
  // Workers AI binding. Auth + CSRF same as every other write route; no schema, no cron.
  app.route('/api/ai', aiRoutes(cfg))
  // S88: the navigation rail's secondary panel — one compact JSON of every section's
  // items (projects/sparks/folders/notes/todos), auth-gated + no-store.
  app.route('/api/rail', railRoutes(cfg))
  // MCP Phase 2: the Settings -> AI Access admin API (session-cookie auth + the
  // app's own CSRF gate — never reachable with an MCP token, spec §10.2).
  app.route('/api/mcp-settings', mcpSettingsRoutes(cfg))

  const assets = cfg.assets
  if (assets) {
    // /app is the authenticated landing page — serve the real Dashboard (not the Phase-0
    // skeleton shell, which it was mistakenly still serving). dashboard.html is also a
    // data-free static asset: its data loads through authed APIs (rule 1, verified by the
    // 401-on-unauthenticated tests), and its JS bounces unknown visitors to login.
    app.get('/app', requireAuth(cfg), async (c) => assets(new URL('/dashboard.html', c.req.url), c.req.raw))
    // Final fallback: the asset binding's own answer, or the branded 404 when it has none
    // (2026-09-06 (k)) — never a bare Worker 404 for a missing static path.
    app.get('*', async (c) => {
      const res = await assets(new URL(c.req.url), c.req.raw)
      if (res.status !== 404) return res
      const nf = await notFoundPage(c.req.url)
      return nf ?? res
    })
  }

  return app
}