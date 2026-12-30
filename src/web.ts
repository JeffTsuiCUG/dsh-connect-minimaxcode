/**
 * MiniMax web search and page reading, as the DSH web seam consumes them.
 *
 * The MiniMax Code desktop app reaches its search and page-reader tools
 * through the same agent-tool gateway the chat route uses: `web_search` and
 * `web_fetch` under `/mavis/api/v1/mcp`. Both accept the desktop app's OAuth
 * bearer — the same credential the model route uses — and, as measured on
 * 2026-12-30, neither costs plan credits: the credit pool was unchanged after
 * three searches.
 *
 * The provider shapes below mirror `@deepseek-ai/dsh-web`. They are declared
 * locally on purpose: the plugin then keeps its dependency footprint small and
 * stays installable on DSH releases whose `ctx.web` seam differs, while the
 * structural types still satisfy the host's registration calls.
 */

/** Gateway host that serves the agent-tool plane. */
export const MINIMAX_WEB_HOST = 'https://code.minimax.cn'
/** Agent-tool path of the search tool. */
export const WEB_SEARCH_PATH = '/mavis/api/v1/mcp/web_search'
/** Agent-tool path of the page-reader tool. */
export const WEB_FETCH_PATH = '/mavis/api/v1/mcp/web_fetch'
/** Registry id of the search provider. */
export const MINIMAX_SEARCH_PROVIDER_ID = 'minimax-web-search'
/** Registry id of the fetch provider. */
export const MINIMAX_FETCH_PROVIDER_ID = 'minimax-web-fetch'
/**
 * Longest excerpt kept per search source. The upstream answer carries the
 * full text of every page it found (tens of kilobytes); the tool layer trims
 * the summary to 800 characters anyway, so a short excerpt is enough.
 */
export const SOURCE_SUMMARY_MAX_CHARS = 2000

/** One citeable source, as the seam models it. */
export interface WebSearchSource {
  readonly url: string
  readonly title?: string
  readonly snippet?: string
  readonly summary?: string
}

/** Normalized search outcome. */
export interface WebSearchResult {
  readonly content?: string
  readonly sources: readonly WebSearchSource[]
  readonly truncated: boolean
}

/** One search request. */
export interface WebSearchRequest {
  readonly query: string
  readonly maxResults?: number
  readonly llmProvider?: string
}

/** One page request. */
export interface WebFetchRequest {
  readonly url: string
}

/** Decoded body of a fetched page. */
export interface WebFetchBody {
  readonly kind: 'html' | 'text'
  readonly content: string
}

/** Normalized fetch outcome. */
export interface WebFetchResult {
  readonly url: string
  readonly statusCode: number
  readonly body: WebFetchBody
  readonly truncated: boolean
}

/** A search-capable backend, as the seam's registry accepts it. */
export interface WebSearchProvider {
  readonly id: string
  readonly title?: string
  available(): boolean
  ready?(llmProvider: string | undefined): Promise<boolean>
  search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult>
}

/** A fetch-capable backend, as the seam's registry accepts it. */
export interface WebFetchProvider {
  readonly id: string
  readonly title?: string
  available(): boolean
  ready?(llmProvider: string | undefined): Promise<boolean>
  fetch(request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult>
}

/** The part of the host's web runtime the plugin uses. */
export interface WebRuntimeFace {
  registerSearchProvider(provider: WebSearchProvider): () => void
  registerFetchProvider(provider: WebFetchProvider): () => void
}

/** What the providers need from the plugin: a credential and a way out. */
export interface MiniMaxWebDeps {
  /** The OAuth bearer of the signed-in MiniMax account. */
  token: () => Promise<string>
  /** Injection seam for tests. */
  fetchImpl?: typeof fetch
  /** Gateway host override, for tests and future regions. */
  host?: string
}

/** One entry of the upstream search answer. */
export interface MiniMaxSearchEntry {
  title?: string
  link?: string
  snippet?: string
  source?: string
  content?: string
}

/**
 * Call one agent-tool on the gateway.
 *
 * The gateway answers refusals with HTTP 200 and a non-zero
 * `base_resp.status_code`, so the body is inspected as well as the status.
 */
export async function callMiniMaxWebTool(
  deps: MiniMaxWebDeps,
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  const token = await deps.token()
  const host = deps.host ?? MINIMAX_WEB_HOST
  const send = deps.fetchImpl ?? fetch
  const response = await send(`${host}${path}`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'user-agent': 'MiniMaxAgent',
    },
    body: JSON.stringify(body),
    ...signal !== undefined ? { signal } : {},
  })
  if (!response.ok) {
    throw new Error(`MiniMax web tool ${path} failed with HTTP ${response.status}`)
  }
  const text = await response.text()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`MiniMax web tool ${path} returned a body that is not JSON`)
  }
  const refusal = (parsed as { base_resp?: { status_code?: number; status_msg?: string } }).base_resp
  if (refusal !== undefined && typeof refusal.status_code === 'number' && refusal.status_code !== 0) {
    throw new Error(`MiniMax web tool ${path} refused the request: ${refusal.status_msg ?? refusal.status_code}`)
  }
  return parsed
}

/**
 * Turn the upstream search answer into the seam's source list.
 *
 * Entries without a link cannot be cited and are dropped. The answer is cut to
 * `maxResults` here as well, so a wide query does not carry every page's text
 * through the seam.
 */
export function mapSearchResponse(body: unknown, maxResults?: number): WebSearchResult {
  const raw = (body as { results?: unknown }).results
  const entries = Array.isArray(raw) ? (raw as MiniMaxSearchEntry[]) : []
  const limit = maxResults !== undefined && maxResults > 0 ? maxResults : entries.length
  const kept = entries.slice(0, limit)
  const sources: WebSearchSource[] = []
  for (const entry of kept) {
    const link = typeof entry.link === 'string' ? entry.link : undefined
    if (link === undefined || link.length === 0) continue
    const title = typeof entry.title === 'string' && entry.title.length > 0 ? entry.title : undefined
    const snippet = typeof entry.snippet === 'string' && entry.snippet.length > 0 ? entry.snippet : undefined
    const content = typeof entry.content === 'string' && entry.content.length > 0 ? entry.content : undefined
    sources.push({
      url: link,
      ...title !== undefined ? { title } : {},
      ...snippet !== undefined ? { snippet } : {},
      ...content !== undefined ? { summary: content.slice(0, SOURCE_SUMMARY_MAX_CHARS) } : {},
    })
  }
  return { sources, truncated: entries.length > sources.length }
}

/**
 * Turn the upstream page answer into the seam's fetch result.
 *
 * A refusal arrives as HTTP 200 with a status other than `ok` (for example
 * `invalid_url` for a loopback address), so the status is checked first.
 */
export function mapFetchResponse(body: unknown, requestedUrl: string): WebFetchResult {
  const record = (body ?? {}) as { status?: unknown; content?: unknown; final_url?: unknown }
  const status = typeof record.status === 'string' ? record.status : 'ok'
  if (status !== 'ok') {
    throw new Error(`MiniMax web fetch refused the request (${status})`)
  }
  const content = typeof record.content === 'string' ? record.content : ''
  const finalUrl = typeof record.final_url === 'string' && record.final_url.length > 0 ? record.final_url : requestedUrl
  return { url: finalUrl, statusCode: 200, body: { kind: 'text', content }, truncated: false }
}

/** The MiniMax search provider. */
export class MiniMaxWebSearchProvider implements WebSearchProvider {
  readonly id = MINIMAX_SEARCH_PROVIDER_ID
  readonly title = 'MiniMax Web Search'

  constructor(private readonly deps: MiniMaxWebDeps) {}

  /** The provider needs nothing but the account credential, so it is always listed. */
  available(): boolean {
    return true
  }

  /** One search through the gateway, mapped to the seam's source list. */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const body = await callMiniMaxWebTool(
      this.deps,
      WEB_SEARCH_PATH,
      { query: request.query, max_results: request.maxResults ?? 10 },
      signal,
    )
    return mapSearchResponse(body, request.maxResults)
  }
}

/** The MiniMax page reader. */
export class MiniMaxWebFetchProvider implements WebFetchProvider {
  readonly id = MINIMAX_FETCH_PROVIDER_ID
  readonly title = 'MiniMax Web Fetch'

  constructor(private readonly deps: MiniMaxWebDeps) {}

  /** The provider needs nothing but the account credential, so it is always listed. */
  available(): boolean {
    return true
  }

  /** One page through the gateway, mapped to the seam's fetch result. */
  async fetch(request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult> {
    const body = await callMiniMaxWebTool(this.deps, WEB_FETCH_PATH, { url: request.url }, signal)
    return mapFetchResponse(body, request.url)
  }
}
