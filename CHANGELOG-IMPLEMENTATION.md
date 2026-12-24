# CHANGELOG-IMPLEMENTATION — Projects & Tasks dashboard redesign (Web + Desktop)

Companion to `IMPLEMENTATION-STATUS.md` (read that first). One entry per session, newest
first. Product decisions come from the implementation pack
(`Hibana-Projects-and-Tasks-Implementation-Pack.zip`).

---

## Session 00 — Discovery & baseline (2026-12-25)

**Outcome: Done.** No product code changed.

- Read the implementation pack completely (README, docs 01–04, all six session specs,
  decision log, checklist) and both repos' agent rules (web `AGENTS.md`, desktop
  `AGENTS.md`).
- Mapped both architectures with file:line evidence (see `IMPLEMENTATION-STATUS.md` §1):
  dashboard fragment + section system, the five project stages (existing enum covers the
  pack's five states exactly), the four task categories (existing `OV_STATUSES`), the
  Kanban board DOM on the project detail page, localization/theme/responsive systems,
  the desktop island pipeline (pin `71fd8a56` @ v0.4.1.90, 129 files) and the Go localapi
  fragment twins.
- Confirmed the shared-frontend strategy: static frontend shared via the island;
  server-side fragment rendering is mirrored Go (difftest-enforced) — web-first, desktop
  half in the same round per the repo's twin law.
- Confirmed no existing check-in/last-viewed field anywhere (78 migrations searched) →
  migration 0079 required; policy recorded in the status file §3.
- **Baseline evidence (all green, pre-work):**
  - Web: `npm run verify` — tsc strict, eslint 0 warnings, vitest **148 files / 1566
    tests passed**, prod build, portability, fn-shape, import boundaries. Exit 0.
  - Desktop: `go vet ./...` (linux) exit 0; `GOOS=windows go vet ./...` exit 0;
    `go test ./...` 16 packages ok, 0 failures; `node scripts/sync-island.mjs
    --ref 71fd8a56 --check` — OK (129 files byte-identical).
- Files created: `IMPLEMENTATION-STATUS.md`, `CHANGELOG-IMPLEMENTATION.md` (this file).
- Commit: `feat(dashboard): session 00 — projects & tasks pack discovery, baseline + status files` (hash recorded below after push).

| Item | Status |
|---|---|
| Both app architectures mapped | Done (status file §1) |
| Shared frontend strategy confirmed with evidence | Done (status file §1.3) |
| Models/routes/components identified | Done (status file §1) |
| Baseline test/build status recorded | Done (this entry) |
| Status + changelog files exist | Done |
| Risks and migration needs identified | Done (status file §4) |
