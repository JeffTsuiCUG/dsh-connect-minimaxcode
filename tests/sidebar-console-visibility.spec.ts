/**
 * Hiding the optional sidebar console is a registration choice, not CSS.
 *
 * These cases load the built client and give it a host with real slot
 * disposers and a readable layout. They pin down the default (mounted),
 * removal of both registrations when the status turns it off, restoration
 * when it is turned back on, and release of the status subscription when
 * the plugin is disposed. They never render a conversation or a panel.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')
const PANEL_ID = 'dsh-connect-minimaxcode:panel'

type StatusDocument = Record<string, unknown>

interface SlotOptions {
  name?: string
  id?: string
  key?: string
  order?: number
  label?: unknown
}

interface RegisteredSlot {
  options: SlotOptions
  component: unknown
  active: boolean
  disposeCalls: number
  dispose: () => void
}

interface EffectRecord {
  label: string | undefined
  cleanup: () => void
}

interface TimerRecord {
  id: number
  callback: () => void
  ms: number
  cleared: boolean
}

function makeLayout(initial: string | null) {
  const selections: (string | null)[] = []
  const state = {
    activePanelId: initial as string | null,
    selections,
    panelInfo: { getSnapshot: () => ({ activePanelId: state.activePanelId }) },
    selectPanel(id: string | null) {
      selections.push(id)
      state.activePanelId = id
    },
  }
  return state
}

interface LoadOptions {
  status?: StatusDocument
  layout?: ReturnType<typeof makeLayout>
  failSlot?: string
}

function loadClient(config: LoadOptions = {}) {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const registrations: { factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[] = []
  const slots: RegisteredSlot[] = []
  const effects: EffectRecord[] = []
  const timers: TimerRecord[] = []
  const requests: string[] = []
  let nextTimerId = 1
  let nextStatus: Promise<StatusDocument> | undefined

  // The module's status store is shared by the pill, page and console. The
  // console subscribes from apply, which starts the ticker immediately.
  const react = {
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => ({ type, props: props ?? {}, children }),
    useState: (initial: unknown) => [initial, () => {}],
    useEffect: () => {},
    useRef: (initial: unknown) => ({ current: initial }),
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }

  const client = {
    status: config.status ?? { showPanel: true },
    registrations,
    slots,
    effects,
    timers,
    requests,
    active(name: string): RegisteredSlot[] {
      return slots.filter(slot => slot.active && slot.options.name === name)
    },
    /** Fire the production poll callback once and let the fetch settle. */
    tick(): void {
      for (const timer of timers) if (!timer.cleared) timer.callback()
    },
    async settle(): Promise<void> {
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      await new Promise<void>(resolve => setTimeout(resolve, 0))
    },
    /** Delay the next status response, to release it after disposal. */
    deferNextStatus(): (value: StatusDocument) => void {
      let release!: (value: StatusDocument) => void
      nextStatus = new Promise<StatusDocument>(resolve => { release = resolve })
      return release
    },
    apply(): void {
      registrations[0]!.factory(() => react).apply(context)
    },
  }

  const sandbox: Record<string, unknown> = {
    fetch: async (input: unknown) => {
      requests.push(String(input))
      const pending = nextStatus
      nextStatus = undefined
      const document = pending === undefined ? client.status : await pending
      return {
        ok: true,
        status: 200,
        json: async () => document,
        text: async () => JSON.stringify(document),
      }
    },
    setInterval: (callback: () => void, ms: number) => {
      const id = nextTimerId++
      timers.push({ id, callback, ms, cleared: false })
      return id
    },
    clearInterval: (id: number) => {
      const timer = timers.find(entry => entry.id === id)
      if (timer !== undefined) timer.cleared = true
    },
    File: globalThis.File,
    atob: (value: string) => globalThis.atob(value),
    Uint8Array,
  }
  sandbox.globalThis = sandbox
  sandbox.__ModuleLoader__ = { load: (entry: (typeof registrations)[number]) => { registrations.push(entry) } }
  runInContext(source, createContext(sandbox))

  const context = {
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (options: SlotOptions, component: unknown) => {
        if (options.name === config.failSlot) throw new Error(`refusing ${options.name ?? 'slot'}`)
        const slot: RegisteredSlot = {
          options,
          component,
          active: true,
          disposeCalls: 0,
          dispose: () => {},
        }
        slot.dispose = () => {
          slot.disposeCalls++
          slot.active = false
        }
        slots.push(slot)
        return slot.dispose
      },
    },
    locale: { register: () => () => {}, bind: () => (key: string) => key },
    effect: (callback: () => unknown, label?: string) => {
      const cleanup = callback()
      if (typeof cleanup !== 'function') throw new Error('an effect must return a cleanup function')
      effects.push({ label, cleanup: cleanup as () => void })
      return cleanup
    },
    get: (name: string) => (name === 'layout' ? config.layout : undefined),
  }

  return client
}

describe('the sidebar console registration', () => {
  it('mounts one console immediately and keeps it while the choice remains on', async () => {
    const client = loadClient({ status: { showPanel: true } })
    client.apply()

    // No status has arrived yet. The historical default is mounted, not off.
    for (const [name, identity] of [['main', 'key'], ['sidebar.panellist', 'id']] as const) {
      const mounted = client.active(name)
      expect(mounted, `${name} was not mounted`).toHaveLength(1)
      expect(mounted[0]!.options[identity], `${name} does not use the shared panel id`).toBe(PANEL_ID)
    }
    await client.settle()
    expect(client.active('main')).toHaveLength(1)
    expect(client.active('sidebar.panellist')).toHaveLength(1)

    // A later status carrying true, and an older server that omits the field,
    // both leave the single registration alone. Notifications must not stack.
    for (const status of [{ showPanel: true }, { showPill: false }]) {
      client.status = status
      client.tick()
      await client.settle()
      expect(client.active('main'), `main duplicated for ${JSON.stringify(status)}`).toHaveLength(1)
      expect(client.active('sidebar.panellist'), `entry duplicated for ${JSON.stringify(status)}`).toHaveLength(1)
    }
    expect(client.slots.filter(slot => slot.options.name === 'main')).toHaveLength(1)
    expect(client.slots.filter(slot => slot.options.name === 'sidebar.panellist')).toHaveLength(1)
    expect(client.effects.filter(effect => effect.label?.includes('sidebar console'))).toHaveLength(1)
  })

  it('closes its own active panel and disposes both registrations when hidden', async () => {
    const layout = makeLayout(PANEL_ID)
    const client = loadClient({ status: { showPanel: true }, layout })
    client.apply()
    await client.settle()
    const main = client.active('main')[0]!
    const entry = client.active('sidebar.panellist')[0]!

    client.status = { showPanel: false }
    client.tick()
    await client.settle()

    expect(layout.selections).toEqual([null])
    expect(layout.activePanelId).toBeNull()
    expect(main.active).toBe(false)
    expect(entry.active).toBe(false)
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)

    // Repeated status publications are idempotent: no extra closes or
    // disposals, and the ticker stays alive to notice a later re-enable.
    client.tick()
    await client.settle()
    expect(layout.selections).toEqual([null])
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
    expect(client.timers.some(timer => !timer.cleared)).toBe(true)
  })

  it('leaves another active panel alone when hiding the console', async () => {
    const layout = makeLayout('another-connector:panel')
    const client = loadClient({ status: { showPanel: true }, layout })
    client.apply()
    await client.settle()

    client.status = { showPanel: false }
    client.tick()
    await client.settle()

    expect(layout.selections).toEqual([])
    expect(layout.activePanelId).toBe('another-connector:panel')
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)
  })

  it('can hide without a layout service', async () => {
    const client = loadClient({ status: { showPanel: true } })
    client.apply()
    await client.settle()
    expect(client.active('main')).toHaveLength(1)

    client.status = { showPanel: false }
    client.tick()
    await client.settle()
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)
  })

  it('restores one console when the choice is turned back on', async () => {
    const layout = makeLayout(null)
    const client = loadClient({ status: { showPanel: true }, layout })
    client.apply()
    await client.settle()
    const firstMain = client.active('main')[0]!
    const firstEntry = client.active('sidebar.panellist')[0]!

    client.status = { showPanel: false }
    client.tick()
    await client.settle()
    expect(client.active('main')).toHaveLength(0)

    client.status = { showPanel: true }
    client.tick()
    await client.settle()
    expect(firstMain.active).toBe(false)
    expect(firstEntry.active).toBe(false)
    for (const [name, identity] of [['main', 'key'], ['sidebar.panellist', 'id']] as const) {
      const restored = client.active(name)
      expect(restored, `${name} was not restored`).toHaveLength(1)
      expect(restored[0]).not.toBe(name === 'main' ? firstMain : firstEntry)
      expect(restored[0]!.options[identity]).toBe(PANEL_ID)
    }
    expect(client.slots.filter(slot => slot.options.name === 'main')).toHaveLength(2)
    expect(client.slots.filter(slot => slot.options.name === 'sidebar.panellist')).toHaveLength(2)

    const secondMain = client.active('main')[0]!
    const secondEntry = client.active('sidebar.panellist')[0]!
    client.status = { showPanel: false }
    client.tick()
    await client.settle()
    expect(secondMain.disposeCalls).toBe(1)
    expect(secondEntry.disposeCalls).toBe(1)
    expect(firstMain.disposeCalls).toBe(1)
    expect(firstEntry.disposeCalls).toBe(1)
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)
  })

  it('releases the subscription, ticker and registrations when the effect is disposed', async () => {
    const layout = makeLayout(PANEL_ID)
    const client = loadClient({ status: { showPanel: true }, layout })
    const release = client.deferNextStatus()
    client.apply()
    await client.settle()
    const main = client.active('main')[0]!
    const entry = client.active('sidebar.panellist')[0]!
    const effect = client.effects.find(record => record.label?.includes('sidebar console'))!
    expect(effect, 'the console did not install a disposable effect').toBeDefined()
    expect(client.timers.filter(timer => !timer.cleared)).toHaveLength(1)

    effect.cleanup()
    expect(layout.selections).toEqual([null])
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)
    expect(client.timers.filter(timer => !timer.cleared)).toHaveLength(0)

    // The first status response lands after the plugin is gone. It must not
    // revive the console or start a new ticker.
    release({ showPanel: true })
    await client.settle()
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)
    expect(client.timers.filter(timer => !timer.cleared)).toHaveLength(0)

    // Cleanup is safe to call again, as a host may unwind through more than
    // one path.
    expect(() => effect.cleanup()).not.toThrow()
    expect(layout.selections).toEqual([null])
    expect(main.disposeCalls).toBe(1)
    expect(entry.disposeCalls).toBe(1)
  })

  it('leaves no half console or live subscription if a host refuses a registration', async () => {
    const client = loadClient({ status: { showPanel: true }, failSlot: 'sidebar.panellist' })
    expect(() => client.apply()).toThrow('refusing sidebar.panellist')

    // The main panel was accepted first. It has to be released when the rail
    // entry is refused, and the subscription cannot outlive the failed apply.
    const main = client.slots.find(slot => slot.options.name === 'main')
    expect(main, 'main was never attempted before the failure').toBeDefined()
    expect(main?.active).toBe(false)
    expect(main?.disposeCalls).toBe(1)
    expect(client.active('main')).toHaveLength(0)
    expect(client.active('sidebar.panellist')).toHaveLength(0)
    expect(client.timers.filter(timer => !timer.cleared)).toHaveLength(0)
    await client.settle()
    expect(client.slots.filter(slot => slot.options.name === 'main')).toHaveLength(1)
  })
})
