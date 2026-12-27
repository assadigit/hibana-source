// scratchpaper.js — WEB-1 (the Quick Notebook Expansion pack): the Scratch Paper
// controller. A standalone IIFE (the queue.js/notes-page.js shape — no module system on
// the static pages), owning:
//   · hydration from localStorage (hibana-scratchpaper-text / hibana-scratchpaper-color
//     / hibana-scratchpaper-saved-at — the hibana-* namespace; WEB-2 replaces the
//     storage layer with the account row, NEVER the UI shape);
//   · the debounced (~800ms) local autosave + the HONEST save-status surface: the
//     stamp advances ONLY after a successful write; a pending or failed save leaves
//     it untouched (queue.js's badge state vocabulary: Saving…/Saved);
//   · the settings modal (focus-trapped via app.js's shared focusTrap, Escape closes
//     with focus restore, the four palette swatches apply IMMEDIATELY on click);
//   · Clear + Undo through app.js's toast() actions API (the sticky-delete pattern);
//     Undo restores the EXACT previous text incl. line breaks and stays safe if a
//     newer edit happened before the toast expired (a generation counter guards it).
//
// The ruled-paper GEOMETRY lives in scratchpaper.css + scratchpaper-helpers.ts
// (SP_TOKENS) — this file only reads the tokens it must not invent:
const SP_RULE_GAP = 32 // px — = --sp-rule-gap 2rem (kept in lockstep; the e2e measures it)
const SP_DEBOUNCE_MS = 800

;(() => {
  const LS_TEXT = 'hibana-scratchpaper-text'
  const LS_COLOR = 'hibana-scratchpaper-color'
  const LS_SAVED_AT = 'hibana-scratchpaper-saved-at'
  const PALETTE = { yellow: '#FFF59D', green: '#BBF7D0', pink: '#FBCFE8', blue: '#BFDBFE' }
  const _t = (k, f) => (window.hibanaI18n && window.hibanaI18n.t(k)) || f

  const $ = (sel, root) => (root || document).querySelector(sel)
  let paper = null
  let clearBtn = null
  let stamp = null
  let saveEl = null
  let saveTimer = null
  let saveGen = 0 // in-flight save generation — an older write must never win
  let undoGen = 0 // clear/undo generation — a stale undo must never clobber newer edits

  const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* storage blocked — the paper stays usable, just not persisted */ } }

  /** Localized last-updated stamp: formatNoteDay's weekday+day grammar + HH:MM
   *  (the compact sticky's own recipe). FA gets fa-IR digits automatically. */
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
    if (state === 'saving') saveEl.textContent = _t('queue.saving', 'Saving…')
    else if (state === 'saved') saveEl.textContent = _t('queue.saved', 'Saved')
    else saveEl.textContent = _t('sp.notSaved', 'Not saved yet')
  }

  /** The stamp advances ONLY on a successful save (SPEC §4.4) — the ISO moment is
   *  persisted with the text so a reload shows the last CONFIRMED save, never a
   *  pending one. */
  function paintStamp(savedAtIso) {
    if (!stamp) return
    stamp.textContent = savedAtIso ? fmtStamp(savedAtIso) : _t('sp.notSaved', 'Not saved yet')
  }

  function applyColor(name) {
    if (!paper) return
    paper.style.setProperty('--sp-paper', PALETTE[name] || PALETTE.yellow)
    lsSet(LS_COLOR, name)
    const modal = $('[data-sp-modal]')
    if (modal) modal.querySelectorAll('.sp-swatch').forEach((b) => {
      const on = b.getAttribute('data-sp-color') === name
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
      b.classList.toggle('active', on)
    })
  }

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer)
    const gen = ++saveGen
    setSaveState('saving') // honest: a pending edit is NOT saved yet
    saveTimer = setTimeout(() => { void doSave(gen) }, SP_DEBOUNCE_MS)
  }

  async function doSave(gen) {
    if (!paper || gen !== saveGen) return // superseded by a newer edit — its own timer owns the write
    const text = paper.value
    try {
      // The local store is synchronous in practice; the async shape matches WEB-2's
      // fetch save so the state machine is already honest about in-flight writes.
      await Promise.resolve()
      const at = new Date().toISOString()
      lsSet(LS_TEXT, text)
      lsSet(LS_SAVED_AT, at)
      if (gen === saveGen) { // an edit landed DURING the write: keep "saving", its timer re-saves
        setSaveState('saved')
        paintStamp(at)
        syncClearDisabled()
      }
    } catch {
      setSaveState('idle') // failed — the stamp stays at the last SUCCESSFUL save
    }
  }

  function syncClearDisabled() {
    if (clearBtn) clearBtn.disabled = paper && paper.value.trim() === ''
  }

  /** Clear + Undo (SPEC §4.7): Clear empties the paper immediately, KEEPS the color,
   *  and toasts with an Undo action. The generation guard makes a late Undo (after
   *  another edit) a NO-OP — restoring stale content over newer edits is forbidden. */
  function onClear() {
    if (!paper || paper.value.trim() === '') return
    const before = paper.value
    const gen = ++undoGen
    paper.value = ''
    syncClearDisabled()
    scheduleSave() // the cleared state is itself an edit → debounced save
    const undo = () => {
      if (gen !== undoGen || !paper) return // superseded by a newer edit/clear — stay safe
      paper.value = before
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

  /** The settings modal: focus-trapped (app.js's shared helper), Escape closes with
   *  focus restored to the opener, colors apply IMMEDIATELY (no Apply/Cancel). */
  let releaseTrap = null
  function openModal() {
    const modal = $('[data-sp-modal]')
    const opener = document.activeElement instanceof Element ? document.activeElement : null
    if (!modal) return
    modal.hidden = false
    releaseTrap = window.hibana?.focusTrap?.(modal, { restoreTo: opener }) || null
    const first = modal.querySelector('.sp-swatch') || modal.querySelector('[data-sp-modal-close]')
    if (first) first.focus()
  }
  function closeModal() {
    const modal = $('[data-sp-modal]')
    if (!modal) return
    modal.hidden = true
    if (releaseTrap) { releaseTrap(); releaseTrap = null } // restores focus to the opener
  }

  function mount() {
    // ALWAYS register the late-arrival hooks first: on /app the dashboard (and the
    // paper with it) arrives AFTER DOMContentLoaded through the htmx swap of
    // /api/dashboard into main.shell-dash — an early return here would leave the
    // module deaf to the paper's arrival (the WEB-1 e2e's own find).
    document.body.addEventListener('htmx:afterSwap', () => bind(true))
    new MutationObserver(() => bind(true)).observe(document.getElementById('notebook') || document.body, { childList: true, subtree: true })
    bind(true)
  }

  /** Bind/hydrate the CURRENT paper node. `initial` distinguishes the first bind
   *  (hydrate from localStorage) from a re-bind after an htmx swap — a swap brings
   *  the SERVER's empty textarea, so the stored text/color/stamp always re-apply. */
  function bind(initial) {
    const fresh = $('[data-sp-paper]')
    if (!fresh || fresh === paper) return
    if (initial || !paper) paper = fresh
    else if (fresh !== paper) paper = fresh
    clearBtn = $('[data-sp-clear]')
    stamp = $('[data-sp-updated]')
    saveEl = $('[data-sp-save]')
    paper.value = lsGet(LS_TEXT) || ''
    applyColor(lsGet(LS_COLOR) || 'yellow')
    paintStamp(lsGet(LS_SAVED_AT))
    setSaveState('idle')
    syncClearDisabled()

    paper.addEventListener('input', () => { undoGen++; syncClearDisabled(); scheduleSave() }) // a newer edit invalidates any pending undo toast (SP-4's guard)
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = '1'
      clearBtn.addEventListener('click', onClear)
    }
    const settingsBtn = $('[data-sp-settings]')
    if (settingsBtn && !settingsBtn.dataset.bound) {
      settingsBtn.dataset.bound = '1'
      settingsBtn.addEventListener('click', openModal)
    }
    const modal = $('[data-sp-modal]')
    if (modal && !modal.dataset.bound) {
      modal.dataset.bound = '1'
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal() })
      modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeModal() } })
      const closeBtn = modal.querySelector('[data-sp-modal-close]')
      if (closeBtn) closeBtn.addEventListener('click', closeModal)
      modal.querySelectorAll('.sp-swatch').forEach((b) => {
        b.addEventListener('click', () => {
          applyColor(b.getAttribute('data-sp-color') || 'yellow') // immediate — never touches the text
          closeModal()
        })
      })
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
})()
