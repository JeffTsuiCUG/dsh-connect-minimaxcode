/**
 * Queued display-preference saves for the same key.
 *
 * These cases drive the built `lib/client.js` in a VM with a stateful
 * stand-in React, a fake DOM, a memory storage and action responses that
 * the test settles by hand. They cover a person who changes their mind
 * about `dockMode` while the first save is already on its way: the newer
 * choice is shown at once, only one POST per key is in flight, and a later
 * failure rolls back to the value the host actually confirmed.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')
const CACHE_KEY = 'dsh-connect-minimaxcode.display'

/** The host says the composer entry is enabled and starts in image mode. */
const STATUS = {
  ok: true,
  state: 'signed-in',
  showPill: true,
  showGenerateDock: true,
  dockMode: 'image',
  credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
}

interface LoadOptions {
  /** What the status route answers. */
  status?: unknown
  /** What the action route answers per call; may be a held promise. */
  actionAt?: (index: number) => unknown
  /** The storage this browser offers. */
  storage?: unknown
}

interface Slot {
  options: { name?: string; id?: string; key?: string; inject?: (sessionId?: string) => Record<string, unknown> }
  component: (props: unknown) => unknown
}

interface Loaded {
  registrations: { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
  requests: { url: string; method: string; body?: string }[]
  locale: Record<string, unknown> | undefined
}

/** A promise the case settles when it is ready. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let settle: (value: T) => void = () => {}
  const promise = new Promise<T>(resolve => { settle = resolve })
  return { promise, resolve: settle }
}

/**
 * Drain the microtask queue without real timers.
 *
 * Status reads, the scheduled save and every `await` in the client settle
 * in microtasks. Held action promises stay pending and do not block this
 * loop.
 */
async function flushMicrotasks(rounds = 100): Promise<void> {
  for (let round = 0; round < rounds; round += 1) await Promise.resolve()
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

interface StateHook { kind: 'state'; value: unknown }
interface EffectHook { kind: 'effect'; deps?: readonly unknown[]; cleanup?: void | (() => void) }
interface StoreHook { kind: 'store' }
type Hook = StateHook | EffectHook | StoreHook

interface Frame {
  list: Hook[]
  cursor: number
  pendingEffects: (() => void)[]
}

interface Harness {
  /** The single React object handed to the plugin's module factory. */
  react: Record<string, unknown>
  /** Render a component with its own hook slots, keeping them for next time. */
  render(component: (props: unknown) => unknown, props: unknown): unknown
}

/**
 * A small stateful React stand-in.
 *
 * Every component gets its own hook list, keyed by the component function,
 * and every render starts its cursor at zero. State setters change the hook
 * in place; effects and external-store changes do not force an automatic
 * render here, so the case renders the surface again when it wants to look
 * at what a person would see now. That keeps every step deterministic.
 */
function reactHarness(): Harness {
  const components = new Map<Function, Hook[]>()
  let frame: Frame | undefined

  const requireFrame = (hook: string): Frame => {
    if (frame === undefined) throw new Error(`${hook} called outside a component render`)
    return frame
  }

  const react = {
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => ({
      type,
      props: (props ?? {}) as Record<string, unknown>,
      children,
    }),
    useState: (initial: unknown): [unknown, (next: unknown) => void] => {
      const current = requireFrame('useState')
      const index = current.cursor++
      let hook = current.list[index]
      if (hook === undefined) {
        const value = typeof initial === 'function' ? (initial as () => unknown)() : initial
        hook = { kind: 'state', value }
        current.list[index] = hook
      }
      if (hook.kind !== 'state') throw new Error(`hook ${index}: expected a state hook, received ${hook.kind}`)
      const state = hook
      return [state.value, (next: unknown) => {
        state.value = typeof next === 'function' ? (next as (previous: unknown) => unknown)(state.value) : next
      }]
    },
    useEffect: (effect: () => unknown, deps?: readonly unknown[]): void => {
      const current = requireFrame('useEffect')
      const index = current.cursor++
      let hook = current.list[index]
      if (hook === undefined) {
        hook = { kind: 'effect' }
        current.list[index] = hook
      }
      if (hook.kind !== 'effect') throw new Error(`hook ${index}: expected an effect hook, received ${hook.kind}`)
      const effectHook = hook
      const before = effectHook.deps
      const changed = deps === undefined || before === undefined || deps.length !== before.length || deps.some((value, at) => !Object.is(value, before[at]))
      if (!changed) return
      effectHook.deps = deps === undefined ? undefined : [...deps]
      current.pendingEffects.push(() => {
        if (typeof effectHook.cleanup === 'function') effectHook.cleanup()
        const result = effect()
        effectHook.cleanup = typeof result === 'function' ? result as () => void : undefined
      })
    },
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown): unknown => {
      const current = requireFrame('useSyncExternalStore')
      const index = current.cursor++
      const hook = current.list[index]
      if (hook === undefined) current.list[index] = { kind: 'store' }
      else if (hook.kind !== 'store') throw new Error(`hook ${index}: expected a store hook, received ${hook.kind}`)
      // The store is read fresh on every render; the cases render again
      // after each action instead of relying on a self-scheduled repaint.
      return getSnapshot()
    },
  }

  return {
    react,
    render(component: (props: unknown) => unknown, props: unknown): unknown {
      let list = components.get(component)
      if (list === undefined) {
        list = []
        components.set(component, list)
      }
      const previous = frame
      const current: Frame = { list, cursor: 0, pendingEffects: [] }
      frame = current
      let result: unknown
      try {
        result = component(props)
      } finally {
        frame = previous
      }
      // Effects run after the render, as they do in React. A synchronous
      // state update inside one lands in the hook list for the next render.
      for (const run of current.pendingEffects) run()
      return result
    },
  }
}

/** Load the built artifact the way the host's loader does. */
function loadClient(options: LoadOptions = {}): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], requests: [], locale: undefined }
  let actionCalls = 0
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const target = String(url)
      loaded.requests.push({ url: target, method: init?.method ?? 'GET', body: init?.body })
      if (target.includes('/action')) {
        const answer = options.actionAt !== undefined ? options.actionAt(actionCalls++) : { ok: true }
        const body = JSON.stringify(await answer)
        return { ok: true, status: 200, text: async () => body }
      }
      if (target.includes('/status')) {
        const body = JSON.stringify(options.status ?? STATUS)
        return { ok: true, status: 200, json: async () => JSON.parse(body) as unknown, text: async () => body }
      }
      // The capability report is a courtesy and answers nothing.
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
function host(loaded: Loaded): Record<string, unknown> {
  return {
    get: () => undefined,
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

function pageOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.name === 'plugins.bundle.config')
  expect(slot, 'the plugin page was not registered').toBeDefined()
  return slot!
}

function dockOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.id === 'minimax-generate')
  expect(slot, 'the composer entry was not registered').toBeDefined()
  return slot!
}

/** Render a component and any gate child it returns, using the same harness. */
function renderDeep(
  harness: Harness,
  component: (props: unknown) => unknown,
  props: unknown,
): unknown {
  let rendered = harness.render(component, props)
  for (let depth = 0; depth < 8; depth += 1) {
    if (typeof rendered !== 'object' || rendered === null || typeof (rendered as { type?: unknown }).type !== 'function') break
    const element = rendered as { type: (childProps: unknown) => unknown; props: unknown }
    rendered = harness.render(element.type, element.props)
  }
  return rendered
}

/** Click a rendered element the way a person does. */
function click(element: Element): void {
  const onClick = element.props.onClick as (() => void) | undefined
  expect(typeof onClick, 'the element has no click handler').toBe('function')
  onClick!()
}

interface Dock {
  /** Render the dock again and return the current tree. */
  render(): unknown
  /** The first tree drawn once the dock is open. */
  opened: unknown
}

/** Mount the composer entry, let the status land, and open it. */
async function openDock(loaded: Loaded, renderer: Harness): Promise<Dock> {
  const slot = dockOf(loaded)
  const props = {
    t: (key: string) => key,
    sessionId: 's1',
    useProjection: () => ({ next: { provider: 'minimaxcode' } }),
  }
  renderer.render(slot.component, props)
  await flushMicrotasks()
  const render = (): unknown => renderDeep(renderer, slot.component, props)
  const closed = render()
  expect(closed, 'the composer entry was not drawn').not.toBeNull()
  const opener = all(closed).find(entry => entry.type === 'button' && entry.props.title === 'generateToChatHint')
  expect(opener, 'the closed composer entry was not drawn').toBeDefined()
  click(opener!)
  const opened = render()
  expect(
    all(opened).some(entry => entry.props['data-minimax-generate-dock'] !== undefined),
    'the composer entry did not open',
  ).toBe(true)
  return { render, opened }
}

/** A dock mode tab. */
function modeTab(rendered: unknown, mode: 'image' | 'video'): Element {
  const tab = all(rendered).find(entry => entry.type === 'button' && entry.props['data-minimax-dock-mode'] === mode)
  expect(tab, `the ${mode} tab was not drawn`).toBeDefined()
  return tab!
}

/** Which mode the dock is showing, read from the video options it draws. */
function dockModeOf(rendered: unknown): 'image' | 'video' {
  expect(
    all(rendered).some(entry => entry.props['data-minimax-generate-dock'] !== undefined),
    'the dock was not drawn',
  ).toBe(true)
  return all(rendered).some(entry => entry.props['data-minimax-dock-video-options'] !== undefined) ? 'video' : 'image'
}

/** Render the plugin page with the store as it is now. */
async function renderPage(renderer: Harness, loaded: Loaded): Promise<unknown> {
  const component = pageOf(loaded).component
  const props = { t: (key: string) => key }
  renderer.render(component, props)
  await flushMicrotasks()
  return renderer.render(component, props)
}

/** The save-failure hint the page draws, when there is one. */
function displayNote(rendered: unknown): Element | undefined {
  return all(rendered).find(entry => entry.props['data-minimax-display-note'] !== undefined)
}

interface ActionCall {
  action: string
  method: string
  body: Record<string, unknown>
}

/** Every action POST the client has sent so far, in order. */
function actionCalls(loaded: Loaded): ActionCall[] {
  return loaded.requests
    .filter(request => request.url.includes('/action'))
    .map(request => ({
      action: decodeURIComponent(/[?&]action=([^&]+)/.exec(request.url)?.[1] ?? ''),
      method: request.method,
      body: JSON.parse(request.body ?? '{}') as Record<string, unknown>,
    }))
}

/** The display cache as the browser currently holds it. */
function cacheOf(storage: { getItem(key: string): string | null }): Record<string, unknown> {
  const raw = storage.getItem(CACHE_KEY)
  return raw === null ? {} : JSON.parse(raw) as Record<string, unknown>
}

describe('queued display saves for dockMode', () => {
  it('rolls back to the first confirmed value when the newer queued save fails', async () => {
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    const storage = memoryStorage()
    const loaded = loadClient({
      storage,
      actionAt: index => (index === 0 ? first.promise : index === 1 ? second.promise : { ok: true }),
    })
    const renderer = reactHarness()
    loaded.registrations[0]!.factory(() => renderer.react).apply(host(loaded))
    const dock = await openDock(loaded, renderer)
    expect(dockModeOf(dock.opened), 'the host starts on image mode').toBe('image')

    // First press: video is shown at once, then its save leaves and is held.
    click(modeTab(dock.render(), 'video'))
    expect(dockModeOf(dock.render()), 'video did not take effect at once').toBe('video')
    await flushMicrotasks()
    expect(actionCalls(loaded), 'the video save was not sent').toEqual([
      { action: 'dockMode', method: 'POST', body: { mode: 'video' } },
    ])
    expect(cacheOf(storage).dockMode, 'the video intent was not cached at once').toBe('video')

    // Change of mind while the first POST is still unanswered.
    click(modeTab(dock.render(), 'image'))
    expect(dockModeOf(dock.render()), 'the newer image choice did not apply at once').toBe('image')
    expect(cacheOf(storage).dockMode, 'the cache did not keep the newer image choice').toBe('image')
    await flushMicrotasks()
    expect(
      actionCalls(loaded).length,
      'a second dockMode POST left while the first was still in flight',
    ).toBe(1)

    // First POST succeeds: it confirms video only. The interface and the
    // cache keep the newer image intent, and the second save now leaves.
    first.resolve({ ok: true, dockMode: 'video' })
    await flushMicrotasks()
    expect(actionCalls(loaded), 'the queued image save was not sent after the first answer').toEqual([
      { action: 'dockMode', method: 'POST', body: { mode: 'video' } },
      { action: 'dockMode', method: 'POST', body: { mode: 'image' } },
    ])
    expect(dockModeOf(dock.render()), 'the first answer overwrote the newer image choice').toBe('image')
    expect(cacheOf(storage).dockMode, 'the first answer overwrote the newer cached image choice').toBe('image')
    expect(displayNote(await renderPage(renderer, loaded)), 'a failure was reported while the newer save was still waiting').toBeUndefined()

    // Second POST fails: back to the first confirmed value, video, with a hint.
    second.resolve({ ok: false, error: 'the host said no' })
    await flushMicrotasks()
    expect(
      actionCalls(loaded).length,
      'the failed save was retried on its own',
    ).toBe(2)
    expect(dockModeOf(dock.render()), 'the failed newer save did not return to the first confirmed video').toBe('video')
    expect(cacheOf(storage).dockMode, 'the cache did not return to the first confirmed video').toBe('video')
    const note = displayNote(await renderPage(renderer, loaded))
    expect(note, 'the failed save did not show the display failure hint').toBeDefined()
    expect(textOf(note), 'the hint does not name the failed display save').toContain('displaySaveFailed')
  })

  it('settles on the newest value when both queued saves succeed', async () => {
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    const storage = memoryStorage()
    const loaded = loadClient({
      storage,
      actionAt: index => (index === 0 ? first.promise : index === 1 ? second.promise : { ok: true }),
    })
    const renderer = reactHarness()
    loaded.registrations[0]!.factory(() => renderer.react).apply(host(loaded))
    const dock = await openDock(loaded, renderer)
    expect(dockModeOf(dock.opened)).toBe('image')

    // First press video, held on its POST; then back to image while it waits.
    click(modeTab(dock.render(), 'video'))
    await flushMicrotasks()
    expect(actionCalls(loaded), 'the video save was not sent').toEqual([
      { action: 'dockMode', method: 'POST', body: { mode: 'video' } },
    ])
    click(modeTab(dock.render(), 'image'))
    expect(dockModeOf(dock.render()), 'the newer image choice did not apply at once').toBe('image')
    await flushMicrotasks()
    expect(
      actionCalls(loaded).length,
      'a second dockMode POST left while the first was still in flight',
    ).toBe(1)

    // First success only lets the queued image save go; image stays on screen.
    first.resolve({ ok: true, dockMode: 'video' })
    await flushMicrotasks()
    expect(actionCalls(loaded), 'the queued image save was not sent after the first answer').toEqual([
      { action: 'dockMode', method: 'POST', body: { mode: 'video' } },
      { action: 'dockMode', method: 'POST', body: { mode: 'image' } },
    ])
    expect(dockModeOf(dock.render()), 'the first answer overwrote the newer image choice').toBe('image')
    expect(cacheOf(storage).dockMode, 'the first answer overwrote the newer cached image choice').toBe('image')

    // Second success confirms the latest choice for good.
    second.resolve({ ok: true, dockMode: 'image' })
    await flushMicrotasks()
    expect(actionCalls(loaded).length, 'a settled pair sent another save').toBe(2)
    expect(dockModeOf(dock.render()), 'the dock did not end on the newest image mode').toBe('image')
    expect(cacheOf(storage).dockMode, 'the cache did not end on the newest image mode').toBe('image')
    expect(displayNote(await renderPage(renderer, loaded)), 'two successful saves reported a failure').toBeUndefined()
  })
})
