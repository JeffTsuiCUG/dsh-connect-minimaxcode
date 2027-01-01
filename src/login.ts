/**
 * Signing in without the desktop app.
 *
 * The desktop app's only sign-in is the OAuth 2.0 device authorization grant
 * (RFC 8628). The plugin runs the same grant:
 *
 * 1. `POST /oauth2/device/code` asks for a device code. The answer carries a
 *    short `user_code` and the page where the person authorizes it.
 * 2. The person opens that page, signs in to their own MiniMax account, and
 *    approves the request.
 * 3. `POST /oauth2/token` is polled with the device code until the grant
 *    arrives.
 *
 * The plugin never sees a password and never sees a verification code: the
 * one human step happens in the person's own browser, on the account site.
 * PKCE is used, so a device code that leaks cannot be redeemed without the
 * verifier that never left this process.
 *
 * The token this produces is the same `mmoat_` token the desktop app holds.
 * The account endpoints need it, and the model gateway accepts it too — so
 * one sign-in is enough for models, credits and the daily grant.
 *
 * @module dsh-connect-minimaxcode/login
 */

import { createHash, randomBytes } from 'node:crypto'
import {
  MINIMAX_AUTH_HOSTS,
  MINIMAX_OAUTH_AUDIENCE,
  MINIMAX_OAUTH_CLIENT_ID,
  MINIMAX_OAUTH_SCOPES,
} from './credits.ts'
import type { MinimaxRegion } from './auth.ts'
import {
  pluginCredentialPath,
  readPluginCredential,
  withRefreshLock,
  writePluginCredential,
  type DeviceLoginSession,
  type PluginCredential,
} from './credentials.ts'

/** The endpoint that issues device codes. */
export const DEVICE_CODE_PATH = '/oauth2/device/code'

/** The endpoint that exchanges a device code for a token. */
export const TOKEN_PATH = '/oauth2/token'

/** The device authorization grant type. */
export const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

/** How a device login is going. */
export type DeviceLoginState =
  /** The person has not authorized it yet. */
  | { state: 'pending' }
  /** The authorization server asked the client to slow down. */
  | { state: 'slow-down' }
  /** The device code expired before the person authorized it. */
  | { state: 'expired'; message?: string }
  /** The person declined. */
  | { state: 'denied'; message?: string }
  /** The grant arrived. */
  | { state: 'signed-in'; credential: PluginCredential }

/**
 * Make a PKCE verifier and its S256 challenge.
 *
 * The verifier is 43 characters of base64url entropy, which is what RFC 7636
 * asks for, and it never leaves this process.
 */
export function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

/**
 * Ask for a device code.
 *
 * @returns The session the person authorizes, or `undefined` when the server
 *   would not issue one.
 */
export async function startDeviceLogin(
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<DeviceLoginSession | undefined> {
  const { verifier, challenge } = makePkce()
  const response = await fetchImpl(`${MINIMAX_AUTH_HOSTS[region]}${DEVICE_CODE_PATH}`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: MINIMAX_OAUTH_CLIENT_ID,
      scope: MINIMAX_OAUTH_SCOPES.join(' '),
      audience: MINIMAX_OAUTH_AUDIENCE,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }),
  })
  if (!response.ok) {
    throw new Error(`申请设备码失败: HTTP ${response.status}`)
  }
  const document = await response.json() as Record<string, unknown>
  const deviceCode = document.device_code
  const userCode = document.user_code
  const verificationUri = document.verification_uri
  if (typeof deviceCode !== 'string' || deviceCode.length === 0) {
    throw new Error('设备码响应里没有 device_code')
  }
  const expiresInSec = typeof document.expires_in === 'number' ? document.expires_in : 300
  const intervalSec = typeof document.interval === 'number' ? document.interval : 3
  return {
    deviceCode,
    codeVerifier: verifier,
    userCode: typeof userCode === 'string' ? userCode : '',
    verificationUri: typeof verificationUri === 'string' ? verificationUri : '',
    verificationUriComplete: typeof document.verification_uri_complete === 'string'
      ? document.verification_uri_complete
      : '',
    expiresAtMs: now + expiresInSec * 1000,
    // The interval is part of the server's answer, so it is carried along.
    ...({ intervalSec } as Record<string, unknown>),
  }
}

/** Read the token document the authorization server answers with. */
function readToken(document: unknown): { token: string; refreshToken?: string; expiresInSec?: number; scope?: string } | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const record = document as Record<string, unknown>
  const accessToken = record.access_token
  if (typeof accessToken !== 'string' || accessToken.length === 0) return undefined
  return {
    token: accessToken,
    refreshToken: typeof record.refresh_token === 'string' ? record.refresh_token : undefined,
    expiresInSec: typeof record.expires_in === 'number' ? record.expires_in : undefined,
    scope: typeof record.scope === 'string' ? record.scope : undefined,
  }
}

/**
 * Poll for the grant.
 *
 * The authorization server answers `400` while the person has not authorized
 * yet, with `authorization_pending` in the body; that is a normal answer, not
 * an error.
 */
export async function pollDeviceLogin(
  session: DeviceLoginSession,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<DeviceLoginState> {
  if (session.expiresAtMs !== 0 && session.expiresAtMs <= now) {
    return { state: 'expired', message: '设备码已过期，请重新发起登录' }
  }
  const response = await fetchImpl(`${MINIMAX_AUTH_HOSTS[region]}${TOKEN_PATH}`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: MINIMAX_OAUTH_CLIENT_ID,
      grant_type: DEVICE_CODE_GRANT,
      device_code: session.deviceCode,
      code_verifier: session.codeVerifier,
    }),
  })
  const text = await response.text()
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    document = undefined
  }
  if (response.ok) {
    const token = readToken(document)
    if (token === undefined) {
      return { state: 'expired', message: '登录响应里没有访问令牌' }
    }
    return {
      state: 'signed-in',
      credential: {
        schemaVersion: 1,
        clientId: MINIMAX_OAUTH_CLIENT_ID,
        scopes: [...MINIMAX_OAUTH_SCOPES],
        audience: MINIMAX_OAUTH_AUDIENCE,
        accessToken: token.token,
        refreshToken: token.refreshToken,
        expiresAtMs: token.expiresInSec === undefined ? undefined : now + token.expiresInSec * 1000,
        obtainedAtMs: now,
      },
    }
  }
  const error = typeof document === 'object' && document !== null
    ? (document as Record<string, unknown>).error
    : undefined
  const description = typeof document === 'object' && document !== null
    ? (document as Record<string, unknown>).error_description
    : undefined
  const message = typeof description === 'string' ? description : undefined
  if (error === 'authorization_pending') return { state: 'pending' }
  if (error === 'slow_down') return { state: 'slow-down' }
  if (error === 'expired_token') return { state: 'expired', message }
  if (error === 'access_denied') return { state: 'denied', message }
  return { state: 'expired', message: message ?? `登录失败: HTTP ${response.status}` }
}

/**
 * Exchange the stored refresh token for a fresh access token.
 *
 * The authorization server rotates the refresh token, so the new pair
 * replaces the old one wherever it is kept.
 */
export interface RefreshCredentialTarget {
  /** Read the account's current stored credential (not the snapshot passed in). */
  readCurrent?: () => Promise<PluginCredential | undefined>
  /** Persist the rotated credential while the renewal lock is still held. */
  writeNext?: (credential: PluginCredential) => Promise<void>
  /** The lock shared by every process renewing this account. */
  lockPath?: string
}

/**
 * The marker that tells the caller a credential can never be renewed again.
 *
 * The wording is stable on purpose: the caller decides what to do with a
 * refusal by looking for it, and a wording that changes with the upstream's
 * mood would make that decision unreliable.
 */
export const REFRESH_REFUSED_MARKER = 'refresh token 已失效'

/** What the authorization server said when it refused a renewal. */
export interface RefreshRefusal {
  /** The OAuth error code, when the body carried one. */
  code?: string
  /** The server's own description, when it sent one. */
  description?: string
  /**
   * Whether the credential can never be renewed again.
   *
   * Only a refusal that says the refresh token itself is spent is final.
   */
  permanent: boolean
  /** The HTTP status the refusal arrived with. */
  status: number
}

/**
 * Read a renewal refusal out of the server's answer.
 *
 * Only `invalid_grant` is final: it says the refresh token itself is spent,
 * revoked or expired, and no retry can bring it back. Every other code names
 * a condition that can pass — a server that is busy, a client that was
 * rejected for a moment, a body that was not JSON at all — and signing the
 * person out over one of those would throw away a working credential because
 * of a bad minute upstream.
 *
 * A refusal that carried no code and no description gives no reason to
 * believe it will pass either, so it is read as final: the upstream asked
 * for something the plugin cannot do again.
 *
 * @param body - The refusal body, when it could be read.
 * @param status - The HTTP status the refusal arrived with.
 * @returns The code, the description, and whether the refusal is final.
 */
export function classifyRefreshRefusal(body: unknown, status: number): RefreshRefusal {
  const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {}
  const code = typeof record.error === 'string' && record.error.length > 0 ? record.error : undefined
  const description = typeof record.error_description === 'string' && record.error_description.length > 0
    ? record.error_description
    : undefined
  const permanent = code === 'invalid_grant'
    || (code === undefined && description === undefined && (status === 400 || status === 401))
  return { code, description, permanent, status }
}

/** Read a refusal body, whether it is JSON or not. */
async function readRefusalBody(response: Response): Promise<unknown> {
  try {
    const text = await response.text()
    if (typeof text !== 'string' || text.trim() === '') return undefined
    return JSON.parse(text) as unknown
  } catch {
    // A body that is not JSON is still an answer, and one that cannot be read
    // at all says the same thing as a body with no code in it.
    return undefined
  }
}

export async function refreshPluginCredential(
  credential: PluginCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
  target?: RefreshCredentialTarget,
): Promise<PluginCredential> {
  if (credential.refreshToken === undefined) {
    throw new Error('没有可用于续期的 refresh token，请重新登录')
  }
  const refreshToken = credential.refreshToken
  const exchange = async (): Promise<PluginCredential> => {
    const response = await fetchImpl(`${MINIMAX_AUTH_HOSTS[region]}${TOKEN_PATH}`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: credential.clientId,
        scope: credential.scopes.join(' '),
        audience: credential.audience,
      }),
    })
    if (!response.ok) {
      const refusal = classifyRefreshRefusal(await readRefusalBody(response), response.status)
      if (refusal.permanent) {
        throw new Error(`续期失败: ${REFRESH_REFUSED_MARKER} (${refusal.code ?? 'invalid_grant'})`)
      }
      // The wording matters: a refusal that may pass must not read as a final
      // one, or the caller would drop a credential that still works.
      const said = refusal.code ?? refusal.description ?? `上游拒绝 (状态 ${refusal.status})`
      throw new Error(`续期暂时失败: ${said}`)
    }
    const token = readToken(await response.json())
    if (token === undefined) {
      throw new Error('续期响应里没有访问令牌')
    }
    const next: PluginCredential = {
      ...credential,
      accessToken: token.token,
      refreshToken: token.refreshToken ?? credential.refreshToken,
      expiresAtMs: token.expiresInSec === undefined ? undefined : now + token.expiresInSec * 1000,
      obtainedAtMs: now,
    }
    return next
  }
  // Keep the low-level exchange usable on its own, without touching disk.
  if (target === undefined) return exchange()
  const readCurrent = target.readCurrent ?? (() => readPluginCredential())
  const writeNext = target.writeNext ?? (next => writePluginCredential(next))
  const lockPath = target.lockPath ?? `${pluginCredentialPath()}.lock`
  return withRefreshLock(lockPath, async () => {
    // Another process or caller may have renewed this same account while we
    // waited. Re-read under the lock and reuse its answer rather than
    // presenting a refresh token that has already been consumed.
    const renewed = await readCurrent()
    // The account was signed out or removed while this call waited. Renewing
    // the snapshot now would only write a grant back for an account nobody owns.
    if (renewed === undefined) throw new Error('凭据已被移除，已取消续期')
    const changed = renewed.accessToken !== credential.accessToken
      || renewed.refreshToken !== credential.refreshToken
      || renewed.expiresAtMs !== credential.expiresAtMs
    if (changed && (renewed.obtainedAtMs ?? 0) >= (credential.obtainedAtMs ?? 0)) {
      return renewed
    }
    const next = await exchange()
    try {
      await writeNext(next)
    } catch {
      // The server has already rotated the token. Keep the new credential
      // usable; the writer retained its temporary file for recovery.
    }
    return next
  })
}
