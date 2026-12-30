# WEB-13 — The finalization report (the session-closing audit)

> Agents: read AGENTS.md in the repo root first, and follow it for this whole task.

**Session:** the WEB-13 unified round — the 13-item spec on the web (v0.4.1.102) +
the desktop twin (v0.1.121→0.1.123-desktop) — executed 2026-12-30.
**Spec:** the owner's pasted WEB-13 spec (the session attachment); the web half's
record is `session-records/WEB-13-UNIFIED-ROUND.md`; the desktop half's is
`docs/desktop/RECON.md` §96 in hibana-desktop.

## The requirement-by-requirement status (the spec's 13 items + the desktop-only pair)

| # | Item | Status |
|---|---|---|
| 1 | The scratch paper's own font sizing | **Done and verified live** (the modal's group byte-twins; both sides) |
| 2 | The size ladder re-scaled m/l/xl/xxl (sticky + paper) | **Done and verified live** ('s' retired; the walls moved both sides) |
| 3 | The font cull (5 legacy Latin + pen-script + Digi Ein-Ghaf) | **Done and verified live** (the island 154→146 files; the dicts in lockstep) |
| 4 | The desktop font heartattack | **Done in code, verified by battery** — the root diagnosed from the wails v2.17.0 source's own documented hang class + the proven missing cache stamp (the Windows WebView2 layer cannot run in this Linux sandbox; the live repro is the owner's next real-machine use). The fix: the desktop's Lane A cache belt + the island's fetch-ahead kick (both sides) |
| 5 | The compose field keeps the app face | **Done and verified live** (pinned by the differential) |
| 6 | The bounded paper (no scroll, area cap) | **Done and verified live** (the beforeinput gate + the paste/drop trim + the quiet hint; the m11 arm green) |
| 7 | Kill the optgroup headings | **Done and verified live** (flat lists both sides) |
| 8 | The thinner/stronger paper border | **Done in code** — measured from the written words + the local render (the owner's floating.png never existed in either repo — the honest amendment; the owner's eyeball pending) |
| 9 | The projects-tasks bottom breathing | **Done in code** — same honest amendment (56565656.png never existed) |
| 10 | The desktop update modal's proactive pop | **Done in code, verified by unit battery** (once per version; the memory in the Go mirror's `ui.update-pop` row — the sync's storage gate rejected the localStorage draft and the law shaped the design). The live old→new pop verifies on the owner's machine (v0.1.120+ apps now see v0.1.123) |
| 11 | The sticky drag-reorder on the dashboard | **Done and verified live** (the whiteboard's grammar on the dashboard cards; the desktop twin green in the S22 battery) |
| 12 | The Dashboard settings tab (every module + submodule, toggle + drag) | **Done and verified live** (the splice retired with the 0022 guard; the notebook children's own order; the e2e + the probes green after the rename catch) |
| 13 | The paper editor's left/right padding | **Done in code** — the honest amendment as #8 |

**Milestones:** M1 the web round ✅ · M2 the island re-pin ✅ · M3 the Go twins ✅
(byte-exact, the m11/settings/notes differentials green ×2) · M4 the desktop-only
items ✅ · M5 the release ladder ✅ (CI ×2 green both repos; the --no-ff merge;
the autorelease; the releases published + digests; the records; the workers
re-probed).

## The deliverables

- **Web:** v0.4.1.102 live on hibana.ir + dev (sw v507, schema 89, both healthy);
  the GitHub release published; `hibana.0.4.1.102.zip` (2,130 files, integrity
  OK) in the session's download folder.
- **Desktop:** v0.1.123-desktop published (installer + portable + checksums.txt,
  sha256 digests verified); the merge `a756c44` + the probe fix `0db9100` on
  main, CI ×2 green.
- **The DB:** migration 0089 applied to dev + prod with the full ritual (the
  prod Time Travel bookmark `00003cfd-00000000-00005151-83acc7a2f330ca4fafeaf498695088ff`
  recorded in Changelogs §9); the byte-level proof run offline on both
  (pre-existing bytes identical; the new columns exactly the defaults).
- **The records:** the web session record (incl. the tail), Changelogs §1/§9
  rows; the desktop RECON §96 + the worklog rotation.

## The verification evidence

- Web: `npm run verify` green under TZ=UTC (tsc + eslint + 1,716 tests + the
  build + portability + fn-shape + import boundaries); e2e green on the local
  Node server incl. the regenerated dashboard baseline; CI green at `791c2f99`
  → CD deployed; live probes on both environments (login, the settings
  round-trip, the widget's `data-nb-paper-size` + the child order live).
- Desktop: go vet + gofmt + the full unit suite + the m11/settings/notes
  differentials at the island pin (byte-exact against the real web server,
  including the six new WEB-13 pref arms); the S18 airplane probe ALL PASS
  locally + in CI (attempt 2); the M25c probe fixed + green; CI ×2 green at
  the release heads.

## The commits (the preservation record)

- **Web `main` @ `1d810c50`** (`1d810c50d51dc20fc5911457c2c912b4cba9df6c`) —
  verified by `git ls-remote`: `refs/heads/main` matches the local HEAD
  exactly. The round's chain: `de1fea2f` → `c9fdcc14` (v0.4.1.102) →
  `977d2c89` → `d89c4293` → `cd8bfb00` → `791c2f99` → `9a9b5ab9` →
  `1d810c50`, all reachable from origin/main. (A PARALLEL session's WEB-14
  commits ride on top of mine — untouched by this session, rebased around
  cleanly.)
- **Desktop `main`:** my head `0db9100` (`0db91006…`), reachable from
  origin/main `df84b844` (the autorelease bot's 0.1.123 bump — one commit
  ahead, not mine, verified). The merge `a756c44` + the three round commits +
  the records commit all reachable. The `web13-unified-round` branch pushed
  (local + remote) as the round's record.

## The unpreserved work (and why it is correct)

- `/tmp/prod0089/` (the pre/post SQL dumps of the PROD database) — carries real
  customer rows (incl. password hashes): committing or delivering them is
  FORBIDDEN by the repo's own rules. The durable recovery path is the Time
  Travel bookmark (the ID recorded in Changelogs §9, committed); the dumps'
  purpose (the byte-level proof) is recorded in the session record. Intentionally
  not preserved in git.
- The e2e/probe evidence dirs (`test-results/`, `/tmp/s18out`) — ephemeral;
  the verdicts live in the CI logs + the records.
- Nothing else: both working trees are clean, zero stashes, no detached
  commits, no subagent outputs pending.

## The remaining work (backlog, not this spec)

1. **The D1 integrity gate's blind spot** — `d1-verify-migration.mjs` cannot
   express an additive `ALTER` (a `SELECT *`-digest changes shape when a column
   is added, so every users-column migration since 0080 fails the gate). A
   future round should teach it the column-level proof this session ran offline.
2. **The owner's real-machine eyeballs** — the heartattack fix + the update
   modal's pop (Windows-only surfaces), and the four visual tweaks measured
   from words (items 8/9/13 + the border).
3. A parallel session is already building WEB-14 (typing sounds) on the web
   repo — its twin will follow the standing law in its own session.

## The verdict

**Current session: COMPLETE.** The WEB-13 spec's every item is built, tested,
committed, pushed, deployed, and released on both sides, with the two honest
limits recorded (the Windows-only live verification + the never-existing
screenshots).

**Overall program: COMPLETE for this spec.** No continuation session is
required for WEB-13 itself; the backlog items above are new rounds, not
unfinished work.

credentials used, not stored
