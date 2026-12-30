/**
 * Regression tests for rotating OAuth credentials shared by more than one
 * plugin instance (for example the desktop app and `dsh web`).
 *
 * Every token, server and directory here is synthetic. The file-system fault
 * is injected only into the synthetic credential's destination path.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'

const fsFault = vi.hoisted(() => ({ failRenameTo: null as string | null }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (source: Parameters<typeof actual.rename>[0], destination: Parameters<typeof actual.rename>[1]) => {
      if (fsFault.failRenameTo !== null && String(destination) === fsFault.failRenameTo) {
        const error = new Error('EPERM: injected rename failure on the synthetic credential file') as NodeJS.ErrnoException
        error.code = 'EPERM'
        throw error
      }
      return await actual.rename(source, destination)
    },
  }
})

import { apply, inject, name } from '../src/index.ts'
import {
  deletePluginCredential,
  PLUGIN_CREDENTIAL_FILENAME,
  pluginCredentialPath,
  readPluginCredential,
  withRefreshLock,
  writePluginCredential,
  type PluginCredential,
} from '../src/credentials.ts'
import { refreshPluginCredential } from '../src/login.ts'
import { MINIMAX_STATUS_PATH } from '../src/status-route.ts'
import { SIGNIN_DAY_STATUS } from '../src/signin.ts'

type Handler = (req: unknown, res: unknown) => unknown
interface Answer { status: number; json: unknown }
type FetchOverride = (url: string, init: RequestInit | undefined, token: string | undefined) => Promise<Answer | undefined> | Answer | undefined
type Status = Record<string, any>

const plugin = { name, inject, apply }
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

function credential(accessToken: string, refreshToken: string, expiresAtMs: number): PluginCredential {
  return {
    schemaVersion: 1,
    clientId: 'mcode-public',
    scopes: ['agent.default'],
    audience: 'agent-backend',
    accessToken,
    refreshToken,
    expiresAtMs,
    obtainedAtMs: Date.now() - 60 * 60 * 1000,
  }
}

async function freshDir(): Promise<string> {
  return await mkdtemp(join(tmpdir(), 'mmx-credential-race-'))
}

function useDir(dir: string): void {
  process.env.DSH_HOME = dir
  // Keep the desktop app's real sign-in out of the test. The primary account
  // here is the plugin's own synthetic credential file.
  process.env.MINIMAX_DATA_DIR = join(dir, 'empty-app-data')
}

/** Mount an independent plugin instance and return its status-route reader. */
async function mount(): Promise<() => Promise<Status>> {
  const handlers = new Map<string, Handler>()
  const ctx = new Context()
  ctx.reflect.provide('llm', { registerAdapter: () => vi.fn() } as never)
  ctx.reflect.provide('webServer', {
    register: ({ path, handler }: { path: string; handler: Handler }) => {
      handlers.set(path, handler)
      return () => handlers.delete(path)
    },
  } as never)
  await ctx.plugin(plugin, undefined)
  return async () => {
    const handler = handlers.get(MINIMAX_STATUS_PATH)
    if (handler === undefined) throw new Error('status route missing')
    let status = 0
    let body = ''
    await handler({ headers: { host: '127.0.0.1:19387' } }, {
      writeHead: (code: number) => { status = code },
      end: (chunk: string) => { body = chunk },
    })
    if (status !== 200) throw new Error(`status route returned ${status}: ${body}`)
    return JSON.parse(body) as Status
  }
}

function tokenOf(init: RequestInit | undefined): string | undefined {
  const value = (init?.headers as Record<string, string> | undefined)?.authorization
  return typeof value === 'string' ? value.replace(/^Bearer\s+/i, '') : undefined
}

function accountAnswer(url: string): Answer {
  if (url.includes('/signin/status')) {
    return {
      status: 200,
      json: {
        data: { days: [{ day_no: 3, points: 400, status: SIGNIN_DAY_STATUS.claimed, is_today: true }] },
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
  if (url.includes('/credit/details')) return { status: 200, json: { details: [] } }
  if (url.includes('/reset_card/list')) return { status: 200, json: { cards: [], total: 0 } }
  if (url.includes('/token_plan/usage_summary')) return { status: 200, json: {} }
  return { status: 200, json: {} }
}

/** Stub fetch with a synthetic account API and an optional token-endpoint override. */
function installFetch(override?: FetchOverride): Array<{ url: string; token?: string; body?: string }> {
  const calls: Array<{ url: string; token?: string; body?: string }> = []
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input)
    const token = tokenOf(init)
    calls.push({
      url,
      ...(token === undefined ? {} : { token }),
      ...(init?.body === undefined ? {} : { body: String(init.body) }),
    })
    const answer = (await override?.(url, init, token)) ?? accountAnswer(url)
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => answer.json,
      text: async () => JSON.stringify(answer.json),
    }
  })
  return calls
}

async function waitFor(predicate: () => boolean | Promise<boolean>, label: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await sleep(10)
  }
  throw new Error(`timed out waiting for ${label}`)
}

/**
 * Wait until no renewal is running any more.
 *
 * The renewal lock is a live lock: a renewal that is still running keeps the
 * file on disk. A plugin instance renews in the background at startup, so the
 * lock can still be there right after both status calls answered — the answer
 * was read from the credential the other instance had already renewed, which
 * is why the status call never waited for that background renewal.
 *
 * What has to hold is that the lock is released again, not that it is absent
 * at one arbitrary instant. The assertions below still fail when a renewal
 * really leaves something behind.
 */
async function waitForRenewalToSettle(dir: string, authFile: string): Promise<void> {
  const leftovers = async () =>
    (await readdir(dir)).filter(entry => entry.startsWith(`${PLUGIN_CREDENTIAL_FILENAME}.tmp`))
  await waitFor(
    async () => !existsSync(`${authFile}.lock`) && (await leftovers()).length === 0,
    'the renewal to settle',
  )
}

const originalHome = process.env.DSH_HOME
const originalDataDir = process.env.MINIMAX_DATA_DIR
afterEach(async () => {
  await sleep(40)
  fsFault.failRenameTo = null
  vi.unstubAllGlobals()
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  if (originalDataDir === undefined) delete process.env.MINIMAX_DATA_DIR
  else process.env.MINIMAX_DATA_DIR = originalDataDir
})

describe('credential refresh shared across plugin instances', () => {
  it('renews an expired credential once when two instances ask at the same time', async () => {
    const dir = await freshDir()
    useDir(dir)
    const authFile = pluginCredentialPath({ DSH_HOME: dir })
    await writePluginCredential(credential('mmoat_T0', 'mmort_R0', Date.now() - 60_000), { DSH_HOME: dir })
    const refreshAttempts: string[] = []
    installFetch(async (url, init) => {
      if (!url.includes('/oauth2/token')) return undefined
      const refreshToken = new URLSearchParams(String(init?.body)).get('refresh_token') ?? ''
      refreshAttempts.push(refreshToken)
      // Keep the first renewal in flight long enough for the second instance
      // to reach the same account. Without serialization both send R0.
      await sleep(80)
      if (refreshToken === 'mmort_R0' && refreshAttempts.length === 1) {
        return { status: 200, json: { access_token: 'mmoat_A1', refresh_token: 'mmort_R1', expires_in: 3600 } }
      }
      return { status: 400, json: { error: 'invalid_grant' } }
    })
    const status1 = await mount()
    const status2 = await mount()
    const [doc1, doc2] = await Promise.all([status1(), status2()])
    const official = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    expect(refreshAttempts).toEqual(['mmort_R0'])
    expect(doc1.state).toBe('signed-in')
    expect(doc2.state).toBe('signed-in')
    expect(official.accessToken).toBe('mmoat_A1')
    expect(official.refreshToken).toBe('mmort_R1')
    await waitForRenewalToSettle(dir, authFile)
    expect(existsSync(`${authFile}.lock`)).toBe(false)
    const leftovers = (await readdir(dir)).filter(entry => entry.startsWith(`${PLUGIN_CREDENTIAL_FILENAME}.tmp`))
    expect(leftovers).toEqual([])
  })

  it('keeps a renewed grant when an account request sent with the old token returns 401 late', async () => {
    const dir = await freshDir()
    useDir(dir)
    const authFile = pluginCredentialPath({ DSH_HOME: dir })
    // Just outside the two-minute refresh window when instance 1 reads it.
    const expiresAtMs = Date.now() + 120_600
    await writePluginCredential(credential('mmoat_T0', 'mmort_R0', expiresAtMs), { DSH_HOME: dir })
    let staleRequestHeld = false
    let releaseStaleRequest!: () => void
    const staleGate = new Promise<void>(resolve => { releaseStaleRequest = resolve })
    let refreshCalls = 0
    const calls = installFetch(async (url, init, token) => {
      if (url.includes('/oauth2/token')) {
        refreshCalls += 1
        const refreshToken = new URLSearchParams(String(init?.body)).get('refresh_token')
        if (refreshToken !== 'mmort_R0') return { status: 400, json: { error: 'unexpected refresh token' } }
        return { status: 200, json: { access_token: 'mmoat_A1', refresh_token: 'mmort_R1', expires_in: 3600 } }
      }
      if (url.includes('get_membership_info') && token === 'mmoat_T0') {
        staleRequestHeld = true
        await staleGate
        return { status: 401, json: { code: 401, message: 'auth failed' } }
      }
      return undefined
    })
    const status1 = await mount()
    const status2 = await mount()
    const pendingOldStatus = status1()
    await waitFor(() => staleRequestHeld, 'instance 1 to issue an account request with T0')
    const waitMs = expiresAtMs - 120_000 - Date.now() + 35
    if (waitMs > 0) await sleep(waitMs)
    const doc2 = await status2()
    const onDiskBeforeLate401 = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    expect(refreshCalls).toBe(1)
    expect(doc2.state).toBe('signed-in')
    expect(onDiskBeforeLate401.accessToken).toBe('mmoat_A1')
    expect(onDiskBeforeLate401.refreshToken).toBe('mmort_R1')
    releaseStaleRequest()
    const doc1 = await pendingOldStatus
    const official = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    expect(doc1.state).toBe('signed-in')
    expect(official.accessToken).toBe('mmoat_A1')
    expect(official.refreshToken).toBe('mmort_R1')
    expect(calls.some(call => call.url.includes('get_membership_info') && call.token === 'mmoat_T0')).toBe(true)
    expect(calls.some(call => call.token === 'mmoat_A1')).toBe(true)
  })

  it('keeps a newer grant when an old refresh request is refused after the new one landed', async () => {
    const dir = await freshDir()
    useDir(dir)
    const authFile = pluginCredentialPath({ DSH_HOME: dir })
    await writePluginCredential(credential('mmoat_T0', 'mmort_R0', Date.now() - 60_000), { DSH_HOME: dir })
    let refreshAttempts = 0
    installFetch(async (url, init) => {
      if (!url.includes('/oauth2/token')) return undefined
      refreshAttempts += 1
      const refreshToken = new URLSearchParams(String(init?.body)).get('refresh_token')
      if (refreshToken === 'mmort_R0' && refreshAttempts === 1) {
        // Simulate a new device sign-in completing while the old renewal is
        // still waiting for its refusal. The new grant is already on disk.
        await writePluginCredential(credential('mmoat_A1', 'mmort_R1', Date.now() + 3_600_000), { DSH_HOME: dir })
        return { status: 400, json: { error: 'invalid_grant' } }
      }
      return { status: 400, json: { error: 'invalid_grant' } }
    })
    const status = await mount()
    const doc = await status()
    const official = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    expect(refreshAttempts).toBe(1)
    expect(doc.state).toBe('signed-in')
    expect(official.accessToken).toBe('mmoat_A1')
    expect(official.refreshToken).toBe('mmort_R1')
    await waitForRenewalToSettle(dir, authFile)
    expect(existsSync(`${authFile}.lock`)).toBe(false)
  })

  it('keeps a rotated grant stranded by a failed rename usable and finishes the replacement later', async () => {
    const dir = await freshDir()
    useDir(dir)
    const authFile = pluginCredentialPath({ DSH_HOME: dir })
    await writePluginCredential(credential('mmoat_T0', 'mmort_R0', Date.now() - 60_000), { DSH_HOME: dir })
    fsFault.failRenameTo = authFile
    const refreshAttempts: string[] = []
    installFetch((url, init) => {
      if (!url.includes('/oauth2/token')) return undefined
      const refreshToken = new URLSearchParams(String(init?.body)).get('refresh_token') ?? ''
      refreshAttempts.push(refreshToken)
      if (refreshToken === 'mmort_R0' && refreshAttempts.length === 1) {
        return { status: 200, json: { access_token: 'mmoat_A1', refresh_token: 'mmort_R1', expires_in: 3600 } }
      }
      return { status: 400, json: { error: 'invalid_grant' } }
    })
    const status = await mount()
    const doc = await status()
    const names = await readdir(dir)
    const temporary = names.filter(entry => entry.startsWith(`${PLUGIN_CREDENTIAL_FILENAME}.tmp-`))
    expect(refreshAttempts).toEqual(['mmort_R0'])
    expect(doc.state).toBe('signed-in')
    expect(temporary).toHaveLength(1)
    const temporaryPath = join(dir, temporary[0]!)
    const oldOfficial = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    const pending = JSON.parse(await readFile(temporaryPath, 'utf8')) as PluginCredential
    expect(oldOfficial.accessToken).toBe('mmoat_T0')
    expect(pending.accessToken).toBe('mmoat_A1')
    expect(pending.refreshToken).toBe('mmort_R1')
    // Once the destination can be replaced again, the next read adopts the
    // rotated pair and completes the interrupted rename without refreshing.
    fsFault.failRenameTo = null
    const recovered = await readPluginCredential({ DSH_HOME: dir })
    const official = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    expect(recovered?.accessToken).toBe('mmoat_A1')
    expect(official.accessToken).toBe('mmoat_A1')
    expect(official.refreshToken).toBe('mmort_R1')
    expect(existsSync(temporaryPath)).toBe(false)
    expect(refreshAttempts).toEqual(['mmort_R0'])
  })

  it('does not renew a snapshot whose account was removed while it waited for the lock', async () => {
    const dir = await freshDir()
    const lockPath = join(dir, 'removed-account.lock')
    const fetchMock = vi.fn<typeof fetch>()
    const writeNext = vi.fn<(next: PluginCredential) => Promise<void>>()
    await expect(refreshPluginCredential(
      credential('mmoat_T0', 'mmort_R0', Date.now() - 60_000),
      'cn',
      fetchMock,
      Date.now(),
      { readCurrent: async () => undefined, writeNext, lockPath },
    )).rejects.toThrow('已取消续期')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(writeNext).not.toHaveBeenCalled()
    expect(existsSync(lockPath)).toBe(false)
  })

  it('rechecks the stored token under the lock before a late 401 revokes a newer grant', async () => {
    const dir = await freshDir()
    useDir(dir)
    const authFile = pluginCredentialPath({ DSH_HOME: dir })
    const lockPath = `${authFile}.lock`
    await writePluginCredential(credential('mmoat_T0', 'mmort_R0', Date.now() + 3_600_000), { DSH_HOME: dir })
    let oldRequestSeen = false
    installFetch((url, _init, token) => {
      if (url.includes('get_membership_info') && token === 'mmoat_T0') {
        oldRequestSeen = true
        return { status: 401, json: { code: 401, message: 'auth failed' } }
      }
      return undefined
    })
    const status = await mount()
    let releaseBlocker!: () => void
    const blockerGate = new Promise<void>(resolve => { releaseBlocker = resolve })
    let blockerEntered!: () => void
    const blockerHeld = new Promise<void>(resolve => { blockerEntered = resolve })
    // Stand in for another process that is finishing a renewal while this
    // instance is about to act on the old token's 401.
    const blocker = withRefreshLock(lockPath, async () => {
      blockerEntered()
      await blockerGate
    })
    await blockerHeld
    const pendingStatus = status()
    await waitFor(() => oldRequestSeen, 'the account endpoint to refuse T0')
    await sleep(80)
    await writePluginCredential(credential('mmoat_A1', 'mmort_R1', Date.now() + 3_600_000), { DSH_HOME: dir })
    releaseBlocker()
    await blocker
    const doc = await pendingStatus
    const official = JSON.parse(await readFile(authFile, 'utf8')) as PluginCredential
    expect(doc.state).toBe('signed-in')
    expect(official.accessToken).toBe('mmoat_A1')
    expect(official.refreshToken).toBe('mmort_R1')
    await waitForRenewalToSettle(dir, authFile)
    expect(existsSync(lockPath)).toBe(false)
  })
})

describe('sign-out', () => {
  it('removes a rotated grant stranded in a temporary file along with the official credential', async () => {
    const dir = await freshDir()
    useDir(dir)
    const authFile = pluginCredentialPath({ DSH_HOME: dir })
    await writePluginCredential(credential('mmoat_T0', 'mmort_R0', Date.now() - 60_000), { DSH_HOME: dir })
    const stranded = `${authFile}.tmp-2147483647-1-abandoned`
    await writeFile(stranded, JSON.stringify(credential('mmoat_A1', 'mmort_R1', Date.now() + 3_600_000)), 'utf8')
    await deletePluginCredential({ DSH_HOME: dir })
    expect(existsSync(authFile)).toBe(false)
    expect(existsSync(stranded)).toBe(false)
  })
})

describe('refresh lock file', () => {
  it('reclaims a lock left by a dead process and removes its own lock afterwards', async () => {
    const dir = await freshDir()
    const lockPath = join(dir, 'synthetic.lock')
    await writeFile(lockPath, '2147483647:abandoned', 'utf8')
    const old = new Date(Date.now() - 60_000)
    await utimes(lockPath, old, old)
    let ownerInside = ''
    const value = await withRefreshLock(lockPath, async () => {
      ownerInside = await readFile(lockPath, 'utf8')
      return 'finished'
    })
    expect(value).toBe('finished')
    expect(ownerInside.startsWith(`${process.pid}:`)).toBe(true)
    expect(existsSync(lockPath)).toBe(false)
  })

  it('does not remove a lock whose owner changed while the holder was running', async () => {
    const dir = await freshDir()
    const lockPath = join(dir, 'synthetic.lock')
    await withRefreshLock(lockPath, async () => {
      // Stand in for a successor that took over after a long pause. The
      // releasing call must leave that successor's lock alone.
      await writeFile(lockPath, '2147483647:successor', 'utf8')
    })
    expect(await readFile(lockPath, 'utf8')).toBe('2147483647:successor')
  })
})
