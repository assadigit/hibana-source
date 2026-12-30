> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

# WEB-14 audit — Typing sounds (mechanical keyboard) in Hibana web

**Date:** 2026-12-30 · **Repo:** assadigit/hibana-source @ `9a9b5ab9` (main) · **Feature:** port Scribo's mechanical-keyboard typing sound to the web app, per the owner-approved plan of 2026-12-30 ("Hibana · Typing sounds (mechanical keyboard) — Plan & Spec"). This audit is the code recon behind that plan; the spec lives at `docs/specs/web14-typing-sounds.md`.

## 1. What exists today

- **No audio anywhere in the app.** No `new Audio`, no `AudioContext`, no `.mp3` in `public/` — the feature is entirely new surface. `window.Audio` can be stubbed in e2e without breaking anything else.
- **No settings surface for it.** Settings → Preferences (`public/settings.html` ~:155-215) carries the Page-width select (the `#page-width-sel` idiom), the ov-tasks select, the Focus mode checkbox (S237, `#db-focus-mode-toggle`, the `label.focus-mode-toggle` row) and the offline-sync row. The new row goes directly under Focus mode.
- **Wiring idiom.** `public/js/settings-page.js` wires rows two ways: delegated `document` change handlers (page-width, ov-tasks) and plain id-based init functions re-run once after 800 ms for soft-nav re-mounts (Focus mode, :308-320). The owner's plan asks for plain id-based wiring (Focus-mode shape), and **no new Alpine component** — `e2e/alpine-hard-load.spec.ts` pins the count at eight.
- **Lazy injection mechanism (the loader pattern to follow).** Three precedents: `queue.js` injected by `app.js` (:142-146, a bare top-level injection), `emoji-data.js?v=1` injected by `emoji-picker.js`'s `ensureEmojiData()` (:23-40, promise-cached), and `image-resize.js?v=1` injected by `app.js`'s `ensureImageResize()` (:99-111, promise-cached + `window.hibanaImageResize` early-out). The build's deploy-time wiring rewrites these literals: `scripts/build.mjs` §2 fixpoint (:218-242) rewrites quoted `'/js/<entry>.js'` and `'/js/<entry>.js?v=N'` literals inside bundles to the hashed `/dist/` URLs — so the new injector literal must be a **plain quoted string**, not a template literal.
- **Serving.** `public/_headers` has no `/audio/*` rule (would ride the CF assets default `max-age=0, must-revalidate`). `src/server.ts` (the Node/e2e path): `MIME` (:26-37) has **no `.mp3`** (would serve `application/octet-stream`), and `cacheControlFor` (:46-58) would give `.mp3` the app-code `3600 + SWR 86400` fallback — both must gain the new policy for parity.
- **Service worker.** `public/sw.js` `VERSION = "hibana-v507"` (:40). Install precaches SHELL (unhashed pages/icons) + every `dist/` manifest entry — except `i18n-fa.js` (S80: FA-only lazy — the exclusion filter at :177-179) and the synthesized per-page CSS bundles. The new module must join that exclusion (default OFF — precaching it would bill every install for bytes most users never fetch); the four MP3s are never in SHELL or the manifest at all. The runtime `staticish` SWR class (:311-313) covers vendor/images/fonts by extension — `mp3` is not in it yet (optional add).
- **Cache-bust gate.** `scripts/check-cache-bust.mjs`: (1) any modified file in `public/js|css` must have a bumped `?v=` on every referencing HTML page; (2) injector literals in JS count as first-class refs (a `'/js/x.js?v=N'` literal scan, :60-72); (3) the S254 injector-literal cross-check keeps HTML tags and injector literals on the same version. A new lazy-only file (`typing-sound.js`) has **no HTML ref** — its `?v=` lives solely in the `app.js` injector literal.
- **Precache-size gate.** `scripts/check-precache-size.mjs` mirrors the SW install filter exactly (excludes `i18n-fa.js` + bundle keys, :159-171; `BUDGET_BYTES = 2_456 * 1024` with ~2 KB headroom). Excluding `typing-sound.js` there too keeps the growth to app.js's own bytes.
- **Registration surfaces.** `scripts/build.mjs` `ENTRY_POINTS` (:48) and `scripts/check-dist-wiring.mjs` `DYNAMIC_INJECTED` (currently `['emoji-data.js', 'i18n-fa.js']`, :27) — a new runtime-injected entry point must be added to BOTH (the wired artifact references its dist hash only from inside another bundle, not from any page).
- **The desktop seam (do-not-touch zones).** `hibana-desktop`'s `scripts/sync-island.mjs` pins the web's files and patches `app.js` at FOUR recorded seams (the theme block ~:68 + `currentTheme()` ~:188 + the matchMedia listener ~:235, the `window.__hibanaMe` guard ~:151, the `handle401` login bounce ~:499, and the `window.hibana = (() => {` IIFE merge ~:173/:4416). All find-strings are mid-file; **the end of `app.js` (after the S112 share-capture block) is clear of every seam** — the loader goes there. (Bumping `app.js?v=240→241` drifts the desktop's recorded `?v=` anchors — expected, routine re-record on the desktop side; not this session's work.)

## 2. The Scribo reference (assadigit/scribo, private)

- `lib/sfx.ts` — the engine: four MP3s via `HTMLAudioElement` (one per sound, `preload="auto"`, restart-at-zero on every play, `play().catch()` → synth fallback) plus a lazy-`AudioContext` Web Audio synth. `synthTypeKey` (noise buffer through a 1900 Hz bandpass + a 170→90 Hz triangle thump) and `synthTypeReturn` (E6/B6/E7/B7 sine bell + a 120→60 Hz carriage thump) port **verbatim** (TS types dropped — Hibana's module is a classic script).
- `components/editor/chapter-editor.tsx:133-145` — the keydown rules: silent on any Ctrl/Meta/Alt chord; `Enter` → enter; `Backspace`/`Delete` → delete; `' '` → space; any other `key.length === 1` → click.
- `public/audio/*.mp3` — all four verified **byte-identical** to the plan's SHA-256 pins (click 6,785 B / delete 7,621 B / enter 45,231 B / space 4,785 B; digests re-computed in this audit and matched).

## 3. What the port changes vs Scribo

| | Scribo | Hibana (per the owner-approved plan) |
|---|---|---|
| Default | ON (opt-out) | **OFF** (opt-in) — no audio bytes, no listener while off |
| Preference | per-device localStorage, boolean | per-device localStorage `hibana-typing-sound` = `off\|notes\|everywhere`; missing/unknown = off |
| Scope | the chapter editor only | `notes` (Quick Notebook + Notes Vault selectors) or `everywhere` (any editable target, never passwords) |
| Engine | one `Audio` per sound, restart at zero | a round-robin pool per sound (4 click / 4 delete / 2 enter / 4 space), `playbackRate` 1 ± 0.035, volume 1.0, synth fallback |
| Listener | on the editor DOM | ONE `document` keydown listener, capture phase, reads the localStorage key on EVERY keydown (cross-tab instant apply; Off silences a loaded module); never `preventDefault`/`stopPropagation` |
| Extras | — | IME composition (`e.isComposing`) silent; auto-repeat plays but throttled to one sound per 50 ms; opt-out containers `[data-typing-sound="off"]`; opt-in containers `[data-typing-sound="notes"]` |

## 4. Surfaces the feature touches (verified present)

- Notes-scope targets: `#notebook` (the Quick Notebook section, JS-rendered), `[data-sp-paper]` (scratch paper, set by scratchpaper.js), `[data-vault-editor]` (the Notes Vault editor, notes.html:275 — the e2e opens a fresh note via `[data-vault-new]` and types in `[data-vault-title]`), `#quicknote-text` / `#ne-title` / `#ne-content` (app.js's composer + note editor modal).
- Everywhere-scope targets for e2e: the project page's add-task modal `#pd-taskadd-title-input` (opened via `[data-pd-add="idea"]`, the s86-round flow), the settings invite-email input, and the settings change-password `input[type=password]` (the never-sounds case).
- Settings page loads `app.js?v=240` + `settings-page.js?v=27` (defer) — the loader and the sample button both have their carriers on the page.

## 5. Risks & constraints found

1. **Autoplay policy** — `Audio.play()` is fine after a user gesture; every playback path here starts from a real keydown or a button click. The synth fallback needs an unlocked `AudioContext` (created lazily only on fallback, same as Scribo).
2. **The `?v=` discipline is load-bearing** (the repo's cache-pain history): app.js (24 pages), settings-page.js, i18n-en.js, i18n.js (incl. its lazy `i18n-fa.js?v=130` injector literal at :162), i18n-fa.js, the new `typing-sound.js?v=1` literal, and the SW VERSION — every touched carrier bumps on every referencing page, per `check-cache-bust`.
3. **One SW bump per deployed byte-set**: CD auto-deploys each green push — M1 and M2 each change carrier bytes, so each needs its own VERSION bump (v508, then v509), the cd8bfb00 precedent.
4. **No `<script>` tag for the module on any page** (the whole point of the lazy loader), and no CSP change needed — `default-src 'self'` already allows same-origin MP3s (verified live against the deployed policy).
5. **i18n parity is a CI gate** — the six new `settings.typingSound*` keys ship in BOTH dictionaries; the Persian strings are proposals pending the owner's confirmation.
6. **e2e server contract** — Playwright boots the Node server (PORT 3017, `E2E_DB`, `HIBANA_SHOTS_DIR`, `RATE_LIMIT_DISABLE=1`); canonical-tree runs (`build -- --restore-html`) serve `/js/*.js` raw, so the lazy `/js/typing-sound.js?v=1` URL is exercisable end-to-end locally.

credentials used, not stored
