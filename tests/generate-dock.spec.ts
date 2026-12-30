/**
 * The image dock in the composer tool row.
 *
 * The dock generates a picture and hands it to the conversation. Which door
 * it uses depends on what the host offers, and the host hands over the
 * session through the slot's own injection — the slot is session-scoped, so
 * its injection receives the session it belongs to. A dock that looked for
 * the session elsewhere would find nothing, and the picture would never
 * arrive; these cases therefore drive the dock exactly the way the host
 * does, through the injected props.
 *
 * Nothing here reaches the network: every fetch is a stub.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const CLIENT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js')

/** A one-pixel JPEG, as the upstream would answer with. */
const PIXEL_JPEG =
  'data:image/jpeg;base64,/9j/4QTsRXhpZgAATAAAACAgIAAAEAAQMABAFBAAAABQAAAAcAAABBBAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='

/** The status document that keeps the dock switched on. */
const DOCK_ON = { ok: true, showGenerateDock: true }

interface Slot {
  options: { name?: string; id?: string; key?: string; order?: number; inject?: (sessionId?: string) => Record<string, unknown> }
  component: (props: unknown) => unknown
}

interface Loaded {
  registrations: { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
  fetchCount: number
  requests: { url: string; method: string; body?: string }[]
}

interface Harness {
  react: Record<string, unknown>
  /** The harness for the component a gate returns, created on first use. */
  child?: Harness
  render(component: (props: unknown) => unknown, props: unknown): unknown
}

/** A React stand-in that keeps state between renders. */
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
    // The credit pill gate reads its effective provider through this hook.
    // This synchronous stand-in only reads the snapshot; subscription behaviour
    // is covered by pill-provider-gate.spec.ts.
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

/** Load the built artifact the way the host's loader does. */
function loadClient(
  answer: unknown = { ok: true, dataUrl: PIXEL_JPEG, mediaType: 'image/jpeg' },
  status: unknown = DOCK_ON,
): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], fetchCount: 0, requests: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      loaded.fetchCount += 1
      loaded.requests.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body })
      // The picture comes from the generation route; everything else — the
      // status the gate reads, the capability report — is answered as status.
      const isPicture = String(url).includes('/generate')
      return { ok: true, json: async () => (isPicture ? answer : status) }
    },
    setInterval: () => 0,
    clearInterval: () => {},
    // The browser globals the draft path needs.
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
 * The gate and what it returns are two components, and each one's hooks
 * start from its own first slot, so the child is rendered by a harness of
 * its own — kept on the parent, so the dock's state survives between renders.
 */
function renderDeep(
  harness: Harness,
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

/**
 * Start the status read the gate waits for, and let it land.
 *
 * The entry is registered behind a gate that reads the switch from the status
 * document, and a status read is asynchronous: the first render starts it and
 * returns nothing, and every later render sees the answer. That is the same
 * sequence a real render goes through, so the cases do it too.
 */
async function ready(
  harness: Harness,
  component: (props: unknown) => unknown,
  props: unknown,
): Promise<void> {
  harness.render(component, props)
  await settle()
}

/** Apply the client with the services a dock needs, and return the dock. */
function applyDock(loaded: Loaded, harness: Harness, sessions?: unknown): Slot {
  loaded.registrations[0]!.factory(() => harness.react).apply({
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (options: Slot['options'], component: (props: unknown) => unknown) => {
        loaded.slots.push({ options, component })
        return () => {}
      },
    },
    locale: { register: () => {}, bind: () => (key: string) => key },
    ...(sessions === undefined ? {} : { sessions }),
    effect: (effect: () => unknown) => effect(),
  })
  return dockOf(loaded)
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

/** The clickable that runs the generation, not the one that closes the dock. */
function runButton(node: unknown): { props: { onClick?: () => void } } | undefined {
  return clickables(node).find(element => {
    const text = JSON.stringify(element)
    return text.includes('generateRun') || text.includes('generateRunning')
  })
}

/** The dock among the registered slots. */
function dockOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.id === 'minimax-generate')
  expect(slot, 'the image dock was not registered').toBeDefined()
  return slot!
}

/** A session face that records what it was asked to send. */
function sessionFace(sent: unknown[][]) {
  return {
    binding: (id: string) => ({
      session: {
        prompt: async (content: unknown[], mode: string, _signal?: AbortSignal, requestId?: string) => {
          sent.push([content, mode, requestId])
          return { ok: true }
        },
      },
    }),
  }
}

/** A conversation that only offers drafts, plus the input box's own channel. */
function draftFace(created: { id: string }[], added: string[][]) {
  return {
    scope: (id: string) => ({
      get: (key: string) => key === 'conversation'
        ? {
            createDrafts: (_sessionId: string, files: unknown[]) => {
              created.push(...files.map((_, index) => ({ id: `draft-${index}` })))
              return created
            },
          }
        : undefined,
    }),
  }
}

describe('the image dock', () => {
  it('is registered in the composer tool row beside the balance', () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    expect(dock.options.name).toBe('conversation.input.left')
  })

  it('declares the sessions service it needs to reach the conversation', () => {
    const loaded = loadClient()
    const plugin = loaded.registrations[0]!.factory(() => reactHarness().react)
    expect(plugin.inject).toContain('sessions')
  })

  it('takes the session from the slot injection, the way the host hands it over', () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    // The slot is session-scoped, so its injection receives the session.
    const injected = dock.options.inject?.('session-42')
    expect(injected).toBeDefined()
    expect(injected?.sessionId).toBe('session-42')
  })

  it('stays out of the composer until it is switched on', async () => {
    const loaded = loadClient(undefined, { ok: true })
    const harness = reactHarness()
    const dock = applyDock(loaded, harness)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)
    // Nothing is switched on, so the composer gets no entry at all.
    expect(renderDeep(harness, dock.component, props)).toBeNull()
  })

  it("stays out while another connector's model is in effect", async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const dock = applyDock(loaded, harness)
    const props = {
      ...dock.options.inject?.('session-1'),
      t: (key: string) => key,
      useProjection: () => ({ next: { provider: 'other-connector', model: 'other-model' } }),
    }

    await ready(harness, dock.component, props)
    // The entry spends this account's allowance, so it belongs to this
    // provider: with another one selected there is nothing to offer.
    expect(renderDeep(harness, dock.component, props)).toBeNull()
  })

  it('sends the generated picture to the conversation as a turn', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    const sent: unknown[][] = []
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      sessions: sessionFace(sent),
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    // The props are the ones the host's injection produced.
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)

    const collapsed = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(collapsed).toContain('generateToChat')

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    // The plugin's own route was asked for the picture.
    const request = loaded.requests.find(entry => entry.url.includes('/generate'))
    expect(request, 'the dock never asked for a picture').toBeDefined()
    expect(request?.method).toBe('POST')
    expect(request?.body).toContain('一只橘猫')
    expect(request?.body).toContain('"kind":"image"')

    // And the picture reached the conversation as the content of a turn.
    expect(sent).toHaveLength(1)
    const [content, mode] = sent[0]!
    expect(mode).toBe('queue')
    const parts = content as { type: string; mediaType?: string; data?: string; text?: string }[]
    expect(parts[0]?.type).toBe('image')
    expect(parts[0]?.mediaType).toBe('image/jpeg')
    // The data is the raw base64, without the data-url prefix.
    expect(parts[0]?.data?.startsWith('/9j/')).toBe(true)
    expect(parts[0]?.data).not.toContain('data:')
    expect(parts[1]?.type).toBe('text')
    expect(parts[1]?.text).toBe('一只橘猫')
  })

  it('falls back to the input box when the host offers no way to send', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    const created: { id: string }[] = []
    const added: string[][] = []
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      sessions: draftFace(created, added),
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    const props = {
      ...dock.options.inject?.('session-1'),
      t: (key: string) => key,
      inputActions: { addAttachments: (ids: string[]) => { added.push(ids) } },
    }

    await ready(harness, dock.component, props)

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    // The picture became a draft in the input box instead of a sent message.
    expect(created).toHaveLength(1)
    expect(added).toHaveLength(1)
    expect(added[0]).toEqual(['draft-0'])
    // The picture's arrival is the feedback: it is in the input box now.
    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(tree).not.toContain('generateSendFailed')
  })

  it('says so when the host offers no session to send to', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    // The message now names the missing piece rather than one blanket failure.
    expect(tree).toContain('generateNoSessions')
  })

  it('reports what the host offers it, so a failure names the missing piece', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      // A host that offers the sessions service but no session for this one.
      sessions: { binding: () => undefined, scope: () => undefined },
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)
    // The dock mounts once the status says it is switched on, and it reports
    // what the host offers as it mounts.
    renderDeep(harness, dock.component, props)
    await new Promise(resolve => setTimeout(resolve, 20))

    // The report went to the plugin's own route, so it can be read from the
    // status document rather than only from the screen that hit the problem.
    const report = loaded.requests.find(entry => entry.url.includes('/capability'))
    expect(report, 'the dock never reported what the host offers').toBeDefined()
    const findings = JSON.parse(decodeURIComponent(report!.url.split('report=')[1] ?? '{}')) as Record<string, string>
    expect(findings.sessionId).toBe('present')
    expect(findings.sessionsService).toBe('present')
    // This host has no binding and no scope for the session.
    expect(findings.binding).toBe('missing')
    expect(findings.scope).toBe('missing')
    expect(findings.inputActions).toBe('missing')
  })

  it('names the missing piece when the host gives no session at all', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    // A host that names no session at all.
    const props = { t: (key: string) => key }

    await ready(harness, dock.component, props)

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({ target: { value: '一只橘猫' } })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(tree).toContain('generateNoSession')
  })
})

/**
 * A session face that reads `this` the way the host's own session does.
 *
 * The host's `Session.prompt` reaches the gateway through `this.remote`, so a
 * call that loses its receiver cannot work. The face below therefore reads
 * `this.remote` exactly as the host does — which is what makes it able to
 * catch a dock that takes the method off the session and calls it unbound.
 */
function boundSessionFace(sent: unknown[][]) {
  const remote = {
    session: {
      prompt: async (
        request: { requestId?: string; content: unknown[]; mode: string },
      ) => {
        sent.push([request.content, request.mode, request.requestId])
        return { accepted: true }
      },
    },
  }
  const session = {
    remote,
    async prompt(
      content: unknown[],
      mode: string,
      _signal?: AbortSignal,
      requestId?: string,
    ) {
      // Reading `this.remote` is the point: an unbound call throws here.
      const result = await this.remote.session.prompt({
        requestId,
        content,
        mode,
      })
      return { ok: true, value: result }
    },
    beginSubmission(input: { mode: string; text: string }) {
      submissions.push(input)
      return { requestId: `req-${submissions.length}` }
    },
  }
  const submissions: { mode: string; text: string }[] = []
  return {
    submissions,
    face: {
      binding: () => ({ session }),
    },
  }
}

describe('the image dock sends through the session it was given', () => {
  it('calls prompt with the session as its receiver', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    const sent: unknown[][] = []
    const { face } = boundSessionFace(sent)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      sessions: face,
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({
      target: { value: '一只橘猫' },
    })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    // The picture reached the conversation, which means the call kept its
    // receiver: the host's session reads `this.remote` to send it.
    expect(sent).toHaveLength(1)
    const [content, mode] = sent[0]!
    expect(mode).toBe('queue')
    const parts = content as { type: string }[]
    expect(parts[0]?.type).toBe('image')
    expect(parts[1]?.type).toBe('text')
  })

  it('registers a submission echo and sends the identity it minted', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    const sent: unknown[][] = []
    const { face, submissions } = boundSessionFace(sent)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      sessions: face,
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({
      target: { value: '一只橘猫' },
    })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    // The host shows the sent picture as this turn's message only when the
    // prompt carries the identity that `beginSubmission` minted.
    expect(submissions).toHaveLength(1)
    expect(submissions[0]?.mode).toBe('queue')
    expect(submissions[0]?.text).toBe('一只橘猫')
    const [, , requestId] = sent[0]!
    expect(requestId).toBe('req-1')
  })

  it('says the picture did not arrive when the host refuses the prompt', async () => {
    const loaded = loadClient()
    const harness = reactHarness()
    const plugin = loaded.registrations[0]!.factory(() => harness.react)
    plugin.apply({
      slots: {
        inject: (_name: string, register: () => unknown) => register(),
        register: (options: Slot['options'], component: (props: unknown) => unknown) => {
          loaded.slots.push({ options, component })
          return () => {}
        },
      },
      locale: { register: () => {}, bind: () => (key: string) => key },
      sessions: {
        binding: () => ({
          session: {
            prompt: async () => ({ ok: false }),
          },
        }),
      },
      effect: (effect: () => unknown) => effect(),
    })
    const dock = dockOf(loaded)
    const props = { ...dock.options.inject?.('session-1'), t: (key: string) => key }

    await ready(harness, dock.component, props)

    clickables(renderDeep(harness, dock.component, props))[0]!.props.onClick!()
    fields(renderDeep(harness, dock.component, props))[0]!.props.onChange!({
      target: { value: '一只橘猫' },
    })
    runButton(renderDeep(harness, dock.component, props))!.props.onClick!()
    await new Promise(resolve => setTimeout(resolve, 20))

    // A refused prompt resolves with `{ ok: false }` rather than throwing, so
    // the dock has to read the outcome instead of assuming it worked.
    const tree = JSON.stringify(renderDeep(harness, dock.component, props))
    expect(tree).toContain('generateSendFailed')
  })
})
