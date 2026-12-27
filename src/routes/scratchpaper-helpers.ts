import { esc } from '../lib/http'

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
  rulePitch: 2, // rem — distance between two rules
  lineHeight: 2, // unitless — textarea line-height (=== rulePitch / 1rem)
  firstBaseline: 0.5625, // rem — top padding = first baseline offset into rule 1
  visibleLines: 6, // fixed height: this many rules are visible
  cal: 1.25, // rem — ONE centralized calibration offset: derived LIVE (the e2e mirror
  // measurement — first baseline 27.8px vs rule0 at 11px → the +18.8px shift puts
  // every rule ~2px UNDER its baseline; measured deviation 0.2px per line)
} as const

export type ScratchStrings = {
  title: string
  settings: string
  settingsTitle: string
  colorLabel: string
  clear: string
  clearDesc: string
  saveIdle: string
  saved: string
  saving: string
  updatedAt: string
  placeholder: string
  undo: string
  cleared: string
}

/** The Scratch Paper section — rendered as the FIRST child of the dashboard
 *  notebook fragment. The <textarea class="scratch-paper"> carries the ruling in its
 *  own background (repeating-linear-gradient at the exact pitch — same box as
 *  the text, so LTR/RTL/wrap/scroll cannot drift), the toolbar holds the four
 *  controls, and the modal skeleton sits hidden at the section's foot. The
 *  client (scratchpaper.js) owns every behavior; this markup is inert until
 *  then, so the htmx morph swap can rebuild it without losing state (the JS
 *  re-hydrates from the SAME element + localStorage).
 */
export function scratchPaperHtml(s: ScratchStrings, palette: Record<string, string>, colorNames: readonly string[]): string {
  const swatches = colorNames
    .map(
      (name) =>
        `<button type="button" class="scratch-swatch" data-sp-color="${esc(name)}" style="background:${esc(palette[name] ?? '#FFF59D')}" aria-label="${esc(name)}" title="${esc(name)}"></button>`,
    )
    .join('')
  return `<section class="scratch-wrap card" id="scratchpaper" aria-labelledby="scratch-title-h">
  <div class="scratch-head">
    <h3 class="scratch-title" id="scratch-title-h">${esc(s.title)}</h3>
    <span class="scratch-updated small muted" data-sp-updated aria-live="polite">${esc(s.updatedAt)}</span>
    <span class="scratch-save small muted" data-sp-save hidden>${esc(s.saveIdle)}</span>
    <span class="scratch-head-acts">
      <button type="button" class="ghost icon-btn scratch-settings" data-sp-settings aria-haspopup="dialog" aria-label="${esc(s.settings)}" title="${esc(s.settings)}">⋯</button>
      <button type="button" class="ghost small scratch-clear" data-sp-clear disabled>${esc(s.clear)}</button>
    </span>
  </div>
  <textarea class="scratch-paper" data-sp-paper dir="auto" rows="6" spellcheck="false" placeholder="${esc(s.placeholder)}" aria-label="${esc(s.title)}"></textarea>
  <div class="scratch-modal" data-sp-modal hidden role="dialog" aria-modal="true" aria-labelledby="scratch-modal-h">
    <div class="scratch-modal-card card">
      <div class="scratch-modal-head">
        <h4 id="scratch-modal-h">${esc(s.settingsTitle)}</h4>
        <button type="button" class="ghost icon-btn" data-sp-modal-close" aria-label="${esc(s.clearDesc)}">✕</button>
      </div>
      <p class="small muted">${esc(s.colorLabel)}</p>
      <div class="scratch-swatches" role="group" aria-label="${esc(s.colorLabel)}">${swatches}</div>
    </div>
  </div>
</section>`
}
