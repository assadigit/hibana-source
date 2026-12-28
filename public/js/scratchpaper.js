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
  let popWrap = null
  let savedRangeForPopover = null // the paper's live selection, kept across the popover's click

  const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* storage blocked — the paper stays usable, just not persisted */ } }
  const lsDel = (k) => { try { localStorage.removeItem(k) } catch { /* same guard */ } }

  // ── THE SANITIZER (the wall — the saved row is allowlisted innerHTML) ───────
  // Walks a parsed DOM; keeps ONLY the toolbar's own vocabulary with no
  // attributes at all. Everything else collapses to its text. Static, no
  // innerHTML round-trips of foreign markup beyond the one parse.
  const RICH_ALLOW = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'MARK', 'UL', 'OL', 'LI', 'BR', 'DIV', 'P', 'SPAN'])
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
      sanitizeNode(child, clone) // attributes are simply never copied — a clean clone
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
    toolbar.append(
      btn('insertUnorderedList', null, 'sp-tb-ul', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/></svg>', 'sp.bullets', 'Bullet list'),
      btn('insertOrderedList', null, 'sp-tb-ol', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 5.5 5.5 4.5v3.5M3.5 11c0-.6.4-1 .9-1 .4 0 .7.2.9.6.1.3.1.6 0 .9L3.5 14h2.4M3.6 16.5c.2-.4.6-.6 1-.5.5 0 .9.4.9.9 0 .3-.1.5-.4.8l-1.6 1.4h2.2"/></svg>', 'sp.numbered', 'Numbered list'),
      (() => { const sep = document.createElement('span'); sep.className = 'sp-tb-sep'; return sep })(),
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
    )
    toolbar.addEventListener('mousedown', (e) => e.preventDefault()) // keep the selection alive
    toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.classList.contains('sp-tb-emoji')) { toggleEmoji(); return }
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
    afterEdit()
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
    if (toolbar) toolbar.hidden = true
    if (emojiPop) emojiPop.hidden = true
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
      afterEdit()
    })
    // Enter inside a list must NOT break out of the grid (the default div/br is
    // fine — line-height inherits); nothing else to do here, kept for clarity.
    paper.addEventListener('blur', hideToolbar)
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = '1'
      clearBtn.addEventListener('click', onClear)
    }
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
