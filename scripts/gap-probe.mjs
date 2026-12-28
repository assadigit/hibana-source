import { chromium } from 'playwright'
const b = await chromium.launch()
const page = await b.newPage()
await page.addInitScript(() => { try { localStorage.setItem('hibana-tour-done', '1') } catch {} })
await page.goto('https://hibana.ir/login.html')
await page.fill('[name="login"]', 'qa-test@hibana.ir')
await page.fill('[name="password"]', 'Hibana-QA-2026!')
await page.click('button[type="submit"]')
await page.waitForURL('**/app', { timeout: 20000 })
await page.waitForSelector('.sticky-notes-title', { timeout: 20000 })
await page.waitForTimeout(800)
const probe = await page.evaluate(() => {
  const h3 = document.querySelector('.sticky-notes-title')
  const form = document.querySelector('form[data-note-compose]')
  const seg = form.querySelector('.seg')
  const box = document.getElementById('note-compose-box')
  const between = (a, b) => Math.round(b.getBoundingClientRect().top - a.getBoundingClientRect().bottom)
  return {
    h3Bottom: Math.round(h3.getBoundingClientRect().bottom),
    formTop: Math.round(form.getBoundingClientRect().top),
    formMarginTop: getComputedStyle(form).marginTop,
    h3MarginBottom: getComputedStyle(h3).marginBottom,
    h3ToForm: between(h3, form),
    formToSeg: between(form, seg),
    segToBox: between(seg, box),
    boxHeight: Math.round(box.getBoundingClientRect().height),
    sheets: Array.from(document.styleSheets).map((s) => (s.href || 'inline').split('/').pop()).filter((h) => h.includes('quicknotes') || h.includes('bundle')),
    winningMarginRule: (() => {
      // which rule wins the form's margin-top? (margin-block-start maps to margin-top in LTR)
      const form = document.querySelector('form[data-note-compose]')
      const hits = []
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.selectorText && (rule.style?.marginTop || rule.style?.marginBlockStart) && form.matches(rule.selectorText)) {
              hits.push((sheet.href || 'inline').split('/').pop() + ' :: ' + rule.selectorText + ' → ' + (rule.style.marginTop || rule.style.marginBlockStart))
            }
          }
        } catch {}
      }
      return hits.length ? hits : 'NO margin rule matches the form — the 12px comes from somewhere else (a parent gap / a sibling?)'
    })(),
    parentGap: (() => {
      const form = document.querySelector('form[data-note-compose]')
      const card = form.closest('.notebook, .card, section')
      return card ? getComputedStyle(card).rowGap + ' / ' + getComputedStyle(card).display : 'no card'
    })(),
    h3Prev: (() => {
      const h3 = document.querySelector('.sticky-notes-title')
      const prev = h3.previousElementSibling
      return prev ? prev.tagName + '.' + (typeof prev.className === 'string' ? prev.className.split(' ')[0] : '') + ' bottom=' + Math.round(prev.getBoundingClientRect().bottom) : 'none'
    })(),
  }
})
console.log(JSON.stringify(probe, null, 2))
await b.close()
