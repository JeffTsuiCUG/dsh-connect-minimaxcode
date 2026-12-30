/**
 * The display preferences: the cache that survives a refresh, the choice that
 * takes effect at once, and the entry that follows the provider the next
 * request will use.
 *
 * These cases drive the built artifact the way the host loads it — the real
 * `lib/client.js` in a sandbox with a stubbed fetch and a stand-in React —
 * and assert on what a person would see. The stand-in has only the hooks
 * these paths use: `createElement`, `useState`, `useEffect` and
 * `useSyncExternalStore`.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')

/** The status the page reads: an account that is signed in and usable. */
const STATUS = {
  ok: true,
  state: 'signed-in',
  showPill: true,
  credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
}

/** The one key the display choices are cached under. */
const CACHE_KEY = 'dsh-connect-minimaxcode.display'

/** The four keys the cache may hold, and nothing else. */
const DISPLAY_KEYS = ['showPill', 'showGenerateDock', 'showPanel', 'dockMode']

interface LoadOptions {
  /** What the status route answers. */
  status?: unknown
  /** What the status route answers per read. */
  statusAt?: (index: number) => unknown
  /** What the action route answers. */
  action?: unknown
  /** What the action route answers per call. */
  actionAt?: (index: number) => unknown
  /** The storage this browser offers. */
  storage?: unknown
  /** Hold every status answer until the case says so. */
  holdStatus?: boolean
}

interface Slot {
  options: { name?: string; id?: string; key?: string; inject?: (sessionId?: string) => Record<string, unknown> }
  component: (props: unknown) => unknown
}

interface Loaded {
  registrations: { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
  requests: { url: string; method: string; body?: string }[]
  /** The messages the plugin registered for its own locale. */
  locale: Record<string, unknown> | undefined
  /** Let a held status answer go. */
  release(): void
}

/** A promise the case settles when it is ready. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let settle: (value: T) => void = () => {}
  const promise = new Promise<T>(resolve => { settle = resolve })
  return { promise, resolve: settle }
}

/** A storage that keeps what it is given, and remembers every write. */
function memoryStorage(seed: Record<string, string> = {}) {
  const entries = new Map<string, string>(Object.entries(seed))
  const writes: { key: string; value: string }[] = []
  return {
    entries,
    writes,
    getItem(key: string): string | null {
      const value = entries.get(key)
      return value === undefined ? null : value
    },
    setItem(key: string, value: string): void {
      entries.set(key, value)
      writes.push({ key, value })
    },
    removeItem(key: string): void {
      entries.delete(key)
    },
  }
}

/** A storage that refuses everything, the way a blocked frame does. */
function refusingStorage() {
  return {
    getItem(): string | null {
      throw new Error('storage is not available')
    },
    setItem(): void {
      throw new Error('storage is not available')
    },
    removeItem(): void {
      throw new Error('storage is not available')
    },
  }
}

interface Harness {
  react: Record<string, unknown>
  /** The harness for a component a gate returns, created on first use. */
  child?: Harness
  render(component: (props: unknown) => unknown, props: unknown): unknown
}

/** A React stand-in with only the hooks these paths use. */
function reactHarness(): Harness {
  const states: unknown[] = []
  let cursor = 0
  const react = {
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => ({
      type,
      props: (props ?? {}) as Record<string, unknown>,
      children,
    }),
    useState: (initial: unknown) => {
      const index = cursor++
      if (states.length <= index) states[index] = initial
      return [states[index], (next: unknown) => { states[index] = next }]
    },
    // The effects run at once and their cleanups are ignored: what these
    // paths subscribe to is told apart by what it does, not by when it stops.
    useEffect: (effect: () => unknown) => { void effect() },
    // The gates read the host's model directory through this hook; this
    // stand-in only reads the snapshot.
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return {
    react,
    child: undefined,
    render(component: (props: unknown) => unknown, props: unknown) {
      cursor = 0
      return component(props)
    },
  }
}

/** Load the built artifact the way the host's loader does. */
function loadClient(options: LoadOptions = {}): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], requests: [], locale: undefined, release: () => {} }
  let open: (() => void) | undefined
  const held = new Promise<void>(settle => { open = settle })
  loaded.release = () => { open?.() }
  let statusReads = 0
  let actionCalls = 0
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const target = String(url)
      loaded.requests.push({ url: target, method: init?.method ?? 'GET', body: init?.body })
      if (target.includes('/action')) {
        const answer = options.actionAt !== undefined ? options.actionAt(actionCalls++) : options.action ?? { ok: true }
        const body = JSON.stringify(await answer)
        return { ok: true, status: 200, text: async () => body }
      }
      if (target.includes('/status')) {
        if (options.holdStatus === true) await held
        const answer = options.statusAt !== undefined ? options.statusAt(statusReads++) : options.status ?? STATUS
        const body = JSON.stringify(await answer)
        return { ok: true, status: 200, json: async () => JSON.parse(body) as unknown, text: async () => body }
      }
      // Anything else — the capability report — is a courtesy and answers nothing.
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' }
    },
    setInterval: () => 0,
    clearInterval: () => {},
    File: globalThis.File,
    atob: (value: string) => globalThis.atob(value),
    Uint8Array,
  }
  if (options.storage !== undefined) sandbox.localStorage = options.storage
  sandbox.globalThis = sandbox
  sandbox.__ModuleLoader__ = {
    load: (config: Loaded['registrations'][number]) => { loaded.registrations.push(config) },
  }
  runInContext(source, createContext(sandbox))
  return loaded
}

/** The host stand-in the plugin applies itself to. */
function host(loaded: Loaded, models?: unknown): Record<string, unknown> {
  return {
    get: (name: string) => (name === 'modelDirectories' ? models : undefined),
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (options: Slot['options'], component: (props: unknown) => unknown) => {
        loaded.slots.push({ options, component })
        return () => {}
      },
    },
    locale: {
      register: (_namespace: string, messages?: Record<string, unknown>) => { loaded.locale = messages },
      bind: () => (key: string) => key,
    },
    effect: (effect: () => unknown) => effect(),
  }
}

interface Element {
  type: unknown
  props: Record<string, unknown>
  children: unknown[]
}

/** Every element in a rendered tree. */
function all(node: unknown, found: Element[] = []): Element[] {
  if (Array.isArray(node)) {
    for (const child of node) all(child, found)
    return found
  }
  if (typeof node !== 'object' || node === null) return found
  const element = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown }
  if (element.props !== undefined) {
    found.push({ type: element.type, props: element.props, children: (element.children ?? []) as unknown[] })
  }
  all(element.children, found)
  return found
}

/** The text a rendered tree carries. */
function textOf(node: unknown): string {
  const parts: string[] = []
  const walk = (value: unknown): void => {
    if (typeof value === 'string') { parts.push(value); return }
    if (Array.isArray(value)) { value.forEach(walk); return }
    if (typeof value !== 'object' || value === null) return
    const element = value as { props?: { children?: unknown }; children?: unknown }
    walk(element.props?.children)
    walk(element.children)
  }
  walk(node)
  return parts.join('\n')
}

/** The plugin page among the registered slots. */
function pageOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.name === 'plugins.bundle.config')
  expect(slot, 'the plugin page was not registered').toBeDefined()
  return slot!
}

/** The balance among the registered slots. */
function pillOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.id === 'minimax-credits')
  expect(slot, 'the balance was not registered').toBeDefined()
  return slot!
}

/** The composer entry among the registered slots. */
function dockOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.id === 'minimax-generate')
  expect(slot, 'the composer entry was not registered').toBeDefined()
  return slot!
}

/** The switch inside the block the page draws it in. */
function switchIn(rendered: unknown, block: string): Element {
  const found = all(rendered).find(entry => entry.props[block] !== undefined)
  expect(found, `the block ${block} was not drawn`).toBeDefined()
  const boxes = all(found!).filter(entry => entry.props.type === 'checkbox')
  expect(boxes.length, `the block ${block} holds one switch`).toBe(1)
  return boxes[0]!
}

/** Press a switch, the way a person does. */
function press(box: Element, checked: boolean): void {
  const onChange = box.props.onChange as (event: { target: { checked: boolean } }) => void
  onChange({ target: { checked } })
}

/** Let the pending promises settle. */
async function settle(ms = 20): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms))
}

/** Render the page, let the status land, and render it again. */
async function page(loaded: Loaded, harness: Harness): Promise<unknown> {
  const component = pageOf(loaded).component
  const props = { t: (key: string) => key }
  harness.render(component, props)
  await settle()
  return harness.render(component, props)
}

/**
 * Render one level deeper, past a gate that returns its own element.
 *
 * The gate and what it returns are two components, and each one's hooks start
 * from its own first slot, so the child is rendered by a harness of its own.
 */
function renderDeep(
  harness: Harness,
  component: (props: unknown) => unknown,
  props: unknown,
): unknown {
  const first = harness.render(component, props)
  if (typeof first === 'object' && first !== null && typeof (first as { type?: unknown }).type === 'function') {
    const element = first as { type: (childProps: unknown) => unknown; props: unknown }
    harness.child ??= reactHarness()
    return harness.child.render(element.type, element.props)
  }
  return first
}

interface DirectoryState {
  status?: string
  current?: { provider?: string; model?: string } | null
}

/** A model directory store, the way the host keeps it. */
function directoryStore(initial: DirectoryState) {
  let value: DirectoryState = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: (): DirectoryState => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: DirectoryState): void {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

describe('the display choices', () => {
  it('keeps only the four display choices, under one key', async () => {
    const storage = memoryStorage()
    const loaded = loadClient({ storage })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const rendered = await page(loaded, harness)
    press(switchIn(rendered, 'data-minimax-pill-toggle'), false)
    press(switchIn(rendered, 'data-minimax-dock-toggle'), true)
    await settle()

    expect(storage.writes.length, 'the choices were not cached').toBeGreaterThan(0)
    for (const write of storage.writes) {
      expect(write.key).toBe(CACHE_KEY)
      const record = JSON.parse(write.value) as Record<string, unknown>
      for (const key of Object.keys(record)) {
        expect(DISPLAY_KEYS, `the cache kept ${key}`).toContain(key)
      }
    }
    const last = JSON.parse(storage.writes[storage.writes.length - 1]!.value) as Record<string, unknown>
    expect(last.showPill).toBe(false)
    expect(last.showGenerateDock).toBe(true)
  })

  it('keeps nothing but the display choices in the cache', async () => {
    // A cache written by another version, or by hand: the extra keys are not
    // this plugin's business and must not be carried forward.
    const storage = memoryStorage({
      [CACHE_KEY]: JSON.stringify({ showPill: false, credits: 42, dockMode: 'image', showPanel: 'yes' }),
    })
    const loaded = loadClient({ storage })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const rendered = await page(loaded, harness)
    press(switchIn(rendered, 'data-minimax-dock-toggle'), true)
    await settle()

    const last = JSON.parse(storage.writes[storage.writes.length - 1]!.value) as Record<string, unknown>
    expect(Object.keys(last).sort()).toEqual(['dockMode', 'showGenerateDock', 'showPill'])
    expect(last.dockMode).toBe('image')
    expect(last.showGenerateDock).toBe(true)
    // The host's word about the balance replaces the cached one once it
    // arrives; the cache is a shortcut, not a second truth.
    expect(last.showPill).toBe(true)
  })

  it('paints the cached choice before the host has answered', () => {
    const props = { t: (key: string) => key, sessionId: 's1', useProjection: () => ({ next: { provider: 'minimaxcode' } }) }
    // The host has not answered yet, so the status says nothing about the
    // balance: the cached choice is all this browser knows.
    const cached = loadClient({
      storage: memoryStorage({ [CACHE_KEY]: JSON.stringify({ showPill: false }) }),
      holdStatus: true,
    })
    const cachedHarness = reactHarness()
    cached.registrations[0]!.factory(() => cachedHarness.react).apply(host(cached))
    expect(cachedHarness.render(pillOf(cached).component, props), 'the cached choice was not applied at once').toBeNull()

    // Without the cache the balance is drawn: it is the cached choice that hid it.
    const plain = loadClient({ holdStatus: true })
    const plainHarness = reactHarness()
    plain.registrations[0]!.factory(() => plainHarness.react).apply(host(plain))
    expect(plainHarness.render(pillOf(plain).component, props), 'the balance was not drawn').not.toBeNull()
  })

  it('survives a storage that refuses, lies or is not there', async () => {
    const cases: { name: string; options: LoadOptions }[] = [
      { name: 'a storage that refuses everything', options: { storage: refusingStorage() } },
      { name: 'a storage whose content is not JSON', options: { storage: memoryStorage({ [CACHE_KEY]: 'not json at all' }) } },
      { name: 'a storage that holds the wrong types', options: { storage: memoryStorage({ [CACHE_KEY]: JSON.stringify({ showPill: 'yes', dockMode: 'sound' }) }) } },
      { name: 'no storage at all', options: {} },
    ]
    for (const entry of cases) {
      const loaded = loadClient(entry.options)
      const harness = reactHarness()
      loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
      const rendered = await page(loaded, harness)
      const box = switchIn(rendered, 'data-minimax-pill-toggle')
      expect(() => press(box, false), `${entry.name} threw into the page`).not.toThrow()
      await settle()
      expect(
        loaded.requests.some(request => request.url.includes('action=pillVisible')),
        `${entry.name} stopped the choice from reaching the host`,
      ).toBe(true)
      const after = harness.render(pageOf(loaded).component, { t: (key: string) => key })
      expect(switchIn(after, 'data-minimax-pill-toggle').props.checked, `${entry.name} lost the choice`).toBe(false)
    }
  })

  it('takes effect at once and sends only the latest of two quick choices', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const rendered = await page(loaded, harness)
    expect(switchIn(rendered, 'data-minimax-pill-toggle').props.checked, 'the host says the balance is shown').toBe(true)

    // The choice is the browser's at once, before the host has answered.
    press(switchIn(rendered, 'data-minimax-pill-toggle'), false)
    const optimistic = harness.render(pageOf(loaded).component, { t: (key: string) => key })
    expect(switchIn(optimistic, 'data-minimax-pill-toggle').props.checked, 'the choice did not take effect at once').toBe(false)

    // A second choice right after: one intent, not two.
    press(switchIn(optimistic, 'data-minimax-pill-toggle'), true)
    await settle()
    const calls = loaded.requests.filter(request => request.url.includes('/action'))
    expect(calls.length, 'two quick choices were sent as two requests').toBe(1)
    expect(calls[0]!.body).toContain('"showPill":true')
  })

  it('does not let an earlier answer undo a later choice', async () => {
    const first = deferred<unknown>()
    const loaded = loadClient({ actionAt: (index) => (index === 0 ? first.promise : { ok: true }) })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const rendered = await page(loaded, harness)
    press(switchIn(rendered, 'data-minimax-pill-toggle'), false)
    await settle()
    expect(loaded.requests.filter(request => request.url.includes('/action')).length, 'the choice was not sent').toBe(1)

    // A newer choice, while the earlier one is still unanswered.
    const newer = harness.render(pageOf(loaded).component, { t: (key: string) => key })
    press(switchIn(newer, 'data-minimax-pill-toggle'), true)
    // The earlier answer is a refusal: it must not put the old choice back.
    first.resolve({ ok: false, reason: 'http' })
    await settle()

    const after = harness.render(pageOf(loaded).component, { t: (key: string) => key })
    expect(switchIn(after, 'data-minimax-pill-toggle').props.checked, 'the earlier refusal undid the later choice').toBe(true)
    const calls = loaded.requests.filter(request => request.url.includes('/action'))
    expect(calls.length, 'the newer choice was not sent').toBe(2)
    expect(calls[1]!.body).toContain('"showPill":true')
  })

  it('puts a refused choice back and says so', async () => {
    const loaded = loadClient({ action: { ok: false, error: 'the host said no' } })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const rendered = await page(loaded, harness)
    press(switchIn(rendered, 'data-minimax-pill-toggle'), false)
    await settle()

    const after = harness.render(pageOf(loaded).component, { t: (key: string) => key })
    expect(switchIn(after, 'data-minimax-pill-toggle').props.checked, 'the refused choice stayed').toBe(true)
    const note = all(after).find(entry => entry.props['data-minimax-display-note'] !== undefined)
    expect(note, 'the refusal was not said').toBeDefined()
    expect(textOf(note)).toContain('displaySaveFailed')
  })

  it('does not let a late status undo a newer choice', async () => {
    const late = deferred<unknown>()
    const action = deferred<unknown>()
    let hold = false
    const loaded = loadClient({
      statusAt: () => (hold ? late.promise : STATUS),
      actionAt: () => action.promise,
    })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const rendered = await page(loaded, harness)
    press(switchIn(rendered, 'data-minimax-pill-toggle'), false)

    // From here on the host's reads are late: the choice is already made.
    hold = true
    await settle()
    action.resolve({ ok: true })
    await settle()
    // The host's own answer arrives late, and it still says the old thing.
    late.resolve({ ...STATUS, showPill: true })
    await settle()

    const after = harness.render(pageOf(loaded).component, { t: (key: string) => key })
    expect(switchIn(after, 'data-minimax-pill-toggle').props.checked, 'the late status undid the newer choice').toBe(false)
  })

  it('names the refusal in both languages', () => {
    const loaded = loadClient()
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const messages = loaded.locale as { zh?: Record<string, string>; en?: Record<string, string> } | undefined
    expect(messages?.zh?.displaySaveFailed, 'the Chinese text is missing').toBeTruthy()
    expect(messages?.en?.displaySaveFailed, 'the English text is missing').toBeTruthy()
  })
})

describe('the composer entry follows the effective provider', () => {
  it('shows the entry for MiniMax and hides it for another provider', async () => {
    const directory = directoryStore({ status: 'ready', current: { provider: 'minimaxcode', model: 'MiniMax-M4' } })
    const loaded = loadClient({ status: { ...STATUS, showGenerateDock: true } })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded, { directoryFor: () => ({ store: directory }) }))
    const props = { t: (key: string) => key, sessionId: 's1', useProjection: () => undefined }

    harness.render(dockOf(loaded).component, props)
    await settle()
    const shown = renderDeep(harness, dockOf(loaded).component, props)
    expect(
      textOf(shown).includes('generateToChat'),
      'the entry was not drawn for MiniMax',
    ).toBe(true)

    // Another provider: the entry belongs to the provider in effect.
    directory.set({ status: 'ready', current: { provider: 'deepseek-official', model: 'deepseek-flash' } })
    expect(renderDeep(harness, dockOf(loaded).component, props), 'the entry was drawn for another provider').toBeNull()
  })

  it('hides the entry when the directory cannot be read', async () => {
    const loaded = loadClient({ status: { ...STATUS, showGenerateDock: true } })
    const harness = reactHarness()
    // The service exists, but this session's store cannot be read: the entry
    // hides rather than guesses.
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded, {
      directoryFor: () => { throw new Error('unknown or disposed session') },
    }))
    const props = { t: (key: string) => key, sessionId: 's1', useProjection: () => ({ next: { provider: 'minimaxcode' } }) }

    harness.render(dockOf(loaded).component, props)
    await settle()
    expect(renderDeep(harness, dockOf(loaded).component, props), 'the entry was drawn without a readable selection').toBeNull()
  })

  it('keeps the old behaviour on a host without the directory service', async () => {
    const loaded = loadClient({ status: { ...STATUS, showGenerateDock: true } })
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const props = { t: (key: string) => key, sessionId: 's1', useProjection: () => ({ next: { provider: 'minimaxcode' } }) }

    harness.render(dockOf(loaded).component, props)
    await settle()
    const shown = renderDeep(harness, dockOf(loaded).component, props)
    expect(
      textOf(shown).includes('generateToChat'),
      'the entry was not drawn on an older host',
    ).toBe(true)

    const other = { ...props, useProjection: () => ({ next: { provider: 'deepseek-official' } }) }
    expect(renderDeep(harness, dockOf(loaded).component, other), 'the entry was drawn for another provider').toBeNull()
  })
})
