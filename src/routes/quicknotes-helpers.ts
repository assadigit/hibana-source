import { z } from 'zod'
import { esc } from '../lib/http'
import { icon } from '../lib/html'
import { trL, type Locale } from '../lib/i18n'
import { renderMarkdown } from '../lib/markdown'
import { queryIn } from '../lib/inchunk'
import { calendarFor, faDigits, formatDate, formatNoteDay } from '../lib/jalali'
import type { Db } from '../db/types'
import { uuidSchema, isoDateSchema } from '../validation/schemas'
import { scratchPaperHtml, type ScratchStrings } from './scratchpaper-helpers'
import { linkDumpHtml, type LinkDumpStrings } from './linkdump-helpers'

// WEB-8 (migration 0084): the unified notebook settings' prefs bundle — every
// member is a users column PATCHed through /api/settings (the 0083 family shape).
// ONE builder serves both call sites (dashboard.ts + quicknotes.ts) so every
// render + every htmx re-render carries the same truth.
// WEB-13 (migration 0089 — the owner's unified round): THE FONT CULL. The five
// legacy Latin faces (kalam, patrick-hand, indie-flower, gloria, shadows — the
// WEB-10 picker) + the pack's 'Handwriting' (pen-script) + the Persian
// 'Digi Ein-Ghaf' leave every menu. NB_FONT_SLUGS dies with them, so the
// WEB-12 attr-presence fallback law ('' → the legacy nb_font slug) dies too:
// '' (never written) now composes 'default' DIRECTLY, and the old
// 'handwriting'→'kalam' normalization is gone (migration 0089 already rewrote
// every stored row that named a culled slug). The pack's EIGHT surviving Latin
// faces + FIVE Persian faces are the whole vocabulary.
export const NB_FONT_PACK_LATIN: Readonly<Record<string, { family: string; label: string }>> = {
  adabelle: { family: 'Adabelle Handwriting', label: 'Adabelle Handwriting' },
  april: { family: 'April', label: 'April' },
  'baby-doll': { family: 'Baby Doll', label: 'Baby Doll' },
  'daily-diary': { family: 'Daily Diary', label: 'Daily Diary' },
  'more-sugar': { family: 'More Sugar', label: 'More Sugar Thin' },
  'orange-squishy': { family: 'Orange Squishy', label: 'Orange Squishy' },
  'stanly-bread': { family: 'Stanly Bread', label: 'Stanly Bread' },
  tnanti: { family: 'Tentang Nanti', label: 'Tentang Nanti' },
}
export const NB_FONT_PACK_FA: Readonly<Record<string, { family: string; label: string }>> = {
  'digi-anil': { family: 'Digi Anil', label: 'Digi Anil' },
  'digi-asra': { family: 'Digi Asra', label: 'Digi Asra' },
  'digi-ghasedak': { family: 'Digi Ghasedak', label: 'Digi Ghasedak' },
  'digi-ravi': { family: 'Digi Ravi', label: 'Digi Ravi' },
  paeez: { family: 'Digi Paeez', label: 'Paeez' },
}
export const NB_FONT_LATIN_SLUGS: readonly string[] = Object.keys(NB_FONT_PACK_LATIN)
export const NB_FONT_FA_SLUGS: readonly string[] = Object.keys(NB_FONT_PACK_FA)
/** The PATCH vocabulary (migration 0088, culled by 0089) — zod enum tuples (settings.ts consumes). */
export const NB_FONT_LATIN_CHOICES = ['default', ...Object.keys(NB_FONT_PACK_LATIN)] as const
export const NB_FONT_FA_CHOICES = ['default', ...Object.keys(NB_FONT_PACK_FA)] as const
/** WEB-13 (the owner's #2 — the ladder re-scale): the FOUR-rung text-size
 *  vocabulary both the sticky notes and (new this round, the owner's #1) the
 *  scratch paper ride. 's' RETIRES (migration 0089 maps every stored 's' to
 *  'm'); 'xl' + 'xxl' join. Display labels: Small (m) · Regular (l) · Large
 *  (xl) · XX-Large (xxl). */
export const NB_SIZE_RUNGS = ['m', 'l', 'xl', 'xxl'] as const
export type NbSizeRung = (typeof NB_SIZE_RUNGS)[number]
export const isNbSizeRung = (v: string | null | undefined): v is NbSizeRung => (NB_SIZE_RUNGS as readonly string[]).includes(String(v))
/** WEB-13 (the owner's #12): the notebook's three child modules — the drag-order
 *  vocabulary for users.nb_order (CSV, the dash_order grammar). */
export const NB_MODULES = ['scratch', 'notes', 'ld'] as const
export type NbModule = (typeof NB_MODULES)[number]
export function nbOrderOf(raw: string | null | undefined): NbModule[] {
  const ordered = String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s, i, arr): s is NbModule => (NB_MODULES as readonly string[]).includes(s) && arr.indexOf(s) === i)
  for (const m of NB_MODULES) if (!ordered.includes(m)) ordered.push(m)
  return ordered
}
export type NotebookPrefs = {
  scratch_visible: 0 | 1
  notes_visible: 0 | 1
  sticky_default_color: string
  nb_font_latin: string // WEB-12+13: the effective LATIN face ('default' | a pack slug; '' column → 'default' directly — the legacy fallback died with the cull)
  nb_font_fa: string // WEB-12+13: the effective PERSIAN face ('default' | a pack slug)
  sticky_font_size: NbSizeRung // WEB-13: the sticky text size — the four-rung ladder (m | l | xl | xxl)
  sp_font_size: NbSizeRung // WEB-13 (the owner's #1): the paper's OWN text size — the same four-rung ladder
  sp_toolbar: 'auto' | 'always' // WEB-9: 'always' docks the toolbar full-width (FLAT) on every load
  nb_weight: 'regular' | 'bold' // WEB-10 #5: the writing weight (the paper + the stickies + the composer)
  sp_height: 's' | 'm' | 'l' // WEB-11 #3: the paper's window height (4 / 6 / 10 ruled rows)
  nb_order: NbModule[] // WEB-13 (the owner's #12): the dashboard notebook's child-module order
}
export function notebookPrefsOf(u: { scratch_visible?: number | null; notes_visible?: number | null; sticky_default_color?: string | null; nb_font_latin?: string | null; nb_font_fa?: string | null; sticky_font_size?: string | null; sp_font_size?: string | null; sp_toolbar?: string | null; nb_weight?: string | null; sp_height?: string | null; nb_order?: string | null }): NotebookPrefs {
  // WEB-13: '' (the column default — never written) composes 'default' DIRECTLY
  // (the legacy nb_font fallback died with the cull; migration 0089 rewrote the
  // rows that named a culled slug). A junk slug renders 'default' — never a dead face.
  const latinRaw = (u.nb_font_latin ?? '').trim()
  const nb_font_latin = latinRaw === 'default' || NB_FONT_LATIN_SLUGS.includes(latinRaw) ? latinRaw : 'default'
  const faRaw = (u.nb_font_fa ?? '').trim()
  const nb_font_fa = faRaw !== '' && NB_FONT_FA_SLUGS.includes(faRaw) ? faRaw : 'default'
  return {
    scratch_visible: u.scratch_visible === 0 ? 0 : 1,
    notes_visible: u.notes_visible === 0 ? 0 : 1,
    sticky_default_color: u.sticky_default_color || 'yellow',
    nb_font_latin,
    nb_font_fa,
    sticky_font_size: isNbSizeRung(u.sticky_font_size) ? u.sticky_font_size : 'm',
    sp_font_size: isNbSizeRung(u.sp_font_size) ? u.sp_font_size : 'm',
    sp_toolbar: u.sp_toolbar === 'always' ? 'always' : 'auto',
    nb_weight: u.nb_weight === 'bold' ? 'bold' : 'regular',
    sp_height: u.sp_height === 's' || u.sp_height === 'l' ? u.sp_height : 'm',
    nb_order: nbOrderOf(u.nb_order),
  }
}
/** WEB-12: the section's font attrs — a face attr rides #notebook ONLY when a
 *  face is chosen (the CSS composition keys off attr PRESENCE, so 'default'
 *  leaves the surfaces on the page's own stack, exactly the pre-WEB-8 behavior). */
export function nbFontAttrs(prefs: NotebookPrefs): string {
  return `${prefs.nb_font_latin !== 'default' ? ` data-nb-font-latin="${prefs.nb_font_latin}"` : ''}${prefs.nb_font_fa !== 'default' ? ` data-nb-font-fa="${prefs.nb_font_fa}"` : ''}`
}

// Dashboard quick-notebook (user request): a capture widget in two modes — free typing
// ('note') or a task list ('list'). Everything routes through /api/notes; the same handlers
// serve JSON to fetch() and the re-rendered widget body to htmx (single-origin, Q1-A).
// Lists store their items as JSON in content: [{id, t, d}] with t = text, d = done (0|1).

export type QuickNote = {
  id: string
  kind: 'note' | 'list'
  title: string
  content: string
  project_id: string | null
  deleted_at: string | null
  sort_order: number
  color: string
  note_date: string | null // calendar day binding ('YYYY-MM-DD' Gregorian), 0028
  sticky: 0 | 1 // 1 = colored sticky note pinned to note_date (calendar day panel)
  done: 0 | 1 // 0038 — project-linked note done flag (1 = done; free notes stay 0)
  created_at: string
  updated_at: string
}

// Sticky-note palette (2026-08-25): pastels that keep the dark ink legible; stored by name.
// WEB-9: the SCRATCH PAPER's own palette adds a fifth member — 'paper', the warm-tinted
// paper white with blue rules (the owner's ask: a white that reads slightly different
// from the white card around it). The sticky notes keep the four pastels.
export const NOTE_COLORS = ['yellow', 'green', 'pink', 'blue'] as const
export type NoteColor = (typeof NOTE_COLORS)[number]
export const NOTE_COLOR_HEX: Record<NoteColor, string> = {
  yellow: '#FFF59D',
  green: '#BBF7D0',
  pink: '#FBCFE8',
  blue: '#BFDBFE',
}
export const PAPER_COLORS = ['paper', 'yellow', 'green', 'pink', 'blue'] as const
export type PaperColor = (typeof PAPER_COLORS)[number]
export const PAPER_COLOR_HEX: Record<PaperColor, string> = {
  ...NOTE_COLOR_HEX,
  paper: '#FBF8F0', // warm paper white — a touch of cream so it sits apart from the card
}

export const createNoteSchema = z.object({
  id: uuidSchema.optional(),
  kind: z.enum(['note', 'list']).default('note'),
  title: z.string().max(120).optional(),
  content: z.string().max(20_000).optional().default(''),
  project_id: uuidSchema.optional(), // attach the note to an Idea/project (user request)
  color: z.enum(NOTE_COLORS).optional(), // sticky-note palette (defaults to yellow)
  // Calendar day binding (0028): pin the note to a Gregorian display date. sticky=1 marks
  // a colored sticky note for that day (vs a plain day note).
  note_date: isoDateSchema.nullable().optional(),
  sticky: z.boolean().optional().default(false),
})
export const patchNoteSchema = z.object({
  title: z.string().max(120).optional(),
  content: z.string().max(20_000).optional(),
  // Attach/detach: omitted = untouched; null = detach; uuid = attach (ownership checked).
  // M34 (the live probe's find): htmx hx-vals='{"project_id":null}' form-encodes null as the
  // LITERAL STRING 'null' — the detach arm has 400'd through this bridge since the attach
  // feature shipped (the audit named the missing flag on this button, not the body class).
  // The preprocess bridges the form encoding to real null; the JSON path (real null) and
  // the uuid path are untouched.
  project_id: z.preprocess((v) => (v === 'null' || v === '' ? null : v), uuidSchema.nullable().optional()),
  color: z.enum(NOTE_COLORS).optional(), // sticky-note palette (2026-08-25)
  note_date: isoDateSchema.nullable().optional(), // day binding (0028)
  sticky: z.boolean().optional(),
  done: z.boolean().optional()
  // 0038 — mark a project-linked note done/undone
})
export const addItemSchema = z.object({ text: z.string().min(1).max(20_000) })
// htmx submits form-encoded strings unless hx-vals JSON is used — accept both for the toggle.
export const toggleItemSchema = z.object({
  done: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.union([z.literal(0), z.literal(1)])),
})
export const reorderSchema = z.object({ ids: z.array(uuidSchema).max(200) })
// S179 (advisor block 9): the dashboard sticky's move target — 'project' rides the
// existing attach flow instead (hx-patch), so only the two creation targets validate here.
export const moveNoteSchema = z.object({ target: z.enum(['idea', 'todo']) })

// S65: the archive fragment's query — offset/limit pagination + an optional anchored note
// (the palette's beyond-cap deep link). Coerced ints, hard bounds: a hostile limit can't
// ask for the whole table in one page (max 100) and a negative offset is rejected.
// S66 `before`: a jump-to-date deep link — an ISO timestamp (client sends the local
// end-of-day of the picked date); the page centers on the newest note at-or-before it.
export const archiveQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(60),
  anchor: uuidSchema.optional(),
  before: z.string().datetime({ offset: true }).optional(),
})

export type TaskItem = { id: string; t: string; d: 0 | 1 }

export function parseItems(content: string): TaskItem[] {
  try {
    const parsed = JSON.parse(content)
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (x): x is TaskItem => !!x && typeof x.id === 'string' && typeof x.t === 'string' && (x.d === 0 || x.d === 1),
      )
    }
  } catch {
    /* malformed — treat as empty list */
  }
  return []
}

export function itemsHtml(items: TaskItem[], lang: Locale): string {
  if (!items.length) return `<li class="muted small">${trL(lang, 'No tasks yet — add one below.', 'هنوز وظیفهای نیست — یکی از پایین اضافه کن.')}</li>`
  return items
    .map(
      (it) => `<li class="hurdle ${it.d ? 'done' : ''}" id="item-${it.id}">
        <button class="ghost toggle icon-btn" hx-patch="/api/notes/list/${it.id}" hx-vals='{"done":${it.d ? 0 : 1}}' hx-target="#notebook" hx-swap="morph" aria-label="${trL(lang, 'toggle', 'تغییر وضعیت')}">${icon(it.d ? 'check' : 'unchecked')}</button>
        <span>${esc(it.t)}</span>
        <button class="ghost danger icon-btn" hx-delete="/api/notes/list/${it.id}" hx-target="#notebook" hx-swap="morph" aria-label="${trL(lang, 'remove', 'حذف')}">${icon('x')}</button>
      </li>`,
    )
    .join('')
}

/** Sticky-note hover palette (2026-08-25): four dots (yellow/green/pink/blue), hidden until
 *  the card is hovered (always on touch); PATCHes the note color and re-renders the widget. */
export function colorPickerHtml(n: QuickNote, lang: Locale): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  return `<span class="note-color-picker" role="group" aria-label="${t('Note color', 'رنگ یادداشت')}">
    ${NOTE_COLORS.map((c) => {
      const label = c.charAt(0).toUpperCase() + c.slice(1)
      // Fix 2026-09-09 (unify tap targets): the inline width/height/padding is gone — the
      // CSS class .color-dot now controls size (1rem) so all footer buttons (dots + delete
      // + done) share a consistent ~16px visual target. The inline background + border
      // stay (a stale cached stylesheet can't render the dots as black defaults).
      return `<button type="button" class="color-dot dot-${c} ${n.color === c ? 'active' : ''}" hx-patch="/api/notes/${n.id}" hx-vals='{"color":"${c}"}' hx-target="#notebook" hx-swap="morph" aria-label="${t(label, c)}" title="${t(label, c)}" style="background:${NOTE_COLOR_HEX[c]};border:1px solid rgb(0 0 0 / 0.18)"></button>`
    }).join('')}
  </span>`
}

/** Day-binding chip (0028): a note pinned to a calendar day shows its date — Jalali
 *  digits for Farsi, Gregorian for English (the calendar always follows the language).
 *  S70: the chip is now a LINK to that day on the calendar (?date=YYYY-MM-DD deep link,
 *  handled by calendar-page.js) — the tooltip has always promised "see it on the
 *  calendar", now the click delivers it. Storage stays ISO Gregorian (rule 3); the
 *  calendar converts to the active system at render time.
 *  WEB-9: the date text rides its own span[data-nb-ymd] so nb-dates.js can re-render
 *  it in the user's CHOSEN calendar (the hibana.calSys override) without a re-fetch. */
export function dateChipHtml(n: QuickNote, lang: Locale): string {
  if (!n.note_date) return ''
  const t = (en: string, fa: string) => trL(lang, en, fa)
  return `<a class="note-date-chip" href="/calendar.html?date=${esc(n.note_date)}" title="${t('Pinned to a day — open it on the calendar', 'سنجاق‌شده به یک روز — در تقویم باز کنید')}">🗓 <span data-nb-ymd="${esc(n.note_date)}">${esc(formatDate(n.note_date, calendarFor(lang), lang))}</span></a>`
}

/** S65: the quick-note ARCHIVE — every note the owner ever captured, browsable at last.
 *  The dashboard widget caps at 20 cards (P5.1 F-M1) and the API at 100; anything older
 *  was stored but rendered NOWHERE (the S64 jump-to-note could only toast "older than the
 *  recent list"). This fragment is the full list: light rows (color dot, kind icon,
 *  first-line excerpt, weekday+day stamp, done state) each carrying a hidden full markdown
 *  render so the existing note-reader modal can open it without another fetch. Rows use
 *  an-<id> ids (NOT note-<id> — the live widget owns that namespace in the same DOM).
 *  Paginated by the caller (offset/limit) with an optional anchored target; the wrapper
 *  carries data-total / data-next-offset / data-prev-offset so the client can offer
 *  "load more" downward and "newer notes" upward. */
export function archiveHtml(notes: QuickNote[], lang: Locale, titles: Map<string, string>, total: number, offset: number, limit: number, anchoredId?: string, land?: string): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  // S65 fix: a LIST's hidden render must be a read-only item list (title + check rows),
  // never renderMarkdown of the raw items JSON — the reader would read like garbage.
  const rowRender = (n: QuickNote): string => {
    if (n.kind === 'note') return latinRuns(renderMarkdown(decodeEntities(n.content)))
    const items = parseItems(n.content)
    const head = n.title ? `<h3 class="qa-list-title" dir="auto">${esc(n.title)}</h3>` : ''
    const rows = items
      .map((it) => `<li class="hurdle${it.d ? ' done' : ''}"><span class="qa-ro-check" aria-hidden="true">${icon(it.d ? 'check' : 'unchecked')}</span><span>${esc(it.t)}</span></li>`)
      .join('')
    return `${head}<ul class="hurdles qa-itemlist">${rows || `<li class="muted small">${t('Empty list', 'فهرست خالی')}</li>`}</ul>`
  }
  const rows = notes.map((n) => {
    const done = n.done === 1
    const attached = n.project_id && titles.has(n.project_id) ? titles.get(n.project_id)! : ''
    const kindIcon = n.kind === 'list' ? 'list-check' : 'book'
    const kindLabel = t(n.kind === 'list' ? 'List' : 'Note', n.kind === 'list' ? 'فهرست' : 'یادداشت')
    // First non-empty line is the excerpt (notes: the first markdown line; lists: the title).
    // S84: task markers stripped (a `- [ ] milk` first line excerpted as literal `[ ]`
    // reads like raw markdown — the exact look the owner flagged in the vault).
    const plain = decodeEntities(n.kind === 'list' ? n.title : n.content)
    const stripTask = (l: string) => l.replace(/^[ \t]*(?:[-*+]|\d+\.)?[ \t]*\[[ xX]\](?:[ \t]+|$)/, '')
    const firstLine = plain.split('\n').map((l) => stripTask(l).trim()).find((l) => l && !l.startsWith('#')) ?? plain.slice(0, 80)
    const stamp = formatNoteDay(n.updated_at, calendarFor(lang), lang)
    const time = new Date(n.updated_at).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
    // S65 copy source: the reader's Copy-as-Markdown button reads this (notes: the raw
    // markdown verbatim; lists: title as H1 + a checkbox list — paste-ready anywhere).
    const rawMd = n.kind === 'list'
      ? `# ${decodeEntities(n.title) || kindLabel}\n` + parseItems(n.content).map((it) => `- [${it.d ? 'x' : ' '}] ${it.t}`).join('\n')
      : decodeEntities(n.content)
    return `<div class="qa-row${done ? ' is-done' : ''}${n.id === anchoredId ? ' qa-anchored' : ''}" id="an-${n.id}" role="button" tabindex="0" data-archive-note="${n.id}" data-ts="${esc(n.updated_at)}" data-raw="${esc(rawMd)}" aria-label="${t('Open note', 'باز کردن یادداشت')}">
      <span class="qa-dot" style="background:${NOTE_COLOR_HEX[n.color as NoteColor] ?? NOTE_COLOR_HEX.yellow}" aria-hidden="true"></span>
      <span class="qa-kind" title="${kindLabel}" aria-label="${kindLabel}">${icon(kindIcon)}</span>
      <span class="qa-main">
        <span class="qa-text" dir="auto">${esc(firstLine.slice(0, 140))}</span>
        <span class="qa-meta small muted">${dateChipHtml(n, lang)}<span data-nb-stamp="${esc(n.updated_at)}">${esc(stamp)} ${esc(time)}</span>${attached ? ' · <span class="qa-pin" title="' + t('Attached project', 'پروژهٔ متصل') + '">' + icon('pin') + '</span>' + esc(attached) : ''}</span>
      </span>
      ${done ? '<span class="qa-done" aria-hidden="true">' + icon('check') + '</span>' : ''}
      <span class="qa-render note-render markdown-body" hidden dir="auto">${rowRender(n)}</span>
    </div>`
  }).join('')
  const nextOffset = offset + notes.length
  const hasMore = nextOffset < total
  return `<div class="qa-rows" data-total="${total}" data-next-offset="${hasMore ? nextOffset : ''}" data-prev-offset="${offset > 0 ? offset : ''}" data-limit="${limit}"${land ? ` data-land="${land}"` : ''}>
    ${rows}
    ${notes.length === 0 ? `<div class="qa-empty">${icon('archive')}<p class="muted">${t('No notes yet — the archive fills as you capture.', 'هنوز یادداشتی نیست — با نوشتن پر می‌شود.')}</p></div>` : ''}
  </div>`
}

// Defensively un-escape stored note content (some legacy rows were saved escaped) so the
// textarea, the markdown render and the Phase 6 note-reader modal all see the raw text.
export function decodeEntities(s: string | null | undefined): string {
  return String(s ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

// Phase 5 item 13: wrap each Latin run (≥2 chars) in a .lat-run span — app.css renders them
// 2px smaller so Latin words (API, UX…) don't visually dominate the Persian note text.
//
// Fix 2026-09-09 (user report): the old regex `>([^<]+)<` + `wrap(txt)` ran the Latin-run
// matcher on text BETWEEN tags — but that text includes HTML entities like `&quot;`,
// `&amp;`, `&#39;`. The matcher wrapped the letters inside the entity (`quot`, `amp`),
// turning `&quot;` into `&<span class="lat-run">quot</span>;` — a bare `&` + a broken
// entity that the browser then re-escaped to `&amp;quot;` on screen (literal text instead
// of a real quote mark). The fix: split each captured text node on entity boundaries
// (`&...;`), wrap Latin runs only in the non-entity chunks, and pass entities through
// untouched. Markdown HTML escaping stays in place (this is the markup path — safe).
export function latinRuns(html: string): string {
  const wrapChunk = (chunk: string): string =>
    chunk.replace(
      /([A-Za-z][A-Za-z0-9'’._\-/]*[A-Za-z0-9]|[A-Za-z]{2,})/g,
      (m) => (m.length >= 2 ? `<span class="lat-run">${m}</span>` : m),
    )
  const wrap = (text: string): string =>
    text
      .split(/(&[#a-zA-Z0-9]+;)/g) // split on entities — keep them as separate chunks
      .map((chunk) => (/^&[#a-zA-Z0-9]+;$/.test(chunk) ? chunk : wrapChunk(chunk)))
      .join('')
  return html.replace(/>([^<]+)</g, (_m, txt) => `>${wrap(String(txt))}<`)
}

/** One note card: free-text notes get an inline textarea; lists get a title line + checkable items.
 *  Every card carries an attach widget (paperclip) linking it to an Idea/project (user request).
 *  S179 (advisor block 9): the DASHBOARD variant renders the COMPACT sticky — no inline
 *  editors (the whiteboard owns editing), a clamped render, the hover-revealed controls
 *  (delete + Move to…), and the reader-modal hop on click.
 *  M42/G01 (D-204, the safe-space law): the hover-revealed cluster (the color dots +
 *  done + the client-injected ⋯ + ✕) owns ONE RESERVED STRIP — the headbar track,
 *  visible in EVERY view (list/sticky/grid); the content rows (title input, text/render,
 *  footer meta) NEVER carry cluster members again — the owner's picture-1 collision
 *  (the chip row sitting ON the title line) is impossible by construction. */
export function noteCard(n: QuickNote, lang: Locale, titles: Map<string, string>): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  const attach = attachWidget(n, titles, lang)
  const color = `--note-color:${esc(NOTE_COLOR_HEX[n.color as NoteColor] ?? NOTE_COLOR_HEX.yellow)}`
  const colorAttr = `data-note-color="${esc(n.color ?? 'yellow')}"`
  const doneBtn = (pid: string | null) =>
    pid && titles.has(pid)
      ? `<button class="ghost icon-btn note-done-btn" data-note-done="${n.id}" aria-pressed="${n.done === 1}" aria-label="${t('Mark done', 'انجام‌شده علامت بزن')}" title="${t('Mark done — stays on the project record', 'انجام‌شده — در پروژه می‌ماند')}">${icon(n.done === 1 ? 'check' : 'unchecked')}</button>`
      : ''
  // M42/G01 (D-204): the hover cluster — dots + done + ⋯ + ✕ — owns THE RESERVED
  // headbar strip in EVERY view; the content rows never share it. Full note: the
  // noteCard() docstring above. DOM order = done, dots, ✕ (the injected ⋯ rides
  // order:-1 at the inline-start; the ✕ keeps the far inline-END dismiss seat).
  const headbar = (pid: string | null) => `<div class="note-headbar">
      ${doneBtn(pid)}
      ${colorPickerHtml(n, lang)}
      <button class="ghost danger icon-btn" data-note-delete="${n.id}" aria-label="${t('Delete', 'حذف')}">${icon('x')}</button>
    </div>`
  const doneCls = n.done === 1 ? ' is-note-done' : ''
  if (n.kind === 'note') {
    const content = decodeEntities(n.content)
    return `<div class="note-card${doneCls}" id="note-${n.id}" data-kind="note" ${colorAttr} style="${color}">
      ${headbar(n.project_id)}
      <textarea class="note-text" name="content" rows="1" maxlength="20000" dir="auto"
        hx-patch="/api/notes/${n.id}" hx-trigger="change" hx-target="#notebook" hx-swap="morph">${esc(content)}</textarea>
      <!-- Phase 6 item 6: the card clamps to 3 lines (app.css); data-note-open hands the
           full-note reader modal to app.js (long notes only — short ones keep click-to-edit).
           Phase 7 item 11: the «بیشتر…» chip is revealed by app.js (.has-more) exactly when
           the clamp actually truncates — a visible control at the cut point, not a dead ellipsis. -->
      <div class="note-render markdown-body" dir="auto" data-note-open="${n.id}" title="${t('Read the full note', 'خواندن کامل یادداشت')}" role="button" tabindex="0">${latinRuns(renderMarkdown(content))}</div>
      <button type="button" class="note-more" data-note-more="${n.id}" hidden>${t('More…', 'بیشتر…')}</button>
      <!-- M42/G01 (D-204): the footer carries ONLY the meta now — the cluster lives
           in the reserved headbar strip above. -->
      <div class="row spread note-footer">
        <span class="small muted note-meta">${dateChipHtml(n, lang)}<span data-nb-stamp="${esc(n.updated_at)}">${formatNoteDay(n.updated_at, calendarFor(lang), lang)} ${new Date(n.updated_at).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}</span></span>
      </div>
      <div class="note-attach" id="attach-${n.id}">${attach}</div>
    </div>`
  }
  const items = parseItems(n.content)
  return `<div class="note-card${doneCls}" id="note-${n.id}" data-kind="list" ${colorAttr} style="${color}">
    ${headbar(n.project_id)}
    <div class="row spread note-head">
      <span class="row note-head-main">
        <input class="note-title" name="title" value="${esc(n.title)}" maxlength="120" dir="auto"
          hx-patch="/api/notes/${n.id}" hx-trigger="change" hx-target="#notebook" hx-swap="morph">
        ${dateChipHtml(n, lang)}
      </span>
      <!-- M42/G01 (D-204): the title row carries ONLY the title + the day chip now —
           the cluster lives in the reserved headbar strip above. -->
    </div>
    <ul class="hurdles note-items">${itemsHtml(items, lang)}</ul>
    <form class="row note-add" hx-post="/api/notes/list/${n.id}" hx-target="#notebook" hx-swap="morph">
      <input name="text" placeholder="${t('Add a task…', 'وظیفه جدید…')}" maxlength="300" required autocomplete="off">
      <button class="qa-btn" aria-label="${t('Add', 'افزودن')}" title="${t('Add', 'افزودن')}">${icon('plus')}</button>
    </form>
    <div class="note-attach" id="attach-${n.id}">${attach}</div>
  </div>`
}

/** M34 (D-178): the compact card's four-dot recolor picker — the DELEGATED fetch
 *  shape (data-note-color + data-note-id → app.js's one handler: fetch PATCH {color}
 *  → the notesWidgetUrl() re-GET). The active dot paints the note's own color; the
 *  inline background + border survive a stale cached stylesheet (the colorPickerHtml
 *  law); the FA labels are real pairs, not the transliterated names. */
function dashNoteDots(n: QuickNote, lang: Locale): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  const label = (c: NoteColor): string =>
    c === 'yellow' ? t('Yellow', 'زرد') : c === 'green' ? t('Green', 'سبز') : c === 'pink' ? t('Pink', 'صورتی') : t('Blue', 'آبی')
  return `<span class="dash-note-dots" role="group" aria-label="${t('Note color', 'رنگ یادداشت')}">${NOTE_COLORS.map((c) => {
    return `<button type="button" class="color-dot dot-${c}${n.color === c ? ' active' : ''}" data-note-color="${c}" data-note-id="${n.id}" aria-label="${label(c)}" title="${label(c)}" style="background:${NOTE_COLOR_HEX[c]};border:1px solid rgb(0 0 0 / 0.18)"></button>`
  }).join('')}</span>`
}

/** S179 (advisor block 9): the dashboard's COMPACT sticky — the wrapping row's member.
 *  A clamped render (click → the reader modal), the timestamp line, the attach chip
 *  when linked, and the hover/focus-revealed controls (Move to… + delete; always
 *  visible on touch). Lists render their title + item count and hop to the
 *  whiteboard (the full editor).
 *  M34 (D-177/D-178, the edit + recolor round): the acts cluster gains the pencil
 *  (the modal editor's own trigger — a short note has no reader hop; lists have no
 *  other edit path on this face) + the four-dot recolor picker in the DELEGATED
 *  fetch shape (data-note-color + data-note-id → app.js's one handler → fetch PATCH
 *  {color} → the notesWidgetUrl() re-GET; the baked htmx attrs of the dormant
 *  full-card picker are NOT mounted here — the flag + the mode echo are live client
 *  state baked attrs cannot carry). The card also grows the data-raw carrier (the
 *  archive rows' own pattern): notes carry the raw markdown; lists the title line +
 *  the `- [x] item` lines (the reader's own copy grammar) — one carrier serves the
 *  reader's Copy-as-Markdown AND the modal editor's content field. */
export function dashNoteCard(n: QuickNote, lang: Locale, titles: Map<string, string>): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  const color = `--note-color:${esc(NOTE_COLOR_HEX[n.color as NoteColor] ?? NOTE_COLOR_HEX.yellow)}`
  const colorAttr = `data-note-color="${esc(n.color ?? 'yellow')}"`
  const attached = n.project_id && titles.has(n.project_id)
  // S180 (owner block 1): the sticky's stamp speaks the CREATION moment again — the
  // day + the clock (the S179 compact card kept only the time, and from updated_at).
  // Same recipe the full notebook's card line uses (formatNoteDay + HH:MM). WEB-9:
  // the pair rides span[data-nb-stamp] so nb-dates.js re-renders it in the user's
  // CHOSEN calendar (the hibana.calSys override) without a re-fetch.
  const day = formatNoteDay(n.created_at, calendarFor(lang), lang)
  const time = new Date(n.created_at).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
  const stampHtml = `<span data-nb-stamp="${esc(n.created_at)}">${day} ${time}</span>`
  // M34: the compact card's own picker trigger is face-flagged (this card only ever
  // renders on the dashboard face — the picker then renders face-aware options).
  const pickerFlag = '&dashboard=1'
  const dotPicker = dashNoteDots(n, lang)
  // M34 (D-177): the raw-text carrier (the archive rows' own esc'd-attribute law).
  // Lists: the title as the leading H1 line only when a title exists (an empty title
  // renders no H1 — the modal's title field opens empty, never prefilled with a
  // fallback label); the items as `- [x]`/`- [ ]` lines — the reader's copy grammar.
  const rawMd = n.kind === 'list'
    ? `${n.title ? `# ${decodeEntities(n.title)}\n` : ''}${parseItems(n.content).map((it) => `- [${it.d ? 'x' : ' '}] ${it.t}`).join('\n')}`
    : decodeEntities(n.content)
  const rawAttr = ` data-raw="${esc(rawMd)}"`
  const acts = `<div class="dash-note-acts">
      <details class="dash-note-move">
        <summary aria-label="${t('Move to…', 'انتقال به…')}" title="${t('Move to…', 'انتقال به…')}">${icon('arrow-up-right')}</summary>
        <div class="dash-note-move-pop">
          <button type="button" data-note-move="idea" data-move-id="${n.id}">${icon('idea')}<span>${t('Idea', 'ایده')}</span></button>
          <button type="button" data-note-move="todo" data-move-id="${n.id}">${icon('list-check')}<span>${t('To-do', 'کار')}</span></button>
          <button type="button" class="dash-note-move-project" hx-get="/api/notes/attach-picker?note_id=${n.id}${pickerFlag}" hx-target="#attach-${n.id}" hx-swap="innerHTML">${icon('link')}<span>${t('Project note', 'یادداشت پروژه')}</span></button>
        </div>
      </details>
      <button type="button" class="dash-note-edit" data-note-edit="${n.id}" aria-label="${t('Edit note', 'ویرایش یادداشت')}" title="${t('Edit note', 'ویرایش یادداشت')}">${icon('pencil')}</button>
      ${dotPicker}
      <button class="dash-note-x" data-note-delete="${n.id}" aria-label="${t('Delete', 'حذف')}" title="${t('Delete', 'حذف')}">${icon('x')}</button>
    </div>`
  if (n.kind === 'note') {
    const content = decodeEntities(n.content)
    return `<div class="note-card note-card-dash${n.done === 1 ? ' is-note-done' : ''}" id="note-${n.id}" data-kind="note" ${colorAttr}${rawAttr} style="${color}">
      ${acts}
      <div class="note-render markdown-body" dir="auto" data-note-open="${n.id}" title="${t('Read the full note', 'خواندن کامل یادداشت')}" role="button" tabindex="0">${latinRuns(renderMarkdown(content))}</div>
      <div class="note-footer"><span class="small note-meta">${dateChipHtml(n, lang)}${stampHtml}</span>${attached ? `<a class="dash-note-link" href="/project.html?id=${n.project_id}" title="${esc(titles.get(n.project_id!) || '')}">${icon('link')}</a>` : ''}</div>
      <div class="note-attach" id="attach-${n.id}">${attached ? attachWidget(n, titles, lang, true) : ''}</div>
    </div>`
  }
  const items = parseItems(n.content)
  const openN = items.filter((it) => !it.d).length
  return `<div class="note-card note-card-dash${n.done === 1 ? ' is-note-done' : ''}" id="note-${n.id}" data-kind="list" ${colorAttr}${rawAttr} style="${color}">
    ${acts}
    <button type="button" class="dash-note-listlink" data-note-edit="${n.id}" title="${t('Edit list', 'ویرایش فهرست')}">
      <strong class="dash-note-title" dir="auto">${esc(n.title || t('List', 'فهرست'))}</strong>
      <span class="note-render">${items.slice(0, 2).map((it) => esc(it.t)).join('<br>')}</span>
    </button>
    <div class="note-footer"><span class="small note-meta">${trL(lang, '{n} tasks', '{n} کار', { n: lang === 'fa' ? faDigits(String(openN)) : String(openN) })} · ${dateChipHtml(n, lang)}${stampHtml}</span>${attached ? `<a class="dash-note-link" href="/project.html?id=${n.project_id}" title="${esc(titles.get(n.project_id!) || '')}">${icon('link')}</a>` : ''}</div>
    <div class="note-attach" id="attach-${n.id}">${attached ? attachWidget(n, titles, lang, true) : ''}</div>
  </div>`
}

/** Attach widget: a paperclip button when free, a chip (linking to the project) when attached.
 *  M34 (the 0040 close, D-178): the compact face passes dashboard=true — the detach's
 *  hx-patch and the attach button's picker GET then carry the ?dashboard=1 echo so the
 *  htmx re-render stays on the compact face (the two-faces law — the widget picks the
 *  face off the query; the register's row-13 declined arms, closed). The dormant
 *  full-card face keeps the unflagged default: its rendered bytes are unchanged. */
export function attachWidget(n: QuickNote, titles: Map<string, string>, lang: Locale, dashboard = false): string {
  const t = (en: string, fa: string) => trL(lang, en, fa)
  const pid = n.project_id
  if (pid && titles.has(pid)) {
    return `<div class="row attach-row">
      <a dir="auto" class="chip attach-chip" href="/project.html?id=${pid}">${icon('link')}${esc(titles.get(pid)!)}</a>
      <button class="ghost danger icon-btn" hx-patch="/api/notes/${n.id}${dashboard ? '?dashboard=1' : ''}" hx-vals='{"project_id":null}' hx-target="#notebook" hx-swap="morph" aria-label="${t('Detach', 'جدا کردن')}" title="${t('Detach', 'جدا کردن')}">${icon('x')}</button>
    </div>`
  }
  return `<button class="ghost small attach-btn" hx-get="/api/notes/attach-picker?note_id=${n.id}${dashboard ? '&dashboard=1' : ''}" hx-target="#attach-${n.id}" hx-swap="innerHTML" aria-label="${t('Attach to a project', 'اتصال به پروژه')}" title="${t('Attach to a project', 'اتصال به پروژه')}">${icon('link')} <span class="small">${t('Attach', 'اتصال')}</span></button>`
}

/** Project titles for attached chips — scoped to the user (rule 1); orphans render as unattached. */
export async function attachedTitles(db: Db, userId: string, notes: QuickNote[]): Promise<Map<string, string>> {
  const ids = [...new Set(notes.map((n) => n.project_id).filter((x): x is string => !!x))]
  if (!ids.length) return new Map()
  // AP-20: chunked — a full notes view can reference more than 99 projects (D1 param cap).
  const rows = await queryIn<{ id: string; title: string }>(
    db,
    'SELECT id, title FROM projects WHERE user_id = ? AND deleted_at IS NULL AND id IN {{IN}}',
    [userId],
    ids,
  )
  return new Map(rows.map((r) => [r.id, r.title]))
}

/** WEB-6 (the owner's unified round): the ONE settings modal for the whole Quick
 *  Notebook — rendered as the LAST child of the dashboard fragment (inside
 *  #notebook, so every htmx morph swap keeps it). Everything the owner ordered:
 *    · the three module visibility toggles (Scratch paper / Sticky notes / Read
 *      later) — checkboxes that PATCH /api/settings instantly and apply the
 *      section's hidden class client-side (notebook-settings.js), so the modal
 *      never closes and never re-renders under the user's cursor;
 *    · the paper's COLOR (the palette + WEB-9's warm paper white) + the PATTERN
 *      (the three ruling styles) — these PATCH the paper's own row through
 *      /api/scratchpaper (color+pattern ride the paper, not the users prefs);
 *    · the sticky notes' DEFAULT COLOR (the palette name NEW notes take);
 *    · WEB-8 + WEB-10: the WRITING FONT — a six-chip PICKER now (Default + the
 *      five faces: Kalam, Patrick Hand, Indie Flower, Gloria Hallelujah,
 *      Shadows Into Light — each chip previews its own face inline, the slug
 *      rides users.nb_font; the WEB-8/9 'handwriting' value normalizes to
 *      'kalam' in notebookPrefsOf) + the STICKY TEXT SIZE (S | M | L — the
 *      note bodies AND the list rows);
 *    · WEB-10 #5: the WRITING WEIGHT segment (Regular | Bold — users.nb_weight,
 *      migration 0086; 600 on the paper + the stickies + the composer);
 *    · WEB-9: the SCRATCH PAPER TOOLBAR segment (On selection | Always show) —
 *      users.sp_toolbar; 'always' docks the toolbar full-width (and FLAT) on
 *      every load.
 *  WEB-9's compact round: every group rides its own .nb-set-grp so the body can
 *  lay out in TWO columns (no vertical scroll on desktop); the close button joins
 *  the compact 2rem ringed family.
 *  WEB-10's alignment pass (the owner's #1, 1.png): the body's groups pair up so
 *  the TWO COLOR PICKERS share one row (Paper color + Default sticky color —
 *  they were split across rows with a dead band between them), and the CSS
 *  (scratchpaper.css) stops stretching short groups to their row's height.
 *  The modal ships HIDDEN; notebook-settings.js owns the open/close, the focus
 *  trap, and every PATCH. Data attributes carry the CURRENT state so the client
 *  paints the initial pressed states without a fetch.
 */
function nbGroupHtml(label: string, inner: string): string {
  return `<div class="nb-set-grp"><p class="small muted nb-settings-label">${label}</p>${inner}</div>`
}
/** WEB-13 (the owner's #1 + #2): the shared four-rung size group — the sticky
 *  notes + the scratch paper ride the SAME ladder (m | l | xl | xxl), each on
 *  its own attr + pref. */
const NB_SIZE_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['Small', 'کوچک'], ['Regular', 'معمولی'], ['Large', 'بزرگ'], ['XX-Large', 'خیلی بزرگ'],
]
/** WEB-12 (the owner's pack) + WEB-13 (the owner's #3 + #7): ONE font dropdown —
 *  a FLAT list (the optgroup headings retired with the culled legacy five),
 *  Default + the surviving pack faces, every option previewing its own face. */
function nbFontSelectHtml(which: 'latin' | 'fa', current: string, t: (en: string, f?: string) => string): string {
  const fontOption = (slug: string) => {
    const family = nbFontFamily(slug)
    const label = slug === 'default' ? t('Default', 'معمولی') : nbFontLabel(slug)
    const style = family ? ` style="font-family:'${family}', var(--font-sans)"` : ''
    return `<option value="${slug}"${slug === current ? ' selected' : ''}${style}>${esc(label)}</option>`
  }
  const options = `<option value="default"${current === 'default' ? ' selected' : ''}>${t('Default', 'معمولی')}</option>` +
    (which === 'latin' ? Object.keys(NB_FONT_PACK_LATIN) : Object.keys(NB_FONT_PACK_FA)).map(fontOption).join('')
  const label = which === 'latin' ? t('Latin font', 'قلم لاتین') : t('Persian font', 'قلم فارسی')
  const attr = which === 'latin' ? 'data-nb-font-latin-select' : 'data-nb-font-fa-select'
  return `<div class="nb-font-row"><span class="nb-font-lbl small muted">${label}</span><select class="nb-select" ${attr} aria-label="${label}">${options}</select></div>`
}

function nbSizeGroupHtml(attr: string, current: NbSizeRung, label: string, fa: string, t: (en: string, f?: string) => string): string {
  return `<div class="nb-seg" role="group" aria-label="${t(label, fa)}">` +
    NB_SIZE_RUNGS.map((r, i) => `<button type="button" class="nb-seg-btn" ${attr}="${r}" aria-pressed="${current === r ? 'true' : 'false'}">${t(NB_SIZE_LABELS[i][0], NB_SIZE_LABELS[i][1])}</button>`).join('') +
    `</div>`
}
/** WEB-10→WEB-13: the writing-font picker's CSS family lookup — the pack's
 *  surviving faces are the whole vocabulary (the option's inline preview
 *  SPEAKS its own face; the Farsi labels fall back to the app stack, so the
 *  PREVIEW is the latin wordmark / the Persian face's own glyphs). */
const nbFontFamily = (slug: string): string => NB_FONT_PACK_LATIN[slug]?.family ?? NB_FONT_PACK_FA[slug]?.family ?? ''
const nbFontLabel = (slug: string): string => NB_FONT_PACK_LATIN[slug]?.label ?? NB_FONT_PACK_FA[slug]?.label ?? ''
export function notebookSettingsHtml(lang: Locale, prefs: NotebookPrefs, ldVisible: 0 | 1): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  const swatch = (name: string, hex: string, kind: 'paper' | 'sticky') =>
    `<button type="button" class="scratch-swatch" data-nb-color-${kind}="${esc(name)}" style="background:${esc(hex)}" aria-label="${esc(name)}" title="${esc(name)}"></button>`
  const paperSwatches = PAPER_COLORS.map((n) => swatch(n, PAPER_COLOR_HEX[n], 'paper')).join('')
  const stickySwatches = NOTE_COLORS.map((n) => swatch(n, NOTE_COLOR_HEX[n], 'sticky')).join('')
  const pattern = (id: 'lines' | 'grid' | 'dots', label: string, fa: string, cls: string) =>
    `<button type="button" class="nb-pattern ${cls}" data-nb-pattern="${id}" aria-label="${t(label, fa)}" title="${t(label, fa)}"><span class="nb-pattern-preview ${cls}" aria-hidden="true"></span><span class="nb-pattern-label">${t(label, fa)}</span></button>`
  const toggle = (id: string, label: string, fa: string, checked: boolean) =>
    `<label class="nb-toggle"><input type="checkbox" data-nb-vis="${id}" ${checked ? 'checked' : ''}><span>${t(label, fa)}</span></label>`
  const seg = (attr: string, val: string, label: string, fa: string, on: boolean) =>
    `<button type="button" class="nb-seg-btn" ${attr}="${val}" aria-pressed="${on ? 'true' : 'false'}">${t(label, fa)}</button>`
  const body =
    nbGroupHtml(t('Show modules', 'نمایش بخش‌ها'), `<div class="nb-toggles" role="group" aria-label="${t('Show modules', 'نمایش بخش‌ها')}">${toggle('scratch', 'Scratch paper', 'کاغذ یادداشت', prefs.scratch_visible === 1)}${toggle('notes', 'Sticky notes', 'یادداشت‌های چسبان', prefs.notes_visible === 1)}${toggle('ld', 'Read later', 'برای بعد', ldVisible === 1)}</div>`) +
    nbGroupHtml(t('Writing font', 'قلم نوشتن'), `<div class="nb-font-pick">${nbFontSelectHtml('latin', prefs.nb_font_latin, t)}${nbFontSelectHtml('fa', prefs.nb_font_fa, t)}</div>`) +
    nbGroupHtml(t('Writing weight', 'وزن نوشتن'), `<div class="nb-seg" role="group" aria-label="${t('Writing weight', 'وزن نوشتن')}">${seg('data-nb-weight', 'regular', 'Regular', 'معمولی', prefs.nb_weight === 'regular')}${seg('data-nb-weight', 'bold', 'Bold', 'درشت', prefs.nb_weight === 'bold')}</div>`) +
    // WEB-13 (the owner's #2 — the re-scale): FOUR rungs, 's' retired — the
    // labels follow the owner's mapping (Medium = the new Small … XX-Large).
    // WEB-13 (the owner's #1): the paper gets its OWN group — the same ladder,
    // its own pref (sp_font_size, migration 0089), its own live attr
    // (#notebook[data-nb-paper-size] — scratchpaper.css scales the whole
    // geometric system so the text stays on the rules at every rung).
    nbGroupHtml(t('Sticky note text size', 'اندازه متن یادداشت'), nbSizeGroupHtml('data-nb-sticky-size', prefs.sticky_font_size, 'Sticky note text size', 'اندازه متن یادداشت', t)) +
    nbGroupHtml(t('Scratch paper text size', 'اندازه متن کاغذ'), nbSizeGroupHtml('data-nb-paper-size', prefs.sp_font_size, 'Scratch paper text size', 'اندازه متن کاغذ', t)) +
    nbGroupHtml(t('Paper color', 'رنگ کاغذ'), `<div class="scratch-swatches" role="group" aria-label="${t('Paper color', 'رنگ کاغذ')}" data-nb-paper-swatches>${paperSwatches}</div>`) +
    nbGroupHtml(t('Default sticky color', 'رنگ پیش‌فرض یادداشت'), `<div class="scratch-swatches" role="group" aria-label="${t('Default sticky color', 'رنگ پیش‌فرض یادداشت')}" data-nb-sticky-swatches>${stickySwatches}</div>`) +
    nbGroupHtml(t('Line pattern', 'الگوی خطوط'), `<div class="nb-patterns" role="group" aria-label="${t('Line pattern', 'الگوی خطوط')}">${pattern('lines', 'Ruled lines', 'خط‌کشی معمولی', 'is-lines')}${pattern('grid', 'Checkered grid', 'شطرنجی (آبی)', 'is-grid')}${pattern('dots', 'Dot grid', 'نقطه‌چین', 'is-dots')}</div>`) +
    nbGroupHtml(t('Scratch paper toolbar', 'نوار ابزار کاغذ یادداشت'), `<div class="nb-seg" role="group" aria-label="${t('Scratch paper toolbar', 'نوار ابزار کاغذ یادداشت')}">${seg('data-nb-toolbar', 'auto', 'On selection', 'هنگام انتخاب', prefs.sp_toolbar === 'auto')}${seg('data-nb-toolbar', 'always', 'Always show', 'همیشه نمایش', prefs.sp_toolbar === 'always')}</div>`) +
    nbGroupHtml(t('Scratch paper height', 'ارتفاع کاغذ یادداشت'), `<div class="nb-seg" role="group" aria-label="${t('Scratch paper height', 'ارتفاع کاغذ یادداشت')}">${seg('data-nb-sp-height', 's', 'Small', 'کوتاه', prefs.sp_height === 's')}${seg('data-nb-sp-height', 'm', 'Normal', 'معمولی', prefs.sp_height === 'm')}${seg('data-nb-sp-height', 'l', 'Tall', 'بلند', prefs.sp_height === 'l')}</div>`) +
    // WEB-12 (#1 — the owner: "the read later view setting must only be accessible
    // on the note primary setting page"): the List|Grid|Carousel segment MOVES here
    // from the read-later section's header (the header's own .ld-views retired).
    // The pref stays a localStorage key (hibana-ld-view — per-browser, the WEB-11
    // law), so the server paints the default and notebook-settings.js re-presses
    // from localStorage at bind (the idempotent write law).
    nbGroupHtml(t('Read later view', 'نمای برای بعد'), `<div class="nb-seg" role="group" aria-label="${t('Read later view', 'نمای برای بعد')}">${seg('data-nb-ld-view', 'list', 'List', 'فهرست', true)}${seg('data-nb-ld-view', 'grid', 'Grid', 'شبکه', false)}${seg('data-nb-ld-view', 'carousel', 'Carousel', 'اسلاید', false)}</div>`)
  return `<div class="nb-settings-modal" data-nb-modal hidden role="dialog" aria-modal="true" aria-labelledby="nb-settings-h"
  data-nb-state-scratch="${prefs.scratch_visible}" data-nb-state-notes="${prefs.notes_visible}" data-nb-state-ld="${ldVisible}"
  data-nb-state-sticky-color="${esc(prefs.sticky_default_color)}"
  data-nb-state-font-latin="${prefs.nb_font_latin}" data-nb-state-font-fa="${prefs.nb_font_fa}" data-nb-state-sticky-size="${prefs.sticky_font_size}" data-nb-state-paper-size="${prefs.sp_font_size}" data-nb-state-toolbar="${prefs.sp_toolbar}" data-nb-state-weight="${prefs.nb_weight}" data-nb-state-sp-height="${prefs.sp_height}">
  <div class="nb-settings-card card">
    <div class="nb-settings-head">
      <h4 id="nb-settings-h">${t('Quick Notebook settings', 'تنظیمات یادداشت سریع')}</h4>
      <button type="button" class="ghost icon-btn nb-settings-close" data-nb-close aria-label="${t('Close', 'بستن')}">${icon('x')}</button>
    </div>
    <div class="nb-settings-body">${body}</div>
    <div class="nb-settings-foot">
      <button type="button" class="ghost nb-foot-close" data-nb-close>${t('Close', 'بستن')}</button>
      <button type="button" class="nb-foot-save" data-nb-save>${t('Save', 'ذخیره')}</button>
    </div>
  </div>
</div>`
}

/** The whole notebook widget (card + composer + note list). htmx swaps this on every action.
 *  The view (list / sticky) is a client preference applied via CSS — the server renders both
 *  note layouts from the same cards; sticky adds a carousel nav when there are more than 4.
 *  S179 (advisor blocks 5+9 — the DASHBOARD variant is a whole different, COMPACT animal):
 *  the heading moves ABOVE the card (the one section pattern; the ⚙ view controls stay on
 *  the whiteboard — the dashboard panel has ONE fixed layout), the composer stays, and the
 *  notes become a WRAPPING ROW of the 5 most recent compact stickies with the "View all (N)"
 *  archive link at the heading row's inline-end. #notebook wraps heading + card together so
 *  every htmx swap (outerHTML) keeps the count fresh. */
export function notebookHtml(notes: QuickNote[], lang: Locale, composerMode: 'note' | 'list' = 'note', titles: Map<string, string> = new Map(), dashboard = false, total?: number, linkDump?: { links: { id: string; url: string; domain: string; note?: string | null; created_at: string }[]; visible: 0 | 1 }, prefs: NotebookPrefs = { scratch_visible: 1, notes_visible: 1, sticky_default_color: 'yellow', nb_font_latin: 'default', nb_font_fa: 'default', sticky_font_size: 'm', sp_font_size: 'm', sp_toolbar: 'auto', nb_weight: 'regular', sp_height: 'm', nb_order: ['scratch', 'notes', 'ld'] }): string {
  const t = (en: string, fa?: string) => trL(lang, en, fa)
  if (dashboard) {
    // block 9: the 5 MOST RECENT — the row is a glance, not the archive (N rides the
    // View all link; the archive dialog browses everything).
    const DASH_RENDER_CAP = 5
    const recent = notes.slice(0, DASH_RENDER_CAP)
    const n5 = (v: number) => (lang === 'fa' ? faDigits(String(v)) : String(v))
    const viewAll = total !== undefined && total > recent.length
      ? `<button type="button" class="note-view-all small" data-note-archive title="${t('Show all notes', 'نمایش همهٔ یادداشت‌ها')}">${trL(lang, 'View all ({n})', 'مشاهده همه ({n})', { n: n5(total) })}</button>`
      : (total === undefined || total === 0 ? '' : `<button type="button" class="note-view-all small" data-note-archive title="${t('Show all notes', 'نمایش همهٔ یادداشت‌ها')}">${t('View all', 'مشاهده همه')}</button>`)
    // WEB-1 (the Quick Notebook Expansion): the SCRATCH PAPER rides FIRST inside the
    // #notebook fragment — above the composer, full width, INSIDE the section so
    // every htmx morph swap keeps it alive. The strings are the pack's own i18n pairs
    // (EN/FA); the palette values are the sticky NOTE_COLOR_HEX themselves (never
    // duplicated here); behavior is scratchpaper.js's. Local-only this session: the
    // server renders the empty editor + the client hydrates from localStorage.
    // WEB-6: the paper's own settings strings (settings/settingsTitle/colorLabel/
    // clearDesc) moved to the UNIFIED modal — this bundle is the paper's face only.
    const sp: ScratchStrings = {
      title: t('Scratch paper', 'کاغذ یادداشت'),
      clear: t('Clear', 'پاک کردن'),
      saveIdle: t('Not saved yet', 'هنوز ذخیره نشده'),
      saved: t('Saved', 'ذخیره شد'),
      saving: t('Saving…', 'در حال ذخیره…'),
      updatedAt: t('Not saved yet', 'هنوز ذخیره نشده'),
      undo: t('Undo', 'بازگردانی'),
      cleared: t('Scratch paper cleared', 'کاغذ یادداشت پاک شد'),
      tools: t('Text tools', 'ابزارهای متن'),
      pageFull: t('The page is full', 'صفحه پر شد'),
    }
    const scratch = scratchPaperHtml(sp, PAPER_COLOR_HEX, PAPER_COLORS, prefs.scratch_visible === 0)
    // WEB-3 (the Link Dump): the strings + the section render LAST inside the
    // dashboard variant — below the sticky carousel row (SPEC §3's fixed order).
    // The link rows ride the caller's fetch (dashboard.ts / quicknotes.ts pass the
    // user's newest links + the account's visibility pref); the fragment is inert
    // until linkdump.js binds it.
    // WEB-5 (owner bug 5, the rename): "Link dump" → "Read later" — the owner asked
    // for a cooler, more respectful name; the subtitle keeps the purpose clear.
    const ld: LinkDumpStrings = {
      title: t('Read later', 'برای بعد'),
      subtitle: t('Links to look at later', 'پیوندهایی برای بعد'),
      placeholder: t('Paste a link and press Enter…', 'پیوند را بچسبان و اینتر را بزن…'),
      save: t('Save link', 'ذخیرهٔ پیوند'),
      urlLabel: t('Read later', 'برای بعد'),
      noteLabel: t('Note', 'یادداشت'),
      notePlaceholder: t('Why save this? (optional)', 'چرا ذخیره کنم؟ (اختیاری)'),
      empty: t('Nothing saved yet — paste a link above.', 'هنوز چیزی اینجا نیست — پیوندی از بالا بچسبان.'),
      clearAll: t('Clear all', 'پاک کردن همه'),
      seeMore: t('See more', 'بیشتر'),
      deleted: t('Link deleted', 'پیوند حذف شد'),
      undo: t('Undo', 'بازگردانی'),
      cleared: t('Read later cleared', 'برای بعد پاک شد'),
      invalidUrl: t('Enter a valid web address (https://…)', 'یک نشانی وب معتبر وارد کن (https://…)'),
      dupUrl: t('Already in your list', 'از قبل در فهرست است'),
    }
    const dump = linkDumpHtml(linkDump?.links ?? [], lang, ld, linkDump?.visible ?? 1)
    // WEB-13 (the owner's #12): the three child modules compose in the owner's
    // chosen order (users.nb_order, migration 0089 — the Settings → Dashboard
    // tab's nested drag list). The whiteboard face keeps its fixed shape (the
    // scratch paper + read later are dashboard-only modules).
    const notesChild = `
        <!-- WEB-7 (the owner's ask): the sticky h3's line IS the module head — the
             "View all" archive affordance rides the SAME row, inline-end, with the
             title inline-start (the dead foot rung below the cards is gone; one
             less row also tightens the sticky→read-later beat, the owner's #8). -->
        <div ${prefs.notes_visible === 0 ? 'hidden ' : ''}class="dash-note-headrow">
          <h3 class="sticky-notes-title" id="sticky-notes-h">${t('Sticky notes', 'یادداشت‌های چسبان')}</h3>
          ${viewAll}
        </div>
        <form ${prefs.notes_visible === 0 ? 'hidden ' : ''}class="row note-compose" hx-post="/api/notes?dashboard=1" hx-target="#notebook" hx-swap="morph" data-note-compose>
          <!-- WEB-6 (the owner's ask): the "Quick note" label is GONE — the module's
               own h3 ("Sticky notes") above IS the label; the textarea keeps its
               placeholder. The visually-hidden input label stays for a11y ONLY when
               the h3 is absent is not the case here — the h3 names the group. -->
          <div class="seg" role="group" aria-label="${t('Note mode', 'حالت یادداشت')}">
            <button type="button" class="seg-btn ${composerMode === 'note' ? 'active' : ''}" data-note-mode="note" aria-pressed="${composerMode === 'note'}">${t('Note', 'یادداشت')}</button>
            <button type="button" class="seg-btn ${composerMode === 'list' ? 'active' : ''}" data-note-mode="list" aria-pressed="${composerMode === 'list'}">${t('List', 'فهرست')}</button>
          </div>
          <input type="hidden" name="kind" value="${composerMode}">
          <input type="hidden" name="dashboard" value="1">
          <input type="hidden" name="color" value="${esc(prefs.sticky_default_color)}">
          <textarea class="note-compose-text" id="note-compose-box" name="content" rows="1" dir="${lang === 'fa' ? 'rtl' : 'auto'}" aria-label="${t('Sticky notes', 'یادداشت‌های چسبان')}" placeholder="${t(composerMode === 'note' ? 'Type a note and press Enter…' : 'Type a task and press Enter…', composerMode === 'note' ? 'یادداشت را تایپ کن و اینتر را بزن' : 'وظیفه را تایپ کن و اینتر را بزن')}" maxlength="20000" autocomplete="off"></textarea>
          <button type="submit" class="qa-btn" aria-label="${t('Add', 'افزودن')}" title="${t('Add', 'افزودن')}">${icon('plus')}</button>
          <ul class="note-draft" hidden></ul>
        </form>
        <div ${prefs.notes_visible === 0 ? 'hidden ' : ''}class="note-list dash-note-row">
          ${recent.map((n) => dashNoteCard(n, lang, titles)).join('')}
        </div>`
    const children: Record<NbModule, string> = { scratch, notes: notesChild, ld: dump }
    return `<section class="notebook-dash-wrap" id="notebook" aria-labelledby="notebook-dash-h"${nbFontAttrs(prefs)} data-nb-sticky-size="${prefs.sticky_font_size}" data-nb-paper-size="${prefs.sp_font_size}" data-nb-toolbar="${prefs.sp_toolbar}" data-nb-weight="${prefs.nb_weight}" data-nb-sp-height="${prefs.sp_height}">
      <section class="card notebook notebook-dashboard">
      <div class="dash-notebook-head dash-sec-head">
        <h2 class="dash-sec-title" id="notebook-dash-h">${t('Quick Notebook', 'یادداشت سریع')}</h2>
        <!-- WEB-6 (the owner's unified round): ONE ⋯ on the section head opens the
             UNIFIED settings modal — every module's visibility + the paper's color +
             pattern + the sticky default color. It lives on the HEAD (never inside a
             module) so it stays reachable even when every module is hidden. -->
        <span class="dash-sec-actions">
          <button type="button" class="ghost icon-btn nb-settings" data-nb-settings aria-haspopup="dialog" aria-label="${t('Quick Notebook settings', 'تنظیمات یادداشت سریع')}" title="${t('Quick Notebook settings', 'تنظیمات یادداشت سریع')}">⋯</button>
        </span>
      </div>
        ${prefs.nb_order.map((m) => children[m]).join('\n        ')}
        ${notebookSettingsHtml(lang, prefs, linkDump?.visible ?? 1)}
      </section>
    </section>`
  }
  const stickyNav =
    notes.length > 4
      ? `<div class="note-sticky-nav">
        <button type="button" class="ghost icon-btn" data-note-sticky-prev aria-label="${t('Previous', 'قبلی')}" title="${t('Previous', 'قبلی')}">${icon('arrow-right', 'icon arrow opposite')}</button>
        <button type="button" class="ghost icon-btn" data-note-sticky-next aria-label="${t('Next', 'بعدی')}" title="${t('Next', 'بعدی')}">${icon('arrow-right', 'icon arrow')}</button>
      </div>`
      : ''
  // Session-11 (user decision 2026-09-14, follow-up to the session-10 revert): the
  // view/size controls go back behind the ⚙ <details> toggle — but this time the
  // PREFERENCE story is closed end-to-end: the picked view + size persist in
  // localStorage (app.js, re-applied after every htmx swap since 2026-08-26), and
  // the toggle's own open state persists too (app.js session-11). So the widget
  // renders in the owner's chosen view on every load — the controls only need
  // visiting when that choice changes. The `dashboard` flag still echoes through
  // hx-vals so htmx re-renders preserve the compact composer.
  const controlsHtml = `<details class="note-controls-toggle">
      <summary aria-label="${t('View options', 'گزینه‌های نمایش')}" title="${t('View options', 'گزینه‌های نمایش')}">${icon('settings', 'icon')}</summary>
      <span class="note-head-controls">
        <span class="note-ctrl-group">
          <span class="note-ctrl-cap">${t('View', 'نما')}</span>
          <span class="note-view-seg" role="radiogroup" aria-label="${t('View', 'نما')}">
            <label for="nv-list"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg> ${t('List', 'فهرست')}</label>
            <label for="nv-sticky"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14h-16z"/><path d="M4 9h16"/></svg> ${t('Sticky', 'چسبان')}</label>
            <label for="nv-grid"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg> ${t('Grid', 'شبکه')}</label>
          </span>
        </span>
        <span class="note-ctrl-group">
          <span class="note-ctrl-cap">${t('Note size', 'اندازه')}</span>
          <span class="note-size-seg" role="radiogroup" aria-label="${t('Note size', 'اندازه')}">
            <label for="ns-m">${t('Small', 'کوچک')}</label>
            <label for="ns-l">${t('Regular', 'معمولی')}</label>
            <label for="ns-xl">${t('Large', 'بزرگ')}</label>
            <label for="ns-xxl">${t('XX-Large', 'خیلی بزرگ')}</label>
          </span>
        </span>
      </span>
    </details>`
  const composeRows = 2
  const dashboardVal = ''
  return `<section class="card notebook" id="notebook"${nbFontAttrs(prefs)} data-nb-sticky-size="${prefs.sticky_font_size}" data-nb-paper-size="${prefs.sp_font_size}" data-nb-toolbar="${prefs.sp_toolbar}" data-nb-weight="${prefs.nb_weight}" data-nb-sp-height="${prefs.sp_height}">
    <!-- View toggle is PURE CSS (radios + sibling selectors, 2026-08-25): works even if the
         cached app.js predates the feature — no JS needed to switch list ⇄ carousel ⇄ grid.
         a11y (S51-A): the radios are visually hidden and their <label for> twins live inside
         the CLOSED <details> toggle — the accessible-name computation finds nothing
         perceivable there (axe: "form elements must have labels"), so each radio carries its
         own localized aria-label. The labels stay for the mouse path (:checked CSS).
         WEB-13 (the owner's #2 — the re-scale): the size radios ride the FOUR-rung ladder
         (ns-m/ns-l/ns-xl/ns-xxl — 's' retired); the default checked rung is REGULAR (ns-l,
         today's Medium 1.2rem — the same visual default under the new names). -->
    <input type="radio" class="note-view-radio" name="note-view" id="nv-list" value="list" aria-label="${t('List', 'فهرست')}" checked>
    <input type="radio" class="note-view-radio" name="note-view" id="nv-sticky" value="sticky" aria-label="${t('Sticky', 'چسبان')}">
    <input type="radio" class="note-view-radio" name="note-view" id="nv-grid" value="grid" aria-label="${t('Grid', 'شبکه')}">
    <input type="radio" class="note-size-radio" name="note-size" id="ns-m" value="m" aria-label="${t('Small', 'کوچک')}">
    <input type="radio" class="note-size-radio" name="note-size" id="ns-l" value="l" aria-label="${t('Regular', 'معمولی')}" checked>
    <input type="radio" class="note-size-radio" name="note-size" id="ns-xl" value="xl" aria-label="${t('Large', 'بزرگ')}">
    <input type="radio" class="note-size-radio" name="note-size" id="ns-xxl" value="xxl" aria-label="${t('XX-Large', 'خیلی بزرگ')}">
    <div class="row note-head">
      ${controlsHtml}
      <h3 class="note-heading">${t('Quick Notebook', 'یادداشت سریع')}</h3>
    </div>
    <form class="row note-compose" hx-post="/api/notes" hx-target="#notebook" hx-swap="morph" data-note-compose>
      <label class="note-compose-label" for="note-compose-box">${t('Quick note', 'یادداشت جدید')}</label>
      <!-- a11y (S51-A): role=group, not tablist — these buttons use the toggle-button
           pattern (aria-pressed) and a tablist REQUIRES role="tab" children (axe
           aria-required-children). A labelled group is the correct container. -->
      <div class="seg" role="group" aria-label="${t('Note mode', 'حالت یادداشت')}">
        <button type="button" class="seg-btn ${composerMode === 'note' ? 'active' : ''}" data-note-mode="note" aria-pressed="${composerMode === 'note'}">${t('Note', 'یادداشت')}</button>
        <button type="button" class="seg-btn ${composerMode === 'list' ? 'active' : ''}" data-note-mode="list" aria-pressed="${composerMode === 'list'}">${t('List', 'فهرست')}</button>
      </div>
      <input type="hidden" name="kind" value="${composerMode}">
      ${dashboardVal}
      <!-- dir: FA UI pins RTL so the Farsi placeholder (and FA typing) lays out right-to-left
           (dir=auto falls back to LTR on the empty value in several engines — user report
           2026-09-02); EN keeps auto so mixed-language typing still works. -->
      <textarea class="note-compose-text" id="note-compose-box" name="content" rows="${composeRows}" dir="${lang === 'fa' ? 'rtl' : 'auto'}" placeholder="${t(composerMode === 'note' ? 'Type a note and press Enter…' : 'Type a task and press Enter…', composerMode === 'note' ? 'یادداشت را تایپ کن و اینتر را بزن' : 'وظیفه را تایپ کن و اینتر را بزن')}" maxlength="20000" autocomplete="off"></textarea>
      <button type="submit" class="qa-btn" aria-label="${t('Add', 'افزودن')}" title="${t('Add', 'افزودن')}">${icon('plus')}</button>
      <ul class="note-draft" hidden></ul>
    </form>
    <div class="note-list">
      ${notes.map((n) => noteCard(n, lang, titles)).join('')}
    </div>
    ${stickyNav}
    ${total !== undefined && total > notes.length ? `<button type="button" class="note-show-all" data-note-archive>
      ${icon('archive')}
      <span>${t(`Show all ${total} notes`, `نمایش همهٔ ${faDigits(String(total))} یادداشت`)}</span>
    </button>` : ''}
  </section>`
}

