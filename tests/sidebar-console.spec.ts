/**
 * The optional sidebar console.
 *
 * The console must never hold the rest of the client hostage: older hosts do
 * not offer the layout service, and on those hosts the composer pill and the
 * plugin page still have to mount. When layout exists, the panel entry and its
 * main-slot occupant must share one stable id, and the panel must carry the
 * same controls as the plugin page, including the daily auto check-in switch.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')

interface Slot {
  options: { name?: string; id?: string; key?: string; order?: number; label?: unknown }
  component: (props: unknown) => unknown
}

interface Loaded {
  registrations: { factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
}

function reactHarness() {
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
    useRef: (initial: unknown) => ({ current: initial }),
  }
  return {
    react,
    /** Reset the positional cursor before a render but keep state between renders. */
    draw(component: (props: unknown) => unknown, props: unknown) {
      cursor = 0
      return component(props)
    },
  }
}

const STATUS = {
  credits: { state: 'ok', total: 100, free: 100, purchased: 0 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  preferences: { fallbackEnabled: true, creditFirstForHighCost: false },
  resetCards: { count: 0, cards: [] },
  signin: {
    state: 'ok',
    today: { dayNo: 1, points: 400, status: 1, claimable: true, claimed: false },
    days: [],
    cyclePoints: 4000,
    autoCheckin: false,
  },
}

function loadClient(): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async () => ({ ok: true, json: async () => STATUS, text: async () => '{}' }),
    setInterval: () => 0,
    clearInterval: () => {},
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

function apply(loaded: Loaded, withLayout: boolean, harness = reactHarness()): void {
  const host: Record<string, unknown> = {
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (options: Slot['options'], component: (props: unknown) => unknown) => {
        loaded.slots.push({ options, component })
        return () => {}
      },
    },
    locale: { register: () => {}, bind: () => (key: string) => key },
    effect: (effect: () => unknown) => effect(),
  }
  if (withLayout) {
    host.layout = {
      panelInfo: { getSnapshot: () => ({ activePanelId: null }) },
      selectPanel: () => {},
    }
  }
  loaded.registrations[0]!.factory(() => harness.react).apply(host)
}

interface Element {
  type: unknown
  props: Record<string, unknown>
  children: unknown[]
}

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

function textOf(node: unknown): string {
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('\n')
  if (typeof node !== 'object' || node === null) return ''
  const element = node as { props?: { children?: unknown }; children?: unknown }
  return [textOf(element.props?.children), textOf(element.children)].filter(part => part !== '').join('\n')
}

describe('the optional sidebar console', () => {
  it('does not require the layout service', () => {
    const loaded = loadClient()
    expect(loaded.registrations[0]!.factory(() => reactHarness().react).inject).not.toContain('layout')
  })

  it('keeps the composer and plugin page when layout is absent', () => {
    const loaded = loadClient()
    apply(loaded, false)

    expect(loaded.slots.some(slot => slot.options.name === 'conversation.input.left')).toBe(true)
    expect(loaded.slots.some(slot => slot.options.name === 'plugins.bundle.config')).toBe(true)
    expect(loaded.slots.some(slot => slot.options.name === 'sidebar.panellist')).toBe(false)
    expect(loaded.slots.some(slot => slot.options.name === 'main')).toBe(false)
  })

  it('registers one stable id for the entry and the panel when layout exists', () => {
    const loaded = loadClient()
    apply(loaded, true)

    const entry = loaded.slots.find(slot => slot.options.name === 'sidebar.panellist')
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))
    expect(entry, '侧栏入口未注册').toBeDefined()
    expect(panel, '主面板未注册').toBeDefined()
    expect(String(entry!.options.id)).toBe(String(panel!.options.key))
  })

  it('draws the daily auto check-in switch on the panel', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    apply(loaded, true, harness)
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))!
    // The panel reads its data into React state in an effect. A single draw
    // shows the empty state; a second one after the fetch settles shows the
    // real card. The two draws share the same state slots.
    harness.draw(panel.component, { t: (key: string) => key })
    await new Promise(resolve => setTimeout(resolve, 15))
    const rendered = harness.draw(panel.component, { t: (key: string) => key })
    const text = textOf(rendered)

    expect(text).toContain('signinTitle')
    // The auto check-in switch is a control, not a sentence: it must be an
    // input the person can tick, driven by the status document's flag.
    expect(all(rendered).some(node => node.type === 'input' && node.props['data-minimax-auto-checkin'] !== undefined)).toBe(true)
  })
})
