/**
 * The two spending controls on the plugin page.
 *
 * These cases render the real built artifact and drive the controls the way a
 * person does — flip a switch, press a button, confirm — then read what the
 * page asked the plugin to do. The point is not that the controls exist but
 * that each one carries the right action and the right settings: a switch that
 * sends the wrong flag, or a button that spends a card without a confirmation,
 * is a control that costs the account something it did not agree to.
 *
 * The status the page reads arrives asynchronously, so every case draws twice:
 * once to start the read, and again once the answer has landed.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')

interface Slot {
  options: { name?: string; id?: string; key?: string; order?: number }
  component: (props: unknown) => unknown
}

interface Sent {
  url: string
  method: string
  body?: string
}

interface Loaded {
  registrations: { factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
  sent: Sent[]
}

/** A React stand-in that keeps state between renders. */
function reactHarness() {
  const states: unknown[] = []
  let cursor = 0
  let hooksThisDraw = 0
  let previousHooks: number | undefined
  const react = {
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => ({
      type,
      props: (props ?? {}) as Record<string, unknown>,
      children,
    }),
    useState: (initial: unknown) => {
      hooksThisDraw++
      const index = cursor++
      if (states.length <= index) states[index] = initial
      return [states[index], (next: unknown) => { states[index] = next }]
    },
    useEffect: (effect: () => unknown) => { void effect() },
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => { hooksThisDraw++; return getSnapshot() },
    useRef: (initial: unknown) => { hooksThisDraw++; return { current: initial } },
  }
  return {
    react,
    draw(component: (props: unknown) => unknown, props: unknown) {
      cursor = 0
      hooksThisDraw = 0
      const rendered = component(props)
      // React throws when a later render calls a different number of hooks.
      // The status arrives asynchronously, so the page must draw the same
      // hooks in the "unavailable" and the "ready" state.
      if (previousHooks !== undefined) {
        expect(hooksThisDraw, 'the page changed its hook count between renders').toBe(previousHooks)
      }
      previousHooks = hooksThisDraw
      return rendered
    },
  }
}

/**
 * Load the built artifact, answering both the status read and the actions.
 *
 * The answer carries `json` and `text` because the two halves of the client
 * read the same response differently: the status read parses JSON, and an
 * action reads the text so it can report what happened.
 */
function loadClient(answers: { status: unknown; action?: unknown }): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], sent: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      loaded.sent.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body })
      const answer = String(url).includes('action') ? (answers.action ?? { ok: true }) : answers.status
      return {
        ok: true,
        json: async () => answer,
        text: async () => JSON.stringify(answer),
      }
    },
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
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('\n')
  if (typeof node !== 'object' || node === null) return ''
  const element = node as { props?: { children?: unknown }; children?: unknown }
  return [textOf(element.props?.children), textOf(element.children)].filter(part => part !== '').join('\n')
}

/** The plugin page among the registered slots. */
function pageOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.name === 'plugins.bundle.config')
  expect(slot, 'the plugin page was not registered').toBeDefined()
  return slot!
}

/** The host stand-in the page needs. */
function host(loaded: Loaded): Record<string, unknown> {
  return {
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
}

const STATUS = {
  ok: true,
  state: 'signed-in',
  showPill: true,
  credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
  preferences: { fallbackEnabled: false, creditFirstForHighCost: false },
  resetCards: {
    count: 1,
    cards: [
      {
        id: '711799',
        label: 'M4发布',
        sourceType: 'mcode_inner_privilege',
        expiresAtMs: 1796972214218,
        outBizNo: 'b010fbdc:group:1',
      },
    ],
  },
}

/** Draw the page, let the status read land, then draw it again. */
async function page(loaded: Loaded, harness: ReturnType<typeof reactHarness>) {
  loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
  const component = pageOf(loaded).component
  harness.draw(component, { t: (key: string) => key })
  await new Promise(resolve => setTimeout(resolve, 15))
  return harness.draw(component, { t: (key: string) => key })
}

/** The switch carrying one attribute. */
function toggle(rendered: unknown, attribute: string): Element {
  const entry = all(rendered).find(node => node.props[attribute] !== undefined && node.type === 'input')
  expect(entry, `页面上没有 ${attribute} 这个开关`).toBeDefined()
  return entry!
}

/** The button carrying one attribute. */
function button(rendered: unknown, attribute: string): Element {
  const entry = all(rendered).find(node => node.props[attribute] !== undefined && node.type === 'button')
  expect(entry, `页面上没有 ${attribute} 这个按钮`).toBeDefined()
  return entry!
}

/** Press a button and let the request settle. */
async function press(loaded: Loaded, harness: ReturnType<typeof reactHarness>, attribute: string): Promise<void> {
  const component = pageOf(loaded).component
  const rendered = harness.draw(component, { t: (key: string) => key })
  const target = button(rendered, attribute)
  ;(target.props.onClick as () => void)()
  await new Promise(resolve => setTimeout(resolve, 15))
  harness.draw(component, { t: (key: string) => key })
}

/** Flip a switch and let the request settle. */
async function flip(loaded: Loaded, harness: ReturnType<typeof reactHarness>, attribute: string, next: boolean): Promise<void> {
  const component = pageOf(loaded).component
  const rendered = harness.draw(component, { t: (key: string) => key })
  const target = toggle(rendered, attribute)
  ;(target.props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: next } })
  await new Promise(resolve => setTimeout(resolve, 15))
  harness.draw(component, { t: (key: string) => key })
}

/** The action a request carried, from its query. */
function actionOf(sent: Sent | undefined): string {
  const url = sent?.url ?? ''
  const match = /[?&]action=([^&]+)/.exec(url)
  return match === null ? '' : decodeURIComponent(match[1]!)
}

describe('the spending controls', () => {
  it('draws both switches in the position the status reports', async () => {
    const loaded = loadClient({ status: STATUS })
    const harness = reactHarness()
    const rendered = await page(loaded, harness)

    const fallback = toggle(rendered, 'data-minimax-credit-fallback')
    const highCost = toggle(rendered, 'data-minimax-credit-high-cost')
    expect(fallback.props.checked).toBe(false)
    expect(highCost.props.checked).toBe(false)
    // The order of spending is the upstream's, not a choice the page offers.
    expect(textOf(rendered)).toContain('spendOrder')
  })

  it('sends the fallback flag when its switch is flipped', async () => {
    const loaded = loadClient({ status: STATUS })
    const harness = reactHarness()
    await page(loaded, harness)
    await flip(loaded, harness, 'data-minimax-credit-fallback', true)

    const action = loaded.sent.find(entry => actionOf(entry) === 'creditFallback')
    expect(action, '翻开关没有发出 creditFallback').toBeDefined()
    expect(action?.method).toBe('POST')
    expect(JSON.parse(action?.body ?? '{}')).toEqual({ enabled: true })
  })

  it('sends the high-cost flag when its switch is flipped', async () => {
    const loaded = loadClient({
      status: { ...STATUS, preferences: { fallbackEnabled: true, creditFirstForHighCost: false } },
    })
    const harness = reactHarness()
    await page(loaded, harness)
    await flip(loaded, harness, 'data-minimax-credit-high-cost', true)

    const action = loaded.sent.find(entry => actionOf(entry) === 'creditFirstForHighCost')
    expect(action, '翻开关没有发出 creditFirstForHighCost').toBeDefined()
    expect(JSON.parse(action?.body ?? '{}')).toEqual({ enabled: true })
  })

  it('disables the high-cost switch while the fallback one is off', async () => {
    // The upstream refuses this combination, so the page has to say why
    // instead of offering a switch whose every press would be refused.
    const loaded = loadClient({ status: STATUS })
    const harness = reactHarness()
    const rendered = await page(loaded, harness)

    const highCost = toggle(rendered, 'data-minimax-credit-high-cost')
    expect(highCost.props.disabled).toBe(true)
    expect(textOf(rendered)).toContain('spendNeedFallback')
  })

  it('says the switches are unknown when upstream did not report them', async () => {
    // Not knowing where a switch stands is not the same as it being off: a
    // page that ticks nothing and says nothing would be claiming the flags
    // are off, which is a fact upstream never sent.
    const withoutPreferences = { ...STATUS } as Record<string, unknown>
    delete withoutPreferences.preferences
    const loaded = loadClient({ status: withoutPreferences })
    const harness = reactHarness()
    const rendered = await page(loaded, harness)

    expect(textOf(rendered)).toContain('spendUnknown')
    expect(toggle(rendered, 'data-minimax-credit-fallback').props.checked).toBe(false)
  })

  it('draws a card with its own label and its deadline', async () => {
    const loaded = loadClient({ status: STATUS })
    const harness = reactHarness()
    const rendered = await page(loaded, harness)

    const text = textOf(rendered)
    expect(text).toContain('resetTitle')
    // The upstream's own words for the card travel with it.
    expect(text).toContain('M4发布')
    expect(all(rendered).some(node => node.props['data-minimax-reset-card'] === '711799')).toBe(true)
  })

  it('asks for a confirmation before it spends a card', async () => {
    // Spending a card cannot be undone, so the first press may only arm the
    // card: a press that went straight through would spend something on a
    // single mis-click.
    const loaded = loadClient({ status: STATUS })
    const harness = reactHarness()
    await page(loaded, harness)

    await press(loaded, harness, 'data-minimax-reset-use')

    expect(loaded.sent.filter(entry => actionOf(entry) === 'resetCardUse')).toHaveLength(0)
    const armed = harness.draw(pageOf(loaded).component, { t: (key: string) => key })
    expect(textOf(armed)).toContain('resetConfirm')
  })

  it('spends the card it armed, once, with the pair that names it', async () => {
    const loaded = loadClient({ status: STATUS, action: { ok: true, outcome: 'SUCCESS' } })
    const harness = reactHarness()
    await page(loaded, harness)

    await press(loaded, harness, 'data-minimax-reset-use')
    await press(loaded, harness, 'data-minimax-reset-use')

    const spends = loaded.sent.filter(entry => actionOf(entry) === 'resetCardUse')
    expect(spends).toHaveLength(1)
    expect(JSON.parse(spends[0]?.body ?? '{}')).toEqual({
      sourceType: 'mcode_inner_privilege',
      outBizNo: 'b010fbdc:group:1',
      confirm: true,
    })
  })

  it('says a card was not spent when the plugin refused it', async () => {
    const loaded = loadClient({ status: STATUS, action: { ok: false, error: 'NOT_FOUND', outcome: 'NOT_FOUND' } })
    const harness = reactHarness()
    await page(loaded, harness)

    await press(loaded, harness, 'data-minimax-reset-use')
    await press(loaded, harness, 'data-minimax-reset-use')

    const rendered = harness.draw(pageOf(loaded).component, { t: (key: string) => key })
    // The refusal is drawn with the reason, not as a success.
    expect(textOf(rendered)).toContain('resetFailed')
    expect(textOf(rendered)).not.toContain('resetDone')
  })

  it('offers no button for a card that cannot be named upstream', async () => {
    // A card the plugin cannot name cannot be spent, and a button that can
    // only fail is worse than no button.
    const loaded = loadClient({
      status: {
        ...STATUS,
        resetCards: {
          count: 1,
          cards: [{ id: '711799', label: 'M4发布', sourceType: 'mcode_inner_privilege', expiresAtMs: 1796972214218 }],
        },
      },
    })
    const harness = reactHarness()
    const rendered = await page(loaded, harness)

    expect(all(rendered).some(node => node.props['data-minimax-reset-use'] !== undefined)).toBe(false)
    expect(textOf(rendered)).toContain('resetEmpty')
  })
})

describe('the sidebar console switch', () => {
  it('is on by default and mirrors a stored refusal', async () => {
    const on = loadClient({ status: { ...STATUS, showPanel: true } })
    const renderedOn = await page(on, reactHarness())
    const onToggle = toggle(renderedOn, 'data-minimax-panel-toggle')
    expect(onToggle.props.checked).toBe(true)
    expect(textOf(renderedOn)).toContain('showPanel')

    // A server predating this choice omits it; the console is still shown.
    const missing = loadClient({ status: { ...STATUS } })
    const renderedMissing = await page(missing, reactHarness())
    expect(toggle(renderedMissing, 'data-minimax-panel-toggle').props.checked).toBe(true)

    const off = loadClient({ status: { ...STATUS, showPanel: false } })
    const renderedOff = await page(off, reactHarness())
    expect(toggle(renderedOff, 'data-minimax-panel-toggle').props.checked).toBe(false)
  })

  it('asks to hide and to show the console through the same display action', async () => {
    const hiding = loadClient({ status: { ...STATUS, showPanel: true }, action: { ok: true, showPanel: false } })
    const hidingHarness = reactHarness()
    await page(hiding, hidingHarness)
    await flip(hiding, hidingHarness, 'data-minimax-panel-toggle', false)

    const hideAction = hiding.sent.find(entry => actionOf(entry) === 'panelVisible')
    expect(hideAction, 'turning the console off did not send panelVisible').toBeDefined()
    expect(hideAction?.method).toBe('POST')
    expect(JSON.parse(hideAction?.body ?? '{}')).toEqual({ showPanel: false })

    const showing = loadClient({ status: { ...STATUS, showPanel: false }, action: { ok: true, showPanel: true } })
    const showingHarness = reactHarness()
    await page(showing, showingHarness)
    await flip(showing, showingHarness, 'data-minimax-panel-toggle', true)

    const showAction = showing.sent.find(entry => actionOf(entry) === 'panelVisible')
    expect(showAction, 'turning the console on did not send panelVisible').toBeDefined()
    expect(showAction?.method).toBe('POST')
    expect(JSON.parse(showAction?.body ?? '{}')).toEqual({ showPanel: true })
  })
})
