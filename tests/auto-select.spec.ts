/**
 * The daily choice: the pool moves itself onto the account with the most
 * credits left, once a day, and only when every account that could take part
 * could be read.
 *
 * Three rules make the choice safe to leave on its own:
 *
 * - A half-made comparison is not a choice. If one account's balance cannot be
 *   read, the pool stays where it is rather than moving onto the account that
 *   happens to be in front — which would send the day's requests to the
 *   account with less left.
 * - An account that cannot be used takes no part. One waiting for a sign-in
 *   and one cooling down after a refusal are skipped, because a number read
 *   through a broken credential says nothing about what the account could
 *   spend.
 * - The choice is made once a day and written down, because a choice made
 *   every time the card is read would be a choice that keeps changing.
 *
 * The balance that is shown belongs to the account that is in charge. The two
 * used to be able to disagree — the balance was read with one account and kept
 * after the pool had moved to another — and the cases below pin the balance to
 * its owner.
 */

import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import {
  DEFAULT_ACCOUNT_ID,
  readAccountsDocument,
  writeAccountsDocument,
  writePluginCredential,
  writePluginState,
  type PluginCredential,
} from '../src/credentials.ts'
import { MINIMAX_ACTION_PATH, MINIMAX_STATUS_PATH, type StatusDocument } from '../src/status-route.ts'
import { localDay } from '../src/signin.ts'

const plugin = { name, inject, apply }

function credential(accessToken: string): PluginCredential {
  return {
    schemaVersion: 1,
    clientId: 'mcode-public',
    scopes: ['agent.default'],
    audience: 'agent-backend',
    accessToken,
    refreshToken: `refresh_${accessToken}`,
    expiresAtMs: Date.now() + 60 * 60 * 1000,
    obtainedAtMs: Date.now() - 60 * 1000,
  }
}

interface Answer {
  status: number
  json: unknown
}

/**
 * The balances each account's token reads, and the answers every other
 * endpoint gives.
 */
function answerFor(url: string, token: string | undefined, balances: Record<string, number>): Answer {
  if (url.includes('get_membership_info')) {
    const total = token === undefined ? undefined : balances[token]
    if (total === undefined) return { status: 500, json: { base_resp: { status_code: 1008 } } }
    return {
      status: 200,
      json: {
        base_resp: { status_code: 0 },
        has_token_plan: true,
        token_plan_tier: 'Go',
        token_plan_expires_at: 1_800_000_000_000,
        op_credit_summary: {
          total_remaining_amount: String(total),
          purchased_remaining_amount: '0',
          free_remaining_amount: String(total),
        },
      },
    }
  }
  if (url.includes('/credit/details')) {
    return { status: 200, json: { details: [], total_count: 0 } }
  }
  if (url.includes('/signin/status')) {
    return { status: 200, json: { data: { scene: 3, days: [] }, base_resp: { status_code: 0 } } }
  }
  if (url.includes('/reset_card/list')) return { status: 200, json: { cards: [], total: 0 } }
  if (url.includes('/token_plan/usage_summary')) return { status: 200, json: {} }
  if (url.includes('/token_plan_credit')) {
    return { status: 200, json: { api_key: 'sk-cp-test', base_resp: { status_code: 0 } } }
  }
  if (url.includes('/mavis/api/v1/models')) return { status: 200, json: { version: '1.0', providers: [] } }
  return { status: 200, json: {} }
}

function stubFetch(balances: Record<string, number>): void {
  const impl = async (input: unknown, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input)
    const authorization = init?.headers?.authorization ?? init?.headers?.Authorization
    const token = typeof authorization === 'string' ? authorization.replace(/^Bearer\s+/i, '') : undefined
    const answer = answerFor(url, token, balances)
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => answer.json,
      text: async () => JSON.stringify(answer.json),
    }
  }
  vi.stubGlobal('fetch', impl)
}

interface Mounted {
  status: () => Promise<StatusDocument>
  action: (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
}

async function mount(dir: string): Promise<Mounted> {
  process.env.DSH_HOME = dir
  process.env.MINIMAX_DATA_DIR = join(dir, 'app-data')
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
  await new Promise(resolve => setTimeout(resolve, 30))

  const invoke = async (handler: (req: unknown, res: unknown) => unknown, req: unknown): Promise<Record<string, unknown>> => {
    let body = ''
    await handler(req, {
      writeHead: () => {},
      end: (text: string) => { body = text },
    })
    return JSON.parse(body) as Record<string, unknown>
  }

  return {
    status: async () => {
      const handler = handlers.get(MINIMAX_STATUS_PATH)
      expect(handler, 'the status route was not registered').toBeTypeOf('function')
      return await invoke(handler!, { headers: { host: '127.0.0.1:19387' } }) as unknown as StatusDocument
    },
    action: async (actionName: string, body: Record<string, unknown> = {}) => {
      const handler = handlers.get(MINIMAX_ACTION_PATH)
      expect(handler, 'the action route was not registered').toBeTypeOf('function')
      return await invoke(handler!, {
        method: 'POST',
        headers: { host: '127.0.0.1:19387', 'content-type': 'application/json' },
        url: `${MINIMAX_ACTION_PATH}?action=${encodeURIComponent(actionName)}`,
        async *[Symbol.asyncIterator]() {
          yield JSON.stringify(body)
        },
      })
    },
  }
}

/** A directory with a primary account and one extra account in the pool. */
async function freshDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'mmx-autoselect-'))
  await writePluginCredential(credential('mmoat_primary'), { DSH_HOME: dir })
  return dir
}

async function seedExtra(
  dir: string,
  id: string,
  token: string,
  options: { needsLogin?: boolean } = {},
): Promise<void> {
  const existing = await readAccountsDocument({ DSH_HOME: dir })
  await writeAccountsDocument({
    schemaVersion: 1,
    accounts: [
      ...existing.accounts.filter(account => account.id !== id),
      {
        id,
        addedAtMs: Date.now(),
        credential: credential(token),
        ...(options.needsLogin === true ? { needsLogin: true } : {}),
      },
    ],
  }, { DSH_HOME: dir })
}

const originalHome = process.env.DSH_HOME
const originalDataDir = process.env.MINIMAX_DATA_DIR

afterEach(() => {
  vi.unstubAllGlobals()
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  if (originalDataDir === undefined) delete process.env.MINIMAX_DATA_DIR
  else process.env.MINIMAX_DATA_DIR = originalDataDir
})

describe('the daily choice', () => {
  it('moves the pool onto the account with the most credits left', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    stubFetch({ mmoat_primary: 100, mmoat_rich: 900 })
    const mounted = await mount(dir)

    const answer = await mounted.action('autoSelect', { autoSelect: true })
    expect(answer.ok).toBe(true)
    expect(answer.activeId).toBe('acct_rich')

    const document = await readAccountsDocument({ DSH_HOME: dir })
    expect(document.activeId).toBe('acct_rich')
    expect(document.lastAutoSelectDay).toBe(localDay())

    const status = await mounted.status()
    expect(status.accounts?.find(account => account.active)?.id).toBe('acct_rich')
  })

  it('shows the balance of the account that is in charge', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    stubFetch({ mmoat_primary: 100, mmoat_rich: 900 })
    const mounted = await mount(dir)

    await mounted.action('autoSelect', { autoSelect: true })
    const status = await mounted.status()

    // The balance belongs to the account the pool moved onto. Showing the
    // previous account's number here would be the pool's accounts crossed.
    expect(status.credits?.total).toBe(900)
  })

  it('leaves the pool alone while the switch is off', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    stubFetch({ mmoat_primary: 100, mmoat_rich: 900 })
    const mounted = await mount(dir)

    const status = await mounted.status()
    expect(status.autoSelect).toBe(false)
    expect(status.accounts?.find(account => account.active)?.id).toBe(DEFAULT_ACCOUNT_ID)
    expect((await readAccountsDocument({ DSH_HOME: dir })).activeId).toBeUndefined()
  })

  it('does not move the pool when one balance cannot be read', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    // The extra account's balance is not readable, so the comparison would be
    // made against a number nobody has.
    stubFetch({ mmoat_primary: 100 })
    const mounted = await mount(dir)

    const answer = await mounted.action('autoSelect', { autoSelect: true })
    expect(answer.ok).toBe(true)
    expect(answer.activeId).toBeUndefined()

    const document = await readAccountsDocument({ DSH_HOME: dir })
    expect(document.activeId).toBeUndefined()
    expect(document.lastAutoSelectDay).toBeUndefined()
  })

  it('does not measure an account that needs a new sign-in', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich', { needsLogin: true })
    stubFetch({ mmoat_primary: 100, mmoat_rich: 900 })
    const mounted = await mount(dir)

    await mounted.action('autoSelect', { autoSelect: true })

    // The extra account holds more credits, but it cannot sign in, so it takes
    // no part in the comparison and the pool stays on the primary account.
    const document = await readAccountsDocument({ DSH_HOME: dir })
    expect(document.activeId ?? DEFAULT_ACCOUNT_ID).toBe(DEFAULT_ACCOUNT_ID)
  })

  it('does not measure an account that is cooling down', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    await writePluginState({
      schemaVersion: 1,
      autoCheckin: false,
      rotation: {
        cooldowns: {
          acct_rich: { untilMs: Date.now() + 60 * 60 * 1000, kind: 'rate-limited', atMs: Date.now() },
        },
      },
    }, { DSH_HOME: dir })
    stubFetch({ mmoat_primary: 100, mmoat_rich: 900 })
    const mounted = await mount(dir)

    await mounted.action('autoSelect', { autoSelect: true })

    const document = await readAccountsDocument({ DSH_HOME: dir })
    expect(document.activeId ?? DEFAULT_ACCOUNT_ID).toBe(DEFAULT_ACCOUNT_ID)
  })

  it('makes the choice once a day', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    const balances: Record<string, number> = { mmoat_primary: 100, mmoat_rich: 900 }
    stubFetch(balances)
    const mounted = await mount(dir)

    await mounted.action('autoSelect', { autoSelect: true })
    expect((await readAccountsDocument({ DSH_HOME: dir })).activeId).toBe('acct_rich')

    // The balances change, but the day has already been chosen.
    balances.mmoat_primary = 5_000
    await mounted.status()
    expect((await readAccountsDocument({ DSH_HOME: dir })).activeId).toBe('acct_rich')
  })

  it('reports the switch in the status document', async () => {
    const dir = await freshDir()
    await seedExtra(dir, 'acct_rich', 'mmoat_rich')
    stubFetch({ mmoat_primary: 100, mmoat_rich: 900 })
    const mounted = await mount(dir)

    expect((await mounted.status()).autoSelect).toBe(false)
    await mounted.action('autoSelect', { autoSelect: true })
    expect((await mounted.status()).autoSelect).toBe(true)

    await mounted.action('autoSelect', { autoSelect: false })
    expect((await mounted.status()).autoSelect).toBe(false)
  })

  it('refuses a switch that is not a yes or a no', async () => {
    const dir = await freshDir()
    stubFetch({ mmoat_primary: 100 })
    const mounted = await mount(dir)

    const answer = await mounted.action('autoSelect', { autoSelect: 'yes' })
    expect(answer.ok).toBe(false)
  })
})
