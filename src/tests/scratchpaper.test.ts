import { describe, it, expect } from 'vitest'
import { SP_TOKENS, scratchPaperHtml, type ScratchStrings } from '../routes/scratchpaper-helpers'
import { NOTE_COLORS, NOTE_COLOR_HEX } from '../routes/quicknotes-helpers'

// WEB-1 (the Quick Notebook Expansion pack): the Scratch Paper's pure surface —
// the ONE geometric token system + the server fragment. The pack's §4 laws:
//   · SP_TOKENS is the single source of truth the CSS mirrors (--sp-* twins)
//     and the e2e measurement reads — the numbers must satisfy the alignment
//     identity (line-height === rule pitch) BY CONSTRUCTION;
//   · the fragment carries the FOUR exact sticky palette values by NAME, the
//     toolbar has NO swatches, the modal is where the colors live;
//   · EN + FA strings ride the trL call sites in quicknotes-helpers (pinned
//     separately in the quicknotes battery through notebookHtml).

const en: ScratchStrings = {
  title: 'Scratch paper', clear: 'Clear', saveIdle: 'Not saved yet',
  saved: 'Saved', saving: 'Saving…', updatedAt: 'Not saved yet',
  undo: 'Undo', cleared: 'Scratch paper cleared', tools: 'Text tools',
  pageFull: 'The page is full', // WEB-13 (the owner's #6): the bounded paper's quiet hint
}

describe('scratchpaper geometry tokens (the ONE system)', () => {
  it('line-height equals the rule pitch exactly — every wrapped/scrolled line stays on the grid', () => {
    // WEB-5: 2/2 → 1.75/1.75; WEB-10: 1.75/1.75 → 1.6/1.6 (the owner's
    // "slightly reduce the space between line-heights" ask); the identity survives.
    expect(SP_TOKENS.rulePitch).toBe(SP_TOKENS.lineHeight)
    expect(SP_TOKENS.lineHeight).toBe(1.6) // unitless line-height at the 1rem font size (25.6px)
  })

  it('the visible-lines budget is the fixed ≈6–7 rule window the pack demands', () => {
    expect(SP_TOKENS.visibleLines).toBeGreaterThanOrEqual(6)
    expect(SP_TOKENS.visibleLines).toBeLessThanOrEqual(7)
  })

  it('the calibration offset is exactly ONE token (never scattered magic numbers)', () => {
    expect(SP_TOKENS.cal).toBeGreaterThan(0)
    expect(SP_TOKENS.cal).toBeLessThan(SP_TOKENS.rulePitch) // one token, less than one pitch
  })
})

describe('scratchPaperHtml fragment', () => {
  const html = scratchPaperHtml(en, NOTE_COLOR_HEX, NOTE_COLORS)

  it('WEB-6: the palette values are NOT here — the UNIFIED settings modal owns them', () => {
    // The paper's own face carries no swatches, no color buttons, no settings: the
    // unified Quick Notebook modal (notebookSettingsHtml, pinned in the quicknotes
    // battery) owns the colors + the patterns now.
    expect(html).not.toContain('scratch-swatch')
    expect(html).not.toContain('data-sp-settings')
    expect(html).not.toContain('data-nb-color')
    expect(NOTE_COLOR_HEX).toEqual({ yellow: '#FFF59D', green: '#BBF7D0', pink: '#FBCFE8', blue: '#BFDBFE' })
  })

  it('head: title + stamp + Clear (disabled when empty) with the ERASER glyph — NO settings button (WEB-6)', () => {
    // WEB-2: the class family is scratch-* (the sp-* prefix collided with devboard's
    // sprint-panel family — D-W2-6); the data-sp-* attributes keep their names.
    expect(html).toContain('class="scratch-title"')
    expect(html).toContain('data-sp-updated')
    expect(html).toContain('data-sp-clear disabled') // the server ships it disabled; the JS enables it with content
    expect(html).toContain('class="ghost small scratch-clear"') // WEB-6: the eraser glyph + label (icon('eraser') renders the one clear vocabulary)
    const head = html.slice(html.indexOf('scratch-head'), html.indexOf('scratch-paper'))
    expect(head).not.toContain('⋯') // the ⋯ lives on the QUICK NOTEBOOK head, never the paper's
    // WEB-7 (the owner's #9): the TOOLS toggle — the toolbar is reachable BY CLICK
    // (docked under the head), not only by selecting text.
    expect(html).toContain('data-sp-tools')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('class="ghost icon-btn scratch-tools"')
  })

  it('WEB-6: the paper is a CONTENTEDITABLE div (the rich toolbar needs inline markup), dir=auto, spellcheck off, NO placeholder', () => {
    expect(html).toContain('<div class="scratch-paper" data-sp-paper contenteditable="true"')
    expect(html).toContain('role="textbox"')
    expect(html).toContain('aria-multiline="true"')
    expect(html).toContain('dir="auto"')
    expect(html).toContain('spellcheck="false"')
    expect(html).toContain('data-sp-pattern="lines"') // the pattern attr ships with the born default
    expect(html).not.toContain('placeholder=')
    expect(html).not.toContain('<textarea')
  })

  it('FA strings flow through untouched (the trL call sites own the pairs)', () => {
    const fa = { ...en, title: 'برگه خرج', clear: 'پاک کردن' }
    const htmlFa = scratchPaperHtml(fa, NOTE_COLOR_HEX, NOTE_COLORS)
    expect(htmlFa).toContain('برگه خرج')
    expect(htmlFa).toContain('پاک کردن')
    expect(htmlFa).toContain('dir="auto"') // RTL content rides the dir, never a separate layout
  })
})
