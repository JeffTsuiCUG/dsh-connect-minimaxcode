/**
 * The daily check-in that grants the free credits.
 *
 * MiniMax Code hands out a grant of points every day, and the desktop app
 * shows it as a "每日签到" card: a seven-day cycle worth 4000 points, each
 * grant valid for thirty days. The app does **not** claim on its own — the
 * card opens, and a button does the work — so an account that is only used
 * through the model gateway leaves those points unclaimed.
 *
 * The endpoints are the same ones the card calls:
 *
 * - `GET /minimax-cloud/api/v1/signin/status` — the cycle, with today's day
 *   marked
 * - `POST /minimax-cloud/api/v1/signin/claim` — claim today
 *
 * Both need the account's `mmoat_` bearer token, and both need a **time zone
 ***: the server answers `invalid timezone_id` when the request carries an
 * offset or nothing at all, and it is that time zone that decides which day
 * "today" is. The client sends an IANA name (`Asia/Shanghai`), so this does
 * too.
 *
 * Both also carry the desktop app's own request signature. A claim without it
 * is answered with a success-shaped body — a claim id, the day's points, an
 * expiry — and nothing is credited, which is how a check-in can look like it
 * worked and not have (issue #18). The signature is what makes the upstream
 * treat the request as the app's, so it is sent with the same parameter table
 * the app assembles, down to the order of the keys.
 *
 * The requests go to the host the desktop app talks to, with the account
 * gateway as the fallback for a region whose desktop host cannot be reached.
 *
 * The claim is the one request here that changes something upstream. It is
 * idempotent per day — claiming again answers "already claimed" and grants
 * nothing — but the caller still guards it, because "cannot double-grant" is
 * a property of the upstream that is verified rather than assumed.
 *
 * @module dsh-connect-minimaxcode/signin
 */

import { MINIMAX_ACCOUNT_HOSTS, type OAuthCredential } from './credits.ts'
import type { MinimaxRegion } from './auth.ts'
import {
  MINIMAX_DESKTOP_HOSTS,
  defaultDesktopIdentity,
  signDesktopRequest,
  type DesktopIdentity,
} from './signing.ts'

/** The claim endpoint. */
export const SIGNIN_CLAIM_PATH = '/minimax-cloud/api/v1/signin/claim'

/** The cycle endpoint, which reports the panel. */
export const SIGNIN_PANEL_PATH = '/minimax-cloud/api/v1/signin/status'

/** The user agent the desktop build sends; the host reads it like the app's. */
const DESKTOP_USER_AGENT = 'MiniMaxAgent Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36'

/** Per-day status, as the desktop app enumerates it. */
export const SIGNIN_DAY_STATUS = {
  /** The day has not come yet. */
  upcoming: 1,
  /** The day is today and can be claimed. */
  claimable: 2,
  /** The day is claimed. */
  claimed: 3,
  /** The day does not grant anything. */
  disabled: 4,
} as const

/** The status of one day in the cycle. */
export type SigninDayStatus = (typeof SIGNIN_DAY_STATUS)[keyof typeof SIGNIN_DAY_STATUS]

/** How many days a cycle runs. */
export const SIGNIN_CYCLE_DAYS = 7

/** The outcome of a claim. */
export const SIGNIN_CLAIM_RESULT = {
  /** The grant was credited. */
  credited: 1,
  /** Today was already claimed; nothing was granted. */
  alreadyClaimed: 2,
} as const

/** The outcome of a claim. */
export type SigninClaimResult = (typeof SIGNIN_CLAIM_RESULT)[keyof typeof SIGNIN_CLAIM_RESULT]

/** One day of the cycle. */
export interface SigninDay {
  /** Which day of the cycle this is, 1 to 7. */
  dayNo: number
  /** Points the day grants. */
  points: number
  /** Extra points on top, when the day carries a bonus. */
  bonusPoints: number
  /** The day's status. */
  status: SigninDayStatus
  /** Whether this is today. */
  isToday: boolean
}

/** The cycle as the server reports it. */
export interface SigninPanel {
  /** Which cycle the account is in. */
  scene: number
  /** The days of the cycle. */
  days: SigninDay[]
}

/** The result of claiming today's grant. */
export interface SigninClaim {
  /** The server's identifier for the claim. */
  claimId: string
  /** Whether the grant was credited or the day was already claimed. */
  result: SigninClaimResult
  /** Which day of the cycle was claimed. */
  dayNo: number
  /** Points granted. */
  points: number
  /** Extra points granted. */
  bonusPoints: number
  /** When the granted points expire, in milliseconds since the epoch. */
  expireAtMs: number
  /** The cycle after the claim. */
  panel?: SigninPanel
}

/**
 * The time zone the server should treat the request as coming from.
 *
 * The server wants an IANA name; an offset or a missing value is refused.
 * The system's own name is the right answer, since "today" should be the
 * user's today.
 */
export function timezoneId(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof resolved === 'string' && resolved.length > 0 ? resolved : 'UTC'
  } catch {
    return 'UTC'
  }
}

/** Read a number the upstream may send as a string. */
function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * Unwrap the upstream's envelope.
 *
 * The account APIs answer `200` with a `base_resp` that carries the real
 * status, so the HTTP code alone says nothing.
 */
function unwrap(document: unknown): { ok: true; data: unknown } | { ok: false; message: string } {
  if (typeof document !== 'object' || document === null) {
    return { ok: false, message: '签到接口返回了无法解析的响应' }
  }
  const record = document as Record<string, unknown>
  const base = record.base_resp
  if (typeof base === 'object' && base !== null) {
    const status = toNumber((base as Record<string, unknown>).status_code)
    if (status !== undefined && status !== 0) {
      const message = (base as Record<string, unknown>).status_msg
      return { ok: false, message: typeof message === 'string' ? message : `签到接口返回状态码 ${status}` }
    }
  }
  return { ok: true, data: record.data }
}

/**
 * Read the cycle out of a panel response.
 *
 * The server marks exactly one day as today and at most one day as claimable;
 * a panel that says otherwise is not something to act on, so it is refused
 * rather than half-believed.
 */
export function parseSigninPanel(document: unknown): SigninPanel | undefined {
  const unwrapped = unwrap(document)
  if (!unwrapped.ok) return undefined
  const data = unwrapped.data
  if (typeof data !== 'object' || data === null) return undefined
  const record = data as Record<string, unknown>
  const scene = toNumber(record.scene)
  const rawDays = record.days
  if (scene === undefined || !Array.isArray(rawDays)) return undefined

  const days: SigninDay[] = []
  let claimable = 0
  let today = 0
  for (const entry of rawDays) {
    if (typeof entry !== 'object' || entry === null) continue
    const day = entry as Record<string, unknown>
    const dayNo = toNumber(day.day_no)
    const points = toNumber(day.points)
    const status = toNumber(day.status)
    if (dayNo === undefined || points === undefined || status === undefined) continue
    if (status < 1 || status > 4) continue
    const isToday = day.is_today === true
    if (status === SIGNIN_DAY_STATUS.claimable) claimable += 1
    if (isToday) today += 1
    days.push({
      dayNo,
      points,
      bonusPoints: toNumber(day.bonus_points) ?? 0,
      status: status as SigninDayStatus,
      isToday,
    })
  }
  if (days.length === 0) return undefined
  if (claimable > 1 || today > 1) return undefined
  return { scene, days }
}

/** Read the result of a claim. */
export function parseSigninClaim(document: unknown): SigninClaim | undefined {
  const unwrapped = unwrap(document)
  if (!unwrapped.ok) return undefined
  const data = unwrapped.data
  if (typeof data !== 'object' || data === null) return undefined
  const record = data as Record<string, unknown>
  const claimId = record.claim_id
  const result = toNumber(record.claim_result)
  const dayNo = toNumber(record.day_no)
  const points = toNumber(record.points)
  const expireAtMs = toNumber(record.expire_at_ms)
  if (typeof claimId !== 'string' || claimId.length === 0) return undefined
  if (result !== SIGNIN_CLAIM_RESULT.credited && result !== SIGNIN_CLAIM_RESULT.alreadyClaimed) return undefined
  if (dayNo === undefined || dayNo < 1 || dayNo > SIGNIN_CYCLE_DAYS) return undefined
  if (points === undefined || points < 0) return undefined
  if (expireAtMs === undefined) return undefined
  return {
    claimId,
    result,
    dayNo,
    points,
    bonusPoints: toNumber(record.bonus_points) ?? 0,
    expireAtMs,
    panel: parseSigninPanel({ data: record.panel }),
  }
}

/**
 * Whether the cycle the claim came back with shows today as claimed.
 *
 * A claim that says the grant was credited, next to a cycle that still shows
 * today as claimable, is two answers that contradict each other. The cycle is
 * the evidence: it is what the person's own card shows, so a claim the cycle
 * does not confirm is reported as unconfirmed rather than as a success
 * (issue #17). A claim that says "already claimed" needs no confirmation —
 * nothing was granted either way — and a claim whose answer carries no cycle
 * has nothing to contradict it.
 */
export function claimConfirmed(claim: SigninClaim): boolean {
  if (claim.result !== SIGNIN_CLAIM_RESULT.credited) return true
  const today = claim.panel?.days.find(day => day.isToday)
  return today === undefined || today.status === SIGNIN_DAY_STATUS.claimed
}

/**
 * Whether the remembered claim ends the day, so that no second claim is made.
 *
 * Two things are remembered about a day, and either of them ends it:
 * `claimed` says the upstream's own cycle took the day, and `confirmed` says
 * the credit ledger showed the points land. The cycle is the authority on
 * whether the day is taken — it is what the person's own card shows — so a
 * claim the cycle confirms ends the day even when the ledger has not caught
 * up yet.
 *
 * The records the older versions wrote carry neither flag. They were written
 * by a claim that answered as if it had been credited, and that answer may
 * lie (issue #18): a day such a record names is still a day to claim.
 */
export function claimRecordEndsDay(
  record: { lastClaimDay?: string; confirmed?: boolean; claimed?: boolean } | undefined,
  day: string,
): boolean {
  if (record?.lastClaimDay !== day) return false
  return record.claimed === true || record.confirmed === true
}

/**
 * Whether a claim was recorded but its grant has not been seen in the ledger.
 *
 * The upstream may post the points a while after the claim it answered, so a
 * claim the cycle confirms may still be waiting for the ledger to show it.
 * Such a day is done — no second claim is made — but it is not confirmed, and
 * the ledger is asked again later.
 */
export function claimRecordAwaitsLedger(
  record: { lastClaimDay?: string; confirmed?: boolean; claimed?: boolean } | undefined,
  day: string,
): boolean {
  if (record?.lastClaimDay !== day) return false
  return record.claimed === true && record.confirmed !== true
}

/**
 * The hosts a signed request is tried against, in order.
 *
 * The desktop host comes first because it is the one that credits a claim;
 * the account gateway answers the same paths and is the fallback for a region
 * whose desktop host cannot be reached.
 */
function signinHosts(region: MinimaxRegion): string[] {
  return [...new Set([MINIMAX_DESKTOP_HOSTS[region], MINIMAX_ACCOUNT_HOSTS[region]])]
}

/** One signed request to the check-in endpoints. */
interface SigninRequest {
  /** The account the request is made for. */
  credential: OAuthCredential
  /** Which region's hosts are used. */
  region: MinimaxRegion
  /** The method the request is sent with. */
  method: 'GET' | 'POST'
  /** The path, without host and without query. */
  path: string
  /** The request's own parameters, after the app's table. */
  query?: Record<string, string>
  /** The body, when the request has one. */
  body?: unknown
  /** How the request is sent. */
  fetchImpl: typeof fetch
  /** Who signs the request. */
  identity: DesktopIdentity
}

/**
 * Send a signed request to the first host that answers.
 *
 * A host that refuses is tried once more on the next one: a region whose
 * desktop host does not serve the path still has an account gateway that
 * does, and a claim that is answered twice grants once — the upstream is
 * idempotent per day.
 */
async function sendSigned(request: SigninRequest): Promise<Response> {
  let failure: string | undefined
  for (const host of signinHosts(request.region)) {
    const signed = signDesktopRequest({
      path: request.path,
      method: request.method,
      ...request.query === undefined ? {} : { query: request.query },
      ...request.body === undefined ? {} : { body: request.body },
      identity: request.identity,
    })
    try {
      const response = await request.fetchImpl(`${host}${signed.pathWithQuery}`, {
        method: request.method,
        headers: {
          ...signed.headers,
          authorization: `Bearer ${request.credential.token}`,
          'content-type': 'application/json',
          origin: host,
          referer: `${host}/`,
          'user-agent': DESKTOP_USER_AGENT,
        },
        ...request.body === undefined ? {} : { body: JSON.stringify(request.body) },
      })
      if (response.ok) return response
      failure = `HTTP ${response.status}`
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
    }
  }
  throw new Error(failure ?? '未知错误')
}

/**
 * Read the cycle.
 *
 * The request carries the app's signature, because the cycle is the evidence
 * a claim is checked against: an unsigned panel can be answered with a cycle
 * that looks claimed while nothing was granted.
 *
 * @returns The panel, or `undefined` when the account cannot read it.
 */
export async function fetchSigninPanel(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
  timezone: string = timezoneId(),
  identity: DesktopIdentity = defaultDesktopIdentity(),
): Promise<SigninPanel | undefined> {
  try {
    const response = await sendSigned({
      credential,
      region,
      method: 'GET',
      path: SIGNIN_PANEL_PATH,
      query: { timezone_id: timezone },
      fetchImpl,
      identity,
    })
    return parseSigninPanel(await response.json())
  } catch (error) {
    throw new Error(`签到状态请求失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Claim today's grant.
 *
 * This is the only request in the plugin that changes something upstream. It
 * grants the day's points, which expire thirty days later.
 *
 * The request is sent the way the desktop app sends it: signed, to the
 * desktop host, with the app's parameter table and an empty body. That shape
 * is what the upstream credits — the same request without the signature is
 * answered with a claim id and points, and grants nothing (issue #18).
 *
 * The time zone is deliberately not sent: the claim is answered for the
 * account's own day, and the request that is known to be credited does not
 * carry one.
 *
 * @returns What the server answered, or `undefined` when it refused.
 */
export async function claimSignin(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
  _timezone: string = timezoneId(),
  identity: DesktopIdentity = defaultDesktopIdentity(),
): Promise<SigninClaim | undefined> {
  try {
    const response = await sendSigned({
      credential,
      region,
      method: 'POST',
      path: SIGNIN_CLAIM_PATH,
      body: {},
      fetchImpl,
      identity,
    })
    return parseSigninClaim(await response.json())
  } catch (error) {
    throw new Error(`签到请求失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The day's key in the account's own time zone, `YYYY-MM-DD`. */
export function localDay(now = Date.now(), timezone: string = timezoneId()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    return formatter.format(new Date(now))
  } catch {
    return new Date(now).toISOString().slice(0, 10)
  }
}
