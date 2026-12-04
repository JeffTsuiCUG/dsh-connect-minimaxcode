/**
 * What the adapter publishes, and what `invalidate()` actually guarantees.
 *
 * The model list is served by `getModels`, a closure over the live catalog, so
 * it is fresh on every call and needs no invalidation. What *does* carry state
 * is the profile: `configuredMaxTokens` and `modelErrors` accumulate as the
 * host configures and runs models, and a catalog or region change must not
 * leave that stale state attached. These tests pin both halves so the two
 * responsibilities cannot be confused again.
 *
 * `PiAiAdapter` keeps no public accessor for its `profiles` callback, so the
 * constructor is mocked to capture it — that callback is exactly the map the
 * adapter resolves per operation, and capturing it leaves production untouched.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MinimaxCatalog, CatalogModel } from '../src/catalog.ts'
import type { Credential } from '../src/auth.ts'

/** The captured `profiles` callback of the most recent PiAiAdapter build. */
let lastProfiles: (() => ReadonlyMap<string, unknown>) | undefined

vi.mock('@deepseek-ai/dsh-llm-pi-ai', () => ({
  PiAiAdapter: class {
    constructor(options: { profiles: () => ReadonlyMap<string, unknown> }) {
      lastProfiles = options.profiles
    }
  },
}))

const { createMinimaxCodeAdapter } = await import('../src/adapter.ts')

function model(id: string): CatalogModel {
  return {
    id,
    name: id,
    contextWindow: 200000,
    maxOutputTokens: 128000,
    toolCall: true,
    reasoning: true,
    inputModalities: ['text'],
    attachment: false,
  }
}

/** A catalog stub whose contents the test swaps between calls. */
function fakeCatalog(models: CatalogModel[]): MinimaxCatalog {
  return {
    source: 'live',
    error: undefined,
    current: () => models,
    invalidate: vi.fn(),
  } as unknown as MinimaxCatalog
}

const credential: Credential = { token: 'test-token', claims: { exp: Math.floor(Date.now() / 1000) + 3600 } }

/** Bearer values the adapter asked for, newest last. */
let bearerReads: (string | undefined)[] = []

function build(catalog: MinimaxCatalog, bearer: () => string | undefined = () => credential.token) {
  lastProfiles = undefined
  bearerReads = []
  return createMinimaxCodeAdapter({
    catalog,
    region: () => 'cn',
    resolveApiKey: async () => credential.token,
    bearerToken: () => {
      const token = bearer()
      bearerReads.push(token)
      return token
    },
  })
}

/** The profile the adapter resolves right now. */
function profile(): { piProvider?: { getModels?: () => { id: string; headers?: Record<string, string>; reasoning?: boolean; thinkingLevelMap?: Record<string, string | null>; compat?: { forceAdaptiveThinking?: boolean } }[] }; configuredMaxTokens?: Map<string, number>; modelErrors?: Map<string, Error> } {
  expect(lastProfiles, 'PiAiAdapter was never constructed').toBeDefined()
  return [...lastProfiles!().values()][0] as never
}

function publishedIds(): string[] {
  return (profile().piProvider?.getModels?.() ?? []).map(m => m.id)
}

/** Descriptors as pi-ai receives them, including any headers. */
function publishedModels(): { id: string; headers?: Record<string, string> }[] {
  return profile().piProvider?.getModels?.() ?? []
}

/** Descriptors with the fields the thinking form is carried on. */
function publishedDescriptors(): {
  id: string
  reasoning?: boolean
  thinkingLevelMap?: Record<string, string | null>
  compat?: { forceAdaptiveThinking?: boolean }
}[] {
  return profile().piProvider?.getModels?.() ?? []
}

describe('the thinking form the adapter publishes', () => {
  beforeEach(() => {
    lastProfiles = undefined
  })

  it('keeps the budget form for a model upstream declares no effort levels for', () => {
    // Upstream says nothing about effort for this model, so the plugin invents
    // nothing: the request keeps the shape it had, and no level is offered.
    build(fakeCatalog([model('M-A')]))
    const descriptor = publishedDescriptors()[0]!
    expect(descriptor.compat?.forceAdaptiveThinking).toBeUndefined()
    // The map carries only the "reasoning cannot be turned off" marker; no
    // effort level is named.
    expect(Object.keys(descriptor.thinkingLevelMap ?? {})).toEqual(['off'])
  })

  it('asks for the adaptive form for a model upstream declares effort levels for', () => {
    build(fakeCatalog([{
      ...model('M-A'),
      variants: { adaptive: true, noneThinking: true },
      effortLevels: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    }]))
    expect(publishedDescriptors()[0]!.compat?.forceAdaptiveThinking).toBe(true)
  })

  it('does not ask for the adaptive form when upstream lists no adaptive variant', () => {
    build(fakeCatalog([{
      ...model('M-A'),
      variants: { adaptive: false, noneThinking: true },
      effortLevels: ['default', 'high'],
    }]))
    expect(publishedDescriptors()[0]!.compat?.forceAdaptiveThinking).toBeUndefined()
  })

  it('offers exactly the effort levels upstream declares', () => {
    build(fakeCatalog([{
      ...model('M-A'),
      reasoningOptional: false,
      variants: { adaptive: true, noneThinking: true },
      effortLevels: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    }]))
    // `minimal` is a pi-ai level upstream does not serve, so it is hidden;
    // `off` is hidden because this model's reasoning is mandatory.
    expect(publishedDescriptors()[0]!.thinkingLevelMap).toEqual({
      off: null,
      minimal: null,
      low: 'low',
      medium: 'medium',
      high: 'high',
      xhigh: 'xhigh',
      max: 'max',
    })
  })

  it('leaves the option to turn reasoning off on a model whose reasoning is optional', () => {
    build(fakeCatalog([{
      ...model('M-A'),
      reasoningOptional: true,
      variants: { adaptive: true, noneThinking: true },
      effortLevels: ['default', 'high'],
    }]))
    const map = publishedDescriptors()[0]!.thinkingLevelMap!
    // `off` is left unmentioned, which is how pi-ai is told the option exists.
    expect('off' in map).toBe(false)
    expect(map.minimal).toBeNull()
    expect(map.low).toBeNull()
    expect(map.high).toBe('high')
    expect(map.xhigh).toBeNull()
  })

  it('hides the option to turn reasoning off on a model whose reasoning is mandatory', () => {
    build(fakeCatalog([{
      ...model('M-A'),
      reasoningOptional: false,
      variants: { adaptive: true, noneThinking: true },
      effortLevels: ['default', 'high'],
    }]))
    expect(publishedDescriptors()[0]!.thinkingLevelMap!.off).toBeNull()
  })
})

describe('adapter model publication', () => {
  beforeEach(() => {
    lastProfiles = undefined
  })

  it('publishes the catalog as it stands', () => {
    build(fakeCatalog([model('M-A')]))
    expect(publishedIds()).toEqual(['M-A'])
  })

  it('serves the live catalog without any invalidation', () => {
    const models = [model('M-A')]
    build(fakeCatalog(models))
    expect(publishedIds()).toEqual(['M-A'])

    // A refresh landing upstream is visible at once: getModels is a closure
    // over the catalog, not a snapshot taken at construction.
    models.push(model('M-B'))
    expect(publishedIds()).toEqual(['M-A', 'M-B'])
  })

  it('reflects a model retired upstream', () => {
    const models = [model('M-A'), model('M-B')]
    build(fakeCatalog(models))
    expect(publishedIds()).toEqual(['M-A', 'M-B'])
    models.length = 0
    models.push(model('M-C'))
    expect(publishedIds()).toEqual(['M-C'])
  })
})

describe('invalidate()', () => {
  beforeEach(() => {
    lastProfiles = undefined
  })

  it('keeps the published model list stable when nothing changed', () => {
    const { invalidate } = build(fakeCatalog([model('M-A')]))
    invalidate()
    invalidate()
    expect(publishedIds()).toEqual(['M-A'])
  })

  it('discards the configured maxTokens cached on the profile', () => {
    const { invalidate } = build(fakeCatalog([model('M-A')]))
    profile().configuredMaxTokens!.set('M-A', 4096)
    expect(profile().configuredMaxTokens!.size).toBe(1)

    invalidate()

    // A region or catalog change must not carry the old ceiling forward.
    expect(profile().configuredMaxTokens!.size).toBe(0)
  })

  it('discards model errors recorded against the previous catalog', () => {
    const { invalidate } = build(fakeCatalog([model('M-A')]))
    profile().modelErrors!.set('M-A', new Error('upstream 503'))
    expect(profile().modelErrors!.size).toBe(1)

    invalidate()

    expect(profile().modelErrors!.size).toBe(0)
  })

  it('replaces the profile rather than mutating it in place', () => {
    const { invalidate } = build(fakeCatalog([model('M-A')]))
    const before = profile()
    invalidate()
    const after = profile()
    expect(after).not.toBe(before)
    expect(after.configuredMaxTokens).not.toBe(before.configuredMaxTokens)
    expect(after.modelErrors).not.toBe(before.modelErrors)
  })

  it('keeps one profile, for the one provider route', () => {
    const { invalidate } = build(fakeCatalog([model('M-A')]))
    invalidate()
    expect(lastProfiles!().size).toBe(1)
    expect([...lastProfiles!().keys()]).toEqual(['minimaxcode'])
  })
})

describe('the Authorization header models carry', () => {
  beforeEach(() => {
    lastProfiles = undefined
  })

  /**
   * pi-ai's anthropic client sends the resolved apiKey as `x-api-key`, and
   * MiniMax's gateway answers 401 `{"code":401,"message":"token is required"}`
   * for that header alone. It accepts both headers, so every model descriptor
   * must carry the bearer value as well — measured against the live gateway,
   * not inferred.
   */
  it('is set on every published model when a token exists', () => {
    build(fakeCatalog([model('M-A'), model('M-B')]))
    const headers = publishedModels().map(m => m.headers?.authorization)
    expect(headers).toEqual(['Bearer test-token', 'Bearer test-token'])
  })

  it('is absent rather than empty when there is no token', () => {
    build(fakeCatalog([model('M-A')]), () => undefined)
    expect(publishedModels()[0]?.headers).toBeUndefined()
  })

  it('is read fresh on every getModels call, so a re-login needs no restart', () => {
    let token: string | undefined = 'first-token'
    build(fakeCatalog([model('M-A')]), () => token)

    expect(publishedModels()[0]?.headers?.authorization).toBe('Bearer first-token')

    token = 'second-token'
    expect(publishedModels()[0]?.headers?.authorization).toBe('Bearer second-token')
    // The descriptor is rebuilt from the live token rather than captured once:
    // the newest read is the current token, and more than one read happened.
    expect(bearerReads.at(-1)).toBe('second-token')
    expect(bearerReads.length).toBeGreaterThan(1)
  })

  it('stops carrying a token once the desktop app signs out', () => {
    let token: string | undefined = 'live-token'
    build(fakeCatalog([model('M-A')]), () => token)
    expect(publishedModels()[0]?.headers?.authorization).toBe('Bearer live-token')

    token = undefined
    expect(publishedModels()[0]?.headers).toBeUndefined()
  })

  it('does not disturb the rest of the descriptor', () => {
    build(fakeCatalog([model('M-A')]))
    const descriptor = publishedModels()[0] as unknown as Record<string, unknown>
    expect(descriptor['api']).toBe('anthropic-messages')
    expect(descriptor['provider']).toBe('minimaxcode')
    // The SDK base, which pi-ai extends with /v1/messages. A trailing /v1 here
    // doubled the version segment and the gateway answered 503.
    expect(descriptor['baseUrl']).toBe('https://agent.minimax.cn/mavis/api/v1/llm')
  })
})

describe('the thinking requirement', () => {
  beforeEach(() => {
    lastProfiles = undefined
  })

  /**
   * Every MiniMax model here requires reasoning, and pi-ai turns an explicit
   * `thinkingEnabled: false` into `thinking: {type: "disabled"}`, which the
   * gateway refuses with `400 ... requires adaptive thinking`. Marking the "off"
   * level unsupported makes pi-ai omit the field instead, which the gateway
   * accepts.
   */
  it('marks "off" unsupported so pi-ai never sends thinking disabled', () => {
    build(fakeCatalog([model('M-A')]))
    const descriptor = publishedModels()[0] as unknown as { thinkingLevelMap?: Record<string, unknown> }
    expect(descriptor.thinkingLevelMap).toEqual({ off: null })
  })

  it('pins "off" to null when upstream says reasoning is mandatory', () => {
    build(fakeCatalog([{ ...model('M-A'), reasoningOptional: false }]))
    const descriptor = publishedModels()[0] as unknown as { thinkingLevelMap?: Record<string, unknown> }
    expect(descriptor.thinkingLevelMap).toEqual({ off: null })
  })

  /**
   * A model upstream marks `switchable` accepts `thinking: {type: "disabled"}`
   * (measured 200 on the live gateway), and pi-ai only sends that form when
   * `thinkingLevelMap.off` is not `null`. Leaving the level out of the map
   * therefore both offers the option and makes it work — the defect this
   * fixes was pinning `off` for every reasoning model, which left M3's
   * reasoning impossible to turn off.
   */
  it('leaves "off" available for a model whose reasoning is optional', () => {
    build(fakeCatalog([{ ...model('M-A'), reasoningOptional: true }]))
    const descriptor = publishedModels()[0] as unknown as { thinkingLevelMap?: Record<string, unknown> }
    // An absent `off` is what "supported" looks like: pi-ai reads it as
    // supported and sends `thinking: {type: "disabled"}` when the user picks
    // the level, which the gateway accepts for a switchable model.
    expect(descriptor.thinkingLevelMap?.off).not.toBeNull()
    // Nothing else is pinned either, so pi-ai's own defaults still decide
    // which levels a conversation offers.
    expect(Object.keys(descriptor.thinkingLevelMap ?? {})).toEqual([])
  })

  it('leaves a non-reasoning model alone', () => {
    const plain = { ...model('M-A'), reasoning: false }
    build(fakeCatalog([plain]))
    const descriptor = publishedModels()[0] as unknown as { reasoning?: boolean; thinkingLevelMap?: unknown }
    expect(descriptor.reasoning).toBe(false)
    expect(descriptor.thinkingLevelMap).toBeUndefined()
  })
})

/**
 * The two thinking modes the 3.1.23 app added.
 *
 * Both were read as "reasoning is mandatory" before, which is wrong in opposite
 * directions: a `forced_off` model must never be asked to reason, and a
 * `hidden` model must not be offered a control at all. The app's own resolver
 * answers `invalid parameter` for a request that contradicts the mode, so the
 * descriptor has to make the contradicting request impossible to send.
 */
describe('the thinking modes the 3.1.23 app added', () => {
  beforeEach(() => {
    lastProfiles = undefined
  })

  it('offers nothing but "off" for a model upstream forces reasoning off', () => {
    // Upstream lists the `none-thinking` form, so the request may say so
    // explicitly: `off` is left unmentioned, which is how pi-ai is told the
    // level is supported, and every other level is hidden.
    build(fakeCatalog([{
      ...model('M-A'),
      thinkingMode: 'forced_off',
      variants: { adaptive: true, noneThinking: true },
      effortLevels: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    }]))
    const descriptor = publishedDescriptors()[0]!
    expect(descriptor.reasoning).toBe(true)
    expect('off' in (descriptor.thinkingLevelMap ?? {})).toBe(false)
    expect(descriptor.thinkingLevelMap).toEqual({
      minimal: null,
      low: null,
      medium: null,
      high: null,
      xhigh: null,
      max: null,
    })
    // The adaptive form is the one thing that could turn reasoning back on.
    expect(descriptor.compat?.forceAdaptiveThinking).toBeUndefined()
  })

  it('publishes a forced-off model without reasoning when upstream lists no disabled form', () => {
    // With no form to send, the only honest descriptor is one that does not
    // reason: pi-ai then omits `thinking` altogether rather than sending a
    // form the gateway refuses.
    build(fakeCatalog([{
      ...model('M-A'),
      thinkingMode: 'forced_off',
      variants: { adaptive: true, noneThinking: false },
      effortLevels: ['default', 'high'],
    }]))
    const descriptor = publishedDescriptors()[0]!
    expect(descriptor.reasoning).toBe(false)
    expect(descriptor.thinkingLevelMap).toBeUndefined()
    expect(descriptor.compat?.forceAdaptiveThinking).toBeUndefined()
  })

  it('offers no thinking control at all for a hidden model', () => {
    // "Hidden" is upstream hiding the control: reasoning follows the model's
    // own flag at upstream's default effort, and no level is the host's to
    // choose — including the one that would turn reasoning off.
    build(fakeCatalog([{
      ...model('M-A'),
      thinkingMode: 'hidden',
      variants: { adaptive: true, noneThinking: true },
      effortLevels: ['default', 'low', 'high'],
    }]))
    const descriptor = publishedDescriptors()[0]!
    expect(descriptor.reasoning).toBe(true)
    expect(descriptor.thinkingLevelMap).toEqual({
      off: null,
      minimal: null,
      low: null,
      medium: null,
      high: null,
      xhigh: null,
      max: null,
    })
  })
})
