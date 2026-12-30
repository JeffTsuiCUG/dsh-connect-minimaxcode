/**
 * The desktop app's request signature.
 *
 * MiniMax Code's account API is not a plain bearer-token API. Every request
 * the desktop app sends carries a client-side signature — the `yy`,
 * `x-timestamp` and `x-signature` headers — and the daily check-in only
 * *grants* the day's points when the request carries it. A claim without the
 * signature is answered with a success-shaped body: a claim id, the day's
 * points, an expiry — and nothing is credited (issue #18).
 *
 * This module reproduces the app's own construction, because the digests are
 * taken over the exact strings the app assembles:
 *
 * - `x-timestamp` is the request time in **seconds**;
 * - `x-signature` is `md5(timestamp + salt + body)`;
 * - `yy` is `md5(encodeURIComponent(path?query) + '_' + body + md5(time) + 'ooui')`,
 *   where the time inside is the millisecond clock the query's `unix` carries;
 * - the query string is the app's own parameter table — device, version,
 *   language, screen — in the app's order, and the digest is taken over the
 *   assembled string, so a key moved or dropped changes the signature.
 *
 * The parameter table has **twenty-five** keys. Three of them are easy to
 * miss, because the app's own code drops them from the URL it finally sends
 * while still signing them: `user_id`, `op_ticket` and `token`. The digest is
 * taken over the table *before* that drop, so a signature built without them
 * never matches and the claim is answered but not credited.
 *
 * The literals below are the app's literals. They are not secrets of this
 * plugin: they are what a public desktop bundle puts on the wire, and the
 * plugin already reads the app's own login to call these endpoints at all.
 *
 * @module dsh-connect-minimaxcode/signing
 */

import { createHash, randomUUID } from 'node:crypto'
import os from 'node:os'
import type { MinimaxRegion } from './auth.ts'

/** The literal the app puts between the timestamp and the body. */
export const SIGNATURE_SALT = 'I*7Cf%WZ#S&%1RlZJ&C2'

/** The literal the app ends its `yy` pre-image with. */
export const YY_SUFFIX = 'ooui'

/** The app id the desktop build sends. */
export const DESKTOP_APP_ID = '3001'

/** The business id the desktop build sends. */
export const DESKTOP_BIZ_ID = '3'

/** The build number the desktop build sends. */
export const DESKTOP_VERSION_CODE = '22201'

/** The client the desktop build claims to be. */
export const DESKTOP_CLIENT = 'desktop'

/** The app version to claim when the installed one cannot be read. */
export const FALLBACK_DESKTOP_VERSION = '3.1.30'

/**
 * The host the desktop app itself talks to.
 *
 * The check-in endpoints are served here, and the signature is checked here:
 * a claim that carries it is credited, and one that does not is answered but
 * not credited. The account gateway answers the same paths, so it stays as the
 * fallback for a region whose desktop host is unreachable.
 */
export const MINIMAX_DESKTOP_HOSTS: Record<MinimaxRegion, string> = {
  cn: 'https://code.minimax.cn',
  io: 'https://code.minimax.io',
  com: 'https://code.minimax.io',
}

/** Who the request says it comes from: the parts the app reads from its own runtime. */
export interface DesktopIdentity {
  /** The install's identifier; the app keeps one per install. */
  uuid: string
  /** The session's device id: eight digits, new per session. */
  deviceId: string
  /** The app version, `3.1.30` and up. */
  desktopVersion: string
  /** The interface language the app resolved. */
  lang: 'zh' | 'en'
  /** `Windows`, `macOS`, `Linux` or `unknown`. */
  osName: string
  /** The app's embedded browser. */
  browserName: string
  /** The device's memory in gigabytes, as the app's browser reports it. */
  deviceMemory: number
  /** How many logical cores the machine has. */
  cpuCoreNum: number
  /** The browser's language tag. */
  browserLanguage: string
  /** The browser's platform tag. */
  browserPlatform: string
  /** The screen's width in pixels. */
  screenWidth: number
  /** The screen's height in pixels. */
  screenHeight: number
  /**
   * The account's user id.
   *
   * The app sends the id it resolved for the signed-in account; the upstream
   * does not require it to match anything — a request that carries `0` is
   * answered for the account the bearer token belongs to — so the plugin has
   * no need to know it and does not ask.
   */
  userId?: string
  /**
   * The one-time ticket the app carries when it has one.
   *
   * The app sends the literal `undefined` when it has none, and the digest is
   * taken over that literal, so it is spelled out here rather than left out.
   */
  opTicket?: string
  /**
   * The token the app carries on the wire.
   *
   * The app drops it from the URL it sends, but signs the table that still
   * holds it; the literal `null` is the app's "no token" spelling.
   */
  token?: string
}

/**
 * This process's identity.
 *
 * The app keeps its uuid in its own storage and its device id in its session;
 * a plugin has neither, so both are made once per process. A fresh uuid per
 * start is what a browser session gets too, so nothing upstream can require
 * the plugin's to be a particular one.
 */
const PROCESS_UUID = randomUUID()
const PROCESS_DEVICE_ID = String(1e7 + Math.floor(9e7 * Math.random()))

/** The identity this process signs with, with anything the caller knows filled in. */
export function defaultDesktopIdentity(overrides: Partial<DesktopIdentity> = {}): DesktopIdentity {
  const platform = process.platform
  const lang = overrides.lang ?? 'zh'
  return {
    uuid: PROCESS_UUID,
    deviceId: PROCESS_DEVICE_ID,
    desktopVersion: FALLBACK_DESKTOP_VERSION,
    lang,
    osName: platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : platform === 'linux' ? 'Linux' : 'unknown',
    browserName: 'Chrome',
    deviceMemory: 16,
    cpuCoreNum: Math.max(1, os.cpus()?.length ?? 1),
    browserLanguage: lang === 'zh' ? 'zh-CN' : 'en-US',
    browserPlatform: platform === 'win32' ? 'Win32' : platform === 'darwin' ? 'MacIntel' : 'Linux x86_64',
    screenWidth: 1536,
    screenHeight: 864,
    ...overrides,
  }
}

/** The digest the app takes, lowercase hexadecimal. */
export function md5(value: string): string {
  return createHash('md5').update(value, 'utf8').digest('hex')
}

/**
 * Encode one query value the way the app's serializer does.
 *
 * `URLSearchParams` is that serializer: it escapes what the app escapes and
 * leaves alone what the app leaves alone, and the digest is taken over the
 * result.
 */
function encodeFormValue(value: string): string {
  return new URLSearchParams({ v: value }).toString().slice(2)
}

/**
 * The app's query parameter table, in the app's order.
 *
 * Order matters: the `yy` digest is taken over the assembled string, so a
 * parameter moved or dropped changes the signature. The three keys the app
 * drops from the wire — `user_id`, `op_ticket` and `token` — are signed all
 * the same, so they are here too.
 */
export function desktopParams(time: number, identity: DesktopIdentity): Array<[string, string]> {
  return [
    ['device_platform', 'web'],
    ['biz_id', DESKTOP_BIZ_ID],
    ['app_id', DESKTOP_APP_ID],
    ['version_code', DESKTOP_VERSION_CODE],
    ['unix', String(time)],
    // The app's own arithmetic, in seconds: `getTimezoneOffset()` is minutes
    // behind UTC, so this is the offset east of UTC times sixty.
    ['timezone_offset', String(-60 * new Date(time).getTimezoneOffset())],
    ['is_desktop', '1'],
    ['desktop_version', identity.desktopVersion],
    ['sys_language', identity.lang],
    ['lang', identity.lang],
    ['uuid', identity.uuid],
    ['device_id', identity.deviceId],
    ['os_name', identity.osName],
    ['browser_name', identity.browserName],
    ['device_memory', String(identity.deviceMemory)],
    ['cpu_core_num', String(identity.cpuCoreNum)],
    ['browser_language', identity.browserLanguage],
    ['browser_platform', identity.browserPlatform],
    ['user_id', identity.userId ?? '0'],
    ['op_ticket', identity.opTicket ?? 'undefined'],
    ['screen_width', String(identity.screenWidth)],
    ['screen_height', String(identity.screenHeight)],
    ['token', identity.token ?? 'null'],
    ['client', DESKTOP_CLIENT],
  ]
}

/** What to sign. */
export interface SignedRequestInput {
  /** The path, without host and without query. */
  path: string
  /** The method the request is sent with. */
  method: 'GET' | 'POST'
  /** The request's own parameters, appended after the app's table. */
  query?: Record<string, string>
  /** The body, when the request has one. */
  body?: unknown
  /** The request clock in milliseconds; the app's is truncated to the second. */
  time?: number
  /** Who signs; this process's identity when it is left out. */
  identity?: DesktopIdentity
}

/** The signed request: where to send it, and what to put on it. */
export interface SignedRequest {
  /** The path with the app's query string. */
  pathWithQuery: string
  /** The headers the app's own interceptor adds. */
  headers: { yy: string; 'x-timestamp': string; 'x-signature': string }
}

/**
 * Sign one request the way the desktop app signs it.
 *
 * @returns The path with its query string, and the three signature headers.
 */
export function signDesktopRequest(input: SignedRequestInput): SignedRequest {
  const identity = input.identity ?? defaultDesktopIdentity()
  // The app's clock is the wall clock rounded down to the second: `Date.parse`
  // of a date's own string has no milliseconds in it.
  const time = input.time ?? Math.floor(Date.now() / 1000) * 1000
  const unixSeconds = Math.floor(time / 1000)
  const pairs: Array<[string, string]> = [
    ...desktopParams(time, identity),
    ...Object.entries(input.query ?? {}),
  ]
  const query = pairs
    .map(([key, value]) => `${encodeFormValue(key)}=${encodeFormValue(value)}`)
    .join('&')
  const pathWithQuery = `${input.path}?${query}`
  // The app signs the body it actually sends: a request without one signs the
  // empty string, and the `yy` pre-image always carries a body — `{}` when the
  // request has none.
  const hasBody = input.body !== undefined
  const bodyString = hasBody ? JSON.stringify(input.body) : ''
  const yyBody = input.method === 'POST' && hasBody ? bodyString : '{}'
  return {
    pathWithQuery,
    headers: {
      yy: md5(`${encodeURIComponent(pathWithQuery)}_${yyBody}${md5(String(time))}${YY_SUFFIX}`),
      'x-timestamp': String(unixSeconds),
      'x-signature': md5(`${unixSeconds}${SIGNATURE_SALT}${bodyString}`),
    },
  }
}
