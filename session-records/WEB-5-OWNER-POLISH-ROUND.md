# WEB-5 — The owner's 9-bug polish round (the pre-desktop iteration)

**Session:** 2026-12-27 (same day, after WEB-4) · **Branch:** `main` · **Commit:** `cbfaf505` · **Trigger:** the owner's own live review — 9 numbered defects with screenshots (1.png–4.png), the order to fix all of them, then their final verification before the desktop track.

The owner's framing: *"fix all of this, then I check, after my final verification, we will go to implement it for the desktop version, but I think we need few sessions worth of iterations and small fixes before we reach desktop."* This session is the first of those iterations — the web is functionally complete (WEB-4 closed it); this round is the UI/UX polish the owner's eye found.

---

## The 9 defects — root causes and fixes

### 1. The paper's edges: "too many borders" + remove the placeholder

**Root cause:** the textarea carried its OWN 1px border while sitting inside the notebook `.card` (which has its own border) with only 0.6rem side padding — two nested borders stacking near the card rim.
**Fix:** the textarea's border is GONE (`border: 0`) — the card is the one border; side padding grew to **1.25rem**; the placeholder text ("A scratch space for passing thoughts…") is **removed entirely** — the paper opens blank (`aria-label` still names it for screen readers; the CSS `::placeholder` rule dropped with it).

### 2. The ruled lines too visible + line height too much

**Fix:** the rules now draw in a **faint ink** — `color-mix(in srgb, var(--text) 9%, transparent)` (12% in dark) instead of the solid `var(--line)`; the pitch dropped **2rem → 1.75rem** (28px at the 1rem font — "slightly less space between heights"), with `line-height` re-locked to 1.75 so the pitch-identity law (`line-height === rule pitch`) survives.

### 3. The words don't land on the lines

**Root cause:** the calibration offset (`--sp-cal`) was derived for the OLD 2rem pitch; the tighter pitch moved every rule.
**Fix:** re-derived LIVE for 1.75rem — a one-off Playwright spec (the SP-1 measurement math verbatim, char-walk mirror, SIGNED baseline−rule offset) measured +11px at the first guess, yielding **cal 1.05rem**. The SP battery's SP-1a/1b/1c arms re-verified: every measured baseline (LTR, Persian RTL, 390px, dark, wrapped, scrolled) sits ≤0.5px from its rule. The one-off spec was deleted after use; the value lives in `SP_TOKENS` + the CSS twin (the lockstep law).

### 4. "Sticky notes" heading + consistent module treatment

**Fix:** the dashboard notebook now reads as three named modules — **Scratch paper → Sticky notes → Read later** — each with the same h3 grammar (`.scratch-title` / `.sticky-notes-title` / `.ld-title`: 0.95rem/600, the same block rhythm). The composer's visually-hidden "Quick note" label remains (a11y). Border consistency: the notebook card is the ONE border; the paper's nested border is gone (bug 1) — no module carries its own box now.

### 5. The horizontal scroll + the big ✕ + the name

**Fix:** `.ld-rows` gets `overflow-x: hidden` (a long URL clamps by ellipsis inside its row — the scrollbar can never appear); the per-row ✕ drops from the shared `.icon-btn` 2.75rem floor to a **2rem** true circle with a 0.85rem glyph; and the section is **renamed "Link dump" → "Read later"** («برای بعد») — title, subtitle, aria-labels, toasts, the restore chip, and the `ld.*` i18n keys (EN + FA).

### 6. The input "becomes much shorter" + the (+) squashed + the wording + the empty state

**Root cause (the serious one):** `.ld-compose` was a flex row that NEVER wraps, and the error `<p>` carried `flex-basis: 100%` — which only takes a full row when wrapping is enabled. Without it, the error shared the single line and SQUEEZED the input; the `+` button (sized by min-inline/min-block) deformed into an ellipse. Once squeezed, the state persisted (the owner's "even Clear all cannot fix it and it freezes like that").
**Fix (structural):** the compose row is a **CSS grid** — `grid-template-columns: minmax(0,1fr) auto`; the input is column 1, the `+` column 2 (an explicit square track — a true circle at every width), and the error `grid-column: 1 / -1` (its OWN full-width row). The compose row's geometry can no longer change, period. Pinned by LD-3's geometry asserts (input width > 150px, button ratio ≈ 1.0 through an error cycle).
**Wording:** "Only http(s) links are accepted" → **"Enter a valid web address (https://…)"** (FA: «یک نشانی وب معتبر وارد کن (https://…)»); the empty state drops one size (`.ld-empty` → `--fs-sm`).

### 7. The re-add block (the owner's explicit order)

**The order:** *"when I re-enter it… it didn't let me add it once again. while I must have the freedom to add even deleted and repeated urls if I feel like, there must not be limitation. (new link add: db add, with delete: db delete, new add: no problem)."*
**Root cause:** TWO guards — the client's localStorage last-URL block (an inline "Already in your link dump" + a refused POST) AND the server's 5-minute same-URL window (a 200 `deduped:true` answering the OLD row instead of inserting).
**Fix:** BOTH removed. The ONLY idempotency key left is the **client uuid** (key 1 — this is what makes Undo re-POSTs and offline queue replays land on the existing row instead of duplicating; SPEC §6.6/§6.7's identity law). A re-pasted or re-added URL — same URL twice, or after a delete — ALWAYS mints a new uuid and inserts a new row. The accidental double-Enter stays impossible client-side (the one-in-flight guard swallows Enters while a capture is pending — no storage, no window).
**Decision D-W5-1:** this owner order supersedes SPEC §6.3's "prevent duplicate submissions" row as written — the spec's intent (no ACCIDENTAL pair from a double-fire) is preserved by the in-flight guard; DELIBERATE duplicates are the owner's expressed product law. The spec row now reads: duplicates are prevented only as accidental double-fires; deliberate re-adds are a feature.

### 8. Sticky note content bold

**Fix:** `.notebook-dashboard .note-card-dash[data-kind='note'] .note-render` + the list card's items → `font-weight: 600` (the meta line stays small + brown). Scoped to the compact dashboard card; the whiteboard's full-card reader keeps its editor-honest weight.

### 9. The ⋯ settings button too big

**Fix:** `.scratch-settings` drops from the shared 2.75rem `.icon-btn` floor to **2rem** with explicit width/height (a true circle) + a 0.85rem glyph — optically quiet, still a comfortable tap.

---

## Proof (every fix verified)

| Battery | Result |
| --- | --- |
| `npm run verify` (the full vitest run) | **1681/1681** (12 tripwire pins re-keyed v494→v495; 2 dedupe arms rewritten as freedom arms; scratchpaper token/placeholder arms updated) |
| `s0nn-scratchpaper.spec.ts` (the SP battery — geometry measured) | **15/15** (SP-1a/1b/1c: baselines on rules at the new 28px pitch, LTR + FA + 390px + dark) |
| `s1ld-linkdump.spec.ts` (the LD battery) | **8/8** — LD-3 REWRITTEN: delete → re-add → deliberate duplicate all land; compose geometry stable (input width + true-circle asserts); zero console errors |
| `palette-quicknotes.spec.ts` | **8/8** (the sticky regression: bold + the new heading did not break the palette family) |
| `notebook.spec.ts` | **6/6** |
| `screenshots.spec.ts` | **4/4 ×2** (update + compare; ONLY the dashboard baseline re-pinned — the other three pages byte-identical, no unrelated drift) |
| cache-bust / bundle-size / precache gates | **all PASS** (7 modified carriers, injector literals verified) |

**Carriers:** `scratchpaper.css` v4 + `scratchpaper.js` v5 · `linkdump.css` v2 + `linkdump.js` v2 (dashboard + whiteboard) · `quicknotes.css` v57 (22 pages) · `i18n-en.js` v131 + `i18n.js` v185 (27 pages; v185 carries the lazy `i18n-fa.js?v=123` injector) · sw `hibana-v495`.

## Files changed (56)

`public/css/scratchpaper.css` (geometry rewrite) · `public/css/linkdump.css` (grid rewrite) · `public/css/quicknotes.css` (heading + bold) · `public/js/linkdump.js` (guard removed, wording) · `public/js/i18n-en.js` + `i18n-fa.js` + `i18n.js` (the ld.* keys + rename) · `src/routes/scratchpaper-helpers.ts` (SP_TOKENS 1.75/1.05, no placeholder) · `src/routes/quicknotes-helpers.ts` (the Sticky notes h3, the Read later strings, no placeholder pair) · `src/routes/linkdump.ts` (the window removed) · `src/tests/` ×12 (pins re-keyed/rewritten) · `e2e/s0nn-scratchpaper.spec.ts` (pitch pins 30→26) · `e2e/s1ld-linkdump.spec.ts` (LD-3 rewritten) · the dashboard baseline PNG · 27 HTML pages ×(carrier bumps) · `public/sw.js` (v495 + the history entry).

## Decisions recorded

- **D-W5-1 the freedom law** (bug 7): deliberate duplicate/re-add captures are a FEATURE (the owner's order); the only duplicate protection is the in-flight Enter swallow; the uuid idempotency key stays for Undo/offline replay. Supersedes SPEC §6.3's duplicate row as written; the spec's accidental-double intent is preserved.
- **D-W5-2 the compose row is a grid, permanently**: form errors must never share a line with inputs — the layout law for every future inline form on this surface.
- **D-W5-3 the calibration is a derived token, re-derived on every pitch change** (the one-off derive-cal spec pattern; the value never hand-guessed).

## Known state / what's next

- The owner's final verification pass on live (this push deploys through CI/CD on green) — then more iterations if their eye finds more, per their own framing ("few sessions worth of iterations and small fixes before we reach desktop").
- The desktop mirror (DESKTOP-1) inherits ALL of this round's changes through the island refresh — the handoff checklist in WEB-4 §5 still applies, now with the WEB-5 carriers (scratchpaper.css v4/js v5, linkdump.css v2/js v2, quicknotes.css v57) and the renamed section.
- The screenshots the owner attached (1–4.png) could not be opened in this session (no image input) — each fix was driven by the written description and verified against the live DOM geometry instead.

## Addendum (same session): the CI catch — the a11y ring round (eb257df2)

The 9-bug push (cbfaf505) went RED on CI's e2e(1) shard: the dashboard's a11y audit caught the round itself — the two buttons the owner ordered shrunk (the ⋯ settings toggle, bug 9; the Read-later per-row ✕, bug 5; both 2.75rem→2rem) grew the sub-40px VISUAL count past the baseline 52 (the audit counts visual boxes, and `.icon-btn`'s 44px size was its only hit target). The S59b guard held the deploy; the records push (8ffd20b3) later deployed, and the ring fix (eb257df2) went green + deployed — the live chain ended clean.

The fix followed the audit's OWN doctrine (the ringed family): both buttons carry the exact `.dash-todo-style` recipe verbatim — a 2rem visual circle + the `::after` -0.35rem hit ring (≈42px effective): visually identical to what the owner approved, physically a real target. The baseline bumped 52→54 with both members documented in the spec's own comment genealogy. Proof: a11y 2/2 (dashboard touch 53/54), SP 15/15 + LD 8/8 + screenshots 4/4 re-verified, the twelve tripwire families 233/233, all 4 gates. Carriers: scratchpaper.css v5 + linkdump.css v3 + sw hibana-v496.

## Addendum 2 (same session): the LIVE verification (eb257df2 on hibana.ir)

All 9 fixes confirmed on production as the QA account: the three named modules render (Scratch paper / Sticky notes / **Read later**); no placeholder; the ⋯ at 32px; 28px pitch, 20px side padding, **0px border** on the paper; the faint rule ink; the re-add freedom (delete → re-add → deliberate duplicate: 2 rows land, no block, no error); the error path keeps the compose row intact (input 1036px, the + a perfect 36×36 circle) with the new wording; the sticky content at weight 600. The QA account's data was reset (0 rows, 0 notes, empty paper) for the owner's own verification pass.
