// scratchpaper.js — WEB-2 (the Quick Notebook Expansion pack): the Scratch Paper
// controller's ACCOUNT-LEVEL half. WEB-1 shipped the surface local-only; this version
// keeps the whole UI shape (the ruled paper, the toolbar, the modal, Clear/Undo — all
// WEB-1 laws untouched) and swaps the persistence layer for the account row behind
// /api/scratchpaper (SPEC §4.6) — through the repo's EXISTING sync architecture, never
// a second system:
//   · hydration: localStorage paints IMMEDIATELY (the offline cache — what the user
//     last saw, never a blank flash), then GET /api/scratchpaper reconciles when it
//     answers. A dirty flag (a pending local edit never confirmed by the server) makes
//     the local text outrank the server row until its own save cycle drains; a clean
//     boot adopts the server truth (another device's edit shows up on reload).
//   · the debounced (~800ms) save PUTs the WHOLE row {content, color, updated_at} —
//     updated_at is the edit's own moment (the canvas LWW key), so an older response
//     can never overwrite newer content: the saveGen generation guard discards a
//     superseded write's result client-side, and the server's stamp compare skips an
//     older write even if it lands late.
//   · offline/failure: the write falls back to the shared queue (queue.js's
//     'scratchpaper' whole-object op) — the queue flushes it on reconnect and the
//     'hibana:sp-synced' event returns the server row so the stamp advances only on
//     the server's own confirmation. localStorage stays the offline mirror (a closed
//     session's pending edit re-saves on the next boot through the dirty flag).
//   · the HONEST save-status surface is unchanged: the stamp advances ONLY after a
//     successful server save; a pending or failed save leaves it untouched (queue.js's
//     badge vocabulary: Saving…/Saved).
//
// The ruled-paper GEOMETRY lives in scratchpaper.css + scratchpaper-helpers.ts
// (SP_TOKENS) — this file only reads the tokens it must not invent:
const SP_DEBOUNCE_MS = 800

;(() => {
  const LS_TEXT = 'hibana-scratchpaper-text'
  const LS_COLOR = 'hibana-scratchpaper-color'
  const LS_SAVED_AT = 'hibana-scratchpaper-saved-at'
  const LS_DIRTY = 'hibana-scratchpaper-dirty' // '1' while a local edit awaits server confirmation
  const LS_EDITED_AT = 'hibana-scratchpaper-edited-at' // the pending edit's OWN moment (the LWW key survives a closed session — a boot re-save must not re-stamp it now and steal a win from a newer server row)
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
  let lastEditAt = null // the ISO moment of the last edit — the LWW key every save sends
  let hydrated = false // one GET reconcile per page load (re-binds re-apply local state)

  const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* storage blocked — the paper stays usable, just not persisted */ } }
  const lsDel = (k) => { try { localStorage.removeItem(k) } catch { /* same guard */ } }

  /** Localized last-updated stamp: formatNoteDay's weekday+day grammar + HH:MM
   *  (the compact sticky's own recipe). FA gets fa-IR digits automatically. */
  function fmtStamp(iso) {
    const lang = document.documentElement.lang === 'fa' ? 'fa-IR' : 'en-GB'
    const d = new Date(iso)
    const day = d.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'short' })
    const time = d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hour12: false })
    return `${day} ${time}`
  }

  // WEB-4 (live audit bug): the header carries ONE "last successful update" marker
  // (SPEC §3.2 — the stamp). The save span is a TRANSIENT state hint: it must stay
  // invisible while idle, otherwise the idle fragment's "Not saved yet" renders
  // twice side by side (the stamp says it too). Shown only for 'saving'/'saved';
  // back to hidden on idle — the stamp alone carries the persistent truth.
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

  /** The stamp advances ONLY on a successful SERVER save (SPEC §4.4/§4.6) — the ISO
   *  moment is confirmed with the text so a reload shows the last CONFIRMED save,
   *  never a pending one. */
  function paintStamp(savedAtIso) {
    if (!stamp) return
    stamp.textContent = savedAtIso ? fmtStamp(savedAtIso) : _t('sp.notSaved', 'Not saved yet')
  }

  function applyColor(name) {
    if (!paper) return
    paper.style.setProperty('--sp-paper', PALETTE[name] || PALETTE.yellow)
    lsSet(LS_COLOR, name)
    const modal = $('[data-sp-modal]')
    if (modal) modal.querySelectorAll('.scratch-swatch').forEach((b) => {
      const on = b.getAttribute('data-sp-color') === name
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
      b.classList.toggle('active', on)
    })
  }

  /** Paint + mirror the SERVER's row (a clean boot's GET, a lost LWW race, or the
   *  queue's drained confirmation). Only ever called when no newer local edit is
   *  pending (the callers' guards) — the server truth IS the paper. */
  function adopt(row) {
    if (!paper || !row || typeof row.updated_at !== 'string') return
    paper.value = typeof row.content === 'string' ? row.content : ''
    applyColor(row.color || 'yellow')
    lsSet(LS_TEXT, paper.value)
    lsSet(LS_SAVED_AT, row.updated_at)
    lsDel(LS_DIRTY)
    lsDel(LS_EDITED_AT)
    setSaveState('saved')
    paintStamp(row.updated_at)
    syncClearDisabled()
  }

  /** A server save is CONFIRMED: clear the dirty flag, mirror the confirmed text,
   *  advance the stamp to the server's own moment. */
  function confirmSave(row, localAt, text) {
    const savedAt = row && typeof row.updated_at === 'string' ? row.updated_at : localAt
    lsSet(LS_TEXT, row && typeof row.content === 'string' ? row.content : text)
    lsSet(LS_SAVED_AT, savedAt)
    lsDel(LS_DIRTY)
    lsDel(LS_EDITED_AT)
    setSaveState('saved')
    paintStamp(savedAt)
    syncClearDisabled()
  }

  /** The offline/failure path: the whole-object op rides the shared outbox (SPEC
   *  §4.6 — "use the existing account-level sync/outbox architecture"). queue.js's
   *  flush PUTs it on reconnect; its stamp carries the edit's TRUE moment so the
   *  server's LWW compare stays honest however late it drains. */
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
    // preserveAt: the boot re-send of a pending edit keeps its ORIGINAL moment — a
    // newer server row must keep its LWW win over a long-closed older edit.
    lastEditAt = preserveAt || new Date().toISOString()
    lsSet(LS_DIRTY, '1')
    lsSet(LS_EDITED_AT, lastEditAt) // survives the tab closing — the boot re-save re-sends the TRUE moment
    setSaveState('saving') // honest: a pending edit is NOT saved yet
    saveTimer = setTimeout(() => { void doSave(gen) }, SP_DEBOUNCE_MS)
  }

  async function doSave(gen) {
    if (!paper || gen !== saveGen) return // superseded by a newer edit — its own timer owns the write
    const text = paper.value
    const color = lsGet(LS_COLOR) || 'yellow'
    const data = { content: text, color, updated_at: lastEditAt }
    lsSet(LS_TEXT, text) // the offline cache always mirrors the UI (the reload/boot path)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { enqueueOp(data); return }
    try {
      const res = await fetch('/api/scratchpaper', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) throw new Error('sp-save-' + res.status)
      const row = await res.json()
      if (gen !== saveGen) return // an edit landed DURING the write: keep "saving", its timer re-saves — an older response never overwrites newer local content
      if (row && row.applied === false) {
        // LWW loss (D-W2-2, the canvas law): the server holds a STRICTLY newer row
        // (another device). With no newer local edit (saveGen is current) the server
        // row wins — the newest truth is shown, the older local text is superseded.
        adopt(row)
        return
      }
      confirmSave(row, lastEditAt, text)
    } catch {
      // Network failure / server error — the outbox takes the op; the stamp stays at
      // the last SUCCESSFUL server save (a 400-class reject drops at flush per the
      // queue's invalid-input law while localStorage keeps the text — never lost).
      enqueueOp(data)
    }
  }

  /** Boot reconcile: localStorage already painted; the GET answers the account truth.
   *  A dirty flag (pending edit) outranks the row — the save cycle reconciles it. */
  async function hydrateFromServer() {
    try {
      const res = await fetch('/api/scratchpaper', { headers: { Accept: 'application/json' } })
      if (!res.ok) return // offline / session / pre-migration window — localStorage stands
      const row = await res.json()
      if (!row || typeof row.updated_at !== 'string') return // no server row yet — the local paper stands
      if (lsGet(LS_DIRTY) === '1') return // pending local edits outrank the server row
      adopt(row)
    } catch { /* offline — localStorage stands */ }
  }

  /** queue.js flushed our op: its PUT answer is the confirmation. A row older than
   *  the newest local edit is ignored (that edit's own cycle owns the write); a lost
   *  LWW race adopts the server's newer truth; otherwise the stamp advances. */
  function onSpSynced(ev) {
    const row = ev && ev.detail
    if (!paper || !row || typeof row.updated_at !== 'string') return
    if (lastEditAt && row.updated_at < lastEditAt) return // a newer local edit is pending — never regress the stamp
    if (row.applied === false) { adopt(row); return }
    lsSet(LS_SAVED_AT, row.updated_at)
    lsDel(LS_DIRTY)
    lsDel(LS_EDITED_AT)
    setSaveState('saved')
    paintStamp(row.updated_at)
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
    const first = modal.querySelector('.scratch-swatch') || modal.querySelector('[data-sp-modal-close]')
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
    // WEB-2: the queue's drained op + the reconnect re-save. The dirty-flag boot
    // re-save inside bind covers a closed session's pending edit.
    window.addEventListener('hibana:sp-synced', onSpSynced)
    window.addEventListener('online', () => { if (lsGet(LS_DIRTY) === '1') scheduleSave() })
    bind(true)
  }

  /** Bind/hydrate the CURRENT paper node. `initial` distinguishes the first bind
   *  (hydrate + reconcile with the account row) from a re-bind after an htmx swap —
   *  a swap brings the SERVER's empty textarea, so the stored text/color/stamp always
   *  re-apply, a pending edit re-saves, and the ONE-per-load server GET stays put. */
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
      modal.querySelectorAll('.scratch-swatch').forEach((b) => {
        b.addEventListener('click', () => {
          applyColor(b.getAttribute('data-sp-color') || 'yellow') // immediate — never touches the text
          scheduleSave() // WEB-2: the color is part of the account row — it saves with the same debounced cycle
          closeModal()
        })
      })
    }
    if (initial && !hydrated) {
      hydrated = true
      // A pending edit from a closed session: restore its TRUE moment (never re-stamp
      // it now — a newer server row must keep its LWW win) and let its own cycle save.
      const pendingAt = lsGet(LS_EDITED_AT)
      if (lsGet(LS_DIRTY) === '1' && pendingAt) scheduleSave(pendingAt)
      void hydrateFromServer()
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
})()
