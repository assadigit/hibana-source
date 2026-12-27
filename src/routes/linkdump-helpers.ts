import { esc } from '../lib/http'
import { icon } from '../lib/html'
import { trL, type Locale } from '../lib/i18n'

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
  empty: string
  clearAll: string
  hide: string
  deleted: string
  undo: string
  cleared: string
  showLinkDump: string
  invalidUrl: string
  dupUrl: string
}

/** The capture input's row: a URL field + the Save button (Enter submits — SPEC
 *  §6.3's Enter-to-save; the button is the optional companion). novalidate: the
 *  browser's type=url bubble would swallow the submit before the controller's
 *  inline error could speak — the client isHttpUrl + the route's Zod wall are the
 *  real validators (a javascript: URL must reach OUR inline notice, SPEC §9). */
function captureFormHtml(s: LinkDumpStrings): string {
  return `<form class="ld-compose" data-ld-compose novalidate>
  <label class="ld-compose-label" for="ld-input">${esc(s.urlLabel)}</label>
  <input class="ld-input" id="ld-input" data-ld-input type="url" inputmode="url" dir="ltr"
    placeholder="${esc(s.placeholder)}" maxlength="2000" autocomplete="off" spellcheck="false">
  <button type="submit" class="qa-btn ld-save" aria-label="${esc(s.save)}" title="${esc(s.save)}">${icon('plus')}</button>
  <p class="ld-err small" data-ld-err role="alert" hidden></p>
</form>`
}

/** One compact link row — the ov-item separator recipe's density (the dashboard's
 *  own list grammar): a hairline-separated row, the domain as the quiet label, the
 *  URL as the link, the per-item delete at the inline end. The URL is the ONLY
 *  remote reference and it is esc'd + rel-hardened (SPEC §6.4's untrusted-data law;
 *  http(s)-only was enforced at the route). */
export function linkRowHtml(link: { id: string; url: string; domain: string; created_at: string }, lang: Locale): string {
  const label = link.domain || link.url
  const title = trL(lang, 'Open link', 'باز کردن پیوند')
  const del = trL(lang, 'Delete', 'حذف')
  return `<li class="ld-row" id="ld-${esc(link.id)}" data-ld-row="${esc(link.id)}">
  <a class="ld-link" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}">
    <span class="ld-domain" dir="ltr">${esc(label)}</span>
    <span class="ld-url small muted" dir="ltr">${esc(link.url)}</span>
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
  links: { id: string; url: string; domain: string; created_at: string }[],
  lang: Locale,
  s: LinkDumpStrings,
  visible: 0 | 1,
): string {
  if (!visible) {
    // Hidden: NO section in the layout — one quiet chip (inside the notebook card's
    // foot) is the restore control. Hiding never touched the rows (the links stay).
    return `<div class="ld-hidden-chip small muted" data-ld-hidden>
  ${icon('eye')}<button type="button" class="ld-restore" data-ld-show>${esc(s.showLinkDump)}</button>
</div>`
  }
  const rows = links.map((l) => linkRowHtml(l, lang)).join('')
  return `<section class="ld-wrap" id="linkdump" aria-labelledby="ld-title-h" data-ld-section>
  <div class="ld-head">
    <h3 class="ld-title" id="ld-title-h">${esc(s.title)}</h3>
    <span class="ld-sub small muted">${esc(s.subtitle)}</span>
    <span class="ld-head-acts">
      <button type="button" class="ghost small ld-clear" data-ld-clear ${links.length === 0 ? 'disabled' : ''}>${esc(s.clearAll)}</button>
      <button type="button" class="ghost icon-btn ld-hide" data-ld-hide aria-label="${esc(s.hide)}" title="${esc(s.hide)}">${icon('eye')}</button>
    </span>
  </div>
  ${captureFormHtml(s)}
  <ul class="ld-rows" data-ld-rows>
    ${rows}
    ${links.length === 0 ? `<li class="ld-empty small muted">${esc(s.empty)}</li>` : ''}
  </ul>
</section>`
}
