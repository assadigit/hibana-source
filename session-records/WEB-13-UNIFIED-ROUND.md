# WEB-13 — THE OWNER'S UNIFIED ROUND (the fonts' cull · the size ladder · the paper's bounds · the dashboard settings)

**Session:** 2026-12-30 · **Head:** `de1fea2f` + the version tail (v0.4.1.102) · **Migration:** 0089 (sp_font_size + dash_show_vault + nb_order + the ladder 's'→'m' normalization + the cull UPDATEs + the stale dash_order self-heal) · **Carriers:** quicknotes.css v67 · scratchpaper.css v14 · dashboard.css v56 · layout.css v72 · app.js v240 · canvas.js v37 · notebook-settings.js v7 · scratchpaper.js v12 · settings-page.js v27 · i18n-en v139 + i18n-fa v130 · sw `hibana-v506` · 13 culled files out of /fonts/

The spec: the thirteen-item table (the owner's 2026-12-30 order, "I want this changes in both… they must be identically done"). The desktop twin rides the desktop repo's half.

## The thirteen (as landed)

| # | The ask | The fix | Verified |
|---|---|---|---|
| 1 | "Scratch paper needs font sizing (only sticky has it)" | `users.sp_font_size` (0089, default 'm') + `#notebook[data-nb-paper-size]` — scratchpaper.css scales the WHOLE geometric system by ONE `--sp-fs-scale` factor (font + rule pitch + first-base + calibration × m=1 / l=1.18 / xl=1.38 / xxl=1.6), so the text stays ON the rules at every rung; the window keeps its ROW count (a taller font = a taller window = fewer words fit); the modal gains the "Scratch paper text size" group (the ELEVENTH); the headings scale with the ladder | e2e SP-T10: the xxl rung grows the paper's font live + the pitch follows (fontSize × lineHeight > 33px) + persists server-side |
| 2 | "Re-scale the size ladder: Medium=new small, Large=regular, XL=Large, XXL — BOTH paper + sticky" | `sticky_font_size` becomes **m \| l \| xl \| xxl** ('s' RETIRES; 0089 maps stored 's'→'m'; the PATCH wall dies on 's' at 400); the attr arms re-map (l=1.18em, xl=1.38em NEW, xxl=1.6em; the list rows 1.12/1.3/1.48em); the whiteboard's radios become ns-m/ns-l/ns-xl/ns-xxl (every existing visual size keeps its rung — old s→m, m→l, l→xl — card widths 10.5/13/16/19rem, body 1.05/1.2/1.4/1.6rem; the stored localStorage value maps on read) | unit: the wall arms + the four rungs render; e2e SP-T10; the carriers' CSS pinned |
| 3 | "Cull fonts: the 5 legacy Latin + Handwriting + Digi Ein-ghaf" | `NB_FONT_SLUGS` DIES — the attr-presence law's fallback dies with it ('' composes 'default' DIRECTLY; the 'handwriting'→'kalam' normalization dies); the pack dicts lose `pen-script` + `digi-ein-ghaf`; the PATCH vocabularies shrink (a culled slug → 400); the @font-face registry + 13 files leave /fonts/ (8 woff2 + 5 OFL); the canvas menu loses the two + a stored culled `fontMode` falls back to bebas; 0089 rewrites the stored rows (`nb_font_latin`/`nb_font_fa` → '', `nb_font` → 'default' — the spec's literal `= NULL` would trip the NOT NULL constraints, recorded) | unit: the cull wall + the registry + the file absences pinned; e2e SP-T10 (the lists render flat, no culled labels) |
| 4 | THE FONT HEARTATTACK (desktop-only) | the desktop repo's half (M4) — diagnosed against the desktop's asset lane | desktop half |
| 5 | "The compose field must NOT take the chosen font" (333.png) | `.note-compose-text` LEAVES the composed-stack selector list (quicknotes.css) — the chosen face renders ONLY on the paper (the cards + the dashboard list links); the placeholder rules stand | e2e SP-T10: with a face chosen the composer's computed family never contains it |
| 6 | "The scratch paper must have a limited text — no scroll, the max area is the max text" | THE AREA GATE (scratchpaper.js): a `beforeinput` probe mirrors the caret into a hidden clone (same class + attrs + exact width), applies the candidate edit, measures `scrollHeight` vs the fixed window — a non-fitting edit is PREVENTED (typing STOPS at the edge); paste + drop TRIM to the longest fitting prefix (whole lines, then binary-searched chars); the quiet full hint (EN "The page is full" / FA «صفحه پر شد») shows exactly when full; deletion always works; `overflow: hidden` is the belt; a huge stored row serves CLIPPED (the LWW record is never trimmed client-side). **The measured find:** the engine's trailing-space law (a space landing at a text-node/element end becomes `&nbsp;`, which does NOT collapse at a wrap) — the probe mirrors it or under-wraps by a word and lets one line slip | e2e SP-T22 (the typing gate on the REAL keyboard path: fills to the edge, refuses the next glyph, hint on, zero overflow, backspaces land, hint clears) + SP-T23 (the paste trims: len < payload, overflow ≤ 1) |
| 7 | "Kill the optgroup headings — bare names" | The modal's two dropdowns render ONE flat list each; the canvas menu flattens the same way; the FA "Persian handwriting" heading dies with the Latin pair | unit + e2e SP-T10 (`optgroup` count 0) |
| 8 | "Paper border: thinner, slightly stronger color" | 2px → **1px** + the dedicated `--sp-line: #a3a3a3` (~16% deeper than `--line-strong` #BFBFBF); the dark theme keeps its own border-color | unit: the CSS pinned |
| 9 | "Projects tasks bottom breathing — borders need breathing space" (56565656.png) | `.dash-pt-panel > .dash-ov` (the Tasks body — the panel's LAST block) gains `padding-block-end: clamp(0.85rem, 2.5vw, 1.25rem)` (the family's own rhythm token); the standing rule recorded in the sheet comment: every bordered surface ships with breathing room inside its border | unit: the CSS pinned; the visual verified on the local render |
| 10 | The update modal (desktop-only) | the desktop repo's half (M4) | desktop half |
| 11 | "Sticky notes: drag to reorder on the dashboard" | The dashboard's wrapping row joins the whiteboard's drag grammar: app.js arms `.dash-note-row .note-card` draggable (the hover cluster — move menu/pencil/dots/✕ — never starts a drag), the drop ships the full order to the existing `/api/notes/reorder`, the widget re-GETs; the CSS gains the grab cursor + the dimmed dragging state | the unit family + the reorder route's ownership walls (existing) + the drag grammar's shared path with the whiteboard |
| 12 | "Dashboard settings tab: EVERY module + submodule, toggle + drag-order" | The Settings page gains the **Dashboard tab** (`data-settings-tab="dashboard"` → `#settings-dashboard`, the renamed View-options section): the FOUR flow sections (drag + arrows + toggle) — **the forced todo-before-projects splice RETIRES** with ONE guard (the 0022 stale default 'header,projects,notebook,activity' predates the To-Do section and is treated as unset; 0089 self-heals the rows; custom orders render verbatim); the chrome rows toggle without drag (the header — **the drift fix: `dash_show_header` gates the page h1 again, dead since S181** — the vault banner [NEW `dash_show_vault`, 0089, the render keys off it instead of vaultCount-only], the check-in strip); the notebook's three children (scratch/sticky/read-later) as indented rows with their OWN nested drag list (`users.nb_order`, 0089 — the render composes them in the child order; one truth, two doors with the ⋯ modal) | unit: the PATCH round-trip both adapters (the new columns + the walls) + the child-order composition + the render gates; e2e: the settings page's Alpine components hard-load green |
| 13 | "The paper editor's left/right padding" (floating.png) | `padding-inline` 1.5rem → **2rem** on its own `--sp-side-air` token; the grid + dots rails key off the token so the vertical lines stay glued to the text's edge | unit: the CSS pinned |

## The honest amendments (the spec vs the build)

- **The three owner screenshots never existed in either repo** (the spec session's intent to commit them under `docs/assets/web13-owner-shots/` never landed; they did not re-arrive in this session). Items 5/8/9/13 were grounded in the owner's written words + the source; the values are measured against the local render. The owner should eyeball the four surfaces on the live deploy.
- **The spec's `= NULL` cull UPDATEs would violate the NOT NULL constraints** (0084/0088 shipped the columns NOT NULL) — 0089 writes the column defaults instead ('' composes 'default' directly under the new law; the effect is identical).
- **`dash_show_header` was a dead toggle** (nothing consumed it since S181 made the h1 unconditional) — re-wired to gate the page h1 so the Dashboard tab's row is honest.
- **The 0022 stale dash_order default** ('header,projects,notebook,activity' — no 'todo') would have pushed To-Do LAST for every fresh account once the splice retired; the render treats it as unset + 0089 self-heals the rows.

## The battery (the local ladder, all green)

1716/1716 vitest (TZ=UTC — the sandbox runs HKT) · eslint 0 · the prod build · portability · fn-shape (the two WEB-13 overages fixed by extraction, no allowlist rows) · import-boundaries · css-bundles fresh · cache-bust · i18n parity 2025/2025 · e2e on the local Node server: the scratchpaper family **29/29** (SP-T10 rewritten for the cull + the ladders; SP-T22 + SP-T23 NEW), the notebook family 42/42, sparks/canvas/fa-locale/todo 22/22, the dashboard surfaces 35/35, alpine hard-load green (the pin moved with the section rename).

## The finds

1. **CDP `execCommand` bypasses `beforeinput`** — a devtools-context `insertText` fires only `input`, so the area gate cannot see it (and `preventDefault` could not stop it). Every USER path (keystrokes, paste, drop) rides the real pipeline — the e2e therefore types through `page.keyboard`. The paste/drop handlers carry their own probe + trim so their inner `execCommand` is pre-verified.
2. **The engine's trailing-space law** (nbsp at text ends) — the probe must mirror it or under-wrap by one word; found by the per-line overflow trace (24px = exactly one pitch).
3. **The stale-CSV default class** — a column default that predates a vocabulary member becomes a silent reorder bug the moment the compensating splice retires; the unset-guard + the self-heal UPDATE is the honest pair.

credentials used, not stored

## The round's tail (the follow-up commits — the heartattack + the catches)

- **`d89c4293` — the join fix.** The notebook child-order template's
  leading newline doubled the join separator; the composed fragment
  bytes now match the pre-round output exactly at the default order (the
  desktop's m11 differential is byte-exact — its first run caught it).
- **`cd8bfb00` — THE FONT HEARTATTACK'S ISLAND HALF (item 4).** The
  modal's font flip never kicked the chosen face's lazy load; the kick
  now starts the woff2 at the click (the family read from the option's
  own inline style — never a third dict) with a BOTH-SCRIPTS sample
  ('Ag' + 'ی' — the default 'BESbswy' sample loads NOTHING for an
  FA-gated face; the canvas menu's kick had the same silent no-op, fixed
  in lockstep). Carriers: notebook-settings v8 + canvas v38 + sw v507.
  The desktop half (the wails asset lane's missing font cache stamp —
  the burst pressure feeding the documented WebView2 hang) landed
  desktop-side as the Lane A belt; the full diagnosis + the fix in the
  desktop's RECON §96.
- **`791c2f99` — the e2e net catches up.** S08-4 waited on
  `#settings-views` (the round renamed it `#settings-dashboard`) and the
  dashboard visual baseline regenerated (the round changed the page's
  own look). THE DEPLOY LESSON: CD fires only on a GREEN CI
  (workflow_run) — the e2e drift had silently parked BOTH deploys on the
  WEB-12 build (sw v505) since the first WEB-13 push; the fixes unblock
  the chain.
- **THE D1 STORY.** 0089 applied to DEV through the workflow (the
  migration itself landed cleanly; the run's integrity gate FAILED on
  its own blind spot — a `SELECT *`-digest cannot express an additive
  ALTER: every users-column migration since 0080 would trip it; the
  workflow's only-ever green run was the table-creating 0057). The
  offline column-level proof (pre/post SQL dumps): the pre-existing
  users bytes IDENTICAL, the new columns exactly the migration's
  defaults ('m', 1, ''), every other table byte-identical, one
  registration row — PROVEN SAFE both sides. PROD applied with the full
  ritual (the bookmark `00003cfd-…`, the pre/post dumps + digests, the
  same proof over its 9 rows) BEFORE the code deploy — the correct
  order, so prod was never broken.

credentials used, not stored
