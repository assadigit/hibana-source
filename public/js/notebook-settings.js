// notebook-settings.js — WEB-6 (the unified Quick Notebook round, the owner's
// order): the ONE settings modal for the whole module family. Everything the
// owner asked for lives here:
//   · VISIBILITY — the three module toggles (Scratch paper / Sticky notes / Read
//     later): a toggle PATCHes /api/settings immediately and applies the section's
//     hidden state CLIENT-SIDE (the section is display:none'd in place) — the
//     modal never closes, never re-renders under the cursor, and the server
//     re-render on the next swap/reload carries the same truth (the prefs ride
//     the users row — migration 0083).
//   · THE PAPER'S COLOR + PATTERN — PATCHed through the scratch paper's own row
//     (/api/scratchpaper — the same row the content saves through) via the
//     window.hibanaScratch API (scratchpaper.js); the pattern is lines | grid |
//     dots (the owner's three rulings).
//   · THE STICKY NOTES' DEFAULT COLOR — a users pref; the composer's hidden
//     color input + the modal state update WITHOUT a re-render (the NEXT note
//     create carries it through the form).
// The modal ships hidden inside the dashboard's #notebook fragment (the last
// child); this controller binds late (the htmx swap lesson) and re-binds on
// every swap. The focus trap rides app.js's shared helper.
;(() => {
  const _t = (k, f) => (window.hibanaI18n && window.hibanaI18n.t(k)) || f
  const $ = (sel) => document.querySelector(sel)
  let releaseTrap = null
  let bound = false

  const SECTIONS = {
    scratch: () => document.getElementById('scratchpaper'),
    notes: () => document.querySelector('#notebook .sticky-notes-title') ? scopeNotes() : null,
    ld: () => document.querySelector('[data-ld-section]'),
  }
  // The Sticky notes module = the head row (the h3 + View all — WEB-7 wrapped
  // them) + the composer + the cards row (contiguous siblings inside the card)
  // — wrap-free below the head, toggle each node.
  function scopeNotes() {
    const h3 = document.querySelector('#notebook .sticky-notes-title')
    if (!h3) return null
    // WEB-7: the h3 rides the .dash-note-headrow (with View all at its inline-end)
    // — the module's first node is the HEADROW; the walk starts after it.
    const start = h3.closest('.dash-note-headrow') || h3
    const nodes = [start]
    let n = start.nextElementSibling
    while (n && !n.matches('.ld-wrap, .nb-settings-modal, [data-ld-hidden]')) {
      nodes.push(n)
      n = n.nextElementSibling
    }
    return { nodes }
  }

  function applyVisibility(kind, visible) {
    if (kind === 'notes') {
      const scoped = scopeNotes()
      if (scoped) scoped.nodes.forEach((n) => { n.hidden = !visible })
    } else {
      const el = SECTIONS[kind]?.()
      if (el) el.hidden = !visible
    }
    // The modal's own data-state mirror (the re-bind paint reads it after swaps).
    const modal = $('[data-nb-modal]')
    if (modal) {
      const key = { scratch: 'scratch', notes: 'notes', ld: 'ld' }[kind]
      modal.setAttribute('data-nb-state-' + key, visible ? '1' : '0')
    }
  }

  function patchPrefs(body) {
    return fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {
      window.hibana?.toast(_t('nb.prefFailed', 'Could not save that — try again'), 'err')
    })
  }

  function paintToggles() {
    const modal = $('[data-nb-modal]')
    if (!modal) return
    modal.querySelectorAll('[data-nb-vis]').forEach((input) => {
      const kind = input.getAttribute('data-nb-vis')
      const state = modal.getAttribute('data-nb-state-' + kind)
      input.checked = state === '1'
    })
  }

  function paintSwatches() {
    const modal = $('[data-nb-modal]')
    const current = window.hibanaScratch?.getColor?.() || 'yellow'
    modal?.querySelectorAll('[data-nb-color-paper]').forEach((b) => {
      const on = b.getAttribute('data-nb-color-paper') === current
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
      b.classList.toggle('active', on)
    })
    const sticky = modal?.getAttribute('data-nb-state-sticky-color') || 'yellow'
    modal?.querySelectorAll('[data-nb-color-sticky]').forEach((b) => {
      const on = b.getAttribute('data-nb-color-sticky') === sticky
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
      b.classList.toggle('active', on)
    })
  }

  function paintPatterns() {
    const modal = $('[data-nb-modal]')
    const current = window.hibanaScratch?.getPattern?.() || 'lines'
    modal?.querySelectorAll('[data-nb-pattern]').forEach((b) => {
      const on = b.getAttribute('data-nb-pattern') === current
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
  }

  function openModal() {
    const modal = $('[data-nb-modal]')
    if (!modal) return
    paintToggles()
    paintSwatches()
    paintPatterns()
    modal.hidden = false
    const opener = document.activeElement instanceof Element ? document.activeElement : null
    releaseTrap = window.hibana?.focusTrap?.(modal, { restoreTo: opener }) || null
    const first = modal.querySelector('[data-nb-vis]')
    if (first) first.focus()
  }

  function closeModal() {
    const modal = $('[data-nb-modal]')
    if (!modal) return
    modal.hidden = true
    if (releaseTrap) { releaseTrap(); releaseTrap = null }
  }

  function bind() {
    const modal = $('[data-nb-modal]')
    if (!modal || bound) return
    bound = true
    // The ⋯ on the Quick Notebook head (delegated — the head churns with swaps).
    document.body.addEventListener('click', (e) => {
      if (e.target.closest('[data-nb-settings]')) { openModal(); return }
      if (e.target.closest('[data-nb-close]') || e.target === modal) { closeModal(); return }
      // Visibility toggles: instant client apply + immediate PATCH.
      const vis = e.target.closest('[data-nb-vis]')
      if (vis) {
        const kind = vis.getAttribute('data-nb-vis')
        const visible = vis.checked ? 1 : 0
        applyVisibility(kind, vis.checked)
        const key = { scratch: 'scratch_visible', notes: 'notes_visible', ld: 'link_dump_visible' }[kind]
        if (key) void patchPrefs({ [key]: visible })
        return
      }
      // Paper color: through the scratch row (the same LWW cycle as content).
      const pc = e.target.closest('[data-nb-color-paper]')
      if (pc) {
        window.hibanaScratch?.applyColor?.(pc.getAttribute('data-nb-color-paper'))
        paintSwatches()
        return
      }
      // Sticky default color: a users pref + the composer's hidden input, live.
      const sc = e.target.closest('[data-nb-color-sticky]')
      if (sc) {
        const name = sc.getAttribute('data-nb-color-sticky')
        modal.setAttribute('data-nb-state-sticky-color', name)
        const input = document.querySelector('#notebook form[data-note-compose] input[name="color"]')
        if (input) input.value = name
        void patchPrefs({ sticky_default_color: name })
        paintSwatches()
        return
      }
      // Pattern: through the scratch row.
      const pt = e.target.closest('[data-nb-pattern]')
      if (pt) {
        window.hibanaScratch?.applyPattern?.(pt.getAttribute('data-nb-pattern'))
        paintPatterns()
        return
      }
    })
    modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeModal() } })
  }

  function mount() {
    document.body.addEventListener('htmx:afterSwap', () => { bound = false; bind(); repaintFromState() })
    new MutationObserver(() => { if (!$('[data-nb-modal]')) bound = false; bind() }).observe(document.getElementById('notebook') || document.body, { childList: true, subtree: true })
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && $('[data-nb-modal]')?.hidden === false) closeModal()
    })
    bind()
  }

  /** After an htmx swap the server's fragment carries the CANONICAL prefs — re-apply
   *  them to the live sections (a swap may have restored a hidden section's DOM). */
  function repaintFromState() {
    const modal = $('[data-nb-modal]')
    if (!modal) return
    applyVisibility('scratch', modal.getAttribute('data-nb-state-scratch') === '1')
    applyVisibility('notes', modal.getAttribute('data-nb-state-notes') === '1')
    applyVisibility('ld', modal.getAttribute('data-nb-state-ld') === '1')
    const input = document.querySelector('#notebook form[data-note-compose] input[name="color"]')
    if (input) input.value = modal.getAttribute('data-nb-state-sticky-color') || 'yellow'
    // The paper's own state: the swap brings the server's EMPTY paper — the
    // scratchpaper.js binder re-hydrates it from its mirrors; only the attr re-applies.
    const paper = document.querySelector('[data-sp-paper]')
    const pattern = window.hibanaScratch?.getPattern?.() || 'lines'
    if (paper) paper.setAttribute('data-sp-pattern', pattern)
  }

  // scratchpaper.js calls these after ITS color/pattern applies so the modal's
  // pressed states stay truthful when the paper changes outside the modal.
  window.hibanaNotebook = { paintSwatches, paintPatterns }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
})()
