/**
 * The optional sidebar console.
 *
 * The console must never hold the rest of the client hostage. Two rules
 * carry that:
 *
 * 1. Optional host services are read through the service reader, never as a
 *    property. Cordis throws when a plugin reads a service it never declared
 *    in its `inject` list, and that throw takes the whole client half down —
 *    the credits pill and the plugin page disappear with it (0.12.0).
 * 2. The panel entry and its main-slot occupant share one stable id, and the
 *    panel carries the same controls as the plugin page, including the daily
 *    auto check-in switch.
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
    // The gate reads the host's model directory through this hook. This
    // synchronous stand-in only reads the snapshot; subscription behaviour
    // is covered by pill-provider-gate.spec.ts.
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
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

function loadClient(status: unknown = STATUS): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async () => ({ ok: true, json: async () => status, text: async () => '{}' }),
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

/**
 * A host context that behaves like Cordis.
 *
 * Reading a service the plugin never declared in its `inject` list throws
 * instead of yielding `undefined` — the trap that killed the client half in
 * 0.12.0. The layout service is only reachable through the service reader.
 */
function hostContext(loaded: Loaded, layout?: unknown): Record<string, unknown> {
  const services: Record<string, unknown> = {
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (options: Slot['options'], component: (props: unknown) => unknown) => {
        loaded.slots.push({ options, component })
        return () => {}
      },
    },
    locale: { register: () => {}, bind: () => (key: string) => key },
    effect: (effect: () => unknown) => effect(),
    // Declared in the fiber's `inject` list, but the host may not provide it.
    sessions: undefined,
    // The loose service reader: no inject requirement, no throw.
    get: (name: string) => (name === 'layout' ? layout : undefined),
  }
  return new Proxy(services, {
    get(target, key: string | symbol) {
      if (typeof key === 'symbol' || key in target) return (target as Record<string | symbol, unknown>)[key]
      throw new Error(`cannot get property "${String(key)}" without inject`)
    },
  })
}

function apply(loaded: Loaded, layout?: unknown, harness = reactHarness()): void {
  loaded.registrations[0]!.factory(() => harness.react).apply(hostContext(loaded, layout))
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
  if (Array.isArray(node)) return node.map(textOf).join('\\n')
  if (typeof node !== 'object' || node === null) return ''
  const element = node as { props?: { children?: unknown }; children?: unknown }
  return [textOf(element.props?.children), textOf(element.children)].filter(part => part !== '').join('\\n')
}

describe('the optional sidebar console', () => {
  it('does not require the layout service', () => {
    const loaded = loadClient()
    expect(loaded.registrations[0]!.factory(() => reactHarness().react).inject).not.toContain('layout')
  })

  it('applies on a host whose services are guarded like Cordis', () => {
    const loaded = loadClient()
    // A property read of an undeclared service throws on the real host, so
    // the whole client half would die here if the console read `layout`
    // directly. It must not.
    expect(() => apply(loaded)).not.toThrow()
    expect(loaded.slots.some(slot => slot.options.name === 'conversation.input.left')).toBe(true)
    expect(loaded.slots.some(slot => slot.options.name === 'plugins.bundle.config')).toBe(true)
  })

  it('registers the console without a layout service', () => {
    const loaded = loadClient()
    apply(loaded)

    expect(loaded.slots.some(slot => slot.options.name === 'sidebar.panellist')).toBe(true)
    expect(loaded.slots.some(slot => slot.options.name === 'main')).toBe(true)
  })

  it('registers one stable id for the entry and the panel', () => {
    const loaded = loadClient()
    apply(loaded)

    const entry = loaded.slots.find(slot => slot.options.name === 'sidebar.panellist')
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))
    expect(entry, '侧栏入口未注册').toBeDefined()
    expect(panel, '主面板未注册').toBeDefined()
    expect(String(entry!.options.id)).toBe(String(panel!.options.key))
  })

  it('closes the panel through the layout service when the host offers one', () => {
    const loaded = loadClient()
    const selected: (string | null)[] = []
    apply(loaded, {
      panelInfo: { getSnapshot: () => ({ activePanelId: 'dsh-connect-minimaxcode:panel' }) },
      selectPanel: (id: string | null) => { selected.push(id) },
    })

    const panel = loaded.slots.find(slot => slot.options.name === 'main')!
    const props = panel.options as unknown as { inject?: () => Record<string, unknown> }
    const injected = props.inject?.() as { onClose?: () => void }
    injected.onClose?.()

    expect(selected).toEqual([null])
  })

  it('leaves another panel alone when it closes', () => {
    const loaded = loadClient()
    const selected: (string | null)[] = []
    apply(loaded, {
      panelInfo: { getSnapshot: () => ({ activePanelId: 'other:panel' }) },
      selectPanel: (id: string | null) => { selected.push(id) },
    })

    const panel = loaded.slots.find(slot => slot.options.name === 'main')!
    const props = panel.options as unknown as { inject?: () => Record<string, unknown> }
    const injected = props.inject?.() as { onClose?: () => void }
    injected.onClose?.()

    expect(selected).toEqual([])
  })

  it('draws the daily auto check-in switch on the panel', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    apply(loaded, undefined, harness)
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

  it('draws the daily token usage as a bar chart with the numbers under it', async () => {
    const loaded = loadClient({
      ...STATUS,
      usageProfile: {
        state: 'ok',
        totalDays: 3,
        activeDays: 2,
        dailyUsage: {
          from: '2026-12-01',
          to: '2026-12-03',
          days: [
            { date: '2026-12-01', tokens: 100 },
            { date: '2026-12-03', tokens: 900 },
          ],
        },
      },
    })
    const harness = reactHarness()
    apply(loaded, undefined, harness)
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))!
    harness.draw(panel.component, { t: (key: string) => key })
    await new Promise(resolve => setTimeout(resolve, 15))
    const rendered = harness.draw(panel.component, { t: (key: string) => key })

    // The console has the width for a day a bar, and the bars fill it: a
    // twelve-week heatmap left the right half of the panel empty.
    expect(all(rendered).some(node => node.props['data-minimax-usage-bars'] !== undefined)).toBe(true)
    const bars = all(rendered).filter(node => node.props['data-minimax-usage-bar'] !== undefined)
    expect(bars.length).toBeGreaterThan(0)
    expect(bars.map(node => node.props['data-minimax-usage-bar'])).toContain('2026-12-03')
    // The numbers are written out as well: a bar says how much, the list
    // says exactly how much, and both are wanted.
    expect(all(rendered).some(node => node.props['data-minimax-usage-days'] !== undefined)).toBe(true)
    const days = all(rendered).filter(node => node.props['data-minimax-usage-day'] !== undefined)
    expect(days.map(node => node.props['data-minimax-usage-day'])).toContain('2026-12-03')
  })

  it('draws each day as the three parts its tokens came from', async () => {
    // A bar that says only how much was spent leaves the reader guessing where
    // it went. The bar is therefore stacked with the parts the upstream named:
    // the cached tokens, the fresh ones and the output.
    const loaded = loadClient({
      ...STATUS,
      usageProfile: {
        state: 'ok',
        totalDays: 3,
        activeDays: 2,
        dailyUsage: {
          from: '2026-12-01',
          to: '2026-12-03',
          days: [
            { date: '2026-12-01', tokens: 100, cacheTokens: 60, freshTokens: 30, outputTokens: 10 },
            { date: '2026-12-03', tokens: 900, cacheTokens: 700, freshTokens: 150, outputTokens: 50 },
          ],
        },
      },
    })
    const harness = reactHarness()
    apply(loaded, undefined, harness)
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))!
    harness.draw(panel.component, { t: (key: string) => key })
    await new Promise(resolve => setTimeout(resolve, 15))
    const rendered = harness.draw(panel.component, { t: (key: string) => key })

    const parts = all(rendered).filter(node => node.props['data-minimax-usage-part'] !== undefined)
    const keys = parts.map(node => node.props['data-minimax-usage-part'])
    expect(keys).toContain('cache')
    expect(keys).toContain('fresh')
    expect(keys).toContain('output')
    // The legend names the three parts, so the colours mean something.
    expect(all(rendered).some(node => node.props['data-minimax-usage-legend'] !== undefined)).toBe(true)
  })

  it('leaves a day whole when the upstream named no parts for it', async () => {
    // A day the upstream did not split is drawn as one block: a bar drawn in
    // invented parts would claim a split nobody reported.
    const loaded = loadClient({
      ...STATUS,
      usageProfile: {
        state: 'ok',
        totalDays: 3,
        activeDays: 1,
        dailyUsage: {
          from: '2026-12-01',
          to: '2026-12-03',
          days: [{ date: '2026-12-03', tokens: 900 }],
        },
      },
    })
    const harness = reactHarness()
    apply(loaded, undefined, harness)
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))!
    harness.draw(panel.component, { t: (key: string) => key })
    await new Promise(resolve => setTimeout(resolve, 15))
    const rendered = harness.draw(panel.component, { t: (key: string) => key })

    expect(all(rendered).some(node => node.props['data-minimax-usage-part'] !== undefined)).toBe(false)
  })

  it('gives the reset card its own button line instead of squeezing it', async () => {
    // The console's column is narrow: a button that shares the card's line
    // with its name breaks into three wrapped lines. The button therefore gets
    // a line of its own, right-aligned, and never wraps.
    const loaded = loadClient({
      ...STATUS,
      resetCards: {
        count: 1,
        cards: [{
          id: 'card-1',
          label: 'MP',
          sourceType: 'mcode_signin',
          outBizNo: 'biz-1',
          expiresAtMs: Date.now() + 5 * 86_400_000,
        }],
      },
    })
    const harness = reactHarness()
    apply(loaded, undefined, harness)
    const panel = loaded.slots.find(slot => slot.options.name === 'main' && String(slot.options.key ?? '').includes('minimaxcode'))!
    harness.draw(panel.component, { t: (key: string) => key })
    await new Promise(resolve => setTimeout(resolve, 15))
    const rendered = harness.draw(panel.component, { t: (key: string) => key })

    const card = all(rendered).find(node => node.props['data-minimax-console-reset-card'] !== undefined)
    expect(card, 'the reset card is not on the console').toBeDefined()
    const actions = card!.children.find(child =>
      typeof child === 'object' && child !== null
      && (child as { props?: { style?: { justifyContent?: string } } }).props?.style?.justifyContent === 'flex-end')
    expect(actions, 'the button has no line of its own').toBeDefined()
    const button = all(actions).find(node => node.type === 'button')
    expect(button, 'the card has no button').toBeDefined()
    expect((button!.props.style as { whiteSpace?: string }).whiteSpace).toBe('nowrap')
  })
})
