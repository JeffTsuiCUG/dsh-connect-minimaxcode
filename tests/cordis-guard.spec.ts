/**
 * The client half must survive a host that guards its services.
 *
 * Cordis refuses a direct read of a service the plugin never declared in its
 * `inject` list: the read throws. When that happens inside `apply`, the whole
 * client fiber fails and every slot the plugin owns disappears at once — the
 * credits pill, the image dock and the plugin page. That is exactly what
 * 0.12.0 shipped, and this test mounts the built bundle in a real Cordis
 * context to keep it from coming back.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')

interface Slot {
  options: { name?: string; id?: string; key?: string }
  component: (props: unknown) => unknown
}

function reactHarness() {
  const states: unknown[] = []
  let cursor = 0
  return {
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
}

/**
 * Load the built client bundle and hand back the registration it offers to
 * the host's module loader.
 */
function loadClient(): { inject: string[]; apply(ctx: unknown): void } {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  let registration: { inject: string[]; apply(ctx: unknown): void } | undefined
  const sandbox: Record<string, unknown> = {
    fetch: async () => ({ ok: true, json: async () => ({}), text: async () => '{}' }),
    setInterval: () => 0,
    clearInterval: () => {},
    File: globalThis.File,
    atob: (value: string) => globalThis.atob(value),
    Uint8Array,
  }
  sandbox.globalThis = sandbox
  sandbox.__ModuleLoader__ = {
    load: (config: { factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }) => {
      registration = config.factory(() => reactHarness())
    },
  }
  runInContext(source, createContext(sandbox))
  if (registration === undefined) throw new Error('client bundle did not register itself')
  return registration
}

describe('the client half on a guarded host', () => {
  it('applies while the host provides a service the plugin never declared', async () => {
    const registration = loadClient()
    const slots: Slot[] = []
    const root = new Context()

    // The host's layout package: it provides the service, the plugin does not
    // declare it.
    root.plugin({
      name: 'dsh-client-ui-layout',
      apply(ctx) {
        ctx.provide('layout', {
          panelInfo: { getSnapshot: () => ({ activePanelId: null }) },
          selectPanel: () => {},
        })
      },
    })

    // The host's renderer: the slot registry the plugin writes into.
    root.plugin({
      name: 'dsh-client-ui-renderer',
      apply(ctx) {
        ctx.provide('slots', {
          inject: (_name: string, register: () => unknown) => { register(); return () => {} },
          register: (options: Slot['options'], component: (props: unknown) => unknown) => {
            slots.push({ options, component })
            return () => {}
          },
        })
        ctx.provide('locale', { register: () => {}, bind: () => (key: string) => key })
        // The plugin declares the sessions service, so the host has to offer
        // one: a fiber that waits for a service nobody provides never runs.
        ctx.provide('sessions', { binding: () => undefined, scope: () => undefined })
      },
    })

    // A reader that shows the guard is real: a direct read of an undeclared
    // service throws on this host, exactly as it does on the running app.
    const reader = root.plugin({
      name: 'reader',
      apply(ctx) {
        expect(() => (ctx as unknown as { layout: unknown }).layout).toThrow(/without inject/)
        expect((ctx as unknown as { get(name: string, strict?: boolean): unknown }).get('layout', false)).toBeDefined()
      },
    })
    await reader

    const fiber = root.plugin({
      name: 'dsh-connect-minimaxcode',
      inject: registration.inject,
      apply(ctx) { registration.apply(ctx) },
    })
    await fiber

    expect(slots.some(slot => slot.options.id === 'minimax-credits')).toBe(true)
    expect(slots.some(slot => slot.options.name === 'plugins.bundle.config')).toBe(true)
    expect(slots.some(slot => slot.options.name === 'main')).toBe(true)
    expect(slots.some(slot => slot.options.name === 'sidebar.panellist')).toBe(true)
  })
})
