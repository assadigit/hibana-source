
## 2026-12-27 — WEB-1 Scratch Paper (the Quick Notebook Expansion)

- **D-W1-1 localStorage keys** (local-only persistence until WEB-2's account row): `hibana-scratchpaper-text` (raw text), `hibana-scratchpaper-color` (palette NAME — yellow/green/pink/blue, never a hex), `hibana-scratchpaper-saved-at` (ISO of the last SUCCESSFUL write only). Reason: the pack slices persistence to WEB-2; the hibana-* namespace is the established client-store family. Revisit: WEB-2 replaces the storage layer with the `scratch_papers` row.
- **D-W1-2 debounce 800ms** for the local autosave. Reason: the spec's "~800ms" + the notes-vault's own debounce precedent; matches WEB-2's planned fetch cadence.
- **D-W1-3 the ONE calibration token `--sp-cal: 1.25rem`** (mirrored in `SP_TOKENS.cal` + the e2e). Derived LIVE by measurement (first baseline 27.8px vs rule0 11px → +18.8px), deviation 0.2px/line on General Sans EN + Vazir FA. Known: a uniform 4.2px offset at 390px (bg-position rounding) — grid stays locked, recorded in WEB-1's record.
- **D-W1-4 assets on BOTH dashboard.html and whiteboard.html** — both render `#notebook`; the pack's "dashboard face first" is satisfied by the fragment riding the widget swap everywhere it renders.
- **D-W1-5 the ruling is the textarea's OWN background gradient** (no sibling element) — one box ⇒ text and rules cannot drift in LTR/RTL/wrap/scroll by construction.
