/**
 * Display preferences across every surface they control.
 *
 * These cases drive the built artifact (lib/client.js) in a VM, with a small
 * deterministic hook runtime that can render a component again on demand and
 * a host stand-in whose slot registrations have real disposers and a readable
 * layout. They cover two edges beyond the single cached pill:
 *
 *  1. First-frame restoration while the status request is still pending:
 *     the cached pill, the composer entry in its remembered dock mode, and
 *     both sidebar console registrations. Once status lands, the settings
 *     switches reflect the same cache.
 *  2. Leaving the settings page's console switch: the hide is optimistic and
 *     removes both registrations (closing only this plugin's active panel); a
 *     refused or failed save puts the confirmed value back, and only a
 *     successful retry leaves the console hidden.
 *
 * No real timers, network, accounts or desktop are involved: fetch is a stub
 * held open by the test, and setInterval/clearInterval only record timers.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')
const CACHE_KEY = 'dsh-connect-minimaxcode.display'
const PANEL_ID = 'dsh-connect-minimaxcode:panel'
const PAGE_SLOT = 'plugins.bundle.config'

/** A signed-in account with a readable balance, so the page draws its controls. */
const STATUS = {
  ok: true,
  state: 'signed-in',
  showPill: true,
  showGenerateDock: false,
  showPanel: true,
  dockMode: 'image',
  credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(settle => { resolve = settle })
  return { promise, resolve }
}

/** A storage that keeps what it is given and records every write. */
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

type Component = (props: any) => unknown

interface HookSlot {
  kind: 'state' | 'ref' | 'effect' | 'sync'
  value?: unknown
  deps?: unknown[]
  cleanup?: unknown
}

interface HookStore {
  slots: HookSlot[]
  cursor: number
}

/**
 * A tiny React stand-in: only createElement, useState, useRef, useEffect and
 * useSyncExternalStore, which is all this client calls. Each component
 * function gets its own hook store, setState writes that store without
 * scheduling anything, and effects run when their deps change. The test
 * decides when to draw a component again.
 */
function createHookRuntime() {
  const stores = new WeakMap<Component, HookStore>()
  let current: HookStore | undefined
  const nextSlot = (): { store: HookStore; index: number } => {
    if (current === undefined) throw new Error('a hook ran outside a render')
    const index = current.cursor++
    return { store: current, index }
  }
  const react = {
    createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: (props ?? {}) as Record<string, unknown>,
      children,
    }),
    useState: (initial: unknown) => {
      const { store, index } = nextSlot()
      let entry = store.slots[index]
      if (entry === undefined) {
        entry = { kind: 'state', value: typeof initial === 'function' ? (initial as () => unknown)() : initial }
        store.slots[index] = entry
      }
      const slot = entry
      const setState = (next: unknown): void => {
        slot.value = typeof next === 'function' ? (next as (previous: unknown) => unknown)(slot.value) : next
      }
      return [slot.value, setState]
    },
    useRef: (initial: unknown) => {
      const { store, index } = nextSlot()
      let entry = store.slots[index]
      if (entry === undefined) {
        entry = { kind: 'ref', value: { current: initial } }
        store.slots[index] = entry
      }
      return entry.value
    },
    useEffect: (effect: () => unknown, deps?: unknown[]) => {
      const { store, index } = nextSlot()
      const entry = store.slots[index]
      const changed = entry === undefined || deps === undefined || entry.deps === undefined
        || deps.length !== entry.deps.length
        || deps.some((dep, at) => !Object.is(dep, entry.deps![at]))
      if (!changed) return
      if (entry !== undefined && typeof entry.cleanup === 'function') (entry.cleanup as () => void)()
      const slot: HookSlot = entry ?? { kind: 'effect' }
      slot.deps = deps
      store.slots[index] = slot
      slot.cleanup = effect()
    },
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => {
      const { store, index } = nextSlot()
      if (store.slots[index] === undefined) store.slots[index] = { kind: 'sync' }
      return getSnapshot()
    },
  }
  function render(component: Component, props: unknown): unknown {
    let store = stores.get(component)
    if (store === undefined) {
      store = { slots: [], cursor: 0 }
      stores.set(component, store)
    }
    const previous = current
    current = store
    store.cursor = 0
    try {
      return component(props)
    } finally {
      current = previous
    }
  }
  return { react, render }
}

interface SlotOptions {
  name?: string
  id?: string
  key?: string
  order?: number
  label?: unknown
  locale?: string
  inject?: (sessionId?: string) => Record<string, unknown>
}

interface RegisteredSlot {
  options: SlotOptions
  component: Component
  active: boolean
  disposeCalls: number
  dispose: () => void
}

interface TimerRecord {
  id: number
  callback: () => void
  ms: number
  cleared: boolean
}

interface RequestRecord {
  url: string
  method: string
  body?: string
}

interface ActionCall {
  index: number
  action: string
  url: string
  body: Record<string, unknown>
}

interface ActionReply {
  status?: number
  ok?: boolean
  json?: unknown
  raw?: string
  /** Make fetch itself reject, the way a dropped connection does. */
  networkError?: boolean
}

interface LayoutState {
  activePanelId: string | null
  selections: (string | null)[]
  panelInfo: { getSnapshot: () => { activePanelId: string | null } }
  selectPanel: (id: string | null) => void
}

/** The host layout: one active panel, and a log of every selectPanel call. */
function makeLayout(initial: string | null): LayoutState {
  const state: LayoutState = {
    activePanelId: initial,
    selections: [],
    panelInfo: { getSnapshot: () => ({ activePanelId: state.activePanelId }) },
    selectPanel(id: string | null) {
      state.selections.push(id)
      state.activePanelId = id
    },
  }
  return state
}

interface LoadOptions {
  storage?: unknown
  layout?: LayoutState
  models?: unknown
  status?: Record<string, unknown>
  /** One answer per status read; may return a promise the test settles. */
  statusAt?: (index: number) => unknown
  /** One answer per action POST; may return a promise the test settles. */
  actionAt?: (call: ActionCall) => ActionReply | Promise<ActionReply>
}

interface Loaded {
  registrations: { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: RegisteredSlot[]
  requests: RequestRecord[]
  effects: { label: string | undefined; cleanup: () => void }[]
  timers: TimerRecord[]
  locale: Record<string, unknown> | undefined
  render(component: Component, props: unknown): unknown
  apply(): void
  /** Registrations for a slot name that are currently active. */
  active(name: string): RegisteredSlot[]
  /** Fire every live interval callback once. */
  tick(): void
}

/** Load the built artifact the way the host loader does. */
function loadClient(options: LoadOptions = {}): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const runtime = createHookRuntime()
  let statusReads = 0
  let actionCalls = 0
  const loaded: Loaded = {
    registrations: [],
    slots: [],
    requests: [],
    effects: [],
    timers: [],
    locale: undefined,
    render: runtime.render,
    apply(): void {
      loaded.registrations[0]!.factory(() => runtime.react).apply(context)
    },
    active(name: string): RegisteredSlot[] {
      return loaded.slots.filter(slot => slot.active && slot.options.name === name)
    },
    tick(): void {
      for (const timer of loaded.timers) if (!timer.cleared) timer.callback()
    },
  }
  let nextTimerId = 1
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const target = String(url)
      loaded.requests.push({ url: target, method: init?.method ?? 'GET', body: init?.body })
      if (target.includes('/action')) {
        const query = new URL(target, 'http://host.invalid').searchParams.get('action') ?? ''
        const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>
        const call: ActionCall = { index: actionCalls++, action: query, url: target, body }
        const reply = options.actionAt !== undefined ? await options.actionAt(call) : { json: { ok: true } }
        if (reply.networkError === true) throw new TypeError('network down')
        const status = reply.status ?? 200
        const ok = reply.ok ?? (status >= 200 && status < 300)
        const text = reply.raw ?? JSON.stringify(reply.json ?? { ok: true })
        return { ok, status, text: async () => text }
      }
      if (target.includes('/status')) {
        const answer = options.statusAt !== undefined
          ? await options.statusAt(statusReads++)
          : options.status ?? STATUS
        const body = JSON.stringify(answer)
        return {
          ok: true,
          status: 200,
          json: async () => JSON.parse(body) as unknown,
          text: async () => body,
        }
      }
      // The capability report is a courtesy and answers nothing.
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' }
    },
    setInterval: (callback: () => void, ms: number) => {
      const id = nextTimerId++
      loaded.timers.push({ id, callback, ms, cleared: false })
      return id
    },
    clearInterval: (id: number) => {
      const timer = loaded.timers.find(entry => entry.id === id)
      if (timer !== undefined) timer.cleared = true
    },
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

  const context = {
    get: (name: string, _loose?: boolean) => (name === 'layout' ? options.layout : name === 'modelDirectories' ? options.models : undefined),
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (slotOptions: SlotOptions, component: Component) => {
        const record: RegisteredSlot = {
          options: slotOptions,
          component,
          active: true,
          disposeCalls: 0,
          dispose: () => {},
        }
        record.dispose = () => {
          record.disposeCalls++
          record.active = false
        }
        loaded.slots.push(record)
        return record.dispose
      },
    },
    locale: {
      register: (_namespace: string, messages?: Record<string, unknown>) => {
        loaded.locale = messages
        return () => {}
      },
      bind: () => (key: string) => key,
    },
    effect: (callback: () => unknown, label?: string) => {
      const cleanup = callback()
      if (typeof cleanup !== 'function') throw new Error('an effect must return a cleanup function')
      loaded.effects.push({ label, cleanup: cleanup as () => void })
      return cleanup
    },
  }
  return loaded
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
    if (typeof value === 'string' || typeof value === 'number') { parts.push(String(value)); return }
    if (Array.isArray(value)) { value.forEach(walk); return }
    if (typeof value !== 'object' || value === null) return
    const element = value as { props?: { children?: unknown }; children?: unknown }
    walk(element.props?.children)
    walk(element.children)
  }
  walk(node)
  return parts.join(' ')
}

/** The first element carrying a given prop, such as a data marker. */
function findWith(node: unknown, prop: string): Element | undefined {
  return all(node).find(entry => entry.props[prop] !== undefined)
}

/** The single switch inside the block the page draws it in. */
function switchIn(rendered: unknown, block: string): Element {
  const found = findWith(rendered, block)
  expect(found, `the block ${block} was not drawn`).toBeDefined()
  const boxes = all(found!).filter(entry => entry.props.type === 'checkbox')
  expect(boxes.length, `the block ${block} holds one switch`).toBe(1)
  return boxes[0]!
}

/** Press a switch the way a person does. */
function press(box: Element, checked: boolean): void {
  const onChange = box.props.onChange as (event: { target: { checked: boolean } }) => void
  expect(typeof onChange, 'the switch has no onChange handler').toBe('function')
  onChange({ target: { checked } })
}

/** A locale stub that keeps the key and appends any interpolation values. */
const translate = (key: string, params?: Record<string, unknown>): string => {
  if (params === undefined) return key
  return `${key}(${Object.entries(params).map(([name, value]) => `${name}=${String(value)}`).join(';')})`
}

/** Drain the microtask queue; the stub fetch and the deferred replies need it. */
async function flush(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve))
}

function slotById(loaded: Loaded, id: string): RegisteredSlot {
  const slot = loaded.slots.find(entry => entry.options.id === id)
  expect(slot, `the slot ${id} was not registered`).toBeDefined()
  return slot!
}

function pageOf(loaded: Loaded): RegisteredSlot {
  const slot = loaded.slots.find(entry => entry.options.name === PAGE_SLOT)
  expect(slot, 'the settings page was not registered').toBeDefined()
  return slot!
}

/** Draw the settings page, let its subscription deliver the status, draw again. */
async function drawPage(loaded: Loaded): Promise<unknown> {
  const page = pageOf(loaded)
  const props = { t: translate }
  loaded.render(page.component, props)
  await flush()
  return loaded.render(page.component, props)
}

/** Draw the already-mounted settings page once more. */
function redrawPage(loaded: Loaded): unknown {
  return loaded.render(pageOf(loaded).component, { t: translate })
}

function actionRequests(loaded: Loaded): RequestRecord[] {
  return loaded.requests.filter(request => request.url.includes('/action'))
}

function statusRequests(loaded: Loaded): RequestRecord[] {
  return loaded.requests.filter(request => request.url.includes('/status'))
}

const PILL_PROPS = {
  t: translate,
  sessionId: 's1',
  useProjection: () => ({ next: { provider: 'minimaxcode' } }),
}

const DOCK_PROPS = {
  t: translate,
  sessionId: 's1',
  useProjection: () => ({ next: { provider: 'minimaxcode' } }),
}

describe('the display cache on the first frame', () => {
  it('restores the pill, the remembered video dock and the hidden console while status is pending', async () => {
    const cached = { showPill: false, showGenerateDock: true, showPanel: false, dockMode: 'video' }
    const storage = memoryStorage({ [CACHE_KEY]: JSON.stringify(cached) })
    const status = deferred<Record<string, unknown>>()
    let statusSettled = false
    const layout = makeLayout(null)
    const loaded = loadClient({
      storage,
      layout,
      statusAt: async () => {
        const answer = await status.promise
        statusSettled = true
        return answer
      },
    })
    loaded.apply()
    expect(statusRequests(loaded), 'the console subscription did not start the status read').toHaveLength(1)
    expect(statusSettled, 'the status answer is supposed to be pending').toBe(false)

    // The sidebar console was never brought up: the cache says it is off.
    for (const name of ['main', 'sidebar.panellist'] as const) {
      expect(loaded.active(name), `${name} is active while cached showPanel is false`).toHaveLength(0)
    }
    expect(layout.selections, 'the layout was touched while the console stayed hidden').toEqual([])

    // Control: the same pending status and provider, with only showPill flipped,
    // does draw the pill. So the null below is the cached choice, not the gate.
    const control = loadClient({
      storage: memoryStorage({ [CACHE_KEY]: JSON.stringify({ ...cached, showPill: true }) }),
      statusAt: () => status.promise,
    })
    control.apply()
    const controlPill = control.render(slotById(control, 'minimax-credits').component, PILL_PROPS)
    expect(controlPill, 'the provider gate rejected the control pill').not.toBeNull()

    expect(
      loaded.render(slotById(loaded, 'minimax-credits').component, PILL_PROPS),
      'the cached showPill:false did not hide the pill on the first frame',
    ).toBeNull()

    // The composer entry is drawn from the cache before any status exists.
    const gate = slotById(loaded, 'minimax-generate').component
    const entry = loaded.render(gate, DOCK_PROPS)
    expect(entry, 'the cached showGenerateDock:true did not draw the entry on the first frame').not.toBeNull()
    expect(typeof (entry as Element).type, 'the gate did not yield the dock component').toBe('function')
    const dock = (entry as Element).type as Component
    const closed = loaded.render(dock, (entry as Element).props)
    const openButton = all(closed).find(item => item.type === 'button' && typeof item.props.onClick === 'function')
    expect(openButton, 'the collapsed dock entry button was not drawn').toBeDefined()
    ;(openButton!.props.onClick as () => void)()
    const open = loaded.render(dock, (entry as Element).props)
    expect(findWith(open, 'data-minimax-generate-dock'), 'the dock entry did not expand').toBeDefined()
    expect(
      findWith(open, 'data-minimax-dock-video-options'),
      'the cached dockMode:video was not restored on the first frame',
    ).toBeDefined()
    expect(textOf(open), 'the dock did not draw the video hint').toContain('generateDockVideoHint')
    expect(textOf(open), 'the dock drew the picture hint in video mode').not.toContain('generateToChatHint')

    // The host answers with exactly what the cache already said.
    status.resolve({ ...STATUS, ...cached })
    await flush()
    expect(statusSettled, 'the held status answer did not land').toBe(true)
    expect(statusRequests(loaded), 'a surface re-read the status on its own').toHaveLength(1)

    expect(
      loaded.render(slotById(loaded, 'minimax-credits').component, PILL_PROPS),
      'the pill came back although the host agreed it is hidden',
    ).toBeNull()
    const entryAfter = loaded.render(gate, DOCK_PROPS)
    expect(entryAfter, 'the dock disappeared after the matching status arrived').not.toBeNull()
    const dockAfter = (entryAfter as Element).type as Component
    const openAfter = loaded.render(dockAfter, (entryAfter as Element).props)
    expect(findWith(openAfter, 'data-minimax-dock-video-options'), 'the dock left video mode after the matching status').toBeDefined()
    expect(textOf(openAfter)).toContain('generateDockVideoHint')
    for (const name of ['main', 'sidebar.panellist'] as const) {
      expect(loaded.active(name), `${name} mounted although the host also said showPanel is false`).toHaveLength(0)
    }
    expect(layout.selections, 'the layout changed after the matching status').toEqual([])

    // The settings page now has its balance card, hence its switches. They
    // read the same cached values, not defaults or a stale host copy.
    const page = await drawPage(loaded)
    expect(switchIn(page, 'data-minimax-pill-toggle').props.checked, 'the page did not show the cached pill choice').toBe(false)
    expect(switchIn(page, 'data-minimax-dock-toggle').props.checked, 'the page did not show the cached dock choice').toBe(true)
    expect(switchIn(page, 'data-minimax-panel-toggle').props.checked, 'the page did not show the cached panel choice').toBe(false)
    expect(findWith(page, 'data-minimax-display-note'), 'the page reported a save failure for an agreed value').toBeUndefined()

    // Another poll brings the same values again: still no duplicate console.
    loaded.tick()
    await flush()
    expect(statusRequests(loaded), 'the poll tick did not read the status').toHaveLength(2)
    for (const name of ['main', 'sidebar.panellist'] as const) {
      expect(loaded.active(name), `${name} was mounted by a repeated identical status`).toHaveLength(0)
    }
    expect(layout.selections, 'the layout changed on a repeated identical status').toEqual([])
    expect(loaded.render(slotById(loaded, 'minimax-credits').component, PILL_PROPS), 'the pill returned on a repeated identical status').toBeNull()
    const stillHidden = JSON.parse(storage.getItem(CACHE_KEY) ?? '{}') as Record<string, unknown>
    expect(stillHidden).toEqual(cached)
  })

  it('mounts one console from a cached showPanel:true while status is pending and never duplicates it', async () => {
    const status = deferred<Record<string, unknown>>()
    let settled = false
    const layout = makeLayout(null)
    const loaded = loadClient({
      storage: memoryStorage({ [CACHE_KEY]: JSON.stringify({ showPanel: true }) }),
      layout,
      statusAt: async () => {
        const answer = await status.promise
        settled = true
        return answer
      },
    })
    loaded.apply()
    expect(settled, 'the status answer is supposed to be pending').toBe(false)
    for (const [name, identity] of [['main', 'key'], ['sidebar.panellist', 'id']] as const) {
      const mounted = loaded.active(name)
      expect(mounted, `${name} was not mounted from the cached showPanel:true on the first frame`).toHaveLength(1)
      expect(mounted[0]!.options[identity], `${name} does not carry the shared panel id`).toBe(PANEL_ID)
    }
    expect(layout.selections, 'mounting the console selected or closed a panel').toEqual([])

    status.resolve({ ...STATUS, showPanel: true })
    await flush()
    expect(settled).toBe(true)
    for (const [name, identity] of [['main', 'key'], ['sidebar.panellist', 'id']] as const) {
      expect(loaded.active(name), `${name} duplicated after the matching status`).toHaveLength(1)
      expect(loaded.active(name)[0]!.options[identity]).toBe(PANEL_ID)
      expect(loaded.slots.filter(slot => slot.options.name === name), `${name} registered more than once`).toHaveLength(1)
    }
    expect(layout.selections).toEqual([])

    loaded.tick()
    await flush()
    expect(statusRequests(loaded)).toHaveLength(2)
    for (const name of ['main', 'sidebar.panellist'] as const) {
      expect(loaded.active(name), `${name} duplicated on a repeated identical status`).toHaveLength(1)
      expect(loaded.slots.filter(slot => slot.options.name === name)).toHaveLength(1)
    }
    expect(layout.selections).toEqual([])
  })
})

describe('leaving the console from the settings switch', () => {
  it('hides both registrations at once and closes its own active panel before the save answers', async () => {
    const storage = memoryStorage()
    let serverShowPanel = true
    const reply = deferred<ActionReply>()
    const layout = makeLayout(PANEL_ID)
    const loaded = loadClient({
      storage,
      layout,
      statusAt: () => ({ ...STATUS, showPanel: serverShowPanel }),
      actionAt: async call => {
        const answer = await reply.promise
        if (call.action === 'panelVisible' && (answer.json as { ok?: unknown } | undefined)?.ok === true) {
          serverShowPanel = call.body.showPanel === true
        }
        return answer
      },
    })
    loaded.apply()
    await flush()
    expect(loaded.active('main')).toHaveLength(1)
    expect(loaded.active('sidebar.panellist')).toHaveLength(1)
    expect(layout.activePanelId).toBe(PANEL_ID)

    const page = await drawPage(loaded)
    const toggle = switchIn(page, 'data-minimax-panel-toggle')
    expect(toggle.props.checked, 'the console switch does not mirror the confirmed showPanel:true').toBe(true)
    const main = loaded.active('main')[0]!
    const entry = loaded.active('sidebar.panellist')[0]!

    press(toggle, false)

    // Synchronously, before the POST has even been looked at: the optimistic
    // choice is already what the page, the layout and the slots see.
    expect(layout.selections, 'closing the console did not hand its own active panel back').toEqual([null])
    expect(layout.activePanelId).toBeNull()
    for (const [name, record] of [['main', main], ['sidebar.panellist', entry]] as const) {
      expect(record.active, `${name} stayed active after the switch was turned off`).toBe(false)
      expect(record.disposeCalls, `${name} was not disposed exactly once`).toBe(1)
      expect(loaded.active(name), `${name} is still listed as active`).toHaveLength(0)
    }

    const optimistic = redrawPage(loaded)
    expect(switchIn(optimistic, 'data-minimax-panel-toggle').props.checked, 'the switch did not move at once').toBe(false)
    expect(findWith(optimistic, 'data-minimax-display-note'), 'a failure was reported before the save answered').toBeUndefined()

    await flush()
    const calls = actionRequests(loaded)
    expect(calls, 'the hide was not sent as one action').toHaveLength(1)
    expect(calls[0]!.method).toBe('POST')
    expect(calls[0]!.url).toContain('action=panelVisible')
    expect(JSON.parse(calls[0]!.body ?? '{}')).toEqual({ showPanel: false })
    // Still no answer: the optimistic state holds while the request is open.
    expect(loaded.active('main')).toHaveLength(0)
    expect(loaded.active('sidebar.panellist')).toHaveLength(0)
    expect(layout.selections).toEqual([null])

    reply.resolve({ status: 200, json: { ok: true } })
    await flush()
    expect(serverShowPanel, 'the successful hide did not reach the fake host').toBe(false)
    expect(loaded.active('main'), 'main came back after a successful hide').toHaveLength(0)
    expect(loaded.active('sidebar.panellist'), 'the rail entry came back after a successful hide').toHaveLength(0)
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
    expect(loaded.slots.filter(slot => slot.options.name === 'main')).toHaveLength(1)
    expect(layout.selections, 'a confirmed hide touched the layout again').toEqual([null])
    const settled = redrawPage(loaded)
    expect(switchIn(settled, 'data-minimax-panel-toggle').props.checked).toBe(false)
    expect(findWith(settled, 'data-minimax-display-note')).toBeUndefined()
    expect((JSON.parse(storage.writes[storage.writes.length - 1]!.value) as Record<string, unknown>).showPanel).toBe(false)
  })

  it('leaves another active panel alone when the console is hidden from the switch', async () => {
    let serverShowPanel = true
    const layout = makeLayout('another-connector:panel')
    const loaded = loadClient({
      layout,
      statusAt: () => ({ ...STATUS, showPanel: serverShowPanel }),
      actionAt: async call => {
        if (call.action === 'panelVisible') serverShowPanel = call.body.showPanel === true
        return { status: 200, json: { ok: true } }
      },
    })
    loaded.apply()
    await flush()
    expect(loaded.active('main')).toHaveLength(1)
    const main = loaded.active('main')[0]!
    const entry = loaded.active('sidebar.panellist')[0]!

    const page = await drawPage(loaded)
    press(switchIn(page, 'data-minimax-panel-toggle'), false)
    expect(layout.selections, 'hiding this console closed another connector\'s panel').toEqual([])
    expect(layout.activePanelId, 'the other panel is no longer active').toBe('another-connector:panel')
    expect(main.active).toBe(false)
    expect(entry.active).toBe(false)

    await flush()
    expect(serverShowPanel).toBe(false)
    expect(loaded.active('main')).toHaveLength(0)
    expect(loaded.active('sidebar.panellist')).toHaveLength(0)
    expect(layout.selections, 'the other panel was selected or closed during a confirmed hide').toEqual([])
    expect(layout.activePanelId).toBe('another-connector:panel')
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
  })

  type FailureMode = 'host refusal' | 'network failure'

  async function rollBackAndRetry(mode: FailureMode): Promise<void> {
    const storage = memoryStorage()
    let serverShowPanel = true
    const replies: ReturnType<typeof deferred<ActionReply>>[] = []
    const sent: ActionCall[] = []
    const layout = makeLayout(PANEL_ID)
    const loaded = loadClient({
      storage,
      layout,
      statusAt: () => ({ ...STATUS, showPanel: serverShowPanel }),
      actionAt: async call => {
        sent.push(call)
        const reply = deferred<ActionReply>()
        replies.push(reply)
        const answer = await reply.promise
        if (call.action === 'panelVisible' && (answer.json as { ok?: unknown } | undefined)?.ok === true) {
          serverShowPanel = call.body.showPanel === true
        }
        return answer
      },
    })
    loaded.apply()
    await flush()
    expect(loaded.active('main')).toHaveLength(1)
    expect(loaded.active('sidebar.panellist')).toHaveLength(1)
    expect(layout.activePanelId).toBe(PANEL_ID)

    const page = await drawPage(loaded)
    const firstToggle = switchIn(page, 'data-minimax-panel-toggle')
    expect(firstToggle.props.checked).toBe(true)
    const oldMain = loaded.active('main')[0]!
    const oldEntry = loaded.active('sidebar.panellist')[0]!

    press(firstToggle, false)
    // The optimistic hide happens at once.
    expect(layout.selections, 'the first hide did not close this plugin\'s active panel').toEqual([null])
    expect(layout.activePanelId).toBeNull()
    expect(oldMain.active).toBe(false)
    expect(oldEntry.active).toBe(false)
    expect(oldMain.disposeCalls).toBe(1)
    expect(oldEntry.disposeCalls).toBe(1)
    expect(loaded.active('main')).toHaveLength(0)
    expect(loaded.active('sidebar.panellist')).toHaveLength(0)
    const optimistic = redrawPage(loaded)
    expect(switchIn(optimistic, 'data-minimax-panel-toggle').props.checked).toBe(false)
    expect(findWith(optimistic, 'data-minimax-display-note'), 'a failure note appeared before the save answered').toBeUndefined()

    await flush()
    expect(sent, 'the first hide was not sent').toHaveLength(1)
    expect(sent[0]!.action).toBe('panelVisible')
    expect(sent[0]!.url).toContain('action=panelVisible')
    expect(sent[0]!.body).toEqual({ showPanel: false })
    expect(actionRequests(loaded)[0]!.method).toBe('POST')
    // The request is still open: the console stays optimistically hidden.
    expect(loaded.active('main')).toHaveLength(0)
    expect(loaded.active('sidebar.panellist')).toHaveLength(0)

    replies[0]!.resolve(mode === 'host refusal'
      ? { status: 200, json: { ok: false, error: 'the host said no' } }
      : { networkError: true })
    await flush()
    expect(serverShowPanel, 'a failed hide must not change the fake host\'s confirmed value').toBe(true)
    expect(replies).toHaveLength(1)

    // Rollback: confirmed true comes back on both registrations.
    const restoredMain = loaded.active('main')
    const restoredEntry = loaded.active('sidebar.panellist')
    expect(restoredMain, `main was not registered again after ${mode}`).toHaveLength(1)
    expect(restoredEntry, `the rail entry was not registered again after ${mode}`).toHaveLength(1)
    expect(restoredMain[0], 'the disposed main registration was revived instead of a fresh one').not.toBe(oldMain)
    expect(restoredEntry[0], 'the disposed rail registration was revived instead of a fresh one').not.toBe(oldEntry)
    expect(restoredMain[0]!.options.key).toBe(PANEL_ID)
    expect(restoredEntry[0]!.options.id).toBe(PANEL_ID)
    expect(restoredMain[0]!.active).toBe(true)
    expect(restoredEntry[0]!.active).toBe(true)
    expect(restoredMain[0]!.disposeCalls).toBe(0)
    expect(restoredEntry[0]!.disposeCalls).toBe(0)
    expect(oldMain.disposeCalls, 'the first main registration was disposed more than once').toBe(1)
    expect(oldEntry.disposeCalls, 'the first rail registration was disposed more than once').toBe(1)
    expect(loaded.slots.filter(slot => slot.options.name === 'main')).toHaveLength(2)
    expect(loaded.slots.filter(slot => slot.options.name === 'sidebar.panellist')).toHaveLength(2)
    expect(layout.activePanelId, 'rolling back re-opened a panel by itself').toBeNull()
    expect(layout.selections.every(id => id === null), 'rolling back selected another panel').toBe(true)

    const rolled = redrawPage(loaded)
    const rolledToggle = switchIn(rolled, 'data-minimax-panel-toggle')
    expect(rolledToggle.props.checked, `the switch stayed off after ${mode}`).toBe(true)
    const note = findWith(rolled, 'data-minimax-display-note')
    expect(note, `no save failure was shown after ${mode}`).toBeDefined()
    expect(textOf(note), `the failure note does not name the save failure after ${mode}`).toContain('displaySaveFailed')
    expect(textOf(note), `the failure note lost the host reason after ${mode}`).toContain(mode === 'host refusal' ? 'the host said no' : 'actionNetwork')
    expect(
      (JSON.parse(storage.writes[storage.writes.length - 1]!.value) as Record<string, unknown>).showPanel,
      `the cache was not rolled back to true after ${mode}`,
    ).toBe(true)

    // Retry: the same switch goes off again; the failure note clears at once.
    press(rolledToggle, false)
    expect(loaded.active('main'), 'the restored main was not disposed by the retry').toHaveLength(0)
    expect(loaded.active('sidebar.panellist'), 'the restored rail entry was not disposed by the retry').toHaveLength(0)
    expect(restoredMain[0]!.active).toBe(false)
    expect(restoredEntry[0]!.active).toBe(false)
    expect(restoredMain[0]!.disposeCalls).toBe(1)
    expect(restoredEntry[0]!.disposeCalls).toBe(1)
    expect(layout.activePanelId).toBeNull()
    const retrying = redrawPage(loaded)
    expect(switchIn(retrying, 'data-minimax-panel-toggle').props.checked, 'the retry switch did not move at once').toBe(false)
    expect(findWith(retrying, 'data-minimax-display-note'), 'the old failure note survived the retry press').toBeUndefined()

    await flush()
    expect(replies, 'the retry was sent before the first answer').toHaveLength(2)
    expect(sent[1]!.action).toBe('panelVisible')
    expect(sent[1]!.body).toEqual({ showPanel: false })
    expect(actionRequests(loaded)).toHaveLength(2)
    // Still waiting for the retry's answer: the host has not confirmed yet.
    expect(serverShowPanel).toBe(true)
    expect(loaded.active('main')).toHaveLength(0)
    expect(
      (JSON.parse(storage.writes[storage.writes.length - 1]!.value) as Record<string, unknown>).showPanel,
      'the retry did not write its optimistic false to the cache',
    ).toBe(false)

    replies[1]!.resolve({ status: 200, json: { ok: true } })
    await flush()
    expect(serverShowPanel, 'the successful retry did not reach the fake host').toBe(false)
    expect(loaded.active('main'), 'main came back after the successful retry').toHaveLength(0)
    expect(loaded.active('sidebar.panellist'), 'the rail entry came back after the successful retry').toHaveLength(0)
    expect(loaded.slots.filter(slot => slot.options.name === 'main'), 'a third main registration was made').toHaveLength(2)
    expect(loaded.slots.filter(slot => slot.options.name === 'sidebar.panellist'), 'a third rail registration was made').toHaveLength(2)
    expect(oldMain.disposeCalls).toBe(1)
    expect(oldEntry.disposeCalls).toBe(1)
    expect(restoredMain[0]!.disposeCalls).toBe(1)
    expect(restoredEntry[0]!.disposeCalls).toBe(1)
    expect(layout.activePanelId).toBeNull()
    expect(layout.selections.every(id => id === null), 'the confirmed retry selected another panel').toBe(true)

    const finalView = redrawPage(loaded)
    expect(switchIn(finalView, 'data-minimax-panel-toggle').props.checked, 'the switch came back after the successful retry').toBe(false)
    expect(findWith(finalView, 'data-minimax-display-note'), 'a failure was reported for the successful retry').toBeUndefined()
    expect(
      (JSON.parse(storage.writes[storage.writes.length - 1]!.value) as Record<string, unknown>).showPanel,
      'the cache lost the confirmed false after the successful retry',
    ).toBe(false)
  }

  it('rolls back the optimistic hide when the host refuses it, then hides on a successful retry', async () => {
    await rollBackAndRetry('host refusal')
  })

  it('rolls back the optimistic hide when the network fails, then hides on a successful retry', async () => {
    await rollBackAndRetry('network failure')
  })
})
