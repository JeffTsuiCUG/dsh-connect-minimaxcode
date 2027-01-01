/**
 * The account pool: extra accounts stored beside the primary one, manual
 * switching, and the per-account daily check-in.
 *
 * The first rule of the pool is that a single-account installation notices
 * nothing: the primary credential file, the desktop app's login and the
 * one-account status document all behave exactly as before. These cases pin
 * that, then pin the pool itself — adding an account never overwrites the
 * primary one, switching changes which credential every request carries, and
 * every account is read and claimed for its own check-in.
 */

import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import {
  DEFAULT_ACCOUNT_ID,
  PLUGIN_ACCOUNTS_FILENAME,
  PLUGIN_CREDENTIAL_FILENAME,
  PLUGIN_STATE_FILENAME,
  pluginAccountsPath,
  readAccountsDocument,
  readPluginCredential,
  readPluginState,
  writeAccountsDocument,
  writePluginCredential,
  type PluginCredential,
} from '../src/credentials.ts'
import { MINIMAX_ACTION_PATH, MINIMAX_GENERATE_PATH, MINIMAX_STATUS_PATH, type StatusDocument } from '../src/status-route.ts'
import { SIGNIN_DAY_STATUS, localDay } from '../src/signin.ts'

const plugin = { name, inject, apply }

function credential(accessToken: string, overrides: Partial<PluginCredential> = {}): PluginCredential {
  return {
    schemaVersion: 1,
    clientId: 'mcode-public',
    scopes: ['agent.default'],
    audience: 'agent-backend',
    accessToken,
    refreshToken: `refresh_${accessToken}`,
    expiresAtMs: Date.now() + 60 * 60 * 1000,
    obtainedAtMs: Date.now() - 60 * 1000,
    ...overrides,
  }
}

function signinPanel(todayStatus: number): unknown {
  return {
    data: {
      scene: 3,
      days: [1, 2, 3, 4, 5, 6, 7].map(n => ({
        day_no: n,
        points: 400,
        bonus_points: 0,
        status: n === 3 ? todayStatus : (n < 3 ? SIGNIN_DAY_STATUS.claimed : SIGNIN_DAY_STATUS.upcoming),
        is_today: n === 3,
      })),
    },
    base_resp: { status_code: 0, status_msg: 'ok' },
  }
}

interface Asked {
  url: string
  method: string
  token?: string
  body?: string
}

interface Answer {
  status: number
  json: unknown
}

function tokenOf(init: { headers?: Record<string, string> } | undefined): string | undefined {
  const value = init?.headers?.authorization ?? init?.headers?.Authorization
  if (typeof value !== 'string') return undefined
  return value.replace(/^Bearer\s+/i, '')
}

/** The answers every endpoint gives unless a case overrides one. */
function defaultAnswer(url: string, token: string | undefined): Answer {
  if (url.includes('/oauth2/device/code')) {
    return {
      status: 200,
      json: {
        device_code: 'dev_second',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://account.minimax.cn/oauth-authorize',
        verification_uri_complete: 'https://account.minimax.cn/oauth-authorize?user_code=ABCD-EFGH',
        expires_in: 300,
        interval: 3,
      },
    }
  }
  if (url.includes('/oauth2/token')) {
    return {
      status: 200,
      json: { access_token: 'mmoat_added', refresh_token: 'refresh_added', expires_in: 3600 },
    }
  }
  if (url.includes('/signin/status')) {
    // The added account has already claimed today; every other account can claim.
    const claimed = token === 'mmoat_added' || token === 'mmoat_backup'
    return { status: 200, json: signinPanel(claimed ? SIGNIN_DAY_STATUS.claimed : SIGNIN_DAY_STATUS.claimable) }
  }
  if (url.includes('/signin/claim')) {
    return {
      status: 200,
      json: {
        data: { claim_id: 'claim_1', claim_result: 1, day_no: 3, points: 400, expire_at_ms: 1_800_000_000_000 },
        base_resp: { status_code: 0, status_msg: 'ok' },
      },
    }
  }
  if (url.includes('/mavis/api/v1/models')) return { status: 200, json: { version: '1.0', providers: [] } }
  if (url.includes('get_membership_info')) {
    return {
      status: 200,
      json: {
        base_resp: { status_code: 0 },
        has_token_plan: true,
        token_plan_tier: 'Go',
        token_plan_expires_at: 1_800_000_000_000,
        op_credit_summary: { total_remaining_amount: '100', purchased_remaining_amount: '0', free_remaining_amount: '100' },
      },
    }
  }
  if (url.includes('/credit/details')) {
    // The ledger is what records that a claim really granted its points
    // (issue #18), so it carries a grant of this day's own size.
    return {
      status: 200,
      json: {
        details: [{
          granted_amount: '400.00',
          remaining_amount: '400.00',
          consumed_amount: '0.00',
          granted_at_ms: Date.now(),
          expire_at_ms: Date.now() + 30 * 24 * 60 * 1000,
          credit_type: 1,
        }],
        total_count: 1,
      },
    }
  }
  if (url.includes('/reset_card/list')) return { status: 200, json: { cards: [], total: 0 } }
  if (url.includes('/token_plan/usage_summary')) return { status: 200, json: {} }
  if (url.includes('/token_plan_credit')) {
    return { status: 200, json: { api_key: 'sk-cp-test', base_resp: { status_code: 0, status_msg: 'success' } } }
  }
  return { status: 200, json: {} }
}

function stubFetch(overrides: (url: string, token: string | undefined) => Answer | undefined = () => undefined): Asked[] {
  const asked: Asked[] = []
  const impl = async (input: unknown, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input)
    const token = tokenOf(init)
    asked.push({
      url,
      method: init?.method ?? 'GET',
      ...(token === undefined ? {} : { token }),
      ...(init?.body === undefined ? {} : { body: init.body }),
    })
    const answer = overrides(url, token) ?? defaultAnswer(url, token)
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => answer.json,
      text: async () => JSON.stringify(answer.json),
    }
  }
  vi.stubGlobal('fetch', impl)
  return asked
}

async function freshDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'mmx-accounts-'))
}

/** Write the primary account's credential file, as the plugin's own sign-in does. */
async function writePrimary(dir: string, token = 'mmoat_primary'): Promise<void> {
  await writePluginCredential(credential(token), { DSH_HOME: dir })
}

/** Seed an extra account into the accounts file. */
async function seedExtra(
  dir: string,
  id: string,
  token: string,
  options: { active?: boolean; needsLogin?: boolean; credential?: Partial<PluginCredential> } = {},
): Promise<void> {
  const existing = await readAccountsDocument({ DSH_HOME: dir })
  const accounts = [
    ...existing.accounts.filter(account => account.id !== id),
    {
      id,
      addedAtMs: Date.now(),
      credential: credential(token, options.credential ?? {}),
      ...(options.needsLogin === true ? { needsLogin: true } : {}),
    },
  ]
  await writeAccountsDocument({
    schemaVersion: 1,
    ...(options.active === true ? { activeId: id } : {}),
    accounts,
  }, { DSH_HOME: dir })
}

interface Mounted {
  status: () => Promise<StatusDocument>
  action: (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
  generate: (body: Record<string, unknown>) => Promise<Record<string, unknown>>
}

/** Mount the plugin and return callers for its two routes. */
async function mount(dir: string): Promise<Mounted> {
  process.env.DSH_HOME = dir
  // A data directory with no desktop app sign-in keeps the primary account
  // the plugin's own credential, as the cases below describe.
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
  // The startup prime reads the state and the catalog; let it settle.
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
    generate: async (body: Record<string, unknown>) => {
      const handler = handlers.get(MINIMAX_GENERATE_PATH)
      expect(handler, 'the generate route was not registered').toBeTypeOf('function')
      return await invoke(handler!, {
        method: 'POST',
        headers: { host: '127.0.0.1:19387', 'content-type': 'application/json' },
        url: MINIMAX_GENERATE_PATH,
        async *[Symbol.asyncIterator]() {
          yield JSON.stringify(body)
        },
      })
    },
  }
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

describe('the accounts file', () => {
  it('is empty when no account was ever added', async () => {
    const env = { DSH_HOME: await freshDir() } as NodeJS.ProcessEnv
    expect(await readAccountsDocument(env)).toEqual({ schemaVersion: 1, accounts: [] })
    expect(existsSync(pluginAccountsPath(env))).toBe(false)
  })

  it('round-trips extra accounts and the selected account', async () => {
    const env = { DSH_HOME: await freshDir() } as NodeJS.ProcessEnv
    await writeAccountsDocument({
      schemaVersion: 1,
      activeId: 'acct_backup',
      accounts: [{
        id: 'acct_backup',
        label: '备用',
        addedAtMs: 1_700_000_000_000,
        credential: credential('mmoat_backup'),
        needsLogin: true,
      }],
    }, env)
    const read = await readAccountsDocument(env)
    expect(read.activeId).toBe('acct_backup')
    expect(read.accounts).toHaveLength(1)
    expect(read.accounts[0]).toMatchObject({
      id: 'acct_backup',
      label: '备用',
      addedAtMs: 1_700_000_000_000,
      needsLogin: true,
    })
    expect(read.accounts[0]?.credential.accessToken).toBe('mmoat_backup')
  })

  it('drops an entry that is not a whole account, keeping the valid ones', async () => {
    const dir = await freshDir()
    const env = { DSH_HOME: dir } as NodeJS.ProcessEnv
    await writeFile(join(dir, PLUGIN_ACCOUNTS_FILENAME), JSON.stringify({
      schemaVersion: 1,
      accounts: [
        { id: DEFAULT_ACCOUNT_ID, credential: credential('mmoat_reserved') },
        { id: '', credential: credential('mmoat_empty_id') },
        { id: 'acct_ok', credential: credential('mmoat_ok') },
        { id: 'acct_no_credential' },
      ],
    }), 'utf8')
    const read = await readAccountsDocument(env)
    expect(read.accounts.map(account => account.id)).toEqual(['acct_ok'])
  })

  it('leaves the primary credential file alone', async () => {
    const dir = await freshDir()
    const env = { DSH_HOME: dir } as NodeJS.ProcessEnv
    await writePrimary(dir, 'mmoat_primary')
    await seedExtra(dir, 'acct_backup', 'mmoat_backup')
    expect((await readPluginCredential(env))?.accessToken).toBe('mmoat_primary')
    expect((await readAccountsDocument(env)).accounts.map(account => account.credential.accessToken))
      .toEqual(['mmoat_backup'])
  })
})

describe('a single-account installation', () => {
  it('behaves exactly as before: one primary account, one claim, no accounts file', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    const asked = stubFetch()
    const { status, action } = await mount(dir)

    const doc = await status()
    expect(doc.state).toBe('signed-in')
    expect(doc.login?.source).toBe('plugin')
    expect(doc.accounts).toHaveLength(1)
    expect(doc.accounts?.[0]).toMatchObject({
      id: DEFAULT_ACCOUNT_ID,
      active: true,
      source: 'plugin',
      state: 'signed-in',
    })
    expect(doc.accounts?.[0]?.signin?.claimableToday).toBe(true)
    expect(doc.signin?.today?.claimable).toBe(true)

    const claimed = await action('claim')
    expect(claimed.ok).toBe(true)
    expect(claimed.outcome).toBe('credited')
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.lastClaimDay).toBe(localDay())
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.lastClaimDay).toBe(localDay())

    // Every request that carried an account token carried the primary account's.
    // (The open-platform plan key is a separate bearer and not an account token.)
    const tokens = new Set(asked.map(call => call.token).filter(token => token?.startsWith('mmoat_')))
    expect([...tokens]).toEqual(['mmoat_primary'])
    // And no accounts file was ever created for a machine that added none.
    expect(existsSync(pluginAccountsPath({ DSH_HOME: dir }))).toBe(false)
  })
})

describe('the account pool', () => {
  it('adds a second account by device login without touching the primary one', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    stubFetch()
    const { status, action } = await mount(dir)

    const started = await action('account-login-start')
    expect(started.ok).toBe(true)
    expect(started.userCode).toBe('ABCD-EFGH')
    const pending = await status()
    expect(pending.accountLogin?.state).toBe('pending')
    expect(pending.accountLogin?.userCode).toBe('ABCD-EFGH')
    // Nothing joins the pool until the person has confirmed in the browser.
    expect(pending.accounts).toHaveLength(1)

    const polled = await action('account-login-poll') as { ok: boolean; state?: string; accountId?: string }
    expect(polled.ok).toBe(true)
    expect(polled.state).toBe('signed-in')
    expect(typeof polled.accountId).toBe('string')

    const stored = await readAccountsDocument({ DSH_HOME: dir })
    expect(stored.accounts).toHaveLength(1)
    expect(stored.accounts[0]?.id).toBe(polled.accountId)
    expect(stored.accounts[0]?.credential.accessToken).toBe('mmoat_added')
    expect(stored.activeId ?? DEFAULT_ACCOUNT_ID).toBe(DEFAULT_ACCOUNT_ID)
    // The primary credential file is exactly what it was.
    expect((await readPluginCredential({ DSH_HOME: dir }))?.accessToken).toBe('mmoat_primary')
    // The pending login is cleared once it has landed.
    expect((await readPluginState({ DSH_HOME: dir })).accountLogin).toBeUndefined()

    const after = await status()
    expect(after.accountLogin).toBeUndefined()
    expect(after.accounts?.map(account => account.id)).toEqual([DEFAULT_ACCOUNT_ID, polled.accountId])
    expect(after.accounts?.[0]?.active).toBe(true)
    expect(after.accounts?.[1]?.active).toBe(false)
    expect(after.accounts?.[1]?.state).toBe('signed-in')
    // The added account's check-in is its own: its panel says today is claimed.
    expect(after.accounts?.[1]?.signin?.claimedToday).toBe(true)
    // The primary account is still the one requests use.
    expect(after.login?.source).toBe('plugin')
  })

  it('sends requests with the selected account and switches back on request', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup')
    const asked = stubFetch()
    const { status, action } = await mount(dir)

    await status()
    expect(asked.filter(call => call.url.includes('get_membership_info')).at(-1)?.token).toBe('mmoat_primary')

    const switched = await action('switchAccount', { accountId: 'acct_backup' })
    expect(switched).toMatchObject({ ok: true, activeId: 'acct_backup' })
    const doc = await status()
    expect(doc.accounts?.find(account => account.id === 'acct_backup')?.active).toBe(true)
    expect(doc.accounts?.find(account => account.id === DEFAULT_ACCOUNT_ID)?.active).toBe(false)
    expect(asked.filter(call => call.url.includes('get_membership_info')).at(-1)?.token).toBe('mmoat_backup')
    expect((await readAccountsDocument({ DSH_HOME: dir })).activeId).toBe('acct_backup')

    const back = await action('switchAccount', { accountId: DEFAULT_ACCOUNT_ID })
    expect(back).toMatchObject({ ok: true, activeId: DEFAULT_ACCOUNT_ID })
    await status()
    expect(asked.filter(call => call.url.includes('get_membership_info')).at(-1)?.token).toBe('mmoat_primary')
  })

  it('pays for generation with the selected account and switches with it', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup')
    const asked = stubFetch()
    const { status, action, generate } = await mount(dir)
    const calls = () => asked.filter(call => call.url.includes('/mavis/api/v1/mcp/image_synthesize'))

    // Generation goes to the MiniMax Code gateway with the active account's
    // own OAuth bearer; no open-platform key is minted any more.
    await generate({ kind: 'image', prompt: 'a cat' })
    expect(calls().at(-1)?.token).toBe('mmoat_primary')

    await action('switchAccount', { accountId: 'acct_backup' })
    await status()
    const before = calls().length
    await generate({ kind: 'image', prompt: 'a cat' })
    const after = calls()
    // The first account's credential must not pay for the second account's picture.
    expect(after.length).toBe(before + 1)
    expect(after.at(-1)?.token).toBe('mmoat_backup')
  })

  it('refuses to select an account that is missing or needs a new sign-in', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_revoked', 'mmoat_revoked', { needsLogin: true })
    stubFetch()
    const { action } = await mount(dir)

    expect(await action('switchAccount', { accountId: 'acct_missing' })).toMatchObject({ ok: false })
    expect(await action('switchAccount', { accountId: 'acct_revoked' })).toMatchObject({ ok: false, error: '该账号需要重新登录' })
    expect(await action('switchAccount', {})).toMatchObject({ ok: false })
  })

  it('removes an extra account and hands the selection back to the primary one', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup', { active: true })
    stubFetch()
    const { status, action } = await mount(dir)

    const before = await status()
    expect(before.accounts?.find(account => account.id === 'acct_backup')?.active).toBe(true)

    const removed = await action('account-remove', { accountId: 'acct_backup' })
    expect(removed).toMatchObject({ ok: true, accountId: 'acct_backup' })
    const stored = await readAccountsDocument({ DSH_HOME: dir })
    expect(stored.accounts).toHaveLength(0)
    const after = await status()
    expect(after.accounts?.map(account => account.id)).toEqual([DEFAULT_ACCOUNT_ID])
    expect(after.accounts?.[0]?.active).toBe(true)
    expect(after.login?.source).toBe('plugin')

    // The primary account is not the pool's to remove.
    expect(await action('account-remove', { accountId: DEFAULT_ACCOUNT_ID })).toMatchObject({ ok: false, error: '主账号不能移除' })
    expect(await action('account-remove', { accountId: 'acct_missing' })).toMatchObject({ ok: false, error: '账号不存在' })
  })

  it('marks one refused extra account as needing a sign-in without touching the others', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup', {
      active: true,
      // Expired, so the next resolution has to refresh it.
      credential: { expiresAtMs: Date.now() - 60_000 },
    })
    stubFetch((url, token) => {
      if (url.includes('/oauth2/token') && token === undefined) return { status: 400, json: { error: 'invalid_grant' } }
      return undefined
    })
    const { status } = await mount(dir)
    const doc = await status()

    const stored = await readAccountsDocument({ DSH_HOME: dir })
    expect(stored.accounts.find(account => account.id === 'acct_backup')?.needsLogin).toBe(true)
    expect(stored.activeId ?? DEFAULT_ACCOUNT_ID).toBe(DEFAULT_ACCOUNT_ID)
    // The primary account is untouched and is what the status now describes.
    expect((await readPluginCredential({ DSH_HOME: dir }))?.accessToken).toBe('mmoat_primary')
    expect(doc.state).toBe('signed-in')
    const primary = doc.accounts?.find(account => account.id === DEFAULT_ACCOUNT_ID)
    const refused = doc.accounts?.find(account => account.id === 'acct_backup')
    expect(primary).toMatchObject({ active: true, state: 'signed-in' })
    expect(refused).toMatchObject({ active: false, state: 'signed-out', needsLogin: true })
  })

  it('marks an extra account refused by the account API as needing a sign-in, falling back to the primary account', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup', { active: true })
    const asked = stubFetch((url, token) => {
      if (token === 'mmoat_backup' && url.includes('get_membership_info')) return { status: 401, json: { code: 401, message: 'auth failed' } }
      return undefined
    })
    const { status } = await mount(dir)
    const doc = await status()

    const stored = await readAccountsDocument({ DSH_HOME: dir })
    expect(stored.accounts.find(account => account.id === 'acct_backup')?.needsLogin).toBe(true)
    expect(stored.activeId ?? DEFAULT_ACCOUNT_ID).toBe(DEFAULT_ACCOUNT_ID)
    expect(doc.state).toBe('signed-in')
    expect(doc.accounts?.find(account => account.id === 'acct_backup')).toMatchObject({ needsLogin: true, state: 'signed-out' })
    expect(doc.accounts?.find(account => account.id === DEFAULT_ACCOUNT_ID)).toMatchObject({ active: true, state: 'signed-in' })
    // The refused token was dropped; the primary credential is intact.
    expect((await readPluginCredential({ DSH_HOME: dir }))?.accessToken).toBe('mmoat_primary')
    expect(asked.some(call => call.token === 'mmoat_primary')).toBe(true)
  })

  it('reports a refused primary credential on its own row without hiding the selected extra account', async () => {
    const dir = await freshDir()
    // The primary credential is expired and its refresh token is spent; the
    // selected extra account is healthy.
    await writePluginCredential(credential('mmoat_primary', { expiresAtMs: Date.now() - 60_000 }), { DSH_HOME: dir })
    await seedExtra(dir, 'acct_backup', 'mmoat_backup', { active: true })
    stubFetch((url, token) => {
      if (url.includes('/oauth2/token') && token === undefined) return { status: 400, json: { error: 'invalid_grant' } }
      return undefined
    })
    const { status } = await mount(dir)
    const doc = await status()

    const stored = await readAccountsDocument({ DSH_HOME: dir })
    expect(stored.accounts.find(account => account.id === 'acct_backup')?.needsLogin).toBeUndefined()
    expect(stored.activeId).toBe('acct_backup')
    // The selected extra account still answers the card.
    expect(doc.state).toBe('signed-in')
    expect(doc.login?.source).toBe('plugin')
    expect(doc.accounts?.find(account => account.id === 'acct_backup')).toMatchObject({ active: true, state: 'signed-in' })
    // The primary credential file is gone and its row says a sign-in is needed.
    expect(existsSync(join(dir, PLUGIN_CREDENTIAL_FILENAME))).toBe(false)
    expect(doc.accounts?.find(account => account.id === DEFAULT_ACCOUNT_ID)).toMatchObject({ active: false, state: 'signed-out', needsLogin: true })
  })
})

describe('the per-account check-in', () => {
  it('reads and claims each account with its own credential', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup')
    const asked = stubFetch()
    const { status, action } = await mount(dir)

    const doc = await status()
    const primary = doc.accounts?.find(account => account.id === DEFAULT_ACCOUNT_ID)
    const backup = doc.accounts?.find(account => account.id === 'acct_backup')
    // Each panel was read with its own account's token.
    const panels = asked.filter(call => call.url.includes('/signin/status'))
    expect(panels.map(call => call.token).sort()).toEqual(['mmoat_backup', 'mmoat_primary'])
    // The stub marks the backup account as already claimed today, the
    // primary account as claimable: the summary is per account.
    expect(primary?.signin?.claimableToday).toBe(true)
    expect(backup?.signin?.claimedToday).toBe(true)

    // Claiming for the backup account sends the backup account's token and
    // records the day under that account only.
    const claimedBackup = await action('claim', { accountId: 'acct_backup' })
    expect(claimedBackup.ok).toBe(true)
    const claimCalls = asked.filter(call => call.url.includes('/signin/claim'))
    expect(claimCalls.at(-1)?.token).toBe('mmoat_backup')
    let state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.['acct_backup']?.lastClaimDay).toBe(localDay())
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]).toBeUndefined()

    // And the primary account claims with its own token, under its own id.
    const claimedPrimary = await action('claim', { accountId: DEFAULT_ACCOUNT_ID })
    expect(claimedPrimary.ok).toBe(true)
    expect(asked.filter(call => call.url.includes('/signin/claim')).at(-1)?.token).toBe('mmoat_primary')
    state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.lastClaimDay).toBe(localDay())
    expect(state.lastClaimDay).toBe(localDay())
  })

  it('auto-checkin claims every account once a day and skips a day already claimed', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedExtra(dir, 'acct_backup', 'mmoat_backup')
    // Turn the automatic claim on before the plugin mounts.
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({ schemaVersion: 1, autoCheckin: true }), 'utf8')
    // Both accounts can claim today for this case.
    const asked = stubFetch((url, token) => {
      if (url.includes('/signin/status')) return { status: 200, json: signinPanel(SIGNIN_DAY_STATUS.claimable) }
      return undefined
    })
    const { status } = await mount(dir)

    await status()
    const claims = asked.filter(call => call.url.includes('/signin/claim'))
    expect(claims.map(call => call.token).sort()).toEqual(['mmoat_backup', 'mmoat_primary'])
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.lastClaimDay).toBe(localDay())
    expect(state.claims?.['acct_backup']?.lastClaimDay).toBe(localDay())

    // A second read the same day does not claim again for either account.
    await status()
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(2)
  })
})

describe('what a claim says it did', () => {
  const claimAnswer = (claimResult: number, panel?: unknown): Answer => ({
    status: 200,
    json: {
      data: {
        claim_id: 'claim_x',
        claim_result: claimResult,
        day_no: 3,
        points: claimResult === 1 ? 400 : 0,
        expire_at_ms: 1_800_000_000_000,
        ...(panel === undefined ? {} : { panel }),
      },
      base_resp: { status_code: 0, status_msg: 'ok' },
    },
  })

  it('names a grant, when the cycle the claim came back with agrees', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    stubFetch(url => url.includes('/signin/claim')
      ? claimAnswer(1, { scene: 3, days: [{ day_no: 3, points: 400, bonus_points: 0, status: SIGNIN_DAY_STATUS.claimed, is_today: true }] })
      : undefined)
    const { action } = await mount(dir)
    const claimed = await action('claim')
    expect(claimed.ok).toBe(true)
    expect(claimed.outcome).toBe('credited')
  })

  it('names a day that was already claimed', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    stubFetch(url => url.includes('/signin/claim') ? claimAnswer(2) : undefined)
    const { action } = await mount(dir)
    const claimed = await action('claim')
    expect(claimed.ok).toBe(true)
    expect(claimed.outcome).toBe('already')
  })

  it('does not name a grant the cycle still shows as claimable', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    stubFetch(url => url.includes('/signin/claim')
      ? claimAnswer(1, { scene: 3, days: [{ day_no: 3, points: 400, bonus_points: 0, status: SIGNIN_DAY_STATUS.claimable, is_today: true }] })
      : undefined)
    const { action } = await mount(dir)
    const claimed = await action('claim')
    // The request itself went through; what it says is what is in doubt.
    expect(claimed.ok).toBe(true)
    expect(claimed.outcome).toBe('unconfirmed')
  })

  it('does not report a grant the ledger does not show', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    // The claim answers as if it had granted the points, but the ledger —
    // the record of what was really credited — has nothing: the points never
    // arrived (issue #18), so the day may not be called claimed.
    stubFetch(url => url.includes('/signin/claim')
      ? claimAnswer(1, { scene: 3, days: [{ day_no: 3, points: 400, bonus_points: 0, status: SIGNIN_DAY_STATUS.claimed, is_today: true }] })
      : url.includes('/credit/details')
        ? { status: 200, json: { details: [], total_count: 0 } }
        : undefined)
    const { action } = await mount(dir)
    const claimed = await action('claim')
    expect(claimed.ok).toBe(false)
    expect(String(claimed.error)).toContain('额度明细')
    // The upstream's own cycle says the day is taken, so the day is not
    // claimed again; but the points were not seen in the ledger, so the
    // record is not confirmed and the ledger is asked again later.
    const state = await readPluginState({ DSH_HOME: dir })
    const record = state.claims?.[DEFAULT_ACCOUNT_ID]
    expect(record?.lastClaimDay).toBe(localDay())
    expect(record?.claimed).toBe(true)
    expect(record?.confirmed).toBeUndefined()
  })

  it('keeps a claim pending only when the cycle or the ledger supports it', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    stubFetch(url => {
      if (url.includes('/signin/claim')) {
        return claimAnswer(1, { scene: 3, days: [{ day_no: 3, points: 400, bonus_points: 0, status: SIGNIN_DAY_STATUS.claimable, is_today: true }] })
      }
      if (url.includes('/credit/details')) return { status: 200, json: { details: [], total_count: 0 } }
      return undefined
    })
    const { action } = await mount(dir)

    const claimed = await action('claim')
    expect(claimed.ok).toBe(false)
    // Neither the cycle nor the ledger says this claim was recorded, so the
    // card must report a failure and must not offer the pending wording.
    expect(claimed.outcome).toBeUndefined()
    expect(String(claimed.error)).toContain('额度明细里没有今天的入账')
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]).toBeUndefined()
  })

  it('does not report a grant the ledger already had', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    // The ledger already holds a grant of the day's size, made minutes before
    // this claim by something else — a gift, a plan bonus, the desktop app's
    // own check-in. It is not this claim's grant, and counting it is how a
    // check-in gets reported as a success that never happened (issue #17).
    const grantedAtMs = Date.now() - 2 * 60 * 1000
    stubFetch(url => url.includes('/signin/claim')
      ? claimAnswer(1, { scene: 3, days: [{ day_no: 3, points: 400, bonus_points: 0, status: SIGNIN_DAY_STATUS.claimed, is_today: true }] })
      : url.includes('/credit/details')
        ? {
          status: 200,
          json: {
            details: [{
              granted_amount: '400.00',
              remaining_amount: '400.00',
              consumed_amount: '0.00',
              granted_at_ms: grantedAtMs,
              expire_at_ms: grantedAtMs + 30 * 24 * 60 * 1000,
              credit_type: 1,
            }],
            total_count: 1,
          },
        }
        : undefined)
    const { action } = await mount(dir)
    const claimed = await action('claim')
    expect(claimed.ok).toBe(false)
    expect(String(claimed.error)).toContain('额度明细')
    // The day is still remembered as claimed — the upstream took it — but the
    // points were not seen in the ledger, so the record is not confirmed.
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.claimed).toBe(true)
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.confirmed).toBeUndefined()
  })

  it('reports the grant the claim added to the ledger', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    // The ledger is empty until the claim has been sent, and holds the day's
    // grant afterwards: the grant this claim produced.
    let claimSent = false
    stubFetch(url => {
      if (url.includes('/signin/claim')) {
        claimSent = true
        return claimAnswer(1, { scene: 3, days: [{ day_no: 3, points: 400, bonus_points: 0, status: SIGNIN_DAY_STATUS.claimed, is_today: true }] })
      }
      if (url.includes('/credit/details')) {
        return claimSent
          ? {
            status: 200,
            json: {
              details: [{
                granted_amount: '400.00',
                remaining_amount: '400.00',
                consumed_amount: '0.00',
                granted_at_ms: Date.now(),
                expire_at_ms: Date.now() + 30 * 24 * 60 * 1000,
                credit_type: 2,
              }],
              total_count: 1,
            },
          }
          : { status: 200, json: { details: [], total_count: 0 } }
      }
      return undefined
    })
    const { action } = await mount(dir)
    const claimed = await action('claim')
    expect(claimed.ok).toBe(true)
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.confirmed).toBe(true)
  })

  it('confirms a claim whose points the ledger showed later', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    // The account API is answered here, not by the real upstream.
    stubFetch()
    // A claim the upstream confirmed, whose points had not landed yet when
    // the ledger was last read. The ledger shows them now; the picture from
    // before the claim says the account had no lots then.
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({
      schemaVersion: 1,
      autoCheckin: true,
      claims: {
        [DEFAULT_ACCOUNT_ID]: {
          lastClaimDay: localDay(),
          lastClaimAtMs: Date.now(),
          lastClaimPoints: 400,
          lastClaimResult: 1,
          claimed: true,
          ledgerBefore: {},
        },
      },
    }), 'utf8')
    const { status } = await mount(dir)
    const doc = await status()
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.confirmed).toBe(true)
    // The baseline is only needed while the grant is pending.
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.ledgerBefore).toBeUndefined()
  })

  it('does not claim the day again while the ledger has not caught up', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({
      schemaVersion: 1,
      autoCheckin: true,
      claims: {
        [DEFAULT_ACCOUNT_ID]: {
          lastClaimDay: localDay(),
          lastClaimAtMs: Date.now(),
          lastClaimPoints: 400,
          lastClaimResult: 1,
          claimed: true,
        },
      },
    }), 'utf8')
    // The cycle still shows today as claimable, but the upstream took the
    // day, so no second claim is made (issue #18).
    const asked = stubFetch(url => url.includes('/signin/status')
      ? { status: 200, json: signinPanel(SIGNIN_DAY_STATUS.claimable) }
      : url.includes('/credit/details')
        ? { status: 200, json: { details: [], total_count: 0 } }
        : undefined)
    const { status } = await mount(dir)
    await status()
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(0)
  })
})

describe('a day a claim only said it had taken', () => {
  /** A state file that remembers a claim for today, as an older version wrote it. */
  async function seedRememberedClaim(dir: string, record: Record<string, unknown>): Promise<void> {
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({
      schemaVersion: 1,
      autoCheckin: true,
      claims: { [DEFAULT_ACCOUNT_ID]: record },
    }), 'utf8')
  }

  it('claims the day again when the remembered claim was never confirmed', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    // The record an older version wrote: the claim answered as if it had been
    // credited and the day was written down — but no ledger confirmed it
    // (issue #18), so the points may never have arrived.
    await seedRememberedClaim(dir, {
      lastClaimDay: localDay(),
      lastClaimAtMs: Date.now(),
      lastClaimPoints: 400,
      lastClaimResult: 1,
    })
    const asked = stubFetch(url => url.includes('/signin/status')
      ? { status: 200, json: signinPanel(SIGNIN_DAY_STATUS.claimable) }
      : undefined)
    const { status } = await mount(dir)

    await status()
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(1)
    // And the record it leaves behind is one the ledger confirmed.
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.confirmed).toBe(true)
  })

  it('does not claim again when the ledger confirmed the claim', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    await seedRememberedClaim(dir, {
      lastClaimDay: localDay(),
      lastClaimAtMs: Date.now(),
      lastClaimPoints: 400,
      lastClaimResult: 1,
      confirmed: true,
    })
    const asked = stubFetch(url => url.includes('/signin/status')
      ? { status: 200, json: signinPanel(SIGNIN_DAY_STATUS.claimable) }
      : undefined)
    const { status } = await mount(dir)

    await status()
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(0)
  })
})

describe('a claim checked against the ledger it started from', () => {
  const ledgerLot = (grantedAtMs: number, granted: number, creditType = 1) => ({
    granted_amount: `${granted}.00`,
    remaining_amount: `${granted}.00`,
    consumed_amount: '0.00',
    granted_at_ms: grantedAtMs,
    expire_at_ms: grantedAtMs + 30 * 24 * 60 * 60 * 1000,
    credit_type: creditType,
  })
  const ledgerAnswer = (lots: ReturnType<typeof ledgerLot>[]): Answer => ({
    status: 200,
    json: { details: lots, total_count: lots.length },
  })

  it('sends no claim when the ledger before it cannot be read', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    const asked = stubFetch(url => url.includes('/credit/details')
      ? { status: 500, json: {} }
      : undefined)
    const { action } = await mount(dir)

    const claimed = await action('claim')
    expect(claimed.ok).toBe(false)
    expect(claimed.outcome).toBeUndefined()
    expect(String(claimed.error)).toContain('未发送签到')
    expect(String(claimed.error)).toContain('约每半小时自动重试')
    // Without a before-picture the grant could never be told apart from an
    // older lot, so the request is not sent at all.
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(0)
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]).toBeUndefined()
  })

  it('keeps the pre-claim picture when a newly credited claim is not yet in the ledger', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    const grantedAtMs = Date.now() - 2 * 60 * 1000
    stubFetch(url => url.includes('/credit/details')
      ? ledgerAnswer([ledgerLot(grantedAtMs, 400)])
      : undefined)
    const { action } = await mount(dir)

    const claimed = await action('claim')
    expect(claimed.ok).toBe(false)
    expect(claimed.outcome).toBe('pending')
    expect(String(claimed.error)).toContain('暂未显示')
    expect(String(claimed.error)).toContain('约每半小时一次')
    const state = await readPluginState({ DSH_HOME: dir })
    const record = state.claims?.[DEFAULT_ACCOUNT_ID]
    expect(record?.claimed).toBe(true)
    expect(record?.confirmed).toBeUndefined()
    // The only lot in the ledger was there before the claim, so it is part of
    // the picture and cannot later stand in for this claim's grant.
    expect(record?.ledgerBefore).toEqual({ [`${grantedAtMs}|1`]: 400 })
  })

  it('does not confirm a pending claim from a lot already in its picture', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    const grantedAtMs = Date.now() - 2 * 60 * 1000
    const ledgerBefore = { [`${grantedAtMs}|1`]: 400 }
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({
      schemaVersion: 1,
      autoCheckin: true,
      claims: {
        [DEFAULT_ACCOUNT_ID]: {
          lastClaimDay: localDay(),
          lastClaimAtMs: Date.now(),
          lastClaimPoints: 400,
          lastClaimResult: 1,
          claimed: true,
          ledgerBefore,
        },
      },
    }), 'utf8')
    // Two minutes before the claim is inside the old whole-window check. The
    // lot is unchanged, so the later check must not turn it into a grant for
    // this claim.
    stubFetch(url => url.includes('/credit/details')
      ? ledgerAnswer([ledgerLot(grantedAtMs, 400)])
      : undefined)
    const { status } = await mount(dir)

    await status()
    const state = await readPluginState({ DSH_HOME: dir })
    const record = state.claims?.[DEFAULT_ACCOUNT_ID]
    expect(record?.claimed).toBe(true)
    expect(record?.confirmed).toBeUndefined()
    expect(record?.ledgerBefore).toEqual(ledgerBefore)
  })

  it('still accepts the day’s existing grant when the answer is already claimed', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    const grantedAtMs = Date.now() - 2 * 60 * 1000
    const asked = stubFetch(url => {
      if (url.includes('/signin/claim')) {
        return {
          status: 200,
          json: {
            data: {
              claim_id: 'claim_existing',
              claim_result: 2,
              day_no: 3,
              points: 0,
              expire_at_ms: Date.now() + 60 * 60 * 1000,
            },
            base_resp: { status_code: 0, status_msg: 'ok' },
          },
        }
      }
      return url.includes('/credit/details')
        ? ledgerAnswer([ledgerLot(grantedAtMs, 400)])
        : undefined
    })
    const { action } = await mount(dir)

    const claimed = await action('claim')
    expect(claimed.ok).toBe(true)
    expect(claimed.outcome).toBe('already')
    // This answer points at the grant an earlier claim produced. Its lot was
    // already there before this request, which is expected and confirms it.
    const state = await readPluginState({ DSH_HOME: dir })
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.confirmed).toBe(true)
    expect(state.claims?.[DEFAULT_ACCOUNT_ID]?.ledgerBefore).toBeUndefined()
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(1)
  })

  it('takes a fresh picture for a legacy pending claim, then confirms only a new arrival', async () => {
    const dir = await freshDir()
    await writePrimary(dir)
    const oldGrantedAtMs = Date.now() - 2 * 60 * 1000
    let lots = [ledgerLot(oldGrantedAtMs, 400)]
    const asked = stubFetch(url => url.includes('/credit/details')
      ? ledgerAnswer(lots)
      : undefined)
    // An older version remembered that the upstream took the day, but kept no
    // picture of the ledger. It must neither confirm from old lots nor send a
    // second claim for the day.
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({
      schemaVersion: 1,
      autoCheckin: true,
      claims: {
        [DEFAULT_ACCOUNT_ID]: {
          lastClaimDay: localDay(),
          lastClaimAtMs: Date.now(),
          lastClaimPoints: 400,
          lastClaimResult: 1,
          claimed: true,
        },
      },
    }), 'utf8')
    const first = await mount(dir)

    const firstStatus = await first.status()
    let state = await readPluginState({ DSH_HOME: dir })
    let record = state.claims?.[DEFAULT_ACCOUNT_ID]
    expect(record?.claimed).toBe(true)
    expect(record?.confirmed).toBeUndefined()
    expect(record?.ledgerBefore).toEqual({ [`${oldGrantedAtMs}|1`]: 400 })
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(0)
    // Still waiting for a grant, for a day the upstream already took: the
    // page says so and says when it will look again.
    expect(firstStatus.signin?.error).toContain('约每半小时一次')

    // A later read brings a grant that was not in that fresh picture.
    const newGrantedAtMs = Date.now()
    lots = [...lots, ledgerLot(newGrantedAtMs, 400, 2)]
    const second = await mount(dir)

    const secondStatus = await second.status()
    state = await readPluginState({ DSH_HOME: dir })
    record = state.claims?.[DEFAULT_ACCOUNT_ID]
    expect(record?.confirmed).toBe(true)
    expect(record?.ledgerBefore).toBeUndefined()
    expect(secondStatus.signin?.error).toBeUndefined()
    expect(asked.filter(call => call.url.includes('/signin/claim'))).toHaveLength(0)
  })
})

describe('the stored picture of the ledger before a claim', () => {
  async function storedPicture(ledgerBefore: unknown): Promise<unknown> {
    const dir = await freshDir()
    await writeFile(join(dir, PLUGIN_STATE_FILENAME), JSON.stringify({
      schemaVersion: 1,
      autoCheckin: true,
      claims: {
        [DEFAULT_ACCOUNT_ID]: {
          lastClaimDay: localDay(),
          lastClaimAtMs: Date.now(),
          lastClaimPoints: 400,
          lastClaimResult: 1,
          claimed: true,
          ledgerBefore,
        },
      },
    }), 'utf8')
    const state = await readPluginState({ DSH_HOME: dir })
    return state.claims?.[DEFAULT_ACCOUNT_ID]?.ledgerBefore
  }

  it('keeps an empty picture and valid lot amounts, including zero', async () => {
    expect(await storedPicture({})).toEqual({})
    const valid = { '1750000000000|1': 400, '1750000000001|2': 0 }
    expect(await storedPicture(valid)).toEqual(valid)
  })

  it('drops a partly malformed picture whole rather than trusting its good entries', async () => {
    const malformed: unknown[] = [
      null,
      [],
      { '1750000000000|1': 400, 'bad': -1 },
      { '1750000000000|1': 400, 'bad': '400' },
      { '1750000000000|1': 400, 'bad': null },
      { '': 400 },
    ]
    for (const picture of malformed) {
      expect(await storedPicture(picture), JSON.stringify(picture)).toBeUndefined()
    }
  })
})
