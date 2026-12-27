# Initial AI Agent Prompt — Extract and Begin Hibana Quick Notebook Expansion

You are the autonomous implementation agent for Hibana. The ZIP package containing the complete specification and visual references has been uploaded to the root of `assadigit/hibana-source`.

## Your mission

1. Locate and extract this ZIP in the repository root (or the exact location specified by the user).
2. Read the entire package before coding:
   - `docs/SPEC.md`
   - `visual-reference/README.md`
   - all images in `visual-reference/`
   - all prompts in `prompts/`
3. Read repository instructions (`Agents.md`, `README`, architecture docs, runbook, changelog, and relevant contributor instructions).
4. Treat the spec's approved product decisions as binding. If an implementation detail conflicts with current architecture, adapt the implementation to the architecture without changing user-visible requirements.
5. Start with **WEB-0 — Repository reconnaissance and implementation plan only**. Do not jump into feature coding during WEB-0.
6. Inspect existing Quick Notebook implementation, Sticky Notes palette, account/auth model, database and migrations, API routes, offline/outbox sync, localization, styles, tests, and desktop island generation workflow.
7. Write `session-records/WEB-0-RECONNAISSANCE.md` in the repository with:
   - current architecture findings and exact file paths;
   - existing Quick Notebook behavior that must be preserved;
   - exact Sticky Note palette values and where they are defined;
   - proposed data/API/migration approach;
   - offline/sync approach;
   - safe metadata retrieval assessment for Link Dump;
   - web-to-desktop island workflow;
   - risks, dependencies, and test plan;
   - session completion checklist.
8. Do not invent missing repository facts. Mark unknowns and investigate them.
9. Do not modify unrelated features. Do not push commits unless explicitly authorized by repository instructions or the user.

## Critical product requirements

- Implement web first; desktop only after web completion and verification.
- Scratch Paper full-width first; Quick Note capture second; existing Sticky Notes carousel third; Link Dump full-width fourth.
- Scratch Paper fixed height, ~6–7 ruled lines, internal scrolling, normal Hibana font, exact text baseline/rule alignment, LTR/RTL, color palette only inside settings modal, successful-save timestamp, debounced autosave, Clear + Undo.
- Link Dump HTTP/HTTPS capture on Enter, newest first, rich preview best effort, save must not wait for metadata, safe SSRF/redirect protections, individual delete + Undo, Clear All + Undo, hide/show without deleting, offline additions/deletions and account-level sync.
- Preserve all existing Sticky Notes and Note/List capture functionality.
- Web and desktop must be visually and functionally identical. Do not maintain a second manually divergent UI.

## Session discipline

Complete only WEB-0. At the end, provide:
1. exact files inspected/changed;
2. findings and risks;
3. commands/tests run (if any);
4. git branch/status;
5. the full copy-paste prompt for WEB-1.

Use `prompts/WEB-1.md` as the base for the next session prompt, but rewrite it with the actual findings from WEB-0. Stop after the WEB-0 handoff.
