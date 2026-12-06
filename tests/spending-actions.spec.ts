/**
 * The spending actions, driven through the route the card actually calls.
 *
 * `tests/spending.spec.ts` pins what each call looks like on the wire. This
 * file pins the other half: the decisions the plugin makes before it lets a
 * call out. Two of them matter enough to be checked here rather than trusted —
 * a spend that was never confirmed, and a high-cost preference that the
 * upstream would refuse because the fallback flag is off. Both are answers
 * the user reads, and both are wrong in a way that costs the account
 * something real: one spends a card, the other sends a request that can only
 * come back refused.
 *
 * The route is driven through a real `node:http` server, because a hand-rolled
 * response object would accept the double `writeHead` that a real
 * `ServerResponse` throws on.
 */

import { createServer, request as httpRequest, type Server } from 'node:http'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import { MINIMAX_ACTION_PATH } from '../src/status-route.ts'

const CREDENTIAL_FILENAME = '.minimaxcode-auth.json'

interface Call {
  url: string
  method: string
  body: unknown
}

interface Answer {
  status: number
  json: unknown
}

/**
 * Stub the network, and record what was asked.
 *
 * The answers are matched by the longest fragment that fits, because the
 * credit-pool endpoint is a prefix of both flag endpoints: matching the first
 * fragment that fits would answer every `PUT .../fallback` with the pool
 * document and hide what the call actually sent.
 */
function stubFetch(answers: Record<string, Answer>): Call[] {
  const calls: Call[] = []
  const impl = async (input: unknown, init?: { method?: string; body?: string }) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input)
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: init?.body === undefined ? undefined : JSON.parse(init.body) as unknown,
    })
    const fragment = Object.keys(answers)
      .filter(key => url.includes(key))
      .sort((left, right) => right.length - left.length)[0]
    const answer = fragment === undefined ? { status: 404, json: {} } : answers[fragment]!
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => answer.json,
      text: async () => JSON.stringify(answer.json),
    }
  }
  vi.stubGlobal('fetch', impl)
  return calls
}

/** The credit-pool document, with whichever flags a case needs. */
function pool(overrides: Record<string, unknown> = {}): unknown {
  return {
    api_key: 'sk-cp-example-plan-key',
    token_plan_credit_fallback_enabled: false,
    enable_credit_first_for_high_cost: false,
    base_resp: { status_code: 0, status_msg: 'success' },
    ...overrides,
  }
}

/** The answers every endpoint but the ones a case is about gives. */
const OTHERWISE: Record<string, Answer> = {
  '/backend/account/reset_card/list': { status: 200, json: { cards: [], total: 0 } },
  '/matrix/api/v1/commerce/get_membership_info': {
    status: 200,
    json: {
      base_resp: { status_code: 0 },
      has_token_plan: true,
      token_plan_tier: 'Go',
      token_plan_expires_at: 1_800_000_000_000,
      op_credit_summary: { total_remaining_amount: '100', purchased_remaining_amount: '0', free_remaining_amount: '100' },
    },
  },
  '/minimax-cloud/api/v1/credit/details': { status: 200, json: { details: [] } },
  '/backend/account/token_plan/usage_summary': { status: 200, json: {} },
  '/mavis/api/v1/models': { status: 200, json: { version: '1.0', providers: [] } },
}

const plugin = { name, inject, apply }

/**
 * Post to the route without going through `fetch`.
 *
 * Every case stubs the global `fetch`, and the stub is what the plugin uses to
 * reach the upstream. Driving the route through the same `fetch` would mean
 * the stub answered the test's own request, so the route is called over a
 * plain `node:http` connection instead.
 */
function send(port: number, path: string, body: string): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      },
      response => {
        const chunks: Buffer[] = []
        response.on('data', chunk => chunks.push(chunk as Buffer))
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({ status: response.statusCode ?? 0, body: JSON.parse(text) as Record<string, unknown> })
        })
      },
    )
    request.on('error', reject)
    request.end(body)
  })
}

/** Mount the plugin and return the action route's handler. */
async function mountActionRoute() {
  const handlers = new Map<string, (req: unknown, res: unknown) => unknown>()
  const ctx = new Context()
  ctx.reflect.provide('llm', { registerAdapter: () => vi.fn() } as never)
  ctx.reflect.provide('webServer', {
    register: ({ path, handler }: { path: string; handler: (req: unknown, res: unknown) => unknown }) => {
      handlers.set(path, handler)
      return () => handlers.delete(path)
    },
  } as never)
  await ctx.plugin(plugin, undefined)
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 25))
  const handler = handlers.get(MINIMAX_ACTION_PATH)
  expect(handler).toBeTypeOf('function')
  return handler!
}

describe('the spending actions', () => {
  let server: Server | undefined
  let endpoint = ''
  const originalDataDir = process.env.MINIMAX_DATA_DIR
  const originalHome = process.env.DSH_HOME

  beforeAll(async () => {
    // An unauthenticated data directory keeps the startup prime off the
    // network; each case writes a credential when it needs one.
    const dir = await mkdtemp(join(tmpdir(), 'mmx-spend-route-'))
    process.env.MINIMAX_DATA_DIR = dir
    process.env.DSH_HOME = dir
  })

  beforeEach(() => {
    delete process.env.MINIMAX_DATA_DIR
    delete process.env.DSH_HOME
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalDataDir === undefined) delete process.env.MINIMAX_DATA_DIR
    else process.env.MINIMAX_DATA_DIR = originalDataDir
    if (originalHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = originalHome
  })

  afterAll(() => {
    server?.close()
    // Every case points the plugin at its own data directory, so the
    // directory has to be handed back: this suite shares its worker with the
    // other suites, and a leftover path would make their credentials resolve
    // against a directory that no longer describes them.
    if (originalDataDir === undefined) delete process.env.MINIMAX_DATA_DIR
    else process.env.MINIMAX_DATA_DIR = originalDataDir
    if (originalHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = originalHome
  })

  /** Point both data directories at a fresh place and sign in. */
  async function signIn(): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), 'mmx-spend-'))
    process.env.MINIMAX_DATA_DIR = dir
    process.env.DSH_HOME = dir
    await writeFile(
      join(dir, CREDENTIAL_FILENAME),
      JSON.stringify({
        schemaVersion: 1,
        clientId: 'mcode-public',
        scopes: ['agent.default'],
        audience: 'agent-backend',
        accessToken: 'mmoat_example',
        refreshToken: 'mmort_example',
        expiresAtMs: Date.now() + 60 * 60 * 1000,
        obtainedAtMs: Date.now(),
      }),
      'utf8',
    )
  }

  /** Start a server around the handler and post one action to it. */
  async function post(handler: (req: unknown, res: unknown) => unknown, action: string, body: Record<string, unknown>) {
    server?.close()
    server = createServer((request, response) => {
      void handler(request, response)
    })
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    // The action travels in the query, as the card's own client sends it; the
    // body carries only the settings for that action.
    const path = `${MINIMAX_ACTION_PATH}?action=${encodeURIComponent(action)}`
    return await send(port, path, JSON.stringify(body))
  }

  it('turns the fallback flag on and reports the position it came back with', async () => {
    await signIn()
    const calls = stubFetch({
      ...OTHERWISE,
      '/backend/account/token_plan_credit/fallback': {
        status: 200,
        json: { token_plan_credit_fallback_enabled: true, base_resp: { status_code: 0 } },
      },
      '/backend/account/token_plan_credit': { status: 200, json: pool() },
    })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'creditFallback', { enabled: true })

    expect(answer.status).toBe(200)
    expect(answer.body.ok).toBe(true)
    expect(answer.body.fallbackEnabled).toBe(true)
    const written = calls.find(call => call.url.includes('/fallback'))
    expect(written?.method).toBe('PUT')
    expect(written?.body).toEqual({ enabled: true })
  })

  it('refuses a flag that is not a boolean without asking the upstream', async () => {
    await signIn()
    const calls = stubFetch({ ...OTHERWISE, '/backend/account/token_plan_credit': { status: 200, json: pool() } })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'creditFallback', { enabled: 'yes' })

    expect(answer.body.ok).toBe(false)
    expect(calls.filter(call => call.url.includes('/fallback'))).toHaveLength(0)
  })

  it('sends the high-cost flag when the fallback flag is on', async () => {
    await signIn()
    const calls = stubFetch({
      ...OTHERWISE,
      '/backend/account/token_plan_credit/credit_first_for_high_cost': {
        status: 200,
        json: { enable_credit_first_for_high_cost: true, base_resp: { status_code: 0 } },
      },
      '/backend/account/token_plan_credit': {
        status: 200,
        json: pool({ token_plan_credit_fallback_enabled: true }),
      },
    })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'creditFirstForHighCost', { enabled: true })

    expect(answer.body.ok).toBe(true)
    expect(answer.body.creditFirstForHighCost).toBe(true)
    expect(calls.filter(call => call.url.includes('/credit_first_for_high_cost'))).toHaveLength(1)
  })

  it('refuses the high-cost flag while the fallback flag is off', async () => {
    // The upstream answers this combination by refusing it, so sending it
    // would spend a request to learn something the plugin already knows. The
    // refusal has to name the other switch, or the reader cannot act on it.
    await signIn()
    const calls = stubFetch({
      ...OTHERWISE,
      '/backend/account/token_plan_credit': { status: 200, json: pool() },
    })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'creditFirstForHighCost', { enabled: true })

    expect(answer.body.ok).toBe(false)
    expect(String(answer.body.error)).toContain('额度用尽后使用积分')
    expect(calls.filter(call => call.url.includes('/credit_first_for_high_cost'))).toHaveLength(0)
  })

  it('does not spend a card that was not confirmed', async () => {
    // Spending a card is the one thing here that cannot be undone, so the
    // absence of a confirmation has to stop the call rather than default to
    // going ahead.
    await signIn()
    const calls = stubFetch({
      ...OTHERWISE,
      '/backend/account/reset_card/use': { status: 200, json: { outcome: 'SUCCESS' } },
      '/backend/account/token_plan_credit': { status: 200, json: pool() },
    })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'resetCardUse', { sourceType: 'mcode_signin', outBizNo: 'abc:1' })

    expect(answer.body.ok).toBe(false)
    expect(calls.filter(call => call.url.includes('/reset_card/use'))).toHaveLength(0)
  })

  it('spends the card it was told to spend once it is confirmed', async () => {
    await signIn()
    const calls = stubFetch({
      ...OTHERWISE,
      '/backend/account/reset_card/use': { status: 200, json: { outcome: 'SUCCESS', base_resp: { status_code: 0 } } },
      '/backend/account/token_plan_credit': { status: 200, json: pool() },
    })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'resetCardUse', {
      sourceType: 'mcode_signin',
      outBizNo: 'abc:1',
      confirm: true,
    })

    expect(answer.body.ok).toBe(true)
    const written = calls.find(call => call.url.includes('/reset_card/use'))
    expect(written?.method).toBe('POST')
    // The upstream names the pair in snake case; a camel-case body would be
    // read as empty and refused.
    expect(written?.body).toEqual({ source_type: 'mcode_signin', out_biz_no: 'abc:1' })
  })

  it('reports a card the upstream no longer knows as not spent', async () => {
    await signIn()
    stubFetch({
      ...OTHERWISE,
      '/backend/account/reset_card/use': {
        status: 200,
        json: { outcome: 'NOT_FOUND', card_id: '0', base_resp: { status_code: 0 } },
      },
      '/backend/account/token_plan_credit': { status: 200, json: pool() },
    })
    const handler = await mountActionRoute()

    const answer = await post(handler, 'resetCardUse', {
      sourceType: 'mcode_signin',
      outBizNo: 'abc:1',
      confirm: true,
    })

    expect(answer.body.ok).toBe(false)
    expect(answer.body.outcome).toBe('NOT_FOUND')
  })
})
