// mcp-settings.js — MCP Phase 2: the Settings → AI Access surface (spec §7).
//
// ONE Alpine component (the settings-page.js __hibanaPage registration pattern:
// alpine:init for the hard load + the mount callback for soft nav — last-wins
// double registration is safe). Talks ONLY to the session-authed
// /api/mcp-settings/* admin API; never holds or logs a token secret beyond the
// once-only creation/rotation reveal view.
(() => {
  const AREAS = [
    { key: 'projects', labelKey: 'mcp.areaProjects', global: false },
    { key: 'tasks', labelKey: 'mcp.areaTasks', global: false },
    { key: 'todo', labelKey: 'mcp.areaTodo', global: true },
    { key: 'ideas', labelKey: 'mcp.areaIdeas', global: true },
    { key: 'notes', labelKey: 'mcp.areaNotes', global: true },
    { key: 'calendar', labelKey: 'mcp.areaCalendar', global: true },
  ]
  const EXPIRIES = [
    { days: 7, key: 'mcp.exp7' },
    { days: 30, key: 'mcp.exp30' },
    { days: 90, key: 'mcp.exp90' },
    { days: 365, key: 'mcp.exp365' },
    { days: 0, key: 'mcp.expNever' },
  ]

  const t = (key, fallback) => {
    const s = window.hibanaI18n ? window.hibanaI18n.t(key) : null
    return s && s !== key ? s : fallback
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

  async function api(path, opts) {
    const r = await fetch('/api/mcp-settings' + path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts && opts.headers ? opts.headers : {}) },
    })
    const body = r.ok ? await r.json().catch(() => ({})) : null
    return { ok: r.ok, status: r.status, body }
  }

  function blankEditor() {
    return {
      id: null, name: '', preset: 'readonly',
      areas: { projects: 'read', tasks: 'read', todo: 'none', ideas: 'none', notes: 'none', calendar: 'none' },
      scope: 'all', projectIds: [],
      allowDelete: false, allowStatusChange: false,
      approval: 'direct', expiryDays: 90,
    }
  }

  // $t(key, fallback) — the same dictionary the data-i18n attributes read, for
  // strings Alpine builds at runtime (badge labels, dates). Registered with the
  // component on both load paths (last-wins, same source — harmless if another
  // page registers it too).
  function register(alpine) {
    if (alpine && alpine.magic) alpine.magic('t', () => (key, fallback) => t(key, fallback))
    if (alpine && alpine.data) alpine.data('mcpSettings', mcpComponent)
  }

  const mcpComponent = () => ({
      loaded: false,
      overview: null,
      grants: [],
      apps: [],
      pending: [],
      decided: {},
      projects: [],
      audit: [],
      auditLoaded: false,
      showAudit: false,
      editing: null,        // the editor model (null = closed)
      reveal: null,         // { secret, name, url } — the ONCE view
      testing: null,        // { name, checks, running }
      working: false,

      async init() {
        await this.refresh()
      },

      async refresh() {
        const [ov, gs, pd] = await Promise.all([api('/overview'), api('/grants'), api('/pending')])
        if (ov.ok) {
          this.overview = ov.body
          this.apps = ov.body.apps || []
        }
        if (gs.ok) this.grants = gs.body.grants || []
        if (pd.ok) this.pending = pd.body.pending || []
        this.loaded = true
      },

      grantNameOf(grantId) {
        const g = this.grants.find((x) => x.id === grantId)
        return g ? g.name : 'an agent'
      },
      pendingFromGrant(grantId) {
        return this.pending.filter((p) => p.grantId === grantId)
      },
      async decidePending(id, approve) {
        const res = await api('/pending/' + id + '/' + (approve ? 'approve' : 'reject'), { method: 'POST' })
        if (res.ok) {
          this.decided[id] = res.body.detail || (approve ? 'Applied.' : 'Rejected.')
          if (res.body.state === 'conflict') window.hibana?.toast(t('mcp.conflictPending', 'This item changed since the agent proposed it — review, then approve again or reject.'), 'err')
          else window.hibana?.toast(approve ? t('mcp.approved', 'Approved and applied') : t('mcp.rejected', 'Rejected'), 'ok')
          await this.refresh()
        }
      },
      async decideGrant(grantId, approve) {
        const res = await api('/pending/grant/' + grantId + '/bulk', { method: 'POST', body: JSON.stringify({ approve }) })
        if (res.ok) {
          window.hibana?.toast(t('mcp.bulkDone', 'Done') + ' (' + (res.body.count ?? 0) + ')', 'ok')
          await this.refresh()
        }
      },

      async revokeApp(grantId) {
        if (!window.confirm(t('mcp.revokeAppConfirm', 'Disconnect this app? It stops working immediately.'))) return
        this.working = true
        const res = await api('/apps/' + grantId + '/revoke', { method: 'POST' })
        this.working = false
        if (res.ok) {
          window.hibana?.toast(t('mcp.appDisconnected', 'App disconnected'), 'ok')
          await this.refresh()
        }
      },

      async toggleEnabled() {
        if (!this.overview) return
        this.working = true
        const res = await api('/enabled', { method: 'PUT', body: JSON.stringify({ enabled: !this.overview.enabled }) })
        this.working = false
        if (res.ok) {
          this.overview.enabled = res.body.enabled
          window.hibana?.toast(t('mcp.savedSwitch', 'Saved'), 'ok')
        } else {
          window.hibana?.toast(t('mcp.errGeneric', 'Something went wrong — try again'), 'err')
        }
      },

      // ---- token editor ------------------------------------------------------
      async newToken() {
        const pr = await api('/projects')
        this.projects = pr.ok ? pr.body.projects || [] : []
        this.reveal = null
        this.editing = blankEditor()
      },

      async editToken(id) {
        const g = this.grants.find((x) => x.id === id)
        if (!g) return
        const pr = await api('/projects')
        this.projects = pr.ok ? pr.body.projects || [] : []
        const toks = await api('/grants/' + id + '/tokens')
        const token = toks.ok && toks.body.tokens && toks.body.tokens[0] ? toks.body.tokens[0] : null
        this.reveal = null
        this.editing = {
          id: g.id,
          name: g.name,
          preset: 'custom',
          areas: { projects: 'none', tasks: 'none', todo: 'none', ideas: 'none', notes: 'none', calendar: 'none' },
          scope: 'all', projectIds: [],
          allowDelete: g.allowDelete, allowStatusChange: g.allowStatusChange,
          approval: g.mode === 'approval' ? 'approval' : 'direct', expiryDays: 90,
          _token: token, _summary: g.summary, _status: g.status, _expiresAt: g.expiresAt,
        }
        // Recover the current areas from the summary is lossy — load them precisely:
        const detail = await api('/grants/' + id + '/detail')
        if (detail.ok && detail.body.areas) {
          for (const k of Object.keys(this.editing.areas)) {
            this.editing.areas[k] = detail.body.areas[k] || 'none'
          }
          this.editing.scope = detail.body.scope || 'all'
          this.editing.projectIds = detail.body.projectIds || []
        }
      },

      applyPreset() {
        const p = this.editing.preset
        if (p === 'readonly') this.editing.areas = { projects: 'read', tasks: 'read', todo: 'none', ideas: 'none', notes: 'none', calendar: 'none' }
        else if (p === 'kanban') this.editing.areas = { projects: 'write', tasks: 'write', todo: 'none', ideas: 'none', notes: 'none', calendar: 'none' }
        else if (p === 'full') this.editing.areas = { projects: 'write', tasks: 'write', todo: 'none', ideas: 'none', notes: 'write', calendar: 'none' }
      },

      async saveEditor() {
        const e = this.editing
        if (!e || !e.name.trim()) {
          window.hibana?.toast(t('mcp.errName', 'Give the token a name first'), 'err')
          return
        }
        if (e.scope === 'selected' && e.projectIds.length === 0) {
          window.hibana?.toast(t('mcp.errProjects', 'Pick at least one project'), 'err')
          return
        }
        this.working = true
        const body = JSON.stringify({
          name: e.name.trim(), preset: e.preset, areas: e.areas, scope: e.scope, projectIds: e.projectIds,
          allowDelete: e.allowDelete, allowStatusChange: e.allowStatusChange,
          approval: e.approval, expiryDays: e.expiryDays,
        })
        const res = e.id ? await api('/grants/' + e.id, { method: 'PATCH', body }) : await api('/grants', { method: 'POST', body })
        this.working = false
        if (!res.ok) {
          window.hibana?.toast(t('mcp.errGeneric', 'Something went wrong — try again'), 'err')
          return
        }
        const grantId = e.id || res.body.id
        if (!e.id || !e._token) {
          // fresh grant → mint the first token and reveal the secret ONCE
          const tok = await api('/grants/' + grantId + '/tokens', { method: 'POST' })
          if (tok.ok) {
            this.reveal = { secret: tok.body.secret, name: e.name.trim(), url: this.overview ? this.overview.url : '' }
          }
        } else {
          window.hibana?.toast(t('mcp.savedToken', 'Access updated — it applies immediately'), 'ok')
          this.editing = null
        }
        await this.refresh()
      },

      async rotateGrant(grantId) {
        if (!window.confirm(t('mcp.rotateConfirm', 'Replace the secret? The old one stops working immediately.'))) return
        const toks = await api('/grants/' + grantId + '/tokens')
        const token = toks.ok && toks.body.tokens && toks.body.tokens[0] ? toks.body.tokens[0] : null
        if (!token) {
          window.hibana?.toast(t('mcp.errNoToken', 'Create a token first'), 'err')
          return
        }
        this.working = true
        const res = await api('/tokens/' + token.id + '/rotate', { method: 'POST' })
        this.working = false
        if (res.ok) {
          const g = this.grants.find((x) => x.id === grantId)
          this.reveal = { secret: res.body.secret, name: g ? g.name : '', url: this.overview ? this.overview.url : '' }
          await this.refresh()
        } else {
          window.hibana?.toast(t('mcp.errGeneric', 'Something went wrong — try again'), 'err')
        }
      },

      async revokeGrant(id) {
        if (!window.confirm(t('mcp.revokeConfirm', 'Revoke this access? Its tokens stop working immediately.'))) return
        this.working = true
        const res = await api('/grants/' + id + '/revoke', { method: 'POST' })
        this.working = false
        if (res.ok) {
          window.hibana?.toast(t('mcp.revoked', 'Access revoked'), 'ok')
          await this.refresh()
        }
      },

      closeEditor() {
        this.editing = null
        this.reveal = null
      },

      // ---- test connectivity (§7.7) -------------------------------------------
      async runTest(id) {
        const g = this.grants.find((x) => x.id === id)
        if (!g || !g.activeTokens) {
          window.hibana?.toast(t('mcp.errNoToken', 'Create a token first'), 'err')
          return
        }
        const toks = await api('/grants/' + id + '/tokens')
        const token = toks.ok && toks.body.tokens && toks.body.tokens[0] ? toks.body.tokens[0] : null
        if (!token) return
        this.testing = { name: g.name, checks: [], running: true }
        const res = await api('/test/' + token.id, { method: 'POST' })
        this.testing = { name: g.name, checks: res.ok ? res.body.checks : [], running: false }
      },

      checkClass(state) {
        return state === 'pass' ? 'is-pass' : state === 'fail' ? 'is-fail' : 'is-skip'
      },
      checkMark(state) {
        return state === 'pass' ? '✓' : state === 'fail' ? '✕' : '–'
      },

      // ---- activity log (§7.6) --------------------------------------------------
      async openAudit() {
        this.showAudit = true
        const res = await api('/audit?limit=50')
        if (res.ok) {
          this.audit = res.body.entries || []
          this.auditLoaded = true
        }
      },

      // ---- helpers ----------------------------------------------------------------
      areasList: AREAS,
      expiryList: EXPIRIES,
      esc,
      fmtDate(iso) {
        if (!iso) return '—'
        try {
          const d = new Date(iso)
          const locale = (window.__hibanaLang === 'fa') ? 'fa-IR-u-ca-persian' : undefined
          return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d)
        } catch {
          return iso
        }
      },
      timeAgo(iso) {
        if (!iso) return t('mcp.never', 'never')
        const ms = Date.now() - new Date(iso).getTime()
        if (ms < 60_000) return t('mcp.justNow', 'just now')
        if (ms < 3_600_000) return Math.floor(ms / 60_000) + ' ' + t('mcp.minAgo', 'min ago')
        if (ms < 86_400_000) return Math.floor(ms / 3_600_000) + ' ' + t('mcp.hAgo', 'h ago')
        return Math.floor(ms / 86_400_000) + ' ' + t('mcp.dAgo', 'd ago')
      },
      copyText(text) {
        const done = () => window.hibana?.toast(t('mcp.copied', 'Copied'), 'ok')
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, done)
        } else {
          const ta = document.createElement('textarea')
          ta.value = text
          document.body.appendChild(ta)
          ta.select()
          try { document.execCommand('copy') } catch { /* best effort */ }
          document.body.removeChild(ta)
          done()
        }
      },
      // The ready-to-paste connection snippets (§7.2 step 8) — verified syntaxes
      // (Claude Code docs · Cursor docs · Codex CLI docs; see docs/mcp/CONNECT.md).
      snippets() {
        const url = this.reveal ? this.reveal.url : (this.overview ? this.overview.url : '')
        const s = this.reveal ? this.reveal.secret : ''
        return [
          {
            title: 'Claude Code',
            code: 'claude mcp add --transport http hibana ' + url + ' \\\n  --header "Authorization: Bearer ' + s + '"',
          },
          {
            title: 'Cursor / mcp.json',
            code: '{\n  "mcpServers": {\n    "hibana": {\n      "url": "' + url + '",\n      "headers": { "Authorization": "Bearer ' + s + '" }\n    }\n  }\n}',
          },
          {
            title: 'Codex (terminal)',
            code: 'export HIBANA_TOKEN=' + s + '\ncodex mcp add hibana --url ' + url + ' \\\n  --bearer-token-env-var HIBANA_TOKEN',
          },
        ]
      },
    })

  // Hard load: alpine:init fires before the DOM walk (this file loads before
  // alpine.min.js — the settings-page.js script-order contract).
  document.addEventListener('alpine:init', () => register(window.Alpine))
  // Soft nav: the page-def queue boot.js drains re-registers on the fresh shell
  // (alpine:init fired long ago on the dashboard — the invites precedent).
  const def = {
    name: 'mcp-settings',
    mount() {
      register(window.Alpine)
      return () => {}
    },
  }
  if (typeof window.__hibanaPage === 'function') window.__hibanaPage(def)
  else (window.__hibanaPageQueue = window.__hibanaPageQueue || []).push(def)
})()
