/**
 * Registering MiniMax Code's models as a DSH provider.
 *
 * The upstream endpoint is a standard Anthropic Messages API, so this plugin
 * reuses the shared pi-ai adapter rather than implementing a transport: the
 * work here is deciding *which* models to publish, pointing them at the right
 * base URL, and keeping that in step with the live catalog.
 *
 * @module dsh-connect-minimaxcode/adapter
 */

import { createProvider } from '@earendil-works/pi-ai'
import type { Model, Provider } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, PreparedAdapterCall, ResolvedRetryPolicy, StreamChunk } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { PiAiAdapterOptions, ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import type { MinimaxCatalog, CatalogModel } from './catalog.ts'
import { MINIMAXCODE_PROVIDER_ID } from './catalog.ts'
import { chatBaseUrl, type Credential, type MinimaxRegion, INERT_AUTH } from './auth.ts'
import {
  isImageGenerationModel,
  listImageModels,
  resolveCanonicalImageModelId,
  resolveImageModelInfo,
  streamImageModelCall,
  type ImageStreamBridgeOptions,
} from './image-model.ts'
import type { ModelUsage } from './usage.ts'
import { failureFromError } from './rotation.ts'

/** How long a silent stream may last before the transport gives up. */
export const MINIMAX_STREAM_IDLE_TIMEOUT_MS = 10 * 60 * 1000

/**
 * Adapter-owned defaults a resolved route must carry.
 *
 * `PiAiAdapterOptions.profiles` wants a *resolved* route, so the image bounds
 * below are the schema's own defaults (20MiB base64 payload, 2048px pixel
 * budget, 1MiB per inline version). The retry policy is resolved by the
 * library's public helper rather than hand-written. Both were previously hidden
 * behind a cast, which is also what hid the missing required `auth` option.
 *
 * The two count bounds are the library's own defaults as well: 50 retained
 * images per request, and an offload step of 10. They are transport bounds,
 * not the model's — the catalog's per-model `maxImagesPerRequest` is enforced
 * by the gateway, and the smaller of the two is what a request may carry.
 *
 * THE PER-IMAGE CAP HAS TWO SPELLINGS, AND BOTH MUST BE STATED.
 * Up to 0.2.2 the RESOLVED profile carried `requestImageMaxBytes`; from
 * 0.2.3 (and so on 0.3.0) the host renamed that field to `maxImageBytes` on
 * the resolved profile — `resolveProfiles` maps the CONFIG spelling
 * `requestImageMaxBytes` onto the RESOLVED spelling `maxImageBytes`. This
 * route hand-builds its resolved profile and never goes through
 * `resolveProfiles()`, so neither the rename nor its default happens for it.
 * Stating both is what keeps the 1 MiB cap on both host lines: 0.2.2 reads
 * `requestImageMaxBytes`, 0.3.0 reads `maxImageBytes`, and each ignores
 * the key it does not know.
 *
 * `requestImageBudgetCount` is REQUIRED from 0.2.3, where
 * `resolveImageRequestBudget()` divides the aggregate byte budget by it:
 *
 *   allocated = floor(maxRequestImageBytes / requestImageBudgetCount / 4) * 3
 *   cap       = min(allocated, maxImageBytes ?? catalogBytes ?? 1 MiB)
 *
 * Omitting it divided by `undefined` -> `NaN`, and `NaN < 1` is false, so
 * the host's own `INVALID_CONFIG` guard did NOT fire: the NaN travelled into
 * the attachment layer and came back as `INVALID_ATTACHMENT_REF` ("Image
 * request maxImageBytes must be a positive integer"). 0.2.2 never called that
 * function, so the missing field was inert there — which is why this only
 * breaks on 0.2.3 and later.
 *
 * THE DIVISOR IS NOT A TASTE SETTING EITHER. The resolved cap is
 * `min(share, explicit cap)`, so a divisor whose equal share drops below
 * 1 MiB silently replaces the pinned cap with a smaller number nobody chose.
 * The largest divisor whose share still clears 1 MiB on a 20 MiB route is 14
 * (14 -> 1_123_473; 15 -> 1_048_575, ONE BYTE short). The host's own default
 * of 20 would yield 786_432 and silently narrow the per-image cap by a
 * quarter. A smaller divisor is merely wasteful (it inflates a share the
 * explicit cap clamps immediately), so the value is pinned here rather than
 * shared.
 */
const REQUEST_IMAGE_BUDGETS = {
  maxRequestImageBytes: 20 * 1024 * 1024,
  requestImagePixelBudget: 2048 * 2048,
  // 0.2.2 and earlier: the resolved profile's per-image cap.
  requestImageMaxBytes: 1024 * 1024,
  // 0.2.3 and later: the same cap, under its new resolved-profile name.
  maxImageBytes: 1024 * 1024,
  maxRequestImages: 50,
  imageOffloadCountQuantum: 10,
  // 0.2.3 and later: required divisor of the aggregate byte budget. Largest
  // value keeping the equal share above 1 MiB on a 20 MiB route.
  requestImageBudgetCount: 14,
} as const

/**
 * The image-budget fields a resolved route carries, including the ones a
 * given host line does not know.
 *
 * `ResolvedPiAiProviderProfile` names `requestImageMaxBytes` up to 0.2.2 and
 * `maxImageBytes` from 0.2.3 on, and requires `requestImageBudgetCount` from
 * 0.2.3 on. The profile this plugin builds is hand-written rather than
 * resolved by the host, so it has to carry every spelling at once — and the
 * host line that does not know a key ignores it.
 *
 * Naming them here, rather than inlining the object at the call site, is
 * what keeps the route object assignable to the resolved-profile type of
 * either host line: the extra keys reach the object through a spread, and a
 * spread is not subject to the excess-property check that a written-out
 * property is.
 */
type RouteImageBudgetFields = Pick<
  ResolvedPiAiProviderProfile,
  'maxRequestImageBytes' | 'requestImagePixelBudget' | 'maxRequestImages' | 'imageOffloadCountQuantum'
> & {
  /** 0.2.2 and earlier: the resolved profile's per-image cap. */
  requestImageMaxBytes: number
  /** 0.2.3 and later: the same cap, under its new resolved-profile name. */
  maxImageBytes: number
  /** 0.2.3 and later: required divisor of the aggregate byte budget. */
  requestImageBudgetCount: number
}

/**
 * The image-request policy this hand-built route hands to `dsh-llm-pi-ai`.
 *
 * @returns The budget fields, in every spelling the host lines read.
 */
function requestImageBudgets(): RouteImageBudgetFields {
  return REQUEST_IMAGE_BUDGETS
}

/** Unknown price, stated as zero rather than invented. */
const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/**
 * The reasoning levels pi-ai knows, in its own order.
 *
 * pi-ai's own list is `off, minimal, low, medium, high, xhigh, max`; upstream
 * declares `default, low, medium, high, xhigh, max`. The two overlap on five
 * names. `default` has no pi-ai counterpart — it is the effort upstream uses
 * when the client names none — and `minimal` is a pi-ai level upstream does
 * not offer.
 */
const PI_THINKING_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

/**
 * Whether the request should use upstream's adaptive thinking form.
 *
 * Upstream now describes the thinking form each model accepts, and for the
 * models that declare effort levels it is the adaptive one:
 * `thinking: {type: "adaptive"}`, with the effort travelling beside it in
 * `output_config.effort`.
 *
 * pi-ai's default for an Anthropic-compatible provider is the budget form
 * (`thinking: {type: "enabled", budget_tokens}`). The gateway accepts that
 * too — measured on 2026-12-03, where it produced thinking blocks exactly as
 * the adaptive form did — but it carries no effort, so the levels upstream
 * declares would have nowhere to travel. The adaptive form is therefore used
 * for the models upstream declares effort levels for, and only for those: a
 * model upstream says nothing about keeps the form it had.
 *
 * A `forced_off` model is excluded outright: every request it serves must
 * leave reasoning off, and asking for the adaptive form is the one thing that
 * could turn it on.
 *
 * @param model - Catalog entry to describe.
 * @returns Whether the adaptive form is used for this model.
 */
function usesAdaptiveThinking(model: CatalogModel): boolean {
  if (model.thinkingMode === 'forced_off') return false
  return model.variants?.adaptive === true
    && model.effortLevels !== undefined
    && model.effortLevels.length > 0
}

/**
 * Whether the descriptor may claim this model reasons.
 *
 * A `forced_off` model is one upstream refuses to reason with — the app's own
 * resolver answers `invalid parameter` for an enabled request — so a descriptor
 * that still claimed reasoning would let the host ask for a level the gateway
 * refuses. When upstream lists the `none-thinking` form the request is allowed
 * to say so explicitly, so reasoning stays declared and the level map offers
 * nothing but `off`; without that form there is no form to send at all, and the
 * model is published as one that does not reason.
 *
 * @param model - Catalog entry to describe.
 * @returns The `reasoning` flag the descriptor carries.
 */
function declaredReasoning(model: CatalogModel): boolean {
  if (model.reasoning !== true) return false
  if (model.thinkingMode !== 'forced_off') return true
  return model.variants?.noneThinking === true
}

/** Every effort level pi-ai knows, hidden. */
function hiddenEffortLevels(): Record<string, string | null> {
  return Object.fromEntries(PI_THINKING_LEVELS.map(level => [level, null]))
}

/**
 * Build pi-ai's level map from the levels upstream declares.
 *
 * pi-ai reads the map in two ways. A level's *presence* decides whether the
 * host may offer it, and its *value* is the string that travels on the wire.
 * A level upstream does not declare is mapped to `null`, which hides it — so
 * the host offers exactly the levels the gateway serves, and not one more.
 *
 * The `off` level is the exception and is not a wire value: pi-ai sends
 * `thinking: {type: "disabled"}` for it, which the gateway refuses for a model
 * whose reasoning is mandatory. It is therefore pinned to `null` for such a
 * model — hiding the option and keeping the refusal out of the conversation —
 * and left unmentioned for a model whose reasoning can be turned off.
 *
 * Two modes the 3.1.23 app added decide the map outright, because neither is a
 * question about levels:
 *
 * - `forced_off` leaves `off` as the only level there is, so the request the
 *   gateway accepts is the only request the host can ask for.
 * - `hidden` offers no level at all, which is what upstream means by hiding the
 *   control; reasoning then follows the model's own flag at upstream's default
 *   effort.
 *
 * @param model - Catalog entry to describe.
 * @returns The map, or undefined when the model offers no thinking control.
 */
function toThinkingLevelMap(model: CatalogModel): Record<string, string | null> | undefined {
  if (!declaredReasoning(model)) return undefined
  const mode = model.thinkingMode
  if (mode === 'forced_off') return hiddenEffortLevels()
  if (mode === 'hidden') return { off: null, ...hiddenEffortLevels() }
  const levels = model.effortLevels
  if (levels === undefined || levels.length === 0) {
    // Upstream declares no levels for this model, so the plugin invents none:
    // the reasoning mode alone decides whether the option to turn reasoning
    // off exists.
    return model.reasoningOptional === true ? undefined : { off: null }
  }
  const map: Record<string, string | null> = {}
  if (model.reasoningOptional !== true) map.off = null
  for (const level of PI_THINKING_LEVELS) {
    map[level] = levels.includes(level) ? level : null
  }
  return map
}

/**
 * Translate one catalog entry into the descriptor pi-ai expects.
 *
 * Capabilities come from upstream rather than being assumed, so a model that
 * loses tool support upstream stops advertising it here. `video` is dropped from
 * the declared input modalities because pi-ai models images, not video.
 *
 * Three gateway quirks are encoded here, all measured against the live endpoint:
 *
 * - `authorization` is why this descriptor carries `headers` at all. pi-ai's
 *   anthropic client sends the resolved apiKey as `x-api-key`, and MiniMax
 *   rejects that alone with 401 "token is required"; it accepts both headers, so
 *   the bearer value is added alongside rather than replacing it.
 * - `thinkingLevelMap.off` is how a model says "reasoning cannot be turned
 *   off". pi-ai answers an explicit `thinkingEnabled: false` with
 *   `thinking: {type: "disabled"}` whenever `off` is not `null`, and omits the
 *   field entirely when it is. Which of the two a model needs is upstream's
 *   call, not this plugin's: `thinking_config.mode` is `switchable` for a model
 *   that accepts the disabled form and `forced_on` for one that refuses it with
 *   `400 ... requires adaptive thinking` (measured on 2026-12-03). So the
 *   restriction is declared only where it is real — pinning `off` to `null` for
 *   a switchable model would make its reasoning impossible to turn off, and
 *   leaving it unset for a forced_on model would make the gateway answer 400.
 * - `compat.forceAdaptiveThinking` is how the effort levels reach the wire.
 *   Upstream declares them per model (`effort_options`) and asks for the
 *   adaptive form (`variants`), which pi-ai sends as
 *   `thinking: {type: "adaptive"}` with the chosen level in
 *   `output_config.effort`. The gateway accepts that pair (measured on
 *   2026-12-03), and the levels it declares are the only ones the host is
 *   offered.
 * - `reasoning` is narrowed for a `forced_off` model, because a model upstream
 *   refuses to reason with must not advertise reasoning at all unless it also
 *   declares the `none-thinking` form the request is then allowed to send. The
 *   two modes the 3.1.23 app added (`forced_off`, `hidden`) are why the
 *   descriptor is built from the mode rather than from "is reasoning optional".
 *
 * @param model - Catalog entry to describe.
 * @param baseUrl - Region gateway base the anthropic client extends.
 * @param authorization - Value for the `Authorization` header, when signed in.
 * @returns The pi-ai model descriptor.
 */
function toPiModel(
  model: CatalogModel,
  baseUrl: string,
  authorization?: string,
): Model<'anthropic-messages'> {
  const input = model.inputModalities.includes('image') ? (['text', 'image'] as const) : (['text'] as const)
  const thinkingLevelMap = toThinkingLevelMap(model)
  return {
    id: model.id,
    name: model.name,
    api: 'anthropic-messages',
    provider: MINIMAXCODE_PROVIDER_ID,
    baseUrl,
    reasoning: declaredReasoning(model),
    input: [...input],
    cost: { ...NO_COST },
    contextWindow: model.contextWindow,
    maxTokens: model.maxOutputTokens ?? 128000,
    ...(authorization === undefined ? {} : { headers: { authorization } }),
    // Upstream's adaptive thinking form, for the models that declare effort
    // levels. pi-ai sends `thinking: {type: "adaptive"}` and carries the
    // chosen level beside it in `output_config.effort`; the gateway accepts
    // both (measured on 2026-12-03).
    ...(usesAdaptiveThinking(model) ? { compat: { forceAdaptiveThinking: true } } : {}),
    // A reasoning model with optional reasoning declares no level map at all:
    // pi-ai reads an absent `off` as "supported", so it offers the level and
    // sends `thinking: {type: "disabled"}` when the user picks it. A model
    // whose reasoning is mandatory pins `off` to `null`, which both hides the
    // option and keeps the gateway's refusal out of the conversation. A model
    // that declares effort levels also gets exactly those levels, and no
    // others.
    ...(thinkingLevelMap === undefined ? {} : { thinkingLevelMap }),
  }
}

/** Options for building the provider. */
export interface AdapterOptions {
  catalog: MinimaxCatalog
  /** Region whose gateway the models are served from. */
  region: () => MinimaxRegion
  /** Live token, read fresh per call so a re-login takes effect at once. */
  resolveApiKey: () => Promise<string | undefined>
  /**
   * Live token for the `Authorization` header, read synchronously because the
   * model descriptors that carry it are built inside `getModels()`.
   */
  bearerToken: () => string | undefined
  /**
   * Called with the usage the gateway reported for a finished request.
   *
   * The counters come from the upstream response, not from an estimate of the
   * transcript, so what is reported is what was actually billed.
   */
  onUsage?: (model: string, usage: ModelUsage) => void
  /**
   * Resolve the host's durable attachment service at request time.
   *
   * Required for image input: without it the pi-ai adapter rejects any message
   * carrying an image with `UNSUPPORTED_CONTENT`, because it cannot turn a
   * durable reference into request bytes. Optional here only so a host that
   * provides no such service can still load this plugin and serve text.
   */
  resolveAttachments?: PiAiAdapterOptions['resolveAttachments']
  /** Bridge one attachment into the current tool execution world. */
  resolveImageAccess?: PiAiAdapterOptions['resolveImageAccess']
  /**
   * Optional direct image-generation bridge. When supplied, H3 image models
   * are advertised in DSH's model picker and intercepted before reaching the
   * text chat gateway.
   */
  imageGeneration?: ImageStreamBridgeOptions
  /**
   * Called before a call is prepared, so the caller can choose the account
   * for it. The token the model descriptor carries is read right after this
   * returns, so the choice made here is the one the request is sent with.
   */
  beforeCall?: () => Promise<void>
  /** The account `beforeCall` last selected, for the outcome below. */
  currentAccountId?: () => string | undefined
  /**
   * Called when a call's stream ends.
   *
   * `ok` means the stream ran to completion, so a cooldown recorded for this
   * account no longer applies. A failure carries the message and status the
   * transport reported, which is what decides how long to skip the account.
   */
  onCallOutcome?: (accountId: string, outcome: CallOutcome) => void
}

/** What a call's stream ended with, as the pool needs to know it. */
export type CallOutcome =
  | { ok: true }
  | { ok: false; message: string; status?: number }

/**
 * Watch every call for the pool: choose the account first, report how it ended.
 *
 * This sits outside the metered wrapper so it sees a failure whatever layer
 * raised it — the host's transport, the image bridge, or the stream idle
 * timeout. It never retries anything: a stream that already produced output
 * may have been billed, so the only reaction is to record the refusal and let
 * the next request be the one that goes elsewhere.
 */
class ObservingAdapter extends LlmAdapter {
  readonly #inner: LlmAdapter
  readonly #options: AdapterOptions

  constructor(inner: LlmAdapter, options: AdapterOptions) {
    super()
    this.#inner = inner
    this.#options = options
  }

  providerInfo(provider: string): LlmProviderInfo {
    return this.#inner.providerInfo(provider)
  }

  providerRetryPolicy(provider: string): ResolvedRetryPolicy | undefined {
    return this.#inner.providerRetryPolicy(provider)
  }

  async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return this.#inner.listModels(provider)
  }

  resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    return this.#inner.resolveModel(provider, model, signal)
  }

  async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    await this.#options.beforeCall?.()
    const call = await this.#inner.prepareCall(provider, model, signal)
    // Captured now, not read when the stream ends: later requests may already
    // have selected another account, and this stream belongs to this one.
    const accountId = this.#options.currentAccountId?.()
    return { ...call, stream: (options: GenerateOptions) => this.#observe(call.stream(options), accountId) }
  }

  stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return this.#observe(this.#inner.stream(options), this.#options.currentAccountId?.())
  }

  /** Copy the stream through, reporting only how it ended. */
  async *#observe(chunks: AsyncIterable<StreamChunk>, accountId: string | undefined): AsyncIterable<StreamChunk> {
    try {
      for await (const chunk of chunks) yield chunk
    } catch (error) {
      if (accountId !== undefined) {
        this.#options.onCallOutcome?.(accountId, { ok: false, ...failureFromError(error) })
      }
      throw error
    }
    if (accountId !== undefined) this.#options.onCallOutcome?.(accountId, { ok: true })
  }
}

/** What {@link createMinimaxCodeAdapter} hands back. */
export interface AdapterBundle {
  /**
   * The adapter the host registers.
   *
   * It is the pi-ai adapter itself, or a wrapper around it that copies the
   * usage counters out of the stream.
   */
  adapter: LlmAdapter
  /** Drop cached profiles so the next pick rebuilds them. */
  invalidate: () => void
}

/**
 * An adapter that reports what each request used.
 *
 * The usage counters ride on the stream the gateway already sends, so
 * measuring costs nothing extra: the chunk is copied out of the stream and
 * handed to the callback, and the chunk itself still reaches the host
 * unchanged. Both entry points are covered — the plain stream and the one a
 * prepared call dispatches through — because the host may use either.
 */
class MeteredAdapter extends LlmAdapter {
  readonly #inner: PiAiAdapter
  readonly #onUsage?: (model: string, usage: ModelUsage) => void
  readonly #imageGeneration?: ImageStreamBridgeOptions

  constructor(
    inner: PiAiAdapter,
    onUsage?: (model: string, usage: ModelUsage) => void,
    imageGeneration?: ImageStreamBridgeOptions,
  ) {
    super()
    this.#inner = inner
    this.#onUsage = onUsage
    this.#imageGeneration = imageGeneration
  }

  providerInfo(provider: string): LlmProviderInfo {
    return this.#inner.providerInfo(provider)
  }

  providerRetryPolicy(provider: string): ResolvedRetryPolicy | undefined {
    return this.#inner.providerRetryPolicy(provider)
  }

  async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    const models = await this.#inner.listModels(provider)
    if (this.#imageGeneration === undefined) return models
    const existing = new Set(models.map(entry => entry.id.toLowerCase()))
    const extras = listImageModels(provider).filter(entry => !existing.has(entry.id.toLowerCase()))
    return [...models, ...extras]
  }

  resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    if (this.#imageGeneration !== undefined && isImageGenerationModel(model)) {
      return Promise.resolve(resolveImageModelInfo(provider, model))
    }
    return this.#inner.resolveModel(provider, model, signal)
  }

  async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    if (this.#imageGeneration !== undefined && isImageGenerationModel(model)) {
      const bridge = this.#imageGeneration
      const canonical = resolveCanonicalImageModelId(model) ?? model
      return {
        model: resolveImageModelInfo(provider, canonical),
        stream: (options: GenerateOptions) => this.#metered(streamImageModelCall(options, bridge), canonical),
      }
    }
    const prepared = await this.#inner.prepareCall(provider, model, signal)
    return { ...prepared, stream: (options: GenerateOptions) => this.#metered(prepared.stream(options), model) }
  }

  stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (this.#imageGeneration !== undefined && isImageGenerationModel(options.model)) {
      const canonical = resolveCanonicalImageModelId(options.model) ?? options.model
      return this.#metered(streamImageModelCall(options, this.#imageGeneration), canonical)
    }
    return this.#metered(this.#inner.stream(options), options.model)
  }

  /** Copy the usage out of a stream, leaving the stream itself untouched. */
  #metered(chunks: AsyncIterable<StreamChunk>, model: string): AsyncIterable<StreamChunk> {
    const onUsage = this.#onUsage
    if (onUsage === undefined) return chunks
    return {
      async *[Symbol.asyncIterator]() {
        for await (const chunk of chunks) {
          if (chunk.type === 'usage') {
            const usage = chunk.usage
            onUsage(model, {
              inputTokens: usage.inputTokens,
              outputTokens: usage.outputTokens,
              cacheReadTokens: usage.cacheReadTokens ?? 0,
              cacheWriteTokens: usage.cacheWriteTokens ?? 0,
              reasoningTokens: usage.reasoningTokens ?? 0,
            })
          }
          yield chunk
        }
      },
    }
  }
}

/**
 * Build the DSH adapter that serves the catalog.
 *
 * The model list is rebuilt on demand rather than snapshotted, which is what
 * lets a refresh upstream appear without restarting the host.
 *
 * @param options - Catalog, region and token resolution.
 * @returns The adapter plus a way to drop its cached profiles.
 */
export function createMinimaxCodeAdapter(options: AdapterOptions): AdapterBundle {
  const { catalog } = options
  const buildModels = () => {
    const token = options.bearerToken()
    const authorization = token === undefined ? undefined : `Bearer ${token}`
    return catalog.current().map((model) => toPiModel(model, chatBaseUrl(options.region()), authorization))
  }
  const provider: Provider = { ...createProvider({
      id: MINIMAXCODE_PROVIDER_ID,
      name: 'MiniMax Code',
      auth: {
        apiKey: {
          name: 'MiniMax Code access token',
          async resolve({ credential }: { credential?: { key?: string } }) {
            const apiKey = credential?.key
            return apiKey === undefined || apiKey.length === 0
              ? undefined
              : { auth: { apiKey }, source: 'MiniMax Code' }
          },
        },
      },
      models: buildModels(),
      api: anthropicMessagesApi(),
    }),
    // Delegated to a live read: stream dispatch still runs through the
    // constructed provider while the catalog answer tracks the upstream refresh.
    getModels: () => buildModels(),
  }
  /**
   * Build a fresh route map for the catalog and region of this moment.
   *
   * `getModels` already reads the live catalog on every call, so the model list
   * needs no invalidation; what a refresh does invalidate is the per-model state
   * carried by the route — configured maxTokens and recorded model errors, which
   * would otherwise outlive a catalog or region change.
   */
  const buildProfiles = (): Map<string, ResolvedPiAiProviderProfile> => {
    const route: ResolvedPiAiProviderProfile = {
      provider: MINIMAXCODE_PROVIDER_ID,
      displayName: 'MiniMax Code',
      streamIdleTimeoutMs: MINIMAX_STREAM_IDLE_TIMEOUT_MS,
      retryPolicy: resolveRetryPolicy(undefined, 'dsh-connect-minimaxcode retryPolicy'),
      configuredMaxTokens: new Map(),
      modelErrors: new Map(),
      ...requestImageBudgets(),
      piProvider: provider,
    }
    return new Map([[MINIMAXCODE_PROVIDER_ID, route]])
  }
  let profiles = buildProfiles()
  const inner = new PiAiAdapter({
    profiles: () => profiles,
    resolveApiKey: options.resolveApiKey,
    auth: INERT_AUTH,
    // Image input is not a model capability this plugin can grant by itself:
    // pi-ai needs the host's durable attachment store to turn a stored
    // reference into request bytes, and refuses the call without it. Passing
    // the two hooks is what makes the image modalities the catalog advertises
    // actually usable. A host that provides no attachment service passes
    // `undefined`, and text-only calls keep working unchanged.
    ...options.resolveAttachments === undefined ? {} : { resolveAttachments: options.resolveAttachments },
    ...options.resolveImageAccess === undefined ? {} : { resolveImageAccess: options.resolveImageAccess },
  })
  const metered = options.onUsage === undefined && options.imageGeneration === undefined
    ? inner
    : new MeteredAdapter(inner, options.onUsage, options.imageGeneration)
  const adapter = options.beforeCall === undefined && options.onCallOutcome === undefined
    ? metered
    : new ObservingAdapter(metered, options)
  return {
    adapter,
    invalidate: () => {
      profiles = buildProfiles()
    },
  }
}

/** The endpoint the models are pointed at, for the status card and logs. */
export function endpointFor(region: MinimaxRegion): string {
  return chatBaseUrl(region)
}

/** Re-exported so callers share one notion of the credential shape. */
export type { Credential }