# WEB-9 — THE OWNER'S SECOND POLISH ROUND (the 13 items + the swap-death find)

> Session: 2026-12-29 · Repo: hibana-source @ 24b0ac88 (feature) → 174a4ac3 (v0.4.1.98 stamp) · sw hibana-v501 · Live: dev + prod verified with the QA account.

## The owner's list

| # | The ask | The resolution |
|---|---|---|
| 1 | Read-later fields on ONE line `[ x ] [ y ]`, more rounded | The ROOT-CAUSE fix: `.ld-note-input` gains its own `grid-column: 2` (`.ld-input`'s col-1 seat forced it onto a second row — a WEB-8 bug, not a mobile wrap); the phone override retired; both fields PILL-rounded (999px) |
| 2 | To-do item containers roomier/premium | `.dash-todo-task` padding 0.05rem → 0.5/0.65/0.45rem + var(--radius) + the 0.5rem list gap; the fixed 3-row window grew (`--dash-todo-row` 2.81 → 3.32rem) so the 3-rows-then-scroll contract holds |
| 3 | Settings modal: no vertical scroll, smaller things, better close | Seven `.nb-set-grp` groups in a TWO-COLUMN body (no scroll on desktop — 545px measured), smaller labels/segments/swatches/previews, the compact 2rem ringed close button (`nb-settings-close`; the 390px face keeps the 44px touch floor) |
| 4 | A more readable, heavier handwriting font | **KALAM BOLD** (OFL, 22KB latin woff2) replaces Caveat — real 700 strokes; paper 1.08rem, stickies 1.02em/700 |
| 5 | Always-show rich editor option; full-width = unstacked | `users.sp_toolbar` ('auto'\|'always', migration 0085) + the settings segment (On selection \| Always show) + the head's toggle writes the same pref; DOCKED = FLAT (15 one-per-command buttons; the stacks + separators hide) |
| 6 | Floating editor breathing room | The pill's padding 0.45rem 0.6rem + 0.3rem gaps; the stack menu + the link popover padding up; the link input 0.45rem 0.65rem |
| 7 | Link popover must show the existing hyperlink state | Selecting linked text opens it PRE-FILLED with the URL, the button says Update, Remove link unwraps; the link button wears aria-pressed inside a link (held while the popover's input owns the focus); a collapsed caret inside a link updates the href in place |
| 8 | Smaller emoji box, no horizontal scroll | 328→272px, cells 2.4→2rem, glyphs 1.05rem; the CATEGORY STRIP wraps (the horizontal scroll the owner saw); emoji-picker v5 joins the whiteboard |
| 9 | Jalali setting must drive the notebook's dates | hibana.calSys (the settings Calendar row / the calendar page switcher) now drives: the sticky stamps, the archive rows, the scratch paper's stamp, the to-do header, and the read-later rows' NEW date chip — via NEW nb-dates.js + i18n.js's fmtDayTime/fmtLongDay/fmtShortDay/fmtYMD over the lazily-injected shared jalali.js. "Tuesday 8 Dey 03:57" under an English UI; "سه‌شنبه ۸ دی" under FA |
| 10 | Floating editor no longer shows on selection | ROOT CAUSE FOUND + FIXED: the notebook's morph swap orphaned the toolbar's popover family (dead until reload). bind() re-homes the family on every bind; a mouseup belt backs selectionchange. Verified live: the family survives a real note-create swap |
| 11 | Warm paper-white color with blue lines | The fifth paper color 'paper' (#FBF8F0, 82% mix) + BLUE rules (rgb(96 137 196/0.34)) via `data-sp-color`; migration 0085 REBUILDS scratch_papers (the 0081 CHECK rejected the name — caught live) |
| 12 | Checkered squares smaller | The grid's vertical rails at HALF the text pitch (14px — the horizontal rails keep the 28px text calibration) |
| 13 | Sticky text top padding | The dash card 0.45→0.78rem block-start; the sticky/grid view +0.5rem block-start |

## The four finds

1. **The read-later grid-column collision** (D-W9-1) — a one-line CSS root cause behind a "layout" complaint.
2. **The swap death** (D-W9-5) — the toolbar family orphaned by every notebook morph; the owner's #10 was a REAL regression with a mechanism, not an engine quirk.
3. **The 0081 CHECK wall** (D-W9-6) — the live verification caught every 'paper' save 500'ing before any user could.
4. **The [data-date] latent bug** — shamsi users' absolute-date nodes silently stayed Gregorian on pages without the jalaali vendor; the shared-formatter refactor closes it.

## The battery

- vitest **1705/1705** (new: the paper-color wall round-trip both adapters, the toolbar segment + #notebook attrs + the PATCH wall, the ld date chip, the 7-group modal, the carrier ladder; the 11 ladder-pin suites moved with the carriers).
- Playwright: SP + LD + notebook + screenshots + a11y **55/55** — NEW SP-T11 (the docked FLAT toolbar: 15 buttons, no stacks, the head toggle writes the pref, the reload re-docks) + SP-T12 (the link EDIT state: prefill + Update + Remove + the pressed button); SP-T4's Apply selector re-scoped past the new Remove button; SP-T10's font pin moved to Kalam; the dashboard screenshot baseline re-pinned (1938→1968).
- All gates green: tsc, eslint 0, escape-lint 253 sinks, cache-bust (14 files + the injector literals — the jalali.js rung aligned to v2), css-bundles fresh, precache **2450/2453 KB**, i18n parity **2015/2015**, fn-shape, bundle baseline (+i18n.js's intentional +65% → baseline re-pinned with the reason), portability, import-boundaries.
- CI: green on 24b0ac88 AND on the 174a4ac3 version stamp.
- **The live sweep (dev + prod, the QA account):** every item measured in the browser — the one-line compose (603/446/35px on one row; 131/114/35 at 390px), the pill radius 999px, the jalali stamp "Tuesday 8 Dey 02:23", the to-do header "Tuesday, 8 Dey 1405", the modal geometry (7 groups, 2 cols, no scroll, 32px close), the Kalam 700 computed font, the paper's blue rule ink, the 272px picker with the wrapped strip, the dock (15 flat buttons), the swap survival, the link editor's prefill, the 'paper' save SAVED on prod.

## D1 + deploy

- The §9 bookmarks: dev `00001d1e-…` + prod `00003c5e-…` (both recorded in Changelogs.md).
- 0085 applied on BOTH (pm-app-dev + pm-app-prod) — the rebuilt scratch_papers CHECK (with 'paper') + users.sp_toolbar verified: 9 users on 'auto'.
- Deploys: dev 9536ba81 + prod 64c2e27b on sw **hibana-v501**; the zone cache purged.

## Desktop

The island re-pin rode the SAME branch (web8-island-repin @ 30fb713): pin 91cb9a42 → 174a4ac3, the ?v= anchors re-recorded, the FONT SWAP (Caveat→Kalam-Bold.woff2), nb-dates.js v1 NEW (135→136 files), the DT-1 twins (WEB_REF/WEB_VERSION/SYNC_REF) moved; `sync --check OK` + the Go battery green (vet + GOOS=windows build 29.3MB + go test 16 packages + race). The desktop's notebook rides ONLINE through the gateway, so the web round is live there now; the Go TWIN PORT (the notebook-fragment twin + the desktop mirror — now scoped to WEB-8 + WEB-9 combined) remains the branch's one objective (NEXT-SESSION-PROMPT.md re-scoped).

## Carriers

sp.js v9 · sp.css v9 · qn.css v63 · ld.css v7 · ld.js v5 · notebook-settings.js v3 · **nb-dates.js v1 (NEW)** · i18n.js v189 (the lazy i18n-fa v127 injector) · i18n-en v135 · i18n-fa v127 · emoji-picker.js v5 · misc.css v28 · dashboard-todo.css v29 · board-bundle.css v14 · projects-bundle.css v14 · sw hibana-v501 (the v500 note preserved as PREVIOUS) · migration 0085 · package v0.4.1.98.
