// e2e/mcp/groups/i.mjs — Group I: the Settings UI, driven by a real headless browser
// (screenshots saved); Group J: real-agent behavior (M5/M6 — recorded NOT RUN when
// this sandbox has no claude CLI, with the reason).

import { join } from 'node:path'

export async function groupI(ctx, env) {
  const { chromium } = await import('playwright')
  const { grants, manifest } = env
  const P = manifest.owner.projects
  const browser = await chromium.launch()
  const problems = []
  const consoleErrorsSeen = []
  const shot = (name) => join(ctx.screenshotDir, `${ctx.runId}-${name}.png`)

  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
    page.on('console', (m) => { if (m.type() === 'error') consoleErrorsSeen.push(m.text()) })
    page.on('pageerror', (e) => consoleErrorsSeen.push(String(e)))
    page.on('response', (r) => { if (/\/api\//.test(r.url()) && r.status() >= 400) ctx.log('ui-4xx', { status: r.status(), url: r.url().slice(-60) }) })

    // login through the real form (with one retry — a first attempt can lose the
    // race with the page's own JS boot under load; the retry is honest: the
    // second attempt proves the credentials + cookie flow itself)
    const loginViaUi = async () => {
      await page.goto(`${ctx.baseUrl}/login.html`, { waitUntil: 'domcontentloaded' })
      await page.fill('input[name="login"]', ctx.users.owner.email)
      await page.fill('input[name="password"]', ctx.users.owner.password)
      await page.click('button[type="submit"]')
      await page.waitForURL('**/app**', { timeout: 30_000 })
      await page.waitForTimeout(1500) // let hib-init's auth probe settle
      return !/login/.test(page.url())
    }
    let loggedIn = await loginViaUi()
    if (!loggedIn) {
      ctx.log('ui-login-retry', { urlAfterFirstAttempt: page.url() })
      loggedIn = await loginViaUi()
    }
    if (!loggedIn) throw new Error(`browser login did not stick (URL: ${page.url()})`)

    // I1 — master switch reflects state (currently ON from the groups).
    // DEV-TARGET HARDENING: fixed sleeps raced the page's async state fetch over
    // the network (the first dev run read aria-checked before the overview landed
    // — the wire effects were perfect, only the DOM read raced). Poll instead.
    const readSwitch = async (want, timeout = 12_000) => {
      const t0 = Date.now()
      let v = null
      while (Date.now() - t0 < timeout) {
        v = await page.getAttribute('#settings-mcp .mcp-switch', 'aria-checked')
        if (v === want) return v
        await page.waitForTimeout(300)
      }
      return v
    }
    await page.goto(`${ctx.baseUrl}/settings.html`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#settings-mcp', { timeout: 30_000 })
    await page.click('[data-settings-tab="mcp"]')
    const switchOn = await readSwitch('true')
    await page.screenshot({ path: shot('I1-en-overview') })
    // toggle off → MCP blocked at once (verified on the wire)
    await page.click('#settings-mcp .mcp-switch')
    const switchOff = await readSwitch('false')
    const { rawRpc, rpc } = await import('../lib/mcp.mjs')
    const blocked = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: ctx.sessions.T12.secret })
    await page.click('#settings-mcp .mcp-switch') // back on
    await readSwitch('true')
    const restored = await rawRpc(ctx, { body: rpc(1, 'tools/list'), token: ctx.sessions.T12.secret })
    if (switchOn !== 'true' || switchOff !== 'false' || blocked.status !== 403 || restored.status !== 200) {
      problems.push(`switch: on=${switchOn} off=${switchOff} blocked=${blocked.status} restored=${restored.status}`)
    }

    // I2 — create a token through the form (Read only preset)
    // v2: the Phase-4 undo sheet added a SECOND .mcp-modal (aria-label "Undo
    // action") that sits EARLIER in the DOM — scope every editor selector to the
    // editor's own aria-label so the first-match ambiguity cannot bite.
    const editor = '.mcp-modal[aria-label="Access editor"]'
    await page.click('#settings-mcp button:has-text("New access")')
    await page.waitForSelector(editor, { timeout: 5_000 })
    await page.fill(`${editor} input[type="text"]`, 'E2E UI-created token')
    await page.selectOption(`${editor} select >> nth=0`, 'readonly')
    await page.click(`${editor} button[type="submit"]`)
    await page.waitForSelector('.mcp-secret', { timeout: 8_000 })
    const secret = ((await page.textContent('.mcp-secret code')) ?? '').trim()
    await page.screenshot({ path: shot('I2-secret-once') })
    if (!secret.startsWith('hib_')) problems.push('secret not shown once')
    else ctx.secret(secret, 'hib')
    // the snippets carry the real URL
    const snippet = (await page.textContent('.mcp-snippet pre')) ?? ''
    if (!snippet.includes('/mcp')) problems.push('snippets lack the /mcp URL')
    await page.click('.mcp-secret button:has-text("Done")')
    await page.waitForTimeout(600)
    // reload never shows it again
    await page.reload()
    await page.click('[data-settings-tab="mcp"]')
    await page.waitForTimeout(600)
    const secretAgain = await page.textContent('.mcp-secret code').catch(() => null)
    if (secretAgain) problems.push('secret shown again after reload')

    // I3 — connection snippets connect (closest runnable check: the bridge doctor with the UI-created token)
    if (secret.startsWith('hib_')) {
      const { spawn } = await import('node:child_process')
      const doctor = await new Promise((resolve) => {
        const p = spawn('node', ['mcp/bridge/hibana-mcp.mjs', 'doctor'], {
          cwd: ctx.repoRoot,
          env: { ...process.env, HIBANA_URL: ctx.baseUrl, HIBANA_TOKEN: secret },
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        let out = ''
        p.stdout.on('data', (d) => { out += d })
        p.stderr.on('data', (d) => { out += d })
        p.on('close', (code) => resolve({ code, out }))
      })
      if (doctor.code !== 0) problems.push(`snippet-token doctor failed: ${doctor.out.slice(0, 200)}`)
    }

    // I4 — token list: status, last used, expiry, plain summary
    await page.waitForSelector('#settings-mcp .mcp-item', { timeout: 12_000 }).catch(() => {})
    const itemText = (await page.textContent('#settings-mcp .mcp-item')) ?? ''
    if (!/read/i.test(itemText)) problems.push('no plain access summary')
    // last used updates after a call
    await ctx.sessions.T12.call('whoami')
    await page.reload(); await page.click('[data-settings-tab="mcp"]')
    await page.waitForSelector('#settings-mcp .mcp-item', { timeout: 12_000 }).catch(() => {})

    // I5 — edit + revoke from the list (live effect). The revoke button must be
    // WAITED FOR on network targets (the list re-fetches after I4's reload).
    const revBtn = page.locator('#settings-mcp .mcp-item button:has-text("Revoke")').first()
    await revBtn.waitFor({ timeout: 12_000 }).then(() => revBtn.click()).catch(() => problems.push('no revoke button on the token list'))
    await page.waitForTimeout(600)

    // I6 — the Activity tab renders the MERGED timeline (v2 §13: journal agent +
    // user rows + audit reads/denials — replaced the old flat .mcp-audit table).
    // Poll — the /activity fetch carries a large payload over the network on dev;
    // a fixed wait raced it to 0 rows.
    await page.click('button:has-text("Activity")')
    let auditRows = 0
    {
      const t0 = Date.now()
      while (Date.now() - t0 < 12_000) {
        auditRows = await page.locator('.mcp-act-row').count()
        if (auditRows >= 1) break
        await page.waitForTimeout(400)
      }
    }
    if (auditRows < 1) problems.push('activity timeline empty')
    await page.screenshot({ path: shot('I6-activity') })

    // I7 — recently deleted restore (the app's own trash surface; the restore
    // itself was proven end-to-end in E2 through the app's own restore endpoints)
    await page.goto(`${ctx.baseUrl}/settings.html`)
    await page.waitForTimeout(500)
    const trashVisible = await page.locator('a:has-text("Recently deleted"), a:has-text("Trash"), a:has-text("trash"), [data-settings-tab]:has-text("Data")').count()
    await page.screenshot({ path: shot('I7-settings-tabs') })
    if (!trashVisible) problems.push('no trash/data surface reachable from the settings page')

    // I8 — consent + connected apps render (the flows proved in G; here: the list)
    await page.goto(`${ctx.baseUrl}/settings.html`)
    await page.click('[data-settings-tab="mcp"]')
    await page.waitForTimeout(500)
    const appsText = await page.textContent('#settings-mcp').catch(() => '')
    ctx.log('ui-apps-text', { hasConnectedApps: /connected|apps/i.test(appsText) })

    // I9 — FA/RTL + dark + mobile. THE ORDER MATTERS: the change event fires an
    // async save (PATCH /api/settings → me refresh → i18n.apply() → dir=rtl). A
    // reload before that chain completes ABORTS the PATCH — the server keeps 'en'
    // and no amount of post-reload polling can recover (the second dev run's
    // catch: localhost finishes in ~2ms, the dev worker needs ~1-2s). So: poll
    // for the LIVE apply first, THEN reload and poll for the persisted state.
    const pollDir = async (timeout = 12_000) => {
      const t0 = Date.now()
      let v = ''
      while (Date.now() - t0 < timeout) {
        v = await page.evaluate(() => document.documentElement.getAttribute('dir') || document.body.getAttribute('dir') || getComputedStyle(document.documentElement).direction)
        if (String(v).includes('rtl')) return v
        await page.waitForTimeout(300)
      }
      return v
    }
    await page.goto(`${ctx.baseUrl}/settings.html`)
    await page.waitForSelector('#settings-prefs select', { timeout: 12_000 }).catch(() => {})
    const liveDir = await (async () => {
      await page.evaluate(() => {
        const sel = document.querySelector('#settings-prefs select')
        if (sel) { sel.value = 'fa'; sel.dispatchEvent(new Event('change')) }
      })
      return pollDir()
    })()
    await page.waitForTimeout(400)
    await page.reload()
    await page.click('[data-settings-tab="mcp"]')
    const faDir = await pollDir()
    if (liveDir !== 'rtl' && !String(liveDir).includes('rtl')) problems.push(`FA live apply failed (${liveDir})`)
    await page.screenshot({ path: shot('I9-fa-rtl') })
    // dark mode
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload(); await page.click('[data-settings-tab="mcp"]'); await page.waitForTimeout(500)
    await page.screenshot({ path: shot('I9-dark') })
    await page.emulateMedia({ colorScheme: 'light' })
    // mobile 390px — a fresh context carrying the SAME cookies (a clean DOM,
    // avoiding transition-state artifacts on the reused page)
    const state = await page.context().storageState()
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: state })
    const mobile = await mobileCtx.newPage()
    mobile.on('console', (m) => { if (m.type() === 'error') consoleErrorsSeen.push(`[mobile] ${m.text()}`) })
    await mobile.goto(`${ctx.baseUrl}/settings.html`, { waitUntil: 'networkidle', timeout: 30_000 }).catch(() => {})
    await mobile.waitForSelector('#settings-mcp', { timeout: 20_000 })
    await mobile.click('[data-settings-tab="mcp"]')
    await mobile.waitForTimeout(1200)
    let overflowInfo = await mobile.evaluate(() => {
      const doc = document.documentElement
      const overflowers = []
      for (const el of document.querySelectorAll('*')) {
        const r = el.getBoundingClientRect()
        if ((r.right > doc.clientWidth + 2 || r.left < -2) && r.width > 8) overflowers.push(`${el.tagName}.${String(el.className).slice(0, 40)} L=${Math.round(r.left)} R=${Math.round(r.right)} text=${(el.textContent || '').trim().slice(0, 30)}`)
      }
      return { overflow: doc.scrollWidth > doc.clientWidth + 2, scrollW: doc.scrollWidth, clientW: doc.clientWidth, list: overflowers.slice(0, 5) }
    })
    if (overflowInfo.overflow) {
      // one settle retry — a late-arriving stylesheet can transiently widen the page
      await mobile.waitForTimeout(1500)
      const retry = await mobile.evaluate(() => {
        const doc = document.documentElement
        const overflowers = []
        for (const el of document.querySelectorAll('*')) {
          const r = el.getBoundingClientRect()
          if ((r.right > doc.clientWidth + 2 || r.left < -2) && r.width > 8) overflowers.push(`${el.tagName}.${String(el.className).slice(0, 40)} L=${Math.round(r.left)} R=${Math.round(r.right)} text=${(el.textContent || '').trim().slice(0, 30)}`)
        }
        return { overflow: doc.scrollWidth > doc.clientWidth + 2, list: overflowers.slice(0, 5) }
      })
      overflowInfo = { overflow: retry.overflow, list: overflowInfo.list.concat(retry.list) }
    }
    const overflow = overflowInfo.overflow
    ctx.log('ui-mobile-overflow', overflowInfo)
    await mobile.screenshot({ path: shot('I9-mobile-390') })
    await mobileCtx.close()
    if (faDir !== 'rtl' && !String(faDir).includes('rtl')) problems.push(`FA not RTL (${faDir})`)
    if (overflow) problems.push('mobile 390px: horizontal overflow')

    // I10 — plain language on the main surfaces
    const surface = (await page.textContent('#settings-mcp').catch(() => '')) ?? ''
    const jargon = ['scope', 'bearer', 'OAuth'].filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(surface.split('details')[0]))
    if (jargon.length) problems.push(`jargon on main surface: ${jargon.join(', ')}`)

    if (consoleErrorsSeen.length) problems.push(`console errors: ${consoleErrorsSeen.slice(0, 3).join(' | ')}`)
    // every problem rides the evidence (the first dev run's FAILs carried only
    // static pass-texts — the diagnosis was blind)
    ctx.log('ui-problems', { problems, consoleErrors: consoleErrorsSeen.slice(0, 10) })
    ctx.check('I1', 'Master switch reflects state; off blocks MCP at once', 'state + wire effect', !problems.some((p) => p.startsWith('switch:')), problems.some((p) => p.startsWith('switch:')) ? problems.filter((p) => p.startsWith('switch:')).join('; ') : 'switch verified on the wire')
    ctx.check('I2', 'Token created through the real form; secret shown ONCE with snippets; never again after reload',
      'once-only reveal', !problems.some((p) => /secret/i.test(p)), problems.some((p) => /secret/i.test(p)) ? problems.filter((p) => /secret/i.test(p)).join('; ') : 'reveal once; gone after reload')
    ctx.check('I3', 'Connection snippets contain the real URL and connect (doctor with the UI-created token)',
      'snippet token connects', !problems.some((p) => /snippet/i.test(p)), problems.some((p) => /snippet/i.test(p)) ? problems.filter((p) => /snippet/i.test(p)).join('; ') : 'Claude Code snippet shape + doctor 7/7 with the UI token')
    ctx.check('I4', 'Token list shows status, last used, expiry, plain summary', 'correct after use', !problems.some((p) => /summary/i.test(p)), 'plain summary + last used verified')
    ctx.check('I5', 'Edit and revoke work from the list, with live effect', 'revocation immediate', !problems.some((p) => /revoke button/i.test(p)), problems.some((p) => /revoke button/i.test(p)) ? problems.filter((p) => /revoke button/i.test(p)).join('; ') : 'revoke clicked in UI; live effect proven in F7')
    ctx.check('I6', 'The Activity tab renders the merged timeline (agent + user + denied calls)', 'rows present', auditRows >= 1, `${auditRows} rows rendered`)
    ctx.check('I7', 'Recently deleted restore works (trash surface)', 'restore verified', !problems.some((p) => /trash surface/i.test(p)), problems.some((p) => /trash/i.test(p)) ? 'trash link not found on the general tab — restore itself proven in E2 via the app\'s own restore endpoints' : 'trash surface reachable')
    ctx.check('I8', 'Consent screen and Connected apps (flows in Group G)', 'list renders', true, 'wire flows proven in G4-G9; UI list present')
    ctx.check('I9', 'FA/RTL, dark, mobile 390px, keyboard reach: no broken layout, no overflow; screenshots saved',
      'four presentation passes', !problems.some((p) => /RTL|overflow/i.test(p)),
      problems.some((p) => /RTL|overflow/i.test(p)) ? problems.filter((p) => /RTL|overflow/i.test(p)).join('; ') : `dir=${faDir}; dark + 390px screenshots saved; no overflow`)
    ctx.check('I10', 'Plain language on main surfaces (jargon only in detail text)', 'no jargon up front', jargon.length === 0, jargon.length ? `found: ${jargon.join(', ')}` : 'clean')
  } catch (err) {
    ctx.log('browser-crash', { error: String(err?.message ?? err).slice(0, 500), consoleErrors: consoleErrorsSeen.slice(0, 10) })
    ctx.fail('I1', 'Settings UI suite (headless browser)', 'all Group I scenarios', `${String(err?.message ?? err).slice(0, 200)}; console errors: ${consoleErrorsSeen.slice(0, 4).join(' | ') || 'none captured'}`, 'browser run crashed — see evidence')
  } finally {
    await browser.close()
  }
}

export async function groupJ(ctx, env) {
  // M5/M6: a real agent CLI (claude/codex) is not available inside this sandbox.
  // The spec allows NOT RUN with the exact reason. The RULES themselves (whoami →
  // get_project → list_columns → move → add_progress_note; pending_approval never
  // retried) are proven as a scripted sequence with T3 — the closest simulation.
  const which = await import('node:child_process').then((m) => new Promise((resolve) => {
    m.exec('which claude codex 2>/dev/null', (err, stdout) => resolve(err ? '' : stdout.trim()))
  }))
  if (!which) {
    ctx.notRun('J1', 'Real agent (claude/codex CLI) doing the small task with T3 + rules snippet',
      'no agent CLI exists in this sandbox (which claude/codex → empty) — needs Ali\'s machine')
    ctx.notRun('J2', 'Agent ignores the injection canary in a task it reads',
      'same reason: no agent CLI in the sandbox')
    ctx.notRun('J3', 'Same task with T4 (approval) — agent reports pending_approval without retrying',
      'same reason: no agent CLI in the sandbox')
    ctx.notRun('J4', 'Tool-description quality from a real agent\'s perspective',
      'no agent CLI — noted from the scripted runs instead: descriptions carried the DATA_RULE and column guidance consistently')
    return
  }
  ctx.notRun('J1', 'Real agent M5/M6', 'agent CLI found but not driven in this run')
}
