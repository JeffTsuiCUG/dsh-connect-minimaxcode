/**
 * MiniMax Code's advisor mode, served by the connect plugin itself.
 *
 * The desktop app implements the advisor as a zero-parameter tool the main
 * model calls at its own discretion: the whole conversation is forwarded to a
 * stronger model, and the advice comes back as the tool's result. DSH has no
 * advisor of its own, but it has every seam that implementation needs — a
 * model-visible tool registry, a system-prompt contribution, the session's
 * model-visible surface, and an LLM service that can be asked for one request
 * on a route of this plugin's choosing.
 *
 * It lives here rather than in a package of its own because everything it
 * needs is already here: the `minimaxcode` route it consults, the credential
 * that route is called with, and the catalog that says which model plays the
 * reviewer. A second package would have to reach back into this one for all
 * three.
 *
 * The host pieces it runs on are **loaded at mount time, not imported**: this
 * package's engine range admits hosts that predate the tool registry and the
 * session surface, and a static import would make the whole model provider
 * fail to load on one of them. A host that cannot supply them simply gets no
 * advisor.
 *
 * What this deliberately does not do: it does not review on a schedule. The
 * app's "periodic review" mode runs on the runtime's own step counter, and DSH
 * exposes no equivalent hook, so only the on-demand mode is offered.
 *
 * @module dsh-connect-minimaxcode/advisor
 */

import type { Context } from '@deepseek-ai/cordis'
import { MINIMAXCODE_PROVIDER_ID } from '../catalog.ts'
import {
  ADVISOR_GUIDANCE,
  ADVISOR_SYSTEM_PROMPT,
  ADVISOR_TOOL_DESCRIPTION,
  ADVISOR_TOOL_NAME,
  CANCELLED_TEXT,
  NO_TRANSCRIPT_TEXT,
  OVERFLOW_TEXT,
  TRUNCATED_NOTE,
  UNAVAILABLE_TEXT,
  failureText,
} from './prompt.ts'
import {
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_RETRY_MAX_CHARS,
  readConversation,
  serializeTranscript,
  type ContentBlockLike,
  type DeriveEventMessage,
  type SessionLike,
} from './transcript.ts'

/** What the plugin needs to know to mount the advisor. */
export interface AdvisorOptions {
  /** Model the advisor runs on. */
  model: string
  /** Reasoning effort the advisor runs at, as the catalog spells it. */
  effort: string
}

/** A mounted advisor; disposing it takes the tool and its guidance away. */
export interface AdvisorHandle {
  dispose(): void
}

/** A tool definition, as far as mounting and testing need to read it. */
export interface ToolDefinitionLike {
  readonly name: string
  execute(args: unknown, exec: { agent?: AgentLike; signal: AbortSignal }): Promise<unknown>
}

/** The streaming block assembler, as far as reading advice needs it. */
export interface BlockAssemblerLike {
  push(chunk: unknown): void
  blocks(): readonly ContentBlockLike[]
}

/** The calling agent, as far as the advisor reads it. */
export interface AgentLike {
  readonly session: SessionLike
}

/** The host pieces the advisor runs on. */
export interface AdvisorDeps {
  defineTool(options: unknown): ToolDefinitionLike
  BlockAssembler: new () => BlockAssemblerLike
  ReasoningEffortId(id: string): string
  deriveEventMessage: DeriveEventMessage
}

/** The tool registry, as far as the advisor uses it. */
interface ToolsServiceLike {
  register(definition: unknown): () => void
  get(name: string, scope: unknown): unknown
}

/** The system-prompt service, as far as the advisor uses it. */
interface SystemPromptServiceLike {
  section(section: {
    name: string
    order: number
    text: string | ((context: { scope: unknown }) => string)
  }): () => void
  getSectionOrder(name: string): number
}

/** The LLM service, as far as the advisor uses it. */
interface LlmServiceLike {
  stream(options: unknown): AsyncIterable<unknown>
}

/** Whole-call limit, matching the desktop app's own advisor timeout. */
export const ADVISOR_TIMEOUT_MS = 5 * 60 * 1000

/** Why a consultation could not produce advice. */
class AdvisorError extends Error {
  constructor(message: string, readonly overflow: boolean) {
    super(message)
    this.name = 'AdvisorError'
  }
}

/** One module, or `undefined` when this host does not have it. */
async function importModule(specifier: string): Promise<Record<string, unknown> | undefined> {
  try {
    return await import(specifier) as Record<string, unknown>
  } catch {
    return undefined
  }
}

/**
 * Load the host pieces the advisor runs on.
 *
 * The specifiers are passed as arguments rather than written inline so no
 * bundler can fold them into a static import: the whole point is that a host
 * without these packages still loads the model provider.
 *
 * @returns the pieces, or `null` when this host cannot supply them.
 */
export async function loadAdvisorDeps(): Promise<AdvisorDeps | null> {
  const [tools, llm, surface] = await Promise.all([
    importModule('@deepseek-ai/dsh-tools'),
    importModule('@deepseek-ai/dsh-llm'),
    importModule('@deepseek-ai/dsh-session/surface'),
  ])
  const defineTool = tools?.['defineTool']
  const BlockAssembler = llm?.['BlockAssembler']
  const ReasoningEffortId = llm?.['ReasoningEffortId']
  const deriveEventMessage = surface?.['deriveEventMessage']
  if (typeof defineTool !== 'function'
    || typeof BlockAssembler !== 'function'
    || typeof ReasoningEffortId !== 'function'
    || typeof deriveEventMessage !== 'function') {
    return null
  }
  return {
    defineTool: defineTool as AdvisorDeps['defineTool'],
    BlockAssembler: BlockAssembler as AdvisorDeps['BlockAssembler'],
    ReasoningEffortId: ReasoningEffortId as AdvisorDeps['ReasoningEffortId'],
    deriveEventMessage: deriveEventMessage as DeriveEventMessage,
  }
}

/** Whether an upstream failure says the request was too long for the model. */
function isOverflowMessage(message: string): boolean {
  return /context window|exceeds limit|too long|too large|prompt is too long|\b2013\b/iu.test(message)
}

/** Whether a thrown failure means the transcript has to be trimmed. */
function isOverflow(error: unknown): boolean {
  if (error instanceof AdvisorError) return error.overflow
  const message = error instanceof Error ? error.message : String(error)
  return isOverflowMessage(message)
}

/** The first line of a failure, short enough for a tool result. */
function shortReason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const firstLine = text.split(/\r?\n/u).find(line => line.trim().length > 0)?.trim()
  if (firstLine === undefined) return 'the request failed'
  return firstLine.length > 200 ? `${firstLine.slice(0, 199)}…` : firstLine
}

/** One stream chunk, as far as reading advice needs it. */
interface ChunkLike {
  readonly type?: string
  readonly reason?: { readonly kind?: string; readonly failure?: { readonly code?: string; readonly message?: string } }
}

/**
 * Consume one advisor response and return the advice it wrote.
 *
 * Reasoning blocks are allowed and ignored; the advice is whatever text the
 * model produced. A stream that ends without a finish chunk is a failure
 * rather than a short answer, so a truncated connection cannot be mistaken
 * for advice.
 */
async function readAdvice(
  stream: AsyncIterable<unknown>,
  deps: AdvisorDeps,
): Promise<{ text: string; truncated: boolean }> {
  const assembler = new deps.BlockAssembler()
  let finished = false
  let truncated = false
  for await (const raw of stream) {
    const chunk = raw as ChunkLike
    assembler.push(raw)
    if (chunk.type !== 'finish') continue
    finished = true
    const reason = chunk.reason
    if (reason?.kind === 'error' || reason?.kind === 'aborted') {
      const code = reason.failure?.code ?? 'unknown'
      const message = reason.failure?.message ?? 'the advisor request failed'
      throw new AdvisorError(`${reason.kind} ${code}: ${message}`, isOverflowMessage(message))
    }
    if (reason?.kind === 'max-tokens') truncated = true
  }
  if (!finished) throw new AdvisorError('the advisor stream ended without a finish chunk', false)
  const text = assembler.blocks()
    .map(block => (block.type === 'text' ? block.text ?? '' : ''))
    .join('')
    .trim()
  if (text.length === 0) {
    throw new AdvisorError('the advisor model returned an empty response', false)
  }
  return { text, truncated }
}

/**
 * Ask the advisor model once.
 *
 * The request goes through the host's LLM service rather than the gateway
 * directly, so the route, the credential and this plugin's own request
 * projection are the ones the main model already uses. Its cost is counted
 * like any other request — unlike the desktop app, where an advisor call
 * stays out of the main session's token totals.
 */
async function consult(
  llm: LlmServiceLike,
  agent: AgentLike,
  transcript: string,
  options: AdvisorOptions,
  deps: AdvisorDeps,
  signal: AbortSignal,
): Promise<{ text: string; truncated: boolean }> {
  return readAdvice(llm.stream({
    provider: MINIMAXCODE_PROVIDER_ID,
    model: options.model,
    reasoningEffort: deps.ReasoningEffortId(options.effort),
    system: ADVISOR_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: [{ type: 'text', text: transcript }] }],
    sessionId: agent.session.id,
    purpose: 'minimaxcode-advisor',
    signal,
  }), deps)
}

/**
 * Run one consultation and turn every way it can end into advice text.
 *
 * Nothing here throws: a failed consultation must leave the main model able
 * to carry on, which is what the desktop app's own settlement texts do.
 */
async function advise(
  llm: LlmServiceLike,
  agent: AgentLike,
  options: AdvisorOptions,
  deps: AdvisorDeps,
  signal: AbortSignal,
): Promise<string> {
  if (signal.aborted) return CANCELLED_TEXT
  let messages
  try {
    messages = readConversation(agent.session, deps.deriveEventMessage)
  } catch (error) {
    return failureText(`the conversation could not be read: ${shortReason(error)}`)
  }
  if (messages.length === 0) return NO_TRANSCRIPT_TEXT

  const first = serializeTranscript(messages, TRANSCRIPT_MAX_CHARS)
  if (first.text.length === 0) return NO_TRANSCRIPT_TEXT
  try {
    const advice = await consult(llm, agent, first.text, options, deps, signal)
    return advice.truncated ? `${advice.text}${TRUNCATED_NOTE}` : advice.text
  } catch (error) {
    if (signal.aborted) return CANCELLED_TEXT
    if (!isOverflow(error)) return failureText(shortReason(error))
  }

  // The advisor refused the whole conversation for length: retry once with the
  // first user message and the most recent entries, as the desktop app does.
  const retry = serializeTranscript(messages, TRANSCRIPT_RETRY_MAX_CHARS)
  try {
    const advice = await consult(llm, agent, retry.text, options, deps, signal)
    return advice.truncated ? `${advice.text}${TRUNCATED_NOTE}` : advice.text
  } catch (error) {
    if (signal.aborted) return CANCELLED_TEXT
    if (isOverflow(error)) return OVERFLOW_TEXT
    return failureText(shortReason(error))
  }
}

/**
 * Mount the advisor tool and its guidance.
 *
 * Every service is read optionally: this plugin's first job is serving
 * models, and a host that offers no tool registry must keep getting models
 * rather than a plugin that refused to load.
 *
 * @param ctx - Service container.
 * @param options - the model and effort the advisor runs at.
 * @param deps - the host pieces, from {@link loadAdvisorDeps}.
 * @returns a handle that unmounts both, or `undefined` when the host offers
 *   neither service.
 */
export function mountAdvisor(ctx: Context, options: AdvisorOptions, deps: AdvisorDeps): AdvisorHandle | undefined {
  const tools = ctx.get('tools') as ToolsServiceLike | undefined
  const systemPrompt = ctx.get('systemPrompt') as SystemPromptServiceLike | undefined
  const llm = ctx.get('llm') as LlmServiceLike | undefined
  if (tools === undefined || systemPrompt === undefined || llm === undefined) return undefined

  const definition = deps.defineTool({
    name: ADVISOR_TOOL_NAME,
    description: ADVISOR_TOOL_DESCRIPTION,
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { advice: { type: 'string', required: true } },
      },
      render: (_args: unknown, value: { advice: string }) => [{ type: 'text', text: value.advice }],
      presentationMeta: (_args: unknown, value: { advice: string }) => ({ advice: value.advice.slice(0, 200) }),
    },
    timeoutMs: ADVISOR_TIMEOUT_MS,
    isConcurrencySafe: () => false,
    execute: async (_args: unknown, exec: { agent?: AgentLike; signal: AbortSignal }) => {
      const agent = exec.agent
      if (agent === undefined) return { advice: UNAVAILABLE_TEXT }
      return { advice: await advise(llm, agent, options, deps, exec.signal) }
    },
  })

  const unregister = tools.register(definition)
  const removeSection = systemPrompt.section({
    name: `tool:${ADVISOR_TOOL_NAME}`,
    // Right after the subagent guidance: both are "ask someone else" tools.
    order: systemPrompt.getSectionOrder('TOOL_SUBAGENT') + 50,
    text: context => (tools.get(ADVISOR_TOOL_NAME, context.scope) === definition ? ADVISOR_GUIDANCE : ''),
  })

  return {
    dispose(): void {
      unregister()
      removeSection()
    },
  }
}
