import { describe, expect, it } from 'vitest'
import { loadAdvisorDeps, mountAdvisor, type AdvisorDeps } from '../src/advisor/index.ts'
import { OMISSION_MARKER, serializeTranscript, type MessageLike } from '../src/advisor/transcript.ts'

/** A user message the way a session stores it. */
function userEvent(seq: number, text: string): unknown {
  return {
    seq,
    type: 'user/message',
    surfaceOp: 'append',
    data: { id: `u${seq}`, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
  }
}

/** An assistant message the way a session stores it. */
function assistantEvent(seq: number, text: string): unknown {
  return {
    seq,
    type: 'assistant/message',
    surfaceOp: 'append',
    data: {
      message: { id: `a${seq}`, role: 'assistant', content: [{ type: 'text', text }], source: { kind: 'model' } },
    },
  }
}

/** A tool result the way a session stores it. */
function toolResultEvent(seq: number, text: string, isError = false): unknown {
  return {
    seq,
    type: 'tool/result',
    surfaceOp: 'append',
    data: {
      message: {
        id: `t${seq}`,
        role: 'tool',
        toolCallId: `call-${seq}`,
        isError,
        content: [{ type: 'text', text }],
        source: { kind: 'tool' },
      },
    },
  }
}

/** A session exposing exactly what the advisor reads. */
function sessionOf(events: unknown[]): { id: string; snapshotEvents(): unknown[]; surface: { nodes: number[] } } {
  return { id: 'session-1', snapshotEvents: () => events, surface: { nodes: events.map((_event, index) => index) } }
}

/** A stream that answers with one text block and a clean stop. */
async function* adviceStream(text: string): AsyncGenerator<unknown> {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

/** A stream that ends with a provider failure. */
async function* failingStream(message: string): AsyncGenerator<unknown> {
  yield { type: 'finish', reason: { kind: 'error', failure: { code: 'provider_error', message } } }
}

/** The host pieces, as doubles: enough of each for the advisor to run. */
function depsOf(): AdvisorDeps {
  class Assembler {
    #blocks: { type: string; text?: string }[] = []
    push(chunk: unknown): void {
      const typed = chunk as { type?: string; block?: { type: string; text?: string } }
      if (typed.type === 'block-end' && typed.block !== undefined) this.#blocks.push(typed.block)
    }
    blocks(): readonly { type: string; text?: string }[] {
      return this.#blocks
    }
  }
  return {
    defineTool: (options: unknown) => {
      const typed = options as { name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }
      return { name: typed.name, execute: typed.execute }
    },
    BlockAssembler: Assembler,
    ReasoningEffortId: (id: string) => id,
    deriveEventMessage: (event: unknown) => {
      const data = (event as { data: { message?: unknown } }).data
      return (data.message ?? data) as MessageLike | null
    },
  }
}

/** A context recording what the advisor registers, answering with `streams` in order. */
function contextOf(streams: (() => AsyncGenerator<unknown>)[]) {
  const registered: { name: string; execute: (args: unknown, exec: unknown) => Promise<{ advice: string }> }[] = []
  const sections: { name: string; order: number; text: (context: { scope: unknown }) => string }[] = []
  const requests: {
    provider: string
    model: string
    reasoningEffort: string
    purpose: string
    system: string
    sessionId?: string
    messages: { content: { text: string }[] }[]
  }[] = []
  let visible = true
  const removed: string[] = []
  const tools = {
    register: (definition: (typeof registered)[number]) => {
      registered.push(definition)
      return () => { removed.push('tool') }
    },
    get: (name: string) => (visible ? registered.find(entry => entry.name === name) : undefined),
  }
  const systemPrompt = {
    section: (section: (typeof sections)[number]) => {
      sections.push(section)
      return () => { removed.push('section') }
    },
    getSectionOrder: () => 2800,
  }
  const llm = {
    stream: (options: (typeof requests)[number]) => {
      requests.push(options)
      const next = streams.shift()
      if (next === undefined) throw new Error('no stream left')
      return next()
    },
  }
  const ctx = { get: (name: string) => ({ tools, systemPrompt, llm } as Record<string, unknown>)[name] }
  return {
    ctx,
    registered,
    sections,
    requests,
    removed,
    hide: () => { visible = false },
  }
}

describe('serializeTranscript', () => {
  it('labels every role the advisor has to tell apart', () => {
    const { text } = serializeTranscript([
      { role: 'user', content: [{ type: 'text', text: 'fix the pagination' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'reading the file' }] },
      { role: 'tool', content: [{ type: 'text', text: 'page=2 returns 500' }] },
    ])
    expect(text).toContain('USER:\nfix the pagination')
    expect(text).toContain('AGENT:\nreading the file')
    expect(text).toContain('TOOL RESULT:\npage=2 returns 500')
  })

  it('marks a failed tool result as failed', () => {
    const { text } = serializeTranscript([{ role: 'tool', isError: true, content: [{ type: 'text', text: 'boom' }] }])
    expect(text).toContain('TOOL RESULT (failed)')
  })

  it('keeps the first user message and the tail, and says what was left out', () => {
    const messages: MessageLike[] = [
      { role: 'user', content: [{ type: 'text', text: 'the original request' }] },
      ...Array.from({ length: 40 }, (_value, index): MessageLike => ({
        role: 'assistant',
        content: [{ type: 'text', text: `step ${index} `.repeat(20) }],
      })),
    ]
    const { text, omitted } = serializeTranscript(messages, 400)
    expect(text.startsWith('USER:\nthe original request')).toBe(true)
    expect(text).toContain(OMISSION_MARKER)
    expect(text).toContain('step 39')
    expect(omitted).toBeGreaterThan(0)
  })

  it('leaves a conversation that fits alone', () => {
    const { text, omitted } = serializeTranscript([{ role: 'user', content: [{ type: 'text', text: 'short' }] }])
    expect(omitted).toBe(0)
    expect(text).toBe('USER:\nshort')
  })
})

describe('the advisor tool', () => {
  it('mounts nothing on a host without the services it needs', () => {
    const ctx = { get: () => undefined }
    expect(mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())).toBeUndefined()
  })

  it('registers one zero-parameter tool and its guidance', () => {
    const { ctx, registered, sections } = contextOf([])
    const handle = mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    expect(handle).toBeDefined()
    expect(registered).toHaveLength(1)
    expect(registered[0]!.name).toBe('advisor')
    expect(sections).toHaveLength(1)
    expect(sections[0]!.text({ scope: 'root' })).toContain('advisor')
  })

  it('offers no guidance to a scope that cannot see the tool', () => {
    const { ctx, sections, hide } = contextOf([])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    hide()
    expect(sections[0]!.text({ scope: 'child' })).toBe('')
  })

  it('sends the whole conversation to this plugin\'s own route and returns the advice', async () => {
    const { ctx, registered, requests } = contextOf([() => adviceStream('looks right')])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    const result = await registered[0]!.execute({}, {
      agent: { session: sessionOf([userEvent(0, 'add pagination'), assistantEvent(1, 'done')]) },
      signal: new AbortController().signal,
    })
    expect(result.advice).toBe('looks right')
    expect(requests[0]!.provider).toBe('minimaxcode')
    expect(requests[0]!.model).toBe('MiniMax-M4')
    expect(requests[0]!.reasoningEffort).toBe('high')
    expect(requests[0]!.purpose).toBe('minimaxcode-advisor')
    expect(requests[0]!.sessionId).toBe('session-1')
    expect(requests[0]!.messages[0]!.content[0]!.text).toContain('add pagination')
    expect(requests[0]!.messages[0]!.content[0]!.text).toContain('done')
  })

  it('retries with a trimmed transcript when the advisor refuses the first for length', async () => {
    const { ctx, registered, requests } = contextOf([
      () => failingStream('invalid params, context window exceeds limit (2013)'),
      () => adviceStream('trimmed advice'),
    ])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    // Long enough that the retry budget forces real trimming.
    const events = [
      userEvent(0, 'the original request'),
      ...Array.from({ length: 200 }, (_value, index) => assistantEvent(index + 1, `step ${index} `.repeat(200))),
    ]
    const result = await registered[0]!.execute({}, {
      agent: { session: sessionOf(events) },
      signal: new AbortController().signal,
    })
    expect(result.advice).toBe('trimmed advice')
    expect(requests).toHaveLength(2)
    expect(requests[1]!.messages[0]!.content[0]!.text.length)
      .toBeLessThan(requests[0]!.messages[0]!.content[0]!.text.length)
    expect(requests[1]!.messages[0]!.content[0]!.text).toContain(OMISSION_MARKER)
    expect(requests[1]!.messages[0]!.content[0]!.text).toContain('the original request')
  })

  it('reports an empty answer instead of returning nothing', async () => {
    const { ctx, registered } = contextOf([() => adviceStream('')])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    const result = await registered[0]!.execute({}, {
      agent: { session: sessionOf([userEvent(0, 'hello')]) },
      signal: new AbortController().signal,
    })
    expect(result.advice).toContain('returned no advice')
  })

  it('answers without advice when there is no calling agent', async () => {
    const { ctx, registered } = contextOf([])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    const result = await registered[0]!.execute({}, { signal: new AbortController().signal })
    expect(result.advice).toContain('unavailable')
  })

  it('never throws when the session cannot be read', async () => {
    const { ctx, registered } = contextOf([])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    const result = await registered[0]!.execute({}, {
      agent: { session: { id: 's', snapshotEvents: () => { throw new Error('log closed') }, surface: { nodes: [] } } },
      signal: new AbortController().signal,
    })
    expect(result.advice).toContain('could not be read')
  })

  it('stops when the caller cancels', async () => {
    const controller = new AbortController()
    controller.abort()
    const { ctx, registered } = contextOf([() => adviceStream('never read')])
    mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    const result = await registered[0]!.execute({}, {
      agent: { session: sessionOf([userEvent(0, 'hello')]) },
      signal: controller.signal,
    })
    expect(result.advice).toBe('Cancelled.')
  })

  it('takes the tool and its guidance away again when disposed', () => {
    const { ctx, removed } = contextOf([])
    const handle = mountAdvisor(ctx as never, { model: 'MiniMax-M4', effort: 'high' }, depsOf())
    expect(handle).toBeDefined()
    handle!.dispose()
    expect(removed).toEqual(['tool', 'section'])
  })
})

describe('loading the host pieces', () => {
  it('answers null on a host that does not ship them', async () => {
    // This repository's own dev tree installs the older DSH packages only, so
    // the advisor's packages are genuinely absent here — which is exactly the
    // host the plugin has to keep serving models on.
    const deps = await loadAdvisorDeps()
    expect(deps).toBeNull()
  })
})
