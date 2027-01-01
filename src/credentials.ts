/**
 * The plugin's own credential and state.
 *
 * The desktop app signs in with the OAuth 2.0 device authorization grant
 * (RFC 8628): the app asks the authorization server for a device code, opens
 * the account page in the browser, and polls the token endpoint until the
 * person signed in. The plugin can run the same grant itself, which means the
 * plugin works on a machine where the desktop app was never installed, and
 * the only human step is the person signing in to their own account in their
 * own browser.
 *
 * What this module stores is deliberately *not* written into the desktop
 * app's files. The app keeps two files whose `generation` counters must stay
 * in step, and it treats a mismatch as "signed in somewhere else" and demands
 * a new sign-in; the plugin has no business writing there. So the plugin keeps
 * its own copy under the Harness home, next to the files the sibling desktop
 * connectors keep (`~/.dsh/.minimaxcode-auth.json`).
 *
 * @module dsh-connect-minimaxcode/credentials
 */

import { randomUUID } from 'node:crypto'
import { readFile, readdir, rename, rm, stat, open, writeFile, mkdir, utimes } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  MINIMAX_OAUTH_AUDIENCE,
  MINIMAX_OAUTH_CLIENT_ID,
  MINIMAX_OAUTH_SCOPES,
} from './credits.ts'
import type { MinimaxRegion } from './auth.ts'
import type { AccountCooldown } from './rotation.ts'

/** The file the plugin's own credential lives in. */
export const PLUGIN_CREDENTIAL_FILENAME = '.minimaxcode-auth.json'

/** The file the plugin's own settings and session live in. */
export const PLUGIN_STATE_FILENAME = '.minimaxcode-state.json'

/** The file the plugin's extra accounts live in, beside the primary credential. */
export const PLUGIN_ACCOUNTS_FILENAME = '.minimaxcode-accounts.json'

/** The account id that names the primary sign-in: the single credential file, or the desktop app's login. */
export const DEFAULT_ACCOUNT_ID = 'default'

/** The credential the plugin obtained for itself. */
export interface PluginCredential {
  /** The document's shape. */
  schemaVersion: number
  /** The OAuth client the token was issued to. */
  clientId: string
  /** The scopes the token carries. */
  scopes: string[]
  /** The audience the token was issued for. */
  audience: string
  /** The `mmoat_` bearer token. */
  accessToken: string
  /** The refresh token, when the server issued one. */
  refreshToken?: string
  /** Expiry in milliseconds since the epoch. */
  expiresAtMs?: number
  /** When the token was obtained, in milliseconds since the epoch. */
  obtainedAtMs?: number
}

/** A device login waiting for the person to authorize it. */
export interface DeviceLoginSession {
  /** The device code the token endpoint is polled with. */
  deviceCode: string
  /** The PKCE verifier that goes with the device code. */
  codeVerifier: string
  /** The code the person types on the account page. */
  userCode: string
  /** Where to authorize. */
  verificationUri: string
  /** Where to authorize, with the code filled in. */
  verificationUriComplete: string
  /** When the device code stops working, in milliseconds since the epoch. */
  expiresAtMs: number
}

/** The plugin's own settings. */
export interface PluginState {
  /** The document's shape. */
  schemaVersion: number
  /** Whether the plugin claims the daily grant on its own. */
  autoCheckin: boolean
  /**
   * Whether the balance shows in the composer.
   *
   * A display choice rather than a setting about the account: it changes
   * nothing upstream and nothing about what the plugin does, only whether
   * the balance is drawn beside the composer. It therefore takes effect at
   * once, with no draft to save — see the note on the settings below.
   */
  showPill?: boolean
  /**
   * Whether the composer shows the "generate a picture" entry.
   *
   * Off unless it is switched on. The entry puts a button in the tool row of
   * every composer this plugin reaches, and it is only useful to someone who
   * generates pictures from the conversation, so it is not drawn until it is
   * asked for. Like `showPill` it is a display choice: nothing upstream
   * changes, and it takes effect on the next status read.
   */
  showGenerateDock?: boolean
  /**
   * Whether the console is registered in the sidebar.
   *
   * Shown unless it is switched off. Turning it off removes both the
   * sidebar entry and the main-panel occupant, so no empty console entry is
   * left behind. Like `showPill` this is a display choice: nothing upstream
   * changes, and it takes effect on the next status read.
   */
  showPanel?: boolean
  /**
   * Which kind of generation the composer entry starts with.
   *
   * `image` is the default, which is what the entry did before it could
   * make videos. The choice is remembered, so the entry opens the way it was
   * left: like the display switches above it changes nothing upstream.
   */
  dockMode?: 'image' | 'video'
  /** Preferred default aspect ratio for direct image-model calls. */
  imageAspectRatio?: string
  /** Preferred default output area (`1K`/`2K`/`4K`) for direct image-model calls. */
  imageArea?: string
  /** The day the last claim happened, in the account's time zone. */
  lastClaimDay?: string
  /** When the last claim happened, in milliseconds since the epoch. */
  lastClaimAtMs?: number
  /** The points the last claim granted. */
  lastClaimPoints?: number
  /** A device login waiting to be authorized. */
  deviceLogin?: DeviceLoginSession
  /** A device login waiting to be authorized, adding a new account to the pool. */
  accountLogin?: DeviceLoginSession
  /** What the last claim answered, keyed by account id. */
  claims?: Record<string, AccountClaimRecord>
  /** Which account each request went to, and which ones are cooling down. */
  rotation?: RotationState
}

/**
 * What the plugin remembers about the pool's per-request choice.
 *
 * Kept beside the settings rather than in the accounts file: a single-account
 * installation never creates that file, and this record must not be the thing
 * that makes one appear.
 */
export interface RotationState {
  /** Cooldowns recorded per account id. */
  cooldowns?: Record<string, AccountCooldown>
  /**
   * Consecutive credential refusals per account id.
   *
   * One refusal can be a token that was rotated between the read and the
   * request, so an extra account is only treated as signed out after two in a
   * row. A success clears the count.
   */
  strikes?: Record<string, number>
  /** The account the most recent request was sent with, and why. */
  lastSelection?: { accountId: string; reason: string; atMs: number }
  /** The last few choices, newest first, so a switch can be seen after the fact. */
  recent?: Array<{ accountId: string; reason: string; atMs: number }>
}

/** What the plugin remembers about one account's last check-in. */
export interface AccountClaimRecord {
  /** The day the last claim happened, in the account's time zone. */
  lastClaimDay?: string
  /** When the last claim happened, in milliseconds since the epoch. */
  lastClaimAtMs?: number
  /** The points the last claim granted. */
  lastClaimPoints?: number
  /** Whether the last claim was credited, or the day was already claimed. */
  lastClaimResult?: number
  /**
   * Whether the credit ledger showed the grant this claim promised.
   *
   * A record written before the ledger check existed carries no value here,
   * and a missing value means *not confirmed*: those records were written by
   * a claim that answered as if it had been credited, which is the very
   * answer that may lie (issue #18). Such a day is still a day to claim.
   */
  confirmed?: boolean
  /**
   * Whether the upstream's own cycle says the day is taken.
   *
   * The cycle is the authority on whether a day is claimed — it is what the
   * person's own card shows — and it may say so before the credit ledger has
   * caught up with the points. Such a day is not claimed again, but it is
   * not confirmed either, so the ledger is asked again later.
   */
  claimed?: boolean
  /**
   * The credit lots already in the ledger when this claim was sent.
   *
   * Kept only while the grant is unconfirmed. A later status read compares the
   * ledger with this picture, so a grant that was already there cannot be
   * mistaken for the one this claim promised.
   */
  ledgerBefore?: Record<string, number>
}

/** One account held beside the primary one, signed in with its own credential. */
export interface StoredAccount {
  /** Stable identifier chosen by the plugin; never derived from the token. */
  id: string
  /** Optional display name; the card names an unlabelled account by its position. */
  label?: string
  /** When the account was added, in milliseconds since the epoch. */
  addedAtMs?: number
  /** The account's own credential. */
  credential: PluginCredential
  /** Whether the server refused the credential, so it needs a fresh sign-in. */
  needsLogin?: boolean
}

/** The file holding the extra accounts, and which account is selected. */
export interface AccountsDocument {
  /** The document's shape. */
  schemaVersion: number
  /** The selected account id; absent or `'default'` means the primary account. */
  activeId?: string
  /** Every extra account. */
  accounts: StoredAccount[]
  /**
   * Whether the pool picks the account with the most credits left, once a day.
   *
   * Off unless it is switched on: a pool of one has nothing to choose
   * between, and a pool of several usually wants the account a person
   * selected to stay in charge. The choice is made once per day and then
   * behaves like a manual switch — the per-request rotation still decides
   * which account takes the next request when the chosen one is refused.
   */
  autoSelect?: boolean
  /**
   * The day the pool last made that choice.
   *
   * The day is the account's own day, so the record and the upstream's notion
   * of a day cannot disagree by a few hours around midnight. A day that is
   * already recorded means the choice was made and must not be made again.
   */
  lastAutoSelectDay?: string
}

/**
 * The Harness home.
 *
 * The host resolves it the same way: the `DSH_HOME` environment variable when
 * it is set, otherwise `~/.dsh`. The plugin resolves it on its own rather
 * than importing the host's helper, so it also works in a plain command line
 * where the host's packages are not installed.
 */
export function dshHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.DSH_HOME
  return typeof override === 'string' && override.length > 0 ? override : join(homedir(), '.dsh')
}

/** Where the plugin's credential lives. */
export function pluginCredentialPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(dshHome(env), PLUGIN_CREDENTIAL_FILENAME)
}

/** Where the plugin's state lives. */
export function pluginStatePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(dshHome(env), PLUGIN_STATE_FILENAME)
}

/** Where the plugin's extra accounts live. */
export function pluginAccountsPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(dshHome(env), PLUGIN_ACCOUNTS_FILENAME)
}

/**
 * Codes a rename can fail with for as long as another process holds the
 * target open without delete sharing.
 */
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const ATOMIC_RENAME_ATTEMPTS = 16
const ATOMIC_RENAME_BASE_DELAY_MS = 25
const ATOMIC_RENAME_MAX_DELAY_MS = 300

/**
 * Rename over the target, retrying while Windows holds a lock on it.
 *
 * The temp name is unique per write, so two writers never share one file, but
 * the target itself can still be held open without delete sharing (an
 * antivirus scanner, the search indexer, a sync client, another reader). On
 * Windows that makes the rename fail with EPERM, EACCES or EBUSY for as long
 * as the handle lives — usually milliseconds to a few hundred. One attempt
 * turned that brief overlap into a failed state write, and because the write
 * that records a call outcome is fire-and-forget, the rejection escaped as an
 * unhandled rejection and took the whole host process down.
 *
 * So the rename is retried over a short bounded window. Only those three
 * codes retry, and only on Windows: on POSIX an EPERM/EACCES from rename is a
 * real answer (read-only directory), so it must fail immediately. Every other
 * code (ENOSPC, ENOENT, ...) is permanent and propagates on the first attempt.
 */
async function renameWithRetry(source: string, target: string): Promise<void> {
  const attempts = process.platform === 'win32' ? ATOMIC_RENAME_ATTEMPTS : 1
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(source, target)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= attempts || typeof code !== 'string' || !TRANSIENT_RENAME_CODES.has(code)) throw error
      await new Promise((resolve) => setTimeout(resolve, Math.min(ATOMIC_RENAME_BASE_DELAY_MS * attempt, ATOMIC_RENAME_MAX_DELAY_MS)))
    }
  }
}

interface WritePrivateOptions {
  /** Keep the temporary file when replacement fails: it may hold the only rotated credential. */
  preserveTemporaryOnFailure?: boolean
}

/** Write a document atomically, readable by its owner only. */
async function writePrivate(path: string, payload: unknown, options: WritePrivateOptions = {}): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  try {
    await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
    await renameWithRetry(temporary, path)
  } catch (error) {
    if (options.preserveTemporaryOnFailure === true) throw error
    try {
      await rm(temporary, { force: true })
    } catch {
      /* surface the original write failure */
    }
    throw error
  }
}

/** Parse a single credential document, refusing anything that is not one. */
export function parsePluginCredential(document: unknown): PluginCredential | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const record = document as Record<string, unknown>
  const accessToken = record.accessToken
  if (typeof accessToken !== 'string' || accessToken.length === 0) return undefined
  const expiresAtMs = typeof record.expiresAtMs === 'number' ? record.expiresAtMs : undefined
  return {
    schemaVersion: typeof record.schemaVersion === 'number' ? record.schemaVersion : 1,
    clientId: typeof record.clientId === 'string' ? record.clientId : MINIMAX_OAUTH_CLIENT_ID,
    scopes: Array.isArray(record.scopes) ? record.scopes.filter((s): s is string => typeof s === 'string') : [...MINIMAX_OAUTH_SCOPES],
    audience: typeof record.audience === 'string' ? record.audience : MINIMAX_OAUTH_AUDIENCE,
    accessToken,
    refreshToken: typeof record.refreshToken === 'string' ? record.refreshToken : undefined,
    expiresAtMs,
    obtainedAtMs: typeof record.obtainedAtMs === 'number' ? record.obtainedAtMs : undefined,
  }
}

/** Read one credential document, or nothing when it is missing or unreadable. */
async function readCredentialDocument(path: string): Promise<PluginCredential | undefined> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return undefined
  }
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return undefined
  }
  return parsePluginCredential(document)
}

/**
 * Read the plugin's own credential.
 *
 * A renewal whose rename kept failing leaves the rotated grant in a unique
 * temporary file beside the credential. The old refresh token has already
 * been consumed upstream, so replaying the old document would lose the
 * whole session. Adopt the newer temporary document and finish the rename
 * when the destination becomes writable again.
 */
export async function readPluginCredential(
  env: NodeJS.ProcessEnv = process.env,
): Promise<PluginCredential | undefined> {
  const path = pluginCredentialPath(env)
  const current = await readCredentialDocument(path)
  if (current === undefined) return undefined
  let names: string[]
  try {
    names = await readdir(dirname(path))
  } catch {
    return current
  }
  const prefix = `${basename(path)}.tmp`
  let pending: { path: string; credential: PluginCredential } | undefined
  for (const name of names) {
    if (name !== prefix && !name.startsWith(`${prefix}-`)) continue
    const candidate = await readCredentialDocument(join(dirname(path), name))
    if (candidate === undefined) continue
    if ((candidate.obtainedAtMs ?? 0) <= (current.obtainedAtMs ?? 0)) continue
    if (pending === undefined || (candidate.obtainedAtMs ?? 0) > (pending.credential.obtainedAtMs ?? 0)) {
      pending = { path: join(dirname(path), name), credential: candidate }
    }
  }
  if (pending === undefined) return current
  try {
    await rename(pending.path, path)
  } catch {
    /* still locked: the newer credential is usable and will be retried next read */
  }
  return pending.credential
}

/** How often a live holder refreshes its lock, and when an unrefreshed lock is abandoned. */
const REFRESH_LOCK_HEARTBEAT_MS = 10_000
const REFRESH_LOCK_STALE_MS = 30_000

async function readLockOwner(lockPath: string): Promise<string | undefined> {
  try {
    const owner = (await readFile(lockPath, 'utf8')).trim()
    return owner.length > 0 ? owner : undefined
  } catch {
    return undefined
  }
}

function lockHolderIsAlive(owner: string): boolean {
  const pid = Number.parseInt(owner.slice(0, owner.indexOf(':')), 10)
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function touchRefreshLock(lockPath: string, owner: string): Promise<void> {
  try {
    if (await readLockOwner(lockPath) !== owner) return
    const now = new Date()
    await utimes(lockPath, now, now)
  } catch {
    /* the lock was released or reclaimed while this heartbeat was in flight */
  }
}

/**
 * Hold one renewal lock across processes.
 *
 * The desktop app and a `dsh web` instance can share one DSH home. Refresh
 * tokens rotate on every renewal, so two renewals of the same account must
 * not overlap: the second would present a token the first just consumed.
 * The lock file names its owner; a slow renewal keeps its heartbeat fresh,
 * and a lock left by a dead process is reclaimed without a restart.
 */
export async function withRefreshLock<T>(lockPath: string, run: () => Promise<T>): Promise<T> {
  await mkdir(dirname(lockPath), { recursive: true })
  const owner = `${process.pid}:${randomUUID()}`
  // Leave enough time for a dead holder's lock to become stale and be reclaimed.
  const deadline = Date.now() + REFRESH_LOCK_STALE_MS + 5_000
  for (;;) {
    let handle
    try {
      handle = await open(lockPath, 'wx', 0o600)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      let stale = false
      try {
        const info = await stat(lockPath)
        if (Date.now() - info.mtimeMs > REFRESH_LOCK_STALE_MS) {
          const holder = await readLockOwner(lockPath)
          // A blocked event loop can pause the heartbeat. Never take a lock
          // from a process that is still alive; only a dead holder's lock is abandoned.
          stale = holder === undefined || !lockHolderIsAlive(holder)
        }
      } catch {
        continue // released between open and stat: try to take it now
      }
      if (stale) {
        try {
          await rm(lockPath, { force: true })
        } catch {
          /* another waiter reclaimed it first */
        }
        continue
      }
      if (Date.now() > deadline) throw new Error('续期正在另一个进程中进行，请稍后重试')
      await new Promise(resolve => setTimeout(resolve, 80))
      continue
    }
    let initialized = false
    let heartbeat: ReturnType<typeof setInterval> | undefined
    try {
      await handle.writeFile(owner, 'utf8')
      initialized = true
      heartbeat = setInterval(() => { void touchRefreshLock(lockPath, owner) }, REFRESH_LOCK_HEARTBEAT_MS)
      heartbeat.unref()
      return await run()
    } finally {
      if (heartbeat !== undefined) clearInterval(heartbeat)
      try {
        await handle.close()
      } finally {
        // Only remove the lock this call created, never a successor's.
        if (!initialized || await readLockOwner(lockPath) === owner) await rm(lockPath, { force: true })
      }
    }
  }
}

/** Write the plugin's own credential. */
export async function writePluginCredential(
  credential: PluginCredential,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await writePrivate(pluginCredentialPath(env), credential, { preserveTemporaryOnFailure: true })
}

/**
 * Remove the plugin's own credential, which is what signing out means.
 * A rotated grant stranded in a temporary file is still a credential and
 * must leave with it.
 */
export async function deletePluginCredential(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const path = pluginCredentialPath(env)
  await rm(path, { force: true })
  let names: string[]
  try {
    names = await readdir(dirname(path))
  } catch {
    return
  }
  const prefix = `${basename(path)}.tmp`
  await Promise.all(names
    .filter(name => name === prefix || name.startsWith(`${prefix}-`))
    .map(name => rm(join(dirname(path), name), { force: true })))
}

/** An empty pool: what a machine that never added an account reads. */
export function emptyAccountsDocument(): AccountsDocument {
  return { schemaVersion: 1, accounts: [] }
}

/** Read the extra accounts, refusing any entry that is not a whole account. */
export async function readAccountsDocument(env: NodeJS.ProcessEnv = process.env): Promise<AccountsDocument> {
  let text: string
  try {
    text = await readFile(pluginAccountsPath(env), 'utf8')
  } catch {
    return emptyAccountsDocument()
  }
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return emptyAccountsDocument()
  }
  if (typeof document !== 'object' || document === null) return emptyAccountsDocument()
  const record = document as Record<string, unknown>
  const accounts: StoredAccount[] = []
  if (Array.isArray(record.accounts)) {
    for (const entry of record.accounts) {
      if (typeof entry !== 'object' || entry === null) continue
      const value = entry as Record<string, unknown>
      const id = value.id
      // `default` names the primary account, so an extra account may not take it.
      if (typeof id !== 'string' || id.length === 0 || id === DEFAULT_ACCOUNT_ID) continue
      const credential = parsePluginCredential(value.credential)
      if (credential === undefined) continue
      accounts.push({
        id,
        ...(typeof value.label === 'string' && value.label.length > 0 ? { label: value.label } : {}),
        ...(typeof value.addedAtMs === 'number' ? { addedAtMs: value.addedAtMs } : {}),
        credential,
        ...(value.needsLogin === true ? { needsLogin: true } : {}),
      })
    }
  }
  const activeId = typeof record.activeId === 'string' && record.activeId.length > 0 ? record.activeId : undefined
  const autoSelect = record.autoSelect === true
  const lastAutoSelectDay = typeof record.lastAutoSelectDay === 'string' && record.lastAutoSelectDay.length > 0
    ? record.lastAutoSelectDay
    : undefined
  return {
    schemaVersion: typeof record.schemaVersion === 'number' ? record.schemaVersion : 1,
    ...(activeId === undefined ? {} : { activeId }),
    ...(autoSelect ? { autoSelect: true } : {}),
    ...(lastAutoSelectDay === undefined ? {} : { lastAutoSelectDay }),
    accounts,
  }
}

/** Write the extra accounts, readable by their owner only. */
export async function writeAccountsDocument(
  document: AccountsDocument,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await writePrivate(pluginAccountsPath(env), {
    schemaVersion: document.schemaVersion,
    ...(document.activeId === undefined ? {} : { activeId: document.activeId }),
    ...(document.autoSelect === true ? { autoSelect: true } : {}),
    ...(document.lastAutoSelectDay === undefined ? {} : { lastAutoSelectDay: document.lastAutoSelectDay }),
    accounts: document.accounts,
  })
}

/** Read the plugin's own state. */
export async function readPluginState(env: NodeJS.ProcessEnv = process.env): Promise<PluginState> {
  let text: string
  try {
    text = await readFile(pluginStatePath(env), 'utf8')
  } catch {
    return { schemaVersion: 1, autoCheckin: false }
  }
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return { schemaVersion: 1, autoCheckin: false }
  }
  if (typeof document !== 'object' || document === null) return { schemaVersion: 1, autoCheckin: false }
  const record = document as Record<string, unknown>
  const deviceLogin = parseDeviceLoginSession(record.deviceLogin)
  const accountLogin = parseDeviceLoginSession(record.accountLogin)
  const claims = parseAccountClaims(record.claims)
  const rotation = parseRotation(record.rotation)
  return {
    schemaVersion: typeof record.schemaVersion === 'number' ? record.schemaVersion : 1,
    autoCheckin: record.autoCheckin === true,
    ...(typeof record.showPill === 'boolean' ? { showPill: record.showPill } : {}),
    ...(typeof record.showGenerateDock === 'boolean' ? { showGenerateDock: record.showGenerateDock } : {}),
    ...(typeof record.showPanel === 'boolean' ? { showPanel: record.showPanel } : {}),
    ...(record.dockMode === 'image' || record.dockMode === 'video' ? { dockMode: record.dockMode } : {}),
    ...(typeof record.imageAspectRatio === 'string' && record.imageAspectRatio.length > 0
      ? { imageAspectRatio: record.imageAspectRatio }
      : {}),
    ...(typeof record.imageArea === 'string' && record.imageArea.length > 0
      ? { imageArea: record.imageArea }
      : {}),
    lastClaimDay: typeof record.lastClaimDay === 'string' ? record.lastClaimDay : undefined,
    lastClaimAtMs: typeof record.lastClaimAtMs === 'number' ? record.lastClaimAtMs : undefined,
    lastClaimPoints: typeof record.lastClaimPoints === 'number' ? record.lastClaimPoints : undefined,
    deviceLogin,
    ...(accountLogin === undefined ? {} : { accountLogin }),
    ...(claims === undefined ? {} : { claims }),
    ...(rotation === undefined ? {} : { rotation }),
  }
}

/** Parse a pending device login, refusing anything that is not a session. */
function parseDeviceLoginSession(session: unknown): DeviceLoginSession | undefined {
  if (typeof session !== 'object' || session === null) return undefined
  const value = session as Record<string, unknown>
  if (typeof value.deviceCode !== 'string' || typeof value.codeVerifier !== 'string') return undefined
  return {
    deviceCode: value.deviceCode,
    codeVerifier: value.codeVerifier,
    userCode: typeof value.userCode === 'string' ? value.userCode : '',
    verificationUri: typeof value.verificationUri === 'string' ? value.verificationUri : '',
    verificationUriComplete: typeof value.verificationUriComplete === 'string' ? value.verificationUriComplete : '',
    expiresAtMs: typeof value.expiresAtMs === 'number' ? value.expiresAtMs : 0,
  }
}

/** Parse the per-account check-in record, dropping entries that carry no day. */
function parseAccountClaims(value: unknown): Record<string, AccountClaimRecord> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const claims: Record<string, AccountClaimRecord> = {}
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    if (typeof record.lastClaimDay !== 'string' && typeof record.lastClaimAtMs !== 'number') continue
    const ledgerBefore = parseClaimLedgerBefore(record.ledgerBefore)
    claims[id] = {
      ...(typeof record.lastClaimDay === 'string' ? { lastClaimDay: record.lastClaimDay } : {}),
      ...(typeof record.lastClaimAtMs === 'number' ? { lastClaimAtMs: record.lastClaimAtMs } : {}),
      ...(typeof record.lastClaimPoints === 'number' ? { lastClaimPoints: record.lastClaimPoints } : {}),
      ...(typeof record.lastClaimResult === 'number' ? { lastClaimResult: record.lastClaimResult } : {}),
      ...(typeof record.confirmed === 'boolean' ? { confirmed: record.confirmed } : {}),
      ...(typeof record.claimed === 'boolean' ? { claimed: record.claimed } : {}),
      ...(ledgerBefore === undefined ? {} : { ledgerBefore }),
    }
  }
  return Object.keys(claims).length === 0 ? undefined : claims
}

/**
 * Parse the pre-claim ledger picture kept beside an unconfirmed claim.
 *
 * An empty picture is valid and means the ledger had no lots before the
 * claim. A partly malformed picture is dropped whole: ignoring only the bad
 * entries could make an old grant look new.
 */
function parseClaimLedgerBefore(value: unknown): Record<string, number> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const entries = Object.entries(value as Record<string, unknown>)
  if (!entries.every(([key, granted]) => key.length > 0 && typeof granted === 'number' && Number.isFinite(granted) && granted >= 0)) {
    return undefined
  }
  return Object.fromEntries(entries) as Record<string, number>
}

/**
 * Parse the rotation record, dropping anything that is not one.
 *
 * A cooldown without a future deadline or a known kind is worthless, so it is
 * dropped rather than trusted; the selection then simply starts from the
 * account the person selected, which is the phase-one behaviour.
 */
function parseRotation(value: unknown): RotationState | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const cooldowns: Record<string, AccountCooldown> = {}
  const rawCooldowns = record.cooldowns
  if (typeof rawCooldowns === 'object' && rawCooldowns !== null && !Array.isArray(rawCooldowns)) {
    for (const [id, entry] of Object.entries(rawCooldowns as Record<string, unknown>)) {
      if (typeof entry !== 'object' || entry === null) continue
      const cooldown = entry as Record<string, unknown>
      if (typeof cooldown.untilMs !== 'number' || typeof cooldown.atMs !== 'number') continue
      if (typeof cooldown.kind !== 'string') continue
      cooldowns[id] = { untilMs: cooldown.untilMs, atMs: cooldown.atMs, kind: cooldown.kind as AccountCooldown['kind'] }
    }
  }
  const strikes: Record<string, number> = {}
  const rawStrikes = record.strikes
  if (typeof rawStrikes === 'object' && rawStrikes !== null && !Array.isArray(rawStrikes)) {
    for (const [id, entry] of Object.entries(rawStrikes as Record<string, unknown>)) {
      if (typeof entry === 'number' && entry > 0) strikes[id] = entry
    }
  }
  const lastSelection = parseSelection(record.lastSelection)
  const recent: NonNullable<RotationState['recent']> = []
  if (Array.isArray(record.recent)) {
    for (const entry of record.recent) {
      const selection = parseSelection(entry)
      if (selection !== undefined) recent.push(selection)
    }
  }
  const hasSomething = Object.keys(cooldowns).length > 0
    || Object.keys(strikes).length > 0
    || lastSelection !== undefined
    || recent.length > 0
  if (!hasSomething) return undefined
  return {
    ...(Object.keys(cooldowns).length === 0 ? {} : { cooldowns }),
    ...(Object.keys(strikes).length === 0 ? {} : { strikes }),
    ...(lastSelection === undefined ? {} : { lastSelection }),
    ...(recent.length === 0 ? {} : { recent }),
  }
}

/** One recorded choice, refused unless it names an account and a time. */
function parseSelection(value: unknown): { accountId: string; reason: string; atMs: number } | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.accountId !== 'string' || record.accountId.length === 0) return undefined
  if (typeof record.atMs !== 'number') return undefined
  return {
    accountId: record.accountId,
    reason: typeof record.reason === 'string' ? record.reason : 'active',
    atMs: record.atMs,
  }
}

/** Write the plugin's own state. */
export async function writePluginState(
  state: PluginState,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await writePrivate(pluginStatePath(env), state)
}

/** Whether the credential is close enough to expiry to be worth refreshing. */
export function credentialNeedsRefresh(credential: PluginCredential, now = Date.now()): boolean {
  if (credential.expiresAtMs === undefined) return false
  return credential.expiresAtMs - now <= 2 * 60 * 1000
}

/** The credential in the shape the account endpoints expect. */
export function toOAuthCredential(credential: PluginCredential) {
  return {
    token: credential.accessToken,
    refreshToken: credential.refreshToken,
    expiresAtMs: credential.expiresAtMs,
    clientId: credential.clientId,
    scopes: credential.scopes,
    audience: credential.audience,
  }
}

/** The region a plugin credential belongs to; the plugin is CN-only today. */
export const PLUGIN_CREDENTIAL_REGION: MinimaxRegion = 'cn'
