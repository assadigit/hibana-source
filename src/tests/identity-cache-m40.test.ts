import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTestDb, makeUser } from './helpers'
import { createSession } from '../auth/sessions'
import { createApp } from '../app'
import { identityVersion, identityFileUrl, identityCacheControl } from '../lib/http'
import type { Db } from '../db/types'

// M40/S1 — THE IDENTITY CACHING + PAGE-WIDTH ROUND's battery (the spec
// docs/specs/logo-cache-page-width-m40.md §A4; the audit
// docs/audits/2026-12-22-logo-cache-kanban-width-m40-audit.md): the version grammar
// (D-193 — the basename of the stored path, charset-guarded), the version-stamped img
// sites (a swap changes the src; the odd-path guard renders no param), the Date.now()
// retirement (grep-pinned so the self-defeating cache-buster can never come back),
// the page-width flush markup (D-191), and the carrier ladder the cache-bust gate owns.

const PUBLIC = join(process.cwd(), 'public')

async function makeClient(db: Db, userId: string) {
  const app = createApp({ db, isProd: false, github: { owner: 'x', repo: 'y', token: 'test-token' }, assets: undefined })
  const token = await createSession(db, userId)
  return {
    app,
    auth: { Cookie: `__Host-hibana_session=${token}`, Origin: 'http://local' } as Record<string, string>,
  }
}

describe('M40/S1: the identity version grammar (A0, D-193)', () => {
  it('identityVersion takes the basename and guards the charset', () => {
    expect(identityVersion('project-logos/abc/logo-123-4deadbee.png')).toBe('logo-123-4deadbee.png')
    expect(identityVersion('avatars/u1/avatar-9-x1.webp')).toBe('avatar-9-x1.webp')
    expect(identityVersion('folder-banners/f1/banner-1-b2.jpg')).toBe('banner-1-b2.jpg')
    expect(identityVersion('plain.png')).toBe('plain.png')
    expect(identityVersion(null)).toBeNull()
    expect(identityVersion(undefined)).toBeNull()
    expect(identityVersion('')).toBeNull()
    // the guard: a basename outside [A-Za-z0-9._-] carries NO version (never stale,
    // never double-encoded — the route keeps the 1h law for these)
    expect(identityVersion('project-logos/abc/logo-spécial.png')).toBeNull()
    expect(identityVersion('project-logos/abc/logo with space.png')).toBeNull()
    expect(identityVersion('project-logos/abc/logo"quote.png')).toBeNull()
  })

  it('identityFileUrl appends ?v only when a version exists', () => {
    expect(identityFileUrl('/api/x/file', 'dir/logo-1.png')).toBe('/api/x/file?v=logo-1.png')
    expect(identityFileUrl('/api/x/file', null)).toBe('/api/x/file')
    expect(identityFileUrl('/api/x/file', 'dir/logo-spécial.png')).toBe('/api/x/file')
  })

  it('identityCacheControl answers the two-way law', () => {
    expect(identityCacheControl('logo-1.png', 'project-logos/p/logo-1.png')).toBe('private, max-age=31536000, immutable')
    expect(identityCacheControl(undefined, 'project-logos/p/logo-1.png')).toBe('private, max-age=3600')
    expect(identityCacheControl('logo-old.png', 'project-logos/p/logo-1.png')).toBe('private, max-age=3600')
    expect(identityCacheControl('logo-1.png', null)).toBe('private, max-age=3600')
  })
})

describe('M40/S1: the version-stamped identity img sites (A2)', () => {
  it('the project detail head stamps the logo src by the row\u2019s basename; a swap changes the src; the guard renders no param', async () => {
    const { db, close } = makeTestDb()
    try {
      const u = await makeUser(db)
      const { app, auth } = await makeClient(db, u)
      const mk = await app.fetch(new Request('http://local/api/projects', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Stamped', status: 'unreviewed' }),
      }))
      const p = (await mk.json()) as { id: string }
      const head = async () => (await app.fetch(new Request(`http://local/api/projects/${p.id}`, { headers: { ...auth, 'HX-Request': 'true' } }))).text()

      await db.execute("UPDATE projects SET logo_path = 'project-logos/x/logo-100-cafe.png' WHERE id = ?", [p.id])
      expect(await head()).toContain(`src="/api/projects/${p.id}/logo/file?v=logo-100-cafe.png"`)

      // the swap: a NEW upload writes a NEW path → the src changes exactly when the bytes change
      await db.execute("UPDATE projects SET logo_path = 'project-logos/x/logo-999-beef.png' WHERE id = ?", [p.id])
      expect(await head()).toContain(`src="/api/projects/${p.id}/logo/file?v=logo-999-beef.png"`)
      expect(await head()).not.toContain('logo-100-cafe.png')

      // the guard: an odd basename renders NO param (the route keeps the 1h law — never stale)
      await db.execute("UPDATE projects SET logo_path = 'project-logos/x/logo-spécial.png' WHERE id = ?", [p.id])
      const odd = await head()
      expect(odd).toContain(`src="/api/projects/${p.id}/logo/file"`)
      expect(odd).not.toContain('logo/file?v=')
    } finally {
      close()
    }
  })
})

describe('M40/S1: the Date.now() retirement (A2, grep-pinned)', () => {
  it('no public JS stamps an identity src with Date.now() (the self-defeating class the round retires)', () => {
    const offenders: string[] = []
    const re = /(?:avatar|logo|banner)\/file[^\n]{0,80}Date\.now\(\)|Date\.now\(\)[^\n]{0,80}(?:avatar|logo|banner)\/file/
    for (const f of readdirSync(join(PUBLIC, 'js')).filter((x) => x.endsWith('.js'))) {
      if (re.test(readFileSync(join(PUBLIC, 'js', f), 'utf8'))) offenders.push(f)
    }
    expect(offenders).toEqual([])
  })

  it('the avatar sites version-stamp by the stored path basename (hib-init + settings-page)', () => {
    const init = readFileSync(join(PUBLIC, 'js/hib-init.js'), 'utf8')
    expect(init).toContain("info.user.avatar_path.split('/').pop()")
    expect(init).toContain("img.src = /^[A-Za-z0-9._-]+$/.test(v) ? '/api/settings/avatar/file?v=' + v : '/api/settings/avatar/file'")
    const settings = readFileSync(join(PUBLIC, 'js/settings-page.js'), 'utf8')
    expect(settings).toContain('const avatarFileUrl = (path) => {')
    expect(settings).toContain("img.src = this.url || '/api/settings/avatar/file'")
  })
})

describe('M40/S1: the width arm + the carrier ladder (A3)', () => {
  it('project.html flushes the whole page body (D-191: main.shell shell-flush pd-shell — the audit-missed page-width cap gets the board’s own exemption)', () => {
    const page = readFileSync(join(PUBLIC, 'project.html'), 'utf8')
    expect(page).toContain('<main class="shell shell-flush pd-shell" id="main"')
    // the shape is layout.css's own (no new width bytes ride this round) + misc.css's
    // M40/S1 exemption: the user's 'standard' page-width preference (the 1366px cap)
    // must not re-cage the flowing page (the board's S207 exemption is the precedent)
    const layout = readFileSync(join(PUBLIC, 'css/layout.css'), 'utf8')
    expect(layout).toContain('.shell.shell-flush { max-inline-size: none; }')
    const misc = readFileSync(join(PUBLIC, 'css/misc.css'), 'utf8')
    expect(misc).toContain('html[data-page-width="standard"] main.shell.pd-shell { max-inline-size: none; }')
    // the bundles carry the exemption (the build regenerates both; check-css-bundles owns freshness)
    for (const b of ['board-bundle.css', 'projects-bundle.css']) {
      expect(readFileSync(join(PUBLIC, 'css', b), 'utf8')).toContain('html[data-page-width="standard"] main.shell.pd-shell { max-inline-size: none; }')
    }
  })

  it('the carriers ride the M40 ladder: hib-init v14 on every page + settings-page v22 (moved: v25, M46) + misc v25 + sw v481', () => {
    const pages = readdirSync(PUBLIC).filter((f) => f.endsWith('.html'))
    let initCount = 0
    let miscCount = 0
    for (const pg of pages) {
      const t = readFileSync(join(PUBLIC, pg), 'utf8')
      if (t.includes('hib-init.js?v=15')) initCount++
      if (t.includes('misc.css?v=29')) miscCount++
    }
    expect(initCount).toBe(24) // hib-init.js v13→v14 (25 pages; WEB-11 retired whiteboard.html — 24)
    expect(miscCount).toBe(20) // misc.css v28→v29 (21 carrier pages — the P// misc.css v25→v26 (21 carrier pages — M43/H03's register ride)T corrective round's shared empty-state register; WEB-11 retired whiteboard.html — 20)
    expect(readFileSync(join(PUBLIC, 'settings.html'), 'utf8')).toContain('settings-page.js?v=26')
    const sw = readFileSync(join(PUBLIC, 'sw.js'), 'utf8')
    expect(sw).toContain('const VERSION = "hibana-v505"')
    expect(sw).toContain('PREVIOUS: v481 (M40/S1')
    expect(sw).not.toContain('const VERSION = "hibana-v496"') // WEB-6: the previous rung is truly gone
  })
})
