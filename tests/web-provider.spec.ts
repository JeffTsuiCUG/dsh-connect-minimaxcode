/**
 * MiniMax's search and page reading, as the DSH web seam consumes them.
 *
 * The desktop app reaches both tools through the same agent-tool gateway the
 * chat route uses, with the same OAuth bearer, and neither costs plan credits.
 * These cases pin the request shape, the credential, the mapping onto the
 * seam's source and fetch shapes, and the two ways a refusal can arrive: an
 * HTTP error, and an HTTP 200 body that carries the refusal in
 * `base_resp.status_code`.
 *
 * Nothing here reaches the network: every fetch is a stub.
 */

import { describe, expect, it } from 'vitest'
import {
  MINIMAX_FETCH_PROVIDER_ID,
  MINIMAX_SEARCH_PROVIDER_ID,
  MINIMAX_WEB_HOST,
  MiniMaxWebFetchProvider,
  MiniMaxWebSearchProvider,
  SOURCE_SUMMARY_MAX_CHARS,
  WEB_FETCH_PATH,
  WEB_SEARCH_PATH,
  mapFetchResponse,
  mapSearchResponse,
  type MiniMaxWebDeps,
} from '../src/web.ts'

/** A request the stub saw. */
interface Seen {
  url: string
  method: string
  authorization: string
  userAgent: string
  body: Record<string, unknown>
}

/** A fetch stub that answers per path and records what it was asked. */
function stubFetch(
  responses: Record<string, { status?: number; body: unknown }>,
  seen: Seen[] = [],
): typeof fetch {
  return (async (url: string | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    seen.push({
      url: String(url),
      method: init?.method ?? 'GET',
      authorization: String(headers.authorization ?? ''),
      userAgent: String(headers['user-agent'] ?? ''),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    })
    const answer = responses[String(url)] ?? { status: 404, body: { error: 'not found' } }
    const status = answer.status ?? 200
    const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => answer.body,
      text: async () => text,
    } as unknown as Response
  }) as unknown as typeof fetch
}

/** Deps with a fixed credential and a stubbed gateway. */
function deps(responses: Record<string, { status?: number; body: unknown }>, seen: Seen[] = []): MiniMaxWebDeps {
  return { token: async () => 'mmoat-test-token', fetchImpl: stubFetch(responses, seen) }
}

describe('the MiniMax search provider', () => {
  it('asks the gateway with the bearer and the query', async () => {
    const seen: Seen[] = []
    const provider = new MiniMaxWebSearchProvider(
      deps({ [`${MINIMAX_WEB_HOST}${WEB_SEARCH_PATH}`]: { body: { results: [] } } }, seen),
    )
    await provider.search({ query: 'deepseek harness', maxResults: 3 })

    expect(seen).toHaveLength(1)
    expect(seen[0]?.url).toBe(`${MINIMAX_WEB_HOST}${WEB_SEARCH_PATH}`)
    expect(seen[0]?.method).toBe('POST')
    expect(seen[0]?.authorization).toBe('Bearer mmoat-test-token')
    expect(seen[0]?.userAgent).toBe('MiniMaxAgent')
    expect(seen[0]?.body).toEqual({ query: 'deepseek harness', max_results: 3 })
  })

  it('turns the answer into citeable sources', async () => {
    const provider = new MiniMaxWebSearchProvider(
      deps({
        [`${MINIMAX_WEB_HOST}${WEB_SEARCH_PATH}`]: {
          body: {
            results: [
              { title: 'DeepSeek Harness', link: 'https://example.com/one', snippet: 'a harness', content: 'the full page' },
              { title: 'No link', snippet: 'cannot be cited' },
            ],
            total: 2,
          },
        },
      }),
    )
    const result = await provider.search({ query: 'deepseek harness' })

    expect(result.sources).toHaveLength(1)
    expect(result.sources[0]).toEqual({
      url: 'https://example.com/one',
      title: 'DeepSeek Harness',
      snippet: 'a harness',
      summary: 'the full page',
    })
  })

  it('reports a refusal that arrives with HTTP 200', async () => {
    const provider = new MiniMaxWebSearchProvider(
      deps({
        [`${MINIMAX_WEB_HOST}${WEB_SEARCH_PATH}`]: {
          body: { base_resp: { status_code: 1004, status_msg: 'login fail' } },
        },
      }),
    )
    await expect(provider.search({ query: 'deepseek harness' })).rejects.toThrow(/login fail/)
  })

  it('reports an HTTP error', async () => {
    const provider = new MiniMaxWebSearchProvider(
      deps({ [`${MINIMAX_WEB_HOST}${WEB_SEARCH_PATH}`]: { status: 502, body: { error: 'bad gateway' } } }),
    )
    await expect(provider.search({ query: 'deepseek harness' })).rejects.toThrow(/HTTP 502/)
  })

  it('passes the credential failure on', async () => {
    const provider = new MiniMaxWebSearchProvider({
      token: async () => { throw new Error('尚未登录 MiniMax Code') },
      fetchImpl: stubFetch({}),
    })
    await expect(provider.search({ query: 'deepseek harness' })).rejects.toThrow(/尚未登录/)
  })

  it('is always listed, so the picker can show it', () => {
    const provider = new MiniMaxWebSearchProvider(deps({}))
    expect(provider.available()).toBe(true)
    expect(provider.id).toBe(MINIMAX_SEARCH_PROVIDER_ID)
  })
})

describe('the MiniMax fetch provider', () => {
  it('reads a page through the gateway', async () => {
    const seen: Seen[] = []
    const provider = new MiniMaxWebFetchProvider(
      deps({
        [`${MINIMAX_WEB_HOST}${WEB_FETCH_PATH}`]: {
          body: { status: 'ok', content: 'Title: Example\n\nURL Source: https://example.com/', final_url: 'https://example.com/' },
        },
      }, seen),
    )
    const result = await provider.fetch({ url: 'https://example.com/' })

    expect(seen[0]?.url).toBe(`${MINIMAX_WEB_HOST}${WEB_FETCH_PATH}`)
    expect(seen[0]?.authorization).toBe('Bearer mmoat-test-token')
    expect(seen[0]?.body).toEqual({ url: 'https://example.com/' })
    expect(result).toEqual({
      url: 'https://example.com/',
      statusCode: 200,
      body: { kind: 'text', content: 'Title: Example\n\nURL Source: https://example.com/' },
      truncated: false,
    })
  })

  it('reports a refused URL', async () => {
    const provider = new MiniMaxWebFetchProvider(
      deps({
        [`${MINIMAX_WEB_HOST}${WEB_FETCH_PATH}`]: { body: { status: 'invalid_url', provider: 'none' } },
      }),
    )
    await expect(provider.fetch({ url: 'http://127.0.0.1:1/secret' })).rejects.toThrow(/invalid_url/)
  })

  it('is always listed, so the picker can show it', () => {
    const provider = new MiniMaxWebFetchProvider(deps({}))
    expect(provider.available()).toBe(true)
    expect(provider.id).toBe(MINIMAX_FETCH_PROVIDER_ID)
  })
})

describe('mapping the upstream answers', () => {
  it('keeps the requested number of sources and says when it cut them', () => {
    const body = {
      results: [
        { link: 'https://example.com/one', title: 'one' },
        { link: 'https://example.com/two', title: 'two' },
        { link: 'https://example.com/three', title: 'three' },
      ],
    }
    const result = mapSearchResponse(body, 2)
    expect(result.sources.map(source => source.url)).toEqual([
      'https://example.com/one',
      'https://example.com/two',
    ])
    expect(result.truncated).toBe(true)
  })

  it('keeps a short excerpt of a long page', () => {
    const body = { results: [{ link: 'https://example.com/one', content: 'x'.repeat(9000) }] }
    const result = mapSearchResponse(body)
    expect(result.sources[0]?.summary).toHaveLength(SOURCE_SUMMARY_MAX_CHARS)
  })

  it('falls back to the requested URL when the answer has no final URL', () => {
    const result = mapFetchResponse({ status: 'ok', content: 'body' }, 'https://example.com/page')
    expect(result.url).toBe('https://example.com/page')
    expect(result.body).toEqual({ kind: 'text', content: 'body' })
  })
})
