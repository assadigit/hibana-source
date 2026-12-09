import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { icon } from '../lib/html'

// S287 — THE M3 WARTS ROUND (the desktop offline-1to1 Phase 0's web half):
// three one-line warts the desktop's M2 audit recorded (G16/RECON §24.6,
// §25.6, §27.7a), closed web-side under the shared-feature law.
//
//   (a) sadhana-page.js's showUndoToast used `undoTimer` UNDECLARED — the
//       ReferenceError fired on EVERY To-do delete (the live web too) and
//       killed the undo toast before it painted; the data path survived
//       because softDel's api() call precedes the throw.
//   (b) notes.html's parse-time vault-boot preload stored the fetch promise
//       with NO catch — an UNAUTHENTICATED /notes load fired an unhandled
//       rejection before notes-page.js's later await attached its handler.
//   (c) helpers.ts's sparks-bar home chip calls icon('folder', …) — the
//       switch had NO 'folder' case, so the chip rendered the default
//       circle glyph.
//
// The readFileSync/rule idiom of s286-visibility-pair.test.ts (the computed
// truth lives in the page batteries; this file pins the fixes' presence so
// a future refactor cannot drop them silently).
describe('S287 the M3 warts round (undoTimer + vault-boot catch + folder icon)', () => {
  const sadhana = readFileSync(join(process.cwd(), 'public', 'js', 'sadhana-page.js'), 'utf8')
  const notes = readFileSync(join(process.cwd(), 'public', 'notes.html'), 'utf8')

  it('the undo timer is declared before its first use', () => {
    const decl = sadhana.indexOf('let undoTimer')
    expect(decl).toBeGreaterThanOrEqual(0)
    const firstUse = sadhana.indexOf('undoTimer')
    expect(decl).toBeLessThanOrEqual(firstUse)
    // Every use is inside function bodies evaluated after the declaration
    // runs — the undeclared-access ReferenceError is structurally gone.
    expect(sadhana).toContain('clearTimeout(undoTimer)')
    expect(sadhana).toContain('undoTimer=setTimeout')
  })

  it('the vault-boot preload taps a no-op catch without consuming the rejection', () => {
    const tap = notes.indexOf('__boot.catch(function () {')
    expect(tap).toBeGreaterThanOrEqual(0)
    // The tap rides the SAME promise object that is stored on the window —
    // the consumer (notes-page.js's loadBootstrapOnce) still sees the
    // rejection; only the parse-time unhandled-rejection report is silenced.
    const store = notes.indexOf('window.__hibanaVaultBoot = __boot')
    expect(store).toBeGreaterThan(tap)
    // The stored promise itself still rejects on the 401 boot (the fallback
    // contract unchanged).
    expect(notes).toContain("Promise.reject(new Error('boot ' + r.status))")
  })

  it("the sparks-bar home chip's folder glyph renders a folder, not the default circle", () => {
    const out = icon('folder', 'icon')
    expect(out).toContain('class="icon"')
    expect(out).toContain('viewBox="0 0 24 24"')
    // The folder silhouette: a tabbed top edge + a body — NOT the default
    // case's bare circle.
    expect(out).not.toContain('<circle cx="12" cy="12" r="8.2"/>')
    expect(out).toContain('<path')
  })
})
