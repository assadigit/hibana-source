// linkdump.js — WEB-3 (the Quick Notebook Expansion pack): the Link Dump's client
// controller. The section renders server-side inside the dashboard's #notebook
// fragment (below the sticky carousel, SPEC §3's fixed order); this controller owns
// every behavior:
//   · CAPTURE (SPEC §6.3): Enter-to-save (the optional Save button is the companion).
//     The input clears ONLY on success and the new link lands at the TOP. The client
//     pre-validates http(s) (the same rule the route enforces — a javascript:/data:
//     URL dies inline, never at the server); the client ALSO guards the
//     duplicate-Enter/double-click: one in-flight capture at a time (a pending
//     request swallows further Enters) + a same-URL guard (an immediate re-submit of
//     the URL that just landed answers the inline "already dumped" notice — the
//     server's 5-minute window backs it up, D-W3-2).
//   · DELETE + UNDO (SPEC §6.6): the sticky-delete toast pattern — the row leaves
//     immediately, the toast carries Undo, and Undo re-POSTs the SAME id (identity
//     + ordering preserved by construction: the id and created_at never change).
//   · CLEAR ALL + UNDO (SPEC §6.6): the whole visible collection leaves, the toast's
//     Undo re-POSTs every row with its own id + created_at (exact collection, exact
//     order). NOT hiding (the rows are really gone until Undo).
//   · VISIBILITY (SPEC §6.2 option B): the eye toggle REMOVES the section from the
//     layout (PATCH /api/settings {link_dump_visible:0}); the restore chip stays
//     reachable inside the notebook card (data-ld-hidden). The pref is account-level
//     (the users row) so it rides sessions + devices.
//   · OFFLINE (SPEC §6.7): every write that cannot reach the server falls to the
//     shared queue (queue.js's 'linkdump' per-row ops — the whole-object model
//     where it fits, per-row ops otherwise): add {id,url,created_at} / del {id} /
//     clear {restore:[...]}. The CLIENT-generated uuid is the row's identity on
//     both sides, so undo + sync never duplicate.
// WEB-3 renders the URL/domain fallback preview ONLY — no remote fetches (WEB-4
// owns rich metadata + SSRF).
;(() => {
  const LS_LAST_URL = 'hibana-ld-last-url' // the just-captured URL (the client same-URL guard)
  const _t = (k, f) => (window.hibanaI18n && window.hibanaI18n.t(k)) || f
  const $ = (sel, root) => (root || document).querySelector(sel)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))

  let inFlight = false // one capture at a time — the duplicate-Enter guard's first wall
  let lastStamp = 0 // the monotonic capture clock — same-millisecond captures must NEVER tie

  /** A distinct, monotonically increasing capture moment. Two captures inside one
   *  millisecond would tie on created_at and the collection's order would fall to
   *  physical insert order — which a Clear All + Undo ROUND TRIP INVERTS (the
   *  restore re-inserts newest-first, so the fresh rowids flip the tiebreak; the
   *  LD-5 e2e's own find). A +1ms nudge keeps every stamp unique and the order a
   *  property of the DATA (SPEC §6.6's exact-ordering law holds across the round
   *  trip by construction). */
  function nextStamp() {
    const now = Date.now()
    const t = now > lastStamp ? now : lastStamp + 1
    lastStamp = t
    return new Date(t).toISOString()
  }

  const isHttpUrl = (raw) => {
    try {
      const u = new URL(raw)
      return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname
    } catch {
      return false
    }
  }

  function showErr(input, errEl, msg) {
    if (errEl) { errEl.textContent = msg; errEl.hidden = false }
    if (input) input.setAttribute('aria-invalid', 'true')
  }
  function clearErr(input, errEl) {
    if (errEl) { errEl.textContent = ''; errEl.hidden = true }
    if (input) input.removeAttribute('aria-invalid')
  }

  /** The offline path: queue.js's per-row op. The uuid identity is generated HERE
   *  (offline-born rows carry their own id — rule 2's offline-creatable class), so
   *  a later undo/delete targets the SAME row the server will hold. */
  function enqueue(kind, data) {
    try {
      if (window.hibanaQueue && typeof window.hibanaQueue.enqueue === 'function') {
        window.hibanaQueue.enqueue({ kind, data })
      }
    } catch { /* queue unavailable — the write is lost to this session only */ }
  }

  /** Paint a link row client-side (the immediate landing at the top). Mirrors
   *  linkRowHtml's shape (linkdump-helpers.ts) — the server's next re-render
   *  replaces it with the canonical bytes. */
  function makeRow(link) {
    const li = document.createElement('li')
    li.className = 'ld-row'
    li.id = 'ld-' + link.id
    li.setAttribute('data-ld-row', link.id)
    const label = link.domain || link.url
    const a = document.createElement('a')
    a.className = 'ld-link'
    a.href = link.url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    const dom = document.createElement('span')
    dom.className = 'ld-domain'
    dom.dir = 'ltr'
    dom.textContent = label
    const url = document.createElement('span')
    url.className = 'ld-url small muted'
    url.dir = 'ltr'
    url.textContent = link.url
    a.append(dom, url)
    const del = document.createElement('button')
    del.type = 'button'
    del.className = 'ghost danger icon-btn ld-del'
    del.setAttribute('data-ld-del', link.id)
    del.setAttribute('aria-label', _t('ld.delete', 'Delete'))
    del.setAttribute('title', _t('ld.delete', 'Delete'))
    del.textContent = '✕'
    li.append(a, del)
    return li
  }

  function syncEmptyState(rowsEl) {
    if (!rowsEl) return
    let empty = rowsEl.querySelector('.ld-empty')
    if (rowsEl.querySelectorAll('.ld-row').length === 0) {
      if (!empty) {
        empty = document.createElement('li')
        empty.className = 'ld-empty small muted'
        empty.textContent = _t('ld.empty', 'Nothing dumped yet — paste a link above.')
        rowsEl.appendChild(empty)
      }
    } else if (empty) empty.remove()
    const clearBtn = $('[data-ld-clear]')
    if (clearBtn) clearBtn.disabled = rowsEl.querySelectorAll('.ld-row').length === 0
  }

  function insertRow(link) {
    const rowsEl = $('[data-ld-rows]')
    if (!rowsEl) return
    const existing = rowsEl.querySelector(`[data-ld-row="${link.id}"]`)
    if (existing) return // never duplicate (the undo race's belt)
    const empty = rowsEl.querySelector('.ld-empty')
    if (empty) empty.remove()
    rowsEl.insertBefore(makeRow(link), rowsEl.firstChild) // newest first — the top
    syncEmptyState(rowsEl)
  }

  function removeRow(id) {
    const row = $(`[data-ld-row="${id}"]`)
    if (row) row.remove()
    syncEmptyState($('[data-ld-rows]'))
  }

  /** Capture — SPEC §6.3's whole law in one function. */
  async function capture(input, errEl) {
    const raw = (input.value || '').trim()
    if (!raw) return
    if (!isHttpUrl(raw)) {
      showErr(input, errEl, _t('ld.invalidUrl', 'Only http(s) links are accepted'))
      input.focus()
      return
    }
    clearErr(input, errEl)
    if (inFlight) return // the duplicate-Enter guard: a pending request swallows Enters
    // The client same-URL guard: the URL that JUST landed (this tab) answers the
    // inline notice — the accidental re-paste of the same link never re-POSTs.
    let lastUrl = null
    try { lastUrl = localStorage.getItem(LS_LAST_URL) } catch { /* storage blocked */ }
    if (lastUrl === raw) {
      showErr(input, errEl, _t('ld.dupUrl', 'Already in your link dump'))
      input.select()
      return
    }
    inFlight = true
    const id = crypto.randomUUID()
    const created_at = nextStamp()
    const row = { id, url: raw, domain: '', created_at }
    try { row.domain = new URL(raw).hostname.toLowerCase() } catch { /* the route re-derives */ }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      // Offline: the op rides the queue; the row lands locally (SPEC §6.7 — the
      // identity is the client uuid, the drain POSTs the same body).
      insertRow(row)
      input.value = ''
      try { localStorage.setItem(LS_LAST_URL, raw) } catch { /* storage blocked */ }
      enqueue('linkdump_add', { id, url: raw, created_at })
      return
    }
    try {
      const res = await fetch('/api/linkdump', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, url: raw, created_at }),
      })
      if (res.status === 400) {
        // The route's Zod wall (a scheme the client check missed — an exotic shape)
        showErr(input, errEl, _t('ld.invalidUrl', 'Only http(s) links are accepted'))
        input.select()
        return
      }
      if (!res.ok) throw new Error('ld-capture-' + res.status)
      const body = await res.json()
      const link = body && body.link ? body.link : row
      insertRow(link) // the server's row (its domain derivation is canonical)
      if (body && body.deduped) {
        // The server's window answered an existing row — honest inline notice, the
        // input still clears (the capture DID land — as the row already there).
        showErr(input, errEl, _t('ld.dupUrl', 'Already in your link dump'))
      }
      input.value = ''
      try { localStorage.setItem(LS_LAST_URL, raw) } catch { /* storage blocked */ }
    } catch {
      // Network failure — the outbox takes the op (never lost); the row stays.
      insertRow(row)
      input.value = ''
      try { localStorage.setItem(LS_LAST_URL, raw) } catch { /* storage blocked */ }
      enqueue('linkdump_add', { id, url: raw, created_at })
    } finally {
      inFlight = false
    }
  }

  /** Delete one + Undo (SPEC §6.6): the row leaves immediately; Undo re-POSTs the
   *  SAME id + created_at (identity + ordering preserved). */
  async function delOne(id) {
    const row = $(`[data-ld-row="${id}"]`)
    if (!row) return
    const link = {
      id,
      url: (row.querySelector('.ld-url') || {}).textContent || '',
      domain: (row.querySelector('.ld-domain') || {}).textContent || '',
      created_at: new Date().toISOString(), // the row's own moment is server-held; the undo carries a fresh stamp only if the row was mid-flight
    }
    // Read the canonical row from the server's answer for the undo body.
    removeRow(id)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueue('linkdump_del', { id })
    } else {
      try {
        const res = await fetch('/api/linkdump/' + id, { method: 'DELETE' })
        if (res.ok) {
          const body = await res.json().catch(() => null)
          if (body && body.link) { link.url = body.link.url; link.created_at = body.link.created_at }
        } else if (res.status !== 404) {
          throw new Error('ld-del-' + res.status)
        }
      } catch {
        enqueue('linkdump_del', { id })
      }
    }
    window.hibana?.toast(
      _t('ld.deleted', 'Link deleted'),
      'info',
      6000,
      [{
        label: _t('ld.undo', 'Undo'),
        onClick: () => {
          // The SAME id re-POSTs — the server answers the existing row on a replay,
          // so identity + ordering survive (never a duplicate).
          fetch('/api/linkdump', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: link.id, url: link.url, created_at: link.created_at }),
          })
            .then((r) => { if (r.ok) insertRow({ id: link.id, url: link.url, domain: link.domain, created_at: link.created_at }) })
            .catch(() => enqueue('linkdump_add', { id: link.id, url: link.url, created_at: link.created_at }))
        },
      }],
    )
  }

  /** Clear All + collection Undo (SPEC §6.6): the whole visible collection leaves;
   *  the toast's Undo re-POSTs every row with its OWN id + created_at. */
  async function clearAll() {
    const rowsEl = $('[data-ld-rows]')
    if (!rowsEl) return
    const rows = $$('.ld-row', rowsEl)
    if (rows.length === 0) return
    const collection = rows.map((r) => ({
      id: r.getAttribute('data-ld-row'),
      url: (r.querySelector('.ld-url') || {}).textContent || '',
      domain: (r.querySelector('.ld-domain') || {}).textContent || '',
    }))
    rowsEl.innerHTML = ''
    syncEmptyState(rowsEl)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueue('linkdump_clear', {})
    } else {
      try {
        const res = await fetch('/api/linkdump/clear', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        })
        if (!res.ok) throw new Error('ld-clear-' + res.status)
        const body = await res.json().catch(() => null)
        if (body && Array.isArray(body.links) && body.links.length) {
          // The server's canonical answer (created_at included) feeds the undo body.
          for (let i = 0; i < collection.length; i++) {
            const srv = body.links.find((l) => l.id === collection[i].id)
            if (srv) collection[i].created_at = srv.created_at
          }
        }
      } catch {
        enqueue('linkdump_clear', {})
      }
    }
    window.hibana?.toast(
      _t('ld.cleared', 'Link dump cleared'),
      'info',
      8000,
      [{
        label: _t('ld.undo', 'Undo'),
        onClick: () => {
          fetch('/api/linkdump/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ restore: collection.map((c) => ({ id: c.id, url: c.url, created_at: c.created_at || new Date().toISOString() })) }),
          })
            .then(async (r) => {
              if (!r.ok) throw new Error('restore failed')
              // Refetch the canonical order (the collection's exact ordering law).
              const res = await fetch('/api/linkdump', { headers: { Accept: 'application/json' } })
              if (res.ok) {
                const body = await res.json()
                const rowsEl2 = $('[data-ld-rows]')
                if (rowsEl2 && Array.isArray(body.links)) {
                  // The server answers NEWEST-FIRST; insertRow prepends, so walking
                  // that list would REVERSE the collection (LD-5's own find). Append
                  // instead: the first (newest) row is prepended into the empty list,
                  // every following row lands AFTER it — the served order is the DOM
                  // order, byte-for-byte.
                  rowsEl2.innerHTML = ''
                  let anchor = null
                  for (const l of body.links) {
                    const li = makeRow(l)
                    anchor ? rowsEl2.insertBefore(li, anchor.nextSibling) : rowsEl2.insertBefore(li, rowsEl2.firstChild)
                    anchor = li
                  }
                  syncEmptyState(rowsEl2)
                }
              }
            })
            .catch(() => {
              enqueue('linkdump_clear', { restore: collection.map((c) => ({ id: c.id, url: c.url, created_at: c.created_at })) })
            })
        },
      }],
    )
  }

  /** Visibility (SPEC §6.2 option B): hide REMOVES the section (the pref PATCH);
   *  show re-renders through the notebook fragment's re-GET so the server carries
   *  the truth. Both paths keep the rows untouched (hiding is never deleting). */
  function patchVisible(v) {
    return fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link_dump_visible: v }),
    }).then(async (r) => {
      if (!r.ok) throw new Error('ld-pref-' + r.status)
      // The notebook fragment re-render carries the new visibility (the server's
      // own bytes — the canonical shape, never a client rebuild).
      if (window.htmx) {
        const mode = document.querySelector('form[data-note-compose] input[name="kind"]')?.value
        const params = new URLSearchParams()
        if (mode === 'list' || mode === 'note') params.set('mode', mode)
        if (document.querySelector('#notebook.notebook-dash-wrap')) params.set('dashboard', '1')
        const qs = params.toString()
        window.htmx.ajax('GET', `/api/notes${qs ? '?' + qs : ''}`, { target: '#notebook', swap: 'outerHTML' })
      }
    }).catch(() => {
      window.hibana?.toast(_t('ld.prefFailed', 'Could not save that — try again'), 'err')
    })
  }

  function bind() {
    const form = $('[data-ld-compose]')
    if (!form) return
    if (!form.dataset.bound) {
      form.dataset.bound = '1'
      form.addEventListener('submit', (e) => {
        e.preventDefault()
        const input = $('[data-ld-input]')
        const errEl = $('[data-ld-err]')
        if (input) void capture(input, errEl)
      })
    }
    const input = $('[data-ld-input]')
    if (input && !input.dataset.bound) {
      input.dataset.bound = '1'
      input.addEventListener('input', () => clearErr(input, $('[data-ld-err]')))
    }
    // The delegated acts (delete / clear / hide / show) ride document — the rows
    // churn constantly and the section itself is swapped by htmx.
    if (!document.body.dataset.ldBound) {
      document.body.dataset.ldBound = '1'
      document.body.addEventListener('click', (e) => {
        const del = e.target.closest('[data-ld-del]')
        if (del) { void delOne(del.getAttribute('data-ld-del')); return }
        const clear = e.target.closest('[data-ld-clear]')
        if (clear && !clear.disabled) { void clearAll(); return }
        const hide = e.target.closest('[data-ld-hide]')
        if (hide) { void patchVisible(0); return }
        const show = e.target.closest('[data-ld-show]')
        if (show) { void patchVisible(1); return }
      })
    }
  }

  function mount() {
    // The dashboard's #notebook arrives AFTER DOMContentLoaded through the htmx
    // swap — the late-arrival hooks first (the scratchpaper.js lesson).
    document.body.addEventListener('htmx:afterSwap', () => bind())
    const target = document.getElementById('notebook') || document.body
    new MutationObserver(() => bind()).observe(target, { childList: true, subtree: true })
    bind()
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
})()
