import { describe, expect, it, vi } from 'vitest'
import { MinimaxCatalog, parseCatalog, parseCatalogTtlSeconds, FALLBACK_MODELS } from '../src/catalog.ts'
import type { CatalogModel } from '../src/catalog.ts'
import type { Credential } from '../src/auth.ts'

/**
 * One of the built-in models, by id.
 *
 * The built-in list follows upstream's own order, so a test that names a
 * model by its position would move whenever upstream reorders — and would then
 * be testing the wrong model without saying so.
 */
function fallback(id: string): CatalogModel {
  const model = FALLBACK_MODELS.find(entry => entry.id === id)
  if (model === undefined) throw new Error(`no built-in model ${id}`)
  return { ...model }
}

/** A catalog document shaped exactly like the upstream one, with no personal data. */
const UPSTREAM = {
  version: '1.0',
  ttlSeconds: 300,
  providers: [
    {
      providerId: 'minimax',
      config: {
        name: 'Example',
        npm: '@ai-sdk/anthropic',
        models: {
          'Example-Text': {
            name: 'Text',
            attachment: false,
            reasoning: true,
            tool_call: true,
            limit: { context: 200000, output: 128000 },
            modalities: { input: ['text'], output: ['text'] },
          },
          'Example-Vision': {
            name: 'Vision',
            attachment: true,
            reasoning: true,
            tool_call: true,
            limit: { context: 512000, output: 128000 },
            modalities: { input: ['text', 'image', 'video'], output: ['text'] },
          },
          'Example-Plain': {
            name: 'Plain',
            limit: { context: 128000 },
          },
        },
      },
    },
    {
      providerId: 'other-vendor',
      config: { models: { 'Other-1': { name: 'Other' } } },
    },
  ],
}

const CREDENTIAL: Credential = { token: 'test-token', claims: { exp: 1_800_000_000, userId: 'test-account' } }

/** Names must start with MiniMax-, so the fixture uses that prefix. */
function renamed(): unknown {
  const doc = structuredClone(UPSTREAM) as { providers: { providerId: string; config: { models: Record<string, unknown> } }[] }
  const models = doc.providers[0]!.config.models
  doc.providers[0]!.config.models = Object.fromEntries(
    Object.entries(models).map(([key, value]) => [`MiniMax-${key.replace('Example-', '')}`, value]),
  )
  return doc
}

describe('parseCatalog', () => {
  it('reads ids from the keys and keeps capability flags', () => {
    const models = parseCatalog(renamed())
    expect(models.map((m) => m.id)).toEqual(['MiniMax-Text', 'MiniMax-Vision', 'MiniMax-Plain'])
    expect(models[0]).toMatchObject({ contextWindow: 200000, toolCall: true, reasoning: true, attachment: false })
    expect(models[1]).toMatchObject({ contextWindow: 512000, attachment: true, inputModalities: ['text', 'image', 'video'] })
  })

  it('defaults the output limit when upstream omits it', () => {
    const models = parseCatalog(renamed())
    expect(models[2]!.maxOutputTokens).toBeUndefined()
    expect(models[2]!.contextWindow).toBe(128000)
  })

  it('ignores other vendors and malformed documents', () => {
    expect(parseCatalog({ providers: [{ providerId: 'other', config: { models: { 'x': {} } } }] })).toEqual([])
    expect(parseCatalog(null)).toEqual([])
    expect(parseCatalog({ providers: 'nope' })).toEqual([])
  })

  it('declares the ceiling the gateway enforces, not the billing tier', () => {
    // Upstream's `limit.context` is the default window and the point where
    // input starts costing more; `context_window_options` lists what the
    // gateway will actually accept, and the largest one is the ceiling.
    const models = parseCatalog({
      providers: [{
        providerId: 'minimax',
        config: {
          models: {
            'MiniMax-M3.1-Flash': {
              name: 'M3.1-Flash',
              limit: { context: 512000, output: 128000 },
              context_window_options: [512000, 1000000],
              context_window_option_hints: { '1000000': 'higher_usage' },
            },
          },
        },
      }],
    })
    expect(models[0]!.contextWindow).toBe(1000000)
  })

  it('keeps the upstream window when no option is offered', () => {
    const models = parseCatalog({
      providers: [{
        providerId: 'minimax',
        config: { models: { 'MiniMax-M3': { name: 'M3', limit: { context: 512000 } } } },
      }],
    })
    expect(models[0]!.contextWindow).toBe(512000)
  })

  it('ignores a malformed window option list', () => {
    for (const options of [[], ['1000000'], [null], [0], [-1]]) {
      const models = parseCatalog({
        providers: [{
          providerId: 'minimax',
          config: {
            models: {
              'MiniMax-M3': { name: 'M3', limit: { context: 512000 }, context_window_options: options },
            },
          },
        }],
      })
      expect(models[0]!.contextWindow).toBe(512000)
    }
  })

  it('ships a built-in roster that declares the real ceiling', () => {
    // The fallback list must not claim a window the gateway would refuse, nor
    // one smaller than it accepts: a conversation past 512k used to be
    // reported as an overflow on every turn.
    for (const model of FALLBACK_MODELS) expect(model.contextWindow).toBe(1000000)
  })

  it('reads the reasoning mode upstream declares', () => {
    // `switchable` is the only mode whose reasoning can be turned off: the
    // gateway accepts `thinking: {type: "disabled"}` for those models and
    // refuses it for the rest with `400 ... requires adaptive thinking`.
    const models = parseCatalog({
      providers: [{
        providerId: 'minimax',
        config: {
          models: {
            'MiniMax-M3': { name: 'M3', reasoning: true, thinking_config: { mode: 'switchable', default_value: 'true' } },
            'MiniMax-M3.1-Flash': { name: 'M3.1-Flash', reasoning: true, thinking_config: { mode: 'forced_on' } },
            'MiniMax-M3.2': { name: 'M3.2', reasoning: true },
            'MiniMax-M3.3': { name: 'M3.3', reasoning: true, thinking_config: { mode: 'something-new' } },
          },
        },
      }],
    })
    expect(models[0]!.reasoningOptional).toBe(true)
    expect(models[1]!.reasoningOptional).toBe(false)
    // Upstream said nothing, or said something this plugin does not know:
    // both leave reasoning mandatory, and neither invents an answer.
    expect(models[2]!.reasoningOptional).toBeUndefined()
    expect(models[3]!.reasoningOptional).toBeUndefined()
  })

  it('records the effort levels upstream declares', () => {
    // Recorded, not acted on: pi-ai's level mapping still dispatches the
    // budget form for these models, so the names change no request yet.
    const models = parseCatalog({
      providers: [{
        providerId: 'minimax',
        config: {
          models: {
            'MiniMax-M3.1-Flash': {
              name: 'M3.1-Flash',
              reasoning: true,
              thinking_config: { mode: 'forced_on' },
              effort_options: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
              default_effort: 'default',
            },
            'MiniMax-M3': { name: 'M3', reasoning: true, thinking_config: { mode: 'switchable' } },
          },
        },
      }],
    })
    expect(models[0]!.effortLevels).toEqual(['default', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(models[1]!.effortLevels).toBeUndefined()
  })

  it('ignores a malformed effort level list', () => {
    for (const options of [[], 'default', [null, 3], [{}]]) {
      const models = parseCatalog({
        providers: [{
          providerId: 'minimax',
          config: { models: { 'MiniMax-M3': { name: 'M3', effort_options: options } } },
        }],
      })
      expect(models[0]!.effortLevels).toBeUndefined()
    }
  })

  it('treats a changed reasoning mode as a changed catalog', () => {
    // The mode is part of the descriptor the adapter publishes, so a model
    // that starts accepting a disabled thinking form must reach the host.
    const catalog = new MinimaxCatalog()
    const base = fallback('MiniMax-M3.1-Flash')
    expect(catalog.set([base], 'live')).toBe(true)
    expect(catalog.set([base], 'live')).toBe(false)
    expect(catalog.set([{ ...base, reasoningOptional: true }], 'live')).toBe(true)
  })

  it('treats changed effort levels as a changed catalog', () => {
    const catalog = new MinimaxCatalog()
    const base = fallback('MiniMax-M3.1-Flash')
    expect(catalog.set([base], 'live')).toBe(true)
    expect(catalog.set([base], 'live')).toBe(false)
    expect(catalog.set([{ ...base, effortLevels: ['default', 'high'] }], 'live')).toBe(true)
  })

  it('treats a changed thinking form as a changed catalog', () => {
    // The form changes the shape of every request, so a model that starts
    // asking for the adaptive form is a different model.
    const catalog = new MinimaxCatalog()
    const base = fallback('MiniMax-M3.1-Flash')
    expect(catalog.set([base], 'live')).toBe(true)
    expect(catalog.set([{ ...base, variants: { adaptive: false, noneThinking: true } }], 'live')).toBe(true)
  })
})

describe('MinimaxCatalog', () => {
  it('serves the built-in list before any fetch', () => {
    const catalog = new MinimaxCatalog()
    expect(catalog.source).toBe('fallback')
    expect(catalog.current()).toEqual([...FALLBACK_MODELS])
  })

  it('adopts a live catalog', async () => {
    const catalog = new MinimaxCatalog()
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(renamed()), { status: 200 }))
    await catalog.refresh('cn', CREDENTIAL, fetchImpl as unknown as typeof fetch)
    expect(catalog.source).toBe('live')
    expect(catalog.current()).toHaveLength(3)
    expect(fetchImpl).toHaveBeenCalledOnce()
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }]
    expect(url).toBe('https://agent.minimax.cn/mavis/api/v1/models')
    expect(init.headers.authorization).toBe('Bearer test-token')
  })

  it('keeps serving the last good list when a refresh fails', async () => {
    const catalog = new MinimaxCatalog()
    await catalog.refresh('cn', CREDENTIAL, (async () => new Response(JSON.stringify(renamed()), { status: 200 })) as unknown as typeof fetch)
    await catalog.refresh('cn', CREDENTIAL, (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch)
    expect(catalog.source).toBe('live')
    expect(catalog.current()).toHaveLength(3)
    expect(catalog.error).toContain('500')
  })

  it('falls back when the first fetch fails', async () => {
    const catalog = new MinimaxCatalog()
    await catalog.refresh('cn', CREDENTIAL, (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch)
    expect(catalog.source).toBe('fallback')
    expect(catalog.current()).toEqual([...FALLBACK_MODELS])
    expect(catalog.error).toContain('503')
  })

  it('refuses a catalog that carries no usable models', async () => {
    const catalog = new MinimaxCatalog()
    await catalog.refresh('cn', CREDENTIAL, (async () => new Response(JSON.stringify({ providers: [] }), { status: 200 })) as unknown as typeof fetch)
    expect(catalog.source).toBe('fallback')
    expect(catalog.error).toContain('no MiniMax models')
  })

  it('reports whether a refresh actually changed anything', () => {
    const catalog = new MinimaxCatalog()
    expect(catalog.set([...FALLBACK_MODELS], 'fallback')).toBe(false)
    expect(catalog.set([{ ...FALLBACK_MODELS[0]!, contextWindow: 999 }], 'fallback')).toBe(true)
  })

  it('drops back to the built-in list on invalidate', async () => {
    const catalog = new MinimaxCatalog()
    await catalog.refresh('cn', CREDENTIAL, (async () => new Response(JSON.stringify(renamed()), { status: 200 })) as unknown as typeof fetch)
    catalog.invalidate()
    expect(catalog.source).toBe('fallback')
    expect(catalog.current()).toEqual([...FALLBACK_MODELS])
  })
})

/**
 * The catalog as the upstream published it on 2026-12-03.
 *
 * Measured against the live gateway that day, and kept here in the shape the
 * upstream sends it: the model it recommends, the thinking forms it lists, the
 * effort levels it serves, and the capability limits it enforces.
 */
const UPSTREAM_2026_12_03 = {
  version: '1.0',
  ttlSeconds: 300,
  providers: [{
    providerId: 'minimax',
    config: {
      name: 'minimax',
      npm: '@ai-sdk/anthropic',
      model_order: ['MiniMax-M4', 'MiniMax-M3.1-Flash', 'MiniMax-M3'],
      whitelist: ['MiniMax-M4', 'MiniMax-M3', 'MiniMax-M3.1-Flash'],
      models: {
        'MiniMax-M4': {
          name: 'M4',
          attachment: true,
          reasoning: true,
          temperature: true,
          tool_call: true,
          limit: { context: 400000, output: 128000 },
          modalities: { input: ['text', 'image', 'video'], output: ['text'] },
          options: { reasoningSummary: 'auto' },
          variants: {
            'none-thinking': { thinking: { type: 'disabled' } },
            thinking: { thinking: { type: 'adaptive' } },
          },
          thinking_config: { mode: 'forced_on' },
          capabilities: {
            files_api_upload_endpoint: '/v1/files/upload',
            max_attachments_count: 4,
            max_image_bytes_inline: 10485760,
            max_request_body_bytes: 67108864,
            max_video_bytes_inline: 52428800,
            support_files_api: true,
          },
          context_window_options: [400000, 1000000],
          context_window_option_hints: { 1000000: 'higher_usage' },
          effort_options: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
          default_effort: 'default',
          advisor_recommended: true,
        },
        'MiniMax-M3.1-Flash': {
          name: 'M3.1-Flash',
          attachment: true,
          reasoning: true,
          tool_call: true,
          limit: { context: 512000, output: 128000 },
          modalities: { input: ['text', 'image', 'video'], output: ['text'] },
          variants: {
            'none-thinking': { thinking: { type: 'disabled' } },
            thinking: { thinking: { type: 'adaptive' } },
          },
          thinking_config: { mode: 'forced_on' },
          capabilities: {
            max_attachments_count: 4,
            max_image_bytes_inline: 10485760,
            max_request_body_bytes: 67108864,
            max_video_bytes_inline: 52428800,
            support_files_api: true,
            files_api_upload_endpoint: '/v1/files/upload',
          },
          context_window_options: [512000, 1000000],
          context_window_option_hints: { 1000000: 'higher_usage' },
          effort_options: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
          default_effort: 'default',
        },
        'MiniMax-M3': {
          name: 'M3',
          attachment: true,
          reasoning: true,
          tool_call: true,
          limit: { context: 512000, output: 128000 },
          modalities: { input: ['text', 'image', 'video'], output: ['text'] },
          variants: {
            'none-thinking': { thinking: { type: 'disabled' } },
            thinking: { thinking: { type: 'adaptive' } },
          },
          thinking_config: { mode: 'switchable', default_value: 'true' },
          capabilities: {
            max_attachments_count: 9,
            max_image_bytes_inline: 10485760,
            max_request_body_bytes: 67108864,
            max_video_bytes_inline: 52428800,
            support_files_api: true,
            files_api_upload_endpoint: '/v1/files/upload',
          },
          context_window_options: [512000, 1000000],
          context_window_option_hints: { 1000000: 'higher_usage' },
        },
      },
    },
  }],
}

describe('the 2026-12-03 catalog', () => {
  it('serves the models in upstream’s own order', () => {
    const models = parseCatalog(UPSTREAM_2026_12_03)
    expect(models.map(model => model.id)).toEqual([
      'MiniMax-M4',
      'MiniMax-M3.1-Flash',
      'MiniMax-M3',
    ])
  })

  it('keeps a model upstream orders but does not describe, and the other way round', () => {
    const models = parseCatalog({
      providers: [{
        providerId: 'minimax',
        config: {
          model_order: ['MiniMax-M9', 'MiniMax-M4'],
          models: {
            'MiniMax-M4': { name: 'M4' },
            'MiniMax-M3': { name: 'M3' },
          },
        },
      }],
    })
    // M9 is ordered but not described, so it cannot be served; M3 is described
    // but not ordered, so it follows the ordered ones.
    expect(models.map(model => model.id)).toEqual(['MiniMax-M4', 'MiniMax-M3'])
  })

  it('reads the capability limits upstream declares', () => {
    const models = parseCatalog(UPSTREAM_2026_12_03)
    const m4 = models.find(model => model.id === 'MiniMax-M4')!
    expect(m4.capabilities).toEqual({
      maxAttachmentsCount: 4,
      maxImageBytesInline: 10485760,
      maxVideoBytesInline: 52428800,
      maxRequestBodyBytes: 67108864,
      supportFilesApi: true,
      filesApiUploadEndpoint: '/v1/files/upload',
    })
    // M3 takes more attachments than the two newer models do.
    expect(models.find(model => model.id === 'MiniMax-M3')!.capabilities!.maxAttachmentsCount).toBe(9)
  })

  it('reads the thinking forms upstream lists', () => {
    const models = parseCatalog(UPSTREAM_2026_12_03)
    for (const model of models) {
      expect(model.variants).toEqual({ adaptive: true, noneThinking: true })
    }
  })

  it('reports a model upstream lists no thinking form for', () => {
    const models = parseCatalog({
      providers: [{
        providerId: 'minimax',
        config: { models: { 'MiniMax-M3': { name: 'M3', reasoning: true } } },
      }],
    })
    expect(models[0]!.variants).toBeUndefined()
  })

  it('reads the effort levels and the default effort upstream declares', () => {
    const models = parseCatalog(UPSTREAM_2026_12_03)
    expect(models[0]!.effortLevels).toEqual(['default', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(models[0]!.defaultEffort).toBe('default')
    // M3 declares no effort levels, so none are invented for it.
    expect(models[2]!.effortLevels).toBeUndefined()
    expect(models[2]!.defaultEffort).toBeUndefined()
  })

  it('marks the model upstream recommends', () => {
    const models = parseCatalog(UPSTREAM_2026_12_03)
    expect(models.find(model => model.id === 'MiniMax-M4')!.recommended).toBe(true)
    expect(models.find(model => model.id === 'MiniMax-M3')!.recommended).toBeUndefined()
  })

  it('reads the hint upstream gives for each context window', () => {
    const models = parseCatalog(UPSTREAM_2026_12_03)
    expect(models[0]!.contextWindowHints).toEqual({ 1000000: 'higher_usage' })
    // The window the plugin serves is the largest upstream offers, not the
    // default one the limit block reports.
    expect(models[0]!.contextWindow).toBe(1000000)
  })

  it('reads the TTL upstream publishes beside the catalog', () => {
    expect(parseCatalogTtlSeconds(UPSTREAM_2026_12_03)).toBe(300)
    expect(parseCatalogTtlSeconds({ providers: [] })).toBeUndefined()
    expect(parseCatalogTtlSeconds({ ttlSeconds: 0 })).toBeUndefined()
    expect(parseCatalogTtlSeconds({ ttlSeconds: 'soon' })).toBeUndefined()
  })

  it('keeps the published TTL with the served list', async () => {
    const catalog = new MinimaxCatalog()
    await catalog.refresh(
      'cn',
      CREDENTIAL,
      (async () => new Response(JSON.stringify(UPSTREAM_2026_12_03), { status: 200 })) as unknown as typeof fetch,
    )
    expect(catalog.source).toBe('live')
    expect(catalog.ttlSeconds).toBe(300)
    expect(catalog.current().map(model => model.id)).toEqual([
      'MiniMax-M4',
      'MiniMax-M3.1-Flash',
      'MiniMax-M3',
    ])
  })
})