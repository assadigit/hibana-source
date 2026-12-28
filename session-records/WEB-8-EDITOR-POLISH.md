# WEB-8 — The Editor Polish Round (the owner's 14 items + the read-later note)

> Session: 2026-12-28 (the WEB-7 follow-up round). The owner's message: 14 numbered
> polish items on the Quick Notebook's editor + the read-later, plus the optional
> note field sketch `[paste link] [optional note] [+]`. Everything below shipped in
> `6c0c54ea` (+ the records/ladder tails through `40bdba7d`), v0.4.1.97.

## The 14 items — what shipped, where

| # | The owner's ask | What shipped | The carrier |
|---|---|---|---|
| 1 | A hyperlink "doesn't become a link — you can't click on it and see the URL" | A plain click on a paper link opens it in a new tab; the sanitizer writes `title=href` so the hover TOOLTIP IS the URL (re-derived every save); select-through still edits the words | sp.js v8 (the click handler + the sanitizer's title literal) |
| 2 | Farsi line RTL, latin line LTR — "currently if first line is RTL, the latin text keeps being RTL" | `unicode-bidi: plaintext` on the paper + every block line + the composer + the sticky cards: each line takes its own first-strong direction | sp.css v8 + qn.css v62 |
| 3 | Compact the editor: B-I-U one stack, bullets+number+checkbox one stack (checkbox default), highlight toggles | THE STACKED PILL: `[Aa▾] [☑▾] [smile] [B▾] [highlighter] [link] | [eraser]` — one shared `.sp-menu` popover per stack, checklist FIRST in the list stack; the highlight button TOGGLES (a fully-highlighted selection un-highlights — the de-highlight button retired) | sp.js v8 + sp.css v8 |
| 4 | Select-all on a checklist made it checked — "checkbox only gets checked if user clicks the square" | The tick zone shrank from the 26px gutter to the real 1em box (+4px slack); no toolbar command can ever write `li.on`; a FRESH conversion is never born ticked | sp.js v8 |
| 5 | The Tx icon must be an eraser + "clear ANY-kind of formatting" (an item with bold just went unbold) | The eraser glyph joins the family + `clearFormatting` clears b/i/u AND marks AND links AND headings AND lists/checklists — item-precise list surgery (`unlistItems` partitions hit/keep runs, the `sp-chk` class preserved on the keepers) | sp.js v8 |
| 6 | The text-size dropdown "doesn't work at all, it's not interactive" | ROOT CAUSE: the pill's own mousedown guard (keep-the-selection-alive) eats the native `<select>` popup in Chromium — it could NEVER open. The custom button menu composes with the guard by design | sp.js v8 |
| 7 | "The icons are very basic and ugly — use a standard icon pack" | ONE family: the app's own lucide-style strokes (the `src/lib/html.ts` grammar) replace the B/I/U letter-glyphs and Tx | sp.js v8 |
| 8 | A readable free English handwriting font, pickable in settings, writing the sticky + scratch notes | Caveat (SIL OFL 1.1 — the license ships at `/fonts/Caveat-OFL.txt`; 48KB latin woff2; runtime-SWR cached, never in the install set). The settings' Writing-font segment (Default \| Handwriting); on-grid at 1.3rem with a FIXED 28px line-height (a unitless 1.75 would scale with the font and tear the rule lock) | migration 0084 (`users.nb_font`) + notebook-settings v2 + qn.css v62 (`@font-face` on the every-page sheet) + sp.css v8 |
| 9 | "Full emoji pack — the full collection + search; currently only like 10%" | The pill's smile opens the app's OWN full-library picker (`emoji-picker.js`: every standard emoji, EN/FA search, category tabs, recents — lazily loaded); the 33-glyph mini grid stays only as the no-picker fallback | sp.js v8 (the wiring — the picker itself was already the app's) |
| 10 | A settings option for the sticky notes' text size (Small-Medium-Large) | The settings' three-rung segment; live through `#notebook[data-nb-sticky-size]`; persists on `users.sticky_font_size` | migration 0084 + notebook-settings v2 + qn.css v62 |
| 11 | "Too much low margin between sticky-note and read later — add safe padding on bottom" | 0.6rem above the hairline + 0.55rem safe padding below the rows | ld.css v6 |
| 12 | Read-later must accept google.com · http://google.com · https://google.com · www.google.com · http://www.google.com — "all kinds of url as long as they have a domain" | The scheme is prepended verbatim, client AND route side; the DOMAIN_SHAPE wall requires real labels (localhost/1.2 die); javascript:/data: still die; the URL rides byte-for-byte (the verbatim law held — the pinned test still passes) | ld.js v4 + linkdump.ts (`normalizeCaptureUrl`) |
| 13 | "A considerable delay to add it" | THE OPTIMISTIC CAPTURE: the row lands at the TOP the instant Enter is pressed; the server round-trip reconciles in place; a 400 rolls the row back + restores the input; offline rides the queue. The one-in-flight guard RETIRED (the instant-clear IS the double-Enter guard; a fast second link is the owner's WEB-5 freedom) | ld.js v4 |
| 14 | google.com and the link below it have the same text size — the heading must be larger, the link smaller | The domain is the row's heading (0.95rem/600); the URL one size down (0.72rem); the note its own quiet italic line (0.78rem) | ld.css v6 |

## The read-later note (the owner's sketch)

`[paste link] [optional note] [+]` — e.g. `[google.com] [best search engine] [+]`:

- **The capture row**: the note input rides the same grid (its own track; its own
  row on ≤640px). Enter in either field captures.
- **The row**: the note renders as its own quiet line under the URL + rides
  `data-ld-note` (the undo paths' carrier).
- **The wall**: trimmed, control-char-free, clamped at 500 (the transport tolerates
  600 — an over-long note slices, never hard-fails); `nullable().optional()` on the
  Zod schema (the client always sends the key — an honest null never dies).
- **The arms**: delete+undo, clear-all+undo, the offline queue, and the DESKTOP
  delta mirror (`link_dumps.note` joined the linkdump scope's field allow-list).

## The four engineering finds

1. **The stack-menu focus race.** `first?.focus()` fires the paper's blur while
   `document.activeElement` is STILL the body (the focus hasn't landed), so the
   menu closed the instant it opened. The paper's blur keys on `relatedTarget`
   (the menu button) + the focus defers a microtask.
2. **The settings' delegation leak.** `closest('[data-nb-font]')` climbed from ANY
   interior click to `#notebook` itself (the section carries the state attr) and
   swallowed the size handler — the font re-applied, the size never fired. Both
   handlers are `button[...]`-scoped now.
3. **The emoji vote.** An emoji-only text node (freed from styles by the owner's
   own #2 law) made `selectionFullyMarked` read a fully-highlighted selection as
   unhighlighted → the toggle re-wrapped → nested marks. Emoji-only nodes never
   vote on the highlight state.
4. **The honest null.** The client always sends `note: null` for note-less
   captures; the first Zod wall (`optional()` alone) hard-failed every note-less
   capture with a 400 → the optimistic row rolled back. `.nullable().optional()`.

## The CI chase

- **The fn-shape allowlist key** includes the LINE NUMBER: the widget's two new
  comment lines moved the `/archive` opener L121→L123 (body byte-identical) and
  the verify lane went red on 07110633. Re-pinned per the row's own recorded
  convention.
- **SP-T4's popup flake**: the real-popup assertion (the context page event) raced
  under shard load; re-pinned to a deterministic `window.open` spy (the call is
  the proof — the popup itself is the popup blocker's business).

## The verification battery

- vitest **1701/1701** (+8 new: the note round-trip + bare-domain shapes + the
  prefs wall both adapters + the fragment shapes)
- SP e2e **25/25** — the new SP-T7 (the eraser clears everything, item-precise),
  SP-T8 (per-line bidi measured by first-character rects — no DOM mutation: a
  prepended RLM would itself become the first strong character and flip the very
  direction being measured), SP-T9 (the full pack + the search narrows), SP-T10
  (the settings' live apply + reload persistence)
- LD e2e **16/16** — WEB-8a (the five owner shapes), WEB-8b (the optimistic
  timing, sub-1.5s), WEB-8c (the note through delete+undo + the size hierarchy)
- The FULL battery both shards **316 + 317** (the one flake fixed + re-verified)
- Gates: tsc · escape-lint 252 · css-bundles · cache-bust · i18n parity
  2013/2013 · bundle-size +0.3% · precache +5KB headroom (the Caveat woff2 never
  joins the install set — `/fonts/*.woff2` rides the runtime SWR cache)
- The dashboard screenshot baseline re-pinned: 1280×1883 → 1280×1938 (the note
  input row + the restored beat — exactly the designed growth)

## D1 (the §9 ritual)

Bookmarks (dev `00001d0b…`, prod `00003c33…` at schema 83) → 0084 applied on both
via `scripts/d1-migrate.mjs` → PRAGMA-verified: `link_dumps` 11 cols (note last),
`users.nb_font`/`sticky_font_size` live with every existing row on the defaults
(7 dev, 9 prod). Recorded in Changelogs.md §9.

## The desktop half — the honest split

The island re-pin LANDED ON ITS OWN BRANCH (`web8-island-repin` @ `86fadfd` in
hibana-desktop): pin 8f31cb88→91cb9a42 (FIVE web rounds behind — s08b→web8), the
?v= anchors re-recorded (quicknotes v56→62, notifications v12→13, app v235→237,
queue v3→5, i18n-en v128→134, i18n v182→188, the lazy i18n-fa injector v122→v126),
SIX new island files (scratchpaper.css v8, linkdump.css v6, scratchpaper.js v8,
linkdump.js v4, notebook-settings.js v2, fonts/Caveat-Regular.woff2 — 129→135),
the DT-1 twins (WEB_REF/WEB_VERSION/SYNC_REF) moved together, `sync --check OK`.

**Why not merged:** the desktop CI's m11 differential lane runs at SYNC_REF, and
at the new pin the web's `/api/notes?dashboard=1` fragment carries the WHOLE
notebook family — while the desktop's Go twin (`quicknotes_widget_render.go`) is
still the PRE-WEB-6 shape and the desktop's mirror has NO scratch_papers /
link_dumps tables and NO notebook prefs columns. The twin port + the mirror
extension are the branch's remaining work (the next desktop session's one
objective). The desktop's Go battery on the re-pin tree itself: vet + windows
build + 16 packages + race, all green.

## Carriers

sp.css v8 · sp.js v8 · qn.css v62 (27 pages — the @font-face lives on the
every-page sheet) · ld.css v6 · ld.js v4 · notebook-settings.js v2 · i18n-en v134 ·
i18n.js v188 (27p, lazy fa v126) · sw v500 (the v499 note preserved as PREVIOUS
verbatim) · the fresh prod dist manifest · package.json **v0.4.1.97** (WEB-7 rode
.96 by omission — this stamp covers both rounds' carriers).

credentials used, not stored.
