# WEB-10 — THE OWNER'S THIRD POLISH ROUND (the 16-item list + the four measured finds)

**Session:** 2026-12-29 · **Deploy:** sw `hibana-v502` (dev `8e07b3a5` + prod `135cca79`) · **Migration:** 0086 (both D1s, schema 86) · **Carriers:** quicknotes.css v64 · scratchpaper.css v10 · linkdump.css v8 · dashboard-todo.css v30 · scratchpaper.js v10 · notebook-settings.js v4 · the bundles v15

## The owner's 16 (with the six screenshots: 1.png the modal, 2.png the numbered list, 3.png the floating pill, 4.png the rectangle grid, 111111111.png the draft row, 6.png the to-do wrapper)

| # | The ask | The fix | Verified |
|---|---|---|---|
| 1 | the modal's dead white space between the two color pickers + smaller pickers | the two COLOR groups pair on ONE row; `align-items: start` (no stretch dead-band); 1.45rem swatches; the column gap 1.2→0.8rem | live: 8 groups, no scroll, the pickers on one row |
| 2 | the sticky text is brown — "almost black, but not full black" | ink `#4D440A` → `#2F2B21` (12.6:1 on the yellow); the meta `#6B5B10` → `#554F2E` (7.4:1); the hover re-pin + focus rings follow | local: computed `rgb(47, 43, 33)`; VLM: "nearly black, not brown" |
| 3 | a more weighted border around the paper's text area | `border: 2px solid var(--line-strong)` (was 1px --line) | live: computed `2px` |
| 4 | the line spacing is gigantic — slightly reduce | the rule pitch 1.75 → **1.6rem** (25.6px), the cal re-derived LIVE to 1.15rem (the ink rides 1.4px under the measured baseline) | live: pitch 25.6px, deviation −1.4px (e2e ≤2.5) |
| 5 | a NEW setting: content bold or regular (scratch + sticky) | `users.nb_weight` (migration 0086): 'regular' (the 400 base) \| 'bold' (600 on the paper + the sticky bodies + the composer; list rows 700); the segment rides `#notebook[data-nb-weight]` | live: 400→600 on click; PATCH round-trip both adapters |
| 6 | "the bold/unbold option doesnt work (Everything is bold)" | the forced-700 handwriting base RETIRES — Kalam Regular joins, base 400, `<b>` climbs to 700 (measured: `<b>` computes 700 in handwriting mode) | e2e SP-T10 + the local probe |
| 7 | a highlight moved the text "almost one line down" | `wrapSelectionMark` REWRITTEN: splitText per intersecting text slice (extractContents ripped partial divs into the mark — 2 divs → 4 measured); the mark carries ZERO padding (the old 0.1em re-wrapped a full line: 1→3 rects) | local: tops identical before/after (492.9/518.5), markWrapsDiv: false |
| 8 | the numbered list's numbers RIGHT while words LEFT + items off the lines | `.scratch-paper li { margin: 0 }` (layout.css `.card li` 8px gap measured) + the sanitizer WRITES a derived `dir` on every UL/OL (first strong char; spoofed dirs die) + `normalizeLists()` on the live DOM; `unicode-bidi: plaintext` joins the ol | real-path probe: `dir="ltr"`, padL 25.6px, text INSIDE the box, markers LEFT; li tops at exactly the 25.6 pitch; VLM: "numbers on the left, items on the lines" |
| 9 | the heading items must run big→small ("randomly positions") | the ladder widens: 0.8/1.45/1.2/1/0.85rem (measured 12.8/23.2/19.2/16/13.6px — the old h5 ≡ body 13.6px read random) | local probe |
| 10 | a mixed Farsi+Latin paper: "unable to highlight latin" | the same splitText rewrite (bidi-safe, no extraction) + the TreeWalker roots at the text node's PARENT when the common ancestor IS the text node (the probe's find — a walker rooted at a text node walks nothing) | local: `marks: ["this is english"]`; live: latinMarked true |
| 11 | the floating editor needs padding, specially left + right | `.sp-toolbar` padding `0.5rem 0.85rem` + gap 0.35rem (was 0.45/0.6) | CSS live |
| 12 | "pick another… 5 free fonts, readable and popular… give option to user to choose" | the SIX-CHIP PICKER: Default + **Kalam** (400+700) + **Patrick Hand** + **Indie Flower** + **Gloria Hallelujah** + **Shadows Into Light** (all SIL OFL 1.1, licenses in /fonts/, latin woff2 16-24KB, unicode-range lazy); each chip previews its own face; `nb_font` widens to slugs, legacy 'handwriting' → 'kalam' server-side | live: all six chips render + swap live (Patrick Hand → restore); all five woff2 200 on prod |
| 13 | the checkered cells "must be perfect squares" | both rail periods at the FULL pitch (the WEB-9 half-pitch verticals drew 28×14 rectangles) | pixel-measured: 41 vertical + 7 horizontal rails, both ≈25.6px periods → SQUARES |
| 14 | the read-later inputs: borders only, no fill | `background: transparent` (light + dark) | live: `rgba(0, 0, 0, 0)` |
| 15 | list items bold by default + small/normal/large in settings + the checkbox ≈ the ✕ | `.note-items/.note-draft` spans at 600 (700 under Bold weight); the sticky-size rungs reach the list rows; the toggle + draft-check icons at 1.45rem (the drawn square ~15px vs the ✕ ~14px visible) | local: weight 600, checkIconH 23 vs xBtnH 28; VLM: "bold, roughly similar in size" |
| 16 | the to-do row's grey tint "very slightly" reduced | `--statcard-bg` cut 55% into the card (`color-mix`) | CSS live on both themes |

## The four finds (the round's own law)

1. **`.card li` reaches into the paper** — a dashboard-wide list rule broke the ruled grid 8px per item; the paper's own `li { margin: 0 }` is the load-bearing reset (and the checklist's pitch is the rule itself).
2. **CSS cannot re-derive a list's box direction** — `unicode-bidi: plaintext` re-resolves INLINE content only; markers + inline-start padding follow the COMPUTED `direction`, so only a derived `dir` attribute fixes the side. The sanitizer writes it as its own literal (the wall's third derived-attribute family after href/target/rel/title and the two class literals).
3. **`Range.extractContents` is not bidi-safe on the paper** — block-fragment extraction re-flowed everything below; silent catch paths can swallow a whole feature. The splitText walk is the in-place, direction-agnostic alternative.
4. **The forced weight killed the toggle** — a font-mode CSS `font-weight: 700` left `execCommand('bold')` nowhere to climb; base weights belong to the user (the nb_weight setting), not the font mode.

## The battery

- vitest **1707/1707** — the sanitizer's derived-dir wall (fa/neutral/spoof cases), the picker + weight segments, the legacy 'handwriting'→'kalam' normalization, the PATCH walls (`nb_weight: 'heavy'` dies), the 8-group modal, the carrier ladder ×11 suites moved.
- Playwright **SP 27/27 + LD/notebook 22/22** — SP-T3's wall pins re-shaped (`<ul dir="ltr">`), SP-T1/T5/T6's list round-trips carry the dir, SP-1a/1b re-pitched (25.6px, cal re-fit), SP-T10 re-scoped to the five-face picker + the 400 base + live face swaps.
- Gates: tsc, escape-lint 253 sinks, cache-bust, css-bundles, i18n parity 2015/2015 — all green.
- Live (prod, the QA account): schema 86, the carriers, the pitch/border/cal, the transparent inputs, the 8-group no-scroll modal, the weight + face live applies, the latin highlight, the ol dir — all measured in the browser.

## D1 + deploy

- Bookmarks (Changelogs §9): dev `00001d26-00000000-00005150-55aaf6f931c9f8a5dffd90edbc7dc8ed`, prod `00003c6b-00000000-00005150-1952ddae92f059c471e5815b5f4c6468`.
- 0086 applied on both (additive: `users.nb_weight TEXT NOT NULL DEFAULT 'regular'`); `/api/health` → `"schema_version":"86"` on dev + prod.
- Deploys: dev `8e07b3a5`, prod `135cca79`, both on sw **hibana-v502**.

credentials used, not stored.
