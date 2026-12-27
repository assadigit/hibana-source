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
  title: 'Scratch paper', settings: 'Scratch paper settings', settingsTitle: 'Scratch paper settings',
  colorLabel: 'Paper color', clear: 'Clear', clearDesc: 'Close', saveIdle: 'Not saved yet',
  saved: 'Saved', saving: 'Saving…', updatedAt: 'Not saved yet',
  undo: 'Undo', cleared: 'Scratch paper cleared',
}

describe('scratchpaper geometry tokens (the ONE system)', () => {
  it('line-height equals the rule pitch exactly — every wrapped/scrolled line stays on the grid', () => {
    // WEB-5: 2/2 → 1.75/1.75 (the owner's tighter-rows ask); the identity survives.
    expect(SP_TOKENS.rulePitch).toBe(SP_TOKENS.lineHeight)
    expect(SP_TOKENS.lineHeight).toBe(1.75) // unitless line-height at the 1rem font size (28px)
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

  it('renders the four exact sticky palette values, stored by NAME', () => {
    for (const name of NOTE_COLORS) {
      expect(html).toContain(`data-sp-color="${name}"`)
      expect(html).toContain(`background:${NOTE_COLOR_HEX[name]}`)
    }
    expect(NOTE_COLOR_HEX).toEqual({ yellow: '#FFF59D', green: '#BBF7D0', pink: '#FBCFE8', blue: '#BFDBFE' })
  })

  it('toolbar: title + stamp + settings + Clear (disabled when empty) — NO swatches in the toolbar', () => {
    // WEB-2: the class family is scratch-* (the sp-* prefix collided with devboard's
    // sprint-panel family — D-W2-6); the data-sp-* attributes keep their names.
    expect(html).toContain('class="scratch-title"')
    expect(html).toContain('data-sp-updated')
    expect(html).toContain('data-sp-settings')
    expect(html).toContain('data-sp-clear disabled') // the server ships it disabled; the JS enables it with content
    const head = html.slice(html.indexOf('scratch-head'), html.indexOf('scratch-paper'))
    expect(head).not.toContain('scratch-swatch')
  })

  it('the colors live ONLY inside the settings modal, which ships hidden', () => {
    const modal = html.slice(html.indexOf('data-sp-modal'))
    expect(modal).toContain('hidden')
    expect(html.match(/class="scratch-swatch"/g)?.length).toBe(4)
    expect(html.indexOf('scratch-swatch')).toBeGreaterThan(html.indexOf('data-sp-modal'))
  })

  it('the paper is a real <textarea>, dir=auto, spellcheck off — NO placeholder (WEB-5 owner bug 1)', () => {
    expect(html).toContain('<textarea class="scratch-paper"')
    expect(html).toContain('dir="auto"')
    expect(html).toContain('spellcheck="false"')
    expect(html).not.toContain('placeholder=') // the paper opens blank; aria-label names it
  })

  it('FA strings flow through untouched (the trL call sites own the pairs)', () => {
    const fa = { ...en, title: 'برگه خرج', clear: 'پاک کردن' }
    const htmlFa = scratchPaperHtml(fa, NOTE_COLOR_HEX, NOTE_COLORS)
    expect(htmlFa).toContain('برگه خرج')
    expect(htmlFa).toContain('پاک کردن')
    expect(htmlFa).toContain('dir="auto"') // RTL content rides the dir, never a separate layout
  })
})
