import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// S286 — THE VISIBILITY PAIR (the desktop maintenance round's two live-web twins,
// both verified broken on hibana.ir before the fix):
//
//   (a) the auth-page theme floater: the base `button { color: var(--btn-text)=#fff }`
//       rides currentColor into the sun/moon SVG — on the LIGHT login card the sun
//       computed white-on-white and vanished (the floater rule lived in
//       components.css with no ink of its own);
//   (b) a COLORED To-do quadrant's bottom fade (.more-indicator): the gradient's
//       stop was the plain --surface, painting a white strip under every accent
//       quadrant; the stop now mirrors the quadrant's own 20% pastel wash
//       (sadhan-board.css, the S102 wash family's twin).
//
// The e2e arms (login.spec.ts + s102-pale-quadrant.spec.ts) pin the COMPUTED
// truth; this file pins the RULES' presence so a future refactor cannot drop
// them silently (the readFileSync/rule idiom of identity-palette.test.ts).
describe('S286 the visibility pair (floater ink + quadrant fade)', () => {
  const components = readFileSync(join(process.cwd(), 'public', 'css', 'components.css'), 'utf8')
  const sadhana = readFileSync(join(process.cwd(), 'public', 'css', 'sadhana-board.css'), 'utf8')
  const rule = (css: string, at: number) => css.slice(at, css.indexOf('}', at) + 1)

  it('the .theme-floater rule carries an explicit ink: color var(--text)', () => {
    const at = components.indexOf('.theme-floater {')
    expect(at).toBeGreaterThanOrEqual(0)
    const floater = rule(components, at)
    expect(floater).toContain('color: var(--text)')
  })

  it("a colored quadrant's .more-indicator fade stops at the quadrant's own 20% wash", () => {
    const at = sadhana.indexOf(".sadhana-wrap .quadrant[style*='--q-accent'] .more-indicator")
    expect(at).toBeGreaterThanOrEqual(0)
    const fade = rule(sadhana, at)
    expect(fade).toContain('linear-gradient')
    expect(fade).toContain('var(--q-accent) 20%')
  })
})
