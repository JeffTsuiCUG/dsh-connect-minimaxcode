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
   */
  reasoningOptional?: boolean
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
 * could not confirm. Last verified against the live catalog on 2026-12-03,
 * when upstream added `MiniMax-M4` — marked `advisor_recommended` — and kept
 * `MiniMax-M3` and `MiniMax-M3.1-Flash` beside it.
 *
 * The window is 1,000,000 rather than the 512,000 the upstream `limit` block
 * reports: 512k is the billing tier boundary, and the gateway itself was
 * measured serving 946,206 tokens before refusing ~1,050,000 with
 * `invalid params, context window exceeds limit (2013)`.
 *
 * The reasoning modes are the upstream ones measured on 2026-12-03: `M3` is
 * `switchable` and accepts `thinking: {type: "disabled"}`, while `M3.1-Flash`
 * and `M4` are `forced_on` and refuse it with
 * `400 ... requires adaptive thinking`. Encoding them here keeps the fallback
 * honest about what the gateway accepts even when no catalog could be fetched.
 *
 * `M4` declares a 400,000-token default window and the same 1,000,000 ceiling
 * as the others, and its effort levels are the six upstream names.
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
    recommended: true,
    variants: { adaptive: true, noneThinking: false },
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
      && sameEffortLevels(model.effortLevels, other.effortLevels)
      // The declared thinking form changes the shape of every request, so a
      // model that switches to the adaptive form is a different model.
      && model.variants?.adaptive === other.variants?.adaptive
      && model.variants?.noneThinking === other.variants?.noneThinking
      && model.defaultEffort === other.defaultEffort
      && model.recommended === other.recommended
      && sameCapabilities(model.capabilities, other.capabilities)
    )
  })
}

/** Keep only models whose id the upstream keys them by. */
function usable(id: string, raw: Record<string, unknown>): boolean {
  return id.length > 0 && id.startsWith('MiniMax-') && typeof raw === 'object' && raw !== null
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
 * @param raw - The upstream model entry.
 * @param limit - The upstream `limit` block, already read.
 * @returns The window to declare, in tokens.
 */
function readContextWindow(raw: Record<string, unknown>, limit: Record<string, unknown>): number {
  const options = raw.context_window_options
  if (Array.isArray(options)) {
    const sizes = options.filter(
      (value): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0,
    )
    if (sizes.length > 0) return Math.max(...sizes)
  }
  return typeof limit.context === 'number' ? limit.context : 200000
}

/**
 * Read upstream's `thinking_config.mode`.
 *
 * `switchable` is the only mode whose reasoning can be turned off; every
 * other value — including a missing block, which the gateway treats as
 * mandatory reasoning — leaves the model's reasoning required.
 *
 * @param raw - The upstream model entry.
 * @returns Whether reasoning is optional, or undefined when upstream said nothing.
 */
function readReasoningOptional(raw: Record<string, unknown>): boolean | undefined {
  const config = (raw.thinking_config ?? {}) as Record<string, unknown>
  const mode = config.mode
  if (mode === 'switchable') return true
  if (mode === 'forced_on') return false
  return undefined
}

/**
 * Read upstream's `effort_options`.
 *
 * The levels are recorded as upstream names them; the adapter turns them into
 * pi-ai's level map, so a level the plugin does not know is still carried
 * through rather than dropped.
 *
 * @param raw - The upstream model entry.
 * @returns The declared levels, or undefined when upstream declares none.
 */
function readEffortLevels(raw: Record<string, unknown>): string[] | undefined {
  const options = raw.effort_options
  if (!Array.isArray(options)) return undefined
  const names = options.filter((value): value is string => typeof value === 'string')
  return names.length > 0 ? names : undefined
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
    const thinking = (value as Record<string, unknown>).thinking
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
 * @param raw - The upstream model entry.
 * @returns The hints, or undefined when upstream declares none.
 */
function readContextWindowHints(raw: Record<string, unknown>): Record<string, string> | undefined {
  const block = raw.context_window_option_hints
  if (typeof block !== 'object' || block === null) return undefined
  const hints: Record<string, string> = {}
  for (const [size, hint] of Object.entries(block as Record<string, unknown>)) {
    if (typeof hint === 'string') hints[size] = hint
  }
  return Object.keys(hints).length > 0 ? hints : undefined
}

/** Read the fields the upstream sends, tolerating their absence. */
function readModel(id: string, raw: Record<string, unknown>): CatalogModel {
  const limit = (raw.limit ?? {}) as Record<string, unknown>
  const modalities = (raw.modalities ?? {}) as Record<string, unknown>
  const input = Array.isArray(modalities.input) ? modalities.input.filter((m): m is string => typeof m === 'string') : ['text']
  const contextWindow = readContextWindow(raw, limit)
  const capabilities = readCapabilities(raw)
  const variants = readThinkingVariants(raw)
  const defaultEffort = typeof raw.default_effort === 'string' && raw.default_effort.length > 0
    ? raw.default_effort
    : undefined
  const contextWindowHints = readContextWindowHints(raw)
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : id,
    contextWindow,
    maxOutputTokens: typeof limit.output === 'number' ? limit.output : undefined,
    toolCall: raw.tool_call === true,
    reasoning: raw.reasoning === true,
    inputModalities: input,
    attachment: raw.attachment === true || input.includes('image'),
    reasoningOptional: readReasoningOptional(raw),
    effortLevels: readEffortLevels(raw),
    ...capabilities === undefined ? {} : { capabilities },
    ...variants === undefined ? {} : { variants },
    ...defaultEffort === undefined ? {} : { defaultEffort },
    ...raw.advisor_recommended === true ? { recommended: true } : {},
    ...contextWindowHints === undefined ? {} : { contextWindowHints },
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