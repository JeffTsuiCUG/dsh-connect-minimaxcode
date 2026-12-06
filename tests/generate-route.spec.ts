/**
 * The generation route, driven through a real HTTP server.
 *
 * Two things are pinned here that a hand-rolled response object cannot see.
 *
 * The first is that **a failure still answers**. The route computes a result
 * that can throw, and a `catch` that writes its own status. If the head is
 * written before the work is awaited, the `catch` writes a second head, Node
 * raises `ERR_HTTP_HEADERS_SENT`, the exception escapes the handler and the
 * connection is destroyed — the caller gets an empty reply instead of the
 * reason. That is invisible to a fake `res`, which happily accepts the second
 * `writeHead`, so this file uses a real `ServerResponse`.
 *
 * The second is that the route is loopback-only and that its refusals carry
 * the kind and the charge, because the panel's wording depends on both.
 *
 * Every case runs unauthenticated: that is a real refusal path (the plan key
 * cannot be resolved), and it costs no allowance. The cases that would spend
 * something are covered by `tests/generation.spec.ts` against the functions
 * themselves.
 */

import { createServer, request as httpRequest, type Server } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import { MINIMAX_GENERATE_PATH } from '../src/status-route.ts'

const plugin = { name, inject, apply }

interface Answer {
  status: number
  text: string
}

/**
 * Ask the route a question over a real socket.
 *
 * The plugin is stubbed off the network by never being signed in, so the
 * global `fetch` is left alone here — this suite drives the route itself.
 */
function send(port: number, path: string, body?: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const payload = body ?? ''
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined
          ? undefined
          : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
      },
      response => {
        const chunks: Buffer[] = []
        response.on('data', chunk => chunks.push(chunk as Buffer))
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') })
        })
      },
    )
    // A destroyed connection is exactly the symptom this suite exists to
    // catch, so it is reported as an answer rather than thrown: the assertion
    // then says what came back instead of failing inside a socket callback.
    request.on('error', error => resolve({ status: 0, text: `socket error: ${error.message}` }))
    request.end(payload)
  })
}

/** Mount the plugin and return the generation route's handler. */
async function mountGenerateRoute() {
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
  const handler = handlers.get(MINIMAX_GENERATE_PATH)
  expect(handler).toBeTypeOf('function')
  return handler!
}

describe('the generation route', () => {
  let server: Server | undefined
  let port = 0
  let dataDir = ''
  const originalDataDir = process.env.MINIMAX_DATA_DIR
  const originalHome = process.env.DSH_HOME

  beforeAll(async () => {
    // A directory with no credential: every case below is a refusal, which is
    // the path that used to answer nothing at all.
    dataDir = await mkdtemp(join(tmpdir(), 'mmx-generate-route-'))
    process.env.MINIMAX_DATA_DIR = dataDir
    process.env.DSH_HOME = dataDir
    const handler = await mountGenerateRoute()
    server = createServer((req, res) => void handler(req, res))
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    port = typeof address === 'object' && address !== null ? address.port : 0
    expect(port).toBeGreaterThan(0)
  })

  afterAll(async () => {
    await new Promise<void>(resolve => {
      if (server === undefined) { resolve(); return }
      server.close(() => resolve())
    })
    if (originalDataDir === undefined) delete process.env.MINIMAX_DATA_DIR
    else process.env.MINIMAX_DATA_DIR = originalDataDir
    if (originalHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = originalHome
    await rm(dataDir, { recursive: true, force: true })
  })

  it('answers a poll that fails, instead of destroying the connection', async () => {
    const answer = await send(port, `${MINIMAX_GENERATE_PATH}?taskId=${'0'.repeat(64)}`)
    // The whole point: something came back. Before the fix this was
    // `status: 0` with an empty body, because the second `writeHead` threw.
    expect(answer.text).not.toBe('')
    expect(answer.status).toBe(400)
    const body = JSON.parse(answer.text) as Record<string, unknown>
    expect(body.ok).toBe(false)
    expect(typeof body.error).toBe('string')
    // The panel's wording branches on these, so a refusal has to carry them.
    expect(body.kind).toBe('credentials')
    expect(body.charged).toBe(false)
    expect(body.cooldownMs).toBe(0)
  })

  it('answers a start that fails, instead of destroying the connection', async () => {
    const answer = await send(port, MINIMAX_GENERATE_PATH, JSON.stringify({ kind: 'image', prompt: 'a cat' }))
    expect(answer.text).not.toBe('')
    expect(answer.status).toBe(400)
    const body = JSON.parse(answer.text) as Record<string, unknown>
    expect(body.ok).toBe(false)
    expect(body.kind).toBe('credentials')
    expect(body.charged).toBe(false)
  })

  it('answers a request with no prompt locally, without reaching the upstream', async () => {
    const answer = await send(port, MINIMAX_GENERATE_PATH, JSON.stringify({ kind: 'image', prompt: '' }))
    expect(answer.status).toBe(200)
    const body = JSON.parse(answer.text) as Record<string, unknown>
    expect(body.ok).toBe(false)
    // Nothing was sent, so nothing could have been charged.
    expect(body.kind).toBe('local')
    expect(body.charged).toBe(false)
    expect(body.cooldownMs).toBe(0)
  })

  it('answers a poll with no task id rather than half a request', async () => {
    const answer = await send(port, MINIMAX_GENERATE_PATH)
    expect(answer.status).toBe(400)
    const body = JSON.parse(answer.text) as Record<string, unknown>
    expect(body.ok).toBe(false)
    expect(body.error).toContain('taskId')
  })
})
