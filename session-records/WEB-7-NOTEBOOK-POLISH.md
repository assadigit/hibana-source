# WEB-7 — The Quick Notebook Polish Round (the owner's 13 items)

**Status: COMPLETE — live-verified 54/54 on hibana.ir (2026-12-28).**
Commits: 9c9a6708 (the round) → 6476b96f (the CI chase) → 2cd3ac07 (the S184 pin)
→ 87b3935c (the records). CI green on every push; CD deployed DEV + PROD + purge.

## The 13 asks → what shipped
| # | The ask | The implementation | Live check |
|---|---|---|---|
| 1 | the ⋯ settings circle is gigantic (ff.png) | the compact 2rem ringed family (was the 2.75rem .icon-btn floor) | 32×32 measured |
| 2 | emojis must not pick text styles | liberateEmoji(): every b/i/u/mark run splits at emoji boundaries (\p{Extended_Pictographic}, ZWJ whole); runs after each style cmd, emoji insert, paste | `<b>style </b>🔥🔥<b> round</b>` |
| 3 | no clear-formatting option | Tx on the pill: removeFormat + formatBlock→div + the mark unwrap | bold+mark stripped live |
| 4 | no de-highlight option | the slashed highlighter: unwraps every mark the selection touches (a caret unwraps its own mark) | mark removed live |
| 5 | text not exactly on the line (line.png) | cal 1.05→1.4rem: the real General Sans baseline is 20px into the 28px box (the old value was fitted to an ASSUMED 0.8em ascent); the SP-1a mirror now measures the REAL ascent | dev −1.4px |
| 6 | stickies must be square (vv.png) | aspect-ratio 1/1 on .note-card-dash | ratio 1.00 |
| 7 | View all on the heading line | .dash-note-headrow: [Sticky notes …… View all]; the foot rung gone | sameLine + footGone |
| 8 | dead space between stickies and read later (space.png) | the ld-wrap's own 1rem margin dies; the card gap owns the beat | 9px |
| 9 | a toolbar button on the paper | the head's type-glyph toggle docks the pill (pinned, static, aria-pressed) | pinned + pressed |
| 10 | hyperlinking | the pill's link + a one-input popover; href RE-DERIVED through safeUrl at apply AND at every save (http/https/mailto; scheme-less → https://; javascript: dies, words survive); target/rel forced; Ctrl/Cmd+click opens | the forced attrs live |
| 11 | stacked headings | a native select: body / very large (h2) / large (h3) / medium (h4) / small (h5); every heading line-height = an exact pitch multiple (the grid survives) | h2 applied live |
| 12 | checkbox lists | ul.sp-chk (the sanitizer's ONE allowed class literal); CSS-drawn boxes; the li's 'on' class = the tick; click the gutter to toggle | `<li class="on">` persists |
| 13 | the sticky top margin (hh.png/hover.png) | the reserved strip (D-204) retired: an absolute top overlay + a paper-colored scrim; pointer-events:auto on the controls, none on the scrim (click-through) | absolute, over the text |

## The sanitizer (the wall) — the widened vocabulary, each with its guard
- A: href re-derived via safeUrl, target/rel FORCED literals (never passthrough)
- UL class="sp-chk" + LI class="on": exact-string match (any extra kills the class)
- H2–H5: bare, zero attributes ever
- Pinned by SP-T3's eight new wall cases + SP-T4/T5/T6 (the new e2e battery)

## The three CI catches (all real, all fixed in 6476b96f/2cd3ac07)
1. **The pointer-events chicken-and-egg** (m45 A01): locking the strip until hover
   races Playwright's atomic single-jump click (the probe caught a 918→1265→1354
   scroll loop). Fix: the controls are ALWAYS hit-testable; the scrim alone passes
   clicks through.
2. **scopeNotes() and the headrow**: the notes-visibility walk started at the h3,
   which now lives INSIDE the headrow — the composer never got toggled. The walk
   starts at the headrow.
3. **S184-3**: re-pinned to the headrow grammar with a vertical-overlap same-line
   check (top-alignment wobbles with runner font metrics).

## Carriers + proof
sp.css v7 · sp.js v7 · qn.css v61 · ld.css v5 · i18n-en v133 · i18n v187 (fa v125)
· sw v499. vitest 1693/1693 · SP e2e 21/21 (T4 links, T5 checklist, T6 headings/
emoji/clear/pin) · screenshots 4/4 · notebook 6/6 · s1ld 13/13 · m45 6/6 · s184 4/4
· a11y 2/2 · fa/i18n 15/15 · all gates.

## The live checklist (rerunnable)
`node scripts/verify-web6-live.mjs` — 54 checks against prod (41 WEB-6 + 13 WEB-7).

**Desktop: NOT touched** — the web-first sequencing stands. This round joins the
desktop mirror scope when the owner gives the word.
