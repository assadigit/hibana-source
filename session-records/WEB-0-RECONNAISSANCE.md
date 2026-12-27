# WEB-0 — Repository reconnaissance and implementation plan

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Session date: 2026-12-27. Repo: `assadigit/hibana-source`, branch `main`, head `a640d736`
(v0.4.1.96, working tree clean). This record was produced by the WEB-1 session agent: the
spec pack (`Hibana-Quick-Notebook-Expansion-Spec-and-Instructions.zip`) arrived at the repo
root **unextracted** and `session-records/` did not exist — the dedicated WEB-0 session
never ran. Per the pack's `prompts/00-START-HERE.md` the recon is mandatory before any
feature coding, so it was executed here (compressed) before WEB-1 work began. Every claim
below was verified against the live tree this session; nothing is copied from stale docs.

## 1. Architecture findings (file-level)

| Concern | Where (verified) | Shape |
| --- | --- | --- |
| Dashboard notebook widget | `src/routes/quicknotes-helpers.ts:437` `notebookHtml()` | Server-rendered HTML string; `dashboard` flag selects the compact variant; rides htmx `hx-*` attrs (`hx-target="#notebook"`, `hx-swap="morph"`) |
| Dashboard injection | `src/routes/dashboard.ts:748` (`sections.notebook`) → `ALL = ['todo','projects','notebook','activity']` + `user.dash_order` | Scratch Paper must ride the existing `#notebook` fragment, NOT a new `ALL` member (dash_order/ALL arrays are pinned by tests; do not touch) |
| Palette (source of truth) | `src/routes/quicknotes-helpers.ts:33-40` `NOTE_COLORS` + `NOTE_COLOR_HEX` | yellow `#FFF59D`, green `#BBF7D0`, pink `#FBCFE8`, blue `#BFDBFE`; stored by NAME; FA labels زرد/سبز/صورتی/آبی exist at `quicknotes-helpers.ts:318` |
| Toast/Undo API | `public/js/app.js:253` `toast(msg, kind, ms, actions)`; global `window.hibana.toast` | Sticky-delete pattern: `toast(msg,'info',6000,[{label:'Undo',onClick:fn}])` |
| Focus trap | `public/js/app.js:350` `focusTrap(overlay, opts)` → `release()`; exported on `window.hibana` | Tab wrap + opener focus restore; Escape handled by the caller |
| Save-status vocabulary | `public/js/queue.js:17-24` states `idle/saving/saved/auth`; i18n keys `queue.saving` / `queue.saved` (`i18n-en.js:944-945`, `i18n-fa.js:938-939`) | Scratch Paper should REUSE the same words for its local save status (WEB-1 is localStorage-only; no queue ops) |
| Server i18n | `src/lib/i18n.ts` `trL(lang, en, fa)` | EN string is the key; add EN+FA pairs at every call site |
| Client i18n | `public/js/i18n-en.js` + `i18n-fa.js` (`window.__hibanaDictEN/FA`), `window.hibanaI18n.t(key)` | `scripts/check-i18n-parity.mjs` is a CI gate — keys must exist in BOTH dictionaries |
| Font stack | `public/css/variables.css:354-357` `--font-sans: 'General Sans','VazirFA','Vazir',…` | The required text font; NO handwriting font (BebasNotes exists for canvas only) |
| RTL discipline | `rtl.css` loads LAST; logical properties everywhere; `dir=auto` on note content | Scratch paper markup must use logical properties + `dir="auto"` |
| Theme | `html[data-theme='light'|'claude-dark']` (boot.js sets before paint) + `prefers-color-scheme` mirrors | Dark-mode rules go in the feature CSS with both selectors |
| Cache-bust | `scripts/check-cache-bust.mjs` gate; current numbers: quicknotes.css **v56**, app.js **v235**, i18n-en.js **v128**, i18n.js **v182**, sw.js `VERSION = 'hibana-v489'` (header comment line 40; verified — trust these, not older doc lines) | ANY touched CSS/JS needs `?v=` bump on EVERY referencing HTML page + sw.js `VERSION` + SHELL note |
| E2E contract | `playwright.config.ts` boots `node --import tsx src/server.ts` on PORT 3017, `DB_PATH=/tmp/hibana-e2e.db`, `HIBANA_SHOTS_DIR` set; `e2e/fixtures/e2e-db.ts` | Seed-user pattern = `test.beforeAll` direct SQLite insert with PBKDF2 hash (see `e2e/notebook.spec.ts`) |
| Pinned regression families | `src/tests/quicknotes.test.ts`, `src/tests/dashboard.test.ts`; e2e `notebook.spec.ts`, `qn-archive.spec.ts`, `palette-quicknotes.spec.ts`, `s115-sticky-headbar.spec.ts` (+ `a11y.spec.ts`, `s247-a11y.spec.ts`) | ×2 consecutive green per the repo law |

## 2. What must be preserved (WEB-1 guardrails)

- Note/List composer behavior + the sticky cards' DOM (sizes, carousel, hover acts cluster
  geometry pinned by `e2e/s115-sticky-headbar.spec.ts`).
- `dashboard.ts` `ALL`/`dash_order` arrays untouched; nothing beside the sticky carousel.
- No migrations, no `/api` route changes, no backend sync this session (WEB-2 owns those).
- Desktop repo untouched this session (DESKTOP-1..3 track).

## 3. Placement decision (the shape WEB-1 follows)

Scratch Paper = the FIRST element inside the dashboard variant of `notebookHtml()`, above
the composer, INSIDE `#notebook` so htmx swaps keep it. Render code in a NEW module
`src/routes/scratchpaper-helpers.ts` (imported by `quicknotes-helpers.ts`) so file size
gates (`check:fn-shape`, ≤400-line house norm) hold. New client IIFE
`public/js/scratchpaper.js` + new stylesheet `public/css/scratchpaper.css`; `<link>`/
`<script>` tags on **dashboard.html only** this session (the whiteboard full face shows
the paper too because it loads the SAME notebook fragment — but its controller wires in
`whiteboard.html` only if needed; decision recorded: dashboard face first, both pages
carry the asset tags because both render the fragment. Verified: both pages reference
`quicknotes.css?v=56` today and both render `#notebook`).

Geometry tokens (the ONE system, see DECISIONS):
- `--sp-rule-gap`: 2rem (32px) rule pitch
- textarea `line-height: calc(var(--sp-rule-gap) / 1rem)` → 2 (unitless)
- `--sp-first-baseline`: 0.5625rem (top padding; first baseline ≈ 9px into the 32px pitch
  — text sits ON the rule, rule drawn at baseline+~2px via gradient offset)
- rules via `repeating-linear-gradient` on the textarea's own background at exactly the
  rule pitch — same element = same box = no drift between text and rules, LTR and RTL alike
- `--sp-visible-lines`: 6 (fixed height `calc(var(--sp-rule-gap) * 6 + …)`), internal
  scroll, never grows

## 4. WEB-2 (next session) prep — conceptual map

- Migration `0081_scratch_papers`: one row per account (`user_id` PK/FK, `content TEXT
  NOT NULL DEFAULT ''`, `color TEXT NOT NULL DEFAULT 'yellow'` constrained to the four
  names, `updated_at`, `revision INTEGER DEFAULT 1`; index on `user_id` per rule 9 —
  single-row table so trivial). Schema changes need the owner's explicit written approval
  per AGENTS.md §14 rule 4 — record that in WEB-2's opener.
- `/api/scratchpaper` route: GET (read), PUT/PATCH `{content, color}` (whole-row replace,
  revision bump). Account-scoped; Zod validation; no client-supplied user ids.
- queue.js op kind `scratchpaper` for offline writes (the outbox already models
  whole-object upserts for canvas); delta registry: whole-collection under the existing
  `notes` scope vs its own scope — decide in WEB-2 with tests.
- Conflict policy: revision/LWW decision with tests; last-updated semantics measured
  against the real server.

## 5. Risks

1. **Baseline alignment across fonts/zoom** — General Sans (Latin) and Vazir (Persian)
   have different metrics; the calibration offset must be ONE token and the e2e test must
   MEASURE baselines vs rules, not assert CSS.
2. **htmx morph swaps** could rebuild the paper mid-edit — the controller must re-bind
   without losing focus/text (guarded in scratchpaper.js; the textarea's value lives in
   localStorage + the element itself survives morph by id).
3. **Cache-bust discipline** — new files mean EVERY referencing page bumps; the gate
   fails CI if missed.
4. **i18n parity** — new client keys must land in both dictionaries or the gate fails.
5. **Do not regress** the pinned families; the s115 geometry pins are the sharpest.

## 6. Test plan

- New `e2e/s0nn-scratchpaper.spec.ts` (seed-user pattern): baseline-on-rule MEASUREMENT
  (line rects vs rule positions; 1-line, wrapped, scrolled), LTR+RTL, desktop+390px,
  light+dark, Clear disabled-when-empty, Clear+Undo (exact text incl. line breaks; safe
  after a newer edit), modal keyboard (open/close/Escape/focus restore), color immediate +
  persists after reload, save-status honesty (stamp only advances after successful save),
  zero console errors.
- Vitest `src/tests/scratchpaper.test.ts`: geometry token module + fragment render
  (EN/FA strings, palette values, structure inside `#notebook`).
- Regression: `npm run verify` + the pinned families ×2 consecutive.

## 7. Session checklist (WEB-0 portion)

- [x] Spec pack located + extracted (this session, from the root zip).
- [x] All WEB-0 claims in the owner's WEB-1 prompt verified against code (palette lines,
  toast line, queue vocabulary, cache-bust numbers — several were stale; corrected above).
- [x] This record written; spec directory + record committed with the WEB-1 work.
- [ ] WEB-1 implementation — the rest of this session.
