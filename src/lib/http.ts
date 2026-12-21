import type { Context } from 'hono'

// Single-origin decision (Q1-A): routes serve JSON to fetch()/the offline queue and
// HTML fragments to htmx. This header is the toggle, so one route covers both consumers.
// Truthiness (not presence): htmx always sends `HX-Request: true`; a hand-crafted
// empty-valued header is not an htmx request. Aligned with the 44 route call sites
// that used the header as a condition (CQ-6 — one spelling of one decision).
export const isHtmx = (c: Context): boolean => !!c.req.header('HX-Request')

// The app's own origin as the caller saw it — the canonical base for links we hand out
// (email reset links, Telegram deep links). Derived from the request so it stays correct
// on any deployment (Workers prod/dev, local Node, a self-hosted VPS) instead of a
// hardcoded dev hostname.
export const requestOrigin = (c: Context): string => new URL(c.req.url).origin

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

// P3 (Focus 2): image mime/extension helpers. Previously logo + avatar uploads stored
// every file as .png regardless of mime, and served with hardcoded Content-Type: image/png
// — a JPEG or WebP upload got the wrong extension + wrong Content-Type. These helpers
// derive the correct values from the actual mime type (upload) and stored path (serve).
// SEC-9 (S198/S199): sniff the ACTUAL image type from the leading bytes — uploads
// previously trusted the client-declared mimeType (a text/html or SVG-with-script
// payload could ride a .png path; nosniff is set, but the wrong stored type is still
// wrong). Declared type must MATCH the sniffed type or the upload is rejected.
export type SniffedImageMime = 'image/png' | 'image/jpeg' | 'image/webp'
export function sniffImageMime(bytes: Uint8Array): SniffedImageMime | null {
  const is = (arr: number[], at = 0) => arr.every((b, i) => bytes[at + i] === b)
  if (is([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (is([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (is([0x52, 0x49, 0x46, 0x46]) && is([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp' // RIFF….WEBP
  return null
}

export function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return '.jpg'
  if (mime === 'image/webp') return '.webp'
  // S86: the doc-upload set rides the same bucket — the extension must round-trip
  // so the stored path serves with the right Content-Type (mimeForPath below).
  if (mime === 'application/pdf') return '.pdf'
  if (mime === 'text/csv') return '.csv'
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return '.xlsx'
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return '.docx'
  if (mime === 'text/markdown') return '.md'
  if (mime === 'text/plain') return '.txt'
  // S115: webm screen recordings ride the same bucket — .webm must NOT fall into
  // the image/png default (the stored path would serve with the wrong Content-Type).
  if (mime === 'video/webm') return '.webm'
  return '.png'
}
export function mimeForPath(path: string): string {
  if (path.endsWith('.webp')) return 'image/webp'
  if (path.endsWith('.webm')) return 'video/webm'
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg'
  if (path.endsWith('.gif')) return 'image/gif'
  if (path.endsWith('.pdf')) return 'application/pdf'
  if (path.endsWith('.csv')) return 'text/csv'
  if (path.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  if (path.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  if (path.endsWith('.md') || path.endsWith('.markdown')) return 'text/markdown'
  if (path.endsWith('.txt')) return 'text/plain'
  return 'image/png'
}

// M40/S1 (A0, D-193): the identity-family version grammar — ONE recipe for the project
// logo, the user avatar and the spark-folder banner. The upload paths write a UNIQUE
// basename per generation (logo-<ms>-<uuid8><ext> · avatar-… · banner-…), so the basename
// changes exactly when the bytes change: the same immutability guarantee a content hash
// gives, derivable with pure string ops that the TS render sites and the desktop's Go
// twin share byte-identically (no async crypto in the render path, no crypto import on
// the Go side), and the [A-Za-z0-9._-]-only charset makes URL-encoding a no-op on both
// platforms. Guard: a basename outside that charset renders NO ?v and the byte route
// keeps today's 1h law — short cache, never stale.
export function identityVersion(path: string | null | undefined): string | null {
  const base = (path ?? '').split('/').pop() ?? ''
  return /^[A-Za-z0-9._-]+$/.test(base) ? base : null
}

// The img-site builder (A2): appends ?v=<basename> iff a version exists; a null/odd
// path renders the plain URL. alt/aria bytes are the callers' own, untouched.
export function identityFileUrl(base: string, path: string | null | undefined): string {
  const v = identityVersion(path)
  return v ? `${base}?v=${v}` : base
}

// The byte-route Cache-Control law (A1): a request whose ?v equals the row's CURRENT
// stored-path basename answers immutable (the bytes at that path are immutable by
// construction — every upload writes a new path); anything else — absent, a stale
// bookmark, a post-swap render — keeps today's 1h private law (P1-a-2/S69: authed
// bytes are never public-cacheable) so stale pages self-heal on the next render.
export function identityCacheControl(requested: string | undefined, currentPath: string | null | undefined): string {
  return requested && requested === identityVersion(currentPath)
    ? 'private, max-age=31536000, immutable'
    : 'private, max-age=3600'
}

// Zod body parsing for every route (rule 10) — JSON or form-encoded (htmx forms).
// Returns null on parse failure; routes reply 400 consistently.
// The schema type is deliberately input-loose: schemas with .default()/coerce() have
// different input/output types, and we always hand back the *output* (validated) type.
// HLTH-4 (S198 audit): the `any` below is a documented boundary decision —
// schemas with .default()/coerce() have different input/output types; this is
// deliberately input-loose and always returns the validated *output* type.
// S202 (UX-13, zod 3→4): v4's ZodType is <Output, Input, Internals> — the old
// v3-style <T, any, any> (Internals = any) breaks T's inference (call sites saw {});
// the 2-arg form infers T from the schema's Output. Input is unknown here — we feed
// the schema whatever the request body parsed to, never a typed Input.
export async function jsonBody<T>(c: Context, schema: import('zod').ZodType<T, unknown>): Promise<T | null> {
  const contentType = c.req.header('Content-Type') ?? ''
  let parsed: unknown
  try {
    if (contentType.includes('application/json')) {
      parsed = await c.req.json()
    } else {
      const form = await c.req.parseBody()
      const obj: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(form)) obj[k] = v
      parsed = obj
    }
  } catch {
    parsed = null
  }
  const result = schema.safeParse(parsed)
  if (!result.success) return null
  return result.data
}

// ETag helper for read endpoints (Phase B1.3). Computes a weak ETag from the response
// body, sets `Cache-Control: private, no-cache` (cacheable by the browser only, must
// revalidate), and returns 304 when the client's `If-None-Match` matches. This saves
// bandwidth + render time on repeat loads where nothing changed (e.g. navigating back
// to the dashboard). The DB cost is the same — the value is payload size + the browser
// skipping the re-render. Per-user content → `private` (never a shared/CDN cache).
//
// Usage in a route: `return etag(c, c.html(fragment))` or `return etag(c, c.json(data))`.
// Wrap the *final* response right before returning it.
export async function etag(c: Context, res: Response): Promise<Response> {
  try {
    const body = await res.clone().text()
    if (!body) return res // empty body — skip
    // FNV-1a 32-bit hash — fast, dependency-free, good enough for a weak validator.
    let h = 0x811c9dc5
    for (let i = 0; i < body.length; i++) {
      h ^= body.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    const tag = `W/"${(h >>> 0).toString(36)}"`
    const inm = c.req.header('If-None-Match')
    if (inm && inm === tag) {
      return new Response(null, {
        status: 304,
        headers: { ETag: tag, 'Cache-Control': 'private, no-cache' },
      })
    }
    const out = res.clone()
    out.headers.set('ETag', tag)
    out.headers.set('Cache-Control', 'private, no-cache')
    return out
  } catch {
    return res // any failure → return the original response unchanged (safe fallback)
  }
}
/** Phase 1 (PLAYBOOK §5 uploads — content sniffing): the screenshot/doc upload set,
 * sniffed from magic bytes. Binary formats have stable leading signatures; the three
 * text formats (csv/md/txt) have none — any byte sequence is plausible text — and are
 * represented by null. The upload route rejects a declared MIME that contradicts the
 * sniffed container (defense in depth on top of the serve-side allowlist, attachment
 * disposition and nosniff: mislabeled HTML/SVG can never ride an image path into the
 * store, in any storage tier). Mirrors sniffImageMime's SEC-9 discipline, widened to
 * the S86 doc set. */
export type SniffedFileMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'video/webm' | 'application/pdf' | 'zip'
export function sniffFileMime(bytes: Uint8Array): SniffedFileMime | null {
  const is = (arr: number[], at = 0) => arr.every((b, i) => bytes[at + i] === b)
  if (is([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (is([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (is([0x52, 0x49, 0x46, 0x46]) && is([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp' // RIFF….WEBP
  if (is([0x47, 0x49, 0x46, 0x38])) return 'image/gif' // GIF8
  if (is([0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm' // EBML container (webm/mkv — declared flavor rides the allowlist)
  if (is([0x25, 0x50, 0x44, 0x46])) return 'application/pdf' // %PDF-
  if (is([0x50, 0x4b, 0x03, 0x04])) return 'zip' // PK… — xlsx/docx are Office zips
  return null
}
