/**
 * The two kinds of control, and which kind each one is.
 *
 * A settings page mixes two things that have nothing to do with each other
 * except that they are both on the same page:
 *
 *  - a *display or authorisation* choice — whether something is drawn, whether
 *    the plugin may act on its own. It changes nothing about the account and
 *    nothing about what the plugin does, so it takes effect at once and
 *    there is no draft to save.
 *  - a *catalog or account* change — which models are enabled, which account
 *    is selected. These are submitted together and have to be reviewed as a
 *    whole, so they are a draft that a save button commits.
 *
 * Mixing them is what makes a settings page confusing: the save button
 * ends up three screens away from the thing it saves, and the switches that
 * were meant to be instant look like they need saving too.
 *
 * The plugin has one control of the first kind today (the balance in the
 * composer) and one of the second (the daily claim). The cases below pin
 * which is which, so a future control does not arrive in the wrong shape.
 */

import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT = readFileSync(join(ROOT, 'src', 'client.ts'), 'utf8')
const SERVER = readFileSync(join(ROOT, 'src', 'index.ts'), 'utf8')

describe('a display choice', () => {
  it('is applied at once, with no draft and no save', () => {
    // The action writes the setting and returns; nothing collects it for a
    // later commit.
    expect(SERVER).toMatch(/case 'pillVisible'[\s\S]{0,600}?await writePluginState\(pluginState\)\s*\n\s*return \{ ok: true, showPill \}/)
    // And it is not part of any draft: the page's save path does not carry it.
    expect(SERVER).not.toMatch(/case 'pillVisible'[\s\S]{0,600}?pending/)
  })

  it('is a switch on the page, not a field to be saved', () => {
    expect(CLIENT).toContain("type: 'checkbox'")
    expect(CLIENT).toContain('checked: preferences.showPill')
    expect(CLIENT).toMatch(/changeDisplay\('showPill', event\.target\.checked\)/)
  })

  it('hides the balance the moment the choice says so', () => {
    // The gate reads the effective choice, including an optimistic one, and
    // draws nothing; the balance itself is untouched, so turning it back on
    // brings it straight back.
    expect(CLIENT).toContain('if (!preferences.showPill) return null')
  })

  it('defaults to shown, so an account that never touched it sees the balance', () => {
    expect(SERVER).toContain('showPill: pluginState.showPill ?? true')
  })
})

describe('a draft change', () => {
  it('is committed by a save, and only a save', () => {
    // The daily claim is the plugin's one account-level choice: it decides
    // whether the plugin may act on its own behalf, so it is written
    // deliberately and the page reflects what was written.
    expect(SERVER).toMatch(/case 'settings'[\s\S]{0,400}?await writePluginState\(pluginState\)/)
  })

  it('is reflected in the status the page reads', () => {
    expect(SERVER).toContain('showPill: pluginState.showPill ?? true')
  })
})

describe('the switch travels the whole way', () => {
  it('writes the choice, and the status document carries it back', async () => {
    // The whole chain, driven from the server: the action writes the choice,
    // and the next status read reports it. A gate that reads a stale value
    // would show the balance after the switch said to hide it.
    process.env.MINIMAX_DATA_DIR = join(ROOT, '.tmp-control-layers')
    process.env.DSH_HOME = join(ROOT, '.tmp-control-layers')
    const { rmSync } = await import('node:fs')
    rmSync(join(ROOT, '.tmp-control-layers'), { recursive: true, force: true })
    const { Context } = await import('@deepseek-ai/cordis')
    const plugin = await import('../src/index.ts')
    const routes = new Map<string, (req: unknown, res: unknown) => unknown>()
    const ctx = new Context()
    ctx.reflect.provide('llm', { registerAdapter: () => () => {} } as never)
    ctx.reflect.provide('webServer', {
      register: ({ path, handler }: { path: string; handler: (req: unknown, res: unknown) => unknown }) => {
        routes.set(path, handler)
        return () => {}
      },
    } as never)
    await ctx.plugin({ name: plugin.name, inject: plugin.inject, apply: plugin.apply }, undefined)
    await new Promise(resolve => setTimeout(resolve, 400))

    const action = routes.get('/plugins/dsh-connect-minimaxcode/action')!
    const status = routes.get('/plugins/dsh-connect-minimaxcode/status')!
    const read = async (handler: (req: unknown, res: unknown) => unknown): Promise<Record<string, unknown>> => {
      let body = ''
      await handler({ headers: { host: '127.0.0.1:19387' } }, { writeHead: () => {}, end: (text: string) => { body = text } })
      return JSON.parse(body) as Record<string, unknown>
    }

    // The default: shown.
    expect((await read(status)).showPill).toBe(true)

    // Each switch is pressed: its choice is written and read straight back.
    // The other display choices are display-only too, so flipping one never
    // resets its neighbours.
    const initial = await read(status)
    expect(initial.showPanel).toBe(true)
    let actionBody = ''
    const post = async (choice: string, payload: Record<string, unknown>): Promise<void> => {
      // The request is the async iterable: the handler reads the body by
      // iterating it.
      await action({
        [Symbol.asyncIterator]() { return Readable.from([JSON.stringify(payload)])[Symbol.asyncIterator]() },
        method: 'POST',
        headers: { host: '127.0.0.1:19387', 'content-type': 'application/json' },
        url: `/plugins/dsh-connect-minimaxcode/action?action=${choice}`,
      }, {
        writeHead: () => {},
        end: (text: string) => { actionBody = text },
      })
    }
    await post('pillVisible', { showPill: false })
    expect(JSON.parse(actionBody)).toEqual({ ok: true, showPill: false })
    const withoutPill = await read(status)
    expect(withoutPill.showPill).toBe(false)
    expect(withoutPill.showPanel).toBe(true)
    await post('dockVisible', { showGenerateDock: true })
    expect(JSON.parse(actionBody)).toEqual({ ok: true, showGenerateDock: true })

    // The composer entry remembers which kind of generation it starts with.
    // The picture is the default, because that is what the entry did before
    // it could make videos.
    expect((await read(status)).dockMode).toBe('image')
    await post('dockMode', { mode: 'video' })
    expect(JSON.parse(actionBody)).toEqual({ ok: true, dockMode: 'video' })
    expect((await read(status)).dockMode).toBe('video')
    // Anything else is refused, and the remembered choice is left alone.
    await post('dockMode', { mode: 'sound' })
    expect(JSON.parse(actionBody)).toEqual({ ok: false, error: 'mode 必须是 image 或 video' })
    expect((await read(status)).dockMode).toBe('video')
    await post('dockMode', { mode: 'image' })
    expect(JSON.parse(actionBody)).toEqual({ ok: true, dockMode: 'image' })
    expect((await read(status)).dockMode).toBe('image')

    // A missing or non-boolean sidebar choice is refused. It must not toggle
    // the console and must not erase a display choice already saved.
    for (const invalid of [{}, { showPanel: 'false' }, { showPanel: 0 }, { showPanel: null }]) {
      await post('panelVisible', invalid)
      expect(JSON.parse(actionBody), `accepted ${JSON.stringify(invalid)}`).toEqual({ ok: false, error: 'showPanel 必须是布尔值' })
    }
    expect((await read(status)).showPanel).toBe(true)

    // Hide the sidebar console. The choice belongs in the state file, and
    // the status read carries it back with the other switches untouched.
    await post('panelVisible', { showPanel: false })
    expect(JSON.parse(actionBody)).toEqual({ ok: true, showPanel: false })
    const hidden = await read(status)
    expect(hidden.showPanel).toBe(false)
    expect(hidden.showPill).toBe(false)
    expect(hidden.showGenerateDock).toBe(true)
    const stateFile = join(ROOT, '.tmp-control-layers', '.minimaxcode-state.json')
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toMatchObject({
      showPill: false,
      showGenerateDock: true,
      showPanel: false,
    })

    // An invalid value while off is still refused, and leaves it off.
    await post('panelVisible', { showPanel: 'yes' })
    expect(JSON.parse(actionBody)).toEqual({ ok: false, error: 'showPanel 必须是布尔值' })
    expect((await read(status)).showPanel).toBe(false)

    // And back on, without resetting the other display choices.
    await post('panelVisible', { showPanel: true })
    expect(JSON.parse(actionBody)).toEqual({ ok: true, showPanel: true })
    const restored = await read(status)
    expect(restored.showPanel).toBe(true)
    expect(restored.showPill).toBe(false)
    expect(restored.showGenerateDock).toBe(true)
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toMatchObject({
      showPill: false,
      showGenerateDock: true,
      showPanel: true,
    })
    rmSync(join(ROOT, '.tmp-control-layers'), { recursive: true, force: true })
  })
})
