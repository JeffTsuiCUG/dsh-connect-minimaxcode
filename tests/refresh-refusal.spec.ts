/**
 * What a refused renewal means.
 *
 * The authorization server answers a spent refresh token with `400`, and it
 * also answers a busy one with `400`. Only the error code tells the two
 * apart: `invalid_grant` says the refresh token itself is spent, and every
 * other code names a condition that can pass.
 *
 * The difference is the difference between signing the person out and waiting.
 * A credential thrown away over a bad minute upstream is a credential that
 * worked, and these cases pin that a refusal that may pass keeps it.
 */

import { mkdtemp, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import { REFRESH_REFUSED_MARKER, classifyRefreshRefusal, refreshPluginCredential } from '../src/login.ts'
import { MINIMAX_STATUS_PATH } from '../src/status-route.ts'
import type { PluginCredential } from '../src/credentials.ts'

const CREDENTIAL_FILENAME = '.minimaxcode-auth.json'

const plugin = { name, inject, apply }

function credential(): PluginCredential {
  return {
    schemaVersion: 1,
    clientId: 'mcode-public',
    scopes: ['agent.default'],
    audience: 'agent-backend',
    accessToken: 'mmoat_old',
    refreshToken: 'mmort_old',
    expiresAtMs: Date.now() - 60 * 1000,
    obtainedAtMs: Date.now() - 60 * 60 * 1000,
  }
}

describe('reading a renewal refusal', () => {
  it('reads a spent refresh token as final', () => {
    const refusal = classifyRefreshRefusal({ error: 'invalid_grant' }, 400)
    expect(refusal.permanent).toBe(true)
    expect(refusal.code).toBe('invalid_grant')
  })

  it('reads a busy server as something that may pass', () => {
    expect(classifyRefreshRefusal({ error: 'temporarily_unavailable' }, 400).permanent).toBe(false)
    expect(classifyRefreshRefusal({ error: 'server_error' }, 503).permanent).toBe(false)
  })

  it('reads a refusal that named no reason as final', () => {
    // Nothing in the answer says the condition will pass, and the upstream
    // asked for something the plugin cannot do again.
    expect(classifyRefreshRefusal(undefined, 400).permanent).toBe(true)
    expect(classifyRefreshRefusal({}, 401).permanent).toBe(true)
  })

  it('reads a server error with no body as something that may pass', () => {
    expect(classifyRefreshRefusal(undefined, 503).permanent).toBe(false)
  })

  it('keeps the description the server sent', () => {
    const refusal = classifyRefreshRefusal({ error: 'invalid_grant', error_description: 'expired' }, 400)
    expect(refusal.description).toBe('expired')
  })
})

describe('the renewal itself', () => {
  it('says a spent refresh token is final', async () => {
    const message = await renewalMessage({ status: 400, json: { error: 'invalid_grant' } })
    expect(message).toContain(REFRESH_REFUSED_MARKER)
  })

  it('says a refusal that may pass is not final', async () => {
    const message = await renewalMessage({ status: 400, json: { error: 'temporarily_unavailable' } })
    expect(message).not.toContain(REFRESH_REFUSED_MARKER)
    expect(message).toContain('temporarily_unavailable')
  })
})

/** Renew a credential against a stubbed server, and report what it said. */
async function renewalMessage(answer: { status: number; json: unknown }): Promise<string> {
  vi.stubGlobal('fetch', async () => ({
    ok: answer.status >= 200 && answer.status < 300,
    status: answer.status,
    json: async () => answer.json,
    text: async () => JSON.stringify(answer.json),
  }))
  try {
    await refreshPluginCredential(credential(), 'cn')
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error('the renewal was supposed to fail')
}

describe('what the plugin does with the refusal', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mmx-refusal-'))
    process.env.DSH_HOME = dir
    process.env.MINIMAX_DATA_DIR = dir
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps a credential when the refusal may pass', async () => {
    await writeCredential()
    stubFetch((url) => {
      // The server is busy. It says so, and the status alone would not have
      // told the two apart.
      if (url.includes('/oauth2/token')) return { status: 400, json: { error: 'temporarily_unavailable' } }
      if (url.includes('/mavis/api/v1/models')) return { status: 200, json: { version: '1.0', providers: [] } }
      return { status: 200, json: { op_credit_summary: { total_remaining_amount: '10' } } }
    })
    const handler = await mountStatusRoute()
    await callStatus(handler)

    // A bad minute upstream must not sign the person out.
    expect(existsSync(join(dir, CREDENTIAL_FILENAME))).toBe(true)
  })

  it('drops a credential whose refresh token is spent', async () => {
    await writeCredential()
    stubFetch((url) => {
      if (url.includes('/oauth2/token')) return { status: 400, json: { error: 'invalid_grant' } }
      if (url.includes('/mavis/api/v1/models')) return { status: 200, json: { version: '1.0', providers: [] } }
      return { status: 401, json: { code: 401 } }
    })
    const handler = await mountStatusRoute()
    const { body } = await callStatus(handler)

    expect(existsSync(join(dir, CREDENTIAL_FILENAME))).toBe(false)
    expect(body.state).toBe('signed-out')
  })
})

async function writeCredential(): Promise<void> {
  await writeFile(
    join(process.env.DSH_HOME ?? '', CREDENTIAL_FILENAME),
    JSON.stringify({
      schemaVersion: 1,
      clientId: 'mcode-public',
      scopes: ['agent.default'],
      audience: 'agent-backend',
      accessToken: 'mmoat_old',
      refreshToken: 'mmort_old',
      // Inside the refresh margin, so a renewal is attempted.
      expiresAtMs: Date.now() + 30 * 1000,
      obtainedAtMs: Date.now() - 60 * 60 * 1000,
    }),
    'utf8',
  )
}

function stubFetch(routes: (url: string) => { status: number; json: unknown }): void {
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

async function mountStatusRoute(): Promise<(req: unknown, res: unknown) => unknown> {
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
  const handler = handlers.get(MINIMAX_STATUS_PATH)
  expect(handler, 'the status route was not registered').toBeTypeOf('function')
  return handler!
}

async function callStatus(handler: (req: unknown, res: unknown) => unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  let body = ''
  await handler({ headers: { host: '127.0.0.1:19387' } }, {
    writeHead: (status: number) => { status = status },
    end: (text: string) => { body = text },
  } as never)
  return { status: 200, body: JSON.parse(body) as Record<string, unknown> }
}
