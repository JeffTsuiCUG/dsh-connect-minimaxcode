/**
 * The video mode of the composer entry.
 *
 * The entry generates a picture and hands it to the conversation. A video is
 * a different animal: it takes a minute and a half, it is a task rather than
 * a picture, and it cannot be an attachment. So the entry offers it here —
 * opened or downloaded — instead of sending it anywhere, and it remembers
 * which kind of generation it should start with.
 *
 * These cases drive the built client the way the host does and answer every
 * fetch with a stub, so nothing reaches the network.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const CLIENT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js')

/** Where the finished video ends up. */
const VIDEO_URL = 'https://cdn.minimaxi.com/video-task-1.mp4'

/** A one-pixel JPEG, as the upstream would answer with. */
const PIXEL_JPEG =
  'data:image/jpeg;base64,/9j/4QTsRXhpZgAATAAAACAgIAAAEAAQMABAFBAAAABQAAAAcAAABBBAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='

/** The status document the host would answer with. */
const STATUS = {
  ok: true,
  showGenerateDock: true,
  generation: {
    imageModels: ['MiniMax-H3-Image'],
    imageAspectRatios: ['1:1'],
    imageAreas: ['1K'],
    videoModels: ['MiniMax-H3'],
    videoDurations: [5, 10],
    videoResolutions: ['768P', '2K'],
    videoRatios: ['16:9', '9:16'],
    videoModelOptions: {
      'MiniMax-H3': { durations: [5, 10], resolutions: ['768P', '2K'], ratios: ['16:9', '9:16'] },
    },
  },
}

interface Slot {
  options: { name?: string; id?: string; order?: number; inject?: (sessionId?: string) => Record<string, unknown> }
  component: (props: unknown) => unknown
}

interface Loaded {
  registrations: { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
  requests: { url: string; method: string; body?: string }[]
  /** The timers the client is waiting on, when they are held back. */
  timers: (() => void)[]
}

interface ReactHarness {
  react: Record<string, unknown>
  /** The harness for the component a gate returns, created on first use. */
  child?: ReactHarness
  render(component: (props: unknown) => unknown, props: unknown): unknown
}

/** A React stand-in that keeps state between renders. */
function reactHarness(): ReactHarness {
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
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return {
    react,
    child: undefined,
    render(component: (props: unknown) => unknown, props: unknown) {
      cursor = 0
      return component(props)
    },
  }
}

interface LoadOptions {
  /** The status document the host answers with. */
  status?: unknown
  /** What the video task answers with, once it is asked for. */
  video?: unknown
  /** Hold the timers back, so a test can let one pass at a time. */
  holdTimers?: boolean
}

/** Load the built artifact the way the host's loader does. */
function loadClient(options: LoadOptions = {}): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], requests: [], timers: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? 'GET'
      const body = init?.body
      const target = String(url)
      loaded.requests.push({ url: target, method, body })
      let answer: unknown
      if (target.includes('/generate')) {
        if (method === 'POST' && body?.includes('"kind":"video"')) {
          answer = { ok: true, kind: 'video', taskId: 'task-1' }
        } else if (method === 'POST') {
          answer = { ok: true, dataUrl: PIXEL_JPEG, mediaType: 'image/jpeg' }
        } else {
          answer = options.video ?? { ok: true, kind: 'video', status: 'Success', url: VIDEO_URL }
        }
      } else if (target.includes('/action')) {
        // Answer like the real route: a successful display action echoes the
        // stored field. The client confirms a save against that value before
        // it replaces the last confirmed choice.
        const stored = body === undefined ? {} : JSON.parse(body) as Record<string, unknown>
        answer = target.includes('action=dockMode')
          ? { ok: true, dockMode: stored.mode }
          : { ok: true, ...stored }
      } else {
        answer = options.status ?? STATUS
      }
      const payload = JSON.stringify(answer)
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(payload) as unknown,
        text: async () => payload,
      }
    },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: (fn: () => void) => {
      if (options.holdTimers === true) {
        loaded.timers.push(fn)
        return loaded.timers.length
      }
      fn()
      return 0
    },
    clearTimeout: () => {},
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
 * Render one level deeper, past a gate that returns its own element.
 *
 * The gate and what it returns are two components, and each one's hooks start
 * from its own first slot, so the child is rendered by a harness of its own —
 * kept on the parent, so the dock's state survives between renders.
 */
function renderDeep(
  harness: ReactHarness,
  component: (props: unknown) => unknown,
  props: unknown,
): unknown {
  const first = harness.render(component, props)
  if (typeof first === 'object' && first !== null && typeof (first as { type?: unknown }).type === 'function') {
    const element = first as { type: (childProps: unknown) => unknown; props: unknown }
    harness.child ??= reactHarness()
    return harness.child.render(element.type, element.props)
  }
  return first
}

/** Let the status read the gate waits for land. */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0))
}

/** Apply the client with the services a dock needs, and return the dock. */
function applyDock(loaded: Loaded, react: Record<string, unknown>, sent?: unknown[][]): Slot {
  const context: Record<string, unknown> = {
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
  if (sent !== undefined) {
    context.sessions = {
      binding: () => ({
        session: {
          prompt: async (content: unknown[], mode: string) => {
            sent.push([content, mode])
            return { ok: true }
          },
        },
      }),
    }
  }
  loaded.registrations[0]!.factory(() => react).apply(context)
  const dock = loaded.slots.find(slot => slot.options.id === 'minimax-generate')
  expect(dock, 'the composer entry was not registered').toBeDefined()
  return dock!
}

/** Every element in a rendered tree that carries an `onClick`. */
function clickables(node: unknown, found: { props: { onClick?: () => void } }[] = []): { props: { onClick?: () => void } }[] {
  if (Array.isArray(node)) {
    for (const child of node) clickables(child, found)
    return found
  }
  if (typeof node !== 'object' || node === null) return found
  const element = node as { props?: { onClick?: unknown }; children?: unknown }
  if (typeof element.props?.onClick === 'function') {
    found.push(element as { props: { onClick?: () => void } })
  }
  clickables(element.children, found)
  return found
}

/** Every element in a rendered tree that carries an `onChange`. */
function fields(node: unknown, found: { props: { onChange?: (event: { target: { value: string } }) => void } }[] = []): { props: { onChange?: (event: { target: { value: string } }) => void } }[] {
  if (Array.isArray(node)) {
    for (const child of node) fields(child, found)
    return found
  }
  if (typeof node !== 'object' || node === null) return found
  const element = node as { props?: { onChange?: unknown }; children?: unknown }
  if (typeof element.props?.onChange === 'function') {
    found.push(element as { props: { onChange?: (event: { target: { value: string } }) => void } })
  }
  fields(element.children, found)
  return found
}

/** The clickable that runs the generation. */
function runButton(node: unknown): { props: { onClick?: () => void } } | undefined {
  return clickables(node).find(element => {
    const text = JSON.stringify(element)
    return text.includes('generateRun') || text.includes('generateRunning')
  })
}

/** The clickable that switches to the video mode. */
function videoTab(node: unknown): { props: { onClick?: () => void } } | undefined {
  return clickables(node).find(element => JSON.stringify(element).includes('"data-minimax-dock-mode":"video"'))
}

/** The clickable that cancels a running video. */
function cancelButton(node: unknown): { props: { onClick?: () => void } } | undefined {
  return clickables(node).find(element => JSON.stringify(element).includes('"data-minimax-dock-cancel":true'))
}

describe('the video mode of the composer entry', () => {
  it('starts with the picture, the way the entry worked before', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const dock = applyDock(loaded, harness.react)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    harness.render(dock.component, props)
    await settle()

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    // The video's own options are not offered while the picture is the mode.
    expect(tree).not.toContain('data-minimax-dock-video-options')
  })

  it('opens in the mode it was left in', async () => {
    const loaded = loadClient({ status: { ...STATUS, dockMode: 'video' } })
    const harness = reactHarness()
    const dock = applyDock(loaded, harness.react)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    harness.render(dock.component, props)
    await settle()

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    // The remembered choice arrives with the status, which is read
    // asynchronously: the preferences store adopts it when it lands.
    await settle()
    renderDeep(harness, dock.component, props)
    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    // The choice was remembered, so the video's options are waiting.
    expect(tree).toContain('data-minimax-dock-video-options')
  })

  it('remembers a new choice, so the entry opens the way it was left', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const dock = applyDock(loaded, harness.react)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    harness.render(dock.component, props)
    await settle()

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    videoTab(renderDeep(harness, dock.component, props))!.props.onClick!()
    await settle()

    const request = loaded.requests.find(entry => entry.url.includes('action=dockMode'))
    expect(request, 'the new mode was not remembered').toBeDefined()
    expect(request?.method).toBe('POST')
    expect(request?.body).toContain('"mode":"video"')
  })

  it('offers the video instead of sending it to the conversation', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const sent: unknown[][] = []
    const dock = applyDock(loaded, harness.react, sent)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    harness.render(dock.component, props)
    await settle()

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    videoTab(renderDeep(harness, dock.component, props))!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫在跑' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await settle()
    await settle()

    // The task was submitted with the choices the entry offers.
    const request = loaded.requests.find(entry => entry.url.includes('/generate') && entry.method === 'POST')
    expect(request, 'the entry never asked for a video').toBeDefined()
    expect(request?.body).toContain('"kind":"video"')
    expect(request?.body).toContain('"model":"MiniMax-H3"')
    expect(request?.body).toContain('"duration":5')
    expect(request?.body).toContain('"resolution":"2K"')
    expect(request?.body).toContain('"ratio":"16:9"')

    // The finished video is offered here, and it was not sent anywhere.
    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(tree).toContain(VIDEO_URL)
    expect(tree).toContain('generateVideoOpen')
    expect(tree).toContain('generateDownload')
    expect(sent).toHaveLength(0)
  })

  it('says so when the video cannot be made', async () => {
    const loaded = loadClient({
      video: { ok: true, kind: 'video', status: 'Fail', error: 'the plan does not include this model' },
    })
    const harness = reactHarness()
    const dock = applyDock(loaded, harness.react)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    harness.render(dock.component, props)
    await settle()

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    videoTab(renderDeep(harness, dock.component, props))!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫在跑' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await settle()
    await settle()

    // The upstream's own words are kept beside the advice.
    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(tree).toContain('the plan does not include this model')
    expect(tree).not.toContain(VIDEO_URL)
  })

  it('stops waiting when the person cancels', async () => {
    const loaded = loadClient({ holdTimers: true })
    const harness = reactHarness()
    const dock = applyDock(loaded, harness.react)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    harness.render(dock.component, props)
    await settle()

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    videoTab(renderDeep(harness, dock.component, props))!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫在跑' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await settle()

    // The task is still running upstream, so the entry offers a way out.
    const cancel = cancelButton(renderDeep(harness, dock.component, props))
    expect(cancel, 'a running video offered no way to cancel it').toBeDefined()
    cancel!.props.onClick!()

    // The next wait ends at once, and the entry says what happened.
    for (const timer of loaded.timers.splice(0)) timer()
    await settle()
    await settle()

    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(tree).toContain('generateVideoCancelled')
  })
})
