/**
 * A status read that lands out of order.
 *
 * Reads overlap: the poll does not wait for the read before it, and a
 * finished action asks for a fresh status as well. An older read that lands
 * after a newer one describes a state the host has already moved on from, so
 * it must not put an older answer back — neither in the drawn switch nor in
 * the cache.
 *
 * These cases drive the built artifact the way the host loads it — the real
 * `lib/client.js` in a sandbox with a stubbed fetch and a stand-in React.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')

/** The one key the display choices are cached under. */
const CACHE_KEY = 'dsh-connect-minimaxcode.display'

/** The status the host answers with. */
function status(showPill: boolean): unknown {
  return {
    ok: true,
    state: 'signed-in',
    showPill,
    credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
    rateLimit: { state: 'unavailable', reason: 'no-subscription' },
    plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
  }
}

/** A promise the case settles when it is ready. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let settle: () => void = () => {}
  const promise = new Promise<void>(resolve => { settle = resolve })
  return { promise, resolve: settle }
}

/** A storage that keeps what it is given. */
function memoryStorage() {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem(key: string): string | null {
      const value = entries.get(key)
      return value === undefined ? null : value
    },
    setItem(key: string, value: string): void {
      entries.set(key, value)
    },
    removeItem(key: string): void {
      entries.delete(key)
    },
  }
}

interface Slot {
  options: { name?: string; id?: string }
  component: (props: unknown) => unknown
}

interface Loaded {
  slots: Slot[]
  /** The reads that were asked for, in the order they were asked. */
  reads: { answer: unknown; release: () => void }[]
  /** The plugin's own poll callback, the one the host's ticker drives. */
  poll?: () => void
  /** The client registration the host loads. */
  registrations: { factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  /** The storage this browser offers. */
  storage: ReturnType<typeof memoryStorage>
}

/** Load the built artifact the way the host's loader does. */
function loadClient(): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const storage = memoryStorage()
  const loaded: Loaded = { slots: [], reads: [], registrations: [], storage }
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string) => {
      const target = String(url)
      if (target.includes('/status')) {
        const gate = deferred()
        const read = { answer: undefined as unknown, release: gate.resolve }
        loaded.reads.push(read)
        await gate.promise
        const body = JSON.stringify(read.answer)
        return { ok: true, status: 200, json: async () => JSON.parse(body) as unknown, text: async () => body }
      }
      // Anything else — the action route, the capability report — answers
      // nothing this case looks at.
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' }
    },
    setInterval: (callback: () => void) => { loaded.poll = callback; return 0 },
    clearInterval: () => {},
    localStorage: storage,
    File: globalThis.File,
    atob: (value: string) => globalThis.atob(value),
    Uint8Array,
  }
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
      register: () => {},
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
  const element = node as { type?: unknown; props?: unknown; children?: unknown }
  if (element.props !== undefined) {
    found.push({ type: element.type, props: element.props as Record<string, unknown>, children: (element.children ?? []) as unknown[] })
  }
  all(element.children, found)
  return found
}

/** The switch inside the block the page draws it in. */
function switchIn(rendered: unknown, block: string): Element {
  const found = all(rendered).find(entry => entry.props[block] !== undefined)
  expect(found, `the block ${block} was not drawn`).toBeDefined()
  const boxes = all(found!).filter(entry => entry.props.type === 'checkbox')
  expect(boxes.length, `the block ${block} holds one switch`).toBe(1)
  return boxes[0]!
}

/** Let the pending promises settle. */
async function settle(ms = 20): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms))
}

interface Harness {
  react: Record<string, unknown>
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
    useEffect: (effect: () => unknown) => { void effect() },
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return {
    react,
    render(component: (props: unknown) => unknown, props: unknown) {
      cursor = 0
      return component(props)
    },
  }
}

/** The plugin page among the registered slots. */
function pageOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.name === 'plugins.bundle.config')
  expect(slot, 'the plugin page was not registered').toBeDefined()
  return slot!
}

/** What the cache holds for the display choices. */
function cached(storage: { entries: Map<string, string> }): Record<string, unknown> {
  const raw = storage.entries.get(CACHE_KEY)
  if (raw === undefined) return {}
  return JSON.parse(raw) as Record<string, unknown>
}

describe('a status read that lands out of order', () => {
  it('does not let an older read put an older answer back', async () => {
    const loaded = loadClient()
    const storage = loaded.storage
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const page = pageOf(loaded).component
    const props = { t: (key: string) => key }

    // The first read is asked for by the page and is still on its way.
    harness.render(page, props)
    await settle()
    expect(loaded.reads.length, 'the page asked for a status').toBe(1)

    // The poll asks for a second read while the first one is still out.
    expect(loaded.poll, 'the plugin registered no poll').toBeDefined()
    loaded.poll!()
    await settle()
    expect(loaded.reads.length, 'the poll asked for a second status').toBe(2)

    // The newer read lands first, and it says the balance is not shown.
    loaded.reads[1]!.answer = status(false)
    loaded.reads[1]!.release()
    await settle()
    const newer = harness.render(page, props)
    expect(switchIn(newer, 'data-minimax-pill-toggle').props.checked, 'the newer answer did not take').toBe(false)
    expect(cached(storage).showPill, 'the newer answer did not reach the cache').toBe(false)

    // The older read lands late, and it still says the balance is shown.
    loaded.reads[0]!.answer = status(true)
    loaded.reads[0]!.release()
    await settle()
    const after = harness.render(page, props)
    expect(switchIn(after, 'data-minimax-pill-toggle').props.checked, 'the late answer undid the newer one').toBe(false)
    expect(cached(storage).showPill, 'the late answer reached the cache').toBe(false)
  })

  it('keeps the newest answer when the reads land in order', async () => {
    const loaded = loadClient()
    const storage = loaded.storage
    const harness = reactHarness()
    loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
    const page = pageOf(loaded).component
    const props = { t: (key: string) => key }

    harness.render(page, props)
    await settle()
    loaded.poll!()
    await settle()

    loaded.reads[0]!.answer = status(false)
    loaded.reads[0]!.release()
    await settle()
    loaded.reads[1]!.answer = status(true)
    loaded.reads[1]!.release()
    await settle()

    const after = harness.render(page, props)
    expect(switchIn(after, 'data-minimax-pill-toggle').props.checked, 'the newest answer did not take').toBe(true)
    expect(cached(storage).showPill, 'the newest answer did not reach the cache').toBe(true)
  })
})
