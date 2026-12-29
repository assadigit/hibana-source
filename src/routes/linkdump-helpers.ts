import { esc } from '../lib/http'
import { icon } from '../lib/html'
import { trL, type Locale } from '../lib/i18n'
import { calendarFor, formatDayMonth } from '../lib/jalali'

// Link Dump (WEB-3 — the Quick Notebook Expansion pack): the full-width URL holding
// area rendered as the LAST element of the dashboard's #notebook fragment (SPEC §3's
// fixed order: Scratch Paper → Note/List capture → Sticky carousel → Link Dump).
// A fast capture surface, not a bookmark manager (SPEC §6.1): compact rows, newest
// first, no read/unread, no folders, no tags, no expiration.
//
// WEB-3 renders the URL/DOMAIN FALLBACK PREVIEW only — no remote fetches, no
// favicons, no thumbnails (WEB-4 owns rich metadata + the SSRF-hardened fetch; the
// row carries the title/favicon/thumbnail columns but this session never fills
// them, so the fragment simply never renders them yet).
//
// The i18n pairs live at the call site in quicknotes-helpers (the trL convention);
// this module only builds the shape, taking translated strings in — the
// scratchpaper-helpers pattern (a pure, directly unit-testable fragment builder).

export type LinkDumpStrings = {
  title: string
  subtitle: string
  placeholder: string
  save: string
  urlLabel: string
  // WEB-8 (the owner's ask): the optional note — "why I saved this"
  noteLabel: string
  notePlaceholder: string
  empty: string
  clearAll: string
  // WEB-6: hide/showLinkDump are RETIRED — the unified Quick Notebook settings
  // modal owns the section's visibility now (the owner's order: no per-section eye).
  seeMore: string
  deleted: string
  undo: string
  cleared: string
  invalidUrl: string
  dupUrl: string
}

/** The capture input's row: a URL field + the optional NOTE field + the Save
 *  button (Enter submits — SPEC §6.3's Enter-to-save; the button is the optional
 *  companion). WEB-8 (the owner's sketch [paste link] [optional note] [+]): the
 *  note rides the SAME row — one glance, one Enter, the "why" lands with the
 *  link. novalidate: the browser's type=url bubble would swallow the submit before
 *  the controller's inline error could speak — the client normalizer + the route's
 *  wall are the real validators (a javascript: URL must reach OUR inline notice,
 *  SPEC §9). */
function captureFormHtml(s: LinkDumpStrings): string {
  return `<form class="ld-compose" data-ld-compose novalidate>
  <label class="ld-compose-label" for="ld-input">${esc(s.urlLabel)}</label>
  <input class="ld-input" id="ld-input" data-ld-input type="url" inputmode="url" dir="ltr"
    placeholder="${esc(s.placeholder)}" maxlength="2000" autocomplete="off" spellcheck="false">
  <label class="ld-compose-label" for="ld-note">${esc(s.noteLabel)}</label>
  <input class="ld-input ld-note-input" id="ld-note" data-ld-note-input type="text"
    placeholder="${esc(s.notePlaceholder)}" maxlength="500" autocomplete="off">
  <button type="submit" class="qa-btn ld-save" aria-label="${esc(s.save)}" title="${esc(s.save)}">${icon('plus')}</button>
  <p class="ld-err small" data-ld-err role="alert" hidden></p>
</form>`
}

/** One compact link row — the ov-item separator recipe's density (the dashboard's
 *  own list grammar): a hairline-separated row, the domain as the quiet label, the
 *  URL as the link, the per-item delete at the inline end. The URL is the ONLY
 *  remote reference and it is esc'd + rel-hardened (SPEC §6.4's untrusted-data law;
 *  the route's normalizer is the scheme wall). WEB-8 (the owner's ask): the NOTE —
 *  the optional "why I saved this" — renders as the row's own quiet third line
 *  (and rides the data-ld-note attr so the client's Undo paths can carry it).
 *  WEB-9 (the owner's calendar ask): the row's FIRST line carries its quiet DATE —
 *  day + month at the inline end. The server renders the language-derived face;
 *  span[data-nb-short] lets nb-dates.js re-render it in the user's CHOSEN calendar
 *  (the hibana.calSys override) without a re-fetch. */
export function linkRowHtml(link: { id: string; url: string; domain: string; note?: string | null; created_at: string }, lang: Locale, folded = false): string {
  const label = link.domain || link.url
  const title = trL(lang, 'Open link', 'باز کردن پیوند')
  const del = trL(lang, 'Delete', 'حذف')
  const note = typeof link.note === 'string' && link.note.trim() ? link.note.trim() : ''
  const date = formatDayMonth(link.created_at, calendarFor(lang), lang)
  // WEB-11 (#8 — the owner's "show a cool hyperlink icon next to url's for readlater"):
  // the URL line carries the app's own link glyph ahead of the address — the row reads
  // as a link at a glance, in every view (the glyph is the same 24-box grammar as every
  // other icon in the app; aria-hidden because the anchor already names it).
  return `<li class="ld-row${folded ? ' is-folded' : ''}" id="ld-${esc(link.id)}" data-ld-row="${esc(link.id)}"${note ? ` data-ld-note="${esc(note)}"` : ''}>
  <a class="ld-link" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}">
    <span class="ld-line1">
      <span class="ld-domain" dir="ltr">${esc(label)}</span>
      <span class="ld-date small muted" data-nb-short="${esc(link.created_at)}" dir="ltr">${esc(date)}</span>
    </span>
    <span class="ld-url small muted" dir="ltr">${icon('link')}<span class="ld-url-txt">${esc(link.url)}</span></span>
    ${note ? `<span class="ld-note" dir="auto">${esc(note)}</span>` : ''}
  </a>
  <button type="button" class="ghost danger icon-btn ld-del" data-ld-del="${esc(link.id)}" aria-label="${esc(del)}" title="${esc(del)}">${icon('x')}</button>
</li>`
}

/** The whole Link Dump section — the dashboard variant's LAST child inside
 *  #notebook (below the sticky carousel row) so every htmx morph swap keeps it.
 *  `visible` is the account-level pref (users.link_dump_visible): 0 removes the
 *  section from the layout entirely (SPEC §6.2 option B) and renders only the
 *  quiet restore chip inside the notebook card — the control stays reachable
 *  while the section is hidden (SPEC §6.2's law). */
export function linkDumpHtml(
  links: { id: string; url: string; domain: string; note?: string | null; created_at: string }[],
  lang: Locale,
  s: LinkDumpStrings,
  visible: 0 | 1,
): string {
  // WEB-6 (the LD-6 e2e's own find, rearchitected): a hidden pref renders the FULL
  // section with the hidden ATTRIBUTE — never an absent DOM node. The unified
  // settings modal's toggle flips [hidden] client-side, so showing is ALWAYS
  // instant in both directions (a re-render would close the open modal mid-
  // toggle — the eye chip it replaces is retired by the owner's order).
  const hiddenAttr = visible ? '' : 'hidden '
  // The see-more fold (the owner's order): the first LD_FOLD_CAP rows show; the
  // rest sit under a faded overlay + one "See more" button. The rows ALL render
  // (progressive disclosure, the archive-dialog grammar) — CSS + the button own
  // the fold, so a No-JS boot still shows the first five.
  const LD_FOLD_CAP = 5
  const rows = links.map((l, i) => linkRowHtml(l, lang, i >= LD_FOLD_CAP)).join('')
  const extra = Math.max(0, links.length - LD_FOLD_CAP)
  // WEB-11 (#5 — the owner's "show links to read later in grids… optional List
  // (current) and grid/carousel view"): the VIEW segment rides the head's action
  // cluster. The choice is a client preference (localStorage — the notebook's own
  // view law), applied to the section's data-ld-view attr by linkdump.js on every
  // swap; the server always renders the rows in ONE shape and the CSS re-lays them
  // out (list = the hairline rows, grid = ~6 cards per row, carousel = a
  // scroll-snap filmstrip). aria-pressed carries the active view; the buttons are
  // server-rendered so a No-JS boot still shows the list.
  const svg = (body: string) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
  const VIEW_ICONS = {
    list: svg('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/>'),
    grid: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/>'),
    carousel: svg('<rect x="7" y="5" width="10" height="14" rx="1.6"/><path d="M3.5 8v8M20.5 8v8"/>'),
  }
  const viewBtn = (v: 'list' | 'grid' | 'carousel', label: string, fa: string) =>
    `<button type="button" class="ld-view-btn" data-ld-view-btn="${v}" aria-pressed="${v === 'list'}" title="${trL(lang, label, fa)}">${VIEW_ICONS[v]}<span class="ld-view-lbl">${trL(lang, label, fa)}</span></button>`
  const views = `<span class="ld-views" role="group" aria-label="${trL(lang, 'Read later view', 'نمای برای بعد')}">${viewBtn('list', 'List', 'فهرست')}${viewBtn('grid', 'Grid', 'شبکه')}${viewBtn('carousel', 'Carousel', 'اسلاید')}</span>`
  return `<section ${hiddenAttr}class="ld-wrap" id="linkdump" aria-labelledby="ld-title-h" data-ld-section data-ld-view="list"${extra > 0 ? ' data-ld-folded="1"' : ''}>
  <div class="ld-head">
    <h3 class="ld-title" id="ld-title-h">${esc(s.title)}</h3>
    <span class="ld-sub small muted">${esc(s.subtitle)}</span>
    <span class="ld-head-acts">
      ${views}
      <button type="button" class="ghost small ld-clear" data-ld-clear ${links.length === 0 ? 'disabled' : ''} aria-label="${esc(s.clearAll)}" title="${esc(s.clearAll)}">${icon('eraser')}<span>${esc(s.clearAll)}</span></button>
    </span>
  </div>
  ${captureFormHtml(s)}
  <div class="ld-rows-wrap" data-ld-rows-wrap${extra > 0 ? ' data-ld-has-fold="1"' : ''}>
  <ul class="ld-rows" data-ld-rows>
    ${rows}
    ${links.length === 0 ? `<li class="ld-empty small muted">${esc(s.empty)}</li>` : ''}
  </ul>
  ${extra > 0 ? `<div class="ld-fold-overlay" aria-hidden="true"></div>
  <button type="button" class="ghost small ld-see-more" data-ld-see-more>${esc(s.seeMore)} (${extra})</button>` : ''}
  </div>
</section>`
}
