import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'

const PORT = 3099
const server = spawn('node', ['--import', 'tsx', 'src/server.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, DB_PATH: '/tmp/hibana-e2e.db', PORT: String(PORT), NODE_ENV: 'development', RATE_LIMIT_DISABLE: '1', OPEN_REGISTRATION: 'true', GITHUB_OWNER: 'x', GITHUB_REPO: 'y', GITHUB_TOKEN: 'x', OWNER_EMAIL: 't@t.local', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_SECRET: 'x' },
  stdio: 'ignore',
})
await new Promise((r) => setTimeout(r, 4000))

const browser = await chromium.launch()
const page = await browser.newPage()
await page.addInitScript(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch {} })
const BASE = `http://localhost:${PORT}`
await page.goto(`${BASE}/login.html`)
await page.fill('[name="login"]', 'e2e-sp@test.local')
await page.fill('[name="password"]', 'e2e-password-123')
await page.click('button[type="submit"]')
await page.waitForURL('**/app', { timeout: 10000 })
await page.waitForTimeout(2000)

await page.evaluate(() => {
  const p = document.querySelector('[data-sp-paper]')
  p.innerHTML = ''
  p.focus()
})
const huge = ('one two three four five six seven eight nine ten — ').repeat(40)
const out = await page.evaluate((t) => {
  const p = document.querySelector('[data-sp-paper]')
  p.focus()
  const dt = new DataTransfer()
  dt.setData('text/plain', t)
  p.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  return {
    len: (p.textContent || '').length,
    sh: p.scrollHeight,
    ch: p.clientHeight,
    text: p.textContent,
    html: p.innerHTML.slice(0, 300),
    cs: (() => { const c = getComputedStyle(p); return { ff: c.fontFamily, fs: c.fontSize, lh: c.lineHeight, ww: c.overflowWrap, pad: c.padding } })(),
  }
}, huge)
console.log('PASTE RESULT:', JSON.stringify(out, null, 1))
await browser.close()
server.kill()
process.exit(0)
