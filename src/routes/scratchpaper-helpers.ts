import { esc } from '../lib/http'
import { icon } from '../lib/html'

// Scratch Paper (WEB-1 — the Quick Notebook Expansion pack's first feature): a
// full-width temporary writing surface that sits FIRST inside the dashboard's
// #notebook fragment (above the Note/List composer). Rules of the pack (SPEC §4):
//   · one ruled-paper <textarea> whose baselines sit ON the rules (one geometric
//     system — the tokens below are the single source of truth for the CSS, the JS
//     and the e2e measurement);
//   · fixed height ≈ 6–7 visible ruled lines with INTERNAL scrolling (never grows);
//   · compact toolbar: title + last-updated stamp + settings/ellipsis + Clear
//     (Clear disabled when empty; NO swatches in the toolbar);
//   · the four EXACT sticky-note palette colors live ONLY inside the settings modal
//     (NOTE_COLOR_HEX from quicknotes-helpers — passed in so this module never
//     duplicates the values);
//   · WEB-1 is LOCAL ONLY: the text + color persist in localStorage (hibana-* keys)
//     and the account-level sync is WEB-2's — this fragment renders an empty editor
//     and the client hydrates from localStorage on boot.
//
// The i18n pairs live at the call site in quicknotes-helpers (the trL convention);
// this module only builds the shape, taking translated strings in. That keeps the
// fragment builder pure and directly unit-testable.

/** The ONE geometric system (SPEC §4.3 — single source of truth, mirrored in
 *  scratchpaper.css as --sp-* custom properties and consumed by scratchpaper.js
 *  + the e2e measurement). All numbers in rem; the rule pitch is the unit:
 *    rule pitch 2rem (32px @16 root) — the repeating-linear-gradient period AND
 *    the textarea line-height (2, unitless, = 2rem per line at the same font-size);
 *    first-baseline offset 0.5625rem — the textarea's top padding; the first
 *    baseline then lands 0.5625rem + (line-height − font)·~half ≈ on rule 1,
 *    and every subsequent baseline lands exactly one pitch lower (line-height ===
 *    rule pitch ⇒ wrap + scroll stay locked);
 *    visible lines 6 — the fixed editor height (6 pitches + the top padding),
 *    internal scroll after that;
 *    the calibration offset (--sp-cal, 1.25rem) shifts the GRADIENT
 *    down so each rule draws ~2px UNDER its text baseline — the ONE place a
 *    font-metric correction lives (derived live by the e2e measurement;
 *    deviation 0.2px — no scattered magic numbers).
 */
export const SP_TOKENS = {
  rulePitch: 1.6, // rem — distance between two rules (WEB-5: 2 → 1.75; WEB-10: 1.75 → 1.6, the owner's "slightly reduce the line spacing" ask)
  lineHeight: 1.6, // unitless — textarea line-height (=== rulePitch / 1rem; 25.6px at 1rem)
  firstBaseline: 0.5, // rem — top padding = first baseline offset into rule 1
  visibleLines: 6, // fixed height: this many rules are visible
  cal: 1.15, // rem — ONE centralized calibration offset: re-derived by the WEB-7
  // pixel probe (the real General Sans baseline is 20px into the 28px line box —
  // the old 1.05rem was fitted to an assumed 0.8em ascent and struck the glyphs);
  // WEB-10 re-fit it for the 1.6rem pitch, measured live: the first baseline
  // sits 26px from the paper top (16px into the 25.6px box) and the 1.15rem cal
  // lands the ink ~1.4px under it
  // WEB-13 (the owner's #1 + #2 — the paper's OWN size ladder): every geometric
  // token above multiplies by ONE scale factor set per rung (the CSS mirrors
  // this as --sp-fs-scale; 'm' = 1 needs no arm). The row count (visibleLines ×
  // the height pref) never changes — a taller font = a taller window = fewer
  // words fit (the area gate self-adapts, no per-locale tables).
  fsScale: { m: 1, l: 1.18, xl: 1.38, xxl: 1.6 },
} as const

export type ScratchStrings = {
  title: string
  clear: string
  saveIdle: string
  saved: string
  saving: string
  updatedAt: string
  undo: string
  cleared: string
  tools: string // WEB-7: the head's show-toolbar toggle (the owner's "a button icon so user can see toolbar by clicking too")
  pageFull: string // WEB-13 (the owner's #6): the bounded paper's quiet "full" hint
}

/** The Scratch Paper section — rendered as the FIRST child of the dashboard
 *  notebook fragment. WEB-6 re-shapes the module to the owner's unified round:
 *   · the paper is a CONTENTEDITABLE <div> (the rich-text toolbar needs inline
 *     markup — lists, bold/italic/underline, <mark> highlights; the saved row is
 *     the SANITIZED innerHTML, a strict allowlist in scratchpaper.js);
 *   · the ruling still paints on the element's OWN background (same box as the
 *     text, so wrap/scroll cannot drift);
 *   · NO settings button and NO own modal here — the Quick Notebook's ONE ⋯ on
 *     the section head (quicknotes-helpers) opens the UNIFIED settings modal
 *     (module visibility, paper color + pattern, sticky default color);
 *   · the head keeps the title, the stamp, the save hint, and the Clear button
 *     (the eraser glyph — Hibana's one clear vocabulary, the owner's ask).
 *  The client (scratchpaper.js) owns every behavior; this markup is inert until
 *  then, so the htmx morph swap can rebuild it without losing state (the JS
 *  re-hydrates from the SAME element + localStorage).
 */
export function scratchPaperHtml(s: ScratchStrings, palette: Record<string, string>, colorNames: readonly string[], hidden = false): string {
  // The swatches + the pattern + the color live in the UNIFIED modal now — this
  // builder only receives them so the call site keeps one shape; they ride the
  // modal builder in quicknotes-helpers (notebookSettingsHtml).
  void palette
  void colorNames
  return `<section ${hidden ? 'hidden ' : ''}class="scratch-wrap" id="scratchpaper" aria-labelledby="scratch-title-h">
  <div class="scratch-head">
    <h3 class="scratch-title" id="scratch-title-h">${esc(s.title)}</h3>
    <span class="scratch-updated small muted" data-sp-updated aria-live="polite">${esc(s.updatedAt)}</span>
    <span class="scratch-save small muted" data-sp-save hidden>${esc(s.saveIdle)}</span>
    <span class="scratch-head-acts">
      <button type="button" class="ghost icon-btn scratch-tools" data-sp-tools aria-pressed="false" aria-label="${esc(s.tools)}" title="${esc(s.tools)}"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/></svg></button>
      <button type="button" class="ghost small scratch-clear" data-sp-clear disabled aria-label="${esc(s.clear)}" title="${esc(s.clear)}">${icon('eraser')}<span>${esc(s.clear)}</span></button>
    </span>
  </div>
  <div class="scratch-paper" data-sp-paper contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(s.title)}" spellcheck="false" dir="auto" data-sp-pattern="lines"></div>
  <!-- WEB-13 (the owner's #6 — the bounded paper): the quiet "full" line. The
       paper's area gate (scratchpaper.js) reveals it exactly when the sheet is
       full — typing STOPS at the paper's edge (no scroll ever appears);
       deletion always works. -->
  <p class="sp-full-hint small muted" data-sp-full hidden>${esc(s.pageFull)}</p>
</section>`
}
