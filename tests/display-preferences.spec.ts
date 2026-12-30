/**
 * Display preferences: server-backed, browser-remembered, applied at once.
 *
 * These cases drive the real built client with a stateful hooks stand-in,
 * scripted responses, and in-memory storage. They cover the cache's first
 * paint, optimistic switches, rollbacks, queued saves, stale polls, and a
 * browser that refuses localStorage. No account, network, or real timer is used.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const CLIENT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js')
const STATUS_PATH = '/plugins/dsh-connect-minimaxcode/status'
const ACTION_PATH = '/plugins/dsh-connect-minimaxcode/action'
const CAPABILITY_PATH = '/plugins/dsh-connect-minimaxcode/capability'
const DEFAULT_GENERATION = {
  videoModels: ['MiniMax-H3', 'MiniMax-H3-Max', 'MiniMax-Hailuo-2.3'],
  videoDurations: [5, 10],
  videoResolutions: ['768P', '2K'],
  videoRatios: ['16:9', '9:16'],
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
 * A stateful stand-in for the React hooks the client uses.
 * It deliberately renders only when a state setter or a subscribed store marks the tree dirty.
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


function makeStatus(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    showPill: true,
    showGenerateDock: true,
    showPanel: true,
    dockMode: 'image',
    credits: { state: 'ok', total: 11326.884, purchased: 0, free: 11326.884, consumed: 12.5 },
    usage: { inputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, estimatedCny: 0.0042, requests: 3 },
    generation: DEFAULT_GENERATION,
    ...overrides,
  }
}

interface Reply { ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }
const reply = (value: unknown, ok = true, status = 200): Reply => ({
  ok, status,
  json: async () => value,
  text: async () => typeof value === 'string' ? value : JSON.stringify(value),
})

interface RequestLite { method?: string; headers?: Record<string, string>; body?: string }
interface LoggedRequest { url: string; method: string; headers?: Record<string, string>; body?: Record<string, unknown> }
interface SlotOptions {
  name?: string
  id?: string
  key?: string
  order?: number
  label?: () => string
  inject?: (sessionId?: string) => Record<string, unknown>
}
interface DockSlot {
  options: SlotOptions
  component: Component
  active: boolean
  disposals: number
}
interface Registration { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(context: unknown): void } }
interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void }
interface LayoutLike { panelInfo: { getSnapshot(): { activePanelId?: string | null } }; selectPanel(id: string | null): void }

interface MountOptions {
  status?: Record<string, unknown>
  onAction?: (action: string, payload: Record<string, unknown>, call: number) => unknown
  onStatusRead?: (call: number, current: Record<string, unknown>) => unknown
  storage?: StorageLike
  layout?: LayoutLike
}

function mountClient(options: MountOptions = {}) {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const harness = createReactHarness()
  const registrations: Registration[] = []
  const requests: LoggedRequest[] = []
  const slots: DockSlot[] = []
  const effectCleanups: (() => void)[] = []
  let currentStatus = options.status ?? makeStatus()
  let actionCalls = 0
  let statusReads = 0
  let dock: DockSlot | undefined

  async function handleAction(action: string, payload: Record<string, unknown>): Promise<unknown> {
    actionCalls += 1
    const answer = options.onAction === undefined
      ? { ok: false, reason: 'network' }
      : await options.onAction(action, payload, actionCalls)
    if (typeof answer === 'object' && answer !== null) {
      const result = answer as Record<string, unknown>
      if (action === 'dockMode' && result.ok === true) currentStatus = { ...currentStatus, dockMode: result.dockMode }
      if (action === 'pillVisible' && result.ok === true) currentStatus = { ...currentStatus, showPill: result.showPill }
      if (action === 'dockVisible' && result.ok === true) currentStatus = { ...currentStatus, showGenerateDock: result.showGenerateDock }
      if (action === 'panelVisible' && result.ok === true) currentStatus = { ...currentStatus, showPanel: result.showPanel }
    }
    return answer
  }

  async function fetchStub(input: unknown, init?: RequestLite): Promise<Reply> {
    const url = String(input)
    let body: Record<string, unknown> | undefined
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body) as Record<string, unknown> } catch { body = undefined }
    }
    requests.push({ url, method: init?.method ?? 'GET', headers: init?.headers, body })
    if (url === STATUS_PATH) {
      statusReads += 1
      return reply(options.onStatusRead === undefined ? currentStatus : await options.onStatusRead(statusReads, currentStatus))
    }
    if (url.startsWith(CAPABILITY_PATH)) return reply({ ok: true })
    if (url.startsWith(ACTION_PATH)) {
      const action = new URL(url, 'https://desk.invalid').searchParams.get('action') ?? ''
      return reply(await handleAction(action, body ?? {}))
    }
    return reply({ ok: false }, false, 404)
  }

  const sandbox: Record<string, unknown> = {
    fetch: fetchStub,
    setTimeout: () => 0,
    clearTimeout: () => {},
    // The shared status poller is not the subject here; no real interval is left behind.
    setInterval: () => 0,
    clearInterval: () => {},
  }
  if (options.storage !== undefined) sandbox.localStorage = options.storage
  sandbox.globalThis = sandbox
  sandbox.__ModuleLoader__ = { load: (registration: Registration) => { registrations.push(registration) } }
  runInContext(source, createContext(sandbox))
  const plugin = registrations[0]!.factory(id => {
    if (id === 'react') return harness.react
    throw new Error('unexpected require: ' + id)
  })
  plugin.apply({
    get: (name: string) => name === 'layout' ? options.layout : undefined,
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (slotOptions: SlotOptions, component: Component) => {
        const record: DockSlot = { options: slotOptions, component, active: true, disposals: 0 }
        slots.push(record)
        if (slotOptions.id === 'minimax-generate') dock = record
        return () => {
          if (!record.active) return
          record.active = false
          record.disposals += 1
        }
      },
    },
    locale: {
      register: () => {},
      bind: () => (key: string, params?: Record<string, unknown>) => params === undefined ? 'T:' + key : 'T:' + key + ':' + JSON.stringify(params),
    },
    effect: (effect: () => unknown) => {
      const cleanup = effect()
      if (typeof cleanup === 'function') effectCleanups.push(cleanup as () => void)
    },
  })
  if (dock === undefined) throw new Error('minimax-generate did not register')
  return {
    harness, requests, slots,
    dock,
    propsFor(slot: DockSlot, overrides: Record<string, unknown> = {}): Record<string, unknown> {
      return {
        ...slot.options.inject?.('session-1'),
        t: (key: string) => 'T:' + key,
        useProjection: () => ({ next: { provider: 'minimaxcode', model: 'MiniMax-M4' } }),
        ...overrides,
      }
    },
    props(): Record<string, unknown> {
      return this.propsFor(dock!)
    },
    setStatus(next: Record<string, unknown>): void { currentStatus = next },
    dispose(): void {
      harness.unmount()
      for (const cleanup of effectCleanups.reverse()) cleanup()
    },
    actionRequests: (): LoggedRequest[] => requests.filter(entry => entry.url.startsWith(ACTION_PATH)),
  }
}

type HostNode = { type: unknown; props: Record<string, unknown>; children: unknown[] }
const isHostNode = (value: unknown): value is HostNode =>
  typeof value === 'object' && value !== null && 'type' in value && 'props' in value && 'children' in value
function findNode(node: unknown, predicate: (node: HostNode) => boolean): HostNode | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (!isHostNode(node)) return undefined
  if (predicate(node)) return node
  for (const child of node.children) {
    const found = findNode(child, predicate)
    if (found !== undefined) return found
  }
  return undefined
}
const text = (tree: unknown): string => JSON.stringify(tree) ?? 'undefined'
type App = ReturnType<typeof mountClient>

/** Let fetch promises finish and render the resulting state. */
async function settle(app: App, turns = 4): Promise<void> {
  for (let index = 0; index < turns; index += 1) {
    await Promise.resolve()
    await new Promise<void>(resolve => setImmediate(resolve))
    app.harness.flush()
  }
}

const entryOf = (app: App): HostNode | undefined => findNode(app.harness.tree(), node =>
  node.type === 'button' && node.props.title === 'T:generateToChatHint' && typeof node.props.onClick === 'function')
/** The official dock shows its video options only while the video tab is active. */
const activeMode = (app: App): 'image' | 'video' =>
  findNode(app.harness.tree(), node => node.props['data-minimax-dock-video-options'] === true) === undefined ? 'image' : 'video'
const modeButton = (app: App, mode: 'image' | 'video'): HostNode | undefined =>
  findNode(app.harness.tree(), node => node.type === 'button' && node.props['data-minimax-dock-mode'] === mode)
function chooseMode(app: App, mode: 'image' | 'video'): void {
  const button = modeButton(app, mode)
  expect(button, 'the ' + mode + ' tab should be rendered').toBeDefined()
  ;(button!.props.onClick as () => void)()
  app.harness.flush()
}

async function openDock(app: App, prompt?: string): Promise<void> {
  app.harness.render(app.dock.component, app.props())
  await settle(app)
  const entry = entryOf(app)
  expect(entry, 'the generation entry should be visible').toBeDefined()
  ;(entry!.props.onClick as () => void)()
  app.harness.flush()
  if (prompt !== undefined) {
    const input = findNode(app.harness.tree(), node => node.type === 'input' && typeof node.props.onChange === 'function')
    expect(input, 'the open dock should have a prompt field').toBeDefined()
    ;(input!.props.onChange as (event: unknown) => void)({ target: { value: prompt } })
    app.harness.flush()
  }
}


const PREFERENCES_KEY = 'dsh-connect-minimaxcode: display-preferences'
const CONSOLE_ID = 'dsh-connect-minimaxcode:panel'

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  const writes: { key: string; value: string }[] = []
  return {
    values,
    writes,
    getItem: (key: string): string | null => values.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      values.set(key, value)
      writes.push({ key, value })
    },
  }
}

function pendingAnswer() {
  let resolve!: (value: unknown) => void
  const promise = new Promise<unknown>(done => { resolve = done })
  return { promise, resolve }
}

const cachedPreferences = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  showPill: true,
  showGenerateDock: true,
  showPanel: true,
  dockMode: 'image',
  ...overrides,
})

/** Put the page, the balance and the composer entry in the same VM and render tree. */
function renderSurfaces(app: App, surfaces: ('page' | 'pill' | 'dock')[] = ['page', 'pill', 'dock']): void {
  const create = app.harness.react.createElement
  const children: unknown[] = []
  for (const surface of surfaces) {
    if (surface === 'page') {
      const slot = app.slots.find(entry => entry.options.name === 'plugins.bundle.config' && entry.active)
      expect(slot, 'the settings page should be registered').toBeDefined()
      children.push(create(slot!.component, app.propsFor(slot!)))
    } else if (surface === 'pill') {
      const slot = app.slots.find(entry => entry.options.id === 'minimax-credits' && entry.active)
      expect(slot, 'the balance slot should be registered').toBeDefined()
      children.push(create(slot!.component, app.propsFor(slot!)))
    } else {
      children.push(create(app.dock!.component, app.propsFor(app.dock!)))
    }
  }
  app.harness.render(() => create('div', null, ...children), {})
}

const creditsNode = (app: App): HostNode | undefined =>
  findNode(app.harness.tree(), node => node.props['data-minimax-credits'] === true)
const preferenceError = (app: App): HostNode | undefined =>
  findNode(app.harness.tree(), node => node.props['data-minimax-preference-error'] === true)
const consoleRegistrations = (app: App): DockSlot[] =>
  app.slots.filter(slot => slot.options.name === 'main' || slot.options.name === 'sidebar.panellist')

function toggleOf(app: App, marker: 'data-minimax-pill-toggle' | 'data-minimax-dock-toggle' | 'data-minimax-panel-toggle'): HostNode {
  const tree = app.harness.tree()
  const host = marker === 'data-minimax-panel-toggle'
    ? findNode(tree, node => node.type === 'input' && node.props[marker] === true)
    : (() => {
        const block = findNode(tree, node => node.props[marker] === true)
        return block === undefined ? undefined : findNode(block, node => node.type === 'input')
      })()
  expect(host, 'the ' + marker + ' checkbox should be rendered').toBeDefined()
  return host!
}

function flip(node: HostNode, checked: boolean): void {
  ;(node.props.onChange as (event: unknown) => void)({ target: { checked } })
}

describe('display preferences remembered by the browser', () => {
  it('paints the composer from the last confirmed cache before status answers, then accepts the server copy', async () => {
    const statusGate = pendingAnswer()
    const storage = memoryStorage({
      [PREFERENCES_KEY]: JSON.stringify({ ...cachedPreferences({ showPill: false, showPanel: false, dockMode: 'video' }), accessToken: 'must-not-survive-rewrite' }),
    })
    const app = mountClient({
      status: makeStatus({ showPill: true, showGenerateDock: true, showPanel: false, dockMode: 'video' }),
      storage,
      onStatusRead: () => statusGate.promise,
    })
    renderSurfaces(app, ['pill', 'dock'])
    // The first frame uses the confirmed cache, not the hard-coded defaults.
    expect(creditsNode(app)).toBeUndefined()
    expect(entryOf(app), 'the cached visible entry should mount before status').toBeDefined()
    ;(entryOf(app)!.props.onClick as () => void)()
    app.harness.flush()
    expect(activeMode(app)).toBe('video')
    expect(consoleRegistrations(app)).toHaveLength(0)
    expect(storage.writes).toHaveLength(0)

    statusGate.resolve(makeStatus({ showPill: true, showGenerateDock: true, showPanel: false, dockMode: 'video' }))
    await settle(app, 8)
    // The server's copy now owns the page; only changed confirmed values are written.
    expect(creditsNode(app)).toBeDefined()
    expect(activeMode(app)).toBe('video')
    expect(storage.writes).toHaveLength(1)
    const cached = JSON.parse(storage.writes[0]!.value) as Record<string, unknown>
    expect(Object.keys(cached).sort()).toEqual(['dockMode', 'showGenerateDock', 'showPanel', 'showPill'])
    expect(cached).toEqual({ showPill: true, showGenerateDock: true, showPanel: false, dockMode: 'video' })
    expect(storage.writes[0]!.key).toBe(PREFERENCES_KEY)
    app.dispose()
  })

  it('never throws on corrupt or partial cache values and fills each missing value from its default', () => {
    const broken = mountClient({
      status: makeStatus({ showGenerateDock: true }),
      storage: memoryStorage({ [PREFERENCES_KEY]: '{not json' }),
      onStatusRead: () => new Promise(() => {}),
    })
    renderSurfaces(broken, ['pill', 'dock'])
    expect(creditsNode(broken)).toBeDefined()
    expect(entryOf(broken)).toBeUndefined()
    expect(consoleRegistrations(broken).filter(slot => slot.active)).toHaveLength(2)
    broken.dispose()

    const partial = mountClient({
      status: makeStatus({ showGenerateDock: true }),
      storage: memoryStorage({ [PREFERENCES_KEY]: JSON.stringify({ showPill: 'false', showGenerateDock: true, showPanel: 0, dockMode: 'audio' }) }),
      onStatusRead: () => new Promise(() => {}),
    })
    renderSurfaces(partial, ['pill', 'dock'])
    expect(creditsNode(partial)).toBeDefined()
    expect(entryOf(partial), 'a valid generated dock preference should still mount').toBeDefined()
    ;(entryOf(partial)!.props.onClick as () => void)()
    partial.harness.flush()
    expect(activeMode(partial)).toBe('image')
    expect(consoleRegistrations(partial).filter(slot => slot.active)).toHaveLength(2)
    partial.dispose()
  })

  it('hides the balance at once and writes the cache only when the save is accepted', async () => {
    const answer = pendingAnswer()
    const storage = memoryStorage()
    const app = mountClient({
      status: makeStatus({ showGenerateDock: false }),
      storage,
      onAction: () => answer.promise,
    })
    renderSurfaces(app)
    await settle(app, 8)
    expect(storage.writes).toHaveLength(0)
    expect(toggleOf(app, 'data-minimax-pill-toggle').props.checked).toBe(true)
    expect(creditsNode(app)).toBeDefined()

    flip(toggleOf(app, 'data-minimax-pill-toggle'), false)
    app.harness.flush()
    expect(creditsNode(app)).toBeUndefined()
    expect(toggleOf(app, 'data-minimax-pill-toggle').props.checked).toBe(false)
    expect(app.actionRequests()).toHaveLength(1)
    expect(app.actionRequests()[0]!.body).toEqual({ showPill: false })
    expect(storage.writes).toHaveLength(0)

    answer.resolve({ ok: true, showPill: false })
    await settle(app, 8)
    expect(creditsNode(app)).toBeUndefined()
    expect(toggleOf(app, 'data-minimax-pill-toggle').props.checked).toBe(false)
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toEqual({ showPill: false, showGenerateDock: false, showPanel: true, dockMode: 'image' })
    expect(preferenceError(app)).toBeUndefined()
    app.dispose()

    // A fresh page over the same browser storage starts from the saved choice,
    // before that page has received any status of its own.
    const nextPage = pendingAnswer()
    const reloaded = mountClient({ status: makeStatus({ showGenerateDock: false }), storage, onStatusRead: () => nextPage.promise })
    renderSurfaces(reloaded, ['pill'])
    expect(creditsNode(reloaded)).toBeUndefined()
    expect(storage.writes).toHaveLength(1)
    reloaded.dispose()
  })

  it('removes the sidebar console at once, rolls back a refusal, and clears only the note that succeeded', async () => {
    const storage = memoryStorage()
    const selections: (string | null)[] = []
    let activePanel: string | null = CONSOLE_ID
    const layout: LayoutLike = {
      panelInfo: { getSnapshot: () => ({ activePanelId: activePanel }) },
      selectPanel: (id: string | null) => { selections.push(id); activePanel = id },
    }
    let respond: (action: string, payload: Record<string, unknown>) => unknown = () => ({ ok: false, error: 'layout locked' })
    const app = mountClient({
      status: makeStatus({ showGenerateDock: false }),
      storage,
      layout,
      onAction: (action, payload) => respond(action, payload),
    })
    renderSurfaces(app)
    await settle(app, 8)
    expect(storage.writes).toHaveLength(0)
    expect(consoleRegistrations(app).filter(slot => slot.active)).toHaveLength(2)

    flip(toggleOf(app, 'data-minimax-panel-toggle'), false)
    app.harness.flush()
    expect(consoleRegistrations(app).filter(slot => slot.active)).toHaveLength(0)
    expect(selections).toEqual([null])
    expect(toggleOf(app, 'data-minimax-panel-toggle').props.checked).toBe(false)
    expect(storage.writes).toHaveLength(0)

    await settle(app, 8)
    const restored = consoleRegistrations(app)
    expect(restored.filter(slot => slot.active)).toHaveLength(2)
    expect(restored.slice(0, 2).every(slot => !slot.active && slot.disposals === 1)).toBe(true)
    expect(toggleOf(app, 'data-minimax-panel-toggle').props.checked).toBe(true)
    expect(text(preferenceError(app))).toContain('layout locked')
    expect(storage.writes).toHaveLength(0)

    // Saving a different control must not remove the sidebar's error note.
    respond = () => ({ ok: true, showGenerateDock: true })
    flip(toggleOf(app, 'data-minimax-dock-toggle'), true)
    app.harness.flush()
    expect(entryOf(app), 'the optimistically shown entry should mount').toBeDefined()
    expect(text(preferenceError(app))).toContain('layout locked')
    expect(storage.writes).toHaveLength(0)
    await settle(app, 8)
    expect(entryOf(app)).toBeDefined()
    expect(text(preferenceError(app))).toContain('layout locked')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ showGenerateDock: true, showPanel: true })

    // Retrying the sidebar succeeds: its own note clears and the choice is cached.
    respond = () => ({ ok: true, showPanel: false })
    flip(toggleOf(app, 'data-minimax-panel-toggle'), false)
    app.harness.flush()
    expect(consoleRegistrations(app).filter(slot => slot.active)).toHaveLength(0)
    expect(text(preferenceError(app))).toContain('layout locked')
    await settle(app, 8)
    expect(consoleRegistrations(app).filter(slot => slot.active)).toHaveLength(0)
    expect(preferenceError(app)).toBeUndefined()
    expect(storage.writes).toHaveLength(2)
    expect(JSON.parse(storage.writes[1]!.value)).toEqual({ showPill: true, showGenerateDock: true, showPanel: false, dockMode: 'image' })
    app.dispose()
  })

  it('applies rapid mode changes at once, queues their saves, and keeps the newest accepted mode', async () => {
    const storage = memoryStorage({ [PREFERENCES_KEY]: JSON.stringify(cachedPreferences()) })
    const answers = [pendingAnswer(), pendingAnswer()]
    let calls = 0
    const app = mountClient({
      status: makeStatus({ dockMode: 'image', showGenerateDock: true }),
      storage,
      onAction: () => answers[calls++]!.promise,
    })
    await openDock(app)
    expect(activeMode(app)).toBe('image')

    chooseMode(app, 'video')
    app.harness.flush()
    expect(activeMode(app)).toBe('video')
    await settle(app, 1)
    expect(app.actionRequests().map(entry => entry.body)).toEqual([{ mode: 'video' }])

    // A second intent does not wait for the first round trip to move the control.
    chooseMode(app, 'image')
    app.harness.flush()
    expect(activeMode(app)).toBe('image')
    await settle(app, 1)
    expect(app.actionRequests()).toHaveLength(1)
    expect(storage.writes).toHaveLength(0)

    answers[0]!.resolve({ ok: true, dockMode: 'video' })
    await settle(app, 12)
    // The first save is confirmed, but it cannot overwrite the newer intent on screen.
    expect(app.actionRequests().map(entry => entry.body)).toEqual([{ mode: 'video' }, { mode: 'image' }])
    expect(activeMode(app)).toBe('image')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ dockMode: 'video' })

    answers[1]!.resolve({ ok: true, dockMode: 'image' })
    await settle(app, 12)
    expect(activeMode(app)).toBe('image')
    expect(storage.writes).toHaveLength(2)
    expect(JSON.parse(storage.writes[1]!.value)).toEqual({ showPill: true, showGenerateDock: true, showPanel: true, dockMode: 'image' })
    app.dispose()
  })

  it('rolls a failed newest intent back to the last value the server actually confirmed', async () => {
    const storage = memoryStorage({ [PREFERENCES_KEY]: JSON.stringify(cachedPreferences()) })
    const answers = [pendingAnswer(), pendingAnswer()]
    let calls = 0
    const app = mountClient({
      status: makeStatus({ dockMode: 'image', showGenerateDock: true }),
      storage,
      onAction: () => answers[calls++]!.promise,
    })
    await openDock(app)
    chooseMode(app, 'video')
    app.harness.flush()
    chooseMode(app, 'image')
    app.harness.flush()
    await settle(app, 1)
    expect(app.actionRequests()).toHaveLength(1)

    answers[0]!.resolve({ ok: true, dockMode: 'video' })
    await settle(app, 12)
    expect(app.actionRequests()).toHaveLength(2)
    expect(activeMode(app)).toBe('image')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ dockMode: 'video' })

    answers[1]!.resolve({ ok: false, error: 'second refused' })
    await settle(app, 12)
    expect(activeMode(app)).toBe('video')
    expect(text(app.harness.tree())).toContain('second refused')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ dockMode: 'video' })
    app.dispose()
  })

  it('does not let an older failure clear a newer queued intent', async () => {
    const storage = memoryStorage({ [PREFERENCES_KEY]: JSON.stringify(cachedPreferences()) })
    const answers = [pendingAnswer(), pendingAnswer()]
    let calls = 0
    const app = mountClient({
      status: makeStatus({ dockMode: 'image', showGenerateDock: true }),
      storage,
      onAction: () => answers[calls++]!.promise,
    })
    await openDock(app)
    chooseMode(app, 'video')
    app.harness.flush()
    chooseMode(app, 'image')
    app.harness.flush()
    await settle(app, 1)
    expect(app.actionRequests()).toHaveLength(1)

    answers[0]!.resolve({ ok: false, error: 'older refused' })
    await settle(app, 12)
    expect(app.actionRequests().map(entry => entry.body)).toEqual([{ mode: 'video' }, { mode: 'image' }])
    expect(activeMode(app)).toBe('image')
    expect(text(app.harness.tree())).not.toContain('older refused')
    expect(storage.writes).toHaveLength(0)

    answers[1]!.resolve({ ok: true, dockMode: 'image' })
    await settle(app, 12)
    expect(activeMode(app)).toBe('image')
    expect(text(app.harness.tree())).not.toContain('older refused')
    expect(text(app.harness.tree())).not.toContain('T:actionFailed')
    expect(storage.writes).toHaveLength(0)
    app.dispose()
  })

  it('does not let a late status read undo a mode whose save is still in flight', async () => {
    const oldStatus = pendingAnswer()
    const actionGate = pendingAnswer()
    const storage = memoryStorage({ [PREFERENCES_KEY]: JSON.stringify(cachedPreferences()) })
    const app = mountClient({
      status: makeStatus({ dockMode: 'image', showGenerateDock: true }),
      storage,
      onAction: () => actionGate.promise,
      onStatusRead: (call, current) => call === 1 ? oldStatus.promise : current,
    })
    renderSurfaces(app, ['dock'])
    ;(entryOf(app)!.props.onClick as () => void)()
    app.harness.flush()
    expect(activeMode(app)).toBe('image')
    chooseMode(app, 'video')
    app.harness.flush()
    expect(activeMode(app)).toBe('video')
    expect(storage.writes).toHaveLength(0)

    oldStatus.resolve(makeStatus({ dockMode: 'image', showGenerateDock: true }))
    await settle(app, 8)
    expect(activeMode(app)).toBe('video')
    expect(storage.writes).toHaveLength(0)

    actionGate.resolve({ ok: true, dockMode: 'video' })
    await settle(app, 12)
    expect(activeMode(app)).toBe('video')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ dockMode: 'video' })
    app.dispose()
  })

  it('ignores an old poll that arrives after a newer read has already confirmed the new mode', async () => {
    const oldStatus = pendingAnswer()
    const storage = memoryStorage({ [PREFERENCES_KEY]: JSON.stringify(cachedPreferences()) })
    const app = mountClient({
      status: makeStatus({ dockMode: 'image', showGenerateDock: true }),
      storage,
      onAction: async () => ({ ok: true, dockMode: 'video' }),
      onStatusRead: (call, current) => call === 1 ? oldStatus.promise : current,
    })
    renderSurfaces(app, ['dock'])
    ;(entryOf(app)!.props.onClick as () => void)()
    app.harness.flush()
    chooseMode(app, 'video')
    app.harness.flush()
    await settle(app, 12)
    expect(activeMode(app)).toBe('video')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ dockMode: 'video' })

    oldStatus.resolve(makeStatus({ dockMode: 'image', showGenerateDock: true }))
    await settle(app, 8)
    expect(activeMode(app)).toBe('video')
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]!.value)).toMatchObject({ dockMode: 'video' })
    app.dispose()
  })

  it('still saves and updates the interface when the browser refuses local storage', async () => {
    const denied: StorageLike = {
      getItem: () => { throw new Error('storage denied') },
      setItem: () => { throw new Error('storage denied') },
    }
    const app = mountClient({
      status: makeStatus({ showGenerateDock: false }),
      storage: denied,
      onAction: async (_action, payload) => ({ ok: true, ...payload }),
    })
    renderSurfaces(app, ['page', 'pill'])
    await settle(app, 8)
    expect(creditsNode(app)).toBeDefined()
    flip(toggleOf(app, 'data-minimax-pill-toggle'), false)
    app.harness.flush()
    expect(creditsNode(app)).toBeUndefined()
    await settle(app, 8)
    expect(creditsNode(app)).toBeUndefined()
    expect(preferenceError(app)).toBeUndefined()
    expect(app.actionRequests()).toHaveLength(1)
    expect(app.actionRequests()[0]!.body).toEqual({ showPill: false })
    app.dispose()
  })
})
