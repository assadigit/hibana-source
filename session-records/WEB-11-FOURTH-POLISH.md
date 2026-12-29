# WEB-11 — THE OWNER'S FOURTH POLISH ROUND (the 14-item list + the whiteboard retirement)

**Session:** 2026-12-29 · **Deploy:** sw `hibana-v503` (dev `34e5a8e2` + prod `c2c9592b`) · **Migration:** 0087 (both D1s, schema 87) · **Carriers:** scratchpaper.css v12 · scratchpaper.js v11 · quicknotes.css v65 · linkdump.css v9 + linkdump.js v6 · misc.css v29 · dashboard-todo.css v32 · notebook-settings.js v5 · emoji-picker.js v6 · app.js v238 · i18n-en v136 + i18n-fa v127 + i18n v190 · the bundles v16

## The owner's 14 (with the five screenshots: 1.png the underlined Farsi, 2.png the top-left emoji box, 3.png the wasted read-later width, 4.png the oversized edit modal, 66.png the to-do grey)

| # | The ask | The fix | Verified |
|---|---|---|---|
| 1 | "when writing in farsi, the numbered list must always be farsi numerical, currently latin" | `.scratch-paper ol[dir='rtl'] { list-style-type: persian }` — ۱. ۲. ۳.; the Latin list keeps `decimal`; WEB-10's derived dir attribute is the hook | live: through the REAL toolbar path, `dir=rtl` + computed `list-style-type: persian` |
| 2 | "the underline text style doesnt work with farsi appropriately, they collide with the dots of farsi letters" (1.png) | `text-underline-offset: 3px` → `0.3em` (≈4.8px) + a 1px hairline — the deeper EM-based drop clears every below-dot (ج چ خ ذ ر ز ژ); links + the h5 ride the same drop | live: computed offset 4.8px |
| 3 | "add an option (in notebook setting) to change scratch paper height… a smaller height available, plus large height which has more height" | `users.sp_height` (migration 0087): Small 4 rows \| Normal 6 \| Tall 10, through `#notebook[data-nb-sp-height]` → `--sp-lines`; the modal gains the segment | live: the segment renders + Tall applies 165px → 267px |
| 4 | "the emoji box must appear on the area of emoji icon, currently it opens on top left corner" (2.png) + "remove horizental scrolling, increase the width instead" | `openEmoji(anchor)` takes the CLICKED node (the docked face's button is a data-flat-cmd node; the old `.sp-tb-emoji` lookup resolved the hidden floating button's all-zero rect); the box 17rem → 18.5rem + `minmax(0,1fr)` tracks + `overflow-x: hidden` | live: anchored left=208 top=525 (was 0,0), w=296, grid `scrollWidth === clientWidth` |
| 5 | "show links to read later in grids, for example 6 link per row… there is too much white space… optional List (current) and grid/carousel view" | THE VIEW SEGMENT (List \| Grid \| Carousel) — a localStorage pref paints `data-ld-view`; grid = auto-fill ≈6 cards/row, carousel = a scroll-snap filmstrip; the fold is list-only | live: grid re-lays (`display: grid`), carousel (`scroll-snap-type: x mandatory`) |
| 6 | "the numbered list icon in the text editor is not properly rendered, give a very faint red hue to the clear selection button" | lucide's ListOrdered replaces the hand-drawn 1/2/3 glyph; the eraser carries `color-mix(danger 45%, text)` scoped `.sp-toolbar .sp-tb-clearfmt` (0,2,0 — the base `button.ghost` (0,1,1) ate the first cut: rgb(20,20,20) measured → re-scoped, live now reads the red mix) | live: `color(srgb 0.36 0.10 0.085)` |
| 7 | "fix the farsi translation: کاغذ یادداشت (scratch paper)" | the pair reads کاغذ یادداشت everywhere (the helpers' title/cleared/toolbar/toggle + the i18n client strings + the settings hint) | live: the FA paper title renders کاغذ یادداشت |
| 8 | "show a cool hyperlink icon next to url's for readlater" | the URL line carries the app's link glyph ahead of the address (server row + the client's optimistic makeRow) | live: the row's `.ld-url svg.icon` present |
| 9 | "changing sticky note colors has a considerable lag/delay — fix it" | OPTIMISTIC recolor: the card's `--note-color` paints from the DOT's own inline background (no duplicated palette) this instant; the PATCH rides behind, a failure restores + speaks | live: `#FFF59D → rgb(187, 247, 208)` in the same tick |
| 10 | "work on the modal of editing sticky paper, it's too big, it lacks proper heading" (4.png) | the editor's own `.dialog-note` register: 30rem (was the 46rem capture dialog), a real head (Edit note/Edit list + the note's own first line as the subtitle), a 7rem textarea floor | live: w=480px, the head + the subtitle render |
| 11 | "obsolete this page completely, since we have canvas: /whiteboard" | `whiteboard.html` + `whiteboard.js` DELETED; `/whiteboard[.html]` → 301 → the dashboard (WORKER_PAGE_ROUTES so the assets 404 never wins); the nav row, the palette quick action + the board deep link, the go-to shortcut, the precache entry + the page-title map follow; the palette's saved board elements open on /canvas.html | live: `/whiteboard.html` → 200 at `/dashboard` (the redirect chain) |
| 12 | "remove this button from quick notebook: Go to notebook (on heading)" | the head keeps the ⋯ settings button alone; the dashboard's list card opens the edit modal instead of hop-linking | live: "Go to notebook" absent |
| 13 | "for quick note setting page add a save button (i know it's realtime change but still)" | the modal's foot: Close \| Save — Save closes + toasts "Settings saved" (the acknowledgment; every change still applies live) | live: `[data-nb-save]` present + the click path works |
| 14 | "reduce the grey fill color of notebook containers" (66.png) | the to-do row's `--statcard-bg` mix 55% → 30% into the card (the second step down — WEB-10's 55% still read grey) | live: the served sheet carries the 30% mix |

## The three finds (the round's own law)

1. **A selector lookup is not an anchor.** `toolbar.querySelector('.sp-tb-emoji')` resolved the FLOATING face's button while the DOCKED face was showing — `display: none` measures an all-zero rect, and the viewport clamp parks the popover in the corner. The event's own node (passed by the caller) is the only truth for "open next to what was clicked".
2. **bind()-driven re-syncs must be IDEMPOTENT.** linkdump.js's bind() runs on every `#notebook` mutation (the MutationObserver); a naive `setAttribute`/`textContent` in the view/fold re-sync re-fired the observer → re-bind → write → forever, and the main thread pinned (the LD-6a e2e's Enter stopped answering mid-fold-seed). Every write now happens only when the value differs — the loop dies by construction. (The same law nb-dates.js already carries — D-W9-3 — restated where it bit.)
3. **A themed hue on a shared-button class must out-rank the base sheet.** `.sp-tb-clearfmt { color: … }` (0,1,0) lost to base.css's `button.ghost { color: var(--text) }` (0,1,1) — the live probe read the plain ink. Scoped under `.sp-toolbar` (0,2,0) the mix paints. And the cache-bust gate learned to skip DELETED files (a deleted asset has no cache entry to bust — the whiteboard retirement tripped it).

## The battery

- vitest **1708/1708** — the sp_height pref + PATCH wall (giant/null fall to 'm'), the height + Save-foot modal renders, the view-segment render, the retired-page tree/SW checks, the carrier re-pins (19 devboard.css carriers, 24 hib-init, 20 misc.css), the Go-to-notebook retirement pins.
- Playwright **SP 27/27 + LD 16/16** + the re-scoped arms (m42's G01 re-probed on the dashboard's compact cards; qn-archive's whiteboard arm became the redirect check; notebook.spec + m41-f18 deleted with the page).
- Gates: tsc, eslint, escape-lint 251 sinks, cache-bust (deletion-aware), css-bundles, dist-wiring, precache budget (+45KB headroom), i18n parity **2021/2021** — all green.
- Live (dev + prod, the QA account): **scripts/verify-web11-live.mjs — 27/27 on BOTH** (the carriers, the anchored emoji box with no horizontal scroll, the Farsi OL through the real toolbar path, the 4.8px underline drop, the height segment + the Tall apply, the grid/carousel re-lays, the link glyph, the compact editor with its head, the redirect, the gone Go-to-link, کاغذ یادداشت, the instant recolor, the 30% tint, the eraser's hue, zero console errors).

## D1 + deploy

- Bookmarks (Changelogs §9): dev `00001d43-00000000-00005150-8b94d9adc5318993659e82812078dfe8`, prod `00003cd4-00000000-00005150-ae53c98e2a6f0c76ba43a5fecf085212`.
- 0087 applied on both (additive: `users.sp_height TEXT NOT NULL DEFAULT 'm'`); `/api/health` → `"schema_version":"87"` on dev + prod.
- Deploys: dev `34e5a8e2`, prod `c2c9592b`, both on sw **hibana-v503** (the cascade-fix re-deploy rode both).

credentials used, not stored.
