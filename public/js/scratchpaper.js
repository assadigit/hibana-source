// scratchpaper.js — WEB-6 (the unified Quick Notebook round): the Scratch Paper's
// rich-text surface. The WEB-1/2/5 persistence architecture is UNTOUCHED (the
// localStorage-first hydration, the ~800ms debounced PUT of the whole row through
// /api/scratchpaper, the LWW stamp + saveGen/undoGen guards, the queue fallback);
// what changed is the SURFACE (the owner's order):
//   · the paper is a CONTENTEDITABLE <div> — the owner's floating toolbar needs
//     inline markup (bullet/numbered lists, emoji, bold/italic/underline,
//     <mark> highlights). The SAVED row is the SANITIZED innerHTML — a strict
//     allowlist (sanitizeRich below) is the wall: only the toolbar's own
//     vocabulary (b/strong/i/em/u/mark/ul/ol/li/br/div/span-with-nothing) ever
//     reaches the row or renders back; everything else (scripts, styles, event
//     handlers, urls, images) is stripped. PASTE lands as plain text (a paste is
//     the user's words, never a foreign page's markup).
//   · the PATTERN (lines | grid | dots — the owner's ask) + the COLOR ride the
//     row (data-sp-pattern attr + the --sp-paper var); the UNIFIED settings modal
//     (notebook-settings.js) PATCHes them through this module's exposed
//     window.hibanaScratch API (applyColor/applyPattern/scheduleSave).
//   · the FLOATING TOOLBAR rides the selection: selecting text inside the paper
//     pops one compact pill (lists / emoji / B I U / highlight) positioned at the
//     selection's rect; commands run through document.execCommand (deprecated but
//     the ONLY cross-engine contenteditable API that preserves the user's undo
//     stack) followed by an immediate sanitize+save.
// The ruled-paper GEOMETRY lives in scratchpaper.css + scratchpaper-helpers.ts
// (SP_TOKENS) — this file only reads the tokens it must not invent.
const SP_DEBOUNCE_MS = 800

;(() => {
  const LS_TEXT = 'hibana-scratchpaper-text'
  const LS_COLOR = 'hibana-scratchpaper-color'
  const LS_PATTERN = 'hibana-scratchpaper-pattern'
  const LS_SAVED_AT = 'hibana-scratchpaper-saved-at'
  const LS_DIRTY = 'hibana-scratchpaper-dirty'
  const LS_EDITED_AT = 'hibana-scratchpaper-edited-at'
  const PALETTE = { yellow: '#FFF59D', green: '#BBF7D0', pink: '#FBCFE8', blue: '#BFDBFE' }
  const PATTERNS = ['lines', 'grid', 'dots']
  const _t = (k, f) => (window.hibanaI18n && window.hibanaI18n.t(k)) || f

  const $ = (sel, root) => (root || document).querySelector(sel)
  let paper = null
  let clearBtn = null
  let stamp = null
  let saveEl = null
  let saveTimer = null
  let saveGen = 0
  let undoGen = 0
  let lastEditAt = null
  let hydrated = false
  // WEB-6: the floating toolbar + the emoji popover (lazily built once, re-shown
  // per selection; both live inside .scratch-wrap so their absolute positioning
  // shares the paper's coordinate space).
  let toolbar = null
  let emojiPop = null
  let linkPop = null
  let popWrap = null
  let savedRangeForPopover = null // the paper's live selection, kept across the popover's click
  let pinned = false // WEB-7 #9: the head's tools-toggle dock state

  const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* storage blocked — the paper stays usable, just not persisted */ } }
  const lsDel = (k) => { try { localStorage.removeItem(k) } catch { /* same guard */ } }

  // ── THE SANITIZER (the wall — the saved row is allowlisted innerHTML) ───────
  // Walks a parsed DOM; keeps ONLY the toolbar's own vocabulary. Everything else
  // collapses to its text. WEB-7 widens the vocabulary by the owner's asks — each
  // addition carries its own guard, nothing is a passthrough:
  //   · H2–H5 (the stacked headings) — bare, zero attributes ever;
  //   · A (the link ask) — href is RE-DERIVED through SAFE_URL (http/https/mailto
  //     only; a scheme-less input gets https:// prepended; javascript:/data:/vbscript:
  //     DIE), and target/rel are FORCED literals written by the sanitizer itself —
  //     a user-supplied href never round-trips, it is re-validated every save;
  //   · UL class="sp-chk" + LI class="on" (the checklist ask) — the ONLY two
  //     class literals the wall knows; any other class dies (exact string match).
  const RICH_ALLOW = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'MARK', 'UL', 'OL', 'LI', 'BR', 'DIV', 'P', 'SPAN', 'H2', 'H3', 'H4', 'H5', 'A'])
  function safeUrl(raw) {
    let u = String(raw || '').trim()
    if (!u) return null
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u // scheme-less → assume the web
    try {
      const p = new URL(u)
      if (p.protocol === 'http:' || p.protocol === 'https:' || p.protocol === 'mailto:') return p.href
    } catch { /* unparseable — dies */ }
    return null
  }
  function sanitizeNode(node, out) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) { out.appendChild(document.createTextNode(child.nodeValue)); continue }
      if (child.nodeType !== Node.ELEMENT_NODE) continue // comments/PIs die
      const tag = child.tagName
      if (!RICH_ALLOW.has(tag)) {
        // An unknown element collapses to its TEXT content (the words survive,
        // the markup never does) — <script>/<style> are empty by then (their
        // .textContent is dropped wholesale: scripts never carry words).
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'SVG') continue
        sanitizeNode(child, out)
        continue
      }
      const clone = document.createElement(tag)
      // the ONLY guarded attributes the wall ever writes (never passthrough):
      if (tag === 'A') {
        const href = safeUrl(child.getAttribute('href'))
        if (href) {
          clone.setAttribute('href', href)
          clone.setAttribute('target', '_blank')
          clone.setAttribute('rel', 'noopener noreferrer')
        }
      } else if (tag === 'UL' && child.getAttribute('class') === 'sp-chk') {
        clone.setAttribute('class', 'sp-chk')
      } else if (tag === 'LI' && child.getAttribute('class') === 'on') {
        clone.setAttribute('class', 'on')
      }
      sanitizeNode(child, clone) // every other attribute is simply never copied
      out.appendChild(clone)
    }
  }
  function sanitizeRich(html) {
    const parse = document.createElement('div')
    parse.innerHTML = html // parsed in a detached tree — scripts never execute here
    const out = document.createElement('div')
    sanitizeNode(parse, out)
    return out.innerHTML
  }
  // The plain-text read for the "is the paper empty" checks + the honest Clear
  // guard (a lone <br> from a blank contenteditable is NOT content).
  function textOf(el) { return (el.innerText || el.textContent || '').replace(/\u200b/g, '') }

  // ── WEB-7 (the owner's #2): EMOJI NEVER WEARS A TEXT STYLE ─────────────────
  // "emojis should not be able to pick any text styles, because they're not
  // text" — every style the toolbar applies (b/strong/i/em/u/mark) is split at
  // emoji boundaries: the words keep the wrap, every emoji run (ZWJ families and
  // variation selectors included) moves OUT to the parent, in order. Runs after
  // every styling command + the emoji insertion + the paste — never on plain
  // typing (a mid-word caret must not be disturbed).
  const EMOJI_SEQ = /\p{Extended_Pictographic}(?:[\uFE0E\uFE0F])?(?:\u200D\p{Extended_Pictographic}(?:[\uFE0E\uFE0F])?)*/gu
  function liberateEmoji() {
    if (!paper) return
    for (let pass = 0; pass < 3; pass++) {
      let touched = false
      for (const el of Array.from(paper.querySelectorAll('b, strong, i, em, u, mark'))) {
        // partition this element's OWN childNodes into ordered segments:
        // [true, emoji] / [false, words] / [null, child element — stays wrapped]
        const segs = []
        for (const n of Array.from(el.childNodes)) {
          if (n.nodeType === Node.TEXT_NODE && n.nodeValue) {
            let last = 0
            EMOJI_SEQ.lastIndex = 0
            let m
            while ((m = EMOJI_SEQ.exec(n.nodeValue))) {
              if (m.index > last) segs.push([false, n.nodeValue.slice(last, m.index)])
              segs.push([true, m[0]])
              last = m.index + m[0].length
            }
            if (last === 0) segs.push([null, n]) // no emoji — keep the node as-is
            else if (last < n.nodeValue.length) segs.push([false, n.nodeValue.slice(last)])
          } else {
            segs.push([null, n])
          }
        }
        if (!segs.some((s) => s[0] === true)) continue // no emoji inside — untouched
        const frag = document.createDocumentFragment()
        let cur = el.cloneNode(false) // the same tag, empty — the words re-wrap here
        const flush = () => { if (cur.childNodes.length) { frag.appendChild(cur); cur = el.cloneNode(false) } }
        for (const [isEmoji, val] of segs) {
          if (isEmoji === true) { flush(); frag.appendChild(document.createTextNode(val)) } // FREE
          else if (isEmoji === false) { cur.appendChild(document.createTextNode(val)) }
          else { cur.appendChild(val) }
        }
        flush()
        el.replaceWith(frag)
        touched = true
      }
      if (!touched) break // nested wraps resolved (mark-in-b etc.) or none found
    }
  }

  function fmtStamp(iso) {
    const lang = document.documentElement.lang === 'fa' ? 'fa-IR' : 'en-GB'
    const d = new Date(iso)
    const day = d.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'short' })
    const time = d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hour12: false })
    return `${day} ${time}`
  }

  function setSaveState(state) {
    if (!saveEl) return
    saveEl.classList.toggle('is-saving', state === 'saving')
    if (state === 'saving') {
      saveEl.textContent = _t('queue.saving', 'Saving…')
      saveEl.hidden = false
    } else if (state === 'saved') {
      saveEl.textContent = _t('queue.saved', 'Saved')
      saveEl.hidden = false
    } else {
      saveEl.hidden = true
    }
  }

  function paintStamp(savedAtIso) {
    if (!stamp) return
    stamp.textContent = savedAtIso ? fmtStamp(savedAtIso) : _t('sp.notSaved', 'Not saved yet')
  }

  function applyColor(name) {
    if (!paper) return
    paper.style.setProperty('--sp-paper', PALETTE[name] || PALETTE.yellow)
    lsSet(LS_COLOR, name)
    window.hibanaNotebook?.paintSwatches?.()
  }

  function applyPattern(pattern) {
    if (!paper) return
    const p = PATTERNS.includes(pattern) ? pattern : 'lines'
    paper.setAttribute('data-sp-pattern', p)
    lsSet(LS_PATTERN, p)
    window.hibanaNotebook?.paintPatterns?.()
  }

  /** Paint + mirror the SERVER's row (a clean boot's GET, a lost LWW race, or the
   *  queue's drained confirmation). */
  function adopt(row) {
    if (!paper || !row || typeof row.updated_at !== 'string') return
    paintRow(typeof row.content === 'string' ? row.content : '', row.color || 'yellow', row.pattern || 'lines')
    lsSet(LS_SAVED_AT, row.updated_at)
    lsDel(LS_DIRTY)
    lsDel(LS_EDITED_AT)
    setSaveState('saved')
    paintStamp(row.updated_at)
    syncClearDisabled()
  }

  /** The ONE paint path: sanitized content in, pattern+color applied, local mirror. */
  function paintRow(html, color, pattern) {
    paper.innerHTML = sanitizeRich(html || '')
    applyColor(color)
    applyPattern(pattern)
    lsSet(LS_TEXT, paper.innerHTML)
  }

  function confirmSave(row, localAt, html) {
    const savedAt = row && typeof row.updated_at === 'string' ? row.updated_at : localAt
    lsSet(LS_TEXT, row && typeof row.content === 'string' ? row.content : html)
    lsSet(LS_SAVED_AT, savedAt)
    lsDel(LS_DIRTY)
    lsDel(LS_EDITED_AT)
    setSaveState('saved')
    paintStamp(savedAt)
    syncClearDisabled()
  }

  function enqueueOp(data) {
    try {
      if (window.hibanaQueue && typeof window.hibanaQueue.enqueue === 'function') {
        window.hibanaQueue.enqueue({ kind: 'scratchpaper', data })
      }
    } catch { /* queue unavailable — localStorage + the dirty-flag boot re-save carry it */ }
  }

  function scheduleSave(preserveAt) {
    if (saveTimer) clearTimeout(saveTimer)
    const gen = ++saveGen
    lastEditAt = preserveAt || new Date().toISOString()
    lsSet(LS_DIRTY, '1')
    lsSet(LS_EDITED_AT, lastEditAt)
    setSaveState('saving')
    saveTimer = setTimeout(() => { void doSave(gen) }, SP_DEBOUNCE_MS)
  }

  async function doSave(gen) {
    if (!paper || gen !== saveGen) return
    const html = sanitizeRich(paper.innerHTML)
    const color = lsGet(LS_COLOR) || 'yellow'
    const pattern = lsGet(LS_PATTERN) || 'lines'
    const data = { content: html, color, pattern, updated_at: lastEditAt }
    lsSet(LS_TEXT, html)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { enqueueOp(data); return }
    try {
      const res = await fetch('/api/scratchpaper', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) throw new Error('sp-save-' + res.status)
      const row = await res.json()
      if (gen !== saveGen) return
      if (row && row.applied === false) { adopt(row); return }
      confirmSave(row, lastEditAt, html)
    } catch {
      enqueueOp(data)
    }
  }

  async function hydrateFromServer() {
    try {
      const res = await fetch('/api/scratchpaper', { headers: { Accept: 'application/json' } })
      if (!res.ok) return
      const row = await res.json()
      if (!row || typeof row.updated_at !== 'string') return
      if (lsGet(LS_DIRTY) === '1') return
      adopt(row)
    } catch { /* offline — localStorage stands */ }
  }

  function onSpSynced(ev) {
    const row = ev && ev.detail
    if (!paper || !row || typeof row.updated_at !== 'string') return
    if (lastEditAt && row.updated_at < lastEditAt) return
    if (row.applied === false) { adopt(row); return }
    lsSet(LS_SAVED_AT, row.updated_at)
    lsDel(LS_DIRTY)
    lsDel(LS_EDITED_AT)
    setSaveState('saved')
    paintStamp(row.updated_at)
  }

  function syncClearDisabled() {
    if (clearBtn) clearBtn.disabled = paper ? textOf(paper).trim() === '' : true
  }

  function onClear() {
    if (!paper || textOf(paper).trim() === '') return
    const before = paper.innerHTML
    const gen = ++undoGen
    paper.innerHTML = ''
    syncClearDisabled()
    scheduleSave()
    const undo = () => {
      if (gen !== undoGen || !paper) return
      paper.innerHTML = before
      syncClearDisabled()
      scheduleSave()
    }
    window.hibana?.toast(
      _t('sp.cleared', 'Scratch paper cleared'),
      'info',
      6000,
      [{ label: _t('sp.undo', 'Undo'), onClick: undo }],
    )
  }

  // ── WEB-6: THE FLOATING TOOLBAR (the owner's ask) ───────────────────────────
  // One compact pill over the selection: lists / emoji / B I U / highlight. Built
  // once, repositioned per selectionchange inside the paper; commands ride
  // execCommand (preserves the user's undo stack) + immediate sanitize + save.
  const EMOJIS = ['😀','😄','😊','🥰','😎','🤔','😴','😅','👍','🙏','👏','💪','❤️','🔥','✨','⭐','📌','💡','✅','❌','⚠️','📝','📎','🔗','📅','⏰','🎯','🚀','🌱','🍀','🌙','☀️']
  function ensureToolbar() {
    if (toolbar || !popWrap) return
    toolbar = document.createElement('div')
    toolbar.className = 'sp-toolbar'
    toolbar.hidden = true
    toolbar.setAttribute('role', 'toolbar')
    toolbar.setAttribute('aria-label', _t('sp.textTools', 'Text tools'))
    const btn = (cmd, val, cls, label, titleKey, titleFallback) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'ghost icon-btn ' + cls
      b.setAttribute('data-cmd', cmd)
      if (val) b.setAttribute('data-val', val)
      b.setAttribute('aria-label', _t(titleKey, titleFallback))
      b.setAttribute('title', _t(titleKey, titleFallback))
      b.innerHTML = label
      return b
    }
    const sep = () => { const s = document.createElement('span'); s.className = 'sp-tb-sep'; return s }
    // WEB-7 #11: the stacked-heading menu (a native select — keyboard + SR correct)
    const headSel = document.createElement('select')
    headSel.className = 'sp-tb-heading'
    headSel.setAttribute('aria-label', _t('sp.heading', 'Heading'))
    headSel.setAttribute('title', _t('sp.heading', 'Heading'))
    for (const [val, key, fb] of [
      ['div', 'sp.bodyText', 'Body text'],
      ['h2', 'sp.hXL', 'Very large'],
      ['h3', 'sp.hL', 'Large'],
      ['h4', 'sp.hM', 'Medium'],
      ['h5', 'sp.hS', 'Small'],
    ]) {
      const o = document.createElement('option')
      o.value = val
      o.textContent = _t(key, fb)
      headSel.appendChild(o)
    }
    headSel.addEventListener('change', () => {
      runCmd('formatBlock', '<' + headSel.value + '>')
      headSel.value = 'div' // the rung is a verb, not a state — re-arm for the next pick
    })
    toolbar.append(
      headSel,
      sep(),
      btn('insertUnorderedList', null, 'sp-tb-ul', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/></svg>', 'sp.bullets', 'Bullet list'),
      btn('insertOrderedList', null, 'sp-tb-ol', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 5.5 5.5 4.5v3.5M3.5 11c0-.6.4-1 .9-1 .4 0 .7.2.9.6.1.3.1.6 0 .9L3.5 14h2.4M3.6 16.5c.2-.4.6-.6 1-.5.5 0 .9.4.9.9 0 .3-.1.5-.4.8l-1.6 1.4h2.2"/></svg>', 'sp.numbered', 'Numbered list'),
      (() => { // WEB-7 #12: the checklist
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'ghost icon-btn sp-tb-chk'
        b.setAttribute('aria-label', _t('sp.checklist', 'Checklist'))
        b.setAttribute('title', _t('sp.checklist', 'Checklist'))
        b.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><path d="m5.5 7 1.6 1.6L10 5.7"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14.5 6h6M14.5 16.5h6M14.5 20h4"/></svg>'
        return b
      })(),
      sep(),
      (() => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'ghost icon-btn sp-tb-emoji'
        b.setAttribute('aria-label', _t('sp.emoji', 'Add emoji'))
        b.setAttribute('title', _t('sp.emoji', 'Add emoji'))
        b.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5s1.2 1.8 3.5 1.8 3.5-1.8 3.5-1.8"/><path d="M9 9.5h.01M15 9.5h.01"/></svg>'
        return b
      })(),
      (() => { const sep = document.createElement('span'); sep.className = 'sp-tb-sep'; return sep })(),
      btn('bold', null, 'sp-tb-bold', '<b>B</b>', 'sp.bold', 'Bold'),
      btn('italic', null, 'sp-tb-italic', '<i>I</i>', 'sp.italic', 'Italic'),
      btn('underline', null, 'sp-tb-underline', '<u>U</u>', 'sp.underline', 'Underline'),
      btn('hiliteColor', '#FDE68A', 'sp-tb-hilite', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.5 5 5L9 16.5H6.5L4 14l8-10.5Z"/><path d="M4.5 20.5h15"/></svg>', 'sp.highlight', 'Highlight'),
      (() => { // WEB-7 #4: the de-highlight (the mark unwrap)
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'ghost icon-btn sp-tb-unmark'
        b.setAttribute('aria-label', _t('sp.unhighlight', 'Remove highlight'))
        b.setAttribute('title', _t('sp.unhighlight', 'Remove highlight'))
        b.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.5 5 5L9 16.5H6.5L4 14l8-10.5Z"/><path d="M4.5 20.5h15"/><path d="M3 3l18 18"/></svg>'
        return b
      })(),
      (() => { // WEB-7 #10: the link
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'ghost icon-btn sp-tb-link'
        b.setAttribute('aria-label', _t('sp.link', 'Link'))
        b.setAttribute('title', _t('sp.link', 'Link'))
        b.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.4 5.53"/><path d="M14 10a5 5 0 0 0-7.07 0L4.1 12.83a5 5 0 0 0 7.07 7.07l1.42-1.42"/></svg>'
        return b
      })(),
      sep(),
      (() => { // WEB-7 #3: the clear-formatting (every style off)
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'ghost icon-btn sp-tb-clearfmt'
        b.setAttribute('aria-label', _t('sp.clearFormat', 'Clear formatting'))
        b.setAttribute('title', _t('sp.clearFormat', 'Clear formatting'))
        b.innerHTML = '<span style="font-weight:700;font-size:0.78rem;letter-spacing:-0.02em">Tx</span>'
        return b
      })(),
    )
    toolbar.addEventListener('mousedown', (e) => e.preventDefault()) // keep the selection alive
    toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.classList.contains('sp-tb-emoji')) { toggleEmoji(); return }
      if (b.classList.contains('sp-tb-chk')) { toggleChecklist(); return }
      if (b.classList.contains('sp-tb-unmark')) { unmarkSelection(); afterEdit(); return }
      if (b.classList.contains('sp-tb-link')) { toggleLinkPop(); return }
      if (b.classList.contains('sp-tb-clearfmt')) { clearFormatting(); return }
      runCmd(b.getAttribute('data-cmd'), b.getAttribute('data-val'))
    })
    popWrap.appendChild(toolbar)

    emojiPop = document.createElement('div')
    emojiPop.className = 'sp-emoji-pop'
    emojiPop.hidden = true
    emojiPop.setAttribute('role', 'menu')
    emojiPop.setAttribute('aria-label', _t('sp.emoji', 'Add emoji'))
    // The popover's buttons keep the PAPER's selection alive: the click would
    // otherwise blur the paper and collapse the selection (the SP-T1 find — the
    // emoji then landed nowhere). mousedown-guard + the saved range restored.
    let savedRange = null
    emojiPop.addEventListener('mousedown', (e) => e.preventDefault())
    emojiPop.addEventListener('click', () => {
      if (savedRangeForPopover) {
        const sel = window.getSelection()
        sel?.removeAllRanges()
        sel?.addRange(savedRangeForPopover)
      }
    }, true)
    for (const em of EMOJIS) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = em
      b.setAttribute('aria-label', em)
      b.addEventListener('click', () => { insertEmoji(em); emojiPop.hidden = true })
      emojiPop.appendChild(b)
    }
    popWrap.appendChild(emojiPop)

    // WEB-7 #10: the LINK popover — one input + Apply (the emoji-pop grammar: the
    // live selection is saved on open + restored on apply, mousedown-guarded).
    linkPop = document.createElement('div')
    linkPop.className = 'sp-link-pop'
    linkPop.hidden = true
    linkPop.setAttribute('role', 'dialog')
    linkPop.setAttribute('aria-label', _t('sp.link', 'Link'))
    const linkInput = document.createElement('input')
    linkInput.type = 'text'
    linkInput.setAttribute('placeholder', _t('sp.linkUrl', 'Web address (https://…)'))
    linkInput.setAttribute('aria-label', _t('sp.linkUrl', 'Web address (https://…)'))
    linkInput.maxLength = 2048
    const linkApply = document.createElement('button')
    linkApply.type = 'button'
    linkApply.textContent = _t('sp.linkApply', 'Apply')
    const applyLink = () => {
      const url = safeUrl(linkInput.value)
      linkPop.hidden = true
      if (!url) { window.hibana?.toast?.(_t('sp.linkInvalid', 'Enter a valid web address (https://…)'), 'info', 4000); return }
      if (savedRangeForPopover) {
        const sel = window.getSelection()
        sel?.removeAllRanges()
        sel?.addRange(savedRangeForPopover)
      }
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && paper?.contains(sel.anchorNode)) {
        try { document.execCommand('createLink', false, url) } catch { /* fall through */ }
      } else if (paper) {
        // collapsed caret → insert the URL itself as the link's label
        try { document.execCommand('insertHTML', false, '<a href="' + url.replace(/"/g, '%22') + '">' + url.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]) + '</a>') } catch { /* the words stay */ }
      }
      normalizeLinks()
      afterEdit()
    }
    linkApply.addEventListener('click', applyLink)
    linkInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applyLink() }
      if (e.key === 'Escape') linkPop.hidden = true
    })
    linkPop.addEventListener('mousedown', (e) => e.preventDefault()) // keep the selection alive
    linkPop.append(linkInput, linkApply)
    popWrap.appendChild(linkPop)
  }

  function runCmd(cmd, val) {
    if (!paper) return
    paper.focus()
    try {
      if (cmd === 'hiliteColor') {
        // WEB-6 (the SP-T1 e2e's own find): the highlight NEVER rides execCommand —
        // Chromium's hiliteColor/backColor wrap a <span style="background-color">,
        // and the sanitizer (rightly) strips span attributes, erasing the highlight
        // on save. The manual <mark> wrap IS the sanitizer's own vocabulary: the
        // same element the saved row allows, styled by the sheet.
        void val
        wrapSelectionMark()
      } else {
        document.execCommand(cmd, false, val)
      }
    } catch { /* execCommand unavailable — the paper still saves the raw edit */ }
    // WEB-7 #2: an inline STYLE command never wraps an emoji — the words keep the
    // wrap, every emoji run moves out (in order).
    if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline' || cmd === 'hiliteColor') liberateEmoji()
    afterEdit()
  }

  /** The manual <mark> wrap: the highlight's belt-and-suspenders path. */
  function wrapSelectionMark() {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return
    const range = sel.getRangeAt(0)
    if (!paper.contains(range.commonAncestorContainer)) return
    const mark = document.createElement('mark')
    try {
      mark.appendChild(range.extractContents())
      range.insertNode(mark)
      sel.removeAllRanges()
      const after = document.createRange()
      after.selectNodeContents(mark)
      sel.addRange(after)
    } catch { /* an un-extractable range (a table-ish edge) — skip, the words stay */ }
  }

  function insertEmoji(em) {
    if (!paper) return
    paper.focus()
    try { document.execCommand('insertText', false, em) } catch { /* same guard */ }
    // WEB-7 #2: an emoji inserted at a caret inside a styled run is FREE the
    // moment it lands — it never inherits the wrap around the caret.
    liberateEmoji()
    afterEdit()
  }

  // ── WEB-7: the round's new commands ────────────────────────────────────────

  /** #3 CLEAR FORMATTING — every style off the selection: removeFormat (the
   *  b/i/u spans execCommand knows) + the heading block back to body text + the
   *  manual <mark> unwrap (removeFormat never touches our marks). */
  function clearFormatting() {
    if (!paper) return
    paper.focus()
    try {
      document.execCommand('removeFormat', false, null)
      document.execCommand('formatBlock', false, 'div') // a heading → body text
    } catch { /* the words stay */ }
    unmarkSelection()
    liberateEmoji()
    afterEdit()
  }

  /** #4 DE-HIGHLIGHT — unwrap every <mark> the selection touches (a collapsed
   *  caret unwraps the mark it sits in — the natural "take it off these words"). */
  function unmarkSelection() {
    if (!paper) return
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return
    const range = sel.getRangeAt(0)
    if (!paper.contains(range.commonAncestorContainer)) return
    if (sel.isCollapsed) {
      const host = (range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer)?.closest?.('mark')
      if (host && paper.contains(host)) host.replaceWith(...host.childNodes)
      return
    }
    for (const m of Array.from(paper.querySelectorAll('mark'))) {
      if (range.intersectsNode(m)) m.replaceWith(...m.childNodes)
    }
  }

  /** #12 THE CHECKLIST — a three-state cycle per the caret's block: a plain
   *  paragraph → a checklist (ul.sp-chk); a bullet list → a checklist; a
   *  checklist → back to a plain bullet list (the UL button removes the list
   *  entirely — that stays its verb). */
  function toggleChecklist() {
    if (!paper) return
    paper.focus()
    const sel = window.getSelection()
    const anchor = sel && sel.rangeCount > 0 ? (sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode) : null
    const ul = anchor ? anchor.closest('ul') : null
    if (ul && paper.contains(ul)) {
      ul.classList.toggle('sp-chk')
      // leaving a checklist clears the tick states (a plain list has no boxes)
      if (!ul.classList.contains('sp-chk')) ul.querySelectorAll(':scope > li.on').forEach((li) => li.classList.remove('on'))
    } else {
      try { document.execCommand('insertUnorderedList', false, null) } catch { return }
      const fresh = (sel && sel.rangeCount > 0 ? (sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode) : null)?.closest?.('ul')
      if (fresh && paper.contains(fresh)) fresh.classList.add('sp-chk')
    }
    afterEdit()
  }

  /** #10 LINKS — after any createLink/insertHTML pass, normalize what's on the
   *  paper: the href re-derived through safeUrl (the sanitizer re-derives it
   *  again on save — belt and suspenders), target/rel forced. */
  function normalizeLinks() {
    if (!paper) return
    for (const a of Array.from(paper.querySelectorAll('a'))) {
      const href = safeUrl(a.getAttribute('href'))
      if (!href) { a.replaceWith(...a.childNodes); continue }
      a.setAttribute('href', href)
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
    }
  }

  /** #10 the link popover's open/close — anchored under the toolbar pill. */
  function toggleLinkPop() {
    if (!linkPop) return
    if (linkPop.hidden) {
      const sel = window.getSelection()
      if (sel && sel.rangeCount > 0) savedRangeForPopover = sel.getRangeAt(0).cloneRange()
      const input = linkPop.querySelector('input')
      if (input) { input.value = ''; if (sel && !sel.isCollapsed) { input.focus?.() } }
    }
    linkPop.hidden = !linkPop.hidden
    if (!linkPop.hidden && toolbar) {
      const tr = toolbar.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      linkPop.style.left = Math.max(4, Math.min(tr.left, vw - 400)) + 'px'
      linkPop.style.top = (tr.bottom + 6) + 'px'
      const input = linkPop.querySelector('input')
      if (input && document.activeElement !== input && savedRangeForPopover && savedRangeForPopover.collapsed === false) input.focus()
    }
  }

  /** #9 THE TOOLS TOGGLE — the head's type-glyph button docks the toolbar under
   *  the paper's head (pinned: static, always visible, never repositioned by a
   *  selection) so the tools are reachable BY CLICK, not only by selecting. */
  function setPinned(on) {
    pinned = !!on
    if (!toolbar || !paper) return
    const toolsBtn = $('[data-sp-tools]')
    if (toolsBtn) toolsBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false')
    if (pinned) {
      toolbar.classList.add('is-pinned')
      toolbar.hidden = false
      toolbar.style.left = ''
      toolbar.style.top = ''
      paper.parentElement.insertBefore(toolbar, paper) // docked: head row → pill → paper
    } else {
      toolbar.classList.remove('is-pinned')
      toolbar.hidden = true
      popWrap.appendChild(toolbar)
    }
  }

  function afterEdit() {
    // Sanitize in place: strip anything the command may have smuggled in (a
    // paste-style span, an attribute), then save. The visual is unchanged for the
    // allowed vocabulary, so the caret never jumps.
    const clean = sanitizeRich(paper.innerHTML)
    if (clean !== paper.innerHTML) paper.innerHTML = clean
    undoGen++
    hideToolbar()
    syncClearDisabled()
    scheduleSave()
  }

  function hideToolbar() {
    // WEB-7 #9: a PINNED toolbar stays (the owner pinned it by click — a selection
    // change or blur never un-pins it; only the tools toggle does).
    if (toolbar && !pinned) toolbar.hidden = true
    if (emojiPop) emojiPop.hidden = true
    // NOTE: the LINK popover is NOT here — focusing its input fires selectionchange
    // (the selection leaves the paper), which would close the popover mid-typing.
    // Its dismissal is its own: Apply, Escape, or a click outside it (mount()).
  }

  function toggleEmoji() {
    if (!emojiPop) return
    if (emojiPop.hidden) {
      const sel = window.getSelection()
      if (sel && sel.rangeCount > 0) savedRangeForPopover = sel.getRangeAt(0).cloneRange()
    }
    emojiPop.hidden = !emojiPop.hidden
    if (!emojiPop.hidden && toolbar) {
      // open UNDER the toolbar pill, clamped inside the viewport (fixed coords)
      const tr = toolbar.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      emojiPop.style.left = Math.max(4, Math.min(tr.left, vw - 308)) + 'px'
      emojiPop.style.top = (tr.bottom + 6) + 'px'
    }
  }

  function positionToolbar() {
    if (!toolbar) return
    if (pinned) return // #9: the docked pill ignores the selection
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !paper.contains(sel.anchorNode)) { hideToolbar(); return }
    const rect = sel.getRangeAt(0).getBoundingClientRect()
    if (!rect || (rect.width === 0 && rect.height === 0)) { hideToolbar(); return }
    toolbar.hidden = false
    // VIEWPORT coordinates (position:fixed): centered over the selection, clamped
    // inside the viewport — never the page's layout, never an overflow source.
    const vw = document.documentElement.clientWidth
    let left = rect.left + rect.width / 2 - toolbar.offsetWidth / 2
    left = Math.max(4, Math.min(left, vw - toolbar.offsetWidth - 4))
    toolbar.style.left = left + 'px'
    toolbar.style.top = Math.max(4, rect.top - toolbar.offsetHeight - 8) + 'px'
  }

  function mount() {
    document.body.addEventListener('htmx:afterSwap', () => bind(true))
    new MutationObserver(() => bind(true)).observe(document.getElementById('notebook') || document.body, { childList: true, subtree: true })
    window.addEventListener('hibana:sp-synced', onSpSynced)
    window.addEventListener('online', () => { if (lsGet(LS_DIRTY) === '1') scheduleSave() })
    // The toolbar follows the selection (document-level: the paper churns through
    // htmx swaps). The mousedown guard keeps clicks inside the paper from closing
    // then reopening the pill mid-gesture.
    document.addEventListener('selectionchange', () => {
      if (!paper) return
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && paper.contains(sel.anchorNode)) positionToolbar()
      else hideToolbar()
    })
    // WEB-7 #9: the head's tools toggle pins/unpins the docked toolbar.
    document.addEventListener('click', (e) => {
      const t = e.target.closest?.('[data-sp-tools]')
      if (t) setPinned(!pinned)
    })
    // WEB-7 #10: the link popover closes on an outside click (its input's focus
    // fires selectionchange, so the selection-driven hide path can't own it).
    document.addEventListener('mousedown', (e) => {
      if (!linkPop || linkPop.hidden) return
      if (e.target.closest?.('.sp-link-pop') || e.target.closest?.('.sp-tb-link')) return
      linkPop.hidden = true
    })
    bind(true)
  }

  function bind(initial) {
    const fresh = $('[data-sp-paper]')
    if (!fresh || fresh === paper) return
    paper = fresh
    popWrap = paper.closest('.scratch-wrap') || paper.parentElement // the toolbar's DOM parent (fixed-positioned — layout-free)
    clearBtn = $('[data-sp-clear]')
    stamp = $('[data-sp-updated]')
    saveEl = $('[data-sp-save]')
    // Hydrate: the localStorage mirrors paint first (the offline cache).
    paintRow(lsGet(LS_TEXT) || '', lsGet(LS_COLOR) || 'yellow', lsGet(LS_PATTERN) || 'lines')
    paintStamp(lsGet(LS_SAVED_AT))
    setSaveState('idle')
    syncClearDisabled()
    ensureToolbar()

    paper.addEventListener('input', () => { undoGen++; syncClearDisabled(); scheduleSave() })
    // PASTE AS TEXT (the sanitizer's front door): a paste is words, never markup.
    paper.addEventListener('paste', (e) => {
      e.preventDefault()
      const text = (e.clipboardData || window.clipboardData)?.getData('text/plain') || ''
      try { document.execCommand('insertText', false, text) } catch { paper.append(document.createTextNode(text)) }
      // WEB-7 #2: a pasted emoji never inherits the wrap around the caret either.
      liberateEmoji()
      afterEdit()
    })
    // WEB-7 #12: clicking a checklist's checkbox zone (the li's inline-start
    // gutter) ticks/unticks it — the tick state is the li's own 'on' class (the
    // sanitizer's one allowed class literal on li).
    paper.addEventListener('click', (e) => {
      const li = e.target.closest?.('ul.sp-chk > li')
      if (!li || !paper.contains(li)) return
      const rect = li.getBoundingClientRect()
      const gutter = 26 // the checkbox zone: the li's padding-inline-start (1.55rem ≈ 25px) + slack
      const rtl = getComputedStyle(li).direction === 'rtl'
      const inZone = rtl ? (e.clientX > rect.right - gutter) : (e.clientX < rect.left + gutter)
      if (inZone) {
        e.preventDefault()
        li.classList.toggle('on')
        afterEdit()
      }
    })
    // WEB-7 #10: Ctrl/Cmd+click opens a link on the paper (a plain click places
    // the caret — contenteditable grammar; the modifier is the open gesture).
    paper.addEventListener('click', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const a = e.target.closest?.('a')
      if (!a || !paper.contains(a)) return
      const href = safeUrl(a.getAttribute('href'))
      if (href) { e.preventDefault(); window.open(href, '_blank', 'noopener') }
    })
    // Enter inside a list must NOT break out of the grid (the default div/br is
    // fine — line-height inherits); nothing else to do here, kept for clarity.
    paper.addEventListener('blur', hideToolbar)
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = '1'
      clearBtn.addEventListener('click', onClear)
    }
    // WEB-7 #9: a re-bound paper (an htmx morph swap) restores the pin state.
    if (pinned && toolbar) setPinned(true)
    if (initial && !hydrated) {
      hydrated = true
      const pendingAt = lsGet(LS_EDITED_AT)
      if (lsGet(LS_DIRTY) === '1' && pendingAt) scheduleSave(pendingAt)
      void hydrateFromServer()
    }
  }

  // WEB-6: the UNIFIED settings modal (notebook-settings.js) drives the paper's
  // color + pattern through this API — the paper's own row saves them (the same
  // debounced LWW cycle as the content).
  window.hibanaScratch = {
    applyColor(name) { applyColor(name); scheduleSave() },
    applyPattern(p) { applyPattern(p); scheduleSave() },
    getColor: () => lsGet(LS_COLOR) || 'yellow',
    getPattern: () => lsGet(LS_PATTERN) || 'lines',
    sanitizeRich, // exposed for the unit tests (the wall is directly testable)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
})()
