/**
 * MiniMax Code models for DeepSeek Harness.
 *
 * Registers one provider, `minimaxcode`, that serves the models the signed-in
 * MiniMax Code desktop app has access to. Streaming, tool calls, and
 * permissions stay Harness-owned; this plugin only supplies the route and the
 * catalog.
 *
 * @module dsh-connect-minimaxcode
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: it brings in the `attachments` Context augmentation, which is
// what makes `ctx.get('attachments')` a typed read.
import type {} from '@deepseek-ai/dsh-attachment'
// Type-only: pulls in the `webServer` Context augmentation this file relies on.
import type { WebServer } from '@deepseek-ai/dsh-host-webserver'
import {
  bearerToken,
  expiresInMs,
  expiryLevel,
  MINIMAX_REGIONS,
  readCredential,
  type Credential,
  type MinimaxRegion,
} from './auth.ts'
import { MinimaxCatalog } from './catalog.ts'
import { createMinimaxCodeAdapter } from './adapter.ts'
import { loadAdvisorDeps, mountAdvisor, type AdvisorDeps, type AdvisorHandle } from './advisor/index.ts'
import { imageInputHooks } from './image-input.ts'
import {
  DEFAULT_IMAGE_AREA,
  DEFAULT_IMAGE_ASPECT_RATIO,
  materializeGeneratedImages,
  normalizeAspectRatio,
  normalizeImageArea,
} from './image-model.ts'
import { classifyFailure, cooldownFor } from './failure.ts'
import { cooldownForKind, pickAccount, pickRichestAccount, type AccountBalance, type RotationPick } from './rotation.ts'
import type { CallOutcome } from './adapter.ts'
import { MINIMAX_ACTION_PATH, MINIMAX_CAPABILITY_PATH, MINIMAX_GENERATE_PATH, MINIMAX_STATUS_PATH, isLoopback, statusDocument, type AccountStatus, type ActivityStatus, type CreditStatus, type DiagnosticsStatus, type ModelStatus, type PlanStatus, type PreferenceStatus, type RateLimitStatus, type ResetCardStatus, type StatusDeps, type UsageStatus, type UsageProfileStatus, type SigninStatus, type LoginStatus } from './status-route.ts'
import {
  GenerationError,
  IMAGE_AREAS,
  IMAGE_ASPECT_RATIOS,
  IMAGE_MODELS,
  MINIMAX_API_HOSTS,
  VIDEO_DURATIONS,
  VIDEO_MODEL_OPTIONS,
  VIDEO_MODELS,
  VIDEO_RATIOS,
  VIDEO_RESOLUTIONS,
  downloadImage,
  generateImages,
  queryVideoTask,
  startVideoTask,
  VIDEO_MODEL,
} from './generation.ts'
import {
  MiniMaxWebFetchProvider,
  MiniMaxWebSearchProvider,
  type MiniMaxWebDeps,
  type WebRuntimeFace,
} from './web.ts'
import { MINIMAX_ACCOUNT_HOSTS, MinimaxCredits, ensureOAuthCredential, fetchCreditSummary, setCreditFallback, setCreditFirstForHighCost, useResetCard, type OAuthCredential, type OAuthState } from './credits.ts'
import { GRANT_WINDOW_MS, fetchCreditLots, grantAppeared, grantAppearedSince, snapshotCreditLots, type CreditLotSnapshot } from './credits.ts'
import { MINIMAX_GATEWAYS } from './auth.ts'
import { createSigninClock } from './signin-clock.ts'
import { localDayStartMs } from './timezone.ts'
import {
  credentialNeedsRefresh,
  DEFAULT_ACCOUNT_ID,
  deletePluginCredential as deleteStoredPluginCredential,
  pluginAccountsPath,
  pluginCredentialPath,
  readAccountsDocument as readStoredAccountsDocument,
  readPluginCredential as readStoredPluginCredential,
  readPluginState as readStoredPluginState,
  toOAuthCredential,
  withRefreshLock,
  writeAccountsDocument as writeStoredAccountsDocument,
  writePluginCredential as writeStoredPluginCredential,
  writePluginState as writeStoredPluginState,
  type AccountClaimRecord,
  type AccountsDocument,
  type PluginCredential,
  type PluginState,
  type StoredAccount,
} from './credentials.ts'
import { pollDeviceLogin, refreshPluginCredential, startDeviceLogin, REFRESH_REFUSED_MARKER } from './login.ts'
import {
  SIGNIN_CLAIM_RESULT,
  SIGNIN_DAY_STATUS,
  claimConfirmed,
  claimRecordAwaitsLedger,
  claimRecordEndsDay,
  claimSignin,
  fetchSigninPanel,
  localDay,
  timezoneId,
  type SigninClaim,
  type SigninPanel,
} from './signin.ts'
import { UsageMeter } from './usage.ts'

export { MINIMAXCODE_PROVIDER_ID, MinimaxCatalog, parseCatalog, FALLBACK_MODELS } from './catalog.ts'
export type { CatalogModel, CatalogSource } from './catalog.ts'
export {
  MinimaxCredits,
  ensureOAuthCredential,
  fetchCreditSummary,
  fetchMembershipDocument,
  fetchRateLimitWindows,
  fetchResetCards,
  parseCreditSummary,
  parsePlanSummary,
  parseOAuthDocument,
  parseRateLimitWindows,
  parseResetCards,
  readDesktopAuthState,
  readOAuthCredential,
  MEMBERSHIP_PATH,
  MINIMAX_OAUTH_CLIENT_ID,
  REMAINS_PERCENT_PATH,
  RESET_CARD_LIST_PATH,
  type CreditSummary,
  type DesktopAuthState,
  type OAuthCredential,
  type PlanSummary,
  type OAuthState,
  type RateLimitWindows,
  type ResetCard,
} from './credits.ts'
export { EMPTY_USAGE, MODEL_PRICES, UsageMeter, estimateCny, priceFor, type ModelUsage } from './usage.ts'
export {
  DEFAULT_ACCOUNT_ID,
  PLUGIN_ACCOUNTS_FILENAME,
  PLUGIN_CREDENTIAL_FILENAME,
  PLUGIN_STATE_FILENAME,
  deletePluginCredential,
  dshHome,
  parsePluginCredential,
  pluginAccountsPath,
  pluginCredentialPath,
  pluginStatePath,
  readAccountsDocument,
  readPluginCredential,
  readPluginState,
  writeAccountsDocument,
  writePluginCredential,
  writePluginState,
  type AccountClaimRecord,
  type AccountsDocument,
  type PluginCredential,
  type PluginState,
  type StoredAccount,
} from './credentials.ts'
export {
  DEVICE_CODE_GRANT,
  DEVICE_CODE_PATH,
  makePkce,
  pollDeviceLogin,
  refreshPluginCredential,
  startDeviceLogin,
  type DeviceLoginState,
} from './login.ts'
export {
  SIGNIN_CLAIM_PATH,
  SIGNIN_CLAIM_RESULT,
  SIGNIN_CYCLE_DAYS,
  SIGNIN_DAY_STATUS,
  SIGNIN_PANEL_PATH,
  claimConfirmed,
  claimSignin,
  fetchSigninPanel,
  localDay,
  parseSigninClaim,
  parseSigninPanel,
  timezoneId,
  type SigninClaim,
  type SigninDay,
  type SigninPanel,
} from './signin.ts'
export {
  MINIMAX_AUTH_FILENAME,
  MINIMAX_DATA_DIR,
  MINIMAX_GATEWAYS,
  MINIMAX_REGIONS,
  authPath,
  bearerToken,
  chatBaseUrl,
  catalogUrl,
  dataDir,
  daysRemaining,
  decodeClaims,
  expiresInMs,
  expiryLevel,
  parseAuthDocument,
  readCredential,
} from './auth.ts'
export type { AuthState, Credential, MinimaxRegion, TokenClaims } from './auth.ts'
export { MINIMAX_ACTION_PATH, MINIMAX_STATUS_PATH, statusDocument } from './status-route.ts'
export type { StatusDocument } from './status-route.ts'
export { MINIMAX_STREAM_IDLE_TIMEOUT_MS, createMinimaxCodeAdapter } from './adapter.ts'
export {
  DEFAULT_IMAGE_AREA,
  DEFAULT_IMAGE_ASPECT_RATIO,
  IMAGE_MODEL_SPECS,
  MINIMAX_IMAGES_DIRNAME,
  buildAuxiliaryReply,
  detectAuxiliaryPurpose,
  extractImagePrompt,
  formatImageResponseMarkdown,
  isImageGenerationModel,
  listImageModels,
  materializeGeneratedImages,
  normalizeAspectRatio,
  normalizeImageArea,
  parseImagePromptDirectives,
  resolveCanonicalImageModelId,
  resolveImageModelInfo,
  saveImageToLocalDir,
  streamImageModelCall,
  stripInjectedBlocks,
} from './image-model.ts'

/** Loader entry name; also the id the bundle patch inserts. */
/**
 * Whether a message says the server refused the credential itself.
 *
 * The account and catalog endpoints answer a revoked or unknown bearer with
 * `401`, and the only place that surfaces is the message the request layer
 * built. Matching the status code rather than the wording keeps this working
 * whatever language the message is written in.
 */
const isUnauthorized = (message: string | undefined): boolean =>
  message !== undefined && /\bHTTP 401\b/.test(message)

/**
 * Whether a failed refresh means the credential can never be used again.
 *
 * A credential that carries no refresh token can never be renewed at all, and
 * a renewal the server refused with `invalid_grant` says the refresh token
 * itself is spent. Both are final. Everything else is not: a busy server, a
 * dropped connection or a refusal that named no reason at all may still pass
 * on the next attempt, and throwing the credential away over one of those
 * would sign the person out for a bad minute upstream.
 *
 * The status alone no longer decides. The authorization server answers a
 * spent refresh token with `400`, and it also answers a busy one with `400`,
 * and only the error code tells the two apart.
 */
const isRefreshRefused = (message: string): boolean =>
  message.includes('没有可用于续期的 refresh token') || message.includes(REFRESH_REFUSED_MARKER)

/** A fresh, opaque id for a new account in the pool, distinct from every id already taken. */
function newAccountId(existing: AccountsDocument): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = `acct_${randomUUID().slice(0, 8)}`
    if (!existing.accounts.some(account => account.id === id)) return id
  }
  return `acct_${randomUUID()}`
}

const name = 'dsh-connect-minimaxcode'

/** Services this plugin needs before it can serve anything. */
const inject = ['llm']

export { inject, name }

/** Which gateway a given account should be served from. */
function pickRegion(preferred: string | undefined): MinimaxRegion {
  if (preferred !== undefined && (MINIMAX_REGIONS as readonly string[]).includes(preferred)) {
    return preferred as MinimaxRegion
  }
  return 'cn'
}

/**
 * How often the card may pull a fresh catalog.
 *
 * Upstream publishes a TTL beside the catalog answer — 300 seconds as of
 * 2026-12-03 — and the plugin keeps the list for as long as upstream says it
 * may. This value is the floor used when upstream states none, so a catalog
 * that carries no TTL is still not read on every poll.
 */
const CATALOG_TTL_MS = 5 * 60 * 1000

/** How often a catalog that is not live may be read again. */
const CATALOG_RETRY_MS = 30 * 1000

/**
 * How often the account's credit balance may be re-read.
 *
 * The balance is a live counter upstream, but it is an account-wide value:
 * reading it too often buys nothing except load on the account API.
 */
const CREDIT_TTL_MS = 30 * 1000

/**
 * How often the check-in cycle may be re-read.
 *
 * The cycle changes once a day, so reading it as often as the balance is
 * read would buy nothing but load on the account API.
 */
const SIGNIN_TTL_MS = 5 * 60 * 1000

/**
 * A claim the upstream has recorded but whose grant the ledger has not shown
 * yet. It is not a failure of the claim and not a confirmed grant: say what
 * is still missing and when the plugin will look again.
 */
const PENDING_CLAIM_MESSAGE = '签到已登记，额度明细暂未显示今天的入账；插件会继续核对（约每半小时一次），稍后刷新页面查看'

/** What one claim attempt left behind, for the action route to report. */
type ClaimAttempt =
  | { kind: 'answered'; claim: SigninClaim; outcome: 'credited' | 'already' | 'unconfirmed' }
  | { kind: 'pending' }
  | { kind: 'failed' }

/**
 * What a profile may configure about this plugin.
 *
 * Read from the loader's own config — the `config:` block a profile's
 * `cordis.patch.yml` attaches to this plugin's entry — rather than from the
 * plugin's state file, which is written by the card and never read back at
 * start.
 */
export interface MinimaxCodeConfig {
  /** Offer the advisor tool while signed in. Off unless set. */
  advisor?: boolean
  /** Model the advisor consults; defaults to `MiniMax-M4`. */
  advisorModel?: string
  /** Reasoning effort the advisor runs at, as the catalog spells it; defaults to `high`. */
  advisorEffort?: string
}

/**
 * Compose the plugin.
 *
 * The credential is re-read on every request rather than cached at start: the
 * desktop app refreshes its token independently, and a long-lived host would
 * otherwise pin an expired one for the rest of the process.
 *
 * @param ctx - Service container.
 * @param config - what the profile configured; every field is optional.
 */
function apply(ctx: Context, config: MinimaxCodeConfig = {}) {
  /**
   * The environment this instance was loaded with, snapshotted.
   *
   * Work the plugin starts may outlive the caller that began it: a switch
   * fires a background credential read, a claim re-reads the balance, the
   * startup prime refreshes the catalog. Every one of those must keep
   * addressing the data home this instance was loaded for, instead of
   * whatever the process environment happens to name by the time its next
   * await resumes.
   */
  const env: NodeJS.ProcessEnv = { ...process.env }
  const deletePluginCredential = (target: NodeJS.ProcessEnv = env): Promise<void> => deleteStoredPluginCredential(target)
  const readAccountsDocument = (target: NodeJS.ProcessEnv = env): Promise<AccountsDocument> => readStoredAccountsDocument(target)
  const readPluginCredential = (target: NodeJS.ProcessEnv = env): Promise<PluginCredential | undefined> => readStoredPluginCredential(target)
  const readPluginState = (target: NodeJS.ProcessEnv = env): Promise<PluginState> => readStoredPluginState(target)
  const writeAccountsDocument = (document: AccountsDocument, target: NodeJS.ProcessEnv = env): Promise<void> => writeStoredAccountsDocument(document, target)
  const writePluginCredential = (next: PluginCredential, target: NodeJS.ProcessEnv = env): Promise<void> => writeStoredPluginCredential(next, target)
  const writePluginState = (state: PluginState, target: NodeJS.ProcessEnv = env): Promise<void> => writeStoredPluginState(state, target)
  const catalog = new MinimaxCatalog()
  const credits = new MinimaxCredits()
  const meter = new UsageMeter()
  let region: MinimaxRegion = 'cn'
  let credential: Credential | undefined
  let lastCatalogAtMs = 0
  /** When a catalog read was last attempted, live or not. */
  let lastCatalogAttemptAtMs = 0
  let lastCreditAtMs = 0
  let lastSigninAtMs = 0
  let refreshing = false
  let creditState: 'ok' | 'unavailable' | 'expired' | 'signed-out' = 'unavailable'
  /** When the daily account choice may be attempted again, after an incomplete reading. */
  let autoSelectRetryAtMs = 0
  /** The token the model descriptors carry, refreshed with the credential. */
  let modelToken: string | undefined
  /** The account the call being prepared is sent with; `default` when there is no pool. */
  let requestAccountId: string = DEFAULT_ACCOUNT_ID
  /** The plugin's own settings, read from its own file. */
  let pluginState: PluginState = { schemaVersion: 1, autoCheckin: false }
  /** The one read of the plugin's own state; concurrent callers share it. */
  let stateLoad: Promise<void> | undefined
  /** Read the plugin's own state once, before anything reads or writes it. */
  const ensureState = async (): Promise<void> => {
    stateLoad ??= (async () => {
      pluginState = await readPluginState()
    })()
    await stateLoad
  }
  /** What each account's check-in last reported, keyed by account id. */
  interface AccountSigninEntry {
    panel?: SigninPanel
    claim?: SigninClaim
    error?: string
    /** When the panel was last read, in milliseconds since the epoch. */
    atMs: number
  }
  const signinStates = new Map<string, AccountSigninEntry>()
  /** Refreshes in flight, keyed by account id: one refresh per account at a time. */
  const refreshingCredentials = new Map<string, Promise<PluginCredential>>()
  /** Where the sign-in came from. */
  let loginSource: 'plugin' | 'desktop-app' | undefined
  /**
   * What the desktop app's own credential last read as.
   *
   * Kept because it is the only thing that can say *why* there is no usable
   * credential: an expired grant, a store this plugin cannot read, or a
   * credential file the app has moved on from. Without it the card would fall
   * back to the legacy JWT's verdict, which is "not signed in" on every current
   * install.
   */
  let desktopOauth: OAuthState | undefined
  /** Whether a device login is waiting to be authorized. */
  let loginPending = false
  /** Whether the server refused the plugin's own credential. */
  let revokedByServer = false
  /** What the card last reported about what the host offered it. */
  let capability: { at: number; findings: Record<string, string> } | undefined
  /**
   * The most recent upstream failure, in its own words.
   *
   * It is kept verbatim and unedited: a report that carries it does not
   * depend on the reader describing it correctly.
   */
  let lastUpstreamError: string | undefined
  /** The plan the account subscribes to, as the last read found it. */
  let plan: PlanStatus | undefined
  /**
   * The model each submitted video task was started with.
   *
   * The gateway's query tool has to be told the same model the task was
   * submitted with; the panel polls with the task id alone, so the model is
   * remembered here from the submit call.
   */
  const videoTaskModels = new Map<string, string>()

  /**
   * Give up on the plugin's own credential after the server refused it.
   *
   * A revoked token keeps its expiry date, so every later call would send the
   * same dead token and fail the same way. The only way back is a new sign-in,
   * so the credential is deleted, the cached views of the account it belonged
   * to are dropped, and the card is left asking for one.
   */
  const revokePluginCredential = async (expectedToken?: string): Promise<boolean> => {
    // Check and delete under the renewal lock: a renewal that wins the lock
    // first must not be deleted by a refusal that belonged to the old token.
    return withRefreshLock(credentialLockPathFor(DEFAULT_ACCOUNT_ID), async () => {
      if (expectedToken !== undefined) {
        const current = await readPluginCredential()
        if (current !== undefined && current.accessToken !== expectedToken) return false
      }
      await deletePluginCredential()
      if (pluginState.deviceLogin !== undefined) {
        pluginState = { ...pluginState, deviceLogin: undefined }
        await writePluginState(pluginState)
      }
      revokedByServer = true
      credential = undefined
      modelToken = undefined
      loginSource = undefined
      loginPending = false
      creditState = 'signed-out'
      signinStates.delete(DEFAULT_ACCOUNT_ID)
      catalog.invalidate()
      // Throttled rather than immediate: the refusal is already known, and a new
      // credential is what should change these reads, not another retry.
      lastCreditAtMs = Date.now()
      lastSigninAtMs = Date.now()
      lastCatalogAtMs = 0
      return true
    })
  }

  /** The active account id as stored; `default` when none is named or the named account is gone. */
  const activeAccountIdFrom = (doc: AccountsDocument): string => {
    const id = doc.activeId
    if (id === undefined || id === DEFAULT_ACCOUNT_ID) return DEFAULT_ACCOUNT_ID
    return doc.accounts.some(account => account.id === id) ? id : DEFAULT_ACCOUNT_ID
  }

  /** The active account id, read from the accounts file. */
  const activeAccountId = async (): Promise<string> => activeAccountIdFrom(await readAccountsDocument())

  /**
   * The account requests currently use, and its credential when it is a plugin one.
   *
   * The primary account is the single credential file the plugin has always
   * used; the desktop app's login is the fallback the rest of the code already
   * knows. An extra account is selected explicitly and holds its own credential.
   */
  const readActivePluginCredential = async (): Promise<{ id: string; credential?: PluginCredential }> => {
    const doc = await readAccountsDocument()
    const activeId = activeAccountIdFrom(doc)
    if (activeId !== DEFAULT_ACCOUNT_ID) {
      const account = doc.accounts.find(entry => entry.id === activeId)
      if (account !== undefined && account.needsLogin !== true) {
        return { id: account.id, credential: account.credential }
      }
    }
    return { id: DEFAULT_ACCOUNT_ID, credential: await readPluginCredential() }
  }

  /** Where a refreshed credential for an account is written back. */
  /**
   * Serialize read-modify-write updates to the shared extra-accounts file.
   *
   * Renewing two extra accounts at once updates two entries of the same
   * document; without this lock the later writer would restore the earlier
   * account's old token. Account add, removal, switching and revocation use
   * the same lock so none of them can undo a concurrent renewal.
   */
  const updateAccountsDocument = async (
    update: (doc: AccountsDocument) => AccountsDocument | Promise<AccountsDocument>,
  ): Promise<AccountsDocument> => withRefreshLock(`${pluginAccountsPath(env)}.write.lock`, async () => {
    const doc = await readAccountsDocument()
    const next = await update(doc)
    if (next !== doc) await writeAccountsDocument(next)
    return next
  })

  /** Read one account's stored credential, by id. */
  const readCredentialFor = async (id: string): Promise<PluginCredential | undefined> => {
    if (id === DEFAULT_ACCOUNT_ID) return readPluginCredential()
    const doc = await readAccountsDocument()
    return doc.accounts.find(entry => entry.id === id)?.credential
  }

  /** Whether two stored credentials carry the same grant and issue time. */
  const sameCredential = (left: PluginCredential, right: PluginCredential): boolean =>
    left.accessToken === right.accessToken
    && left.refreshToken === right.refreshToken
    && left.expiresAtMs === right.expiresAtMs
    && left.obtainedAtMs === right.obtainedAtMs

  /**
   * Write one account's renewed credential back into whichever file holds it.
   * The caller holds the account's renewal lock. Returning without writing is
   * deliberate when this exact grant is already stored, or when a newer grant
   * arrived while the renewal was in flight.
   */
  const writeCredentialFor = async (id: string, next: PluginCredential): Promise<void> => {
    if (id === DEFAULT_ACCOUNT_ID) {
      const current = await readPluginCredential()
      if (current !== undefined && sameCredential(current, next)) return
      // Never replace a newer token with a delayed write from an older renewal.
      if (current !== undefined && (current.obtainedAtMs ?? 0) > (next.obtainedAtMs ?? 0)) return
      await writePluginCredential(next)
      return
    }
    await updateAccountsDocument(doc => {
      const account = doc.accounts.find(entry => entry.id === id)
      if (account === undefined) return doc
      if (account.needsLogin !== true && sameCredential(account.credential, next)) return doc
      if ((account.credential.obtainedAtMs ?? 0) > (next.obtainedAtMs ?? 0)) return doc
      return {
        ...doc,
        accounts: doc.accounts.map(entry => entry.id === id
          ? { ...entry, credential: next, needsLogin: false }
          : entry),
      }
    })
  }

  /** The lock that keeps one account's renewal exclusive across processes. */
  const credentialLockPathFor = (id: string): string => id === DEFAULT_ACCOUNT_ID
    ? `${pluginCredentialPath(env)}.lock`
    : `${pluginAccountsPath(env)}.${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.lock`

  /**
   * Where a credential obtained outside a renewal is written back.
   * Renewals already persist under their own lock; sign-in takes the same
   * primary lock so a fresh sign-in and a late renewal cannot replace each other.
   */
  const saveCredentialFor = async (id: string, next: PluginCredential): Promise<void> => {
    if (id !== DEFAULT_ACCOUNT_ID) {
      await writeCredentialFor(id, next)
      return
    }
    await withRefreshLock(credentialLockPathFor(id), () => writeCredentialFor(id, next))
  }

  /**
   * Whether a refused renewal really condemns the stored credential.
   *
   * A 400/401 is final only for the token that was sent. When another caller
   * or process renewed the account in the meantime, the refusal says nothing
   * about the credential now stored — revoking it would sign the person out
   * over a race.
   */
  const refreshRefusedForGood = async (id: string, sent: PluginCredential): Promise<boolean> => {
    const current = await readCredentialFor(id)
    return current === undefined || current.accessToken === sent.accessToken
  }

  /** Drop the cached views of the active account; the next read refills them. */
  const dropActiveCaches = (): void => {
    credential = undefined
    modelToken = undefined
    loginSource = undefined
    loginPending = false
    revokedByServer = false
    creditState = 'unavailable'
    lastCreditAtMs = 0
    lastSigninAtMs = 0
    lastCatalogAtMs = 0
    catalog.invalidate()
    // The balance, the ledger, the plan, the windows and the reset cards in
    // the store all belong to the account that was in charge a moment ago.
    // Keeping them would show one account's numbers under another account's
    // name — a wrong answer, not a stale one.
    credits.reset()
  }

  /**
   * Give up on one account's credential after the server refused it.
   *
   * The primary account keeps its old behaviour: its single credential file is
   * deleted and the card asks for a sign-in. An extra account is only marked
   * as needing one, so the accounts beside it keep working; when it was the
   * selected account, the selection falls back to the primary account.
   */
  const revokeAccount = async (id: string, expectedToken?: string): Promise<boolean> => {
    if (id === DEFAULT_ACCOUNT_ID) return revokePluginCredential(expectedToken)
    let found = false
    let wasActive = false
    await updateAccountsDocument(doc => {
      const account = doc.accounts.find(entry => entry.id === id)
      if (account === undefined) return doc
      // The refusal is only about the token that was sent. A newer grant
      // stored while the request was in flight must survive it.
      if (expectedToken !== undefined && account.credential.accessToken !== expectedToken) return doc
      found = true
      wasActive = activeAccountIdFrom(doc) === id
      return {
        ...doc,
        ...(wasActive ? { activeId: DEFAULT_ACCOUNT_ID } : {}),
        accounts: doc.accounts.map(entry => entry.id === id ? { ...entry, needsLogin: true } : entry),
      }
    })
    if (!found) return false
    signinStates.delete(id)
    if (pluginState.claims?.[id] !== undefined) {
      const rest = { ...pluginState.claims }
      delete rest[id]
      pluginState = { ...pluginState, claims: rest }
      await writePluginState(pluginState)
    }
    if (wasActive) dropActiveCaches()
    return true
  }

  /** Refresh one account's credential; concurrent callers share the one request. */
  const refreshCredentialOnce = (id: string, own: PluginCredential, now?: number): Promise<PluginCredential> => {
    const running = refreshingCredentials.get(id)
    if (running !== undefined) return running
    let tracked: Promise<PluginCredential>
    tracked = refreshPluginCredential(own, region, fetch, now, {
      readCurrent: () => readCredentialFor(id),
      writeNext: next => writeCredentialFor(id, next),
      lockPath: credentialLockPathFor(id),
    }).finally(() => {
      if (refreshingCredentials.get(id) === tracked) refreshingCredentials.delete(id)
    })
    refreshingCredentials.set(id, tracked)
    return tracked
  }

  /**
   * The credential the model gateway is called with.
   *
   * The plugin's own sign-in comes first: it is the credential the person
   * chose, and on a machine where the desktop app was never installed it is
   * the only one there is.
   *
   * The desktop app's OAuth grant is next, and it is not a mere fallback: it
   * is the credential a current install actually holds. Its `mmoat_` bearer is
   * what the gateway accepts, while the legacy JWT older installs left behind
   * is refused with `401 auth failed` — so the OAuth file has to be consulted
   * before that JWT, or a working machine looks broken.
   */
  const resolveGatewayCredential = async (forceId?: string): Promise<Credential | undefined> => {
    // A forced id names the account the request is for: `default` must resolve
    // the primary chain even while a different account is selected, or the
    // pool's choice would silently be replaced by the manual one.
    const selected = forceId === DEFAULT_ACCOUNT_ID
      ? { id: DEFAULT_ACCOUNT_ID, credential: await readPluginCredential() }
      : await readActivePluginCredential()
    const own = selected.credential
    const extra = selected.id !== DEFAULT_ACCOUNT_ID
    if (own !== undefined) {
      if (credentialNeedsRefresh(own)) {
        try {
          const next = await refreshCredentialOnce(selected.id, own)
          await saveCredentialFor(selected.id, next)
          loginSource = 'plugin'
          modelToken = next.accessToken
          revokedByServer = false
          return { token: next.accessToken, claims: { exp: Math.floor((next.expiresAtMs ?? Date.now()) / 1000) } }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (isRefreshRefused(message) && await refreshRefusedForGood(selected.id, own)) {
            // The refresh token is spent: no retry can bring this credential
            // back, so it is dropped and a new sign-in is asked for. When an
            // extra account was refused, the selection has fallen back to the
            // primary account and this same read resolves it.
            const revoked = await revokeAccount(selected.id, own.accessToken)
            // A newer grant won the race: serve it instead of reporting the
            // refusal that belonged to the token this call had read.
            if (!revoked) return resolveGatewayCredential(selected.id)
            return extra ? resolveGatewayCredential(DEFAULT_ACCOUNT_ID) : undefined
          }
          // Any other failure is transient: the desktop app may still hold a
          // working token, so the chain below is still worth walking for the
          // primary account. An extra account has no such fallback, and
          // quietly serving the desktop app instead would be another account.
          if (extra) return undefined
        }
      } else {
        loginSource = 'plugin'
        modelToken = own.accessToken
        return { token: own.accessToken, claims: { exp: Math.floor((own.expiresAtMs ?? Date.now()) / 1000) } }
      }
    }
    if (extra) return undefined
    const oauth = await ensureOAuthCredential(region, env)
    desktopOauth = oauth
    if (oauth.state === 'signed-in') {
      loginSource = 'desktop-app'
      modelToken = oauth.credential.token
      return {
        token: oauth.credential.token,
        claims: { exp: Math.floor((oauth.credential.expiresAtMs ?? Date.now()) / 1000) },
      }
    }
    const state = await readCredential()
    if (state.state !== 'signed-in') {
      loginSource = undefined
      modelToken = undefined
      return undefined
    }
    loginSource = 'desktop-app'
    modelToken = state.credential.token
    return state.credential
  }

  /**
   * One named account's gateway credential.
   *
   * The primary account walks the same chain everything else does; an extra
   * account has only its own credential, so a refusal there is recorded
   * against that account and the pool moves on.
   */
  const resolveGatewayCredentialFor = async (id: string): Promise<Credential | undefined> => {
    if (id === DEFAULT_ACCOUNT_ID) return resolveGatewayCredential(DEFAULT_ACCOUNT_ID)
    const doc = await readAccountsDocument()
    const account = doc.accounts.find(entry => entry.id === id)
    if (account === undefined || account.needsLogin === true) return undefined
    const own = account.credential
    if (credentialNeedsRefresh(own)) {
      try {
        const next = await refreshCredentialOnce(id, own)
        await saveCredentialFor(id, next)
        return { token: next.accessToken, claims: { exp: Math.floor((next.expiresAtMs ?? Date.now()) / 1000) } }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (isRefreshRefused(message) && await refreshRefusedForGood(id, own)) {
          const revoked = await revokeAccount(id, own.accessToken)
          if (!revoked) return resolveGatewayCredentialFor(id)
        }
        return undefined
      }
    }
    return { token: own.accessToken, claims: { exp: Math.floor((own.expiresAtMs ?? Date.now()) / 1000) } }
  }

  /** The pool's recorded state: cooldowns, strikes and the last choices. */
  const rotationOf = () => pluginState.rotation ?? {}

  /**
   * Choose the account for the call about to be prepared.
   *
   * The choice is made before the request and only from refusals already
   * recorded, as `rotation.ts` explains: a stream that has already produced
   * output may have been billed, so a failed turn is never replayed elsewhere.
   *
   * A single account is used exactly as before — no pool, no skipping, and
   * nothing written to the state file beyond what phase one already wrote.
   */
  const chooseAccountForCall = async (): Promise<void> => {
    await ensureState()
    const doc = await readAccountsDocument()
    const activeId = activeAccountIdFrom(doc)
    if (doc.accounts.length === 0) {
      requestAccountId = activeId
      await readNow()
      return
    }
    const pick = pickAccount({
      activeId,
      accounts: [
        { id: DEFAULT_ACCOUNT_ID, usable: !revokedByServer },
        ...doc.accounts.map(account => ({
          id: account.id,
          usable: account.credential !== undefined,
          needsLogin: account.needsLogin === true,
        })),
      ],
      cooldowns: rotationOf().cooldowns ?? {},
      now: Date.now(),
    })
    const credential = pick.accountId === activeId
      ? await readNow()
      : await resolveGatewayCredentialFor(pick.accountId)
    if (credential === undefined) {
      // The chosen account could not produce a token after all. Falling back
      // to the selected one keeps the request alive, and its own refusal is
      // then what gets recorded, rather than a silent drop.
      requestAccountId = activeId
      await readNow()
      return
    }
    requestAccountId = pick.accountId
    modelToken = credential.token
    await recordSelection(pick)
  }

  /** Remember which account a request went to, and why. */
  const recordSelection = async (pick: RotationPick): Promise<void> => {
    const rotation = rotationOf()
    const last = rotation.lastSelection
    if (last !== undefined && last.accountId === pick.accountId && last.reason === pick.reason) return
    const now = Date.now()
    pluginState = {
      ...pluginState,
      rotation: {
        ...rotation,
        lastSelection: { accountId: pick.accountId, reason: pick.reason, atMs: now },
        recent: [{ accountId: pick.accountId, reason: pick.reason, atMs: now }, ...(rotation.recent ?? [])].slice(0, 5),
      },
    }
    await writePluginState(pluginState)
  }

  /**
   * Record how a call ended.
   *
   * A rate limit or a spent allowance keeps the account out of the pool for a
   * while; a completed stream clears whatever was recorded, which is what lets
   * a recharged account come back without anyone clicking anything. A refused
   * credential is a sign-in problem rather than a wait, so an extra account is
   * marked as needing one after two refusals in a row — the primary account is
   * left alone, because dropping it would delete the plugin's only credential.
   */
  const recordCallOutcome = (accountId: string, outcome: CallOutcome): void => {
    void (async () => {
      await ensureState()
      const rotation = rotationOf()
      const cooldowns = { ...(rotation.cooldowns ?? {}) }
      const strikes = { ...(rotation.strikes ?? {}) }
      if (outcome.ok) {
        delete cooldowns[accountId]
        delete strikes[accountId]
      } else {
        const kind = classifyFailure(outcome.message, outcome.status)
        const waitMs = cooldownForKind(kind)
        const now = Date.now()
        if (waitMs !== undefined) cooldowns[accountId] = { untilMs: now + waitMs, kind, atMs: now }
        if (kind === 'credentials') strikes[accountId] = (strikes[accountId] ?? 0) + 1
        else delete strikes[accountId]
        if (kind === 'credentials' && accountId !== DEFAULT_ACCOUNT_ID && (strikes[accountId] ?? 0) >= 2) {
          await revokeAccount(accountId)
        }
      }
      pluginState = {
        ...pluginState,
        rotation: { ...(pluginState.rotation ?? {}), cooldowns, strikes },
      }
      await writePluginState(pluginState)
    })().catch(() => {
      // The rotation state is a cache: losing one write must not escape as an
      // unhandled rejection and take the host process down with it.
    })
  }

  /**
   * The credential the account endpoints are called with.
   *
   * The account API needs the `mmoat_` token, not the gateway's JWT, so this
   * is a second credential: the plugin's own sign-in when there is one, and
   * otherwise the token the desktop app stored.
   */
  /** The primary account: the plugin's own credential file, then the desktop app's login. */
  const resolveDefaultAccountCredential = async (now = Date.now()): Promise<OAuthState> => {
    const own = await readPluginCredential()
    if (own !== undefined) {
      if (credentialNeedsRefresh(own, now)) {
        try {
          const next = await refreshCredentialOnce(DEFAULT_ACCOUNT_ID, own, now)
          await saveCredentialFor(DEFAULT_ACCOUNT_ID, next)
          return { state: 'signed-in', credential: toOAuthCredential(next) }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (isRefreshRefused(message) && await refreshRefusedForGood(DEFAULT_ACCOUNT_ID, own)) {
            // The grant is gone for good: reporting "expired" would only
            // invite another doomed refresh and hide the sign-in button.
            const revoked = await revokePluginCredential(own.accessToken)
            if (!revoked) return resolveDefaultAccountCredential(now)
            return { state: 'signed-out', reason: 'not-signed-in' }
          }
          return { state: 'expired', credential: toOAuthCredential(own) }
        }
      }
      return { state: 'signed-in', credential: toOAuthCredential(own) }
    }
    return ensureOAuthCredential(region, env, now)
  }

  /** One named account's credential, whether or not it is the selected account. */
  const resolveAccountCredentialFor = async (id: string, now = Date.now()): Promise<OAuthState> => {
    if (id === DEFAULT_ACCOUNT_ID) return resolveDefaultAccountCredential(now)
    const doc = await readAccountsDocument()
    const account = doc.accounts.find(entry => entry.id === id)
    if (account === undefined || account.needsLogin === true) {
      return { state: 'signed-out', reason: 'not-signed-in' }
    }
    const own = account.credential
    if (credentialNeedsRefresh(own, now)) {
      try {
        const next = await refreshCredentialOnce(id, own, now)
        await saveCredentialFor(id, next)
        return { state: 'signed-in', credential: toOAuthCredential(next) }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (isRefreshRefused(message) && await refreshRefusedForGood(id, own)) {
          const revoked = await revokeAccount(id, own.accessToken)
          if (!revoked) return resolveAccountCredentialFor(id, now)
          return { state: 'signed-out', reason: 'not-signed-in' }
        }
        return { state: 'expired', credential: toOAuthCredential(own) }
      }
    }
    return { state: 'signed-in', credential: toOAuthCredential(own) }
  }

  /** The selected account's credential: the primary's chain, or the selected extra account's own. */
  const resolveAccountCredential = async (now = Date.now()): Promise<OAuthState> => {
    const selected = await readActivePluginCredential()
    if (selected.id === DEFAULT_ACCOUNT_ID) return resolveDefaultAccountCredential(now)
    const own = selected.credential
    if (own === undefined) return { state: 'signed-out', reason: 'not-signed-in' }
    if (credentialNeedsRefresh(own, now)) {
      try {
        const next = await refreshCredentialOnce(selected.id, own, now)
        await saveCredentialFor(selected.id, next)
        return { state: 'signed-in', credential: toOAuthCredential(next) }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (isRefreshRefused(message) && await refreshRefusedForGood(selected.id, own)) {
          const revoked = await revokeAccount(selected.id, own.accessToken)
          // Whether the refusal stuck or a newer grant survived, resolve what
          // is stored now rather than reporting the refused snapshot's answer.
          return resolveAccountCredential(now)
        }
        return { state: 'expired', credential: toOAuthCredential(own) }
      }
    }
    return { state: 'signed-in', credential: toOAuthCredential(own) }
  }

  /**
   * The advisor tool, mounted only while it can actually answer.
   *
   * A tool that always fails is worse than no tool: it costs the main model a
   * turn to discover that it is useless. So the advisor is offered only while
   * this plugin holds a credential the gateway accepts, and it is taken away
   * again the moment that stops being true.
   *
   * Serialised through one in-flight promise: two requests resolving at once
   * must not mount the tool twice.
   */
  let advisor: AdvisorHandle | undefined
  let advisorDeps: AdvisorDeps | null | undefined
  let advisorSync: Promise<void> | undefined
  const advisorWanted = config.advisor === true || env.DSH_MINIMAXCODE_ADVISOR === '1'
  const syncAdvisor = (): Promise<void> => {
    advisorSync ??= (async () => {
      try {
        const usable = advisorWanted && credential !== undefined && modelToken !== undefined && !revokedByServer
        if (!usable) {
          if (advisor !== undefined) {
            advisor.dispose()
            advisor = undefined
          }
          return
        }
        if (advisor !== undefined) return
        // Loaded once: a host that cannot supply them is asked again only
        // after the credential changes, not on every request.
        advisorDeps ??= await loadAdvisorDeps()
        if (advisorDeps === null) return
        advisor = mountAdvisor(ctx, {
          model: config.advisorModel ?? 'MiniMax-M4',
          effort: config.advisorEffort ?? 'high',
        }, advisorDeps)
      } finally {
        advisorSync = undefined
      }
    })()
    return advisorSync
  }

  const readNow = async (): Promise<Credential | undefined> => {
    const state = await resolveGatewayCredential()
    if (state === undefined) {
      credential = undefined
      catalog.invalidate()
      await syncAdvisor()
      return undefined
    }
    credential = state
    await syncAdvisor()
    return state
  }

  /** Refresh the catalog at most once per TTL, never blocking a request. */
  const refreshCatalog = async (current: Credential): Promise<void> => {
    const now = Date.now()
    if (refreshing) return
    // A live list is trusted for the TTL: the upstream rarely changes it, and
    // re-reading it costs a request each time. The TTL is the one upstream
    // publishes beside the answer; the plugin's own value is only a floor.
    const ttlMs = catalog.ttlSeconds === undefined
      ? CATALOG_TTL_MS
      : Math.max(CATALOG_TTL_MS, catalog.ttlSeconds * 1000)
    if (catalog.source === 'live' && now - lastCatalogAtMs < ttlMs) return
    // A list that is not live may be re-read, but not on every poll: a
    // broken upstream would otherwise be asked over and over. The interval is
    // shorter than the TTL because the whole point is to recover while the
    // session lasts.
    if (now - lastCatalogAttemptAtMs < CATALOG_RETRY_MS) return
    refreshing = true
    lastCatalogAttemptAtMs = now
    try {
      await catalog.refresh(region, current)
      // Only a successful read is trusted for the TTL.
      if (catalog.source === 'live') lastCatalogAtMs = Date.now()
    } finally {
      refreshing = false
    }
  }

  /**
   * Bring the catalog up to date in the background.
   *
   * The catalog is otherwise read once, at start. A fetch that failed then —
   * a network blip, a credential that was not ready yet — left the built-in
   * list in place for the whole session, with no second attempt and no
   * reason to show. The card polls the status often, so this is where the
   * retry belongs: it never waits for the answer, and the interval in
   * {@link refreshCatalog} keeps it from turning a poll into a request storm.
   */
  const scheduleCatalogRefresh = (): void => {
    void (async () => {
      const current = await readNow()
      if (current === undefined) return
      region = pickRegion(undefined)
      await refreshCatalog(current)
    })().catch(() => {
      // A failed retry leaves the fallback in place and the reason recorded;
      // the next poll tries again.
    })
  }

  /**
   * Read the account's credit balance, at most once per TTL.
   *
   * The account API needs the desktop app's own OAuth token, not the model
   * gateway's JWT, so this reads a second credential file. A stale token is
   * left stale on purpose: renewing it would mean writing a rotated pair back
   * into a store the app now checks against its own state file, so the remedy is
   * opening the app, which refreshes it there.
   */
  const refreshCredits = async (): Promise<void> => {
    const now = Date.now()
    if (now - lastCreditAtMs < CREDIT_TTL_MS) return
    lastCreditAtMs = now
    // The read answers for one account, and that account is remembered: a
    // read that is still in flight when the pool changes accounts would
    // otherwise land its answer under the new account's name.
    const ownerId = await activeAccountId()
    const state = await resolveAccountCredentialFor(ownerId, now)
    if (state.state === 'signed-out') {
      creditState = 'signed-out'
      return
    }
    if (state.state === 'expired') {
      creditState = 'expired'
      return
    }
    await credits.refresh(state.credential, region, fetch, now)
    if (await activeAccountId() !== ownerId) {
      // Another account took over while the read was in flight. What landed
      // in the store belongs to the account the read was started for, so it
      // goes, and the next read fills it with the account now in charge.
      credits.reset()
      creditState = 'unavailable'
      lastCreditAtMs = 0
      return
    }
    creditState = credits.snapshot === undefined ? 'unavailable' : 'ok'
    // The account API answers a refused token with `401`. That is the one
    // signal that the credential itself is the problem, and the balance, the
    // ledger and the rate-limit window all carry it, so any of them counts.
    // The quota endpoint is deliberately left out: it is asked with the
    // open platform's plan key, so a 401 there says the key is wrong, not
    // that the person's own credential was revoked.
    const refused = [credits.error, credits.ledgerError]
      .find(message => isUnauthorized(message))
    if (refused !== undefined) {
      const before = await activeAccountId()
      await revokeAccount(before, state.credential.token)
      // An extra account that was refused hands the selection back to the
      // primary account; read the balance of the account now in use rather
      // than reporting the refused one's answer.
      if (await activeAccountId() !== before) {
        await refreshCredits()
      }
      return
    }
    // A working read is proof the credential is alive again, whatever an
    // earlier refusal said.
    if (credits.snapshot !== undefined) revokedByServer = false
  }

  /**
   * The balance each account that may be used right now has left.
   *
   * Accounts that cannot be used take no part: one waiting for a sign-in and
   * one cooling down after a refusal are skipped rather than measured,
   * because a number read through a broken credential says nothing about
   * what the account could spend.
   *
   * The answer says whether the reading was complete. An account whose
   * balance could not be read makes the comparison half-made, and half a
   * comparison is not a choice.
   */
  const readAccountBalances = async (now: number): Promise<{ balances: AccountBalance[]; complete: boolean }> => {
    const doc = await readAccountsDocument()
    const cooldowns = pluginState.rotation?.cooldowns ?? {}
    const ids = [DEFAULT_ACCOUNT_ID, ...doc.accounts.map(account => account.id)]
    const balances: AccountBalance[] = []
    let complete = true
    for (const id of ids) {
      if (id !== DEFAULT_ACCOUNT_ID) {
        const account = doc.accounts.find(entry => entry.id === id)
        if (account === undefined || account.needsLogin === true) continue
        const cooldown = cooldowns[id]
        if (cooldown !== undefined && cooldown.untilMs > now) continue
      }
      const state = await resolveAccountCredentialFor(id, now)
      if (state.state !== 'signed-in') continue
      let remaining: number | undefined
      try {
        const summary = await fetchCreditSummary(state.credential, region, fetch)
        remaining = summary?.total
      } catch {
        remaining = undefined
      }
      if (remaining === undefined) {
        complete = false
        continue
      }
      balances.push({ id, remaining })
    }
    return { balances, complete }
  }

  /**
   * Move the pool onto the account with the most credits left, once a day.
   *
   * The choice is made once a day and written down, because a choice made
   * every time the card is read would be a choice that keeps changing. It is
   * only made when every account that could take part could be read: half a
   * comparison is not a choice, and a wrong pick would send the day's
   * requests to the account with less left.
   *
   * Turning the switch on chooses at once, because that is what the person
   * asking for it is asking for.
   */
  const autoSelectAccount = async (options: { force?: boolean } = {}): Promise<string | undefined> => {
    const doc = await readAccountsDocument()
    if (doc.autoSelect !== true) return undefined
    if (doc.accounts.length === 0) return undefined
    const today = localDay()
    if (options.force !== true) {
      if (doc.lastAutoSelectDay === today) return undefined
      if (Date.now() < autoSelectRetryAtMs) return undefined
    }
    const now = Date.now()
    const { balances, complete } = await readAccountBalances(now)
    if (balances.length === 0) return undefined
    if (!complete) {
      // The reading was incomplete, so the day is left unchosen and the next
      // attempt waits a minute rather than following every card read.
      autoSelectRetryAtMs = now + 60_000
      return undefined
    }
    const chosen = pickRichestAccount({
      accounts: balances,
      usableIds: balances.map(entry => entry.id),
    })
    if (chosen === undefined) return undefined
    const current = activeAccountIdFrom(doc)
    await updateAccountsDocument(next => ({ ...next, activeId: chosen, lastAutoSelectDay: today }))
    if (chosen !== current) {
      // The account in charge changed, so the views of the old one go.
      dropActiveCaches()
      void readNow()
    }
    return chosen
  }

  /**
   * Read the check-in cycle, and claim the day's grant when asked to.
   *
   * The claim is the one request here that changes something upstream. It is
   * made at most once a day, only when the person turned it on, and only when
   * the server itself says the day can be claimed — so a day that is already
   * claimed never produces a request, and a claim that already happened
   * upstream is answered with "already claimed" and grants nothing.
   */
  /** The check-in entry of one account, created empty on first sight. */
  const signinEntry = (id: string): AccountSigninEntry => {
    let entry = signinStates.get(id)
    if (entry === undefined) {
      entry = { atMs: 0 }
      signinStates.set(id, entry)
    }
    return entry
  }

  /** What the plugin remembers about the last claim on one account. */
  const claimRecordFor = (id: string): AccountClaimRecord | undefined => {
    const stored = pluginState.claims?.[id]
    if (stored !== undefined) return stored
    if (id === DEFAULT_ACCOUNT_ID) {
      // A state file from before the pool existed carries the primary account's
      // last claim in the old top-level fields; it reads the same way.
      if (pluginState.lastClaimDay === undefined && pluginState.lastClaimAtMs === undefined) return undefined
      return {
        ...pluginState.lastClaimDay === undefined ? {} : { lastClaimDay: pluginState.lastClaimDay },
        ...pluginState.lastClaimAtMs === undefined ? {} : { lastClaimAtMs: pluginState.lastClaimAtMs },
        ...pluginState.lastClaimPoints === undefined ? {} : { lastClaimPoints: pluginState.lastClaimPoints },
      }
    }
    return undefined
  }

  /**
   * Read one account's check-in cycle, and claim its day when the plugin may.
   *
   * Every account is read and claimed with its own credential, and its last
   * claim is remembered under its own id, so one account's failure never stops
   * another account's check-in.
   */
  const refreshSigninFor = async (id: string, state: OAuthState, now: number): Promise<void> => {
    const entry = signinEntry(id)
    if (state.state !== 'signed-in') {
      entry.panel = undefined
      return
    }
    // The cycle only changes once a day, so it is not worth reading as often
    // as the balance is. The claim itself is gated on the day, not on this.
    if (now - entry.atMs < SIGNIN_TTL_MS && entry.panel !== undefined) return
    let panel: SigninPanel | undefined
    try {
      panel = await fetchSigninPanel(state.credential, region, fetch)
      entry.panel = panel
      entry.error = undefined
      entry.atMs = now
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (isUnauthorized(message)) {
        if (await revokeAccount(id, state.credential.token)) signinStates.delete(id)
        return
      }
      entry.error = message
      entry.atMs = now
      return
    }
    // A claim the upstream confirmed may still be waiting for the credit
    // ledger to show the points: the upstream may post them a while after it
    // answers the claim. The day is not claimed again — the upstream took it
    // — but the ledger is asked again here, and the record is confirmed when
    // the grant shows up.
    const record = claimRecordFor(id)
    if (record !== undefined && claimRecordAwaitsLedger(record, localDay())) {
      await confirmPendingGrant(id, state.credential, record)
      return
    }
    if (!pluginState.autoCheckin || panel === undefined) return
    const today = panel.days.find(day => day.isToday)
    if (today === undefined || today.status !== SIGNIN_DAY_STATUS.claimable) return
    // A record ends the day when the upstream confirmed it took the day, or
    // when the ledger confirmed the grant; a day an older version merely
    // claimed is still a day to claim (issue #18).
    if (claimRecordEndsDay(record, localDay())) return
    await performClaim(id, state.credential)
  }

  /** Read every account's check-in cycle, claiming each account's day when asked to. */
  const refreshSignin = async (): Promise<void> => {
    const now = Date.now()
    await ensureState()
    // The primary account is resolved by the same chain as before, so a
    // single-account user sees the same one read and one claim.
    const primary = await resolveDefaultAccountCredential(now)
    await refreshSigninFor(DEFAULT_ACCOUNT_ID, primary, now)
    const doc = await readAccountsDocument()
    for (const account of doc.accounts) {
      if (account.needsLogin === true) continue
      const state = await resolveAccountCredentialFor(account.id, now)
      await refreshSigninFor(account.id, state, now)
    }
  }

  /**
   * Whether the ledger shows the points a claim promised.
   *
   * The claim's own answer is not the evidence (issue #18): an unsigned claim
   * is answered with a claim id and the day's points and grants nothing. The
   * ledger is a different endpoint that records what was really credited, so
   * the ledger is what decides.
   *
   * The ledger may lag behind the claim by a moment, so the second read waits
   * before it gives up — a claim that was credited is not a claim that was
   * lost.
   *
   * @param before - The ledger as it looked before the claim. Omitted only
   *   for an "already claimed" answer, which counts the whole day's window
   *   because the earlier claim, not this request, produced the grant.
   */
  const grantAppearedInLedger = async (
    credential: OAuthCredential,
    points: number,
    sinceMs: number,
    before?: CreditLotSnapshot,
  ): Promise<boolean> => {
    const untilMs = Date.now() + GRANT_WINDOW_MS
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt > 0) await new Promise<void>(resolve => { setTimeout(resolve, 1500) })
      try {
        const lots = await fetchCreditLots(credential, region, fetch)
        const appeared = before === undefined
          ? grantAppeared(lots, sinceMs, untilMs, points)
          : grantAppearedSince(lots, before, sinceMs, untilMs, points)
        if (appeared) return true
      } catch {
        // A ledger that cannot be read is not a ledger without a grant; the
        // second attempt decides.
      }
    }
    return false
  }

  /**
   * The ledger as it looks right now, or `undefined` when it cannot be read.
   *
   * A ledger that cannot be read is not an empty ledger, so the picture is
   * dropped rather than guessed. A missing picture is never evidence that a
   * new claim added a grant.
   */
  const readLedgerSnapshot = async (credential: OAuthCredential): Promise<CreditLotSnapshot | undefined> => {
    try {
      return snapshotCreditLots(await fetchCreditLots(credential, region, fetch))
    } catch {
      return undefined
    }
  }

  /** Claim today's grant for one account and remember that it happened. */
  const performClaim = async (id: string, credential: OAuthCredential): Promise<ClaimAttempt> => {
    const entry = signinEntry(id)
    try {
      // The ledger as it looks before the claim: the grant this claim
      // produces is the one the ledger did not have yet. A grant that was
      // already there — a gift from another source, a plan bonus, the
      // desktop app's own check-in — is not this claim's grant, and letting
      // it stand in for one is how a check-in gets reported as a success
      // that never happened (issue #17).
      const before = await readLedgerSnapshot(credential)
      if (before === undefined) {
        // Without the ledger as it looked before the claim, there is no way
        // to tell its grant apart from one that was already there. Do not send
        // a claim that could only be guessed at later; retry when the ledger
        // can be read.
        entry.error = '暂时读不到额度明细，本次未发送签到；稍后再试（开启自动签到后，插件约每半小时自动重试）'
        return { kind: 'failed' }
      }
      const claimStartedAtMs = Date.now()
      const claim = await claimSignin(credential, region, fetch)
      if (claim === undefined) {
        entry.error = '签到接口没有返回可识别的结果'
        return { kind: 'failed' }
      }
      entry.claim = claim
      entry.error = undefined
      if (claim.panel !== undefined) entry.panel = claim.panel
      // The cycle the claim came back with is the evidence that the day is
      // claimed. A claim that says the grant was credited, next to a cycle
      // that still shows today as claimable, is not a success the card may
      // report as one (issue #17).
      const cycleConfirmed = claimConfirmed(claim)
      if (!cycleConfirmed) entry.error = '签到已提交，但上游的签到周期仍显示今日未签到'
      // The claim's own answer is not the evidence that the points arrived:
      // an unsigned claim is answered with a claim id and the day's points
      // and grants nothing (issue #18). The ledger records what was really
      // credited, so the ledger decides whether the points landed.
      const dayStartMs = localDayStartMs(Date.now(), timezoneId())
      // A claim that says "already claimed" granted nothing now — the points
      // are the ones an earlier claim left in the ledger — so the whole day
      // counts for it. A claim that says "credited" has to have added a lot
      // of its own, so only what the ledger did not have counts, and the
      // window starts at the claim instead of at midnight: a grant from
      // earlier in the day cannot stand in for this one. The earlier picture
      // is known here; an unreadable ledger stopped the claim above.
      const alreadyClaimed = claim.result === SIGNIN_CLAIM_RESULT.alreadyClaimed
      const sinceMs = alreadyClaimed ? dayStartMs - GRANT_WINDOW_MS : claimStartedAtMs - GRANT_WINDOW_MS
      const granted = await grantAppearedInLedger(
        credential,
        claim.points,
        sinceMs,
        alreadyClaimed ? undefined : before,
      )
      // The day is taken when the upstream's cycle says so; the points are
      // confirmed when the ledger shows them. The upstream may post the grant
      // a while after it answers the claim, so a claim the cycle confirms is
      // remembered even when the ledger has not caught up: the day is not
      // claimed again, and the ledger is asked again on a later tick.
      if (!granted && !cycleConfirmed) {
        entry.error = '签到接口说已发放，但额度明细里没有今天的入账'
        return { kind: 'failed' }
      }
      // The claim happened, whatever the day was; the day is what stops a
      // second claim from being made. It is recorded per account, so each
      // account's day is its own; the primary account also keeps the old
      // top-level fields so an older state file still reads the same way.
      const day = localDay()
      const atMs = Date.now()
      pluginState = {
        ...pluginState,
        claims: {
          ...(pluginState.claims ?? {}),
          [id]: {
            lastClaimDay: day,
            lastClaimAtMs: atMs,
            lastClaimPoints: claim.points,
            lastClaimResult: claim.result,
            // The upstream's cycle says the day is taken, so no second claim
            // is made for it.
            claimed: true,
            // The ledger showed the grant, so the points are confirmed too.
            // Otherwise keep the pre-claim picture for the later check. An
            // "already claimed" answer counts the day's existing grants, so
            // it has no use for that picture.
            ...(granted
              ? { confirmed: true }
              : alreadyClaimed ? {} : { ledgerBefore: Object.fromEntries(before) }),
          },
        },
        ...(id === DEFAULT_ACCOUNT_ID
          ? { lastClaimDay: day, lastClaimAtMs: atMs, lastClaimPoints: claim.points }
          : {}),
      }
      await writePluginState(pluginState)
      if (!granted) {
        // The day is taken upstream, so it is not claimed again, but the
        // points have not been seen in the ledger yet. That is not a success
        // to report — the card says what is missing and the ledger is asked
        // again on a later tick, where the grant may show up.
        entry.error = PENDING_CLAIM_MESSAGE
        return { kind: 'pending' }
      }
      // The balance moved, so the balance is worth re-reading — when the
      // account that moved is the one the balance describes.
      if (id === await activeAccountId()) {
        lastCreditAtMs = 0
        void refreshCredits()
      }
      return {
        kind: 'answered',
        claim,
        // What happened, named by the host so the card can say it in its own
        // words: a grant, a day already claimed, or a claim the cycle does
        // not confirm.
        outcome: alreadyClaimed ? 'already' : claimConfirmed(claim) ? 'credited' : 'unconfirmed',
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (isUnauthorized(message)) {
        await revokeAccount(id, credential.token)
        return { kind: 'failed' }
      }
      entry.error = message
      return { kind: 'failed' }
    }
  }

  /**
   * Confirm a recorded claim whose grant has not been seen in the ledger yet.
   *
   * The upstream may post the points a while after it answers the claim, so
   * the ledger is asked again here. For a newly credited claim, only a lot
   * absent from the pre-claim picture — or growth in one that was already
   * there — can confirm it. A lot that was already present is not evidence
   * for this claim, however recently it was granted.
   *
   * A record left pending by an older build carries no picture. Take one from
   * the current ledger and wait for the next read: old lots cannot be ruled
   * out, and guessing from them is what produced false confirmations. An
   * "already claimed" answer is different: its grant belongs to the earlier
   * claim, so it still counts the day's existing lots.
   *
   * A grant that is still missing leaves the record as it is: the day stays
   * claimed — the upstream took it — and the ledger is asked again on the
   * next tick.
   */
  const confirmPendingGrant = async (
    id: string,
    credential: OAuthCredential,
    record: AccountClaimRecord,
  ): Promise<void> => {
    const entry = signinEntry(id)
    const points = record.lastClaimPoints ?? 0
    // The grant this claim produced is the one that came after the claim, so
    // the window starts there: a grant from earlier in the day — a gift, a
    // plan bonus, another client's own check-in — cannot confirm this claim
    // (issue #17). The far end stays open, because the upstream may post the
    // points a while after it answered the claim.
    const sinceMs = (record.lastClaimAtMs ?? localDayStartMs(Date.now(), timezoneId())) - GRANT_WINDOW_MS
    const alreadyClaimed = record.lastClaimResult === SIGNIN_CLAIM_RESULT.alreadyClaimed
    let before: CreditLotSnapshot | undefined
    if (!alreadyClaimed) {
      if (record.ledgerBefore === undefined) {
        const baseline = await readLedgerSnapshot(credential)
        if (baseline !== undefined) {
          pluginState = {
            ...pluginState,
            claims: {
              ...(pluginState.claims ?? {}),
              [id]: { ...record, ledgerBefore: Object.fromEntries(baseline) },
            },
          }
          await writePluginState(pluginState)
        }
        entry.error = PENDING_CLAIM_MESSAGE
        return
      }
      before = new Map(Object.entries(record.ledgerBefore))
    }
    const granted = await grantAppearedInLedger(credential, points, sinceMs, before)
    if (!granted) {
      entry.error = PENDING_CLAIM_MESSAGE
      return
    }
    entry.error = undefined
    const confirmedRecord: AccountClaimRecord = { ...record, confirmed: true }
    delete confirmedRecord.ledgerBefore
    pluginState = {
      ...pluginState,
      claims: {
        ...(pluginState.claims ?? {}),
        [id]: confirmedRecord,
      },
    }
    await writePluginState(pluginState)
  }

  /** The credit balance as the card and the browser half read it. */
  const buildCreditStatus = (): CreditStatus => {
    const snapshot = credits.snapshot
    const expiry = credits.expiry
    if (snapshot === undefined) {
      return { state: creditState, ...credits.error === undefined ? {} : { error: credits.error } }
    }
    return {
      state: 'ok',
      total: snapshot.summary.total,
      purchased: snapshot.summary.purchased,
      free: snapshot.summary.free,
      consumed: snapshot.consumed,
      updatedAtMs: snapshot.fetchedAtMs,
      ...expiry === undefined
        ? {}
        : {
            expiring: expiry.expiring,
            expiringLots: expiry.expiringLots,
            expiringSoon: expiry.expiringSoon,
            nextExpiryAtMs: expiry.nextExpiryAtMs,
            upcoming: expiry.upcoming,
          },
      ...credits.ledgerAtMs === undefined ? {} : { ledgerAtMs: credits.ledgerAtMs },
      ...credits.ledgerError === undefined ? {} : { ledgerError: credits.ledgerError },
    }
  }

  /**
   * The account's usage profile as the card reads it.
   *
   * The upstream's own summary of the account's history: how many days it has
   * been used in a row, how much it has consumed, and where it ranks. It is
   * about the account rather than about this host, which is what the pill's
   * own token count reports.
   */
  const buildUsageProfileStatus = (): UsageProfileStatus | undefined => {
    const profile = credits.usageProfile
    if (profile === undefined) {
      return credits.usageProfileError === undefined
        ? undefined
        : { state: 'unavailable', error: credits.usageProfileError }
    }
    // The models' shares are shares of what the models spent, which is the
    // window's own total when the upstream broke the days down by model. The
    // daily series is the fallback for an account whose days carry no model
    // rows: the two describe the same tokens.
    const profileTotalTokens = profile.modelTotals?.reduce((sum, entry) => sum + entry.tokens, 0)
      ?? profile.dailyUsage?.days.reduce((sum, day) => sum + day.tokens, 0)
      ?? 0
    return {
      state: 'ok',
      totalDays: profile.totalDays,
      activeDays: profile.activeDays,
      consecutiveDays: profile.currentConsecutiveDays,
      totalTokenConsumed: profile.totalTokenConsumed,
      rankingPercent: profile.usageRankingPercent,
      mostActiveDay: profile.mostActiveDay,
      dailyUsage: profile.dailyUsage,
      ...profile.modelTotals === undefined
        ? {}
        : {
          models: profile.modelTotals.map(entry => ({
            model: entry.model,
            tokens: entry.tokens,
            sharePercent: profileTotalTokens > 0
              ? (entry.tokens / profileTotalTokens) * 100
              : 0,
            ...entry.cacheHitPercent === undefined ? {} : { cacheHitPercent: entry.cacheHitPercent },
          })),
        },
      ...profile.cacheHitPercent === undefined ? {} : { cacheHitPercent: profile.cacheHitPercent },
      updatedAt: profile.lastUpdateTime,
    }
  }

  /**
   * This plugin's own version, read from the package it was installed as.
   *
   * It is read at runtime rather than written into the bundle, so the number
   * in a report is the number of the package that is actually installed — a
   * number baked in at build time would drift from it on the first release
   * that forgot to rebuild.
   *
   * A package root that cannot be read leaves the field out rather than
   * guessing: a wrong version in a report is worse than no version.
   */
  function readPluginVersion(): string | undefined {
    try {
      const manifest = JSON.parse(
        readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
      ) as { version?: unknown }
      return typeof manifest.version === 'string' ? manifest.version : undefined
    } catch {
      return undefined
    }
  }

  /** This plugin's own version, read once when it loads. */
  const PLUGIN_VERSION = readPluginVersion()

  /**
   * The facts a report needs, gathered in one place.
   *
   * Every line is a fact about this installation and nothing here changes
   * anything: the section exists so that a person can copy it into a report
   * without having to work out what to include.
   *
   * The host's own version is not in here, because the host does not offer
   * it to a plugin — a line that had to be guessed would be worse than no
   * line at all.
   */
  const buildDiagnostics = async (): Promise<DiagnosticsStatus> => {
    const auth = await buildAuthStatus()
    return {
      pluginVersion: PLUGIN_VERSION,
      region,
      // The same host serves more than one purpose, so the list is deduped:
      // a line that says the same thing twice is noise in a report.
      hosts: [...new Set([MINIMAX_GATEWAYS[region], MINIMAX_ACCOUNT_HOSTS[region], MINIMAX_API_HOSTS[region]])],
      authSource: auth.state === 'signed-in' ? buildLoginStatus().source : auth.state,
      catalogSource: catalog.source,
      lastUpstreamError,
      ...capability === undefined ? {} : { capability: capability.findings },
    }
  }

  /**
   * The plan the account holds, as the card reads it.
   *
   * It comes from the same membership answer as the balance, so it is free.
   */
  const buildPlanStatus = (): PlanStatus | undefined => {
    const held = credits.plan
    if (held === undefined) return undefined
    return {
      active: held.active,
      tier: held.tier,
      expiresAtMs: held.expiresAtMs,
      ...held.planType === undefined ? {} : { planType: held.planType },
      ...held.willRenewal === undefined ? {} : { willRenewal: held.willRenewal },
      ...held.canUpgrade === undefined ? {} : { canUpgrade: held.canUpgrade },
      ...held.nextPlanName === undefined ? {} : { nextPlanName: held.nextPlanName },
      ...held.upgradeAction === undefined ? {} : { upgradeAction: held.upgradeAction },
      ...held.isProBuilder === undefined ? {} : { isProBuilder: held.isProBuilder },
      ...held.migratedToOp === undefined ? {} : { migratedToOp: held.migratedToOp },
      ...held.comboId === undefined ? {} : { comboId: held.comboId },
      ...held.pendingCredit === undefined ? {} : { pendingCredit: held.pendingCredit },
      ...held.dailyGiftCredit === undefined ? {} : { dailyGiftCredit: held.dailyGiftCredit },
    }
  }

  /**
   * The limited-time activity the account can take part in, as the card reads it.
   *
   * It comes from the same membership answer as the balance and the plan, so
   * it is free, and it is worth showing because it changes what a request
   * costs while it runs.
   */
  const buildActivityStatus = (): ActivityStatus | undefined => {
    const notice = credits.activity
    if (notice === undefined) return undefined
    return {
      subtitle: notice.subtitle,
      ...notice.tooltip === undefined ? {} : { tooltip: notice.tooltip },
    }
  }

  /**
   * How the account wants its allowance and its credits spent.
   *
   * Both flags are the upstream's own, and they are read from the same answer
   * the plan key comes from, so they cost nothing extra. They are shown rather
   * than decided: the upstream is what meters a request, and the plugin's job
   * is to say what the position is and to offer to change it.
   */
  const buildPreferenceStatus = (): PreferenceStatus => {
    const held = credits.preferences
    return {
      ...held?.fallbackEnabled === undefined ? {} : { fallbackEnabled: held.fallbackEnabled },
      ...held?.creditFirstForHighCost === undefined ? {} : { creditFirstForHighCost: held.creditFirstForHighCost },
      ...credits.preferencesAtMs === undefined ? {} : { updatedAtMs: credits.preferencesAtMs },
      ...credits.preferencesError === undefined ? {} : { error: credits.preferencesError },
    }
  }

  /**
   * The reset cards the account holds, as the card reads them.
   *
   * They come from their own endpoint, because the membership answer does not
   * carry them. A card is worth showing while it still works: it is what lets
   * an account whose window is spent start a new one, and its deadline is what
   * makes it worth using before it expires.
   */
  const buildResetCardsStatus = (): ResetCardStatus | undefined => {
    const cards = credits.resetCards
    if (cards.length === 0) return undefined
    return {
      count: cards.length,
      cards: cards.map(card => ({
        id: card.id,
        ...card.label === undefined ? {} : { label: card.label },
        ...card.trigger === undefined ? {} : { trigger: card.trigger },
        ...card.sourceType === undefined ? {} : { sourceType: card.sourceType },
        expiresAtMs: card.expiresAtMs,
        // The pair is what the spend call needs: a card shown without it can
        // still be counted and dated, but pressing it would only fail.
        ...card.outBizNo === undefined ? {} : { outBizNo: card.outBizNo },
      })),
    }
  }

  /**
   * The model list, as the card reads it.
   *
   * The upstream catalog says more about each model than its name and its
   * window: which one it recommends, which reasoning levels it serves, and how
   * many attachments it takes. The account's own answer says which of them
   * this account may use.
   */
  const buildModelStatus = (): ModelStatus[] => {
    const access = new Map(credits.modelAccess.map(entry => [entry.modelId, entry]))
    return catalog.current().map((model) => {
      const state = access.get(model.id)
      return {
        id: model.id,
        name: model.name,
        contextWindow: model.contextWindow,
        ...model.recommended === true ? { recommended: true } : {},
        ...model.effortLevels === undefined ? {} : { effortLevels: [...model.effortLevels] },
        ...model.capabilities?.maxAttachmentsCount === undefined
          ? {}
          : { maxAttachments: model.capabilities.maxAttachmentsCount },
        ...model.capabilities?.maxImagesPerRequest === undefined
          ? {}
          : { maxImages: model.capabilities.maxImagesPerRequest },
        ...model.thinkingMode === undefined ? {} : { thinkingMode: model.thinkingMode },
        ...model.thinkingDefault === undefined ? {} : { thinkingDefault: model.thinkingDefault },
        ...model.hint === undefined ? {} : { hint: model.hint },
        ...model.reasoningSummary === undefined ? {} : { reasoningSummary: model.reasoningSummary },
        ...state === undefined ? {} : { accessState: state.accessState },
      }
    })
  }

  /** The plan's rolling usage windows as the card reads them. */
  const buildRateLimitStatus = (): RateLimitStatus => {
    if (creditState === 'signed-out' || creditState === 'expired') {
      return { state: creditState }
    }
    const windows = credits.rateLimit
    if (windows === undefined) {
      return {
        state: 'unavailable',
        ...credits.rateLimitAbsence === undefined ? {} : { reason: credits.rateLimitAbsence },
        ...credits.rateLimitError === undefined ? {} : { error: credits.rateLimitError },
      }
    }
    return {
      state: 'ok',
      interval: windows.interval,
      weekly: windows.weekly,
      ...credits.rateLimitAtMs === undefined ? {} : { updatedAtMs: credits.rateLimitAtMs },
    }
  }

  /** What this host's own requests have used. */
  const buildUsageStatus = (): UsageStatus => {
    const totals = meter.totals()
    const last = meter.last
    return {
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
      cacheReadTokens: totals.cacheReadTokens,
      cacheWriteTokens: totals.cacheWriteTokens,
      reasoningTokens: totals.reasoningTokens,
      estimatedCny: meter.estimatedCny(),
      ...last?.cny === undefined ? {} : { lastCny: last.cny },
      ...last === undefined ? {} : { lastModel: last.model },
      requests: meter.records.length,
    }
  }

  /** The check-in cycle of one account, as the card reads it. */
  const buildSigninStatus = (id: string = DEFAULT_ACCOUNT_ID): SigninStatus | undefined => {
    const entry = signinStates.get(id)
    const panel = entry?.panel
    if (panel === undefined && entry?.error === undefined) return undefined
    const today = panel?.days.find(day => day.isToday)
    const record = claimRecordFor(id)
    return {
      state: panel === undefined ? 'unavailable' : 'ok',
      ...today === undefined
        ? {}
        : {
            today: {
              dayNo: today.dayNo,
              points: today.points,
              status: today.status,
              claimable: today.status === SIGNIN_DAY_STATUS.claimable,
              claimed: today.status === SIGNIN_DAY_STATUS.claimed,
            },
          },
      ...panel === undefined
        ? {}
        : {
            days: panel.days.map(day => ({
              dayNo: day.dayNo,
              points: day.points,
              status: day.status,
              isToday: day.isToday,
            })),
            cyclePoints: panel.days.reduce((sum, day) => sum + day.points, 0),
          },
      autoCheckin: pluginState.autoCheckin,
      ...record?.lastClaimDay === undefined ? {} : { lastClaimDay: record.lastClaimDay },
      ...record?.lastClaimAtMs === undefined ? {} : { lastClaimAtMs: record.lastClaimAtMs },
      ...record?.lastClaimPoints === undefined ? {} : { lastClaimPoints: record.lastClaimPoints },
      ...record?.confirmed === undefined ? {} : { lastClaimConfirmed: record.confirmed },
      ...entry?.claim === undefined
        ? {}
        : { lastClaimResult: entry.claim.result, lastClaimPoints: entry.claim.points },
      ...entry?.error === undefined ? {} : { error: entry.error },
    }
  }

  /** How the plugin is signed in, as the card reads it. */
  const buildLoginStatus = (): LoginStatus => {
    const session = pluginState.deviceLogin
    const pending = loginPending && session !== undefined
    return {
      state: pending ? 'pending' : loginSource === undefined ? 'signed-out' : 'signed-in',
      ...loginSource === undefined ? {} : { source: loginSource },
      ...pending && session !== undefined
        ? {
            userCode: session.userCode,
            verificationUri: session.verificationUri,
            verificationUriComplete: session.verificationUriComplete,
            expiresAtMs: session.expiresAtMs,
          }
        : {},
    }
  }

  /** A pending device login that is adding an account, when one is waiting. */
  const buildAccountLoginStatus = (): LoginStatus | undefined => {
    const session = pluginState.accountLogin
    if (session === undefined) return undefined
    return {
      state: 'pending',
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      verificationUriComplete: session.verificationUriComplete,
      expiresAtMs: session.expiresAtMs,
    }
  }

  /** Expiry facts about one credential, in the shape the card reads. */
  const describeAccountExpiry = (expiresAtMs: number | undefined, now: number): Pick<AccountStatus, 'state' | 'daysRemaining' | 'expiry' | 'expiresAtMs'> => {
    if (expiresAtMs === undefined) return { state: 'signed-in' }
    if (expiresAtMs <= now) return { state: 'expired', daysRemaining: 0, expiry: 'expired', expiresAtMs }
    const claims = { exp: Math.floor(expiresAtMs / 1000) }
    return {
      state: 'signed-in',
      daysRemaining: Math.max(1, Math.ceil((expiresAtMs - now) / (24 * 60 * 60 * 1000))),
      expiry: expiryLevel(claims, now),
      expiresAtMs,
    }
  }

  /** One account's check-in, in the short form the pool list reads. */
  const buildAccountSignin = (id: string): AccountStatus['signin'] | undefined => {
    const entry = signinStates.get(id)
    const record = claimRecordFor(id)
    if (entry === undefined && record === undefined) return undefined
    if (entry?.panel === undefined && entry?.error === undefined && record === undefined) return undefined
    const today = entry?.panel?.days.find(day => day.isToday)
    return {
      ...today === undefined
        ? {}
        : {
            claimableToday: today.status === SIGNIN_DAY_STATUS.claimable,
            claimedToday: today.status === SIGNIN_DAY_STATUS.claimed,
          },
      ...record?.lastClaimDay === undefined ? {} : { lastClaimDay: record.lastClaimDay },
      ...record?.lastClaimAtMs === undefined ? {} : { lastClaimAtMs: record.lastClaimAtMs },
      ...record?.lastClaimPoints === undefined ? {} : { lastClaimPoints: record.lastClaimPoints },
      ...record?.lastClaimResult === undefined ? {} : { lastClaimResult: record.lastClaimResult },
      ...record?.confirmed === undefined ? {} : { lastClaimConfirmed: record.confirmed },
      ...entry?.error === undefined ? {} : { error: entry.error },
    }
  }

  /**
   * Every account in the pool, primary first.
   *
   * The primary account is the one the plugin has always had: the single
   * credential file or the desktop app's login. Extra accounts come after it,
   * each with its own credential and its own check-in record.
   */
  /** The cooldown a card should show for one account, when it is cooling down. */
  const cooldownFields = (id: string, now: number): Partial<AccountStatus> => {
    const cooldown = rotationOf().cooldowns?.[id]
    if (cooldown === undefined || cooldown.untilMs <= now) return {}
    return { cooldownUntilMs: cooldown.untilMs, cooldownReason: cooldown.kind }
  }

  const buildAccountsStatus = async (now = Date.now()): Promise<AccountStatus[]> => {
    const doc = await readAccountsDocument()
    const selectedId = activeAccountIdFrom(doc)
    const accounts: AccountStatus[] = []
    const primaryCred = await readPluginCredential()
    const primary = await resolveDefaultAccountCredential(now)
    const primarySignin = buildAccountSignin(DEFAULT_ACCOUNT_ID)
    if (primary.state === 'signed-in') {
      const source = primaryCred !== undefined
        ? 'plugin'
        : desktopOauth?.state === 'signed-in' ? 'desktop-app' : 'plugin'
      accounts.push({
        id: DEFAULT_ACCOUNT_ID,
        active: selectedId === DEFAULT_ACCOUNT_ID,
        source,
        ...describeAccountExpiry(primary.credential.expiresAtMs, now),
        ...primarySignin === undefined ? {} : { signin: primarySignin },
      })
    } else {
      // A pre-OAuth desktop install leaves only the legacy JWT, which the
      // gateway still accepts; report it as the desktop app's sign-in rather
      // than as signed out.
      const legacy = primaryCred === undefined && !revokedByServer ? await readCredential() : undefined
      if (legacy?.state === 'signed-in') {
        accounts.push({
          id: DEFAULT_ACCOUNT_ID,
          active: selectedId === DEFAULT_ACCOUNT_ID,
          source: 'desktop-app',
          ...describeAccountExpiry(legacy.credential.claims.exp * 1000, now),
          ...primarySignin === undefined ? {} : { signin: primarySignin },
        })
      } else {
        accounts.push({
          id: DEFAULT_ACCOUNT_ID,
          active: selectedId === DEFAULT_ACCOUNT_ID,
          source: primaryCred !== undefined ? 'plugin' : desktopOauth === undefined ? 'none' : 'desktop-app',
          state: primary.state,
          ...revokedByServer ? { needsLogin: true } : {},
          ...primarySignin === undefined ? {} : { signin: primarySignin },
        })
      }
    }
    for (const account of doc.accounts) {
      const signin = buildAccountSignin(account.id)
      const base: AccountStatus = {
        id: account.id,
        ...account.label === undefined ? {} : { label: account.label },
        active: selectedId === account.id,
        source: 'plugin',
        state: 'signed-out',
      }
      if (account.needsLogin === true) {
        accounts.push({ ...base, needsLogin: true, ...signin === undefined ? {} : { signin } })
        continue
      }
      accounts.push({
        ...base,
        ...describeAccountExpiry(account.credential.expiresAtMs, now),
        ...signin === undefined ? {} : { signin },
      })
    }
    return accounts.map(account => ({ ...account, ...cooldownFields(account.id, now) }))
  }

  const { adapter, invalidate } = createMinimaxCodeAdapter({
    catalog,
    region: () => region,
    resolveApiKey: async () => (await readNow())?.token,
    // The gateway needs `Authorization: Bearer`, which only the model
    // descriptor can carry; see `bearerToken` for why it reads synchronously.
    // The value is the one the last credential resolution produced, so a
    // sign-in that came from the plugin alone is carried as well.
    bearerToken: () => modelToken,
    // The pool chooses here, not at the last manual switch: a request is sent
    // with the selected account while it is healthy, and with the next usable
    // one while it cools down. A single account resolves exactly as before.
    beforeCall: chooseAccountForCall,
    currentAccountId: () => requestAccountId,
    onCallOutcome: recordCallOutcome,
    // Image input: the catalog advertises `image` for models that take it, and
    // these two hooks are what lets pi-ai turn a durable attachment into the
    // request bytes that modality promises. Without them every image upload
    // fails as `UNSUPPORTED_CONTENT` before reaching the gateway.
    ...imageInputHooks(ctx),
    // Every response carries its own usage counters, so the consumption of
    // this host is measured rather than estimated.
    onUsage: (model, usage) => {
      meter.record(model, usage)
      // A finished request is the moment the balance moved, so it is also the
      // moment worth re-reading it.
      void refreshCredits()
    },
    imageGeneration: {
      getDefaults: () => ({
        aspectRatio: normalizeAspectRatio(pluginState.imageAspectRatio) ?? DEFAULT_IMAGE_ASPECT_RATIO,
        area: normalizeImageArea(pluginState.imageArea) ?? DEFAULT_IMAGE_AREA,
      }),
      execute: async (request) => {
        try {
          const token = await resolveGatewayToken()
          const result = await generateImages({
            token,
            region,
            prompt: request.prompt,
            aspectRatio: request.aspectRatio,
            area: request.area,
            count: request.count,
          })
          return await materializeGeneratedImages(result, {
            download: (url) => downloadImage(url),
            saveAttachment: (bytes, mediaType) => saveGeneratedImage(bytes, mediaType),
          })
        } catch (error) {
          if (error instanceof GenerationError) {
            lastUpstreamError = error.verdict.upstream?.message ?? error.message
          }
          throw error
        }
      },
    },
  })

  // No disposer is kept: `registerAdapter` releases its routes with the fiber
  // (LlmRuntime.registerAdapter: "Disposed with the fiber"). Calling the handle
  // here would run an async disposer that unload never awaits.
  ctx.llm.registerAdapter(['minimaxcode'], adapter)

  /**
   * The sign-in state the card reports.
   *
   * It describes the credential the gateway will actually be called with, not
   * a particular file on disk: the card exists to answer "will a request
   * work", and a token the server refused is not a sign-in however unexpired
   * it looks. Reading the legacy JWT alone is what made a machine whose model
   * gateway was working report a signed-out, expired card.
   */
  const buildAuthStatus = async (): Promise<StatusDeps['auth']> => {
    // A refusal belongs to the primary account. When another account is the
    // one selected, a refused primary credential is reported on the primary
    // account's own row and must not blank out the selected account's card.
    if (revokedByServer && await activeAccountId() === DEFAULT_ACCOUNT_ID) {
      return { state: 'signed-out', reason: 'credential-revoked' }
    }
    const current = await readNow()
    if (current !== undefined) {
      const remaining = expiresInMs(current.claims)
      if (remaining <= 0) return { state: 'expired', reason: 'credential-expired' }
      return {
        state: 'signed-in',
        daysRemaining: Math.ceil(remaining / (24 * 60 * 60 * 1000)),
        expiry: expiryLevel(current.claims),
      }
    }
    // The desktop app's own credential is the one current installs hold, so its
    // verdict is the specific one: an expired grant is fixed by opening the app,
    // a store this plugin cannot read needs a sign-in from the card, and a
    // credential file the app has moved on from needs the app to settle it.
    if (desktopOauth?.state === 'expired') return { state: 'expired', reason: 'desktop-token-expired' }
    if (desktopOauth?.state === 'signed-out'
      && (desktopOauth.reason === 'store-not-file' || desktopOauth.reason === 'inconsistent')) {
      return { state: 'signed-out', reason: desktopOauth.reason }
    }
    const state = await readCredential()
    if (state.state === 'expired') return { state: 'expired' }
    if (state.state === 'signed-out') return { state: 'signed-out', reason: state.reason }
    return { state: 'signed-in' }
  }

  /** Which account the last request used, when the pool made the choice. */
  const buildRotationStatus = () => {
    const rotation = rotationOf()
    const lastSelection = rotation.lastSelection
    const recent = rotation.recent
    if (lastSelection === undefined && recent === undefined) return undefined
    return {
      ...lastSelection === undefined ? {} : { lastSelection },
      ...recent === undefined ? {} : { recent },
    }
  }

  /** Build the document the card renders, without ever exposing the token. */
  const buildStatus = async () => {
    await ensureState()
    // The daily choice comes first: it may move the pool onto another
    // account, and the balance read below has to belong to the account that
    // is in charge when it is read.
    await autoSelectAccount()
    // The balance and the cycle are read on demand: a card that is never
    // opened costs the account API nothing. They come first because a
    // credential the server refuses is repaired, or dropped, while they run —
    // and the sign-in state below has to describe what is left afterwards.
    await refreshCredits()
    await refreshSignin()
    // The catalog is refreshed in the background: the answer here is about
    // what is known now, and the retry that may improve it should not make
    // the card wait for a network round trip.
    scheduleCatalogRefresh()
    const currentAccountId = await activeAccountId()
    return statusDocument({
      auth: await buildAuthStatus(),
      region,
      catalogSource: catalog.source,
      catalogError: catalog.error,
      models: buildModelStatus(),
      refreshing,
      credits: buildCreditStatus(),
      rateLimit: buildRateLimitStatus(),
      usage: buildUsageStatus(),
      signin: buildSigninStatus(currentAccountId),
      login: buildLoginStatus(),
      accounts: await buildAccountsStatus(),
      autoSelect: (await readAccountsDocument()).autoSelect === true,
      accountLogin: buildAccountLoginStatus(),
      rotation: buildRotationStatus(),
      usageProfile: buildUsageProfileStatus(),
      plan: buildPlanStatus(),
      activity: buildActivityStatus(),
      resetCards: buildResetCardsStatus(),
      resetCardsError: credits.resetCardsError,
      preferences: buildPreferenceStatus(),
      capability,
      diagnostics: await buildDiagnostics(),
      showPill: pluginState.showPill ?? true,
      // Hidden until it is switched on: the entry is a button in every
      // composer's tool row, and most people never generate from there.
      showGenerateDock: pluginState.showGenerateDock ?? false,
      // Shown by default, as it was before it could be hidden. Turning it
      // off removes the sidebar entry and its panel rather than leaving an
      // empty console behind.
      showPanel: pluginState.showPanel ?? true,
      // Which kind of generation the composer entry starts with. The picture
      // is what the entry did before it could make videos, so it stays the
      // default; the choice is remembered either way.
      dockMode: pluginState.dockMode ?? 'image',
      imageDefaults: {
        aspectRatio: normalizeAspectRatio(pluginState.imageAspectRatio) ?? DEFAULT_IMAGE_ASPECT_RATIO,
        area: normalizeImageArea(pluginState.imageArea) ?? DEFAULT_IMAGE_AREA,
      },
      generation: {
        imageModels: [...IMAGE_MODELS],
        imageAspectRatios: [...IMAGE_ASPECT_RATIOS],
        imageAreas: [...IMAGE_AREAS],
        videoModels: [...VIDEO_MODELS],
        videoDurations: [...VIDEO_DURATIONS],
        videoResolutions: [...VIDEO_RESOLUTIONS],
        videoRatios: [...VIDEO_RATIOS],
        videoModelOptions: Object.fromEntries(
          VIDEO_MODEL_OPTIONS.map(option => [
            option.id,
            {
              durations: [...option.durations],
              resolutions: [...option.resolutions],
              ratios: [...option.ratios],
            },
          ]),
        ),
      },
    })
  }

  // Prime the catalog once at start so the picker is not empty on first open.
  void (async () => {
    await ensureState()
    const current = await readNow()
    if (current !== undefined) {
      region = pickRegion(undefined)
      await refreshCatalog(current)
      invalidate()
    }
  })().catch(() => {
    // Activation runs outside any caller's promise chain: a failure here would
    // escape as an unhandled rejection and the host would exit.
  })

  /**
   * The actions the card can ask for.
   *
   * Every one of them is a request the person made by clicking something, so
   * they are all safe to repeat: a claim that was already made upstream
   * answers "already claimed", and a sign-in that is already waiting answers
   * with the same device code.
   */
  const runAction = async (action: string, body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    await ensureState()
    switch (action) {
      case 'claim': {
        // A named account claims for itself; without one the selected account
        // claims, which is what the single-account card has always meant.
        const accountId = typeof body.accountId === 'string' && body.accountId.length > 0
          ? body.accountId
          : await activeAccountId()
        const state = await resolveAccountCredentialFor(accountId)
        if (state.state !== 'signed-in') {
          return { ok: false, accountId, state: state.state, error: '尚未登录' }
        }
        const attempt = await performClaim(accountId, state.credential)
        const entry = signinStates.get(accountId)
        if (attempt.kind === 'answered') {
          return { ok: true, accountId, claim: attempt.claim, panel: entry?.panel, outcome: attempt.outcome }
        }
        if (attempt.kind === 'pending') {
          // The day is recorded and must not be claimed again, but the points
          // are not confirmed yet. Keep ok:false (it is not a success) and
          // name the state, so the card does not print this as a failure.
          return { ok: false, accountId, outcome: 'pending', error: entry?.error ?? PENDING_CLAIM_MESSAGE }
        }
        return { ok: false, accountId, error: entry?.error ?? '签到失败' }
      }
      case 'login-start': {
        const session = await startDeviceLogin(region)
        if (session === undefined) {
          return { ok: false, error: '没有拿到设备码' }
        }
        pluginState = { ...pluginState, deviceLogin: session }
        await writePluginState(pluginState)
        loginPending = true
        return {
          ok: true,
          userCode: session.userCode,
          verificationUri: session.verificationUri,
          verificationUriComplete: session.verificationUriComplete,
          expiresAtMs: session.expiresAtMs,
        }
      }
      case 'login-poll': {
        const session = pluginState.deviceLogin
        if (session === undefined) {
          return { ok: false, state: 'signed-out', error: '没有待完成的登录' }
        }
        const result = await pollDeviceLogin(session, region)
        if (result.state === 'signed-in') {
          await saveCredentialFor(DEFAULT_ACCOUNT_ID, result.credential)
          pluginState = { ...pluginState, deviceLogin: undefined }
          await writePluginState(pluginState)
          loginPending = false
          revokedByServer = false
          loginSource = 'plugin'
          modelToken = result.credential.accessToken
          // A fresh sign-in changes what the models and the balance are, so
          // both are worth reading again.
          catalog.invalidate()
          lastCatalogAtMs = 0
          lastCreditAtMs = 0
          lastSigninAtMs = 0
          signinStates.delete(DEFAULT_ACCOUNT_ID)
          void readNow()
          return { ok: true, state: 'signed-in' }
        }
        if (result.state === 'expired' || result.state === 'denied') {
          pluginState = { ...pluginState, deviceLogin: undefined }
          await writePluginState(pluginState)
          loginPending = false
          return { ok: false, state: result.state, error: result.message }
        }
        return { ok: true, state: result.state }
      }
      case 'account-login-start': {
        // Adding an account never touches the primary credential: the new
        // account is written to the accounts file and selected only when the
        // person switches to it.
        const session = await startDeviceLogin(region)
        if (session === undefined) {
          return { ok: false, error: '没有拿到设备码' }
        }
        pluginState = { ...pluginState, accountLogin: session }
        await writePluginState(pluginState)
        return {
          ok: true,
          userCode: session.userCode,
          verificationUri: session.verificationUri,
          verificationUriComplete: session.verificationUriComplete,
          expiresAtMs: session.expiresAtMs,
        }
      }
      case 'account-login-poll': {
        const session = pluginState.accountLogin
        if (session === undefined) {
          return { ok: false, state: 'signed-out', error: '没有待完成的账号登录' }
        }
        const result = await pollDeviceLogin(session, region)
        if (result.state === 'signed-in') {
          let id = ''
          await updateAccountsDocument(doc => {
            id = newAccountId(doc)
            const account: StoredAccount = { id, addedAtMs: Date.now(), credential: result.credential }
            return { ...doc, accounts: [...doc.accounts, account] }
          })
          pluginState = { ...pluginState, accountLogin: undefined }
          await writePluginState(pluginState)
          // The new account's check-in is read on the next status read; the
          // active account is left as it was — switching is the user's call.
          lastSigninAtMs = 0
          return { ok: true, state: 'signed-in', accountId: id }
        }
        if (result.state === 'expired' || result.state === 'denied') {
          pluginState = { ...pluginState, accountLogin: undefined }
          await writePluginState(pluginState)
          return { ok: false, state: result.state, error: result.message }
        }
        return { ok: true, state: result.state }
      }
      case 'account-remove': {
        const accountId = typeof body.accountId === 'string' ? body.accountId : ''
        if (accountId.length === 0 || accountId === DEFAULT_ACCOUNT_ID) {
          return { ok: false, error: '主账号不能移除' }
        }
        let removed = false
        let wasActive = false
        await updateAccountsDocument(doc => {
          if (!doc.accounts.some(account => account.id === accountId)) return doc
          removed = true
          wasActive = activeAccountIdFrom(doc) === accountId
          return {
            ...doc,
            ...(wasActive ? { activeId: DEFAULT_ACCOUNT_ID } : {}),
            accounts: doc.accounts.filter(account => account.id !== accountId),
          }
        })
        if (!removed) return { ok: false, error: '账号不存在' }
        signinStates.delete(accountId)
        if (pluginState.claims?.[accountId] !== undefined) {
          const rest = { ...pluginState.claims }
          delete rest[accountId]
          pluginState = { ...pluginState, claims: rest }
          await writePluginState(pluginState)
        }
        if (wasActive) dropActiveCaches()
        return { ok: true, accountId }
      }
      case 'switchAccount': {
        const accountId = typeof body.accountId === 'string' ? body.accountId : ''
        if (accountId.length === 0) {
          return { ok: false, error: '缺少账号标识' }
        }
        let refusal: string | undefined
        await updateAccountsDocument(doc => {
          if (accountId !== DEFAULT_ACCOUNT_ID) {
            const account = doc.accounts.find(entry => entry.id === accountId)
            if (account === undefined) {
              refusal = '账号不存在'
              return doc
            }
            if (account.needsLogin === true) {
              refusal = '该账号需要重新登录'
              return doc
            }
          }
          // The selection is saved as given; `default` names the primary account.
          return { ...doc, activeId: accountId }
        })
        if (refusal !== undefined) return { ok: false, error: refusal }
        dropActiveCaches()
        void readNow()
        return { ok: true, activeId: accountId }
      }
      case 'pillVisible': {
        // A display choice: it changes nothing about the account and
        // nothing about what the plugin does, so it takes effect at once and
        // there is no draft to save. The next status read carries it, and
        // the composer picks it up from there.
        const showPill = body.showPill
        if (typeof showPill !== 'boolean') {
          return { ok: false, error: 'showPill 必须是布尔值' }
        }
        pluginState = { ...pluginState, showPill }
        await writePluginState(pluginState)
        return { ok: true, showPill }
      }
      case 'autoSelect': {
        // The daily choice is a setting about which account the pool sits on,
        // not a display choice: it changes where the requests go, so it is
        // written to the accounts file rather than to the plugin's state.
        const autoSelect = body.autoSelect
        if (typeof autoSelect !== 'boolean') {
          return { ok: false, error: 'autoSelect 必须是布尔值' }
        }
        await updateAccountsDocument(doc => ({
          ...doc,
          autoSelect,
          // Turning it off forgets the day: the switch was off when that day
          // was chosen, so the record does not describe the choice in force.
          ...autoSelect ? {} : { lastAutoSelectDay: undefined },
        }))
        // Turning it on chooses at once: waiting for the next status read
        // would leave the person wondering whether it had taken.
        const chosen = autoSelect ? await autoSelectAccount({ force: true }) : undefined
        return { ok: true, autoSelect, ...chosen === undefined ? {} : { activeId: chosen } }
      }
      case 'dockVisible': {
        // The same kind of choice as the pill: a display switch that takes
        // effect on the next status read. It defaults to off, so the entry
        // stays out of the composer until it is asked for.
        const showGenerateDock = body.showGenerateDock
        if (typeof showGenerateDock !== 'boolean') {
          return { ok: false, error: 'showGenerateDock 必须是布尔值' }
        }
        pluginState = { ...pluginState, showGenerateDock }
        await writePluginState(pluginState)
        return { ok: true, showGenerateDock }
      }
      case 'panelVisible': {
        // Another display choice, defaulting to on as it was before this
        // switch existed. The client watches status and removes both sidebar
        // registrations when it is turned off.
        const showPanel = body.showPanel
        if (typeof showPanel !== 'boolean') {
          return { ok: false, error: 'showPanel 必须是布尔值' }
        }
        pluginState = { ...pluginState, showPanel }
        await writePluginState(pluginState)
        return { ok: true, showPanel }
      }
      case 'dockMode': {
        // The kind of generation the composer entry starts with. It is a
        // display choice like the others: it spends nothing and changes
        // nothing upstream, so it takes effect at once and is remembered.
        const mode = body.mode
        if (mode !== 'image' && mode !== 'video') {
          return { ok: false, error: 'mode 必须是 image 或 video' }
        }
        pluginState = { ...pluginState, dockMode: mode }
        await writePluginState(pluginState)
        return { ok: true, dockMode: mode }
      }
      case 'imageOptions': {
        const nextAspect = body.aspectRatio === undefined
          ? (normalizeAspectRatio(pluginState.imageAspectRatio) ?? DEFAULT_IMAGE_ASPECT_RATIO)
          : normalizeAspectRatio(body.aspectRatio)
        if (nextAspect === undefined) {
          return { ok: false, error: '不支持的画幅比例' }
        }
        const nextArea = body.area === undefined
          ? (normalizeImageArea(pluginState.imageArea) ?? DEFAULT_IMAGE_AREA)
          : normalizeImageArea(body.area)
        if (nextArea === undefined) {
          return { ok: false, error: '不支持的清晰度' }
        }
        pluginState = { ...pluginState, imageAspectRatio: nextAspect, imageArea: nextArea }
        await writePluginState(pluginState)
        return { ok: true, aspectRatio: nextAspect, area: nextArea }
      }
      case 'settings': {
        const autoCheckin = body.autoCheckin
        if (typeof autoCheckin !== 'boolean') {
          return { ok: false, error: 'autoCheckin 必须是布尔值' }
        }
        pluginState = { ...pluginState, autoCheckin }
        await writePluginState(pluginState)
        // Turning the claim on is only useful if the cycle is read, and the
        // claim itself happens on the next read.
        if (autoCheckin) void refreshSignin()
        return { ok: true, autoCheckin }
      }
      case 'creditFallback': {
        const enabled = body.enabled
        if (typeof enabled !== 'boolean') {
          return { ok: false, error: 'enabled 必须是布尔值' }
        }
        const state = await resolveAccountCredential()
        if (state.state !== 'signed-in') {
          return { ok: false, state: state.state, error: '尚未登录' }
        }
        const fallbackEnabled = await setCreditFallback(state.credential, region, enabled, fetch)
        credits.applyPreference('fallback', fallbackEnabled)
        return { ok: true, fallbackEnabled }
      }
      case 'creditFirstForHighCost': {
        const enabled = body.enabled
        if (typeof enabled !== 'boolean') {
          return { ok: false, error: 'enabled 必须是布尔值' }
        }
        const state = await resolveAccountCredential()
        if (state.state !== 'signed-in') {
          return { ok: false, state: state.state, error: '尚未登录' }
        }
        // The upstream refuses this flag while the fallback one is off, so the
        // refusal is made here instead of being discovered upstream. A first
        // read that has not landed yet is not the same as "off": it is read
        // once more rather than letting a request through that would fail.
        if (enabled) {
          if (credits.preferences === undefined) {
            await credits.refreshPreferences(state.credential, region, fetch)
          }
          if (credits.preferences?.fallbackEnabled === false) {
            return { ok: false, error: '请先开启「额度用尽后使用积分」' }
          }
        }
        const creditFirstForHighCost = await setCreditFirstForHighCost(state.credential, region, enabled, fetch)
        credits.applyPreference('highCost', creditFirstForHighCost)
        return { ok: true, creditFirstForHighCost }
      }
      case 'resetCardUse': {
        // Spending a card cannot be undone, so it only happens on a request
        // that says so in as many words.
        if (body.confirm !== true) {
          return { ok: false, error: '需要确认后才会使用重置卡' }
        }
        const sourceType = typeof body.sourceType === 'string' ? body.sourceType : ''
        const outBizNo = typeof body.outBizNo === 'string' ? body.outBizNo : ''
        if (sourceType.length === 0 || outBizNo.length === 0) {
          return { ok: false, error: '缺少重置卡的标识' }
        }
        const state = await resolveAccountCredential()
        if (state.state !== 'signed-in') {
          return { ok: false, state: state.state, error: '尚未登录' }
        }
        const outcome = await useResetCard(state.credential, region, { sourceType, outBizNo }, fetch)
        if (!outcome.spent) {
          return { ok: false, ...outcome.error === undefined ? {} : { error: outcome.error }, ...outcome.outcome === undefined ? {} : { outcome: outcome.outcome } }
        }
        // The windows and the card list both changed, so both are read again
        // rather than waiting out their own TTLs.
        lastCreditAtMs = 0
        void refreshCredits()
        return { ok: true, ...outcome.outcome === undefined ? {} : { outcome: outcome.outcome } }
      }
      default:
        return { ok: false, error: `未知操作: ${action}` }
    }
  }

  /**
   * The desktop account's OAuth bearer, as the gateway wants it.
   *
   * Generation goes through the managed code gateway with the same bearer
   * the account reads use. The old route (fetch an open-platform `sk-cp-`
   * key from the credit endpoint) is gone upstream: since app 3.1.30 the
   * credit answer no longer carries a key, and the gateway accepts the OAuth
   * bearer directly.
   */
  const resolveGatewayToken = async (): Promise<string> => {
    const account = await resolveAccountCredential()
    if (account.state !== 'signed-in') {
      // Refused here, before the request left: nothing was spent.
      throw new GenerationError('尚未登录 MiniMax Code', undefined, { kind: 'credentials', charged: false })
    }
    return account.credential.token
  }

  /**
   * Commit a generated picture to the host's attachment store.
   *
   * The store is read per request: the host may provide it after this plugin
   * loads, and a host without one must still show the picture. The media type
   * is narrowed to the four the store accepts, because it checks the declared
   * type against the decoded bytes.
   *
   * @returns The durable reference, when the picture was stored.
   */
  const saveGeneratedImage = async (
    bytes: Uint8Array,
    mediaType: string,
  ): Promise<Record<string, unknown> | undefined> => {
    const store = ctx.get('attachments')
    if (store === undefined) return undefined
    const type = mediaType === 'image/png' || mediaType === 'image/webp' || mediaType === 'image/gif'
      ? mediaType
      : 'image/jpeg'
    try {
      const ref = await store.saveImage({ data: bytes, mediaType: type, name: 'minimax-h3-image' })
      return { attachmentId: ref.attachmentId, width: ref.width, height: ref.height, bytes: ref.bytes }
    } catch {
      // A store that refuses the picture must not fail the generation: the
      // inline copy is still shown.
      return undefined
    }
  }

  /**
   * Make a picture or start a video.
   *
   * A picture comes back at once, as bytes: the upstream's link is good for
   * a day, and a link that expires would leave the picture behind. A video
   * is a task that takes a minute and a half, so this answers with the task's
   * identifier and the card polls for the result.
   */
  const runGeneration = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const kind = body.kind
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
    // A refusal this plugin makes before the request leaves the process:
    // nothing was spent, and the kind says so.
    if (prompt.length === 0) {
      return { ok: false, error: '请填写提示词', kind: 'local', charged: false, cooldownMs: 0 }
    }
    const token = await resolveGatewayToken()
    if (kind === 'video') {
      const model = typeof body.model === 'string' && body.model.length > 0 ? body.model : VIDEO_MODEL
      const taskId = await startVideoTask({
        token,
        region,
        prompt,
        model,
        duration: typeof body.duration === 'number' ? body.duration : undefined,
        resolution: typeof body.resolution === 'string' ? body.resolution : undefined,
        ratio: typeof body.ratio === 'string' ? body.ratio : undefined,
        firstFrameUrl: typeof body.firstFrameUrl === 'string' ? body.firstFrameUrl : undefined,
        lastFrameUrl: typeof body.lastFrameUrl === 'string' ? body.lastFrameUrl : undefined,
      })
      // The query tool has to be told the model the task was submitted with.
      videoTaskModels.set(taskId, model)
      return { ok: true, kind: 'video', taskId, model }
    }
    const result = await generateImages({
      token,
      region,
      prompt,
      aspectRatio: typeof body.aspectRatio === 'string' ? body.aspectRatio : undefined,
      area: typeof body.area === 'string' ? body.area : undefined,
      count: typeof body.count === 'number' ? body.count : undefined,
    })
    const first = result.images[0]
    if (first === undefined) return { ok: false, error: '上游没有返回图片' }
    if (first.bytes === undefined && first.url === undefined) {
      return { ok: false, error: '上游没有返回图片' }
    }
    // The bytes come back inline, so the picture survives the upstream's
    // link expiring a day later.
    const image = first.bytes !== undefined
      ? { bytes: first.bytes, mediaType: first.mediaType ?? 'image/jpeg' }
      : await downloadImage(first.url!)
    // The picture is also committed to the host's own attachment store, so it
    // lives in DSH's storage rather than only in this browser tab. A host
    // without an attachment service simply keeps the inline copy.
    const saved = await saveGeneratedImage(image.bytes, image.mediaType)
    return {
      ok: true,
      kind: 'image',
      mediaType: image.mediaType,
      dataUrl: `data:${image.mediaType};base64,${Buffer.from(image.bytes).toString('base64')}`,
      ...saved === undefined ? {} : { attachment: saved },
    }
  }

  /** Read a video task's state. */
  const readVideoTask = async (taskId: string, model?: string): Promise<Record<string, unknown>> => {
    const token = await resolveGatewayToken()
    const task = await queryVideoTask({ token, region, taskId, model: model ?? videoTaskModels.get(taskId) })
    return {
      ok: true,
      kind: 'video',
      taskId: task.taskId,
      status: task.status,
      url: task.url,
      ...task.resolution === undefined ? {} : { resolution: task.resolution },
      ...task.duration === undefined ? {} : { duration: task.duration },
      ...task.ratio === undefined ? {} : { ratio: task.ratio },
      // A failed task answers 200 with the reason only inside the task, so
      // passing it on is the difference between "it failed" and "it failed
      // because your plan does not include this model".
      ...task.error === undefined
        ? {}
        : {
            error: task.error,
            upstream: { status: 200, ...task.error },
          },
    }
  }

  // Mount the card's status route when the host offers a web server.
  //
  // The service is `webServer` (a WebServer with `register`), not a `webserver`
  // with `get('router')`: reading an undeclared service through the Cordis
  // context proxy throws "cannot get property ... without inject", and an
  // exception escaping apply() is a fatal load failure for the whole host. The
  // injection callback waits for the service instead of touching it eagerly.
  ctx.inject(['webServer'], (webCtx: Context & { webServer: WebServer }) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: MINIMAX_STATUS_PATH,
      handler: async (req, res) => {
        if (!isLoopback(req.headers.host)) {
          res.writeHead(403, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'loopback only' }))
          return
        }
        try {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(await buildStatus()))
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
        }
      },
    }))

    // The route that acts rather than reports.
    //
    // It is POST and loopback-only: a claim changes the account, a sign-in
    // hands out a token, and a setting changes how the plugin behaves. A page
    // that is not the host's own loopback must not be able to trigger any of
    // them.
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: MINIMAX_ACTION_PATH,
      handler: async (req, res) => {
        if (!isLoopback(req.headers.host)) {
          res.writeHead(403, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'loopback only' }))
          return
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'POST only' }))
          return
        }
        let action = ''
        let body: Record<string, unknown> = {}
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          action = url.searchParams.get('action') ?? ''
          const text = await readRequestBody(req as unknown as AsyncIterable<Buffer>)
          if (text.length > 0) {
            const parsed = JSON.parse(text) as unknown
            if (typeof parsed === 'object' && parsed !== null) {
              body = parsed as Record<string, unknown>
            }
          }
        } catch {
          // An unreadable body simply means no settings in it.
        }
        try {
          const result = await runAction(action, body)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(result))
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
        }
      },
    }))

    // The route the card reports what the host offers it on.
    //
    // It is a GET and loopback-only, and it records rather than acts: the
    // answer tells the card — and whoever reads the status document next —
    // which piece of the host is missing when a picture cannot be delivered.
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: MINIMAX_CAPABILITY_PATH,
      handler: async (req, res) => {
        if (!isLoopback(req.headers.host)) {
          res.writeHead(403, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'loopback only' }))
          return
        }
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const raw = url.searchParams.get('report') ?? ''
          let findings: Record<string, string> = {}
          try {
            const parsed = JSON.parse(raw) as unknown
            if (typeof parsed === 'object' && parsed !== null) {
              for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
                findings[key] = String(value)
              }
            }
          } catch {
            // An unreadable report is still worth recording: it says the card
            // looked, and could not describe what it saw.
            findings = { report: 'unreadable' }
          }
          capability = { at: Date.now(), findings }
          res.writeHead(204)
          res.end()
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
        }
      },
    }))

    // The route that makes a picture or a video.
    //
    // It is POST and loopback-only, like the action route, and it spends the
    // account's own allowance — so it must not be reachable from a page that
    // is not the host's own. GET reads a video task's state, which spends
    // nothing; POST starts one.
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: MINIMAX_GENERATE_PATH,
      handler: async (req, res) => {
        if (!isLoopback(req.headers.host)) {
          res.writeHead(403, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'loopback only' }))
          return
        }
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        try {
          if (req.method === 'GET') {
            const taskId = url.searchParams.get('taskId') ?? ''
            if (taskId.length === 0) {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: '缺少 taskId' }))
              return
            }
            // The answer is built before the head is written: a refusal throws,
            // and a head already sent cannot be replaced with the refusal's own
            // status, which would leave the caller with an empty reply.
            const payload = await readVideoTask(taskId, url.searchParams.get('model') ?? undefined)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify(payload))

            return
          }
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'POST only' }))
            return
          }
          let body: Record<string, unknown> = {}
          try {
            const text = await readRequestBody(req as unknown as AsyncIterable<Buffer>)
            if (text.length > 0) {
              const parsed = JSON.parse(text) as unknown
              if (typeof parsed === 'object' && parsed !== null) {
                body = parsed as Record<string, unknown>
              }
            }
          } catch {
            // An unreadable body simply means no prompt in it.
          }
          // Built first for the same reason as the poll above: a failure has to
          // be able to answer with its own status.
          const payload = await runGeneration(body)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(payload))

        } catch (error) {
          // A refusal from the upstream is the caller's answer, not a
          // failure of the plugin: the reason is what the person needs.
          const status = error instanceof GenerationError ? 400 : 500
          // The upstream's own words are kept for the diagnostics section:
          // a report carries them verbatim instead of a paraphrase.
          if (error instanceof GenerationError) {
            lastUpstreamError = error.verdict.upstream?.message ?? error.message
          }
          res.writeHead(status, { 'Content-Type': 'application/json' })
          const verdict = error instanceof GenerationError ? error.verdict : undefined
          res.end(JSON.stringify({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            ...(error instanceof GenerationError && error.code !== undefined ? { code: error.code } : {}),
            // What kind of failure this is, and whether the upstream had
            // already accepted the work — the caller says so in its own
            // language, and needs to know whether a retry costs again.
            ...(verdict === undefined ? {} : {
              kind: verdict.kind,
              charged: verdict.charged,
              cooldownMs: cooldownFor(verdict),
            }),
            // The upstream's own words, verbatim: the evidence a report needs.
            ...(verdict?.upstream === undefined ? {} : { upstream: verdict.upstream }),
          }))
        }
      },
    }))
  })

  // Offer MiniMax's own search and page reading to the host's web seam.
  //
  // The `web` service is optional: a host that does not offer it simply never
  // runs the callback, and the rest of the plugin is unaffected. The providers
  // speak the gateway's agent-tool protocol with the same OAuth bearer the
  // chat route uses, and they cost no plan credits — measured 2026-12-30: the
  // credit pool was unchanged after three searches.
  //
  // The registration is disposed with this fiber, so a plugin that is
  // unloaded takes its providers out of the host's picker with it.
  ctx.inject(['web'], (webCtx: Context) => {
    // The host's own `ctx.web` is typed by the host; the plugin declares the
    // part it uses, so the registration stays readable without depending on
    // the host's package.
    const web = (webCtx as unknown as { web: WebRuntimeFace }).web
    webCtx.effect(() => {
      const deps: MiniMaxWebDeps = { token: resolveGatewayToken }
      const disposeSearch = web.registerSearchProvider(new MiniMaxWebSearchProvider(deps))
      const disposeFetch = web.registerFetchProvider(new MiniMaxWebFetchProvider(deps))
      return () => {
        disposeSearch()
        disposeFetch()
      }
    })
  })

  // The check-in is a daily event that happens whether or not the card is
  // open, so the plugin keeps its own clock: it starts with the plugin, it
  // stops with it, and it wakes just after the local midnight, when the new
  // day's claim becomes possible. Without it, a plugin that is loaded and
  // never opened never claims its day — and the day is gone at midnight.
  ctx.effect(() => createSigninClock(() => refreshSignin(), { timezone: timezoneId() }))
}

/** Read a request body, up to a size that no card needs to exceed. */
async function readRequestBody(req: AsyncIterable<Buffer | string>): Promise<string> {
  let text = ''
  for await (const chunk of req) {
    text += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    // A card never sends more than a few bytes; anything larger is a mistake
    // or an attack, and either way it is not read.
    if (text.length > 64 * 1024) break
  }
  return text
}

export { apply }
