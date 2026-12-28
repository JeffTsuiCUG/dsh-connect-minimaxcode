/**
 * The MiniMax H3 generation tools, as the desktop gateway serves them.
 *
 * Measured **2026-12-28** against the MiniMax Code desktop app 3.1.30 and the
 * live gateway: the managed account no longer reaches generation through an
 * open-platform key. `token_plan_credit` stopped carrying `api_key`, and the
 * desktop app itself now asks the managed gateway for images and videos with
 * the same OAuth bearer it uses for the account:
 *
 *   POST {host}/mavis/api/v1/mcp/image_synthesize
 *   POST {host}/mavis/api/v1/mcp/submit_video_generation
 *   POST {host}/mavis/api/v1/mcp/query_video_generation
 *
 * The host is the managed code gateway (`https://code.minimax.cn` for the
 * mainland region, `https://code.minimax.io` for the others), the same
 * bearer `mmo…` the desktop app holds. Nothing else has to be configured.
 *
 * Two shapes of refusal exist and both are checked: an HTTP error status,
 * and a business refusal that arrives as HTTP 200 with a non-zero top-level
 * `code` while `base_resp.status_code` still says `0`. Reading only the HTTP
 * status (or only `base_resp`) would turn a refusal into an empty answer.
 *
 * The gateway returns URLs that expire, so the bytes are fetched while they
 * are fresh rather than kept as a link.
 *
 * @module dsh-connect-minimaxcode/generation
 */

import type { MinimaxRegion } from './auth.ts'
import { classifyFailure, type FailureVerdict } from './failure.ts'

/** Managed code-gateway host per region. */
export const MINIMAX_API_HOSTS: Record<MinimaxRegion, string> = {
  cn: 'https://code.minimax.cn',
  io: 'https://code.minimax.io',
  com: 'https://code.minimax.io',
}

/** Prefix of the gateway's agent tools: `<host>/mavis/api/v1/mcp/<tool>`. */
export const MCP_GATEWAY_PREFIX = '/mavis/api/v1/mcp'

/** The image generation tool. */
export const IMAGE_SYNTHESIZE_TOOL = 'image_synthesize'

/** The video submission tool. */
export const VIDEO_SUBMIT_TOOL = 'submit_video_generation'

/** The video task query tool. */
export const VIDEO_QUERY_TOOL = 'query_video_generation'

/** How the desktop app names itself to the gateway. */
export const GENERATION_USER_AGENT = 'MiniMaxAgent'

/**
 * The image models the plugin offers.
 *
 * The gateway's `image_synthesize` takes no model: the server picks the
 * model. These identifiers are kept because the image-model bridge and saved
 * preferences name them; both route to the same server-chosen model (the
 * desktop app's own UI list now names only `MiniMax-H3-Image`).
 */
export const IMAGE_MODELS = ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'] as const

/**
 * The video models the gateway accepts.
 *
 * The desktop app's UI offers `MiniMax-H3` (768P/2K, 4–15s) and
 * `MiniMax-Hailuo-2.3` (768P/1080P, 6/10s). The gateway additionally accepts
 * `MiniMax-H3-Max` (faster, 480P/768P, 5–15s) — measured by asking the live
 * tool with an unknown model when its refusal named the three legal ids.
 */
export const VIDEO_MODELS = ['MiniMax-H3', 'MiniMax-H3-Max', 'MiniMax-Hailuo-2.3'] as const

/** The video model a task is started with when the caller does not choose. */
export const VIDEO_MODEL = VIDEO_MODELS[0]

/** What one video model accepts. */
export interface VideoModelOption {
  /** The model's identifier, as the gateway spells it. */
  id: string
  /** The lengths this model accepts, in seconds. */
  durations: number[]
  /** The output resolutions this model accepts. */
  resolutions: string[]
  /** The aspect ratios this model accepts. */
  ratios: string[]
}

/** Aspect ratios the desktop app offers for images. */
export const IMAGE_ASPECT_RATIOS = [
  'auto', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '3:1', '1:3',
] as const

/** Output resolutions the image tool accepts ("1K", "2K", "4K"). */
export const IMAGE_AREAS = ['1K', '2K', '4K'] as const

/**
 * Aspect ratios the gateway serves for video.
 *
 * `adaptive` is only accepted in key-frame mode (first/last frame). A
 * text-only call must name a concrete ratio and is refused `adaptive`;
 * {@link videoRatiosFor} keeps it out of the text case.
 */
export const VIDEO_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const

/** Output resolutions above all models. */
export const VIDEO_RESOLUTIONS = ['480P', '768P', '1080P', '2K'] as const

/** Durations the gateway serves for video, in seconds. */
export const VIDEO_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const

/**
 * What each video model accepts, as the desktop app's own tool contract
 * states it (app 3.1.30, read from its packaged sources) and the gateway's
 * refusal for an unknown model confirms.
 */
export const VIDEO_MODEL_OPTIONS: readonly VideoModelOption[] = [
  {
    id: 'MiniMax-H3',
    durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    resolutions: ['768P', '2K'],
    ratios: [...VIDEO_RATIOS],
  },
  {
    id: 'MiniMax-H3-Max',
    durations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    resolutions: ['480P', '768P'],
    ratios: [...VIDEO_RATIOS].filter(ratio => ratio !== 'adaptive'),
  },
  {
    id: 'MiniMax-Hailuo-2.3',
    durations: [6, 10],
    resolutions: ['768P', '1080P'],
    ratios: [...VIDEO_RATIOS].filter(ratio => ratio !== 'adaptive'),
  },
]

/** The options of one video model, falling back to the default model's. */
export function videoModelOptions(model: string | undefined): VideoModelOption {
  const wanted = model ?? VIDEO_MODEL
  return VIDEO_MODEL_OPTIONS.find(option => option.id === wanted) ?? VIDEO_MODEL_OPTIONS[0]!
}

/** The ratios that make sense for a text-only call at a given resolution. */
export function videoRatiosFor(_resolution: string | undefined): string[] {
  // `adaptive` follows a picture it is given, so it has no meaning for the
  // text-only call this panel makes.
  return VIDEO_RATIOS.filter(ratio => ratio !== 'adaptive')
}

/** One generated image, as the gateway reports it. */
export interface GeneratedImage {
  /** Where the image is, on a link that expires. */
  url?: string
  /** The image's bytes, when they were supplied inline. */
  bytes?: Uint8Array
  /** The media type of the bytes. */
  mediaType?: string
  /** The slot file the gateway wrote the picture to. */
  outputFile?: string
  /** The size the image was produced at, when known ("宽x高"). */
  size?: string
  /** The served prompt, when a server-side enhancement reported one. */
  revisedPrompt?: string
}

/** What one image request produced. */
export interface ImageGenerationResult {
  /** The images that succeeded, in the order the gateway returned them. */
  images: GeneratedImage[]
  /** How many succeeded, as the gateway counted them. */
  generatedImages?: number
  /** Slots that failed, with the gateway's own words. */
  failures?: { outputFile?: string; code?: string; message?: string }[]
  /** Total tokens the generation used, when the gateway reports them. */
  totalTokens?: number
  /** The gateway's own request id, when it reports one. */
  requestId?: string
}

/** One generated video, as the task reports it. */
export interface VideoGenerationResult {
  /** The task's identifier. */
  taskId: string
  /** Where the finished video is. */
  url?: string
  /** The task's state; `succeeded`, `failed` and `cancelled` end it. */
  status?: string
  /** The output resolution the task was made with. */
  resolution?: string
  /** The video's length in seconds. */
  duration?: number
  /** The aspect ratio the task was made with. */
  ratio?: string
  /** What the generation cost, as the task counts it. */
  totalSeconds?: number
  /** Total tokens the generation used. */
  totalTokens?: number
  /**
   * Why the task failed, in the gateway's own words.
   *
   * A task that ends `failed` still answers as a well-formed document, so
   * the only place the reason exists is here.
   */
  error?: { code?: number; message?: string }
}

/** A generation call that the upstream refused, with the reason it gave. */
export class GenerationError extends Error {
  /** The upstream's own status code, when it gave one. */
  readonly code: number | undefined
  /**
   * What kind of failure this is, and what it cost.
   *
   * The verdict is what a caller acts on: it says whether the remedy is to
   * change something, to sign in again, or to wait, and whether the work may
   * already have been charged for.
   */
  readonly verdict: FailureVerdict

  constructor(message: string, code?: number, verdict?: Partial<FailureVerdict>) {
    super(message)
    this.name = 'GenerationError'
    this.code = code
    this.verdict = {
      kind: verdict?.kind ?? classifyFailure(message, code),
      charged: verdict?.charged ?? false,
      upstream: verdict?.upstream ?? (code === undefined ? undefined : { status: code, code, message }),
    }
  }
}

/** The gateway's error message, when the body carries one. */
function readErrorMessage(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const record = body as Record<string, unknown>
  if (typeof record.message === 'string' && record.message.length > 0) return record.message
  if (typeof record.error_msg === 'string' && record.error_msg.length > 0) return record.error_msg
  const error = record.error
  if (typeof error === 'object' && error !== null) {
    const message = (error as Record<string, unknown>).message
    if (typeof message === 'string' && message.length > 0) return message
  }
  const base = record.base_resp
  if (typeof base === 'object' && base !== null) {
    const message = (base as Record<string, unknown>).status_msg
    if (typeof message === 'string') return message
  }
  return undefined
}

/**
 * The gateway's own code, when the body carries one.
 *
 * Only the document's own `code` and `base_resp.status_code` count: on a
 * video task answer, `error.code` describes why the task failed, not a
 * refusal of the query.
 */
function readErrorCode(body: unknown): number | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const record = body as Record<string, unknown>
  if (typeof record.code === 'number' && Number.isFinite(record.code) && record.code !== 0) return record.code
  const base = record.base_resp
  if (typeof base === 'object' && base !== null) {
    const code = (base as Record<string, unknown>).status_code
    if (typeof code === 'number' && Number.isFinite(code) && code !== 0) return code
  }
  return undefined
}

/**
 * The gateway's business refusal, when it answers with one.
 *
 * Measured on the live tools: a refusal such as an unknown task arrives as
 * HTTP 200 with a top-level `code` (e.g. `404`) and a `message`, while the
 * nested `base_resp` still says `status_code: 0`. Both that top-level code
 * and a non-zero `base_resp.status_code` are refusals.
 */
function readBodyRefusal(body: unknown): { message: string; code: number } | undefined {
  const code = readErrorCode(body)
  if (code === undefined) return undefined
  return { message: readErrorMessage(body) ?? `the upstream refused the request (${code})`, code }
}

/** Headers the gateway's agent tools expect from the desktop app. */
function gatewayHeaders(token: string): Record<string, string> {
  return {
    accept: 'application/json',
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'user-agent': GENERATION_USER_AGENT,
  }
}

/**
 * Call one gateway tool and turn its refusal into a readable error.
 *
 * @param chargedOnFailure whether work may already have been accepted (true
 *   for a query about a task that was already submitted).
 */
async function callGatewayTool(
  token: string,
  region: MinimaxRegion,
  tool: string,
  body: unknown,
  fetchImpl: typeof fetch,
  chargedOnFailure: boolean,
): Promise<Record<string, unknown>> {
  const url = `${MINIMAX_API_HOSTS[region]}${MCP_GATEWAY_PREFIX}/${tool}`
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: gatewayHeaders(token),
    body: JSON.stringify(body),
  })
  const text = await response.text()
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    if (!response.ok) {
      throw new GenerationError(`generation request failed: HTTP ${response.status}`, response.status, {
        charged: chargedOnFailure,
        upstream: { status: response.status, message: `generation request failed: HTTP ${response.status}` },
      })
    }
    // The response was not JSON, so nothing was produced and nothing was spent.
    throw new GenerationError('generation response was not JSON', undefined, { charged: chargedOnFailure })
  }
  if (!response.ok) {
    const message = readErrorMessage(document) ?? `generation request failed: HTTP ${response.status}`
    const code = readErrorCode(document)
    throw new GenerationError(message, code ?? response.status, {
      kind: classifyFailure(message, response.status),
      // A submission that was refused produced nothing and spent nothing; a
      // query about an already-submitted task may have been charged for.
      charged: chargedOnFailure,
      upstream: { status: response.status, code, message },
    })
  }
  const refusal = readBodyRefusal(document)
  if (refusal !== undefined) {
    throw new GenerationError(refusal.message, refusal.code, {
      kind: classifyFailure(refusal.message, response.status),
      charged: chargedOnFailure,
      upstream: { status: response.status, code: refusal.code, message: refusal.message },
    })
  }
  return (document ?? {}) as Record<string, unknown>
}

/** One entry of the image tool's request list. */
export interface ImageSynthesizeRequest {
  prompt: string
  output_file: string
  input_urls?: string[]
  aspect_ratio?: string
  resolution?: string
}

/**
 * Generate images from a prompt through `image_synthesize`.
 *
 * The gateway asks for a list of requests, each naming the file the picture
 * should be written to (`output_file`), and answers with `success_items`
 * (each carrying `output_url`) and `failed_items`. A slot that produced no
 * picture is reported as a failure with the gateway's own words rather than
 * counted as a success.
 */
export async function generateImages(
  options: {
    token: string
    region: MinimaxRegion
    prompt: string
    aspectRatio?: string
    area?: string
    count?: number
    inputUrls?: string[]
    fetchImpl?: typeof fetch
  },
): Promise<ImageGenerationResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const count = Math.max(1, Math.min(10, Math.floor(options.count ?? 1)))
  const requests: ImageSynthesizeRequest[] = []
  for (let index = 0; index < count; index += 1) {
    const request: ImageSynthesizeRequest = { prompt: options.prompt, output_file: `slot_${index}.png` }
    if (options.inputUrls !== undefined && options.inputUrls.length > 0) request.input_urls = options.inputUrls
    if (options.aspectRatio !== undefined && options.aspectRatio !== '') request.aspect_ratio = options.aspectRatio
    if (options.area !== undefined && options.area !== '') request.resolution = options.area
    requests.push(request)
  }

  const document = await callGatewayTool(options.token, options.region, IMAGE_SYNTHESIZE_TOOL, { requests }, fetchImpl, false)
  // The tool's own answer; tolerate a gateway that wraps it under `response`.
  const answer = (typeof document.response === 'object' && document.response !== null
    ? document.response
    : typeof document.data === 'object' && document.data !== null && Array.isArray((document.data as Record<string, unknown>).success_items)
      ? document.data
      : document) as Record<string, unknown>

  const images: GeneratedImage[] = []
  for (const entry of (Array.isArray(answer.success_items) ? answer.success_items : [])) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const url = typeof record.output_url === 'string' && record.output_url.length > 0 ? record.output_url : undefined
    const hasImage = record.has_image_output !== false
    if (url === undefined || !hasImage) continue
    const image: GeneratedImage = { url }
    if (typeof record.output_file === 'string') image.outputFile = record.output_file
    images.push(image)
  }
  const failures: { outputFile?: string; code?: string; message?: string }[] = []
  for (const entry of (Array.isArray(answer.failed_items) ? answer.failed_items : [])) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    failures.push({
      ...typeof record.output_file === 'string' ? { outputFile: record.output_file } : {},
      ...typeof record.err_code === 'string' || typeof record.err_code === 'number' ? { code: String(record.err_code) } : {},
      ...typeof record.error_msg === 'string' && record.error_msg.length > 0 ? { message: record.error_msg } : {},
    })
  }
  if (images.length === 0 && failures.length > 0) {
    const first = failures[0]!
    const numeric = first.code !== undefined && Number.isFinite(Number(first.code)) ? Number(first.code) : undefined
    throw new GenerationError(first.message ?? `image generation failed (${first.code ?? 'no detail'})`, numeric, { charged: false })
  }
  return {
    images,
    generatedImages: typeof answer.total_success === 'number' ? answer.total_success : images.length,
    ...failures.length > 0 ? { failures } : {},
    ...typeof answer.total_tokens === 'number' ? { totalTokens: answer.total_tokens } : {},
    ...typeof answer.request_id === 'string' ? { requestId: answer.request_id } : {},
  }
}

/** Guess an image media type from its first bytes. */
function sniffImageType(bytes: Uint8Array): string | undefined {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  return undefined
}

/**
 * Download a generated image's bytes.
 *
 * The link the gateway hands out expires; the picture is fetched now so that
 * nothing the plugin shows depends on that clock.
 */
export async function downloadImage(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; mediaType: string }> {
  const response = await fetchImpl(url)
  if (!response.ok) throw new GenerationError(`image download failed: HTTP ${response.status}`, response.status)
  const bytes = new Uint8Array(await response.arrayBuffer())
  const header = (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  const mediaType = /^image\/(png|jpeg|webp|gif)$/i.test(header) ? header : sniffImageType(bytes) ?? (header || 'image/png')
  return { bytes, mediaType }
}

/** The model name the query tool has to be reminded of. */
function resolveVideoModel(model: string | undefined): string {
  return (VIDEO_MODELS as readonly string[]).includes(model ?? '') ? model! : VIDEO_MODEL
}

/**
 * Start a video generation task through `submit_video_generation`.
 *
 * The task is asynchronous: the gateway answers with an identifier and the
 * video appears later, so the caller polls {@link queryVideoTask}. The body
 * mirrors what the desktop app sends: H3 defaults to 16:9 and 2K in
 * text-only mode, and switches to `adaptive` when a first or last frame is
 * pinned.
 */
export async function startVideoTask(
  options: {
    token: string
    region: MinimaxRegion
    prompt: string
    model?: string
    duration?: number
    resolution?: string
    ratio?: string
    firstFrameUrl?: string
    lastFrameUrl?: string
    aigcWatermark?: boolean
    fetchImpl?: typeof fetch
  },
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch
  const model = resolveVideoModel(options.model)
  const body: Record<string, unknown> = { model, prompt: options.prompt }
  const hasKeyframes = options.firstFrameUrl !== undefined || options.lastFrameUrl !== undefined
  if (options.firstFrameUrl !== undefined) {
    body.input_image = { url: options.firstFrameUrl }
    body.reference_type = 'first_frame'
  }
  if (options.lastFrameUrl !== undefined) body.last_frame_image = { url: options.lastFrameUrl }
  if (options.duration !== undefined) body.duration = options.duration
  if (model === 'MiniMax-H3') {
    body.ratio = hasKeyframes ? 'adaptive' : options.ratio ?? '16:9'
    body.resolution = options.resolution ?? '2K'
  } else {
    if (options.ratio !== undefined) body.ratio = options.ratio
    if (options.resolution !== undefined) body.resolution = options.resolution
  }
  if (options.aigcWatermark !== undefined) body.aigc_watermark = options.aigcWatermark

  const document = await callGatewayTool(options.token, options.region, VIDEO_SUBMIT_TOOL, body, fetchImpl, false)
  const taskId = readTaskId(document)
  if (taskId === undefined) throw new GenerationError('the video task carried no task id')
  return taskId
}

/** Find the task id in the submit answer, whichever shape it arrives in. */
function readTaskId(document: Record<string, unknown>): string | undefined {
  const direct = document.task_id
  if (typeof direct === 'string' && direct.length > 0) return direct
  for (const key of ['data', 'response', 'task']) {
    const nested = document[key]
    if (typeof nested !== 'object' || nested === null) continue
    const record = nested as Record<string, unknown>
    for (const field of ['task_id', 'id']) {
      const value = record[field]
      if (typeof value === 'string' && value.length > 0) return value
    }
  }
  return undefined
}

/**
 * Read a video task's state through `query_video_generation`.
 *
 * The tool is told `{ task_id, model }`; the model is the one the task was
 * submitted with. The answer carries `status` and, once finished,
 * `video_url`; failure details arrive as `error` or `error_msg`.
 */
export async function queryVideoTask(
  options: {
    token: string
    region: MinimaxRegion
    taskId: string
    model?: string
    fetchImpl?: typeof fetch
  },
): Promise<VideoGenerationResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const document = await callGatewayTool(
    options.token,
    options.region,
    VIDEO_QUERY_TOOL,
    { task_id: options.taskId, model: resolveVideoModel(options.model) },
    fetchImpl,
    // The task was already submitted, so the upstream may have charged for
    // it before this query failed.
    true,
  )
  const answer = (typeof document.response === 'object' && document.response !== null
    ? document.response
    : typeof document.data === 'object' && document.data !== null
      ? document.data
      : document) as Record<string, unknown>

  const videoUrl = typeof answer.video_url === 'string' && answer.video_url.length > 0 ? answer.video_url : undefined
  const usage = answer.usage as Record<string, unknown> | undefined
  const duration = typeof answer.duration === 'number'
    ? answer.duration
    : typeof answer.duration === 'string' && Number.isFinite(Number(answer.duration)) ? Number(answer.duration) : undefined
  let error: VideoGenerationResult['error']
  const rawError = answer.error
  if (typeof rawError === 'object' && rawError !== null) {
    const record = rawError as Record<string, unknown>
    const code = typeof record.code === 'number' ? record.code : typeof record.code === 'string' && Number.isFinite(Number(record.code)) ? Number(record.code) : undefined
    const message = typeof record.message === 'string' ? record.message : undefined
    if (code !== undefined || message !== undefined) error = { ...code !== undefined ? { code } : {}, ...message !== undefined ? { message } : {} }
  } else if (typeof answer.error_msg === 'string' && answer.error_msg.length > 0) {
    error = { message: answer.error_msg }
  }
  return {
    taskId: typeof answer.task_id === 'string' && answer.task_id.length > 0 ? answer.task_id : options.taskId,
    status: typeof answer.status === 'string' ? answer.status : undefined,
    url: videoUrl,
    resolution: typeof answer.resolution === 'string' ? answer.resolution : undefined,
    duration,
    ratio: typeof answer.ratio === 'string' ? answer.ratio : undefined,
    totalSeconds: typeof usage?.total_seconds === 'number' ? usage.total_seconds : undefined,
    totalTokens: typeof usage?.total_tokens === 'number' ? usage.total_tokens : undefined,
    ...error === undefined ? {} : { error },
  }
}
