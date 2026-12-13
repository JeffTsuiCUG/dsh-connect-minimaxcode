/**
 * Turning the calling agent's conversation into the one text message the
 * advisor model reads.
 *
 * The desktop app forwards the conversation the same way: a serialized
 * transcript, not the raw provider messages. That is what makes a long
 * conversation safe to trim — a raw message list cannot be cut in the middle
 * without orphaning a tool result from its call, while a transcript can.
 *
 * The shapes here are the plugin's own structural view of a host message, and
 * {@link DeriveEventMessage} is supplied by the caller rather than imported:
 * the advisor runs only on hosts new enough to have the session surface, and
 * this package must still load on the older ones its engine range allows.
 *
 * @module dsh-connect-minimaxcode/advisor/transcript
 */

/** One content block, as far as the transcript needs to read it. */
export interface ContentBlockLike {
  readonly type: string
  readonly text?: string
  readonly name?: string
  readonly arguments?: string
  readonly toolName?: string
}

/** One conversation message, as far as the transcript needs to read it. */
export interface MessageLike {
  readonly role: string
  readonly content: readonly ContentBlockLike[]
  readonly isError?: boolean
}

/** The session surface the transcript is read from. */
export interface SessionLike {
  /** Session identity the host stamps on a request; absent on a bare test double. */
  readonly id?: string
  snapshotEvents(): readonly unknown[]
  readonly surface: { readonly nodes: readonly number[] }
}

/** The host's own event-to-message projection, injected at mount time. */
export type DeriveEventMessage = (event: unknown, projected?: unknown) => MessageLike | null

/** One serialized conversation entry, before it is joined into the transcript. */
interface Entry {
  /** Role label the advisor reads. */
  readonly label: string
  /** The entry's text. */
  readonly text: string
  /** Whether this is the first user message, which is never dropped. */
  readonly firstUser: boolean
}

/** Marker the advisor prompt tells the reviewer to expect. */
export const OMISSION_MARKER = '[Earlier messages were left out here.]'

/** Longest transcript sent on the first attempt, in characters. */
export const TRANSCRIPT_MAX_CHARS = 600_000

/** Longest transcript sent after the advisor refused the first one for length. */
export const TRANSCRIPT_RETRY_MAX_CHARS = 120_000

/** A block rendered as plain text, or `undefined` when it carries no text. */
function renderBlock(block: ContentBlockLike): string | undefined {
  switch (block.type) {
    case 'text':
      return block.text
    case 'reasoning':
      // The advisor prompt says this may be wrong and is not verified fact.
      return `<prev_model_think>\n${block.text ?? ''}\n</prev_model_think>`
    case 'tool-call':
      return `TOOL CALL ${block.name ?? '?'}(${block.arguments ?? ''})`
    case 'tool-addition':
      return `TOOL ADDED ${block.toolName ?? '?'}`
    case 'tool-removal':
      return `TOOL REMOVED ${block.toolName ?? '?'}`
    case 'image':
      return '[an image was attached here and does not reach you]'
    case 'file':
      return '[a file was attached here and does not reach you]'
    default:
      // An unknown block is named rather than dropped, so a newer block type
      // cannot silently vanish from the transcript.
      return `[${block.type} block]`
  }
}

/** One message rendered as a labeled entry, or `undefined` when it carries nothing. */
function entryFor(message: MessageLike): Entry | undefined {
  const parts = message.content
    .map(renderBlock)
    .filter((part): part is string => part !== undefined && part.length > 0)
  if (parts.length === 0) return undefined
  const text = parts.join('\n')
  switch (message.role) {
    case 'system':
      return { label: 'AGENT INSTRUCTIONS', text, firstUser: false }
    case 'developer':
      return { label: 'AGENT CONTEXT', text, firstUser: false }
    case 'user':
      return { label: 'USER', text, firstUser: true }
    case 'assistant':
      return { label: 'AGENT', text, firstUser: false }
    case 'tool':
      return {
        label: message.isError === true ? 'TOOL RESULT (failed)' : 'TOOL RESULT',
        text,
        firstUser: false,
      }
    default:
      return undefined
  }
}

/**
 * Read the calling agent's model-visible conversation, in order.
 *
 * Surface nodes are the session's own validated fold, so a compacted range is
 * already replaced and a dropped message is already gone; the events are read
 * whole because no paged reader exposes them yet.
 */
export function readConversation(session: SessionLike, deriveEventMessage: DeriveEventMessage): MessageLike[] {
  const events = session.snapshotEvents()
  const messages: MessageLike[] = []
  for (const seq of session.surface.nodes) {
    const event = events[seq]
    if (event === undefined) continue
    const message = deriveEventMessage(event)
    if (message !== null) messages.push(message)
  }
  return messages
}

/**
 * Serialize a conversation into one transcript.
 *
 * Over the budget, the first user message and the most recent entries are
 * kept and a marker says where the rest was left out — the same shape the
 * desktop app sends, and the reason its prompt tells the reviewer not to
 * conclude anything from a gap.
 *
 * @param messages - the conversation, oldest first.
 * @param maxChars - the transcript's character budget.
 * @returns the transcript text, and how many entries were left out.
 */
export function serializeTranscript(
  messages: readonly MessageLike[],
  maxChars = TRANSCRIPT_MAX_CHARS,
): { text: string; omitted: number } {
  const entries = messages
    .map(entryFor)
    .filter((entry): entry is Entry => entry !== undefined)

  const firstUserIndex = entries.findIndex(entry => entry.firstUser)
  const rendered = entries.map(entry => `${entry.label}:\n${entry.text}`)
  const joined = rendered.join('\n\n')
  if (joined.length <= maxChars) return { text: joined, omitted: 0 }

  // Keep the first user message plus as much of the tail as the budget allows.
  const head = firstUserIndex === -1 ? [] : [rendered[firstUserIndex]!]
  let used = head.join('\n\n').length
  const tail: string[] = []
  for (let index = entries.length - 1; index > firstUserIndex; index -= 1) {
    const candidate = rendered[index]!
    const cost = candidate.length + 2
    if (used + cost > maxChars) break
    tail.unshift(candidate)
    used += cost
  }

  const kept = head.length + tail.length
  const omitted = entries.length - kept
  const parts = [
    ...head,
    ...omitted > 0 ? [OMISSION_MARKER] : [],
    ...tail,
  ]
  return { text: parts.join('\n\n'), omitted }
}
