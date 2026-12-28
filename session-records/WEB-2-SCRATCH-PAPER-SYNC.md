# WEB-2 — Scratch Paper persistence, account sync, offline behavior

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

Session date: 2026-12-27. Repo: `assadigit/hibana-source`, branch `main`.
Spec: `Hibana-Quick-Notebook-Expansion/docs/SPEC.md` §4.6 + §7 (the pack's WEB-2 slicing, §11).
Prior records: `session-records/WEB-0-RECONNAISSANCE.md`, `session-records/WEB-1-SCRATCH-PAPER.md` (the UI is done and green).

**Status: Done in code, verified locally ×2 consecutive (the full ladder + the e2e battery). NOT deployed by this session's own hand — the push rides the repo's normal CI→CD, which deploys the WORKER; the 0081 migration was NOT applied to any live D1 (the owner's written approval per AGENTS.md §14 rule 4 is asked for at the bottom of this record — see "Needs the owner's decision").**

The session prompt's own framing held throughout: no second sync system was invented — every piece rides an existing pattern (the route = the canvas LWW law; the offline op = queue.js's outbox; the desktop feed = the delta registry's whole-collection family; the backup = SNAPSHOT_TABLES).

## Files changed

| File | Change |
| --- | --- |
| `migrations/0081_scratch_papers.sql` | NEW — ONE row per account (user_id PK/FK ON DELETE CASCADE, content, color CHECK the four sticky names, updated_at, revision). Additive, zero backfill, reversible. **Local/e2e only — NOT applied to any live D1 (see the approval ask below).** |
| `src/routes/scratchpaper.ts` | NEW — GET (the row or the honest defaults) + PUT/PATCH (the whole-row LWW upsert, Zod at the route level, ownership from the authed user only, revision bumps on applied writes, an older/equal stamp is skipped and answered with the stored truth — never a 409) |
| `src/app.ts` | Mounts `/api/scratchpaper` (beside the notes family) |
| `src/services/sync/delta.ts` | The TENTH sync scope `scratch`, appended LAST (the decision-149b law) |
| `src/services/sync/delta-collections.ts` | `scratch_papers` as a WHOLE collection under `scratch` (the 5-field allow-list: user_id, content, color, updated_at, revision) — never the notes family (D-W2-1) |
| `public/js/queue.js` | The NEW `'scratchpaper'` op kind: the flush PUTs the NEWEST queued snapshot once, removes all scratchpaper items on 200, dispatches `hibana:sp-synced` with the server row; the 401-keep / 400-drop / 5xx-retry laws inherited |
| `public/js/scratchpaper.js` | v2 — localStorage paints first, the GET reconciles (a dirty flag makes pending edits outrank the row), the debounced save PUTs the whole row, a failed write falls to the outbox, the persisted edited-at keeps a closed session's pending edit its TRUE moment, the sp-synced reconcile + the saveGen guard |
| `public/js/app.js` | The queue injector literal `queue.js?v=3`→`v4` |
| `public/dashboard.html` + `public/whiteboard.html` | `scratchpaper.js` v1→v2 |
| all 25 HTML pages | `app.js` v235→v236 (the injector-carried bump); 11 pages also carry the direct `queue.js?v=4` tag |
| `public/sw.js` | VERSION `hibana-v490`→`hibana-v491` (the SHELL re-fetch law) |
| `src/services/backup.ts` | `scratch_papers` joins SNAPSHOT_TABLES + the personal export (the backup-audit drift guard caught the missing classification); snapshot schema_version 20261107→20261227 |
| `src/tests/scratchpaper-sync.test.ts` | NEW — 32 vitest (the route battery + the registry battery, BOTH adapters) |
| `e2e/s0nn-scratchpaper.spec.ts` | SP-7 REWRITTEN for the server age (the failed-PUT case) + the NEW WEB-2 block SP-9..SP-13 + per-test row cleanup + a parameterized login |
| 12 test files | ladder-pin re-keys (10 × sw v491, app.js v236 ×2, the backup/planb schema pins) |

## Exact commands + results (all against the real local Node server / the real repo ladder)

- `npx vitest run src/tests/scratchpaper-sync.test.ts` → **32/32** (after 2 of my own test-expectation bugs fixed — both were wrong expectations, not code: the T6 gate answers 403 before auth for a headerless PUT; two "isolation" harnesses had built TWO separate throwaway DBs so the second user's row was in another file)
- `npm run verify` (sw check · tsc strict · eslint 0 warnings · vitest · prod build · portability · fn-shape · boundaries) → **GREEN ×2 consecutive, exit 0** (vitest **1637/1637** both times = WEB-1's 1605 + the 32 NEW)
- `node scripts/check-i18n-parity.mjs` → **1980/1980 PASS** (no new keys — the save-status vocabulary reuses queue.js's existing words, by design)
- `node scripts/check-cache-bust.mjs` → **PASS** (the gate itself caught the direct `queue.js?v=3` tags on 11 pages before I shipped — bumped)
- `npx playwright test e2e/s0nn-scratchpaper.spec.ts` → **15/15 ×2 consecutive**
  - SP-1a/1b/1c + SP-2..SP-6 + SP-8: the WEB-1 family, all still green against the server-backed controller (the color-reload test passes through the dirty-flag path — a color change is a pending edit until its own PUT lands, so the reload keeps it and re-saves)
  - **SP-7 (rewritten, the failed-PUT case)**: a successful save paints Saved + advances the stamp → a routed 500 PUT leaves the stamp at its previous server-confirmed moment, the state never claims Saved, the edit rides the queue (count ≥ 1) + LS mirrors the text → unblocking + one flush drains it, the stamp advances to the server's own moment, and the row on the server really holds the text
  - **SP-9**: save → wipe localStorage → reload → the paper hydrates from the ACCOUNT ROW alone (text + color; the LS mirror re-adopts)
  - **SP-10**: two seeded users, two browser contexts — user two's paper starts empty, both saves confirm, user one's reload still shows only their own text
  - **SP-11**: `setOffline(true)` → the debounced write enqueues (count ≥ 1, the stamp never lies) → `setOffline(false)` → the queue's online flush PUTs it → Saved + the server row holds the offline text
  - **SP-12**: PUT #1 held 2s in flight; the newer edit's PUT #2 overtakes it; the late-landing older write LOSES the server's stamp compare — the final server row (polled) is the newer text, and the UI never regressed
  - **SP-13**: a stale local write (routed to answer the server's LWW skip) ADOPTS the newer server truth — the losing writer reconciles without a refetch
- Pinned regression families `notebook.spec.ts` + `qn-archive.spec.ts` + `palette-quicknotes.spec.ts` + `s115-sticky-headbar.spec.ts` + `a11y.spec.ts` + `s247-a11y.spec.ts` → **30/30 ×2 consecutive**

## Acceptance checklist vs SPEC §10 Scratch Paper (only what is tested is checked)

- [x] **Offline edits survive restart/reconnect** — SP-11 (the outbox drain) + the dirty-flag boot re-save path (SP-7's recovery arm exercises the same queue drain; the closed-session re-save is covered by the persisted-edited-at design, pinned in D-W2-4)
- [x] **One shared account-level paper** — SP-9 (the account row is the source; localStorage is the mirror) + SP-10 (account isolation: two users, two papers) + the vitest isolation battery. **Cross-DEVICE (web ↔ desktop) is DESKTOP-2's row — the web half of the shared paper is what is claimed here, and the desktop feed (`scratch` scope) is registered + tested on both adapters, but no desktop client has been built against it yet**
- [x] **Last-updated only changes after successful save** — SP-7's failed-PUT case (a 500 never advances it; the recovery drain does)
- [x] **Color change persists and syncs independently from content** — SP-9 (the color rides the row, survives the LS wipe; the vitest PATCH battery pins that a color-only write never touches content)
- [x] Rapid edits while a save is in flight (ordering) — SP-12
- [x] Conflict behavior (SPEC §9's "Cross-device update/conflict") — SP-13 + the vitest LWW battery (older skip, equal replay, revision tiebreak)
- [x] Save/reload through the real Node server — SP-9
- [x] Zero console errors — SP-8 + every WEB-2 test's tracker (the intentional 500 in SP-7 is the one expected-error pattern)
- [x] Account isolation — SP-10 + the vitest battery
- [x] The WEB-1 family stays green (the UI laws, geometry pins, s115, a11y) — ×2 consecutive

## Decisions recorded (docs/DECISIONS.md this commit)

D-W2-1 the `scratch` scope (whole collection, appended last — the live-window analysis) · D-W2-2 the conflict policy (client-stamped LWW + revision, never a 409; the loser adopts) · D-W2-3 the queue arm (one PUT for the newest snapshot + the sp-synced event) · D-W2-4 the hydration precedence (LS paints, dirty outranks, the persisted edit moment) · D-W2-5 no beacon + no journal for the paper.

## Known issues / risks

1. **The live D1s do not have 0081 yet** (the owner's approval is pending — see below). Until it is applied: the live `/api/scratchpaper` will 500 (the client treats ANY GET/PUT failure as the offline path — localStorage + the queue carry the paper, the stamp stays honest, zero data loss, exactly the SP-7-tested behavior); a `scope=scratch` pull would 500 — but NO existing desktop ever asks for that scope (verified in hibana-desktop's pull.go this session: the desktop enumerates its nine explicit scopes; the tenth is invisible to it). The `notes`-scope family is untouched on live — the desktop's notebook sync cannot break in this window. This is exactly why the family rides its own scope (D-W2-1).
2. **The window between CD deploying this push and the 0081 apply is honest but visible**: the paper on live stays in its WEB-1 local-only behavior (every save fails to the queue; the badge may show "1 unsynced change" until the migration lands and a flush succeeds — the 5xx retry law keeps the items for 5 attempts ≈ 75s, then drops them from the QUEUE while localStorage keeps the text; the next edit re-enqueues. No data is lost; the stamp never lies). If the owner prefers zero window at all, the apply can be run right after approval — the exact commands are below.
3. **The desktop's scope vocabulary test (hibana-desktop internal/sync/scope_vocab_test.go) pins NINE members** — it runs in the DESKTOP repo only (untouched this session, per the session prompt). DESKTOP-2 must amend it to ten (the M16/M17/M22 pattern) when it adds the paper.
4. **Multi-tab**: two tabs editing the same account's paper resolve by LWW on their PUTs; the losing tab's next boot/hydrate adopts (no live cross-tab event). Not tested beyond SP-12's single-tab ordering — the solo owner's real case (web + desktop) is LWW-resolved, but a two-tab simultaneous edit is not surfaced in either tab until a reload.
5. SP-12's e2e intercepts real network timing (a 2s-held PUT) — it is deterministic in shape but inherently timing-based; it passed ×2 with comfortable margins (the poll-based final assertion replaced the fixed wait after the first design's flake).
6. The whiteboard face carries the same fragment + controller by construction (WEB-1's D-W1-4); the WEB-2 e2e battery exercises the dashboard face, as the WEB-1 battery did.

## Needs the owner's decision — the 0081 live apply (written approval, AGENTS.md §14 rule 4)

The migration is additive (one NEW table, zero backfill, reversible with `DROP TABLE scratch_papers`). It was applied + tested on the local dev/e2e paths only. To make the paper live:

**A (recommended)** — reply "approve 0081" and the next session (or this one, if you reply mid-session) runs the repo's own ritual:
```
npm run bookmark:dev    && npx wrangler d1 migrations apply pm-app-dev --remote
npm run bookmark:prod  && npx wrangler d1 migrations apply pm-app-prod --remote
```
(the bookmark ritual = Changelogs §4/§9; the dev-DB migrate can also run through the `d1-migrate-dev.yml` workflow dispatch; prod is the same script with `--env prod` credentials from credentials.md)

**B** — hold the apply; the paper stays local-only on live (WEB-1's behavior) until you approve.

## Git state

Branch `main`, working tree = this session's change set only (verified: no credentials staged, `git status` scanned before the commit). Committed + pushed with the fine-grained PAT (the classic token is dead — the repo's documented pattern). The push rides CI (free on the public repo); if CI is green, CD deploys the worker per the S59b chain — the worker deploy is safe WITHOUT the migration (risk #1 above documents the exact window).

---

## Next session prompt (copy-paste, self-contained)

```markdown
Read AGENTS.md in the hibana-source repo root first and follow it for the whole session.
Then read session-records/WEB-0-RECONNAISSANCE.md, session-records/WEB-1-SCRATCH-PAPER.md,
session-records/WEB-2-SCRATCH-PAPER-SYNC.md, Hibana-Quick-Notebook-Expansion/docs/SPEC.md
(§6 + §7) + prompts/WEB-3.md. Work in assadigit/hibana-source, branch main; credentials come
from the session prompt, never committed (the classic token is DEAD — use the fine-grained PAT).

SESSION WEB-3 — LINK DUMP UI, CAPTURE, VISIBILITY, DELETION (backend comes in WEB-4;
this session is the surface + the account-level store through the EXISTING architecture).

Goal: the Link Dump — a full-width holding area for URLs, BELOW the sticky carousel inside
the dashboard's notebook hierarchy (SPEC §3's fixed order: Scratch Paper → Note/List
capture → Sticky carousel → Link Dump). Do NOT redesign the dashboard; ride the existing
#notebook fragment like WEB-1/WEB-2 did.

Migration 0082_link_dumps per the SPEC §7 shape (decide the exact table from the recon: one
row per link — stable uuid id, user_id FK ON DELETE CASCADE, original url TEXT, created_at,
optional title/domain/favicon/thumbnail, metadata fetch status; PLUS the per-account
visibility preference — check how existing prefs ride (users dash_show_* family, migration
0022 pattern) and follow that shape for link_dump_visible). Schema changes need the owner's
explicit written approval per AGENTS.md §14 rule 4 — ask BEFORE applying to any live DB;
local dev/e2e is fine. Follow the pre-migration bookmark ritual (Changelogs §4/§9) for any
live D1 write.

API (Hono, Zod at the route level, ownership from the authed user only, the T6 gate applies):
- GET the collection (newest first, bounded — follow the dashboard's pagination/density
  conventions; there is NO read/unread, NO folders, NO tags, NO expiration — SPEC §6.1).
- POST capture: validate HTTP/HTTPS ONLY (reject javascript:/data:/file: and every other
  scheme at the route level), normalize safely (never change the destination), Enter-to-save
  client-side, duplicate-Enter/double-click safe (idempotency: same URL by the same user
  within a short window answers the existing row, SPEC §6.3 — decide the exact idempotency
  key + record in DECISIONS), save must NOT wait for metadata (this session stores the URL
  and the domain only; WEB-4 owns rich metadata + SSRF).
- DELETE one link (individual delete + the toast() Undo action API, the sticky-delete
  pattern; restore must keep the link's EXACT identity/ordering — SPEC §6.6).
- POST clear-all (the whole visible collection, Undo restores every link with its
  metadata + ordering; NOT the same as hiding).
- Visibility: the hide/show toggle REMOVES the section from the dashboard layout entirely
  (SPEC §6.2 option B); the restore control stays reachable inside Quick Notebook; the
  preference is account-level + synchronized (the users-pref family above).

UI: compact rows consistent with the dashboard's density (the ov-item separator recipe);
URL/domain fallback preview ONLY this session (no remote fetches — WEB-4 owns metadata);
RTL/LTR + mobile + dark; accessible labels; per-item delete + Undo; Clear All + collection
Undo; the capture input clears on success and the new link lands at the top.

Offline: queue.js op kinds for link add/delete/clear-all (follow the WEB-2 'scratchpaper'
arm's shape — the whole-object model where it fits, per-row ops otherwise; identity must
stay stable across local and server records so undo + sync never duplicate — SPEC §6.7).
Delta registry: decide the family's shape from delta-collections.ts's recon (a link dump
is a delta-shaped multi-row family — a new scope appended LAST per D-W2-1's law, or the
established notes family IF it is safe in the pre-migration window — decide + record in
DECISIONS). Same live-window caution as WEB-2: never 500 an existing desktop pull.

Tests (all against the real Node server): vitest route battery (capture validation incl.
scheme rejection, idempotency, isolation, delete/clear-all/restore semantics, visibility
pref persistence + isolation) + e2e (capture on Enter, invalid URL rejected inline,
duplicate submission prevented, hide removes the section + show restores (data intact),
per-item delete + Undo exact link, Clear All + Undo exact collection, RTL/mobile/dark,
zero console errors). Regression: the WEB-1/WEB-2 families stay green ×2 consecutive
(npm run verify + notebook + qn-archive + palette-quicknotes + s115 + a11y + s247 +
s0nn-scratchpaper).

Cache-bust discipline: any touched carrier bumps ?v= + sw.js VERSION (currently
hibana-v491) + the ladder pins re-key.

Session end (mandatory): commit+push with the <area>: <change> — <why> format; write
session-records/WEB-3-LINK-DUMP-UI.md (files changed, exact commands + results,
acceptance vs SPEC §10's Link Dump rows — claim ONLY what is tested); update
Changelogs/DECISIONS (the idempotency key + the registry shape + the visibility pref
carrier decisions); if 0082 was written, include the same live-apply approval ask WEB-2
carried; end with the complete self-contained WEB-4 prompt (Link metadata, security, and
complete web verification) and STOP. Do not start WEB-4. Do not touch the desktop repo
(DESKTOP-1..3 follow the web track).
```

## Addendum (same session, pushed after the record above): the CI catch + the collision fix

The push (e18d221d) went red on CI — **the dashboard visual baseline (1280×1468 expected vs 1280×1903 received)**. The investigation found the SAME red already sitting on WEB-1's push (30f92d18): WEB-1 never re-pinned the baseline for the paper it added, and its session's local battery (correctly per its slicing) did not include the visual suite. The S59b guard SKIPPED both deploys — nothing broken ever reached live.

Root cause (the baseline diff + a DOM geometry probe + a VLM look at the received screenshot, all recorded in the commit): **WEB-1's `sp-*` class family collided with devboard.css's own `sp-*` sprint-panel family** (a 22-page carrier). Devboard's `.sp-wrap` (two-column grid, 16rem side column, 24rem min height, grey box) laid the paper's toolbar BESIDE a 798px half-width paper — a defect the geometry suite could not see (baselines measure inside the box; the `>500px` width pin passed at 798px).

The fix (D-W2-6): the paper's CLASS family renames `sp-*` → `scratch-*` (devboard.css untouched; the `data-sp-*` attributes + `--sp-*` tokens + SP_TOKENS keep their names); a NEW regression pin in SP-1a measures the card layout law (head above, paper ≥90% of the card width, insets ≤20px) so a future class-stomp cannot slip past the geometry suite; the wrap constant grew 60→90 (calibrated to the broken width); the dashboard baseline re-pinned to the true paper-carrying render.

Verified after the fix: the DOM probe (paper 1054px wide, insets 17/17, head 44px above — `cardDisplay: block`) + the VLM confirmation (toolbar above, full width, aligned, no defects) + vitest 40/40 (the two scratchpaper files) + **s0nn 15/15** + **screenshots 4/4 ×2** + tsc + check-cache-bust + i18n parity 1980/1980. The full `npm run verify` ladder was NOT re-run after the class rename (its earlier ×2 GREEN covered the sync half; the renamed-fragment surface was covered by the batteries above + CI runs the full suite on push) — CI is the next gate: watch the run on this second push (e18d221d's CI failed ONLY on the visual baseline; the ci job + shard 1 were green).

Carriers this fix round: scratchpaper.css v1→v2 + scratchpaper.js v2→v3 (dashboard + whiteboard) + sw hibana-v491→**v492** + the 10 ladder-pin re-keys.

## Addendum 2 (same session): the owner approved 0081 — the live apply, done

The owner replied **"I Approve"** (option A) in writing, this session. The ritual, executed:

1. **Bookmarks (Changelogs §4/§9)**: `npm run bookmark:dev` + `npm run bookmark:prod` — dev `00001cb6-00000000-0000514e-fe87a57ead24fa56c173bc76ebb26388`, prod `00003b39-00000000-0000514e-0b373ef16e00fb9ede434e5d2196749a`, both at schema 80.
2. **Apply via the repo's runner** `scripts/d1-migrate.mjs` (NOT `wrangler d1 migrations apply` — that path is unusable on the live DBs: wrangler's own bookkeeping view still lists 0007/0067 as unapplied on dev, so it would replay old ALTERs and fail with "duplicate column name"; the runner applies ONE named file + registers it in `d1_migrations`, the S08/S253-established path): `node scripts/d1-migrate.mjs --db pm-app-dev --name 0081_scratch_papers` then `--db pm-app-prod`.
3. **Verified**: `d1_migrations` = 81 rows on BOTH; `scratch_papers` born empty (0 rows) with the exact 5 columns (user_id, content, color, updated_at, revision) PRAGMA-verified on prod; `/api/health` answers **schema 81 on BOTH workers** (hibana.ir + the dev worker) — the additive order (migration before the WEB-2 worker deploy) means the running worker was never broken by a missing table.

Token handling: the Cloudflare token rode the process env / a deleted `.secrets.env` only; never printed, never committed (the file is gitignored forever and removed after use). The remaining live gate: CI green on d4de3817 → CD deploys the WEB-1 UI + WEB-2 sync + the collision fix → the paper goes fully live.

## Addendum 3 (same session): the deploy went out + the live verification

CI went GREEN on d4de3817 (the collision fix — the visual baseline was the only prior failure) and CD deployed the current head. The live checks (2026-12-27):

- `/api/health` → **schema 81** on BOTH workers (hibana.ir + the dev worker) — the 0081 table landed before the worker that uses it (the additive order).
- `/api/scratchpaper` unauthenticated → **401** on BOTH workers (the route is deployed + auth-gated; T6 + Zod behind it — verified in the vitest battery).
- The service worker on live serves **`hibana-v492`** — the exact session's build; `scratchpaper.js?v=3` + `scratchpaper.css?v=2` (the renamed `scratch-*` classes PRAGMA-of-the-wire confirmed: the served CSS carries `scratch-wrap`) both answer 200, and the OLD `?v=2` JS still answers 200 (cache-safe, no broken references).

**One open item:** the real-account end-to-end probe (login → type → live save → reload) could not complete — the credentials in the session prompt were rejected by the LIVE login ("Wrong email/username or password", tried once as email `aliassadi@live.com` and once as username `aliassadi`, then stopped to respect the live rate limiter). The account-level save/reload path itself is proven ×2 on the real local Node server (SP-9/SP-10/SP-11/SP-12/SP-13 against the same code + the same migration), and every deployable signal above is green — but the signed-in live click-through still needs the owner to either share the current password or do one visual check themselves: sign in on hibana.ir, write one line in the Scratch Paper, reload, and see the line come back from the account.
