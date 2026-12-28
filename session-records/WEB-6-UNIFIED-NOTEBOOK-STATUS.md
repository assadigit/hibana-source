
---

## Addendum — the close-out session (2026-12-28, later)

**CI: GREEN and DEPLOYED.** The chase took three commits, each a documented trap:
- `16e87408`: FN-ALLOWLIST pin L115→L121 + the fabric.min.js trap AGAIN (local DEV build
  shipped the unminified shim; the canonical-HTML gate caught it).
- `13b2e4da`: precache budget 2445→2453 KB (+8 KB = the round's real footprint: the new
  settings controller + the scratchpaper rework + i18n). **CI green → CD deployed DEV +
  PROD + zone purged.**
- `f49a68bd` → `5308bde5`: the gap fix (below) bumped quicknotes.css v59; the dist-wiring
  gate caught the stale per-page bundles; regenerated → **CI green → CD deployed.**
- `d21c515d` (+`3ea07e9a` chore): the first specificity attempt — deployed, still lost.
  The diagnostic found why: the composer ALSO matched `.card h3 + .row` (0,2,1) — a TIE
  won by the later-loading notifications sheet.
- `d1078d2c`: **the real fix** — notifications.css's card rhythm exempts the composer
  (`:not(.note-compose)`, both matching selectors). notifications v13 (20 pages) +
  sw v498. The visual gate then caught the (correct) 12px-shorter dashboard →
  `9cda169a` regenerated the snapshot baseline. **CI green → CD deployed DEV+PROD.**
- **FINAL: the live sweep passes 41/41** (`node scripts/verify-web6-live.mjs`) — every
  WEB-6 ask verified against hibana.ir, sticky gap 23px→11px, zero console errors.
  Migration 0083 live on both D1s (schema 83). **The WEB-6 round is COMPLETE.**

**Migration 0083: APPLIED to both live D1s** (the WEB-3 ritual): bookmarks dev
`00001cdf-…` / prod `00003bb7-…` → the runner → **both /api/health answer schema 83**.

**The live verification: 40/41 → the last gap explained and fixed.** The sweep
(`scripts/verify-web6-live.mjs`, kept in the repo) checks 41 things against prod with
the QA account. The one failure — the sticky h3→field gap at 23px — had TWO stacked
causes: the composer's stale 0.4rem margin (fixed v59) and the real winner,
notifications.css's `.card h3 + form { margin-block-start: 0.75rem }` (loads after
quicknotes.css → equal specificity loses). Fixed with the higher-specificity
`.notebook-dashboard form.note-compose` (v60, `d21c515d`). Once its CI lands + CD
deploys, re-run `node scripts/verify-web6-live.mjs` — expect 41/41.

**Everything else live-verified:** all 39 other checks passed on the first sweep — the
paper's new look, dark-mode ruling (the fixed ink token), the three patterns, the whole
unified modal (toggles + palettes + patterns, instant hide/unhide, prefs persisting on
the account), the retired eye, the see-more fold, the eraser icons, and the floating
toolbar (bold + highlight confirmed live), zero console errors.

**Desktop port: NOT started** (the owner's explicit sequencing — web first). It is the
next session's first task.
