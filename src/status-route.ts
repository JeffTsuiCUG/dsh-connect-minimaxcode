/**
 * The plugin's own status endpoint, consumed by its settings card.
 *
 * Everything here is read-only and secret-free: it reports whether a credential
 * was found, how long it has left, where the model list came from, and which
 * models are on offer. It never echoes the token, and it never performs a
 * login or a refresh.
 *
 * @module dsh-connect-minimaxcode/status-route
 */

import { daysRemaining, expiryLevel, MINIMAX_REGIONS } from './auth.ts'

/** Route this plugin mounts, matching its settings card. */
export const MINIMAX_STATUS_PATH = '/plugins/dsh-connect-minimaxcode/status'

/** Route the card posts to when it wants something done rather than read. */
export const MINIMAX_ACTION_PATH = '/plugins/dsh-connect-minimaxcode/action'

/**
 * Route the card posts to when it wants a picture or a video made.
 *
 * It is a route of its own rather than another action because generation is
 * expensive and asynchronous: an action answers at once, while a video task
 * takes a minute and a half and is polled.
 */
export const MINIMAX_GENERATE_PATH = '/plugins/dsh-connect-minimaxcode/generate'

/**
 * Route the card reports what the host offers it on.
 *
 * Delivering a generated picture into a conversation needs several pieces of
 * the host — the session, its face, the input box's attachment channel — and
 * they are handed over in different ways. Reporting what is actually there
 * turns "it did not work" into "this piece is missing", which is the only
 * useful answer when something like that goes wrong.
 */
export const MINIMAX_CAPABILITY_PATH = '/plugins/dsh-connect-minimaxcode/capability'

/** The daily check-in, as the card reads it. */
export interface SigninStatus {
  /** Whether the cycle could be read. */
  state: 'ok' | 'unavailable'
  /** Today's day in the cycle. */
  today?: {
    /** Which day of the cycle it is, 1 to 7. */
    dayNo: number
    /** Points the day grants. */
    points: number
    /** The day's status, as the upstream numbers it. */
    status: number
    /** Whether the day can be claimed. */
    claimable: boolean
    /** Whether the day is already claimed. */
    claimed: boolean
  }
  /** The days of the cycle. */
  days?: { dayNo: number; points: number; status: number; isToday: boolean }[]
  /** Points the whole cycle is worth. */
  cyclePoints?: number
  /** Whether the plugin claims the day's grant on its own. */
  autoCheckin: boolean
  /** The day the last claim happened. */
  lastClaimDay?: string
  /** When the last claim happened, in milliseconds since the epoch. */
  lastClaimAtMs?: number
  /** Points the last claim granted. */
  lastClaimPoints?: number
  /** Whether the last claim was credited, or the day was already claimed. */
  lastClaimResult?: number
  /**
   * Whether the credit ledger showed the grant the last claim promised.
   *
   * Only a confirmed claim is a claim that can be reported as one: the
   * upstream's own answer may say the points were granted when they were not
   * (issue #18).
   */
  lastClaimConfirmed?: boolean
  /** Why the cycle or the claim could not be read. */
  error?: string
}

/** How the plugin is signed in, as the card reads it. */
export interface LoginStatus {
  /** Whether the plugin has a usable credential. */
  state: 'signed-in' | 'signed-out' | 'pending'
  /** Where the credential came from. */
  source?: 'plugin' | 'desktop-app'
  /** The code to type on the account page, while a sign-in is waiting. */
  userCode?: string
  /** Where to authorize. */
  verificationUri?: string
  /** Where to authorize, with the code filled in. */
  verificationUriComplete?: string
  /** When the device code stops working, in milliseconds since the epoch. */
  expiresAtMs?: number
}

/** One account in the pool, as the card reads it. */
export interface AccountStatus {
  /** `'default'` for the primary account, or the extra account's id. */
  id: string
  /** Optional display name; the card names an unlabelled account by its position. */
  label?: string
  /** Whether this is the account requests are sent with. */
  active: boolean
  /** Where this account's credential came from. */
  source: 'plugin' | 'desktop-app' | 'none'
  /** Whether the server refused the credential, so a fresh sign-in is needed. */
  needsLogin?: boolean
  /** When the account may be used again, while it is cooling down. */
  cooldownUntilMs?: number
  /** What kind of refusal put the account into its cooldown. */
  cooldownReason?: string
  /** Whether the account currently holds a usable credential. */
  state: 'signed-in' | 'expired' | 'signed-out'
  /** Whole days until expiry, when known. */
  daysRemaining?: number
  /** When the credential expires, in milliseconds since the epoch. */
  expiresAtMs?: number
  /** Traffic-light state for the expiry warning. */
  expiry?: 'healthy' | 'expiring' | 'expired'
  /** What this account's check-in looks like right now. */
  signin?: {
    /** Whether today can be claimed for this account. */
    claimableToday?: boolean
    /** Whether today is already claimed for this account. */
    claimedToday?: boolean
    /** The day the last claim happened. */
    lastClaimDay?: string
    /** When the last claim happened, in milliseconds since the epoch. */
    lastClaimAtMs?: number
    /** The points the last claim granted. */
    lastClaimPoints?: number
    /** Whether the last claim was credited, or the day was already claimed. */
    lastClaimResult?: number
    /** Whether the credit ledger showed the grant the last claim promised. */
    lastClaimConfirmed?: boolean
    /** Why this account's check-in could not be read or claimed. */
    error?: string
  }
  /** Why this account cannot be used, when it cannot. */
  error?: string
}

/**
 * Which account the pool sent the last requests with.
 *
 * Present only once the pool has made a choice, so a single-account
 * installation never sees the field at all.
 */
export interface RotationStatus {
  /** The account the most recent request used, and why. */
  lastSelection?: { accountId: string; reason: string; atMs: number }
  /** The last few choices, newest first. */
  recent?: Array<{ accountId: string; reason: string; atMs: number }>
}

/** The account's credit balance, as the desktop app shows it. */
export interface CreditStatus {
  /** Whether the balance could be read. */
  state: 'ok' | 'unavailable' | 'expired' | 'signed-out'
  /** Remaining credits, free plus purchased. */
  total?: number
  /** Remaining purchased credits. */
  purchased?: number
  /** Remaining free (granted) credits. */
  free?: number
  /** Credits consumed between the two last reads. */
  consumed?: number
  /** When the balance was read, in milliseconds since the epoch. */
  updatedAtMs?: number
  /** Why the balance could not be read. */
  error?: string
  /** Credits that expire within the next week. */
  expiring?: number
  /** How many grants that is. */
  expiringLots?: number
  /** Credits that expire within the next month. */
  expiringSoon?: number
  /** When the next grant with credits left expires. */
  nextExpiryAtMs?: number
  /** The next grants with credits left, soonest first. */
  upcoming?: { amount: number; expireAtMs: number }[]
  /** When the ledger was read, in milliseconds since the epoch. */
  ledgerAtMs?: number
  /** Why the ledger could not be read. */
  ledgerError?: string
}

/** What the plugin's own requests have used. */
export interface UsageStatus {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  reasoningTokens: number
  /** Equivalent amount of everything this host spent, in 元. */
  estimatedCny: number
  /** The equivalent amount of the last request, in 元. */
  lastCny?: number
  /** The model of the last request. */
  lastModel?: string
  /** How many requests were measured. */
  requests: number
}

/**
 * The facts a report needs, gathered in one place.
 *
 * The point of this section is that it can be copied as a whole into a
 * report: every line is a fact about this installation, and nothing here
 * changes any setting — there is no control on it, by design.
 */
export interface DiagnosticsStatus {
  /** This plugin's own version. */
  pluginVersion?: string
  /** The region this plugin talks to. */
  region?: string
  /** The upstream hosts this plugin uses. */
  hosts?: string[]
  /** How the plugin is signed in. */
  authSource?: string
  /** Where the model catalog came from. */
  catalogSource?: string
  /** The most recent upstream failure, in its own words. */
  lastUpstreamError?: string
  /** What the host offered the card, one entry per piece. */
  capability?: Record<string, string>
}

/** The plan the account subscribes to, as the card reads it. */
export interface PlanStatus {
  /** Whether the account holds a plan. */
  active: boolean
  /** The tier's name, as the upstream spells it ("Go"). */
  tier?: string
  /** When the plan ends, in milliseconds since the epoch. */
  expiresAtMs?: number
  /** The upstream's numeric kind of plan. */
  planType?: number
  /** Whether the plan renews by itself. */
  willRenewal?: boolean
  /** Whether the account may move to another plan. */
  canUpgrade?: boolean
  /** The plan the account would move to, when upstream names one. */
  nextPlanName?: string
  /** What an upgrade would be, in the upstream's own words. */
  upgradeAction?: string
  /** Whether the account is a pro builder. */
  isProBuilder?: boolean
  /** Whether the account has moved onto the credit pool. */
  migratedToOp?: boolean
  /** The upstream's identifier for the plan combination held. */
  comboId?: string
  /** Credits granted but not yet usable. */
  pendingCredit?: number
  /** The daily login gift the account has left to claim. */
  dailyGiftCredit?: number
}

/**
 * One model as the card reads it.
 *
 * The first three fields are what the picker has always shown. The rest are
 * what the upstream catalog now says about each model: which one it
 * recommends, which reasoning levels it serves, and how many attachments it
 * takes.
 */
export interface ModelStatus {
  id: string
  name: string
  contextWindow: number
  /** Whether upstream marks this model as the one it recommends. */
  recommended?: boolean
  /** The reasoning effort levels upstream declares for this model. */
  effortLevels?: string[]
  /** How many attachments one request may carry. */
  maxAttachments?: number
  /** How many images one request may carry, when upstream declares a ceiling. */
  maxImages?: number
  /** Upstream's own thinking mode, when it names one this plugin knows. */
  thinkingMode?: 'switchable' | 'forced_on' | 'forced_off' | 'hidden'
  /** Whether reasoning is on by default, when upstream says so. */
  thinkingDefault?: boolean
  /** Upstream's own free-text hint for the model. */
  hint?: string
  /** Upstream's own reasoning-summary setting, reported rather than applied. */
  reasoningSummary?: string
  /** The upstream's own access state for this model, when it says. */
  accessState?: string
}

/**
 * A limited-time activity the account can take part in.
 *
 * Upstream publishes it beside the plan; it is worth showing because it
 * changes what a request costs.
 */
export interface ActivityStatus {
  /** The upstream's own headline. */
  subtitle: string
  /** The upstream's own explanation. */
  tooltip?: string
}

/**
 * How the account wants its allowance and its credits spent.
 *
 * Both flags are the upstream's own settings, read from the same document the
 * plan key comes from. They are reported rather than decided here: the plugin
 * shows the position the account holds and offers to change it, and the
 * upstream is what actually meters a request.
 */
export interface PreferenceStatus {
  /** Whether credits may be spent once a plan window is exhausted. */
  fallbackEnabled?: boolean
  /** Whether the picture and video endpoints spend paid credits first. */
  creditFirstForHighCost?: boolean
  /** When these were last read, in milliseconds since the epoch. */
  updatedAtMs?: number
  /** Why they could not be read, when they could not. */
  error?: string
}

/**
 * A reset card the account holds.
 *
 * A reset card is what lets an account whose window is spent start a fresh
 * one, so the deadline is the fact worth showing: a card that is about to
 * expire is worth using, and a card that already expired is not worth
 * counting at all.
 */
export interface ResetCardStatus {
  /** How many cards the account holds. */
  count: number
  /** The cards themselves, soonest expiry first. */
  cards: {
    /** The card's own identifier. */
    id: string
    /** The upstream's own label for the card, when it sends one. */
    label?: string
    /**
     * What issued the card, in the upstream's own code.
     *
     * It travels only when the upstream wrapped its label in a JSON object;
     * the card reads it as a word, so a code it cannot name is left out.
     */
    trigger?: string
    /** Where the card came from, e.g. `mcode_signin`. */
    sourceType?: string
    /** When the card stops being usable, in milliseconds since the epoch. */
    expiresAtMs: number
    /**
     * The handle the spend call needs beside the source type.
     *
     * A card is named upstream by the pair (`source_type`, `out_biz_no`). A
     * card listed without one can still be shown, but it cannot be spent, so
     * the card leaves the offer off rather than failing when pressed.
     */
    outBizNo?: string
  }[]
}

/** The plan's two rolling usage windows, as the card reads them. */
export interface RateLimitStatus {
  /** Whether the windows could be read. */
  state: 'ok' | 'unavailable' | 'expired' | 'signed-out'
  /** The short window (five hours on the plans seen so far). */
  interval?: { usedPercent: number; startAtMs: number; resetAtMs: number }
  /** The weekly window. */
  weekly?: { usedPercent: number; startAtMs: number; resetAtMs: number }
  /** When the windows were read, in milliseconds since the epoch. */
  updatedAtMs?: number
  /** Why the plan has no windows, when the upstream said so plainly. */
  reason?: 'no-subscription'
  /** Why the windows could not be read. */
  error?: string
}

/**
 * The account's usage profile, as the upstream summarizes it.
 *
 * This is the account's own history — how long it has been used, how much it
 * has consumed, how it ranks — and it is a different thing from the usage
 * this host has made, which the card reports separately.
 */
export interface UsageProfileStatus {
  /** Whether the profile could be read. */
  state: 'ok' | 'unavailable'
  /** Days the summary window covers. */
  totalDays?: number
  /** Days in the window that saw any usage. */
  activeDays?: number
  /** Consecutive days of use up to today. */
  consecutiveDays?: number
  /** Tokens consumed in the window, in the upstream's own wording. */
  totalTokenConsumed?: string
  /** Where the account sits among other users, in percent. */
  rankingPercent?: number
  /** The busiest day in the window. */
  mostActiveDay?: { date?: string; tokenCount?: string }
  /**
   * The window's daily token usage, dated.
   *
   * The heatmap draws from this: every day that saw usage, with the day it
   * belongs to, so a square can be placed on a calendar and read against the
   * account's own history.
   */
  dailyUsage?: {
    /** The first day the window covers, as `YYYY-MM-DD`. */
    from: string
    /** The last day the window covers, as `YYYY-MM-DD`. */
    to: string
    /** The days that saw usage, oldest first. */
    days: {
      date: string
      tokens: number
      /** The day's tokens that came out of the cache. */
      cacheTokens?: number
      /** The day's tokens that were read as fresh input. */
      freshTokens?: number
      /** The day's tokens that were written as output. */
      outputTokens?: number
    }[]
  }
  /**
   * The window's tokens, per model, largest first.
   *
   * The upstream splits every day by model but never sums the window, so the
   * totals are added up here: which model the account actually spends its
   * tokens on, and how much of that came from the cache.
   */
  models?: {
    /** The model's own name, as the upstream writes it. */
    model: string
    /** The tokens this model spent over the window. */
    tokens: number
    /** The share of the window's tokens this model spent, in percent. */
    sharePercent: number
    /** The share of this model's tokens that came from the cache, in percent. */
    cacheHitPercent?: number
  }[]
  /** The window's cache hit rate, in percent. */
  cacheHitPercent?: number
  /** When the upstream last refreshed the summary. */
  updatedAt?: string
  /** Why the profile could not be read. */
  error?: string
}

/** The choices the generation endpoints offer, as the card needs them. */
export interface GenerationOptions {
  /** The image models that can be asked for. */
  imageModels: string[]
  /** The aspect ratios an image can be made in. */
  imageAspectRatios: string[]
  /** The output areas an image can be made at. */
  imageAreas: string[]
  /** The video models that can be asked for. */
  videoModels: string[]
  /** The lengths a video can be, in seconds. */
  videoDurations: number[]
  /** The output resolutions a video can be made at. */
  videoResolutions: string[]
  /** The aspect ratios a video can be made in. */
  videoRatios: string[]
  /**
   * What each video model accepts, keyed by model id.
   *
   * The models do not accept the same choices, and the plan decides which
   * models an account may use at all; the card needs the per-model table so
   * a selection it offers is one the endpoint will take.
   */
  videoModelOptions?: Record<string, { durations: number[]; resolutions: string[]; ratios: string[] }>
}

/** What the card renders. */
export interface StatusDocument {
  state: 'signed-in' | 'signed-out' | 'expired'
  /** Human-readable next step, present when not signed in. */
  hint?: string
  /** Whole days until expiry; absent when unknown. */
  daysRemaining?: number
  /** Traffic-light state for the expiry warning. */
  expiry?: 'healthy' | 'expiring' | 'expired'
  region?: string
  /** Provenance of the model list. */
  catalogSource?: 'live' | 'fallback'
  catalogError?: string
  models?: ModelStatus[]
  /** Whether a catalog refresh is in flight. */
  refreshing?: boolean
  /** The account's credit balance, when it could be read. */
  credits?: CreditStatus
  /** The plan's rolling usage windows, when they could be read. */
  rateLimit?: RateLimitStatus
  /** What this host's requests have used. */
  usage?: UsageStatus
  /** The daily check-in, when it could be read. */
  signin?: SigninStatus
  /** How the plugin is signed in. */
  login?: LoginStatus
  /** Every account in the pool, primary first. */
  accounts?: AccountStatus[]
  /** Whether the pool moves itself onto the account with the most credits each day. */
  autoSelect?: boolean
  /** A device login waiting to add an account, while one is waiting. */
  accountLogin?: LoginStatus
  /** Which account the pool sent the last requests with. */
  rotation?: RotationStatus
  /** The account's usage profile, when it could be read. */
  usageProfile?: UsageProfileStatus
  /** The plan the account subscribes to, when there is one. */
  plan?: PlanStatus
  /** The limited-time activity the account can take part in, when there is one. */
  activity?: ActivityStatus
  /** How the account wants its allowance and its credits spent, when known. */
  preferences?: PreferenceStatus
  /** The reset cards the account holds, when it holds any. */
  resetCards?: ResetCardStatus
  /** Why the reset cards could not be read, when they could not. */
  resetCardsError?: string
  /** The facts a report needs, gathered in one place. */
  diagnostics?: DiagnosticsStatus
  /** Whether the balance is drawn beside the composer. */
  showPill?: boolean
  /** Whether the composer shows the "generate a picture" entry. */
  showGenerateDock?: boolean
  /** Whether the console is registered in the sidebar. */
  showPanel?: boolean
  /** Which kind of generation the composer entry starts with. */
  dockMode?: 'image' | 'video'
  /** Active default options for direct H3 image-model calls in the model picker. */
  imageDefaults?: { aspectRatio: string; area: string }
  /** The choices the generation endpoints offer. */
  generation?: GenerationOptions
  /** What the host offered the card the last time it looked. */
  capability?: {
    /** When the card reported it. */
    at: number
    /** One entry per piece the card looked for. */
    findings: Record<string, string>
  }
}

/** Inputs the document is derived from. */
export interface StatusDeps {
  auth: {
    state: 'signed-in' | 'signed-out' | 'expired'
    daysRemaining?: number
    expiry?: 'healthy' | 'expiring' | 'expired'
    reason?: string
  }
  region: string
  catalogSource: 'live' | 'fallback'
  catalogError?: string
  models: ModelStatus[]
  refreshing: boolean
  /** The account's credit balance, when the account API could be reached. */
  credits?: CreditStatus
  /** The plan's rolling usage windows, when the open platform could be reached. */
  rateLimit?: RateLimitStatus
  /** What this host's requests have used. */
  usage?: UsageStatus
  /** The daily check-in, when the account API could be reached. */
  signin?: SigninStatus
  /** How the plugin is signed in. */
  login?: LoginStatus
  /** Every account in the pool, primary first. */
  accounts?: AccountStatus[]
  /** Whether the pool moves itself onto the account with the most credits each day. */
  autoSelect?: boolean
  /** A device login waiting to add an account, while one is waiting. */
  accountLogin?: LoginStatus
  /** Which account the pool sent the last requests with. */
  rotation?: RotationStatus
  /** The account's usage profile, when the account API could be reached. */
  usageProfile?: UsageProfileStatus
  /** The plan the account subscribes to, when there is one. */
  plan?: PlanStatus
  /** The limited-time activity the account can take part in, when there is one. */
  activity?: ActivityStatus
  /** How the account wants its allowance and its credits spent, when known. */
  preferences?: PreferenceStatus
  /** The reset cards the account holds, when it holds any. */
  resetCards?: ResetCardStatus

  /** Why the reset cards could not be read, when they could not. */
  resetCardsError?: string
  /** The facts a report needs, gathered in one place. */
  diagnostics?: DiagnosticsStatus
  /** Whether the balance is drawn beside the composer. */
  showPill?: boolean
  /** Whether the composer shows the "generate a picture" entry. */
  showGenerateDock?: boolean
  /** Whether the console is registered in the sidebar. */
  showPanel?: boolean
  /** Which kind of generation the composer entry starts with. */
  dockMode?: 'image' | 'video'
  /** Active default options for direct H3 image-model calls in the model picker. */
  imageDefaults?: { aspectRatio: string; area: string }
  /** The choices the generation endpoints offer. */
  generation?: GenerationOptions
  /** What the host offered the card the last time it looked. */
  capability?: {
    /** When the card reported it. */
    at: number
    /** One entry per piece the card looked for. */
    findings: Record<string, string>
  }
}

const HINTS: Record<string, string> = {
  'app-missing': '未找到 MiniMax Code 的登录信息。请先安装并登录 MiniMax Code 桌面 App，然后重启 DSH。',
  'not-signed-in': 'MiniMax Code 尚未登录。请在 MiniMax Code 桌面 App 中登录后重启 DSH。',
  unreadable: '登录信息文件无法读取。请确认 MiniMax Code 仍处于登录状态。',
  malformed: '登录令牌格式无法解析。请在 MiniMax Code 中重新登录后重启 DSH。',
  'credential-revoked': '登录凭据已被服务器撤销，模型请求无法通过。请点击下方登录按钮重新登录 MiniMax Code。',
  'credential-expired': '登录凭据已过期。请点击下方登录按钮重新登录 MiniMax Code。',
  // The desktop app's grant is the plugin's to read but not to renew: renewing
  // it would mean writing into a store the app validates against its own state
  // file, so the app is what has to refresh it.
  'desktop-token-expired': 'MiniMax Code 桌面 App 的登录态已过期。请打开一次 MiniMax Code 桌面 App 让它自行刷新令牌，然后重试。',
  'store-not-file': 'MiniMax Code 把登录态存放在本插件读不到的凭据库里。请点击下方登录按钮，用设备码登录 MiniMax Code。',
  inconsistent: 'MiniMax Code 的登录文件与它当前的登录不一致（App 可能正在刷新，或已经重新登录）。请打开一次桌面 App 后重试。',
}

/**
 * Build the card's status document.
 *
 * The three non-signed-in states carry different remedies, and the difference
 * is the whole point of the card: a user who has never installed the app needs
 * a different next step than one whose token simply aged out.
 */
export function statusDocument(deps: StatusDeps): StatusDocument {
  const { auth } = deps
  const base: StatusDocument = {
    state: auth.state,
    region: deps.region,
    catalogSource: deps.catalogSource,
    ...deps.catalogError === undefined ? {} : { catalogError: deps.catalogError },
    models: deps.models,
    refreshing: deps.refreshing,
    ...deps.credits === undefined ? {} : { credits: deps.credits },
    ...deps.rateLimit === undefined ? {} : { rateLimit: deps.rateLimit },
    ...deps.usage === undefined ? {} : { usage: deps.usage },
    ...deps.signin === undefined ? {} : { signin: deps.signin },
    ...deps.login === undefined ? {} : { login: deps.login },
    ...deps.accounts === undefined ? {} : { accounts: deps.accounts },
    ...deps.autoSelect === undefined ? {} : { autoSelect: deps.autoSelect },
    ...deps.accountLogin === undefined ? {} : { accountLogin: deps.accountLogin },
    ...deps.rotation === undefined ? {} : { rotation: deps.rotation },
    ...deps.usageProfile === undefined ? {} : { usageProfile: deps.usageProfile },
    ...deps.plan === undefined ? {} : { plan: deps.plan },
    ...deps.activity === undefined ? {} : { activity: deps.activity },
    ...deps.resetCards === undefined ? {} : { resetCards: deps.resetCards },
    ...deps.resetCardsError === undefined ? {} : { resetCardsError: deps.resetCardsError },
    ...deps.diagnostics === undefined ? {} : { diagnostics: deps.diagnostics },
    ...deps.showPill === undefined ? {} : { showPill: deps.showPill },
    ...deps.showGenerateDock === undefined ? {} : { showGenerateDock: deps.showGenerateDock },
    ...deps.showPanel === undefined ? {} : { showPanel: deps.showPanel },
    ...deps.dockMode === undefined ? {} : { dockMode: deps.dockMode },
    ...deps.imageDefaults === undefined ? {} : { imageDefaults: deps.imageDefaults },
    ...deps.capability === undefined ? {} : { capability: deps.capability },
    ...deps.generation === undefined ? {} : { generation: deps.generation },
    ...deps.preferences === undefined ? {} : { preferences: deps.preferences },
  }
  if (auth.state === 'expired') {
    return {
      ...base,
      expiry: 'expired',
      daysRemaining: 0,
      // A plugin credential is renewed from the card itself, so its remedy
      // differs from the desktop app's; a bare expiry keeps the app's advice.
      hint: HINTS[auth.reason ?? ''] ?? '登录令牌已过期。请打开并登录 MiniMax Code 桌面 App 以获取新令牌，然后重启 DSH。',
    }
  }
  if (auth.state === 'signed-out') {
    return { ...base, hint: HINTS[auth.reason ?? 'not-signed-in'] ?? HINTS['not-signed-in'] }
  }
  return { ...base, expiry: auth.expiry, daysRemaining: auth.daysRemaining }
}

/** Only loopback callers may read the document. */
export function isLoopback(host: string | undefined): boolean {
  if (host === undefined) return false
  const name = host.replace(/:\d+$/, '')
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]' || name === '::1'
}

/** A redacted view of the credential, for the status document's tests. */
export function describeExpiry(exp: number, now = Date.now()): StatusDocument['expiry'] {
  const remaining = exp * 1000 - now
  if (remaining <= 0) return 'expired'
  return daysRemaining({ exp }) <= 1 && remaining <= 24 * 60 * 60 * 1000 ? 'expiring' : expiryLevel({ exp }, now)
}

export { MINIMAX_REGIONS }
