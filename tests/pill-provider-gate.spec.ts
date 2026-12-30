/**
 * The provider gate for the balance pill.
 *
 * A new session has no raw `modelSelection` projection yet, while the model
 * picker already has an effective choice from its directory (normally the
 * catalog default). The gate must follow that effective choice. These tests
 * use a small stateful hooks harness, not the simpler synchronous stand-in in
 * client.spec.ts, so store notifications really have to cause a re-render and
 * switching away really unmounts the pill and its status subscription.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const CLIENT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js')

const STATUS = {
  credits: { state: 'ok', total: 11326.884, purchased: 0, free: 11326.884, consumed: 12.5 },
  usage: { inputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, estimatedCny: 0.0042, requests: 3 },
}

type Cleanup = () => void
type Listener = () => void
type Component = (props: Record<string, unknown>) => unknown

interface Element { type: unknown; props: Record<string, unknown>; children: unknown[] }
interface StateHook { kind: 'state'; value: unknown; set(next: unknown): void }
interface RefHook { kind: 'ref'; value: { current: unknown } }
interface EffectHook { kind: 'effect'; deps?: unknown[]; cleanup?: Cleanup }
interface StoreHook {
  kind: 'store'
  subscribe?: Subscribe
  getSnapshot?: () => unknown
  unsubscribe?: Cleanup
}
type Hook = StateHook | RefHook | EffectHook | StoreHook
type Subscribe = (listener: Listener) => Cleanup

const isElement = (value: unknown): value is Element =>
  typeof value === 'object' && value !== null && 'type' in value && 'props' in value && 'children' in value

/**
 * A stateful stand-in for the parts of React these two components use.
 *
 * State changes mark the tree dirty; `flush` renders only when dirty, so a
 * store test fails if the component never subscribed. Effects run after the
 * component returns, effects have cleanups, external stores subscribe and
 * unsubscribe, and a child that stops being rendered is unmounted.
 */
function createReactHarness() {
  const hooks = new Map<Component, Hook[]>()
  let rendered = new Set<Component>()
  let active: { list: Hook[]; cursor: number; effects: { hook: EffectHook; effect: () => unknown }[] } | undefined
  let dirty = false
  let root: Component | undefined
  let rootProps: Record<string, unknown> = {}
  let lastTree: unknown = null

  const changed = (before: unknown[] | undefined, after: readonly unknown[]): boolean =>
    before === undefined || before.length !== after.length || after.some((value, index) => !Object.is(value, before[index]))

  function useHook<T extends Hook>(kind: T['kind'], create: () => T): T {
    if (active === undefined) throw new Error('hook called outside a component')
    const index = active.cursor++
    let hook = active.list[index]
    if (hook === undefined) {
      hook = create()
      active.list[index] = hook
    } else if (hook.kind !== kind) {
      throw new Error(`hook ${index}: expected ${hook.kind}, received ${kind}`)
    }
    return hook as T
  }

  const react = {
    createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): Element => ({
      type, props: props ?? {}, children,
    }),
    useState: (initial: unknown): [unknown, StateHook['set']] => {
      const hook = useHook<StateHook>('state', () => {
        const created: StateHook = {
          kind: 'state',
          value: typeof initial === 'function' ? (initial as () => unknown)() : initial,
          set(next: unknown) {
            const value = typeof next === 'function' ? (next as (previous: unknown) => unknown)(created.value) : next
            if (Object.is(value, created.value)) return
            created.value = value
            dirty = true
          },
        }
        return created
      })
      return [hook.value, hook.set]
    },
    useRef: (initial: unknown) => useHook<RefHook>('ref', () => ({ kind: 'ref', value: { current: initial } })).value,
    useEffect: (effect: () => unknown, deps?: readonly unknown[]) => {
      if (active === undefined) throw new Error('useEffect called outside a component')
      const effects = active.effects
      const hook = useHook<EffectHook>('effect', () => ({ kind: 'effect' }))
      if (deps === undefined || changed(hook.deps, deps)) {
        hook.deps = deps === undefined ? undefined : [...deps]
        effects.push({ hook, effect })
      }
    },
    useSyncExternalStore: <T,>(subscribe: Subscribe, getSnapshot: () => T, _getServerSnapshot?: () => T): T => {
      const hook = useHook<StoreHook>('store', () => ({ kind: 'store' }))
      const value = getSnapshot()
      if (hook.subscribe !== subscribe || hook.getSnapshot !== getSnapshot) {
        hook.unsubscribe?.()
        hook.subscribe = subscribe
        hook.getSnapshot = getSnapshot
        hook.unsubscribe = subscribe(() => { dirty = true })
      }
      return value
    },
  }

  function cleanup(list: Hook[]): void {
    for (const hook of list) {
      if (hook.kind === 'effect') {
        hook.cleanup?.()
        hook.cleanup = undefined
      } else if (hook.kind === 'store') {
        hook.unsubscribe?.()
        hook.unsubscribe = undefined
      }
    }
  }

  function renderNode(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(renderNode)
    if (!isElement(node)) return node
    if (typeof node.type === 'function') return renderComponent(node.type as Component, node.props)
    return { type: node.type, props: node.props, children: node.children.map(renderNode) }
  }

  function renderComponent(component: Component, props: Record<string, unknown>): unknown {
    rendered.add(component)
    let list = hooks.get(component)
    if (list === undefined) {
      list = []
      hooks.set(component, list)
    }
    const context = { list, cursor: 0, effects: [] as { hook: EffectHook; effect: () => unknown }[] }
    active = context
    let result: unknown
    try {
      result = component(props)
    } finally {
      active = undefined
    }
    for (const { hook, effect } of context.effects) {
      hook.cleanup?.()
      const next = effect()
      hook.cleanup = typeof next === 'function' ? next as Cleanup : undefined
    }
    return renderNode(result)
  }

  return {
    react,
    /** Mount (or force a re-render with new props), settling synchronous follow-up renders. */
    render(component: Component, props: Record<string, unknown>): unknown {
      root = component
      rootProps = props
      dirty = true
      this.flush()
      return lastTree
    },
    /** Render only when something marked the tree dirty. Returns whether work happened. */
    flush(): boolean {
      if (!dirty || root === undefined) return false
      for (let pass = 0; pass < 12; pass++) {
        dirty = false
        rendered = new Set()
        lastTree = renderComponent(root, rootProps)
        for (const [component, list] of [...hooks]) {
          if (!rendered.has(component)) {
            cleanup(list)
            hooks.delete(component)
          }
        }
        if (!dirty) return true
      }
      throw new Error('component kept scheduling renders')
    },
    tree(): unknown { return lastTree },
    unmount(): void {
      for (const list of hooks.values()) cleanup(list)
      hooks.clear()
      root = undefined
      lastTree = null
      dirty = false
    },
  }
}

interface DirectoryState { current?: { provider?: string; model?: string } | null; status?: string }
interface DirectoryStore { subscribe(listener: Listener): Cleanup; getSnapshot(): DirectoryState | undefined }
interface ModelsService { directoryFor(sessionId: string): { store?: DirectoryStore } | undefined }

function snapshotStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<Listener>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: Listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: T) {
      value = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

interface Registration { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(context: unknown): void } }
interface CreditsSlot {
  options: { id?: string; inject?: (sessionId?: string) => Record<string, unknown> }
  component: Component
}

function mountClient(options: { status?: unknown; models?: ModelsService | (() => unknown) } = {}) {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const registrations: Registration[] = []
  let fetchCount = 0
  const sandbox: Record<string, unknown> = {
    fetch: async () => {
      fetchCount += 1
      return { ok: true, json: async () => options.status ?? STATUS }
    },
    setInterval: () => 0,
    clearInterval: () => {},
  }
  sandbox.globalThis = sandbox
  sandbox.__ModuleLoader__ = { load: (registration: Registration) => { registrations.push(registration) } }
  runInContext(source, createContext(sandbox))
  const harness = createReactHarness()
  let models = options.models
  let credits: CreditsSlot | undefined
  const plugin = registrations[0]!.factory(id => {
    if (id === 'react') return harness.react
    throw new Error(`unexpected require: ${id}`)
  })
  plugin.apply({
    get: (name: string) => name === 'modelDirectories' ? (typeof models === 'function' ? models() : models) : undefined,
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (slotOptions: CreditsSlot['options'], component: Component) => {
        if (slotOptions.id === 'minimax-credits') credits = { options: slotOptions, component }
        return () => {}
      },
    },
    locale: {
      register: () => {},
      bind: () => (key: string, params?: Record<string, unknown>) => params === undefined ? `T:${key}` : `T:${key}:${JSON.stringify(params)}`,
    },
    effect: (effect: () => unknown) => effect(),
  })
  if (credits === undefined) throw new Error('minimax-credits did not register')
  return {
    harness, credits, fetchCount: () => fetchCount,
    setModels(next: ModelsService | (() => unknown) | undefined) { models = next },
  }
}

const text = (tree: unknown): string => JSON.stringify(tree) ?? 'undefined'
const provider = (name: string, model = 'some-model'): DirectoryState => ({ status: 'ready', current: { provider: name, model } })
/** Let the stubbed status fetch finish its promise chain and render the result. */
async function settle(harness: ReturnType<typeof createReactHarness>) {
  await new Promise(resolve => setTimeout(resolve, 5))
  harness.flush()
}

describe('balance pill follows the effective provider', () => {
  it('stays hidden on a new session whose default belongs to another provider, then follows live switches', async () => {
    const directory = snapshotStore<DirectoryState | undefined>(provider('deepseek-official', 'deepseek-flash'))
    const models: ModelsService = { directoryFor: () => ({ store: directory }) }
    const app = mountClient({ models })
    const injected = app.credits.options.inject!('session-new')
    expect(injected.sessionId).toBe('session-new')
    // The raw projection has not recorded anything yet: the effective default
    // exists only in the directory store.
    const props = { ...injected, useProjection: () => undefined }
    expect(app.harness.render(app.credits.component, props)).toBeNull()
    expect(directory.listenerCount()).toBe(1)
    await settle(app.harness)
    expect(text(app.harness.tree())).toBe('null')
    expect(app.fetchCount()).toBe(1)

    // Choosing MiniMax must repaint without props changing: only the store
    // notifies. The newly mounted pill gets the already-loaded status at once.
    directory.set(provider('minimaxcode', 'MiniMax-M4'))
    expect(app.harness.flush()).toBe(true)
    const minimax = text(app.harness.tree())
    expect(minimax).toContain('data-minimax-credits')
    expect(minimax).toContain('T:balance')
    expect(minimax).not.toContain('T:unavailable')
    expect(directory.listenerCount()).toBe(1)

    directory.set(provider('deepseek-official', 'deepseek-flash'))
    expect(app.harness.flush()).toBe(true)
    expect(app.harness.tree()).toBeNull()

    directory.set(provider('minimaxcode', 'MiniMax-M3'))
    expect(app.harness.flush()).toBe(true)
    const again = text(app.harness.tree())
    expect(again).toContain('data-minimax-credits')
    expect(again).toContain('T:balance')
    // Switching providers does not start another balance fetch: the shared
    // status subscription lives at the gate, not in the pill.
    expect(app.fetchCount()).toBe(1)
    app.harness.unmount()
    expect(directory.listenerCount()).toBe(0)
  })

  it('hides while the directory has no usable provider and recovers when one arrives', async () => {
    const directory = snapshotStore<DirectoryState | undefined>(undefined)
    const app = mountClient({ models: { directoryFor: () => ({ store: directory }) } })
    const props = { ...app.credits.options.inject!('s1'), useProjection: () => undefined }
    expect(app.harness.render(app.credits.component, props)).toBeNull()
    await settle(app.harness)
    for (const unresolved of [
      { status: 'loading', current: null },
      { status: 'ready', current: null },
      { status: 'ready' },
      { status: 'ready', current: { model: 'MiniMax-M4' } },
      { status: 'ready', current: { provider: '' } },
    ] as DirectoryState[]) {
      directory.set(unresolved)
      expect(app.harness.flush()).toBe(true)
      expect(app.harness.tree()).toBeNull()
    }
    directory.set(provider('minimaxcode', 'MiniMax-M4'))
    expect(app.harness.flush()).toBe(true)
    expect(text(app.harness.tree())).toContain('data-minimax-credits')
    directory.set({ status: 'loading', current: null })
    expect(app.harness.flush()).toBe(true)
    expect(app.harness.tree()).toBeNull()
    directory.set(provider('minimaxcode'))
    expect(app.harness.flush()).toBe(true)
    expect(text(app.harness.tree())).toContain('T:balance')
    app.harness.unmount()
  })

  it('hides on a lookup failure or missing session even if the raw projection names MiniMax', async () => {
    const raw = () => ({ next: { provider: 'minimaxcode' } })
    const throwing = mountClient({ models: { directoryFor: () => { throw new Error('unknown or disposed session') } } })
    expect(throwing.harness.render(throwing.credits.component, { ...throwing.credits.options.inject!('gone'), useProjection: raw })).toBeNull()
    await settle(throwing.harness)
    expect(throwing.harness.tree()).toBeNull()
    throwing.harness.unmount()

    let lookups = 0
    const known: ModelsService = { directoryFor: () => { lookups++; return { store: snapshotStore(provider('minimaxcode')) } } }
    const missing = mountClient({ models: known })
    expect(missing.harness.render(missing.credits.component, { ...missing.credits.options.inject!(undefined), useProjection: raw })).toBeNull()
    expect(missing.harness.render(missing.credits.component, { useProjection: raw })).toBeNull()
    expect(lookups).toBe(0)
    missing.harness.unmount()

    const incomplete = mountClient({ models: { directoryFor: () => ({}) } })
    expect(incomplete.harness.render(incomplete.credits.component, { ...incomplete.credits.options.inject!('s1'), useProjection: raw })).toBeNull()
    await settle(incomplete.harness)
    expect(incomplete.harness.tree()).toBeNull()
    incomplete.harness.unmount()
  })

  it('subscribes once the model-directory service becomes available to an older host', async () => {
    let service: ModelsService | undefined
    const app = mountClient({ models: () => service })
    const props = { ...app.credits.options.inject!('s1'), useProjection: () => undefined }
    expect(app.harness.render(app.credits.component, props)).toBeNull()
    await settle(app.harness)
    // The earlier lookup found no service. That miss must not be cached for
    // the life of the session.
    const directory = snapshotStore<DirectoryState | undefined>(provider('minimaxcode'))
    service = { directoryFor: () => ({ store: directory }) }
    const shown = app.harness.render(app.credits.component, props)
    expect(text(shown)).toContain('data-minimax-credits')
    expect(text(shown)).toContain('T:balance')
    expect(directory.listenerCount()).toBe(1)
    directory.set(provider('workbuddy'))
    expect(app.harness.flush()).toBe(true)
    expect(app.harness.tree()).toBeNull()
    app.harness.unmount()
  })

  it('falls back to the raw projection on an older host only when it explicitly names MiniMax', async () => {
    let projection: unknown
    const app = mountClient()
    const props = () => ({ ...app.credits.options.inject!('s1'), useProjection: () => projection })
    expect(app.harness.render(app.credits.component, props())).toBeNull()
    for (const other of [
      undefined, {},
      { next: {} },
      { next: { provider: 'workbuddy' } },
      { lastUsed: { provider: 'deepseek-official' } },
      { next: {}, lastUsed: { provider: 'minimaxcode' } },
      { next: { provider: 'workbuddy' }, lastUsed: { provider: 'minimaxcode' } },
    ]) {
      projection = other
      app.harness.render(app.credits.component, props())
      expect(app.harness.tree()).toBeNull()
    }
    await settle(app.harness)
    projection = { next: { provider: 'minimaxcode' } }
    app.harness.render(app.credits.component, props())
    expect(text(app.harness.tree())).toContain('T:balance')
    projection = { lastUsed: { provider: 'minimaxcode' } }
    app.harness.render(app.credits.component, props())
    expect(text(app.harness.tree())).toContain('T:balance')
    projection = { next: { provider: 'workbuddy' }, lastUsed: { provider: 'minimaxcode' } }
    app.harness.render(app.credits.component, props())
    expect(app.harness.tree()).toBeNull()
    app.harness.unmount()
  })
})
