# Hibana Quick Notebook Expansion
## Scratch Paper + Link Dump — Product, UX, Engineering and Delivery Specification

**Project:** Hibana (`hibana-source` web application; `hibana-desktop` desktop client)  
**Delivery strategy:** Web first, then desktop parity  
**Status:** Approved product decisions captured from the design discussion  
**Audience:** Autonomous AI coding agent(s) implementing the specification  
**Priority:** Preserve existing Quick Notebook behavior; implement both additions without regressions.

---

## 1. Mission and product principles

Extend the existing Quick Notebook with two low-friction capture tools:

1. **Scratch Paper** — a temporary, unstructured writing surface for thoughts that do not need to become durable notes.
2. **Link Dump** — a holding area for URLs that the user wants to revisit later, without managing them as formal bookmarks.

These tools must feel like natural extensions of Hibana, not separate productivity products.

Core principles:
- Capture must be faster than organizing.
- Never silently lose user content.
- Scratch Paper and Link Dump are account-level collections shared by web and desktop.
- Offline changes must be retained and synchronized after reconnection.
- Existing Sticky Notes, Note/List capture, colors, editing, project/date attachment, archive/delete, and carousel behavior must continue to work.
- Web and desktop must remain visually and functionally equivalent.
- Do not add unnecessary workflow concepts such as tags, folders, read/unread states, categories, expiration, or automatic cleanup.

## 2. Required implementation order and repository workflow

### Phase A — Web
Implement and verify the feature in `hibana-source` first.

### Phase B — Desktop
Only after the web implementation is complete and verified, implement desktop parity in `hibana-desktop` using the repository's existing generated-web-island / frontend-sharing architecture.

**Important architecture rule:** The desktop UI is a 1:1 port of the web experience. Do not independently redesign or manually maintain duplicate UI. Follow the repository's established web-first process: update the web source, regenerate/re-pin the desktop island as required, then complete desktop integration and verification.

Before coding:
- Read the root `Agents.md`, project instructions, `RUNBOOK.md` if present, relevant architecture docs, changelog, and existing Quick Notebook implementation.
- Inspect current data models, persistence, API routes, sync/outbox logic, auth/account scoping, localization, styling tokens, and tests.
- Identify the actual existing sticky-note color palette and reuse its exact values. Do not invent replacements.
- Confirm the current desktop island generation/pinning process from repository instructions.
- Record a short implementation plan and risks before making changes.
- Do not ask the user to perform code edits. The agent owns implementation, tests, documentation, and verification.

Do not assume the architecture described in this document supersedes the repository's actual current implementation. Inspect the repository and adapt the design to its established conventions while preserving all required product behavior.

---

## 3. Quick Notebook dashboard hierarchy

The dashboard order is fixed:

1. **Scratch Paper** — full width, first.
2. **Existing Quick Note capture** — existing Note/List mode and submission behavior.
3. **Existing Sticky Notes carousel** — unchanged card dimensions and functionality.
4. **Link Dump** — full width, below the Sticky Notes carousel, when visible.

Do not place Scratch Paper beside Sticky Notes. Sticky Notes need their horizontal space and must remain a carousel whether there is one note or many.

Do not allow Scratch Paper or Link Dump to expand indefinitely and push the rest of the dashboard down. Scratch Paper has a fixed comfortable height and internal scrolling. Link Dump should use a compact, bounded presentation consistent with the dashboard's existing density; use the established project pattern for pagination/scrolling if one exists.

The order above is a product requirement, not a suggestion.

## 4. Scratch Paper — product requirements

### 4.1 Purpose and distinction from Sticky Notes
Scratch Paper is a shared temporary writing surface for quick, free-form thoughts. It is not a replacement for Sticky Notes and must not be stored or presented as a Sticky Note.

- One Scratch Paper per user account.
- No title, category, project, or date is required.
- Plain multiline text with natural line breaks.
- No automatic expiration.
- No silent deletion.
- The user explicitly clears the content.
- Content and selected color are shared across web and desktop.

### 4.2 Layout and dimensions
- Full width within the Quick Notebook content area.
- Appears above Quick Note capture.
- Fixed initial height, approximately 6–7 visible writing lines.
- Internal vertical scrolling when content exceeds the visible area.
- Must not grow vertically as the user types.
- Responsive on narrow/mobile screens.
- Keep the surface calm, tactile, and visually integrated with Hibana. Avoid overdone stationery decoration.

### 4.3 Ruled-paper writing alignment — critical
This is a core visual and interaction requirement.

The writing must appear to sit precisely on the paper's horizontal rules. Do not implement this as a normal textarea floating over a decorative ruled background with unrelated dimensions.

The editor and ruling must share a single geometric system:
- Rule spacing and CSS line-height must be mathematically coordinated.
- Text baselines must align consistently with the horizontal rules.
- First-line baseline must account for top padding and font metrics.
- Wrapped text must continue on subsequent ruled lines.
- Scrolling must preserve the alignment between text and rules.
- The alignment must remain correct at supported zoom levels and responsive widths.
- Must work in both LTR and RTL layouts.
- Use Hibana's existing text font. **Do not use a handwriting or cursive font.**
- Use normal, readable application typography; the paper metaphor comes from the ruled surface and precise baseline alignment, not fake handwriting.

The implementation agent must test the actual rendered baseline alignment rather than relying only on CSS declarations. If the current browser/font stack requires a small calibration offset, centralize it as a documented token rather than scattering magic numbers.

### 4.4 Toolbar
Toolbar contains:
- Scratch Paper title.
- Last-updated metadata (date and time, localized).
- Settings / ellipsis icon.
- Clear button.

Keep toolbar compact. Do not show color swatches or a color picker directly in the toolbar.

**Last updated semantics:** display the timestamp of the last successful persistence/save operation, not the last keystroke. If a save is pending or fails, do not falsely present the pending edit as saved. Use an appropriate existing save-status pattern if one exists.

### 4.5 Color settings modal
- Opened from the settings/ellipsis icon.
- Color options appear only inside this modal.
- Reuse the exact existing Sticky Note color palette and exact stored values.
- Selecting a color applies immediately; no Apply button.
- Color preference persists independently from Scratch Paper text.
- Color selection is synchronized across web and desktop.
- Color changes must not clear, rewrite, or otherwise modify text.
- Modal must support keyboard navigation, focus management, Escape close, accessible labels, and RTL.

### 4.6 Autosave and synchronization
- Continuously autosave using a debounce appropriate to the existing persistence architecture.
- Do not save on every keystroke if the existing stack supports debounced writes.
- Last-updated timestamp changes only after a successful save.
- Handle in-flight saves and rapid successive edits safely; an older response must not overwrite newer local content.
- Offline edits remain locally persisted and queued for synchronization.
- Reconnection must synchronize without losing or duplicating content.
- Use the existing account-level sync/outbox architecture where possible.
- Conflict handling must follow the repository's established synchronization rules. Do not invent a second sync framework.
- If a sync conflict cannot be safely resolved automatically, preserve both the local pending edit and remote version or follow the project's established conflict strategy; never silently discard text.

### 4.7 Clear and Undo
- Clear button immediately empties Scratch Paper.
- If already empty, Clear is disabled.
- Clearing does not reset the selected color.
- Show a temporary Undo toast after clear.
- Undo restores the exact previous text, including line breaks.
- Undo must not restore a previous color unless the product's existing undo framework explicitly couples these operations; the approved behavior is content-only restoration.
- Ensure Undo remains safe if another edit/save occurs before the toast expires. Follow existing undo/toast conventions and avoid restoring stale content over newer edits.

---

## 5. Existing Quick Notes and Sticky Notes — preserve behavior

The existing Quick Note capture remains directly below Scratch Paper:
- Keep existing Note and List modes.
- Preserve current capture semantics and controls.
- Preserve existing sticky note cards, card dimensions, colors, editing, date/project attachment, archive/delete, and all current actions.
- Preserve the horizontal Sticky Notes carousel and existing maximum/recent-card behavior.
- Do not make Sticky Notes share Scratch Paper's persistence model or data record.
- Do not convert Scratch Paper content into Sticky Notes automatically.
- Additions must not break existing note creation, rendering, editing, navigation, or synchronization.

The current dashboard shows up to five recent compact sticky cards and provides the full notebook page at `/whiteboard.html`; preserve these established behaviors unless repository inspection reveals a documented newer implementation.

---

## 6. Link Dump — product requirements

### 6.1 Purpose
A fast holding area for URLs the user cannot inspect right now. It is not a bookmark manager, read-later platform, or reading workflow.

- One Link Dump collection per user account.
- Same collection on web and desktop.
- Newest links first.
- No expiration or automatic cleanup.
- No folders, tags, categories, or read/unread state.
- User can delete individual links after reviewing them.
- User can clear the entire collection intentionally.

### 6.2 Layout and visibility
- Full width.
- Appears below the Sticky Notes carousel.
- Visibility is a complete hide/show toggle (approved option B).
- When hidden, remove the entire Link Dump section from the dashboard layout.
- Provide a separate restore/show control within Quick Notebook so it can be shown again.
- Persist the visibility preference across sessions and devices.
- Hiding must never delete, archive, or mutate the saved links.
- The show/hide control must remain accessible when the section is hidden.
- Keep the visibility preference account-level and synchronized, using existing preference/sync conventions.

### 6.3 Capture
- URL input with Enter-to-save.
- Optional Save button may accompany the input.
- On Enter, save immediately; do not require a preview/confirmation step.
- No mandatory title or category.
- Validate URL before accepting it.
- Accept HTTP and HTTPS only.
- Reject unsupported schemes such as `javascript:`, `data:`, `file:`, and other non-HTTP(S) protocols.
- Normalize safely and consistently, without unexpectedly changing the destination.
- Prevent accidental duplicate submissions caused by repeated Enter presses, double-clicks, or pending requests.
- After successful local capture, clear the input and show the new link at the top.
- Save must not wait for metadata retrieval.

### 6.4 Rich preview
Approved preview level: **C — rich preview**.

When metadata is available, show a compact preview containing:
- Page title.
- Domain.
- Favicon.
- Thumbnail/image when available.

Design should be compact and consistent with Hibana. Do not create large bookmark cards that dominate the dashboard.

Metadata retrieval is best-effort and asynchronous:
- Save the original URL first.
- Metadata retrieval must not delay or block capture.
- Metadata failure must not prevent saving.
- If metadata fails, show the original URL and/or domain in a clean fallback.
- Do not render broken image placeholders.
- Do not trust remote metadata as application HTML.
- Treat title, description, image URL, and other metadata as untrusted text/data.
- Escape output and sanitize/validate any URL used for an image or favicon.
- Avoid loading remote HTML directly into the application.

### 6.5 Metadata-fetch security
If the server fetches metadata, it must be hardened against SSRF and resource abuse:
- Allow only HTTP/HTTPS.
- Resolve and validate destination addresses; block loopback, private, link-local, multicast, reserved, and internal network ranges.
- Revalidate every redirect target; do not allow redirect-based bypass.
- Apply strict connection and total timeouts.
- Limit response size and accepted content types.
- Do not execute scripts, browser code, or remote active content.
- Do not fetch arbitrary embedded resources.
- Do not expose internal service responses or credentials.
- Consider DNS rebinding and address changes between validation and connection; use the safest available fetch implementation in the current stack.
- Rate-limit metadata requests as appropriate.
- Metadata is optional; the original URL remains the source of truth.

If the current application has no safe server-side metadata-fetch mechanism, do not introduce an unsafe shortcut. Implement capture and fallback previews first, then document a secure metadata strategy consistent with the backend architecture.

### 6.6 Individual deletion and Clear All
Individual deletion:
- Each link has its own delete control.
- Delete immediately from the visible list.
- Show temporary Undo toast.
- Undo restores only the deleted link, with its original URL, metadata, ordering/creation information, and identity.
- Do not restore or affect unrelated links.

Clear All:
- Separate, clearly labeled Clear All action.
- Immediately removes the entire Link Dump collection from the visible active collection.
- Show Undo toast.
- Undo restores the full collection exactly, including each link's metadata and ordering.
- Clear All is not equivalent to hiding the section.
- Avoid accidental activation through an accessible confirmation pattern if the current application uses one; the approved behavior is immediate action with Undo, not a multi-step destructive wizard.
- Ensure pending offline deletions/additions and undo are reconciled safely.

### 6.7 Offline and synchronization
- Offline additions and deletions must work.
- Queue changes through the existing offline outbox/sync architecture.
- Reconnect sync must preserve order and avoid duplicate records.
- The same account sees the same collection on web and desktop.
- No silent loss or expiration.
- Keep identity stable across local and server records so undo and synchronization do not create duplicates.

---

## 7. Data, API, and persistence design guidance

The agent must inspect the current schema and architecture before deciding exact names or migration shape. The following is conceptual guidance, not a mandate to replace existing patterns.

### Scratch Paper conceptual fields
- Account/user ownership key.
- Plain text content.
- Selected palette color identifier or exact existing palette value.
- Updated-at timestamp (server/persistence success semantics).
- Version/revision or sync metadata if the current architecture requires it.

There is one record per account. Text and color may be persisted together or separately if the existing model makes that safer, but they must synchronize coherently and preserve independent color behavior.

### Link Dump conceptual fields
Per link:
- Stable unique ID.
- Account/user ownership key.
- Original URL.
- Created-at timestamp.
- Optional title.
- Optional domain.
- Optional favicon URL or safe favicon reference.
- Optional thumbnail URL or safe thumbnail reference.
- Metadata fetch status/time if useful to the existing architecture.
- Sync/version metadata as required.

Per-account preference:
- Link Dump visibility (shown/hidden).

Requirements:
- Enforce account ownership on every read/write/delete.
- Do not trust client-supplied account IDs.
- Use authenticated identity from the established auth layer.
- Add appropriate indexes and constraints.
- Ensure uniqueness/idempotency behavior for offline retries.
- Keep migrations backward-compatible and safe.
- Do not delete existing notes or alter their schema unnecessarily.

---

## 8. Localization, accessibility, and responsive behavior

- Support existing English and Persian locales.
- Support LTR and RTL layouts.
- Use existing translation conventions; do not hardcode visible strings in one language.
- Localize timestamps using existing date/time formatting conventions.
- Maintain keyboard access for all actions.
- Use accessible labels for icon-only controls.
- Ensure focus is visible and modal focus is trapped/restored correctly.
- Provide appropriate status announcements for save state, deletion, Undo, and capture errors.
- Ensure mobile layout remains usable without horizontal page overflow.
- Scratch Paper remains full width and internally scrollable.
- Link Dump cards/rows reflow compactly on narrow screens.
- Respect existing theme and design tokens; do not introduce a new visual system.

---

## 9. Error and edge states

Implement and verify at minimum:

### Scratch Paper
- Empty content.
- Typing with debounce pending.
- Saved state.
- Offline edit pending sync.
- Save failure and retry.
- Long content with internal scrolling.
- LTR and RTL text.
- Color modal open/close and immediate color change.
- Clear disabled when empty.
- Clear + Undo.
- Rapid edit while previous save is in flight.
- Cross-device update/conflict.

### Link Dump
- Empty collection.
- Valid URL capture.
- Invalid URL.
- Unsupported scheme.
- Duplicate Enter/double submission.
- Metadata loading after save.
- Metadata success.
- Metadata failure fallback.
- No thumbnail/favicon.
- Long title/domain/URL.
- Individual delete + Undo.
- Clear All + Undo.
- Hidden state + restore control.
- Offline addition/deletion.
- Sync retry/conflict.
- Malicious or unsafe URL/redirect metadata attempts.
- RTL/LTR and mobile layout.

---

## 10. Testing and acceptance criteria

A feature is not complete because it renders. The agent must test persistence, sync, accessibility, and regressions.

### Scratch Paper acceptance
- [ ] Full-width and first in the Quick Notebook hierarchy.
- [ ] Fixed height showing approximately 6–7 ruled lines.
- [ ] Internal scroll; no uncontrolled dashboard growth.
- [ ] Text baselines align with ruled lines in actual rendering.
- [ ] Wrapped lines remain aligned.
- [ ] Alignment survives scrolling, resize, zoom, LTR, and RTL.
- [ ] Uses existing Hibana text font, not handwriting font.
- [ ] Toolbar has title, last successful update, settings, Clear.
- [ ] No visible toolbar color swatches.
- [ ] Color selection only inside settings modal.
- [ ] Exact existing Sticky Note palette reused.
- [ ] Color change persists and syncs independently from content.
- [ ] Debounced autosave works.
- [ ] Last-updated only changes after successful save.
- [ ] Offline edits survive restart/reconnect.
- [ ] Clear disabled when empty.
- [ ] Clear + Undo restores exact prior text, not color.
- [ ] One shared account-level paper across web/desktop.

### Sticky Notes regression acceptance
- [ ] Existing Note/List capture works.
- [ ] Sticky card dimensions and carousel remain unchanged.
- [ ] Existing color, edit, date/project attachment, archive/delete remain functional.
- [ ] Existing notebook page/navigation remains functional.
- [ ] No existing notes are lost or transformed.

### Link Dump acceptance
- [ ] Full-width below sticky carousel.
- [ ] Hide/show removes/restores section without deleting data.
- [ ] Visibility preference persists across sessions/devices.
- [ ] Enter captures HTTP/HTTPS URL immediately.
- [ ] Save does not wait for metadata.
- [ ] Duplicate submissions are prevented.
- [ ] Rich preview shows title/domain/favicon/thumbnail when available.
- [ ] Fallback shows URL/domain without broken image placeholders.
- [ ] Metadata is treated as untrusted content.
- [ ] SSRF protections are tested for private/internal destinations and redirect bypasses.
- [ ] Individual delete + per-item Undo works.
- [ ] Clear All + collection Undo works.
- [ ] No read/unread, folder, tag, or expiration concepts added.
- [ ] Offline additions/deletions sync without duplicates or loss.
- [ ] Same account-level collection on web and desktop.

### Delivery acceptance
- [ ] Web implementation complete and verified before desktop work begins.
- [ ] Desktop island regenerated/re-pinned using repository workflow.
- [ ] Desktop parity verified against web at matching viewport sizes.
- [ ] Existing tests pass; new tests added.
- [ ] Lint/type/build checks pass where applicable.
- [ ] Documentation, changelog, parity records, and verification records updated.
- [ ] No unrelated refactors or regressions.
- [ ] Final report lists changed files, migrations, tests, known limitations, and evidence.

---

## 11. Multi-session execution plan

The work is intentionally divided into sessions. The agent must stop at each session boundary, produce a concise completion report, and provide the exact prompt for the next session. Do not silently jump to the next session unless the orchestration environment explicitly supports a planned multi-session execution and the user has authorized it.

### Web track

#### WEB-0 — Repository reconnaissance and implementation plan
Tasks:
- Read repository instructions and architecture.
- Trace existing Quick Notebook UI, data, API, persistence, auth, sync/outbox, i18n, tests.
- Identify exact sticky-note palette.
- Identify security-safe metadata-fetch options.
- Map all required changes and migrations.
- Do not implement feature code yet unless a small prerequisite is required and documented.

Deliverables:
- `session-records/WEB-0-RECONNAISSANCE.md`
- File-level implementation plan.
- Risks and test plan.
- Explicit confirmation of the web-to-desktop island workflow.

Stop and provide WEB-1 prompt.

#### WEB-1 — Scratch Paper UI and local behavior
Tasks:
- Implement Scratch Paper UI in correct hierarchy.
- Implement ruled editor geometry and precise baseline alignment.
- Implement toolbar, settings modal, existing palette reuse, fixed height/internal scroll.
- Implement Clear + Undo.
- Implement responsive, accessible, LTR/RTL behavior.
- Use temporary/local persistence only if needed for a staged implementation; do not claim cross-device completion until backend sync is complete.

Tests:
- Visual baseline alignment and wrapping.
- LTR/RTL, responsive, scrolling.
- Clear/Undo.
- Sticky Notes regression.

Deliverables:
- Feature implementation and tests.
- `session-records/WEB-1-SCRATCH-PAPER.md`

Stop and provide WEB-2 prompt.

#### WEB-2 — Scratch Paper persistence, account sync, offline behavior
Tasks:
- Implement account-level persistence and sync through existing architecture.
- Debounced autosave and successful-save timestamp semantics.
- Offline persistence/outbox and conflict handling.
- Cross-session/account correctness and safe migration.
- Add retry/error states.

Tests:
- Save/reload.
- Account isolation.
- Offline edit/reconnect.
- Rapid edits/in-flight save ordering.
- Conflict behavior.

Deliverables:
- `session-records/WEB-2-SCRATCH-PAPER-SYNC.md`

Stop and provide WEB-3 prompt.

#### WEB-3 — Link Dump UI, capture, visibility, deletion
Tasks:
- Implement full-width Link Dump below sticky carousel.
- Implement HTTP/HTTPS validation and Enter capture.
- Prevent duplicate submissions.
- Implement hide/show preference UI and persistence using existing preference conventions.
- Implement individual delete + Undo and Clear All + Undo.
- Implement compact metadata fallback UI.

Tests:
- URL validation.
- Capture, duplicate prevention.
- Hidden/show states.
- Delete/Undo and Clear All/Undo.
- RTL/mobile.

Deliverables:
- `session-records/WEB-3-LINK-DUMP-UI.md`

Stop and provide WEB-4 prompt.

#### WEB-4 — Link metadata, security, and complete web verification
Tasks:
- Implement secure best-effort metadata retrieval only if the existing stack supports it safely.
- Enforce SSRF, redirect, DNS, timeout, size, content-type, and untrusted-data protections.
- Ensure capture is independent from metadata success.
- Complete all web acceptance tests, security tests, regression tests, and visual polish.
- Update docs/changelog.

If secure metadata fetching cannot be implemented safely in the available architecture, ship reliable URL capture with URL/domain fallback and document the limitation and safe future path. Do not weaken security to satisfy rich previews.

Deliverables:
- Fully verified web feature.
- `session-records/WEB-4-FINAL-VERIFICATION.md`
- Updated changelog/docs.
- Desktop handoff checklist.

Stop and provide DESKTOP-1 prompt.

### Desktop track

#### DESKTOP-1 — Desktop architecture reconnaissance and island refresh plan
Tasks:
- Inspect desktop repository instructions and web-island integration.
- Confirm the exact approved web artifact/version to consume.
- Determine regeneration/re-pin procedure.
- Identify desktop-specific persistence/offline adapters and parity checks.
- Do not create an independent duplicate UI.

Deliverables:
- `session-records/DESKTOP-1-RECONNAISSANCE.md`
- Desktop integration plan.

Stop and provide DESKTOP-2 prompt.

#### DESKTOP-2 — Desktop parity integration
Tasks:
- Regenerate/re-pin the approved web island using the documented process.
- Integrate Scratch Paper and Link Dump with desktop account/session and local persistence adapters.
- Preserve offline behavior and sync queue semantics.
- Verify toolbar, modal, ruled editor alignment, Link Dump preview, hide/show, Undo, and responsive behavior.
- Resolve any desktop-specific issues in shared source where possible, not via divergent UI.

Deliverables:
- Desktop implementation.
- `session-records/DESKTOP-2-PARITY.md`

Stop and provide DESKTOP-3 prompt.

#### DESKTOP-3 — Desktop verification and release readiness
Tasks:
- Run desktop tests/build.
- Verify web/desktop parity at matching sizes and states.
- Test offline restart/reconnect, queued mutations, account isolation, and undo.
- Update parity/verification records, changelog, and runbook as needed.
- Ensure generated island is current and reproducible.

Deliverables:
- `session-records/DESKTOP-3-FINAL-VERIFICATION.md`
- Final implementation report and release checklist.

Stop and provide final completion report.

---

## 12. Mandatory session handoff format

At the end of every session, the agent must provide:

1. **Session completed:** session ID and concise outcome.
2. **Files changed:** exact paths and purpose.
3. **Tests run:** exact commands and pass/fail results.
4. **Acceptance checklist:** completed vs remaining.
5. **Known issues/risks:** no hiding unresolved failures.
6. **Git state:** branch, commits, working-tree status; do not push unless repository instructions or user explicitly authorize it.
7. **Next session prompt:** one complete copy-paste prompt, including repo context, completed session, remaining work, constraints, and exact next session ID.

The next prompt must be self-contained. It must not depend on the next agent having access to the prior chat. The agent should read the session-record files in the repository before continuing.

---

## 13. Definition of done

The complete project is done only when:
- Both features are implemented in web and desktop.
- Web was implemented and verified first.
- Desktop uses the approved generated island workflow and matches web.
- Scratch Paper ruled alignment is visually verified, not merely approximated.
- Account-level persistence and offline sync work.
- Link Dump metadata is safe or gracefully falls back.
- All acceptance criteria pass.
- Existing Quick Notebook functionality remains intact.
- Repository documentation and session records are updated.
- The final report includes test evidence and the next operational steps.

**Non-negotiable:** Never sacrifice user data safety, offline reliability, or web/desktop parity for implementation speed.
