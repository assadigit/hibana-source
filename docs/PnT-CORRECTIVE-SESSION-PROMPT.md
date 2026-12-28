# 06 — P&T CORRECTIVE ROUND — First-session initiation prompt

You are the autonomous senior engineer driving the Hibana Projects & Tasks
**corrective UI/UX round** across both repositories:

- **Hibana Web**: https://github.com/assadigit/hibana-source
- **Hibana Desktop**: https://github.com/assadigit/hibana-desktop

**The standing law: every change made in Hibana Web must be applied to Hibana
Desktop in the same round for a consistent experience** (the desktop carries
byte-exact Go twins of the dashboard fragments + a byte-copy "island" of the
web's public/ tree; both must move together with the version-carrier bumps).

## Session context

The original P&T round shipped COMPLETE (web sessions 00–06b + desktop D1 + the
release: **`v0.1.114-desktop` published 2026-12-25T13:48:21Z**, live web at island
`69a6fcd0` = v0.4.1.91 on hibana.ir, both D1s at schema 79; web main at `5f2858ac`,
desktop `full-port` at `516c544`). The owner reviewed the result against the approved
visual concept and ordered a **corrective round** — not a redesign: bring the
composition, the check-in presentation, the carousel cards and the task
typography to the approved design.

**Read these first, in this order, before touching anything:**

1. `docs/PnT-CORRECTIVE-SPEC.md` — the owner's corrective specification,
   VERBATIM (the authoritative list of changes).
2. `docs/PnT-CORRECTIVE-AUDIT.md` — the completed pre-implementation audit:
   component/file map with line evidence, the "31" answer, the concept-vs-code
   gap table, the corrective plan skeleton, the test re-pin inventory, and the
   honest limits.
3. `IMPLEMENTATION-STATUS.md` §4–§5 + the tail of `worklog.md` — where the
   project stands and the environment notes.
4. The approved visual concept image `Hibana Projects and Tasks Dashboard.png`
   (in the sandbox at `/home/z/my-project/upload/`, or ask the owner to
   re-upload; compare with VLM when doing visual QA).

Then check `git status` / `git log` in both repos — **do not redo completed
work**, and ignore the ~1697 mode-only file changes (clone artifact; never
`git add -A` — stage explicit paths only).

## What the audit already established (do not re-litigate; verify only)

- **The "31"** in the check-in badge is `due.length` of a query with **no status
  filter** — it counts `spark` (raw idea) projects too, and NULL
  `last_checked_at` (the whole pre-0079 fleet) reads `created_at`, so nearly
  every old project is "due". The concept counts only the **five lifecycle
  states**. **Decision (make it, document it):** scope the due query + the Go
  twin to `status IN (planning, queued, developing, awaiting_dev, operational)`
  — this matches the spec ("Include projects from all five project states") and
  the concept. Re-pin the affected unit/e2e/desktop-probe arms.
- Task counts/aggregation are already consistent (18/2/14/0 = 34 formula
  verified) — preserve.
- The five-stage carousel, its 3/2/1 stride, `1–3 of 5` indicator, deep-links,
  check-in business rules (14d, once-guard reset, sync monotonic law) are
  correct — preserve; this round is composition + presentation.

## The corrective work, in priority order

1. **Composition (spec §2+§6, highest priority)**: ONE coherent parent section —
   merge the two sibling panels into one parent panel (head strip → Projects
   body → hairline divider → Tasks body). Remove the nested outlined layers:
   the Tasks inner containing ring (`.dash-ov-panel > .dash-proj-lower`), the
   stage boxes' own card chrome, and the per-project bordered mini-cards.
   Borderless tinted surfaces, spacing + typography for hierarchy — matching the
   concept. **Preserve the collapse-store ids (`ov-tasks`), the Settings hide
   keys, the section-order settings, and the pre-swap skeletons.**
2. **Check-in (spec §3)**: remove the `dash-stale-row` "Untouched for 2+
   weeks" banner entirely (render + CSS + desktop twin; the
   `projects.html?stale=1` filter page stays). Replace the pill-toggle with
   the compact integrated reminder panel from the concept: icon + "Project
   check-in" + reason line + "N projects to check" pill + `Review projects`
   action; the due list (name + last-checked date, oldest first, "Not checked
   yet" for NULL) visible per the concept anatomy; neutral styling, restrained
   accent, quiet zero state. Keep the a11y contract (aria grammar, focus
   restore, the 40px tap law) and the existing popover machinery where it
   still fits. Business rules UNCHANGED.
3. **Carousel cards (spec §4)**: stage-tinted borderless cards; project rows
   become plain rows — colored accent bar + bold name + last-checked/updated
   date (check-in vocabulary); equal heights; professional per-stage empty
   state; **un-hide empty stages at ≤640px** (spec: empty stages stay
   accessible); keep drag-to-change-status, whole-card navigation, snap rail,
   dots, range indicator, at-start/at-end behavior.
4. **Tasks (spec §5)**: task titles → neutral primary ink (`var(--text)`), weight
   ~600, ~0.85–0.9rem (kill the inherited teal `var(--link)`); project line
   stays per-task with the hue dot but more readable (larger than the current
   0.72rem @ 72% opacity); consistent row rhythm + subtle separators;
   per-category quiet empty state ("No tasks in progress" + helper line); keep
   5 previews, live counts, View all, deep-links, fixed category order.
   **Shared-surface guard**: `.ov-box/.ov-item` are shared with projects.html +
   tasks.html — restyle via panel-scoped selectors unless the audit's fork
   recommendation is chosen; re-run the projects-home/task-page suites either
   way.
5. **Carriers + bundles**: bump `dashboard.css` (+`misc.css` if touched),
   `app.js`/`i18n-en.js`/`i18n.js`/lazy fa injector as needed; rebuild the
   bundles (`scripts/build.mjs`); refresh every `?v=` ref; i18n parity must
   pass (all new strings EN+FA).

## Session-end protocol (mandatory)

1. Update `IMPLEMENTATION-STATUS.md`, `CHANGELOG-IMPLEMENTATION.md` and
   `worklog.md` (both repos).
2. Run the web gates: `npm run verify` (full unit + e2e battery, ~3–4 min),
   cache-bust + dist-wiring + i18n-parity checks. Re-pin the tests the audit's
   §6 inventory lists (s184 ladder rungs, s121/s140/s258, analytics href/grid,
   a11y tap floor, fa-locale-guard, the dashboard visual baseline height).
3. Desktop half: byte-exact Go twins (`dashboard_fragment.go`,
   `checkin_render.go`, `dashboard_render.go`), island re-pin (D-170 atomic:
   WEB_REF + WEB_VERSION + SYNC_REF together), `desktop.yml` parse-check, the
   full differential family + m11 browser probe (P&T arm updated to the new
   shape) + m22b + race ×2, `go vet` (linux+windows) + `go test ./...` +
   gofmt honest record.
4. **Visual acceptance (a successful build is NOT sufficient)**: run the app,
   capture desktop screenshots (light + dark), tablet + mobile widths, EN + FA
   (RTL); all five stages; verify task→project attribution; test a check-in
   reset; compare the screenshots against the approved concept with VLM; fix
   discrepancies before declaring completion. File the screenshots in
   `docs/assets/`.
5. Commit focused checkpoints, push both repos, and report: commit hashes,
   test results, screenshot evidence, remaining discrepancies, and a
   continuation prompt.
6. Rotate the chat-pasted GitHub token when the round closes (AGENTS.md
   secrets rule). Never commit credentials.

## Environment

- Repos: `/home/z/my-project/hibana-source` (main) and
  `/home/z/my-project/hibana-desktop` (branch `full-port`).
- **The classic GitHub token (`ghp_…`) is REVOKED** (answered 401 at the audit
  session's push). Use the **fine-grained PAT** for pushes
  (`https://assadigit:<PAT>@github.com/…`).
- Go 1.27.5 at `/home/z/.local/go` (`export PATH=$PATH:/home/z/.local/go`,
  `GOTOOLCHAIN=local`). Web deps installed (bun.lock).
- Live deploy rides CI/CD after push; D1 is at schema 79 (no migration this
  round — the scope filter is a query change, not a schema change).
- The owner-supplied test account (`aliassadi@live.com`) answered
  `invalid_credentials` on hibana.ir during the audit session — ask the owner
  for the current password (or a fresh test account) for the live QA pass; do
  not burn attempts against the rate limiter.

## Credentials

Paste the current credential block (GitHub tokens, Cloudflare, Telegram,
healthcheck, Workers AI, test account) from the owner's session message.
Use them only from the session; never store or commit them.

**Start now: read the two docs, verify the audit's claims against the code,
then implement the corrective round in the priority order above. Do not stop at
a plan — this session ships the correction.**
