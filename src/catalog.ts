/**
 * The MiniMax model catalog, read live from the desktop app's own endpoint.
 *
 * `GET /mavis/api/v1/models` returns every provider with per-model capability
 * declarations — context limits, tool-call support, reasoning, modalities —
 * behind a short TTL. The plugin fetches it rather than hardcoding a list, so a
 * model added upstream appears without a plugin release, and a model retired
 * upstream disappears on its own.
 *
 * @module dsh-connect-minimaxcode/catalog
 */

import { isDeepStrictEqual } from 'node:util'
import { catalogUrl, type Credential, type MinimaxRegion } from './auth.ts'

/**
 * The capability limits upstream declares for one model.
 *
 * Upstream publishes these per model since the 2026-12-03 catalog refresh, and
 * they are the numbers the gateway enforces: a request that carries more
 * attachments, or a larger inline image, than the model declares is refused.
 * The plugin's own image budget (20MiB, 2048px) is a *transport* limit; these
 * are the model's, and the smaller of the two is what a request may use.
 */
export interface ModelCapabilities {
  /** How many attachments one request may carry. */
  maxAttachmentsCount?: number
  /** The largest inline image, in bytes. */
  maxImageBytesInline?: number
  /** The largest inline video, in bytes. */
  maxVideoBytesInline?: number
  /** The largest request body, in bytes. */
  maxRequestBodyBytes?: number
  /** Whether the model accepts files uploaded through the files API. */
  supportFilesApi?: boolean
  /** Where a file is uploaded, when the files API is supported. */
  filesApiUploadEndpoint?: string
  /**
   * How many images one request may carry.
   *
   * Upstream added this beside the attachment limits (the app's own catalog
   * declares 20 for the models it ships). It is a *per-request image ceiling*
   * and is not the same number as {@link maxAttachmentsCount}: an attachment
   * may be a video or a file, so the two limits apply to different things and
   * both are enforced.
   */
  maxImagesPerRequest?: number
  /**
   * Whether the model accepts a JSON-object response format.
   *
   * Declared per model since the 3.1.23 app; the plugin reports it rather than
   * acting on it, because the host — not this plugin — decides the response
   * format a request asks for.
   */
  supportJsonObjectOutput?: boolean
}

/**
 * The thinking request forms upstream declares for one model.
 *
 * The catalog lists the forms the desktop app itself offers, e.g.
 * `{"none-thinking": {"thinking": {"type": "disabled"}},
 *   "thinking": {"thinking": {"type": "adaptive"}}}`.
 *
 * The *adaptive* form is the one that matters here: it is what upstream now
 * asks for, and it is the form that carries a reasoning effort. The presence of
 * the disabled form is deliberately not treated as permission — the gateway
 * refuses it for a model whose `thinking_config.mode` is `forced_on`, which
 * upstream states separately and which the plugin honours.
 */
export interface ThinkingVariants {
  /** Upstream accepts `thinking: {type: "adaptive"}`. */
  adaptive: boolean
  /** Upstream lists a form that turns reasoning off. */
  noneThinking: boolean
}

/**
 * The thinking modes upstream declares in `thinking_config.mode`.
 *
 * The app's own reader accepts exactly these four and drops the field for
 * anything else (measured in the 3.1.23 app on 2026-12-04), so a mode this
 * plugin does not know is read as "upstream said nothing" rather than guessed
 * at.
 *
 * - `switchable` — reasoning may be turned on and off.
 * - `forced_on` — reasoning is mandatory; a disabled form is refused.
 * - `forced_off` — reasoning must stay off; an enabled form is refused.
 * - `hidden` — no thinking control is offered at all, and reasoning follows
 *   the model's own `reasoning` flag at upstream's default effort.
 */
export type ThinkingMode = 'switchable' | 'forced_on' | 'forced_off' | 'hidden'

/** One model as the upstream describes it. */
export interface CatalogModel {
  id: string
  name: string
  contextWindow: number
  maxOutputTokens?: number
  /** Whether the model accepts tool definitions and emits `tool_use`. */
  toolCall: boolean
  /** Whether the model emits reasoning blocks. */
  reasoning: boolean
  /** Input modalities, e.g. `text`, `image`, `video`. */
  inputModalities: string[]
  /** Whether the model accepts images at all. */
  attachment: boolean
  /** The capability limits upstream declares for this model. */
  capabilities?: ModelCapabilities
  /** The thinking request forms upstream declares for this model. */
  variants?: ThinkingVariants
  /** Upstream's default reasoning effort, when it names one. */
  defaultEffort?: string
  /** Whether upstream marks this model as the one it recommends. */
  recommended?: boolean
  /** Upstream's hint for each context window it offers, e.g. `higher_usage`. */
  contextWindowHints?: Record<string, string>
  /**
   * Whether reasoning can be turned off for this model.
   *
   * Upstream states it per model in `thinking_config.mode`: a `switchable`
   * model accepts `thinking: {type: "disabled"}`, a `forced_on` model refuses
   * it with `400 ... requires adaptive thinking` (both measured against the live
   * gateway on 2026-11-10). Absent means upstream did not say, which is read as
   * "reasoning is mandatory".
   *
   * This is the derived, two-valued view kept for the models that only ever
   * said one of those two things; {@link thinkingMode} is the full answer and
   * is what the adapter decides on.
   */
  reasoningOptional?: boolean
  /**
   * Upstream's own `thinking_config.mode`, when it names one this plugin knows.
   *
   * Read since the 3.1.23 app added `forced_off` and `hidden` to the two modes
   * that were there before: treating both as "reasoning is mandatory" would be
   * wrong in opposite directions, so the mode itself is carried.
   */
  thinkingMode?: ThinkingMode
  /**
   * Upstream's `thinking_config.default_value`, when it says one.
   *
   * The app accepts only the *strings* `'true'` and `'false'` here and reads a
   * `switchable` model's default reasoning state from it, so anything else is
   * left unread rather than coerced.
   */
  thinkingDefault?: boolean
  /**
   * The reasoning effort levels upstream declares (`effort_options`).
   *
   * Upstream publishes these per model since the 2026-12-03 catalog refresh,
   * e.g. `["default", "low", "medium", "high", "xhigh", "max"]`. They are
   * acted on: the adapter turns them into pi-ai's level map, so the host
   * offers exactly the levels the gateway declares and no others. The names
   * are kept as upstream spells them, so a level the plugin does not know can
   * still be recognised and passed through.
   */
  effortLevels?: string[]
  /** Upstream's own free-text hint for the model, when it sends one. */
  hint?: string
  /**
   * Upstream's `options.reasoningSummary`, when it sends one.
   *
   * Reported, not applied: it describes how reasoning is summarised in the
   * answer, and pi-ai carries that on a per-request option the plugin's
   * profile does not reach.
   */
  reasoningSummary?: string
}

/** The provider block this plugin serves. */
export const MINIMAX_PROVIDER_ID = 'minimax'

/** Provider id registered with DSH, distinct from the upstream one. */
export const MINIMAXCODE_PROVIDER_ID = 'minimaxcode'

/**
 * Used when the catalog cannot be fetched, so the picker still offers the
 * models the desktop app is known to ship.
 *
 * Deliberately small and conservative: a fallback entry overstates nothing we
 * could not confirm. Last verified against the live catalog on 2026-12-13,
 * when upstream served four models in the order `MiniMax-M4`,
 * `DeepSeek-Flash`, `MiniMax-M3.1-Flash`, `MiniMax-M3` — the M Plan
 * subscription gained a self-hosted DeepSeek model that day, and the list
 * follows upstream's own `model_order` so the fallback picks in the order the
 * live answer would.
 *
 * The window is 1,000,000 rather than the 400,000 or 512,000 the upstream
 * `limit` block reports: those are the billing tier boundaries, and the
 * gateway itself was measured serving 946,206 tokens before refusing
 * ~1,050,000 with `invalid params, context window exceeds limit (2013)`.
 *
 * The reasoning modes are the upstream ones measured on 2026-12-13: `M3` is
 * `switchable` and accepts `thinking: {type: "disabled"}`, while
 * `DeepSeek-Flash`, `M3.1-Flash` and `M4` are `forced_on` and refuse it with
 * `400 ... requires adaptive thinking`. Encoding them here keeps the fallback
 * honest about what the gateway accepts even when no catalog could be fetched.
 *
 * No entry claims `recommended`: upstream marked `MiniMax-M4`
 * `advisor_recommended` on 2026-12-03, but the catalog served on 2026-12-13
 * declares it for no model, so the fallback does not either.
 */
export const FALLBACK_MODELS: readonly CatalogModel[] = [
  {
    id: 'MiniMax-M4',
    name: 'M4',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    toolCall: true,
    reasoning: true,
    inputModalities: ['text', 'image', 'video'],
    attachment: true,
    reasoningOptional: false,
    thinkingMode: 'forced_on',
    variants: { adaptive: true, noneThinking: true },
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max', 'default'],
    defaultEffort: 'default',
    capabilities: {
      maxAttachmentsCount: 4,
      maxImageBytesInline: 10485760,
      maxVideoBytesInline: 52428800,
      maxRequestBodyBytes: 67108864,
      supportFilesApi: true,
      filesApiUploadEndpoint: '/v1/files/upload',
    },
  },
  {
    id: 'DeepSeek-Flash',
    name: 'DeepSeek-Flash',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    toolCall: true,
    reasoning: true,
    // Upstream declares text and image only — no video, unlike the MiniMax
    // models beside it — so a request carrying a video is refused by the
    // gateway rather than silently accepted here.
    inputModalities: ['text', 'image'],
    attachment: true,
    reasoningOptional: false,
    thinkingMode: 'forced_on',
    variants: { adaptive: true, noneThinking: true },
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max', 'default'],
    defaultEffort: 'default',
    capabilities: {
      maxAttachmentsCount: 4,
      maxImageBytesInline: 10485760,
      maxVideoBytesInline: 52428800,
      maxRequestBodyBytes: 67108864,
      supportFilesApi: true,
      filesApiUploadEndpoint: '/v1/files/upload',
    },
  },
  {
    id: 'MiniMax-M3.1-Flash',
    name: 'M3.1-Flash',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    toolCall: true,
    reasoning: true,
    inputModalities: ['text', 'image', 'video'],
    attachment: true,
    reasoningOptional: false,
    thinkingMode: 'forced_on',
    variants: { adaptive: true, noneThinking: true },
    effortLevels: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'default',
    capabilities: {
      maxAttachmentsCount: 4,
      maxImageBytesInline: 10485760,
      maxVideoBytesInline: 52428800,
      maxRequestBodyBytes: 67108864,
      supportFilesApi: true,
      filesApiUploadEndpoint: '/v1/files/upload',
    },
  },
  {
    id: 'MiniMax-M3',
    name: 'M3',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    toolCall: true,
    reasoning: true,
    inputModalities: ['text', 'image', 'video'],
    attachment: true,
    reasoningOptional: true,
    thinkingMode: 'switchable',
    thinkingDefault: true,
    variants: { adaptive: true, noneThinking: true },
    capabilities: {
      maxAttachmentsCount: 9,
      maxImageBytesInline: 10485760,
      maxVideoBytesInline: 52428800,
      maxRequestBodyBytes: 67108864,
      supportFilesApi: true,
      filesApiUploadEndpoint: '/v1/files/upload',
    },
  },
]

/** Where the currently served list came from. */
export type CatalogSource = 'live' | 'fallback'

/** A parsed catalog plus the fact of where it came from. */
export interface CatalogSnapshot {
  models: CatalogModel[]
  source: CatalogSource
  fetchedAtMs?: number
  /** Set when a live fetch failed and the fallback is being served. */
  error?: string
  /**
   * How long upstream says the answer may be kept, in seconds.
   *
   * Upstream publishes this beside the catalog (300 seconds as of
   * 2026-12-03). The plugin serves the list for that long before asking
   * again, rather than for a span of its own choosing.
   */
  ttlSeconds?: number
}

/** Whether two effort level lists name the same levels in the same order. */
function sameEffortLevels(a: string[] | undefined, b: string[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/** Whether two capability blocks declare the same limits. */
function sameCapabilities(a: ModelCapabilities | undefined, b: ModelCapabilities | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return a.maxAttachmentsCount === b.maxAttachmentsCount
    && a.maxImageBytesInline === b.maxImageBytesInline
    && a.maxVideoBytesInline === b.maxVideoBytesInline
    && a.maxRequestBodyBytes === b.maxRequestBodyBytes
    && a.supportFilesApi === b.supportFilesApi
    && a.filesApiUploadEndpoint === b.filesApiUploadEndpoint
    && a.maxImagesPerRequest === b.maxImagesPerRequest
    && a.supportJsonObjectOutput === b.supportJsonObjectOutput
}

/** Whether two hint maps name the same windows with the same hints. */
function sameHints(a: Record<string, string> | undefined, b: Record<string, string> | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key])
}

/** Model with the same id, from a newer snapshot. */
function sameCatalog(a: readonly CatalogModel[], b: readonly CatalogModel[]): boolean {
  if (a.length !== b.length) return false
  return a.every((model, index) => {
    const other = b[index]!
    return (
      model.id === other.id
      && model.contextWindow === other.contextWindow
      && model.toolCall === other.toolCall
      && model.reasoning === other.reasoning
      && model.attachment === other.attachment
      // The reasoning mode and the effort levels are part of the descriptor
      // upstream describes: a model that starts accepting a disabled thinking
      // form, or starts declaring levels, publishes a different model.
      && model.reasoningOptional === other.reasoningOptional
      && model.thinkingMode === other.thinkingMode
      && model.thinkingDefault === other.thinkingDefault
      && sameEffortLevels(model.effortLevels, other.effortLevels)
      // The declared thinking form changes the shape of every request, so a
      // model that switches to the adaptive form is a different model.
      && model.variants?.adaptive === other.variants?.adaptive
      && model.variants?.noneThinking === other.variants?.noneThinking
      && model.defaultEffort === other.defaultEffort
      && model.recommended === other.recommended
      && model.hint === other.hint
      && model.reasoningSummary === other.reasoningSummary
      && sameHints(model.contextWindowHints, other.contextWindowHints)
      && sameCapabilities(model.capabilities, other.capabilities)
    )
  })
}

/**
 * Keep only the models this plugin may serve.
 *
 * A model upstream marks `enabled: false` is one the app itself withholds
 * (`model-availability` filters on exactly that field, measured in the 3.1.23
 * app on 2026-12-04), so serving it here would offer a model the account
 * cannot reach.
 *
 * The vendor prefix this function used to require is gone. Upstream added
 * `DeepSeek-Flash` to its own `minimax` provider block on 2026-12-13 — the M
 * Plan subscription now serves a self-hosted DeepSeek model beside the MiniMax
 * ones — and a filter on `MiniMax-` dropped it, so the model the account pays
 * for never reached the picker. The provider block is upstream's own list of
 * what this gateway serves, so it is the authority: every entry in it is
 * served, and `enabled` stays the only gate.
 *
 * The block's `whitelist` is deliberately not consulted: it does not name
 * `DeepSeek-Flash` either, and nothing in the 3.1.26 app's catalog or
 * official-model-config-sync code reads it, so it is not an access list.
 */
function usable(id: string, raw: Record<string, unknown>): boolean {
  return id.length > 0
    && typeof raw === 'object'
    && raw !== null
    && raw.enabled !== false
}

/**
 * One field that upstream may spell two ways.
 *
 * The app's own reader accepts a snake_case field and its camelCase twin, and
 * rejects the field outright when both are present and disagree — so a
 * conflicting pair is read as "upstream said nothing" here too, rather than
 * one of the two winning by accident.
 *
 * @param primary - The snake_case spelling.
 * @param legacy - The camelCase spelling.
 * @returns The value, or `undefined` when absent or contradictory.
 */
function aliasValue(primary: unknown, legacy: unknown): unknown {
  if (primary !== undefined && legacy !== undefined && !isDeepStrictEqual(primary, legacy)) return undefined
  return primary !== undefined ? primary : legacy
}

/** A non-empty string, trimmed, or `undefined`. */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/**
 * The windows upstream offers for a model, in tokens.
 *
 * Read the way the app reads them: positive integers only, no duplicates, and
 * an empty list means "upstream offers none" rather than "upstream offers
 * nothing usable". A list that breaks those rules is rejected whole, so a
 * malformed entry cannot quietly become the model's ceiling.
 *
 * @param raw - The upstream model entry.
 * @returns The offered windows, or `undefined` when upstream offers none.
 */
function readContextWindowOptions(raw: Record<string, unknown>): number[] | undefined {
  const value = aliasValue(raw.context_window_options, raw.contextWindowOptions)
  if (!Array.isArray(value)) return undefined
  const sizes: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isSafeInteger(item) || item <= 0 || item > 2_147_483_647) return undefined
    sizes.push(item)
  }
  if (new Set(sizes).size !== sizes.length) return undefined
  return sizes.length > 0 ? sizes : undefined
}

/**
 * The window the gateway actually enforces.
 *
 * Upstream reports two different numbers, and they mean different things:
 * `limit.context` is the *default* window — the billing tier boundary, above
 * which input costs more — while `context_window_options` lists every window
 * the gateway will accept, the largest being the hard ceiling.
 *
 * Measured against the live gateway on 2026-10-25: a prompt of 946,206 tokens
 * was served normally, and one of ~1,050,000 was refused with
 * `invalid params, context window exceeds limit (2013)`. The ceiling is
 * therefore the largest option, not `limit.context`.
 *
 * Declaring the default instead of the ceiling is not a cosmetic difference:
 * the adapter compares the gateway's own token count against this number, so a
 * conversation that runs past 512k is reported as a context overflow on every
 * turn even though the gateway answers it perfectly well.
 *
 * @param limit - The upstream `limit` block, already read.
 * @param options - The windows upstream offers, already read.
 * @returns The window to declare, in tokens.
 */
function readContextWindow(limit: Record<string, unknown>, options: number[] | undefined): number {
  if (options !== undefined) return Math.max(...options)
  return typeof limit.context === 'number' ? limit.context : 200000
}

/**
 * What upstream's `thinking_config` says, read the way the app reads it.
 *
 * The app accepts four modes and drops `mode` for anything else, and it accepts
 * `default_value` only as the *string* `'true'` or `'false'` — a boolean there
 * is rejected, not coerced. Both rules are mirrored so the plugin and the app
 * can never disagree about what a model allows.
 *
 * @param raw - The upstream model entry.
 * @returns The mode and default, each present only when upstream stated one.
 */
function readThinkingConfig(raw: Record<string, unknown>): { mode?: ThinkingMode; defaultValue?: boolean } {
  const block = raw.thinking_config
  if (typeof block !== 'object' || block === null || Array.isArray(block)) return {}
  const config = block as Record<string, unknown>
  const mode = config.mode
  const known = mode === 'switchable' || mode === 'forced_on' || mode === 'forced_off' || mode === 'hidden'
  const rawDefault = aliasValue(config.default_value, config.defaultValue)
  const defaultValue = rawDefault === 'true' ? true : rawDefault === 'false' ? false : undefined
  return {
    ...known ? { mode: mode as ThinkingMode } : {},
    ...defaultValue === undefined ? {} : { defaultValue },
  }
}

/**
 * The two-valued view of a thinking mode, kept for the models that only ever
 * said one of two things.
 *
 * `switchable` is the only mode whose reasoning can be turned off; `forced_on`
 * leaves it required. `forced_off` and `hidden` answer a different question
 * than "is it optional", so they leave this `undefined` and are decided on
 * through {@link ThinkingMode} instead.
 */
function reasoningOptionalFor(mode: ThinkingMode | undefined): boolean | undefined {
  if (mode === 'switchable') return true
  if (mode === 'forced_on') return false
  return undefined
}

/**
 * Upstream's own `thinking` block, when it sends one.
 *
 * The app reads the effort fields from here as well as from the model's top
 * level (`thinking.effortOptions`, `thinking.defaultEffort`), so the block is
 * handed to those readers rather than ignored.
 *
 * @param raw - The upstream model entry.
 * @returns The block, or an empty record when upstream sends none.
 */
function readThinkingBlock(raw: Record<string, unknown>): Record<string, unknown> {
  const block = raw.thinking
  return typeof block === 'object' && block !== null && !Array.isArray(block)
    ? block as Record<string, unknown>
    : {}
}

/**
 * Read upstream's effort levels.
 *
 * The levels are recorded as upstream names them; the adapter turns them into
 * pi-ai's level map, so a level the plugin does not know is still carried
 * through rather than dropped. A list that repeats a level, or carries
 * something that is not a name, is rejected whole — the app rejects it too, and
 * a half-read list would offer the host levels the gateway does not serve.
 *
 * A rejected list is reported as rejected rather than as absent, because the
 * app also refuses to read a default effort beside it: a default chosen from a
 * list that never arrived is a default nobody declared.
 *
 * @param raw - The upstream model entry.
 * @param thinking - Upstream's `thinking` block, already read.
 * @returns The declared levels, and whether upstream's list was rejected.
 */
function readEffortLevels(
  raw: Record<string, unknown>,
  thinking: Record<string, unknown>,
): { levels?: string[]; rejected: boolean } {
  const value = aliasValue(raw.effort_options, thinking.effortOptions)
  if (value === undefined) return { rejected: false }
  if (!Array.isArray(value)) return { rejected: true }
  const names: string[] = []
  for (const item of value) {
    const name = nonEmptyString(item)
    if (name === undefined) return { rejected: true }
    names.push(name)
  }
  if (new Set(names).size !== names.length) return { rejected: true }
  return names.length > 0 ? { levels: names, rejected: false } : { rejected: false }
}

/**
 * Read upstream's default effort.
 *
 * The app refuses a default the model does not declare among its levels, and
 * refuses to read one at all when the level list itself was rejected — so a
 * default that names a level the model does not serve is dropped rather than
 * published as something the gateway would answer with a 400.
 *
 * @param raw - The upstream model entry.
 * @param thinking - Upstream's `thinking` block, already read.
 * @param levels - The levels upstream declares, already read.
 * @returns The default effort, or undefined when upstream names none.
 */
function readDefaultEffort(
  raw: Record<string, unknown>,
  thinking: Record<string, unknown>,
  levels: string[] | undefined,
): string | undefined {
  const effort = nonEmptyString(aliasValue(raw.default_effort, thinking.defaultEffort))
  if (effort === undefined) return undefined
  return levels !== undefined && !levels.includes(effort) ? undefined : effort
}

/**
 * Read upstream's `capabilities` block.
 *
 * The limits are the gateway's own, measured against the live endpoint on
 * 2026-12-03: `MiniMax-M3` accepts 9 attachments per request, `M3.1-Flash`
 * and `M4` accept 4, an inline image may be 10MiB, an inline video 50MiB, and
 * the whole request body 64MiB.
 *
 * @param raw - The upstream model entry.
 * @returns The declared limits, or undefined when upstream declares none.
 */
function readCapabilities(raw: Record<string, unknown>): ModelCapabilities | undefined {
  const block = raw.capabilities
  if (typeof block !== 'object' || block === null) return undefined
  const source = block as Record<string, unknown>
  const capabilities: ModelCapabilities = {}
  if (typeof source.max_attachments_count === 'number') {
    capabilities.maxAttachmentsCount = source.max_attachments_count
  }
  if (typeof source.max_image_bytes_inline === 'number') {
    capabilities.maxImageBytesInline = source.max_image_bytes_inline
  }
  if (typeof source.max_video_bytes_inline === 'number') {
    capabilities.maxVideoBytesInline = source.max_video_bytes_inline
  }
  if (typeof source.max_request_body_bytes === 'number') {
    capabilities.maxRequestBodyBytes = source.max_request_body_bytes
  }
  if (typeof source.support_files_api === 'boolean') {
    capabilities.supportFilesApi = source.support_files_api
  }
  if (typeof source.files_api_upload_endpoint === 'string') {
    capabilities.filesApiUploadEndpoint = source.files_api_upload_endpoint
  }
  // The per-request image ceiling the 3.1.23 app added beside the attachment
  // limits. It is a positive integer upstream, so anything else is left out
  // rather than published as a limit nobody declared.
  if (typeof source.max_images_per_request === 'number'
    && Number.isSafeInteger(source.max_images_per_request)
    && source.max_images_per_request > 0) {
    capabilities.maxImagesPerRequest = source.max_images_per_request
  }
  if (typeof source.support_json_object_output === 'boolean') {
    capabilities.supportJsonObjectOutput = source.support_json_object_output
  }
  return Object.keys(capabilities).length > 0 ? capabilities : undefined
}

/**
 * Read upstream's `variants` block.
 *
 * The block lists the thinking forms the desktop app offers for the model,
 * keyed by its own name: `none-thinking` carries
 * `{"thinking": {"type": "disabled"}}` and `thinking` carries
 * `{"thinking": {"type": "adaptive"}}`.
 *
 * Only the adaptive form is reported as usable. The disabled form is listed
 * even for a model whose `thinking_config.mode` is `forced_on` — upstream
 * offers the entry, but the gateway refuses it with
 * `400 ... requires adaptive thinking` (measured on 2026-12-03), so the
 * catalog's own list is not the authority on that and `thinking_config` is.
 *
 * @param raw - The upstream model entry.
 * @returns The declared forms, or undefined when upstream declares none.
 */
function readThinkingVariants(raw: Record<string, unknown>): ThinkingVariants | undefined {
  const block = raw.variants
  if (typeof block !== 'object' || block === null) return undefined
  const variants: ThinkingVariants = { adaptive: false, noneThinking: false }
  for (const value of Object.values(block as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue
    const entry = value as Record<string, unknown>
    // The app skips a variant it marks `disabled`, and refuses a request that
    // names one. Counting it here would offer a form the gateway answers with
    // a refusal.
    if (entry.disabled === true) continue
    const thinking = entry.thinking
    if (typeof thinking !== 'object' || thinking === null) continue
    const type = (thinking as Record<string, unknown>).type
    if (type === 'adaptive') variants.adaptive = true
    if (type === 'disabled') variants.noneThinking = true
  }
  return variants.adaptive || variants.noneThinking ? variants : undefined
}

/**
 * Read upstream's `context_window_option_hints`.
 *
 * Upstream annotates each window it offers — e.g. the 1,000,000-token window
 * is hinted `higher_usage`, meaning a request that long costs more. The hints
 * are keyed by the window size, so the plugin keeps them keyed the same way.
 *
 * The app accepts a hint block only when every key names a window the model
 * actually offers and every value is `higher_usage`, and rejects the whole
 * block otherwise. The same rule is applied here: a half-valid block would
 * tell the person a window costs more (or less) than upstream says it does.
 *
 * @param raw - The upstream model entry.
 * @param options - The windows upstream offers, already read.
 * @returns The hints, or undefined when upstream declares none.
 */
function readContextWindowHints(
  raw: Record<string, unknown>,
  options: number[] | undefined,
): Record<string, string> | undefined {
  const block = aliasValue(raw.context_window_option_hints, raw.contextWindowOptionHints)
  if (typeof block !== 'object' || block === null || Array.isArray(block)) return undefined
  const entries = Object.entries(block as Record<string, unknown>)
  if (options === undefined || entries.length === 0) return undefined
  const hints: Record<string, string> = {}
  for (const [size, hint] of entries) {
    const window = Number(size)
    if (!Number.isSafeInteger(window) || window <= 0 || String(window) !== size) return undefined
    if (!options.includes(window) || hint !== 'higher_usage') return undefined
    hints[size] = hint
  }
  return hints
}

/** Upstream's own free-text hint for the model, when it sends one. */
function readHint(raw: Record<string, unknown>): string | undefined {
  return nonEmptyString(raw.hint)
}

/**
 * Upstream's `options.reasoningSummary`, when it sends one.
 *
 * Read and reported, never applied: it says how reasoning is summarised in the
 * answer, and pi-ai carries that on a per-request option the plugin's profile
 * does not reach.
 */
function readReasoningSummary(raw: Record<string, unknown>): string | undefined {
  const options = raw.options
  if (typeof options !== 'object' || options === null || Array.isArray(options)) return undefined
  return nonEmptyString((options as Record<string, unknown>).reasoningSummary)
}

/** Whether upstream marks this model as the one it recommends. */
function readRecommended(raw: Record<string, unknown>): boolean {
  return aliasValue(raw.advisor_recommended, raw.advisorRecommended) === true
}

/** Read the fields the upstream sends, tolerating their absence. */
function readModel(id: string, raw: Record<string, unknown>): CatalogModel {
  const limit = (raw.limit ?? {}) as Record<string, unknown>
  const modalities = (raw.modalities ?? {}) as Record<string, unknown>
  const input = Array.isArray(modalities.input) ? modalities.input.filter((m): m is string => typeof m === 'string') : ['text']
  const options = readContextWindowOptions(raw)
  const contextWindow = readContextWindow(limit, options)
  const capabilities = readCapabilities(raw)
  const variants = readThinkingVariants(raw)
  const thinking = readThinkingBlock(raw)
  const thinkingConfig = readThinkingConfig(raw)
  const efforts = readEffortLevels(raw, thinking)
  const effortLevels = efforts.levels
  const defaultEffort = efforts.rejected ? undefined : readDefaultEffort(raw, thinking, effortLevels)
  const contextWindowHints = readContextWindowHints(raw, options)
  const hint = readHint(raw)
  const reasoningSummary = readReasoningSummary(raw)
  const recommended = readRecommended(raw)
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : id,
    contextWindow,
    maxOutputTokens: typeof limit.output === 'number' ? limit.output : undefined,
    toolCall: raw.tool_call === true,
    reasoning: raw.reasoning === true,
    inputModalities: input,
    attachment: raw.attachment === true || input.includes('image'),
    reasoningOptional: reasoningOptionalFor(thinkingConfig.mode),
    ...thinkingConfig.mode === undefined ? {} : { thinkingMode: thinkingConfig.mode },
    ...thinkingConfig.defaultValue === undefined ? {} : { thinkingDefault: thinkingConfig.defaultValue },
    ...effortLevels === undefined ? {} : { effortLevels },
    ...capabilities === undefined ? {} : { capabilities },
    ...variants === undefined ? {} : { variants },
    ...defaultEffort === undefined ? {} : { defaultEffort },
    ...recommended ? { recommended: true } : {},
    ...contextWindowHints === undefined ? {} : { contextWindowHints },
    ...hint === undefined ? {} : { hint },
    ...reasoningSummary === undefined ? {} : { reasoningSummary },
  }
}

/**
 * Order the models the way upstream asks for.
 *
 * Upstream publishes a `model_order` beside the models themselves — on
 * 2026-12-03 it read `MiniMax-M4, MiniMax-M3.1-Flash, MiniMax-M3`, putting
 * the model it recommends first. The order the models happen to be keyed in
 * is not that order, and the picker shows them in the order it receives them,
 * so upstream's own order is applied here.
 *
 * A model upstream orders but does not describe, or describes but does not
 * order, keeps a sane place: ordered models first in upstream's order, then
 * the rest in the order they were keyed.
 *
 * @param models - The models as upstream keyed them.
 * @param order - Upstream's `model_order`, when it published one.
 * @returns The models in upstream's order.
 */
function orderModels(models: CatalogModel[], order: string[] | undefined): CatalogModel[] {
  if (order === undefined || order.length === 0) return models
  const byId = new Map(models.map((model) => [model.id, model]))
  const ordered: CatalogModel[] = []
  for (const id of order) {
    const model = byId.get(id)
    if (model !== undefined) {
      ordered.push(model)
      byId.delete(id)
    }
  }
  return [...ordered, ...byId.values()]
}

/**
 * Parse the upstream catalog document.
 *
 * Unknown providers are ignored rather than rejected: the endpoint serves every
 * provider the desktop app is configured for, and only MiniMax models belong in
 * this plugin's picker.
 *
 * @param document - Decoded response body.
 * @returns Models in upstream's order, or an empty list when none qualify.
 */
export function parseCatalog(document: unknown): CatalogModel[] {
  if (typeof document !== 'object' || document === null) return []
  const providers = (document as Record<string, unknown>).providers
  if (!Array.isArray(providers)) return []
  const models: CatalogModel[] = []
  for (const entry of providers) {
    if (typeof entry !== 'object' || entry === null) continue
    const provider = entry as Record<string, unknown>
    if (provider.providerId !== MINIMAX_PROVIDER_ID) continue
    const config = (provider.config ?? {}) as Record<string, unknown>
    const declared = config.models
    if (typeof declared !== 'object' || declared === null) continue
    const order = Array.isArray(config.model_order)
      ? config.model_order.filter((value): value is string => typeof value === 'string')
      : undefined
    const found: CatalogModel[] = []
    for (const [id, raw] of Object.entries(declared as Record<string, unknown>)) {
      if (!usable(id, raw as Record<string, unknown>)) continue
      found.push(readModel(id, raw as Record<string, unknown>))
    }
    models.push(...orderModels(found, order))
  }
  return models
}

/**
 * Read the catalog document's own TTL.
 *
 * Upstream serves the catalog behind a short TTL — 300 seconds as of
 * 2026-12-03 — and says so in the answer. The plugin keeps the list for that
 * long before asking again, rather than for a span of its own choosing.
 *
 * @param document - Decoded response body.
 * @returns The TTL in seconds, or undefined when upstream states none.
 */
export function parseCatalogTtlSeconds(document: unknown): number | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const ttl = (document as Record<string, unknown>).ttlSeconds
  return typeof ttl === 'number' && Number.isFinite(ttl) && ttl > 0 ? ttl : undefined
}

/**
 * Holds the catalog and answers the picker's questions about it.
 *
 * Refreshes are explicit: the plugin refreshes at startup and on demand, and
 * keeps serving the last good snapshot while a refresh is in flight, so a
 * network blip never empties the model list.
 */
export class MinimaxCatalog {
  #snapshot: CatalogSnapshot = { models: [...FALLBACK_MODELS], source: 'fallback' }
  #inflight: Promise<void> | undefined
  #lastIdentity: string | undefined

  /** The models to serve right now. */
  current(): CatalogModel[] {
    return this.#snapshot.models
  }

  /** Provenance of {@link current}. */
  get source(): CatalogSource {
    return this.#snapshot.source
  }

  /** When {@link current} was fetched, when it came from upstream. */
  get fetchedAtMs(): number | undefined {
    return this.#snapshot.fetchedAtMs
  }

  /** Why the last refresh failed, if one did. */
  get error(): string | undefined {
    return this.#snapshot.error
  }

  /**
   * How long upstream says the served list may be kept, in seconds.
   *
   * Absent when the list is the built-in fallback or when upstream stated no
   * TTL; the caller then falls back to its own interval.
   */
  get ttlSeconds(): number | undefined {
    return this.#snapshot.ttlSeconds
  }

  /**
   * Replace the served list, adopting upstream's own ordering.
   *
   * @returns Whether anything changed, so callers can skip a needless reload.
   */
  set(models: readonly CatalogModel[], source: CatalogSource, fetchedAtMs?: number, ttlSeconds?: number): boolean {
    if (source === this.#snapshot.source && sameCatalog(this.#snapshot.models, models)) {
      if (source === 'live') {
        this.#snapshot.fetchedAtMs = fetchedAtMs ?? this.#snapshot.fetchedAtMs
        this.#snapshot.ttlSeconds = ttlSeconds ?? this.#snapshot.ttlSeconds
      }
      return false
    }
    this.#snapshot = {
      models: [...models],
      source,
      fetchedAtMs,
      error: undefined,
      ...ttlSeconds === undefined ? {} : { ttlSeconds },
    }
    return true
  }

  /** Drop back to the built-in list, e.g. when the account signs out. */
  invalidate(): void {
    this.#snapshot = { models: [...FALLBACK_MODELS], source: 'fallback' }
  }

  /**
   * Fetch the live catalog for a credential.
   *
   * Serialised through a single in-flight promise: a second caller joins the
   * first run rather than starting a duplicate request.
   *
   * @returns Whether the served list changed.
   */
  async refresh(region: MinimaxRegion, credential: Credential, fetchImpl: typeof fetch = fetch): Promise<boolean> {
    const identity = credential.claims.userId ?? credential.claims.exp.toString()
    if (this.#inflight !== undefined) {
      await this.#inflight
      return false
    }
    this.#lastIdentity = identity
    this.#inflight = (async () => {
      try {
        const response = await fetchImpl(catalogUrl(region), {
          headers: { authorization: `Bearer ${credential.token}` },
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const document = await response.json()
        const models = parseCatalog(document)
        if (models.length === 0) throw new Error('catalog contained no MiniMax models')
        this.set(models, 'live', Date.now(), parseCatalogTtlSeconds(document))
      } catch (error) {
        // Keep serving whatever we had; only record why the refresh failed.
        //
        // The reason is written *after* the fallback is installed: installing
        // it replaces the whole snapshot, so a reason written before would go
        // with it whenever that call actually replaces — which it does
        // whenever the served list is not already the built-in one. A
        // failure nobody can read is a failure nobody can act on.
        if (this.#snapshot.source !== 'live') this.set(FALLBACK_MODELS, 'fallback')
        this.#snapshot.error = error instanceof Error ? error.message : String(error)
      }
    })()
    try {
      await this.#inflight
    } finally {
      this.#inflight = undefined
    }
    return true
  }

  /** Identity the served catalog belongs to, if any. */
  get identity(): string | undefined {
    return this.#lastIdentity
  }
}