# Hibana Quick Notebook Expansion — Delivery Package

This package specifies two additions: Scratch Paper and Link Dump.

## Start here
1. Upload this ZIP to the root of `hibana-source`.
2. Give the coding agent `prompts/00-START-HERE.md`.
3. The first run is reconnaissance only (WEB-0).
4. Continue using the self-contained next-session prompt generated at the end of each session.

## Package structure
- `docs/SPEC.md` — full product, UX, engineering, security, acceptance, and delivery spec.
- `visual-reference/` — five existing Quick Notebook/Scratch Paper concept images, unchanged.
- `visual-reference/README.md` — how to interpret the images and which approved requirements override incidental details.
- `prompts/00-START-HERE.md` — initial extraction and WEB-0 prompt.
- `prompts/WEB-1.md` through `prompts/WEB-4.md` — web implementation sessions.
- `prompts/DESKTOP-1.md` through `prompts/DESKTOP-3.md` — desktop parity sessions.
- `session-records/` — reserved for agent handoff reports.

## Delivery sequence
WEB-0 → WEB-1 → WEB-2 → WEB-3 → WEB-4 → DESKTOP-1 → DESKTOP-2 → DESKTOP-3.

Do not begin desktop implementation before the web version has passed verification.
