> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

# WEB-14 spec — Typing sounds (mechanical keyboard) in Hibana web

**Date:** 2026-12-30 · **Status:** owner-approved (the 2026-12-30 plan "Hibana · Typing sounds (mechanical keyboard) — Plan & Spec"); this file restates it for the repo record. Audit: `docs/audits/2026-12-30-web14-typing-sounds-audit.md`. **This session is the WEB HALF ONLY** — the desktop half is a separate session.

## Goal

Port Scribo's mechanical-keyboard typing sound to Hibana web as an **opt-in** per-device preference: a mechanical click/return feel while typing in notes (or everywhere), with zero cost (no bytes, no listeners) for everyone who leaves it off.

## Scope

1. Four byte-identical Scribo MP3s under `public/audio/` (pinned by SHA-256 in a test).
2. `public/js/typing-sound.js` — a classic script (no modules) exposing `window.hibanaTypingSound = { ensure(), play(name), resolveKey(event), inScope(target, scope), stats }`:
   - ONE keydown listener on `document`, **capture phase**, attached by `ensure()`. Reads `localStorage['hibana-typing-sound']` on EVERY keydown (a change applies instantly in every open tab; Off silences a loaded module). Never `preventDefault` / `stopPropagation`.
   - Key → sound (Scribo's rules + the plan's additions): `Enter` → enter; `Backspace`/`Delete` → delete; `Space` → space; any other `key.length === 1` → click. Silent: any Ctrl/Meta/Alt chord, non-character keys, and IME composition (`e.isComposing`). Auto-repeat plays, throttled to one sound per 50 ms.
   - Scopes: `notes` — play only when the keydown target is inside `#notebook`, `[data-sp-paper]`, `[data-vault-editor]`, `#quicknote-text`, `#ne-title`, `#ne-content` or `[data-typing-sound="notes"]`. `everywhere` — any editable target (isContentEditable, textarea, or input of type text/search/email/url/tel/number), never `input[type=password]`, never inside `[data-typing-sound="off"]`.
   - Engine: round-robin pool of Audio elements per sound (4 click / 4 delete / 2 enter / 4 space), `preload="auto"` at module load; `playbackRate` 1 ± 0.035 random; volume 1.0; the ported Scribo synth (`synthTypeKey` + `synthTypeReturn`, verbatim) as the fallback when `play()` rejects or a file is missing.
3. Lazy loader at the END of `public/js/app.js`: `window.hibanaTypingSoundEnsure()` — reads the key; when it is not `off`, injects `'/js/typing-sound.js?v=1'` (the queue.js/emoji-data lazy-injection grammar; the literal stays a plain quoted string for the build's fixpoint rewrite). No `<script>` tag on any page; the module never enters the SW precache. The loader sits clear of the desktop seam-patch strings (theme reads, the `__hibanaMe` guard, the 401 bounce, the `window.hibana` merge) — end of file is clear.
4. Registration: `ENTRY_POINTS` in `scripts/build.mjs`; `DYNAMIC_INJECTED` in `scripts/check-dist-wiring.mjs`; excluded from the SW manifest precache loop + from `check-precache-size.mjs`'s measurement (both mirroring the `i18n-fa.js` doctrine).
5. Settings row directly under Focus mode (`public/settings.html`), in the Page-width idiom: a `<label>` with a `<span data-i18n>`, `<select id="typing-sound-sel">` with three `data-i18n` options, a `.muted.small` hint, and a small ghost `<button id="typing-sound-test">` (shown when the scope is not off; it calls `ensure()` then plays click, space, enter). Wired in `settings-page.js` beside the Focus-mode block: plain id-based wiring (read on init, write on change, toast) — **no new Alpine component**.
6. i18n keys in BOTH dictionaries: `settings.typingSound` "Typing sounds" / «صدای تایپ», `settings.typingSoundHint`, `settings.typingSoundOff` "Off" / «خاموش», `settings.typingSoundNotes` "In notes only" / «فقط در یادداشت‌ها», `settings.typingSoundEverywhere` "Everywhere I type" / «همه‌جا که تایپ می‌کنم», `settings.typingSoundTest` "Play a sample" / «پخش نمونه». Persian strings are proposals; the owner confirms.
7. Serving: `public/_headers` gains `/audio/*` → `public, max-age=86400, stale-while-revalidate=604800`; `src/server.ts` gains `'.mp3': 'audio/mpeg'` + the same cache policy (local/Playwright parity). No CSP change, no server pref, no migration.

## Out of scope (this session)

- The desktop half (its own session; the app.js anchor drift from `?v=241` is expected desktop-side re-record work).
- Any D1 migration, server-side preference, volume slider, toolbar mute button, migration of existing users.
- Precaching the MP3s or the module in the service worker.

## Decisions (the owner's, taken in the plan — do not re-open)

- Default OFF (opt-in); off = no audio bytes downloaded, no listener attached.
- One settings row, one native select, three options, one sample button.
- Storage per device: `localStorage['hibana-typing-sound']` = `off|notes|everywhere`; missing or unknown = off.
- Auto-repeat plays, throttled to one sound per 50 ms.

## Step-by-step plan

- **M1 — the engine + the plumbing.** The four MP3s (byte-identical, hash-pinned); `typing-sound.js`; the `app.js` loader (+ `app.js?v=241` on all ~24 pages); `ENTRY_POINTS` + `DYNAMIC_INJECTED` registration; the SW manifest-precache exclusion + `|mp3` on the staticish regex + SW `hibana-v508`; `_headers` + `src/server.ts` serving rules; `src/tests/typing-sound.test.ts` (Vitest source pins: the four hashes + sizes; the module's rules evaluated against a fake `window`/`document`/`localStorage` — the focus-core harness doctrine; the loader literal; the registrations; the `_headers` rule; the MIME entry; the SW exclusion).
- **M2 — the settings surface.** The settings row (Focus-mode-adjacent, Page-width idiom); the `settings-page.js` wiring (read on init, write on change + toast, `hibanaTypingSoundEnsure()` on turn-on, the sample button); the six i18n keys in both dictionaries; the cache carriers (`settings-page.js?v=28`, `i18n-en.js?v=140`, `i18n.js?v=192` incl. the `i18n-fa.js?v=131` injector literal, `i18n-fa.js?v=131`); SW `hibana-v509`; the test file grows the settings-row + i18n arms.
- **M3 — verify, e2e, ship.** `npm run verify` green end-to-end (never weaken a gate; if `check-precache-size` trips on app.js's ~0.4 KB, raise `BUDGET_BYTES` with a written reason). `e2e/web14-typing-sound.spec.ts` (s140-style seeding + a `window.Audio` init-script stub that records `play()` calls): (1) default — vault typing makes zero plays + zero `/audio/` requests + `typing-sound.js` not loaded; (2) notes — vault typing maps a→click / Space→space / Backspace→delete / Enter→enter, a project-page input and the settings email field stay silent; (3) everywhere — the project-page input sounds, a password field never does, Ctrl+S never does; (4) the choice survives a reload; (5) "Play a sample" plays. Visual ladder: FA/RTL + EN/LTR × light + dark × desktop + 390 px. Version bump `0.4.1.102 → 0.4.1.103` in its own commit. Push to main → CI → CD (DEV then PROD, `/api/health` after each). Live verify on DEV then PROD via `scripts/verify-web14-live.mjs` (QA password from env — NEVER hardcoded) — Off → no audio requests; on → exactly four requests, 200, `audio/mpeg`; type in a note and a project field per scope; hold Backspace (a patter, not a buzz); reload persists; restore the QA prefs; zero console errors. Records: `session-records/WEB-14-TYPING-SOUNDS.md`, `docs/DECISIONS.md` (D-W14-1..4), a `worklog.md` chapter, `Changelogs.md` rows.

## Done-criteria checklist

- [ ] Four MP3s in `public/audio/`, SHA-256-pinned in `src/tests/typing-sound.test.ts`, served `audio/mpeg` with the 1d+SWR policy on BOTH the CF `_headers` path and the Node server path.
- [ ] `typing-sound.js` module: scope/key rules exactly as decided; capture-phase listener; localStorage read per keydown; 50 ms auto-repeat throttle; round-robin pools; synth fallback; no `preventDefault`/`stopPropagation`.
- [ ] Default OFF verified in a real browser: with no pref set, zero `/audio/` requests and no `/js/typing-sound.js` fetch on any page.
- [ ] The loader at the end of `app.js`, clear of the four desktop seams; injects only when the key is not `off`; the settings page can turn it on without a reload.
- [ ] Registered in `ENTRY_POINTS` + `DYNAMIC_INJECTED`; absent from the SW precache + the precache-size measurement.
- [ ] Settings row under Focus mode with the exact ids (`typing-sound-sel`, `typing-sound-test`) and data-i18n keys; wired plain-id style; toast on change; sample button plays click→space→enter.
- [ ] Six i18n keys in BOTH `i18n-en.js` and `i18n-fa.js`; parity gate green.
- [ ] Every touched carrier `?v=`-bumped on every referencing HTML page + the SW VERSION (per milestone); `check-cache-bust` green.
- [ ] `npm run verify` green end to end; the new e2e spec green; the visual ladder checked.
- [ ] Deployed DEV then PROD, health-checked, live-verified per the M3 list; QA prefs restored; records written (session record, D-W14-1..4, worklog, Changelogs).

credentials used, not stored
