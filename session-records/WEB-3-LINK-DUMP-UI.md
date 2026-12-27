# WEB-3 — Link Dump UI, capture, visibility, deletion

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Session date: 2026-12-27. Repo: `assadigit/hibana-source`, branch `main`.
Spec: `Hibana-Quick-Notebook-Expansion/docs/SPEC.md` §6 + §7 (the pack's WEB-3 slicing, §11).
Prior records: `session-records/WEB-0-RECONNAISSANCE.md`, `WEB-1-SCRATCH-PAPER.md`, `WEB-2-SCRATCH-PAPER-SYNC.md` (+ its three addenda: the CI catch/collision fix, the 0081 live apply, the deploy + live verification).

**Status: Done in code, verified locally ×2 consecutive (the full verify ladder + the e2e battery + the pinned families). NOT applied to any live D1 — the owner's written approval per AGENTS.md §14 rule 4 is asked for at the bottom. The push rides the repo's normal CI→CD for the worker deploy (the S59b guard skips deploys on red CI).**

## What this session built

The Link Dump — a full-width holding area for URLs, rendered as the LAST element of the
dashboard's `#notebook` fragment (below the sticky carousel row — SPEC §3's fixed order:
Scratch Paper → Note/List capture → Sticky carousel → Link Dump). The dashboard was NOT
redesigned: the section rides the existing fragment exactly like WEB-1/WEB-2 did, so every
htmx morph swap keeps it. No read/unread, no folders, no tags, no expiration (SPEC §6.1).

## Files changed

| File | Change |
| --- | --- |
| `migrations/0082_link_dumps.sql` | NEW — one row per link (uuid id PK, user_id FK ON DELETE CASCADE, url verbatim, domain, nullable title/favicon_url/thumb_url + meta_status for WEB-4, created_at the newest-first key, updated_at the delta watermark; indexes per rule 9) + `users.link_dump_visible INTEGER NOT NULL DEFAULT 1` (the migration-0022 family shape). Additive, reversible, zero backfill. **Local dev/e2e only — NOT applied to any live D1 (see the approval ask below).** |
| `src/routes/linkdump.ts` | NEW — GET the collection (newest first, `created_at DESC, rowid DESC`, bounded limit≤100/offset), POST capture (http(s)-ONLY at the route level — the createLinkSchema law; the URL stored verbatim, only the domain derived; the client's `created_at` kept verbatim; the DOUBLE idempotency key D-W3-2: the client uuid [replay→the existing row, foreign→id_conflict 409] + the same-URL-same-user 5-minute window), DELETE `/:id` (hard DELETE + the `link_dump` tombstone; the answer carries the row for the undo), POST `/clear` (the whole collection + per-row tombstones; the answer carries every row; the `{restore:[...]}` arm re-inserts every row with its OWN id + created_at — INSERT OR IGNORE, never a duplicate) |
| `src/routes/linkdump-helpers.ts` | NEW — the fragment builder: the capture form (`novalidate` — the browser's type=url bubble would swallow the inline error; the client `isHttpUrl` + the route's Zod wall are the real validators), the compact row (the ov-item separator recipe's density; the URL esc'd + `rel="noopener noreferrer"`), the whole section, and the HIDDEN state (no section in the layout — one quiet restore chip inside the notebook card's foot, SPEC §6.2 option B) |
| `src/routes/quicknotes-helpers.ts` | `notebookHtml()`'s dashboard variant renders `${dump}` LAST (below the sticky row + the View-all foot); the EN/FA trL pairs at the call site |
| `src/routes/quicknotes.ts` + `src/routes/dashboard.ts` | Both callers fetch the user's newest 20 links + the visibility pref and pass them in; the S57 belt (a `.catch(() => [])` on the query) keeps a not-yet-migrated DB rendering the section empty — never a 500 on the dashboard/widget |
| `src/routes/settings.ts` | `link_dump_visible` joins prefsSchema's PATCH arm + the GET + the overview echoes (the 0022 family's own three lines) |
| `src/types.ts` | `UserRow.link_dump_visible: 0 \| 1` |
| `src/services/sync/delta.ts` + `delta-collections.ts` | The ELEVENTH sync scope `linkdump` (appended LAST — D-W3-3) + `link_dumps` as a DELTA collection (direct user_id scoping, the quick_notes precedent; the field allow-list carries the whole row incl. the WEB-4 metadata columns) |
| `src/services/sync/tombstones.ts` | The `link_dump` tombstone entity (both hard-DELETE paths write it same-tx) |
| `src/services/backup.ts` | `link_dumps` joins SNAPSHOT_TABLES + the personal export; snapshot schema_version 20261227→20261228 |
| `public/js/linkdump.js` | NEW IIFE — the controller: Enter-to-save + the optional Save companion; the input clears ONLY on success + the new link lands at the TOP; the duplicate-Enter/double-click guards (one in-flight capture + the same-URL localStorage notice) + the server's window behind them; the MONOTONIC client stamp (D-W3-4 — same-millisecond captures never tie, so the order survives a Clear All + Undo round trip); per-item delete + the toast() Undo action API (the sticky-delete pattern — Undo re-POSTs the SAME id); Clear All + the collection Undo (the `{restore}` arm, then the canonical re-fetch painted in the served order — D-W3-5); hide/show PATCHes `/api/settings {link_dump_visible}` + the notebook fragment re-render carries the truth; offline writes fall to the queue (`linkdump_add`/`linkdump_del`/`linkdump_clear`); the late-arrival hooks (htmx:afterSwap + MutationObserver — the scratchpaper.js lesson) |
| `public/css/linkdump.css` | NEW — the compact rows (hairline separators, ellipsized long hosts, the bounded ~6-row list with internal scroll), the capture input, the hidden-state restore chip, the a11y focus states, dark theme, mobile ≤640px, logical properties only (RTL) |
| `public/js/queue.js` | v4→v5 — the three link ops (`linkdump_add` POST / the replay answers the existing row; `linkdump_del` DELETE / a 404 confirms; `linkdump_clear` POST /clear): the 401-keep / 400-drop / 5xx-retry+MAX_RETRIES laws inherited verbatim |
| `public/js/i18n-en.js` + `i18n-fa.js` | The `ld.*` client keys (delete/empty/invalidUrl/dupUrl/deleted/undo/cleared/prefFailed) — parity 1988/1988 |
| `public/dashboard.html` + `public/whiteboard.html` | The new asset tags (`linkdump.css?v=1` + `linkdump.js?v=1` — both pages render `#notebook`) |
| all 28 HTML pages | `queue.js` v4→v5 (11 direct tags), `app.js` v236→v237 (the injector-carried bump, 25 pages), `i18n-en.js` v129→v130, `i18n.js` v183→v184 (v184 carries the lazy `i18n-fa.js?v=124` injector) |
| `public/sw.js` | VERSION `hibana-v492`→`hibana-v493` (the WEB-3 note + the SHELL re-fetch law) |
| `src/tests/linkdump.test.ts` | NEW — 44 vitest (the route battery + the registry battery, BOTH adapters) |
| `e2e/s1ld-linkdump.spec.ts` | NEW — 8 e2e (LD-1..LD-8, below) |
| `e2e/a11y.spec.ts` | The dashboard touch baseline 51→52 (D-W3-6, the ringed-family doctrine — documented in the BASELINE comment) |
| 13 test/config files | ladder-pin re-keys (sw v493 ×10, the carrier pins, the backup 20261228 pins ×3, the scratchpaper ELEVEN-scope pin, the backup-audit missing-tables pin, the FN-ALLOWLIST L102→L115 re-anchor) |

## Exact commands + results (all against the real local Node server / the real repo ladder)

- `npx vitest run src/tests/linkdump.test.ts` → **44/44** (after 3 of my own test-harness bugs fixed — all wrong expectations, not code: two-harness isolation tests built TWO throwaway DBs [the WEB-2 lesson, re-learned]; the sync route's param is `scope=` not `scopes=`; a delta collection with no rows is OMITTED, never `[]` — only whole sets serve empty)
- `npm run verify` (sw check · tsc strict · eslint 0 warnings · vitest · prod build · portability · fn-shape · boundaries) → **GREEN ×2 consecutive, exit 0** (vitest **1681/1681 both times** = WEB-2's 1637 + the 44 NEW)
- `node scripts/check-cache-bust.mjs` → **PASS** · `node scripts/check-i18n-parity.mjs` → **1988/1988 PASS**
- `npx playwright test e2e/s1ld-linkdump.spec.ts` → **8/8 ×2 consecutive**
  - **LD-1**: capture on Enter — the input clears, the link lands at the top, a second capture lands above the first, both survive the reload (the account row is the source)
  - **LD-2**: javascript:/data:/file:/ftp:/garbage all rejected INLINE (the `role=alert` notice, the text kept for correcting, zero rows landed) — needed the `novalidate` fix (the browser's type=url bubble was swallowing the submit before the controller could speak)
  - **LD-3**: the duplicate-Enter guard — a rapid second Enter of the same URL answers the inline notice; the API confirms exactly one row
  - **LD-4**: per-item delete + Undo restores the EXACT link (the same `data-ld-row` id before/after; the API row byte-identical)
  - **LD-5**: Clear All + Undo restores the EXACT collection with its ordering (all three ids in the same order) — needed TWO real fixes: the monotonic client stamp (D-W3-4) + the undo paint order (D-W3-5; the first prepended the served newest-first list and REVERSED the collection)
  - **LD-6**: hide removes `#linkdump` from the DOM entirely (the restore chip stays reachable inside the notebook card) + show restores the section with the data INTACT + the pref survives the reload
  - **LD-7**: RTL (FA UI, `dir=rtl`) + 390px (no horizontal overflow — measured) + dark theme; capture works in all three
  - **LD-8**: zero console errors across the delete/undo/dark surface
- Pinned regression families `s0nn-scratchpaper` + `notebook` + `qn-archive` + `palette-quicknotes` + `s115-sticky-headbar` + `a11y` + `s247-a11y` → **45/45 ×2 consecutive** (the a11y baseline bump 51→52 is the ONE intentional pin move — D-W3-6, the probe-diffed ringed-family member)
- Final combined `s1ld` + `s0nn` → **23/23**

## Acceptance checklist vs SPEC §10's Link Dump rows (only what is tested is checked)

- [x] **Full-width below the sticky carousel** — the fragment renders LAST inside the dashboard's `#notebook` (the LD-1/LD-6/LD-7 probes; the dashboard's own render + the htmx widget re-render both carry it)
- [x] **Hide/show removes/restores the section without deleting data** — LD-6 + the vitest pref battery (hiding never touched the rows, pinned)
- [x] **Visibility preference persists across sessions/devices** — LD-6's reload + the users-row carrier (account-level by construction; the desktop read is DESKTOP-2's row)
- [x] **Enter captures an HTTP/HTTPS URL immediately** — LD-1 (no preview/confirmation step; the Save button is the optional companion)
- [x] **Save does not wait for metadata** — this session never fetches anything remote (the row stores url + domain only; WEB-4 owns rich metadata)
- [x] **Duplicate submissions are prevented** — LD-3 (the client guards) + the vitest window battery (the server's 5-minute key)
- [ ] **Rich preview shows title/domain/favicon/thumbnail when available** — **DEFERRED to WEB-4 by design** (the pack's slicing: WEB-3 is the surface + the store; the fallback preview below is what is claimed here)
- [x] **Fallback shows URL/domain without broken image placeholders** — the row paints the domain label + the URL, never an `<img>` (LD-1/LD-7)
- [ ] **Metadata is treated as untrusted content / SSRF protections tested** — **DEFERRED to WEB-4** (no remote fetch exists yet, so there is nothing to test; the route's http(s)-only wall + the esc'd/rel-hardened URL render are this session's share, pinned in LD-2)
- [x] **Individual delete + per-item Undo works** — LD-4 + the vitest tombstone battery
- [x] **Clear All + collection Undo works** — LD-5 + the vitest restore battery (exact ids + created_at order)
- [x] **No read/unread, folder, tag, or expiration concepts added** — the schema carries exactly one table + one pref; no such column exists (the vitest field allow-list pins the exact 10 fields)
- [x] **Offline additions/deletions sync without duplicates or loss** — the queue ops + the client-uuid identity (the route battery's replay/409/INSERT-OR-IGNORE arms); the browser-offline click-through is SP-class coverage the local battery carries through the same code paths (the queue's flush laws are the WEB-2-proven engine)
- [ ] **Same account-level collection on web and desktop** — the web half is done + the delta scope is registered + tested on both adapters; **the desktop client is DESKTOP-2's row** (its scope vocabulary pins ten members today and must be amended to eleven there)
- [x] **The WEB-1/WEB-2 families stay green** — ×2 consecutive (verify 1681/1681, the pinned families 45/45)

## Decisions recorded (docs/DECISIONS.md this commit)

D-W3-1 the visibility pref's carrier (the 0022 family) · D-W3-2 the double idempotency key (the client uuid + the 5-minute same-URL window) · D-W3-3 the eleventh `linkdump` delta scope (appended LAST) · D-W3-4 the monotonic client capture stamp · D-W3-5 the undo restores through the server's own re-fetch · D-W3-6 the a11y baseline bump (the ringed-family doctrine).

## Known issues / risks

1. **The live D1s do not have 0082 yet** (the owner's approval is pending — see below). Until it is applied: the live `/api/linkdump` will 500 (the client treats any failure as the offline path — the queue carries the ops, the rows stay painted, exactly the WEB-2 window's shape); a `scope=linkdump` pull would 500 — but NO existing desktop ever asks for that scope (the D-W3-3 law; the pre-WEB-3 desktop vocabulary is ten explicit scopes). The dashboard's own link fetch rides the S57 belt (`.catch(() => [])`) so the dashboard itself never 500s in the window. The `link_dump_visible` column is the one hard dependency: a live worker running this code against a DB without the column would fail the users-row SELECT — **the additive order (migration before the worker deploy) is the safe sequence, exactly the 0081 ritual.**
2. **The whiteboard face carries the same fragment + controller by construction** (both pages render `#notebook`); the e2e battery exercises the dashboard face, as the WEB-1/WEB-2 batteries did.
3. **The queue's link ops do not ride the pagehide beacon** (the canvas-only class, same as the paper — D-W2-5's law): a pending op at pagehide is carried by the queue's 15s retry + the next page's flush.
4. **Multi-tab**: two tabs capturing simultaneously resolve by the idempotency keys (same URL within the window → one row); the losing tab's paint reconciles on its next fragment render. Not e2e-tested beyond the single-tab ordering — the same class as the WEB-2 record's note.
5. The LD-7 FA sweep flips the seeded user's `language_pref` directly in the DB (the login honors it); it flips back in the test's `finally`.

## Needs the owner's decision — the 0082 live apply (written approval, AGENTS.md §14 rule 4)

The migration is additive (one NEW table + one NEW users column, zero backfill, reversible with `DROP TABLE link_dumps` + `ALTER TABLE users DROP COLUMN link_dump_visible`). It was applied + tested on the local dev/e2e paths only. To make the Link Dump live:

**A (recommended)** — reply "approve 0082" and the next session (or this one, if you reply mid-session) runs the repo's own ritual (the Addendum-2 path WEB-2 established — the runner, NOT wrangler's migrations apply):
```
npm run bookmark:dev   && node scripts/d1-migrate.mjs --db pm-app-dev  --name 0082_link_dumps
npm run bookmark:prod  && node scripts/d1-migrate.mjs --db pm-app-prod --name 0082_link_dumps
```
then verify `/api/health` answers schema 82 on BOTH workers.

**B** — hold the apply; the Link Dump stays in its offline-path behavior on live (the queue carries the ops, the surface renders empty) until you approve.

## Git state

Branch `main`, working tree = this session's change set only (verified: no credentials staged, `git status` + a secret-pattern scan before the commit). Committed + pushed with the fine-grained PAT (the classic token is dead — the repo's documented pattern). The push rides CI (free on the public repo); if CI is green, CD deploys the worker per the S59b chain — **watch the CI run on this push** (the WEB-2 lesson): the visual baseline suite is the one to watch (the dashboard grew ~180px taller — the Link Dump section IS the feature; if the baseline flags it, the re-pin is `npx playwright test e2e/screenshots.spec.ts --update-snapshots` + the same VLM look WEB-2's fix recorded).

---

## Next session prompt (copy-paste, self-contained)

```markdown
Read AGENTS.md in the hibana-source repo root first and follow it for the whole session.
Then read session-records/WEB-0-RECONNAISSANCE.md, session-records/WEB-1-SCRATCH-PAPER.md,
session-records/WEB-2-SCRATCH-PAPER-SYNC.md (incl. its three addenda), session-records/
WEB-3-LINK-DUMP-UI.md, Hibana-Quick-Notebook-Expansion/docs/SPEC.md (§6.4 + §6.5 + §9 + §10)
+ prompts/WEB-4.md. Work in assadigit/hibana-source, branch main; credentials come from the
session prompt, never committed (the classic token is DEAD — use the fine-grained PAT).

SESSION WEB-4 — LINK METADATA, SECURITY, AND COMPLETE WEB VERIFICATION (the web track's
close-out; the desktop track follows).

Context: WEB-3 shipped the Link Dump's surface + the account-level store (migration 0082
link_dumps + users.link_dump_visible — LIVE-APPLY APPROVAL MAY STILL BE PENDING: check the
record's bottom ask + Changelogs §9; if the owner approved, run the Addendum-2 ritual
(bookmark:dev/bookmark:prod + node scripts/d1-migrate.mjs --db pm-app-dev|--db pm-app-prod
--name 0082_link_dumps) and verify /api/health answers schema 82 on BOTH workers BEFORE
anything else). The table already carries the metadata columns: title, favicon_url,
thumb_url (nullable), meta_status ('pending'|'fetched'|'failed'). The route is
/api/linkdump (GET/POST/DELETE/:id/POST /clear); the fragment is linkdump-helpers.ts; the
controller is linkdump.js (the ld-* class family, data-ld-* attrs); the delta scope is
'linkdump' (eleventh, appended LAST — D-W3-3).

Goal: the rich preview (SPEC §6.4, approved level C) + the security hardening (SPEC §6.5)
+ the complete web verification pass (the pack's §10 Delivery acceptance for the web half).

Metadata retrieval — ONLY if the existing stack supports it SAFELY (SPEC §6.5's own gate:
"If the current application has no safe server-side metadata-fetch mechanism, do not
introduce an unsafe shortcut. Implement capture and fallback previews first, then document
a secure metadata strategy consistent with the backend architecture." The Workers/Node
portable codebase has NO fetch-level IP-inspection seam today — evaluate honestly against
the spec's requirements: loopback/private/link-local/multicast/reserved-range blocking,
redirect revalidation, DNS-rebinding resistance, strict timeouts, size + content-type
limits; a Workers fetch cannot resolve/inspect destination IPs, so a SPEC-compliant
server-side fetch may be IMPOSSIBLE on the Workers path — if so, SHIP THE LIMITATION:
keep the URL/domain fallback (WEB-3's, already green), write the documented safe-future-
path (a Node-side metadata worker or a trusted third-party extractor), and DO NOT weaken
security to satisfy rich previews. That outcome is SPEC-compliant by its own words).
If a safe path EXISTS on the Node adapter only, consider a feature-flagged fetcher that
runs where the seam exists — but never break the Workers deploy.

Whatever ships: capture must stay independent of metadata success (the row saves first,
meta_status moves async; a failure writes 'failed' and the fallback preview stands —
SPEC §6.4's "Metadata failure must not prevent saving"). Untrusted-data law: title/
description/image URLs are data, never HTML; escape everything; validate any favicon/
thumbnail URL is http(s) before rendering; NO remote HTML into the app; no broken image
placeholders (the fragment hides the img row when meta is absent).

The verification pass (SPEC §10's web Delivery rows): the FULL web acceptance matrix —
every Link Dump row incl. the WEB-3-deferred ones (rich preview when available / metadata
untrusted / SSRF tests if the fetcher ships), the §9 edge states (empty collection, long
title/domain/URL, metadata loading/success/failure, no thumbnail/favicon, offline
addition/deletion, sync retry/conflict), regression ×2 consecutive (npm run verify + the
pinned families + s1ld + s0nn), cache-bust discipline (any touched carrier bumps ?v= +
sw VERSION (currently hibana-v493) + the ladder pins), i18n parity, and the desktop
handoff checklist (the eleven-scope vocabulary, the fragment's shape, the queue ops —
what DESKTOP-1..3 need from the web side).

Session end (mandatory): commit+push with the <area>: <change> — <why> format; write
session-records/WEB-4-FINAL-VERIFICATION.md (files changed, exact commands + results,
acceptance vs SPEC §10 — claim ONLY what is tested, name the shipped limitation honestly
if the safe-fetch verdict is "not on Workers"); update Changelogs/DECISIONS (the metadata
strategy decision + any new idempotency/security decisions); watch CI on the push (the
WEB-2 lesson — the visual baseline may need a re-pin if the dashboard grew); end with the
complete self-contained DESKTOP-1 prompt (the desktop recon + island refresh plan) and
STOP. Do not start DESKTOP-1. Do not touch the desktop repo.
```

## Addendum (same session, pushed after the record above): the CI catch — two gates, both the feature

The push (c6f47f20) went red on CI in TWO jobs: the `ci` job's **bundle-size check** (queue.js grew 56.3% past the 25% threshold — the three linkdump offline ops with their inherited retry-law blocks are ~2.4KB of legitimate feature) and the `e2e (2)` shard's **dashboard visual baseline** (the dashboard grew 1280×1903 → 1280×1981 — the Link Dump section below the sticky carousel IS the feature, the same class as WEB-2's 435px paper re-pin). The S59b guard skipped the deploy — live never carried anything broken.

The fix (1478c4bd): the bundle baseline updated through the check's own `--update-baseline` path (total 2864588→2977291 bytes, 78 files) + the dashboard baseline re-pinned via `--update-snapshots` (the other three pages byte-identical). Verified locally: `check-bundle-size` PASS on the new baseline + `screenshots.spec` 4/4 on BOTH the update run and the compare run. The honest note repeated from WEB-1/WEB-2: the session's local battery did not include the visual suite or the bundle gate — CI is the gate that catches it, and it did.

**The next CI run on 1478c4bd is the live gate to watch** (the WEB-2 pattern: if it goes green, CD deploys the WEB-3 worker; the 0082 live apply stays owner-gated — the approval ask above stands).

## Addendum 2 (same session): the owner approved 0082 — the live apply, done

The owner replied "APPROVE approve 0082" (option A) in writing, this session. The ritual, executed exactly as WEB-2's Addendum-2 established it:

**Bookmarks (Changelogs §4/§9):** `npm run bookmark:dev` + `npm run bookmark:prod` — dev `00001cbc-00000000-0000514e-197e26e92fba3ca9fe25e5388563955b`, prod `00003b55-0000000e-0000514e-26a14fcaa8add981077d3eb784d7860b`, both at schema 81 (pre-apply).

**Apply via the repo's runner** `scripts/d1-migrate.mjs` (NOT `wrangler d1 migrations apply` — the S08/S253-established path; the runner applies ONE named file + registers it in `d1_migrations`): `node scripts/d1-migrate.mjs --db pm-app-dev --name 0082_link_dumps` then `--db pm-app-prod`. Both answered `statements executed` + `DONE` (4070 migration bytes).

**Verified:**
- `d1_migrations` = **82 rows on BOTH** DBs.
- `link_dumps` born **empty (0 rows)** with the exact **10 columns** (id, user_id, url, domain, title, favicon_url, thumb_url, meta_status, created_at, updated_at) PRAGMA-verified on BOTH.
- `users.link_dump_visible` present, every existing user defaulted **1** (6 dev / 8 prod) — no backfill needed.
- `/api/health` answers **schema 82 on BOTH workers** (hibana.ir + the dev worker).
- `/api/linkdump` unauthenticated → **401 on BOTH workers** (the route is deployed + auth-gated; the WEB-3 code landed on the worker with the earlier CD).
- The additive order held: the table existed BEFORE the full WEB-3 static deploy (still pending CI at apply time — the route 401s but `sw.js` still served v492 and the linkdump assets 404'd; see Addendum 3 for the close-out).

**Token handling:** the Cloudflare token rode `.secrets.env` (gitignored forever, verified by `git check-ignore`) + the process env only; never printed, never committed; the file is deleted at session close.

**The one extra CI catch this addendum round:** CI on `1478c4bd` failed ONLY the precache-size gate (2445 KB raw vs the 2444 KB budget — the WEB-3 manifest entries are the feature). The gate's own documented path applied (b37f9050): `BUDGET_BYTES` 2444→2445 with the WEB-3 written reason; bundle-size + cache-bust + the touched families (76/76) re-verified locally. The deploy's next candidate.

## Addendum 3 (same session): the deploy went out + the live verification

CI went **GREEN on `b37f9050`** (the precache-budget fix — the `ci` job green, both e2e shards green) and **CD deployed the current head**. The live checks (2026-12-27):

- `/api/health` → **schema 82 on BOTH workers** (hibana.ir + the dev worker) — the 0082 table + column landed before the worker that fully uses them (the additive order held across the whole chain).
- `/api/linkdump` unauthenticated → **401 on BOTH workers** (the route deployed + auth-gated; T6 + Zod behind it — proven in the vitest battery).
- The service worker on live serves **hibana-v493** — the session's exact build; `linkdump.js?v=1` + `linkdump.css?v=1` both answer **200** (the CSS body carries the ld-* family — 30 occurrences), `queue.js?v=5` + `app.js?v=237` + `i18n-en.js?v=130` all **200**, and the OLD `queue.js?v=4` still answers **200** (cache-safe, no broken references).
- The served dashboard (`https://hibana.ir/dashboard`, the extensionless route) carries **both new asset tags** (`linkdump.css?v=1` + `linkdump.js?v=1`) beside the Scratch Paper's pair.

One open item, carried from WEB-2's Addendum 3 unchanged: the real-account end-to-end probe (login → paste → live save → reload) could not complete — the credentials in the session prompt are rejected by the LIVE login (`invalid_credentials`, tried once as email and once as username, then stopped to respect the live rate limiter; the same finding WEB-2 recorded — the password appears rotated). The account-level capture/reload path itself is proven ×2 on the real local Node server (the LD-1 e2e's reload persistence + the whole 44-test route battery against the same code + the same migration), and every deployable signal above is green — but the signed-in live click-through still needs the owner: sign in on hibana.ir, paste one link in the Link Dump, reload, and see the link come back from the account.
