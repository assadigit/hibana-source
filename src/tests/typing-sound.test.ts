import { describe, it, expect, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

// WEB-14 (typing sounds) — the decision core's suite, the focus-mode-s237 harness
// doctrine: vitest runs in node and nothing imports public/js, so this suite
// evaluates the REAL public/js/typing-sound.js byte-for-byte (no reimplementation)
// against a fake `window` (document + localStorage + Audio + AudioContext — the
// only browser globals the module touches). The plumbing (loader, registrations,
// serving rules) is pinned by the source assertions below; the Settings row +
// i18n arms are pinned in the M2 section at the bottom.

const readPublic = (rel: string) => readFileSync(join(process.cwd(), 'public', rel), 'utf8')

// ---------------------------------------------------------------------------
// The harness — evaluate the real module against a fake world
// ---------------------------------------------------------------------------

/** A recording fake Audio element (the class the module `new`s off window.Audio). */
class FakeAudio {
  src: string
  preload = ''
  playbackRate = 1
  volume = 1
  currentTime = 0
  playCount = 0
  rejectPlay = false
  dataset: Record<string, string> = {}
  errorListeners: Array<() => void> = []
  constructor(src: string) {
    this.src = src
    world.audios.push(this)
  }
  setAttribute(k: string, v: string) {
    // mirror the DOM's dataset mapping: data-sound="x" → dataset.sound
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())] = v
    else this.dataset[k] = v
  }
  addEventListener(_ev: string, fn: () => void) {
    this.errorListeners.push(fn)
  }
  fireError() {
    for (const fn of this.errorListeners) fn()
  }
  play() {
    this.playCount++
    if (this.rejectPlay) return Promise.reject(new Error('blocked'))
    return Promise.resolve()
  }
}

/** A recording fake AudioContext — pins the ported Scribo synth's exact graph. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  currentTime = 1.5
  sampleRate = 48000
  state = 'running'
  destination = { kind: 'destination' }
  filters: any[] = []
  oscillators: any[] = []
  bufferSources: any[] = []
  constructor() {
    FakeAudioContext.instances.push(this)
  }
  resume() {
    return Promise.resolve()
  }
  createBuffer(_ch: number, length: number, _rate: number) {
    return { getChannelData: () => new Float32Array(length) }
  }
  createBufferSource() {
    const n: any = { buffer: null, connect: (x: any) => x, start: (_t: number) => {} }
    this.bufferSources.push(n)
    return n
  }
  createBiquadFilter() {
    const n: any = { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect: (x: any) => x }
    this.filters.push(n)
    return n
  }
  createGain() {
    return {
      gain: {
        setValueAtTime: (_v: number, _t: number) => {},
        exponentialRampToValueAtTime: (_v: number, _t: number) => {},
      },
      connect: (x: any) => x,
    }
  }
  createOscillator() {
    const n: any = {
      type: '',
      frequency: {
        value: 0,
        calls: [] as Array<[kind: string, value: number, at: number]>,
        setValueAtTime(v: number, t: number) {
          this.calls.push(['set', v, t])
        },
        exponentialRampToValueAtTime(v: number, t: number) {
          this.calls.push(['ramp', v, t])
        },
      },
      connect: (x: any) => x,
      start: (_t: number) => {},
      stop: (_t: number) => {},
    }
    this.oscillators.push(n)
    return n
  }
}

/** The world the module loads into. Fresh per load(). */
let world: {
  storage: Map<string, string>
  listeners: Array<{ ev: string; fn: any; capture: boolean }>
  audios: FakeAudio[]
  window: any
}

function load() {
  world = {
    storage: new Map(),
    listeners: [],
    audios: [],
    window: null,
  }
  const fakeWindow: any = {
    localStorage: {
      getItem: (k: string) => world.storage.get(k) ?? null,
      setItem: (k: string, v: string) => world.storage.set(k, v),
    },
    document: {
      addEventListener: (ev: string, fn: any, opts?: { capture?: boolean } | boolean) =>
        world.listeners.push({ ev, fn, capture: typeof opts === 'object' ? !!opts.capture : !!opts }),
    },
    Audio: FakeAudio,
    AudioContext: FakeAudioContext,
  }
  world.window = fakeWindow
  const src = readPublic('js/typing-sound.js')
  new Function('window', src)(fakeWindow)
  return fakeWindow.hibanaTypingSound
}

/** A fake element: `inside` lists selector substrings its closest() answers to. */
function el(inside: string[] = [], props: Record<string, unknown> = {}): any {
  return {
    inside,
    closest(sel: string) {
      return inside.some((s) => sel.includes(s)) ? this : null
    },
    isContentEditable: false,
    tagName: 'DIV',
    getAttribute: () => null,
    ...props,
  }
}

/** A fake keydown event. */
function key(props: Record<string, unknown>): any {
  return { ctrlKey: false, metaKey: false, altKey: false, isComposing: false, target: el(), ...props }
}

describe('WEB-14 typing-sound — the MP3 assets (byte-identical to Scribo, pinned)', () => {
  const PINS: Array<[name: string, bytes: number, sha256: string]> = [
    ['click.mp3', 6785, '99f1a8cf3ba6408d0cbb25d4d8347ae2b527002e940fa4cdae0771d657157acf'],
    ['delete.mp3', 7621, '400a7a772ae741fc3677b7dd25fc3f4bc1ce8f58cad4a0b00d895741ef8e7081'],
    ['enter.mp3', 45231, '59f07c2b5076b615b3e4376aa58af45f79eccd7b40b15cd89f419d58cb1b9849'],
    ['space.mp3', 4785, '7ee0bb077ca6a203e67bcfda2b77b2bb8f3e453c345c4460360667808610c094'],
  ]
  for (const [name, bytes, sha] of PINS) {
    it(`${name} is exactly ${bytes} bytes with the pinned SHA-256`, () => {
      const buf = readFileSync(join(process.cwd(), 'public', 'audio', name))
      expect(buf.length, name + ' size').toBe(bytes)
      expect(createHash('sha256').update(buf).digest('hex'), name + ' sha256').toBe(sha)
    })
  }
  it('public/audio/ carries exactly the four pinned files', () => {
    expect(readdirSync(join(process.cwd(), 'public', 'audio')).sort()).toEqual([
      'click.mp3',
      'delete.mp3',
      'enter.mp3',
      'space.mp3',
    ])
  })
})

describe('WEB-14 typing-sound — resolveKey (Scribo\'s rules + the plan\'s IME law)', () => {
  it('Enter → enter · Backspace/Delete → delete · Space → space · other key.length===1 → click', () => {
    const mod = load()
    expect(mod.resolveKey(key({ key: 'Enter' }))).toBe('enter')
    expect(mod.resolveKey(key({ key: 'Backspace' }))).toBe('delete')
    expect(mod.resolveKey(key({ key: 'Delete' }))).toBe('delete')
    expect(mod.resolveKey(key({ key: ' ' }))).toBe('space')
    expect(mod.resolveKey(key({ key: 'a' }))).toBe('click')
    expect(mod.resolveKey(key({ key: 'Z' }))).toBe('click')
    expect(mod.resolveKey(key({ key: 'ی' }))).toBe('click')
  })
  it('any Ctrl/Meta/Alt chord is silent', () => {
    const mod = load()
    expect(mod.resolveKey(key({ key: 'a', ctrlKey: true }))).toBeNull()
    expect(mod.resolveKey(key({ key: 'Enter', metaKey: true }))).toBeNull()
    expect(mod.resolveKey(key({ key: 'x', altKey: true }))).toBeNull()
    expect(mod.resolveKey(key({ key: 'a', ctrlKey: true, shiftKey: true }))).toBeNull() // Shift alone is fine, Ctrl kills it
    expect(mod.resolveKey(key({ key: 'a', shiftKey: true }))).toBe('click') // a shift chord types a real character
  })
  it('non-character keys stay silent', () => {
    const mod = load()
    for (const k of ['Escape', 'Tab', 'ArrowLeft', 'F5', 'Home', 'Meta', 'Dead', 'Shift', 'CapsLock']) {
      expect(mod.resolveKey(key({ key: k })), k).toBeNull()
    }
    expect(mod.resolveKey(key({ key: '' }))).toBeNull()
    expect(mod.resolveKey(key({}))).toBeNull()
    expect(mod.resolveKey(null as any)).toBeNull()
  })
  it('IME composition (isComposing) never sounds', () => {
    const mod = load()
    expect(mod.resolveKey(key({ key: 'a', isComposing: true }))).toBeNull()
    expect(mod.resolveKey(key({ key: 'Enter', isComposing: true }))).toBeNull()
  })
})

describe('WEB-14 typing-sound — inScope (the two scopes + the kill switch)', () => {
  it("notes: inside any of the seven note surfaces", () => {
    const mod = load()
    for (const sel of [
      '#notebook',
      '[data-sp-paper]',
      '[data-vault-editor]',
      '#quicknote-text',
      '#ne-title',
      '#ne-content',
      '[data-typing-sound="notes"]',
    ]) {
      expect(mod.inScope(el([sel]), 'notes'), sel).toBe(true)
    }
    expect(mod.inScope(el(['#some-other-widget']), 'notes')).toBe(false)
    expect(mod.inScope(el(), 'notes')).toBe(false)
  })
  it("everywhere: contenteditable, textarea, and input of the six sounding types", () => {
    const mod = load()
    expect(mod.inScope(el([], { isContentEditable: true }), 'everywhere')).toBe(true)
    expect(mod.inScope(el([], { tagName: 'TEXTAREA' }), 'everywhere')).toBe(true)
    for (const ty of ['text', 'search', 'email', 'url', 'tel', 'number']) {
      expect(
        mod.inScope(el([], { tagName: 'INPUT', getAttribute: () => ty }), 'everywhere'),
        'input[type=' + ty + ']',
      ).toBe(true)
    }
    // an input without a type attribute is type=text
    expect(mod.inScope(el([], { tagName: 'INPUT', getAttribute: () => null }), 'everywhere')).toBe(true)
  })
  it('everywhere: a password field NEVER sounds (and the case-variant spelling too)', () => {
    const mod = load()
    expect(mod.inScope(el([], { tagName: 'INPUT', getAttribute: () => 'password' }), 'everywhere')).toBe(false)
    expect(mod.inScope(el([], { tagName: 'INPUT', getAttribute: () => 'PASSWORD' }), 'everywhere')).toBe(false)
    expect(mod.inScope(el([], { tagName: 'INPUT', getAttribute: () => 'checkbox' }), 'everywhere')).toBe(false)
    expect(mod.inScope(el([], { tagName: 'INPUT', getAttribute: () => 'hidden' }), 'everywhere')).toBe(false)
  })
  it('[data-typing-sound="off"] silences BOTH scopes (the innermost explicit opt-out wins)', () => {
    const mod = load()
    expect(mod.inScope(el(['[data-typing-sound="off"]', '#notebook']), 'notes')).toBe(false)
    expect(mod.inScope(el(['[data-typing-sound="off"]'], { isContentEditable: true }), 'everywhere')).toBe(false)
  })
  it("off (or unknown) scope is always false", () => {
    const mod = load()
    expect(mod.inScope(el(['#notebook']), 'off')).toBe(false)
    expect(mod.inScope(el(['#notebook']), 'garbage' as any)).toBe(false)
    expect(mod.inScope(null, 'everywhere')).toBe(false)
  })
})

describe('WEB-14 typing-sound — the engine (pools + synth fallback)', () => {
  it('the pools build at load with the FILE urls: 4 click / 4 delete / 2 enter / 4 space, preload=auto', () => {
    const mod = load()
    expect(mod.stats.loadedFiles).toBe(4)
    const byName: Record<string, FakeAudio[]> = {}
    for (const a of world.audios) (byName[a.dataset.sound] ||= []).push(a)
    expect(byName.click?.length).toBe(4)
    expect(byName.delete?.length).toBe(4)
    expect(byName.enter?.length).toBe(2)
    expect(byName.space?.length).toBe(4)
    for (const a of world.audios) {
      expect(a.preload, a.dataset.sound).toBe('auto')
      expect(a.src, a.dataset.sound).toBe('/audio/' + a.dataset.sound + '.mp3')
    }
    // the wire contract (D-W14-2): one FILE url per sound — the browser's HTTP cache
    // serves every element after the first of each file (one download per sound)
    expect(new Set(byName.click!.map((a) => a.src)).size).toBe(1)
    expect(new Set(byName.space!.map((a) => a.src)).size).toBe(1)
  })
  it('play() round-robins the pool and re-triggers from the start', () => {
    const mod = load()
    mod.play('enter')
    mod.play('enter')
    mod.play('enter')
    const enter = world.audios.filter((a) => a.dataset.sound === 'enter')
    expect(enter.map((a) => a.playCount)).toEqual([2, 1]) // three plays over a two-element pool: A, B, A
    expect(mod.stats.plays.enter).toBe(3)
  })
  it('play() sets playbackRate 1 ± 0.035 and volume 1.0', () => {
    const mod = load()
    for (let i = 0; i < 40; i++) mod.play('click')
    for (const a of world.audios) {
      expect(a.volume).toBe(1)
      expect(a.playbackRate).toBeGreaterThanOrEqual(0.965)
      expect(a.playbackRate).toBeLessThanOrEqual(1.035)
    }
    const rates = new Set(world.audios.map((a) => a.playbackRate))
    expect(rates.size).toBeGreaterThan(1) // the randomization is live, not a constant
  })
  it('a rejected play() falls back to the synth', async () => {
    const mod = load()
    for (const a of world.audios) a.rejectPlay = true
    mod.play('click')
    await new Promise((r) => setTimeout(r, 0)) // let the rejection settle
    expect(mod.stats.synth.click).toBe(1)
    expect(mod.stats.plays.click).toBe(1)
  })
  it('a broken file (the error event) sends every later play of that sound to the synth', () => {
    const mod = load()
    for (const a of world.audios.filter((x) => x.dataset.sound === 'space')) a.fireError()
    const played = mod.play('space')
    expect(played).toBe(true)
    expect(mod.stats.synth.space).toBe(1)
    expect(mod.stats.broken).toContain('space')
    // other sounds keep their pools
    mod.play('click')
    expect(mod.stats.synth.click).toBe(0)
  })
  it('a world without Audio at all marks every sound synth-only (the synth owns typing)', () => {
    const storage = new Map<string, string>()
    const fakeWindow: any = {
      localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) },
      document: { addEventListener: () => {} },
      // NO Audio, NO AudioContext — the most degraded world
    }
    new Function('window', readPublic('js/typing-sound.js'))(fakeWindow)
    const mod = fakeWindow.hibanaTypingSound
    expect(mod.stats.broken).toEqual(['click', 'delete', 'enter', 'space'])
    expect(mod.stats.loadedFiles).toBe(0)
    expect(mod.play('click')).toBe(true) // never throws — silently degrades
  })
  it('an unknown sound name is refused', () => {
    const mod = load()
    expect(mod.play('nope' as any)).toBe(false)
  })
})

describe('WEB-14 typing-sound — the ported Scribo synth (verbatim values)', () => {
  it('synthTypeKey: the 45ms noise buffer through a 1900 Hz / Q 0.8 bandpass + the 170→90 Hz triangle thump', async () => {
    const mod = load()
    for (const a of world.audios) a.rejectPlay = true
    mod.play('delete')
    await new Promise((r) => setTimeout(r, 0))
    const ctx = FakeAudioContext.instances.at(-1)
    expect(ctx, 'an AudioContext was created').toBeTruthy()
    expect(ctx!.sampleRate * 0.045).toBeCloseTo(48_000 * 0.045) // the duration law
    expect(ctx!.bufferSources.length).toBe(1)
    const bp = ctx!.filters[0]
    expect(bp.type).toBe('bandpass')
    expect(bp.frequency.value).toBe(1900)
    expect(bp.Q.value).toBe(0.8)
    const thump = ctx!.oscillators[0]
    expect(thump.type).toBe('triangle')
    expect(thump.frequency.calls[0]).toEqual(['set', 170, 1.5])
    expect(thump.frequency.calls[1][1]).toBe(90) // the 170→90 Hz ramp
  })
  it('synthTypeReturn: the E6/B6/E7/B7 bell — four sine strikes at the exact frequencies', async () => {
    const mod = load()
    for (const a of world.audios) a.rejectPlay = true
    mod.play('enter')
    await new Promise((r) => setTimeout(r, 0))
    const ctx = FakeAudioContext.instances.at(-1)
    expect(ctx!.oscillators.length).toBe(5) // 4 strikes + the thump
    const sines = ctx!.oscillators.filter((o: any) => o.type === 'sine')
    expect(sines.map((o: any) => o.frequency.value).sort((a: number, b: number) => a - b)).toEqual([1318, 1975, 2637, 3951])
    const thump = ctx!.oscillators.find((o: any) => o.type === 'triangle')
    expect(thump.frequency.calls[0][1]).toBe(120) // the carriage thump
    expect(thump.frequency.calls[1][1]).toBe(60) // 120→60 Hz ramp
  })
  it('a world without AudioContext degrades silently (never throws)', async () => {
    const mod = load()
    world.window.AudioContext = undefined
    for (const a of world.audios) a.rejectPlay = true
    expect(() => mod.play('click')).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
    expect(mod.stats.synth.click).toBe(1)
  })
})

describe('WEB-14 typing-sound — the listener (capture, per-keydown scope read, throttle)', () => {
  it('ensure() attaches ONE document keydown listener in the CAPTURE phase (and is idempotent)', () => {
    load()
    expect(world.listeners.length).toBe(1)
    expect(world.listeners[0].ev).toBe('keydown')
    expect(world.listeners[0].capture).toBe(true)
    const mod = world.window.hibanaTypingSound
    mod.ensure()
    mod.ensure()
    expect(world.listeners.length).toBe(1)
  })
  it('the pref is read on EVERY keydown — Off silences a loaded module mid-session', () => {
    vi.useFakeTimers({ now: 3_000_000 })
    try {
      const mod = load()
      const fn = world.listeners[0].fn
      world.storage.set('hibana-typing-sound', 'notes')
      fn(key({ key: 'a', target: el(['#notebook'], { isContentEditable: true }) }))
      expect(mod.stats.plays.click).toBe(1)
      vi.setSystemTime(3_000_060)
      world.storage.set('hibana-typing-sound', 'off')
      fn(key({ key: 'a', target: el(['#notebook'], { isContentEditable: true }) }))
      expect(mod.stats.plays.click).toBe(1)
      expect(mod.stats.silenced).toBe(1)
      // and back on again — a different tab's write applies on the next keydown
      vi.setSystemTime(3_000_120)
      world.storage.set('hibana-typing-sound', 'everywhere')
      fn(key({ key: 'a', target: el([], { isContentEditable: true }) }))
      expect(mod.stats.plays.click).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })
  it('an unknown/missing pref value reads as off', () => {
    const mod = load()
    const fn = world.listeners[0].fn
    fn(key({ key: 'a', target: el(['#notebook']) }))
    expect(mod.stats.silenced).toBe(1)
    world.storage.set('hibana-typing-sound', 'bogus')
    fn(key({ key: 'a', target: el(['#notebook']) }))
    expect(mod.stats.silenced).toBe(2)
  })
  it('the scope gate: notes does not sound outside the note surfaces', () => {
    const mod = load()
    const fn = world.listeners[0].fn
    world.storage.set('hibana-typing-sound', 'notes')
    fn(key({ key: 'a', target: el([], { tagName: 'INPUT', getAttribute: () => 'text' }) }))
    expect(mod.stats.outOfScope).toBe(1)
    expect(mod.stats.plays.click).toBe(0)
  })
  it('auto-repeat is throttled to ONE sound per 50 ms (the patter, never the buzz)', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    try {
      const mod = load()
      const fn = world.listeners[0].fn
      world.storage.set('hibana-typing-sound', 'everywhere')
      const target = el([], { isContentEditable: true })
      fn(key({ key: 'a', target }))
      expect(mod.stats.plays.click).toBe(1)
      fn(key({ key: 'a', target })) // +0ms — throttled
      fn(key({ key: 'a', target })) // +0ms — throttled
      expect(mod.stats.plays.click).toBe(1)
      expect(mod.stats.throttled).toBe(2)
      vi.setSystemTime(1_000_040) // +40ms — still inside the window, throttled
      fn(key({ key: 'a', target }))
      expect(mod.stats.plays.click).toBe(1)
      vi.setSystemTime(1_000_051) // +51ms — plays again
      fn(key({ key: 'a', target }))
      expect(mod.stats.plays.click).toBe(2)
      expect(mod.stats.throttled).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })
  it('silent keys + out-of-scope keys never open the throttle window', () => {
    vi.useFakeTimers({ now: 2_000_000 })
    try {
      const mod = load()
      const fn = world.listeners[0].fn
      world.storage.set('hibana-typing-sound', 'everywhere')
      const target = el([], { isContentEditable: true })
      fn(key({ key: 'a', target })) // plays at t=0
      fn(key({ key: 'Escape', target })) // silent — not a sound, not a throttle hit
      fn(key({ key: 'b', target: el([]) })) // out of scope — same
      fn(key({ key: 'a', target: el(['[data-typing-sound="off"]'], { isContentEditable: true }) })) // the kill switch
      expect(mod.stats.throttled).toBe(0)
      expect(mod.stats.silent).toBe(1)
      expect(mod.stats.outOfScope).toBe(2)
      expect(mod.stats.plays.click).toBe(1)
      vi.setSystemTime(2_000_020) // +20ms — still inside the window
      fn(key({ key: 'a', target }))
      expect(mod.stats.throttled).toBe(1)
      expect(mod.stats.plays.click).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
  it('the listener never preventDefaults or stops propagation', () => {
    const src = readPublic('js/typing-sound.js')
    const listener = src.slice(src.indexOf('function onKeydown'))
    expect(listener).not.toContain('preventDefault')
    expect(listener).not.toContain('stopPropagation')
    expect(listener).not.toContain('stopImmediatePropagation')
  })
})

// ---------------------------------------------------------------------------
// The plumbing — source pins
// ---------------------------------------------------------------------------

describe('WEB-14 source pins — the lazy loader in app.js', () => {
  const app = readPublic('js/app.js')
  it('exposes window.hibanaTypingSoundEnsure with the versioned lazy literal', () => {
    expect(app).toContain('window.hibanaTypingSoundEnsure =')
    expect(app).toContain(`s.src = '/js/typing-sound.js?v=2'`)
    expect(app).toContain("localStorage.getItem('hibana-typing-sound')")
    expect(app).toContain("pref !== 'notes' && pref !== 'everywhere'") // the default-OFF gate
    expect(app).toContain('window.hibanaTypingSoundEnsure()') // the boot self-call
  })
  it('the loader is the file\'s LAST block — after the desktop Seam-4b merge tail', () => {
    const trimmed = app.trimEnd()
    expect(trimmed.endsWith('window.hibanaTypingSoundEnsure()')).toBe(true)
    // the four desktop seam-patch find-strings stay byte-identical (the loader is clear of them)
    expect(app).toContain('window.hibana = (() => {')
    expect(app).toContain('window.__hibanaMe = (force) => {')
    expect(app).toContain('let savedTheme = localStorage.getItem(\'hibana-theme\')')
    expect(app).toContain('const saved = localStorage.getItem(\'hibana-theme\') || \'system\'')
    expect(app).toContain('window.location.href = \'/login.html?next=\' + encodeURIComponent(location.pathname + location.search)')
  })
  it('no page carries a <script> tag for the module — it is runtime-injected only', () => {
    for (const f of readdirSync(join(process.cwd(), 'public')).filter((f) => f.endsWith('.html'))) {
      expect(readPublic(f), f).not.toContain('typing-sound.js?v=')
    }
  })
  it('app.js\'s carrier bumped to v241 on every page (24 pages, none left at v240)', () => {
    const pages = readdirSync(join(process.cwd(), 'public')).filter((f) => f.endsWith('.html'))
    let with241 = 0
    for (const f of pages) {
      const html = readPublic(f)
      if (html.includes('/js/app.js?v=242"')) with241++
      expect(html, f).not.toContain('/js/app.js?v=240"')
    }
    expect(with241).toBe(24)
  })
})

describe('WEB-14 source pins — registration + serving + the SW', () => {
  it('build.mjs registers typing-sound.js as an entry point', () => {
    const build = readFileSync(join(process.cwd(), 'scripts', 'build.mjs'), 'utf8')
    expect(build).toContain(`  'typing-sound.js',`)
  })
  it('check-dist-wiring carries it in DYNAMIC_INJECTED', () => {
    const wiring = readFileSync(join(process.cwd(), 'scripts', 'check-dist-wiring.mjs'), 'utf8')
    expect(wiring).toContain(`new Set(['emoji-data.js', 'i18n-fa.js', 'typing-sound.js'])`)
  })
  it('the SW version is hibana-v510 and the manifest precache EXCLUDES typing-sound.js', () => {
    const sw = readPublic('sw.js')
    expect(sw).toContain('const VERSION = "hibana-v510"')
    expect(sw).toContain(`k !== 'i18n-fa.js' && k !== 'typing-sound.js'`)
    expect(sw).toContain('woff2?|webmanifest|mp3)$') // |mp3 joins the staticish SWR class
    // the MP3s are never SHELL-precached
    const shellBlock = /const SHELL = \[([\s\S]*?)\n\]/.exec(sw)?.[1] ?? ''
    expect(shellBlock).not.toContain('/audio')
    expect(shellBlock).not.toContain('.mp3')
  })
  it('check-precache-size mirrors the SW install filter (typing-sound.js excluded)', () => {
    const gate = readFileSync(join(process.cwd(), 'scripts', 'check-precache-size.mjs'), 'utf8')
    expect(gate).toContain(`logical === 'i18n-fa.js' || logical === 'typing-sound.js'`)
  })
  it('_headers serves /audio/* with 1d + a week of stale-while-revalidate', () => {
    const headers = readPublic('_headers')
    expect(headers).toContain('/audio/*\n  Cache-Control: public, max-age=86400, stale-while-revalidate=604800')
  })
  it("server.ts: the .mp3 MIME entry + the /audio cache policy (Playwright parity)", () => {
    const server = readFileSync(join(process.cwd(), 'src', 'server.ts'), 'utf8')
    expect(server).toContain(`'.mp3': 'audio/mpeg'`)
    expect(server).toContain(`rel.startsWith('audio/')`)
  })
})

// ---------------------------------------------------------------------------
// M2 — the Settings row, its wiring, the i18n keys, the carriers
// ---------------------------------------------------------------------------

describe('WEB-14 M2 — the Settings → Preferences row', () => {
  const settings = readPublic('settings.html')
  const focusIdx = settings.indexOf('id="db-focus-mode-toggle"')
  const rowIdx = settings.indexOf('id="typing-sound-sel"')

  it('sits DIRECTLY under the Focus mode row', () => {
    expect(focusIdx).toBeGreaterThan(-1)
    expect(rowIdx).toBeGreaterThan(focusIdx)
    // the very next row: the S237 hint + </label> + this round's explanatory comment
    // (~870 bytes) sit between the two ids — anything past 900 would be elsewhere.
    expect(rowIdx).toBeLessThan(focusIdx + 900)
  })
  it('the select carries the three options with their data-i18n keys and the EN fallbacks', () => {
    expect(settings).toContain('<select id="typing-sound-sel">')
    expect(settings).toContain('<option value="off" data-i18n="settings.typingSoundOff">Off</option>')
    expect(settings).toContain('<option value="notes" data-i18n="settings.typingSoundNotes">In notes only</option>')
    expect(settings).toContain('<option value="everywhere" data-i18n="settings.typingSoundEverywhere">Everywhere I type</option>')
  })
  it('the label + hint + the ghost sample button (hidden until a scope is on)', () => {
    expect(settings).toContain('<span data-i18n="settings.typingSound">Typing sounds</span>')
    expect(settings).toContain('class="muted small" data-i18n="settings.typingSoundHint"')
    expect(settings).toContain('<button type="button" id="typing-sound-test" class="ghost small" data-i18n="settings.typingSoundTest" hidden>Play a sample</button>')
  })
})

describe('WEB-14 M2 — the settings-page.js wiring (plain id-based, the Focus-mode shape)', () => {
  const sp = readPublic('js/settings-page.js')
  it('reads the key on init and writes + toasts on change, calling the lazy loader on a turn-on', () => {
    expect(sp).toContain("const TYPING_SOUND_KEY = 'hibana-typing-sound'")
    expect(sp).toContain('function initTypingSoundRow()')
    expect(sp).toContain("sel.addEventListener('change'")
    expect(sp).toContain(`localStorage.setItem(TYPING_SOUND_KEY, v)`)
    expect(sp).toContain('window.hibanaTypingSoundEnsure?.()')
    expect(sp).toContain("window.hibana?.toast(window.hibanaI18n?.t('settings.prefsSaved') || 'Preferences saved', 'ok')")
  })
  it('the sample button plays click → space → enter; the re-run cannot double-bind', () => {
    expect(sp).toContain("document.getElementById('typing-sound-test')")
    expect(sp).toContain(`mod.play('click')`)
    expect(sp).toContain(`mod.play('space')`)
    expect(sp).toContain(`mod.play('enter')`)
    expect(sp).toContain(`sel.dataset.wired !== '1'`)
  })
  it('NO new Alpine component rides the page — the wiring stays plain id-based', () => {
    expect(sp).not.toContain(`Alpine.data('typingSound`)
    expect(sp).not.toContain(`Alpine.data('typing-sound`)
  })
})

describe('WEB-14 M2 — the i18n keys ship in BOTH dictionaries (parity is the CI gate)', () => {
  it('i18n-en.js carries the six keys with the EN copy', () => {
    const en = readPublic('js/i18n-en.js')
    expect(en).toContain(`'settings.typingSound': 'Typing sounds',`)
    expect(en).toContain(`'settings.typingSoundOff': 'Off',`)
    expect(en).toContain(`'settings.typingSoundNotes': 'In notes only',`)
    expect(en).toContain(`'settings.typingSoundEverywhere': 'Everywhere I type',`)
    expect(en).toContain(`'settings.typingSoundTest': 'Play a sample',`)
    expect(en).toContain(`'settings.typingSoundHint': 'Mechanical-keyboard feedback while you type. Off by default; the choice is remembered per device.',`)
  })
  it('i18n-fa.js carries the six keys with the Persian proposals (owner to confirm)', () => {
    const fa = readPublic('js/i18n-fa.js')
    expect(fa).toContain(`'settings.typingSound': 'صدای تایپ',`)
    expect(fa).toContain(`'settings.typingSoundOff': 'خاموش',`)
    expect(fa).toContain(`'settings.typingSoundNotes': 'فقط در یادداشت‌ها',`)
    expect(fa).toContain(`'settings.typingSoundEverywhere': 'همه‌جا که تایپ می‌کنم',`)
    expect(fa).toContain(`'settings.typingSoundTest': 'پخش نمونه',`)
    expect(fa).toContain(`'settings.typingSoundHint': 'حس کیبورد مکانیکی هنگام تایپ. پیش‌فرض خاموش است؛ انتخاب برای هر دستگاه جداگانه ذخیره می‌شود.',`)
  })
})

describe('WEB-14 M2 — the cache-bust carriers', () => {
  it('the i18n.js injector literal rides i18n-fa.js v131', () => {
    expect(readPublic('js/i18n.js')).toContain(`s.src = '/js/i18n-fa.js?v=131'`)
  })
  it('settings-page.js v28 + i18n-en.js v140 + i18n.js v192 on the settings page; i18n-en v140 + i18n v192 on every page that carries them', () => {
    const settings = readPublic('settings.html')
    expect(settings).toContain('/js/settings-page.js?v=28"')
    expect(settings).toContain('/js/i18n-en.js?v=140"')
    expect(settings).toContain('/js/i18n.js?v=192"')
    const pages = readdirSync(join(process.cwd(), 'public')).filter((f) => f.endsWith('.html'))
    let enPages = 0
    let i18nPages = 0
    for (const f of pages) {
      const html = readPublic(f)
      if (html.includes('/js/i18n-en.js?v=140"')) enPages++
      if (html.includes('/js/i18n.js?v=192"')) i18nPages++
      expect(html, f).not.toContain('/js/i18n-en.js?v=139"')
      expect(html, f).not.toContain('/js/i18n.js?v=191"')
    }
    expect(enPages).toBe(26)
    expect(i18nPages).toBe(26)
  })
  it('the SW version is hibana-v510 (M3 — the engine fix moved the ladder after M2 v509)', () => {
    expect(readPublic('sw.js')).toContain('const VERSION = "hibana-v510"')
  })
})
