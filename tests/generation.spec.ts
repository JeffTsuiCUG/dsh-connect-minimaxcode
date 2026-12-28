/**
 * The H3 generation tools, as the managed code gateway serves them.
 *
 * Since the desktop app 3.1.30 the generation calls carry the same OAuth
 * bearer the account reads use, and go to `<code gateway>/mavis/api/v1/mcp/
 * <tool>`. The old chain (credit endpoint → `sk-cp-` key → open platform
 * endpoints) is gone: `token_plan_credit` no longer carries a key.
 *
 * These cases pin the request shape, the credential, and the way both shapes
 * of refusal — HTTP errors and HTTP 200 bodies with a non-zero `code` while
 * `base_resp.status_code` still says `0` — are turned into readable errors.
 * Nothing here reaches the network: every fetch is a stub.
 */

import { describe, expect, it } from 'vitest'
import {
  GenerationError,
  IMAGE_ASPECT_RATIOS,
  IMAGE_AREAS,
  IMAGE_MODELS,
  MINIMAX_API_HOSTS,
  VIDEO_DURATIONS,
  VIDEO_MODEL,
  VIDEO_MODELS,
  VIDEO_RATIOS,
  VIDEO_RESOLUTIONS,
  downloadImage,
  generateImages,
  queryVideoTask,
  startVideoTask,
  videoModelOptions,
  videoRatiosFor,
} from '../src/generation.ts'

/** A request the stub saw. */
interface Seen {
  url: string
  method: string
  authorization: string
  userAgent: string
  body: unknown
  headers: Record<string, string>
}

/** A fetch stub that answers per path and records what it was asked. */
function stubFetch(
  responses: Record<string, { status?: number; body: unknown; contentType?: string }>,
  seen: Seen[] = [],
): typeof fetch {
  return (async (url: string | URL, init?: RequestInit) => {
    const target = String(url)
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
    const headers = (init?.headers ?? {}) as Record<string, string>
    seen.push({
      url: target,
      method: init?.method ?? 'GET',
      authorization: String(headers.authorization ?? ''),
      userAgent: String(headers['user-agent'] ?? ''),
      body,
      headers,
    })
    const path = new URL(target).pathname
    const answer = responses[path] ?? responses[target] ?? { status: 404, body: { error: { message: 'not found' } } }
    const status = answer.status ?? 200
    const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => answer.body,
      text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer,
      headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? answer.contentType ?? 'application/json' : null },
    }
  }) as unknown as typeof fetch
}

const TOKEN = 'mmoat-example'
const SYNTH = '/mavis/api/v1/mcp/image_synthesize'
const SUBMIT = '/mavis/api/v1/mcp/submit_video_generation'
const QUERY = '/mavis/api/v1/mcp/query_video_generation'

describe('the generation option lists', () => {
  it('names the models the gateway serves', () => {
    expect(IMAGE_MODELS).toContain('MiniMax-H3-Image')
    expect(IMAGE_AREAS).toEqual(['1K', '2K', '4K'])
    expect(IMAGE_ASPECT_RATIOS).toContain('auto')
    expect(VIDEO_MODELS).toEqual(['MiniMax-H3', 'MiniMax-H3-Max', 'MiniMax-Hailuo-2.3'])
    expect(VIDEO_RESOLUTIONS).toContain('2K')
    expect(VIDEO_RATIOS).toContain('16:9')
    expect(VIDEO_DURATIONS).toContain(5)
  })

  it('defaults the video model to the recommended H3', () => {
    expect(VIDEO_MODEL).toBe('MiniMax-H3')
  })

  it('gives each video model only the choices its contract states', () => {
    // The desktop app 3.1.30 contract: H3 768P/2K 4–15s; H3-Max 480P/768P
    // 5–15s; Hailuo-2.3 768P/1080P 6/10s.
    expect(videoModelOptions('MiniMax-H3').durations).toContain(4)
    expect(videoModelOptions('MiniMax-H3').resolutions).toEqual(['768P', '2K'])
    expect(videoModelOptions('MiniMax-H3-Max').durations).not.toContain(4)
    expect(videoModelOptions('MiniMax-H3-Max').resolutions).not.toContain('2K')
    expect(videoModelOptions('MiniMax-H3-Max').resolutions).toContain('480P')
    expect(videoModelOptions('MiniMax-Hailuo-2.3').durations).toEqual([6, 10])
    expect(videoModelOptions('MiniMax-Hailuo-2.3').resolutions).toEqual(['768P', '1080P'])
  })

  it('falls back to the default model for an unknown one', () => {
    expect(videoModelOptions('not-a-model').id).toBe(VIDEO_MODEL)
    expect(videoModelOptions(undefined).id).toBe(VIDEO_MODEL)
  })

  it('keeps adaptive out of the text-only call', () => {
    // `adaptive` follows a picture it is given; a text-only call is refused it.
    expect(VIDEO_RATIOS).toContain('adaptive')
    expect(videoRatiosFor('2K')).not.toContain('adaptive')
    expect(videoRatiosFor('768P')).toEqual(['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
  })
})

describe('generateImages', () => {
  it('calls image_synthesize on the managed gateway with the OAuth bearer', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({
      [SYNTH]: {
        body: {
          code: 0,
          message: 'ok',
          success_items: [{ output_file: 'slot_0.png', output_url: 'https://cdn.example/one.png', has_image_output: true }],
          failed_items: [],
          total_requested: 1,
          total_success: 1,
          total_failed: 0,
        },
      },
    }, seen)
    const result = await generateImages({
      token: TOKEN,
      region: 'cn',
      prompt: 'a cat',
      aspectRatio: '16:9',
      area: '2K',
      fetchImpl,
    })
    expect(seen[0]?.url).toBe('https://code.minimax.cn/mavis/api/v1/mcp/image_synthesize')
    expect(seen[0]?.method).toBe('POST')
    expect(seen[0]?.authorization).toBe(`Bearer ${TOKEN}`)
    expect(seen[0]?.userAgent).toBe('MiniMaxAgent')
    expect(seen[0]?.body).toEqual({
      requests: [{ prompt: 'a cat', output_file: 'slot_0.png', aspect_ratio: '16:9', resolution: '2K' }],
    })
    expect(result.images).toEqual([{ url: 'https://cdn.example/one.png', outputFile: 'slot_0.png' }])
    expect(result.generatedImages).toBe(1)
  })

  it('routes the other regions to the managed code gateways', async () => {
    expect(MINIMAX_API_HOSTS.cn).toBe('https://code.minimax.cn')
    expect(MINIMAX_API_HOSTS.io).toBe('https://code.minimax.io')
    expect(MINIMAX_API_HOSTS.com).toBe('https://code.minimax.io')
    const seen: Seen[] = []
    const fetchImpl = stubFetch({ [SYNTH]: { body: { code: 0, success_items: [], failed_items: [] } } }, seen)
    await generateImages({ token: TOKEN, region: 'io', prompt: 'x', fetchImpl })
    expect(seen[0]?.url).toBe('https://code.minimax.io/mavis/api/v1/mcp/image_synthesize')
  })

  it('expands a count into one slot request per picture', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({ [SYNTH]: { body: { code: 0, success_items: [], failed_items: [] } } }, seen)
    await generateImages({ token: TOKEN, region: 'cn', prompt: 'a cat', count: 3, fetchImpl })
    expect((seen[0]?.body as { requests: { output_file: string }[] }).requests.map(request => request.output_file))
      .toEqual(['slot_0.png', 'slot_1.png', 'slot_2.png'])
  })

  it('reads the successful pictures and reports the failed slots beside them', async () => {
    const fetchImpl = stubFetch({
      [SYNTH]: {
        body: {
          code: 0,
          success_items: [
            { output_file: 'slot_0.png', output_url: 'https://cdn.example/one.png', has_image_output: true },
            { output_file: 'slot_1.png', output_url: 'https://cdn.example/no-image.png', has_image_output: false },
          ],
          failed_items: [{ output_file: 'slot_2.png', error_msg: 'content was refused', err_code: '1024' }],
          total_requested: 3,
          total_success: 1,
          total_failed: 1,
        },
      },
    })
    const result = await generateImages({ token: TOKEN, region: 'cn', prompt: 'a cat', count: 3, fetchImpl })
    expect(result.images.map(image => image.url)).toEqual(['https://cdn.example/one.png'])
    expect(result.failures).toEqual([{ outputFile: 'slot_2.png', code: '1024', message: 'content was refused' }])
  })

  it('throws the gateway words when every slot failed', async () => {
    const fetchImpl = stubFetch({
      [SYNTH]: {
        body: {
          code: 0,
          success_items: [],
          failed_items: [{ output_file: 'slot_0.png', error_msg: 'image generation rejected', err_code: '1024' }],
          total_success: 0,
        },
      },
    })
    const error = await generateImages({ token: TOKEN, region: 'cn', prompt: 'x', fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).message).toBe('image generation rejected')
    expect((error as GenerationError).code).toBe(1024)
    expect((error as GenerationError).verdict.charged).toBe(false)
  })

  it('treats an HTTP 200 body with a non-zero top-level code as a refusal', async () => {
    // Measured: a business refusal arrives as HTTP 200, top-level code 400,
    // while `base_resp.status_code` still says 0 ("success").
    const fetchImpl = stubFetch({
      [SYNTH]: {
        body: {
          code: 400,
          message: 'invalid request: prompt is required',
          base_resp: { status_code: 0, status_msg: 'success' },
        },
      },
    })
    const error = await generateImages({ token: TOKEN, region: 'cn', prompt: 'x', fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).message).toBe('invalid request: prompt is required')
    expect((error as GenerationError).code).toBe(400)
    expect((error as GenerationError).verdict.charged).toBe(false)
  })

  it('reads the message of an HTTP 400 refusal', async () => {
    const fetchImpl = stubFetch({
      [SYNTH]: {
        status: 400,
        body: {
          code: 400,
          message: "Missing required field 'requests'. Use: {\"requests\": [{\"prompt\": \"A cute cat\", \"output_file\": \"cat.png\"}]}.",
        },
      },
    })
    const error = await generateImages({ token: TOKEN, region: 'cn', prompt: 'x', fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).message).toContain("Missing required field 'requests'")
    expect((error as GenerationError).verdict.upstream?.status).toBe(400)
  })

  it('answers with no pictures when the gateway reports success and none', async () => {
    const fetchImpl = stubFetch({ [SYNTH]: { body: { code: 0, message: 'ok', success_items: [], failed_items: [] } } })
    const result = await generateImages({ token: TOKEN, region: 'cn', prompt: 'x', fetchImpl })
    expect(result.images).toEqual([])
    expect(result.generatedImages).toBe(0)
  })
})

describe('downloadImage', () => {
  it('fetches the bytes while the link is fresh and sniffs a generic content type', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    const fetchImpl = (async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/octet-stream' },
      arrayBuffer: async () => png.buffer,
    })) as unknown as typeof fetch
    const result = await downloadImage('https://cdn.example/one.png', fetchImpl)
    expect(result.mediaType).toBe('image/png')
    expect([...result.bytes]).toEqual([...png])
  })

  it('reports a failed download', async () => {
    const fetchImpl = (async () => ({ ok: false, status: 404, headers: { get: () => null } })) as unknown as typeof fetch
    const error = await downloadImage('https://cdn.example/gone.png', fetchImpl).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).code).toBe(404)
  })
})

describe('video tasks', () => {
  it('starts a task through submit_video_generation with the documented shape', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({
      [SUBMIT]: { body: { code: 0, message: 'ok', task_id: 'task-1' } },
    }, seen)
    const taskId = await startVideoTask({
      token: TOKEN,
      region: 'cn',
      prompt: 'a cat walking',
      duration: 5,
      fetchImpl,
    })
    expect(taskId).toBe('task-1')
    expect(seen[0]?.url).toBe('https://code.minimax.cn/mavis/api/v1/mcp/submit_video_generation')
    expect(seen[0]?.authorization).toBe(`Bearer ${TOKEN}`)
    expect(seen[0]?.userAgent).toBe('MiniMaxAgent')
    // H3 text-only defaults: 16:9 and 2K.
    expect(seen[0]?.body).toEqual({
      model: 'MiniMax-H3',
      prompt: 'a cat walking',
      duration: 5,
      ratio: '16:9',
      resolution: '2K',
    })
  })

  it('carries the model the caller chose, and only the choices given for a non-H3 model', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({
      [SUBMIT]: { body: { code: 0, message: 'ok', task_id: 'task-3' } },
    }, seen)
    const taskId = await startVideoTask({
      token: TOKEN,
      region: 'cn',
      prompt: 'x',
      model: 'MiniMax-Hailuo-2.3',
      duration: 6,
      resolution: '768P',
      ratio: '9:16',
      fetchImpl,
    })
    expect(taskId).toBe('task-3')
    expect(seen[0]?.body).toEqual({
      model: 'MiniMax-Hailuo-2.3',
      prompt: 'x',
      duration: 6,
      resolution: '768P',
      ratio: '9:16',
    })
  })

  it('falls back to H3 for an unknown model name', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({ [SUBMIT]: { body: { code: 0, task_id: 't' } } }, seen)
    await startVideoTask({ token: TOKEN, region: 'cn', prompt: 'x', model: 'not-a-model', fetchImpl })
    expect((seen[0]?.body as { model: string }).model).toBe('MiniMax-H3')
  })

  it('pins a first frame as input_image and switches H3 to adaptive', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({ [SUBMIT]: { body: { code: 0, task_id: 'task-2' } } }, seen)
    await startVideoTask({
      token: TOKEN,
      region: 'cn',
      prompt: 'x',
      duration: 8,
      firstFrameUrl: 'https://cdn.example/frame.png',
      fetchImpl,
    })
    expect(seen[0]?.body).toEqual({
      model: 'MiniMax-H3',
      prompt: 'x',
      duration: 8,
      input_image: { url: 'https://cdn.example/frame.png' },
      reference_type: 'first_frame',
      ratio: 'adaptive',
      resolution: '2K',
    })
  })

  it('pins a last frame as last_frame_image', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({ [SUBMIT]: { body: { code: 0, task_id: 'task-2b' } } }, seen)
    await startVideoTask({
      token: TOKEN,
      region: 'cn',
      prompt: 'x',
      lastFrameUrl: 'https://cdn.example/last.png',
      fetchImpl,
    })
    expect(seen[0]?.body).toEqual({
      model: 'MiniMax-H3',
      prompt: 'x',
      last_frame_image: { url: 'https://cdn.example/last.png' },
      ratio: 'adaptive',
      resolution: '2K',
    })
  })

  it('reads a task id out of a nested answer too', async () => {
    const fetchImpl = stubFetch({ [SUBMIT]: { body: { code: 0, data: { task_id: 'task-4' } } } })
    expect(await startVideoTask({ token: TOKEN, region: 'cn', prompt: 'x', fetchImpl })).toBe('task-4')
  })

  it('refuses a task that carries no identifier', async () => {
    const fetchImpl = stubFetch({ [SUBMIT]: { body: { code: 0, message: 'ok' } } })
    const error = await startVideoTask({ token: TOKEN, region: 'cn', prompt: 'x', fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).message).toContain('no task id')
  })

  it('queries by task_id and the model it was submitted with', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({
      [QUERY]: {
        body: {
          code: 0,
          message: 'ok',
          task_id: 'task-1',
          status: 'succeeded',
          video_url: 'https://cdn.example/video.mp4',
          resolution: '2K',
          duration: 5,
          ratio: '16:9',
        },
      },
    }, seen)
    const task = await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'task-1', model: 'MiniMax-H3-Max', fetchImpl })
    expect(seen[0]?.url).toBe('https://code.minimax.cn/mavis/api/v1/mcp/query_video_generation')
    expect(seen[0]?.method).toBe('POST')
    expect(seen[0]?.body).toEqual({ task_id: 'task-1', model: 'MiniMax-H3-Max' })
    expect(task.status).toBe('succeeded')
    expect(task.url).toBe('https://cdn.example/video.mp4')
    expect(task.resolution).toBe('2K')
    expect(task.duration).toBe(5)
    expect(task.ratio).toBe('16:9')
    expect(task.error).toBeUndefined()
  })

  it('defaults the queried model to H3 when none is named', async () => {
    const seen: Seen[] = []
    const fetchImpl = stubFetch({ [QUERY]: { body: { code: 0, status: 'running', task_id: 'task-1' } } }, seen)
    await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'task-1', fetchImpl })
    expect(seen[0]?.body).toEqual({ task_id: 'task-1', model: 'MiniMax-H3' })
  })

  it('leaves the link out while the task is still running', async () => {
    const fetchImpl = stubFetch({ [QUERY]: { body: { code: 0, status: 'running', task_id: 'task-1' } } })
    const task = await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'task-1', fetchImpl })
    expect(task.status).toBe('running')
    expect(task.url).toBeUndefined()
  })

  it('carries the reason a task failed, so the card can say it', async () => {
    const fetchImpl = stubFetch({
      [QUERY]: { body: { code: 0, status: 'failed', task_id: 'task-2', error: { code: 2068, message: 'model not included in this plan' } } },
    })
    const task = await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'task-2', fetchImpl })
    expect(task.status).toBe('failed')
    expect(task.error).toEqual({ code: 2068, message: 'model not included in this plan' })
  })

  it('reads an error_msg string as the reason too', async () => {
    const fetchImpl = stubFetch({ [QUERY]: { body: { code: 0, status: 'failed', task_id: 'task-2', error_msg: 'render refused' } } })
    const task = await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'task-2', fetchImpl })
    expect(task.error).toEqual({ message: 'render refused' })
  })

  it('reports a task that does not exist, read from the top-level code', async () => {
    // Measured on the live gateway: HTTP 200, top-level code 404, and
    // `base_resp.status_code` still 0.
    const fetchImpl = stubFetch({
      [QUERY]: {
        body: {
          code: 404,
          message: 'video task was not found or does not belong to the current caller',
          base_resp: { status_code: 0, status_msg: 'success' },
        },
      },
    })
    const error = await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'nope', fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).message).toBe('video task was not found or does not belong to the current caller')
    expect((error as GenerationError).code).toBe(404)
    expect((error as GenerationError).verdict.charged).toBe(true)
  })

  it('reports an HTTP 400 with the gateway words verbatim', async () => {
    const fetchImpl = stubFetch({
      [QUERY]: { status: 400, body: { code: 400, message: 'invalid request: model is required' } },
    })
    const error = await queryVideoTask({ token: TOKEN, region: 'cn', taskId: 'x', fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GenerationError)
    expect((error as GenerationError).message).toBe('invalid request: model is required')
    expect((error as GenerationError).verdict.upstream?.status).toBe(400)
  })
})
