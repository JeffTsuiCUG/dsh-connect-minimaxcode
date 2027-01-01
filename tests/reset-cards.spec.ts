/**
 * The reset cards have to reach the card, not just the parser.
 *
 * The cards are read by one module, carried by the status document and drawn
 * by the browser half. Any of those three can be right on its own and still
 * leave the user with nothing: the endpoint answered, the cards were parsed,
 * and then nobody put them into the document the card renders. These cases
 * therefore run the whole way — the plugin is mounted, the status route is
 * called the way the host calls it, and the document it writes is read.
 *
 * Every case stubs `globalThis.fetch`, so the suite stays off the network.
 */

import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import { MINIMAX_STATUS_PATH } from '../src/status-route.ts'

const CREDENTIAL_FILENAME = '.minimaxcode-auth.json'

/** Point both data directories at one throwaway location. */
async function useDataDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'mmx-cards-'))
  process.env.MINIMAX_DATA_DIR = dir
  process.env.DSH_HOME = dir
  return dir
}

/** Write the plugin's own credential, as a completed device login would. */
async function writePluginCredential(dir: string): Promise<void> {
  await writeFile(
    join(dir, CREDENTIAL_FILENAME),
    JSON.stringify({
      schemaVersion: 1,
      clientId: 'mcode-public',
      scopes: ['agent.default'],
      audience: 'agent-backend',
      accessToken: 'mmoat_cards',
      refreshToken: 'mmort_cards',
      expiresAtMs: Date.now() + 60 * 60 * 1000,
      obtainedAtMs: Date.now(),
    }),
    'utf8',
  )
}

/** A catalog document with one usable model. */
const CATALOG = JSON.stringify({
  version: '1.0',
  providers: [
    {
      providerId: 'minimax',
      config: {
        models: {
          'MiniMax-M3.1-Flash': {
            name: 'M3.1-Flash',
            limit: { context: 512000, output: 128000 },
          },
        },
      },
    },
  ],
})

/** A membership answer with a balance and a plan. */
const MEMBERSHIP = {
  base_resp: { status_code: 0, status_msg: 'success' },
  has_token_plan: true,
  token_plan_tier: 'Go',
  token_plan_expires_at: 1_800_000_000_000,
  op_credit_summary: {
    total_remaining_amount: '100',
    purchased_remaining_amount: '0',
    free_remaining_amount: '100',
  },
}

/** A day in milliseconds. */
const DAY = 86_400_000

/**
 * The card list as the upstream published it.
 *
 * The deadline is a few days out rather than a fixed date: the plugin drops
 * cards whose deadline has passed, exactly as the desktop app does, so a fixed
 * date would quietly expire the fixture and turn this into a test that fails
 * on a calendar instead of on a change.
 */
function cardList(expireAtMs: number) {
  return {
    cards: [
      {
        card_id: '711799',
        source_type: 'mcode_inner_privilege',
        expire_time: expireAtMs,
        create_time: 1_796_371_981_458,
        extra: 'M4发布',
        out_biz_no: 'b010fbdc-c605-4c5c-95ac-46c5705a55c6:group:2086044123063652945:1',
      },
    ],
    total: 1,
  }
}

interface Route {
  status: number
  json: unknown
}

/** Stub the global fetch with one answer per endpoint. */
function stubFetch(routes: (url: string) => Route): void {
  const impl = async (input: unknown) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input)
    const route = routes(url)
    return {
      ok: route.status >= 200 && route.status < 300,
      status: route.status,
      json: async () => route.json,
      text: async () => JSON.stringify(route.json),
    }
  }
  vi.stubGlobal('fetch', impl)
}

const plugin = { name, inject, apply }

/** Capture the status route the plugin registers, with a webServer stand-in. */
async function mountStatusRoute() {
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
  // The startup prime reads the credential and refreshes the catalog; let it
  // settle so the assertions below describe a steady state, not a race.
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 25))
  return handlers.get(MINIMAX_STATUS_PATH)
}

interface StatusShape {
  state: 'signed-in' | 'signed-out' | 'expired'
  resetCards?: {
    count: number
    cards: { id: string; label?: string; trigger?: string; sourceType?: string; expiresAtMs: number }[]
  }
  resetCardsError?: string
}

/** Invoke the route as the host would, and read the JSON it writes. */
async function callStatus(handler: (req: unknown, res: unknown) => unknown) {
  let status = 0
  let body = ''
  await handler(
    { headers: { host: '127.0.0.1:19387' } },
    {
      writeHead: (code: number) => { status = code },
      end: (chunk: string) => { body = chunk },
    },
  )
  return { status, body: JSON.parse(body) as StatusShape }
}

describe('the reset cards on the card', () => {
  const original = process.env.MINIMAX_DATA_DIR
  const originalHome = process.env.DSH_HOME

  beforeEach(() => {
    delete process.env.MINIMAX_DATA_DIR
    delete process.env.DSH_HOME
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (original === undefined) delete process.env.MINIMAX_DATA_DIR
    else process.env.MINIMAX_DATA_DIR = original
    if (originalHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = originalHome
  })

  /** The answer every endpoint but the card list gives. */
  const otherwise = (url: string, expireAtMs: number): Route => {
    if (url.includes('/backend/account/reset_card/list')) return { status: 200, json: cardList(expireAtMs) }
    if (url.includes('/matrix/api/v1/commerce/get_membership_info')) return { status: 200, json: MEMBERSHIP }
    if (url.includes('/minimax-cloud/api/v1/credit/details')) return { status: 200, json: { details: [] } }
    if (url.includes('/backend/account/token_plan_credit')) return { status: 200, json: { api_key: 'sk-plan' } }
    if (url.includes('/backend/account/token_plan/usage_summary')) return { status: 200, json: {} }
    if (url.includes('/mavis/api/v1/models')) return { status: 200, json: JSON.parse(CATALOG) }
    return { status: 404, json: {} }
  }

  it('puts the cards and their deadlines into the status document', async () => {
    // This is the wiring the whole feature rests on: the endpoint answered,
    // the cards were parsed, and they have to arrive in the document the card
    // renders. Without it, every other part of the feature is invisible.
    const dir = await useDataDir()
    await writePluginCredential(dir)
    // The card is still usable: its deadline is ahead of the clock the plugin
    // reads, so the document carries it.
    const expireAtMs = Date.now() + 5 * DAY
    stubFetch(url => otherwise(url, expireAtMs))
    const handler = await mountStatusRoute()
    expect(handler).toBeTypeOf('function')
    const { status, body } = await callStatus(handler!)

    expect(status).toBe(200)
    expect(body.resetCards?.count).toBe(1)
    expect(body.resetCards?.cards[0]?.id).toBe('711799')
    // The upstream's own label and the deadline both travel with the card.
    expect(body.resetCards?.cards[0]?.label).toBe('M4发布')
    expect(body.resetCards?.cards[0]?.expiresAtMs).toBe(expireAtMs)
  })

  it('says the cards could not be read, rather than showing none', async () => {
    // "No cards" and "the cards could not be read" are different facts, and
    // only the second one is a problem the reader can act on.
    const dir = await useDataDir()
    await writePluginCredential(dir)
    stubFetch((url) => {
      if (url.includes('/backend/account/reset_card/list')) return { status: 500, json: {} }
      return otherwise(url, Date.now() + 5 * DAY)
    })
    const handler = await mountStatusRoute()
    const { body } = await callStatus(handler!)

    expect(body.resetCards).toBeUndefined()
    expect(body.resetCardsError).toContain('500')
  })

  it('carries the upstream sentence, not the JSON it wraps it in', async () => {
    // Some cards arrive with a JSON label: the upstream's own sentence, the
    // trigger that issued the card and an internal reference id. The card the
    // user reads has to show the sentence — a row of raw JSON is not a name,
    // and the reference id is the upstream's own bookkeeping.
    const dir = await useDataDir()
    await writePluginCredential(dir)
    const expireAtMs = Date.now() + 5 * DAY
    stubFetch((url) => {
      if (url.includes('/backend/account/reset_card/list')) {
        return {
          status: 200,
          json: {
            cards: [
              {
                card_id: '1365631',
                source_type: 'mplan_renew_new_year',
                expire_time: expireAtMs,
                extra: '{"remark":"MP老会员新年新缘","trigger":"manual_renew","ref_id":"2138546448927563858"}',
              },
            ],
            total: 1,
          },
        }
      }
      return otherwise(url, expireAtMs)
    })
    const handler = await mountStatusRoute()
    const { body } = await callStatus(handler!)

    expect(body.resetCards?.cards[0]?.label).toBe('MP老会员新年新缘')
    expect(body.resetCards?.cards[0]?.trigger).toBe('manual_renew')
    // The reference id never travels: it is upstream's own bookkeeping.
    expect(JSON.stringify(body.resetCards)).not.toContain('ref_id')
    expect(JSON.stringify(body.resetCards)).not.toContain('2138546448927563858')
  })
})
