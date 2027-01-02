/**
 * The MiniMax Code account's credit balance.
 *
 * Two credentials exist on this machine and they are not interchangeable:
 *
 * - `local-runtime.auth.json` holds a JWT the model gateway accepts. It cannot
 *   read account data: every credit endpoint answers `401`.
 * - `auth/prod/<region>/mcode-public/auth.json` holds the desktop app's OAuth
 *   token (`mmoat_`). That is the credential the account endpoints accept.
 *
 * The balance itself comes from the membership endpoint the desktop app calls
 * itself: `POST /matrix/api/v1/commerce/get_membership_info`, whose response
 * carries `op_credit_summary` — the same three numbers the app's own settings
 * page renders ("remaining credits", free vs purchased).
 *
 * Nothing here performs a login, a refresh, or any write. The desktop app owns
 * the lifetime of its own grant: renewing it means the app refreshing it, which
 * happens when the app runs. This module reads the stored credential and the
 * app's own sign-in state beside it, and reports what it finds — it never
 * starts a sign-in, never revokes, and never touches the app's accounts.
 *
 * Reading is not a lesser choice than refreshing, it is the only safe one. The
 * authorization server rotates the refresh token, so a refresh that succeeds
 * must be written back; and since the 3.1.23 app the credential is only
 * believed when its `generation` matches the one in `auth-state.json`, so a
 * pair written back from outside the app's own lock leaves the app reporting
 * `error` and asking for a fresh sign-in. A plugin that cannot break the user's
 * login is worth more than one that renews a token behind the app's back.
 *
 * @module dsh-connect-minimaxcode/credits
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dataDir, type MinimaxRegion } from './auth.ts'

/** The desktop app's own OAuth client id. */
export const MINIMAX_OAUTH_CLIENT_ID = 'mcode-public'

/** The scope the app requests. */
export const MINIMAX_OAUTH_SCOPES: readonly string[] = ['agent.default']

/** The audience the app's tokens are issued for. */
export const MINIMAX_OAUTH_AUDIENCE = 'agent-backend'

/** Authorization server per region. */
export const MINIMAX_AUTH_HOSTS: Record<MinimaxRegion, string> = {
  cn: 'https://account.minimax.cn',
  io: 'https://account.minimax.io',
  com: 'https://account.minimaxi.com',
}

/** Gateway serving the account endpoints per region. */
export const MINIMAX_ACCOUNT_HOSTS: Record<MinimaxRegion, string> = {
  cn: 'https://agent.minimax.cn',
  io: 'https://agent.minimax.io',
  com: 'https://agent.minimaxi.com',
}

/** Open-platform account API, which serves the per-model usage summary. */
export const MINIMAX_OPEN_HOSTS: Record<MinimaxRegion, string> = {
  cn: 'https://www.minimaxi.com',
  io: 'https://www.minimaxi.com',
  com: 'https://www.minimaxi.com',
}

/** Membership endpoint: carries the credit summary. */
export const MEMBERSHIP_PATH = '/matrix/api/v1/commerce/get_membership_info'

/** Credit ledger endpoint: per-grant amounts and expiry. */
export const CREDIT_DETAILS_PATH = '/minimax-cloud/api/v1/credit/details'

/** Per-model token usage summary (open platform). */
export const USAGE_SUMMARY_PATH = '/backend/account/token_plan/usage_summary'

/**
 * Reset-card list endpoint (open platform).
 *
 * A reset card is what lets an account whose window is spent start a fresh
 * one: the desktop app offers it as "Reset Now" once the subscription's
 * allowance is exhausted. The endpoint lives on the open-platform host and
 * takes the same OAuth bearer the usage summary takes — the open platform's
 * own plan key does not work here.
 */
export const RESET_CARD_LIST_PATH = '/backend/account/reset_card/list'

/** Open-platform credit endpoint that carries the account's plan key. */
export const TOKEN_PLAN_CREDIT_PATH = '/backend/account/token_plan_credit'

/**
 * Rate-limit window endpoint, as the open platform documents it.
 *
 * The M Plan FAQ names `GET /v1/token_plan/remains` as the way to read the
 * quota over HTTP. It asks for an API secret key rather than the desktop
 * app's OAuth bearer, and it is the path the upstream still maintains: the
 * older path this plugin started with now answers 200 with an empty body
 * even for accounts that do have windows.
 */
export const TOKEN_PLAN_REMAINS_PATH = '/v1/token_plan/remains'

/**
 * Rate-limit window endpoint the plugin used first.
 *
 * Kept as a fallback for an account whose open platform hands out no plan
 * key, since the documented path needs one.
 */
export const REMAINS_PERCENT_PATH = '/backend/account/token_plan/remains_percent'

/**
 * The OAuth credential the account endpoints accept.
 *
 * `loginEpoch` is the app's own marker for the sign-in this credential belongs
 * to; it is read only to describe the record, never written back.
 */
export interface OAuthCredential {
  /** The `mmoat_` bearer token. */
  token: string
  /** The refresh token, when the app stored one. */
  refreshToken?: string
  /** Expiry in milliseconds since the epoch, when known. */
  expiresAtMs?: number
  /** The client the token was issued to. */
  clientId: string
  /** Scopes the token carries. */
  scopes: string[]
  /** Audience the token was issued for. */
  audience: string
  /** The app's login generation; the app only trusts a credential that matches its own. */
  generation?: number
}

/**
 * Why the account data may be unavailable.
 *
 * `store-not-file` and `inconsistent` are the two states the 3.1.23 app's own
 * state file makes visible: a credential the app keeps somewhere this plugin
 * cannot read, and a credential file that no longer belongs to the app's
 * current sign-in.
 */
export type OAuthState =
  | { state: 'signed-in'; credential: OAuthCredential }
  | { state: 'expired'; credential: OAuthCredential }
  | {
      state: 'signed-out'
      reason: 'app-missing' | 'not-signed-in' | 'unreadable' | 'malformed' | 'store-not-file' | 'inconsistent'
    }

/** Absolute path of the app's credential file for a region. */
export function oauthAuthPath(region: MinimaxRegion, env: NodeJS.ProcessEnv = process.env): string {
  return join(dataDir(env), 'auth', 'prod', region, 'mcode-public', 'auth.json')
}

/** Absolute path of the app's own sign-in state file for a region. */
export function oauthStatePath(region: MinimaxRegion, env: NodeJS.ProcessEnv = process.env): string {
  return join(dataDir(env), 'auth', 'prod', region, 'mcode-public', 'auth-state.json')
}

/**
 * What the app's `auth-state.json` says about the credential beside it.
 *
 * The app added the file in 3.1.23 and trusts a stored credential only when the
 * two agree, so this is the app's own verdict on whether the credential file is
 * the one in use.
 */
export interface DesktopAuthState {
  /** The app's own status word, e.g. `authenticated`, `refreshing`, `anonymous`. */
  status?: string
  /** Where the app keeps the credential; `file` is the only kind it ships today. */
  storeKind?: string
  /** The login generation the app currently considers current. */
  generation?: number
  /** When the credential the state describes expires, in milliseconds. */
  expiresAtMs?: number
  /** The build environment the sign-in belongs to. */
  buildEnv?: string
  /** The region the sign-in belongs to. */
  region?: string
  /** The client the sign-in belongs to. */
  clientId?: string
}

/** Milliseconds until the credential expires; negative once it has. */
export function expiresInMs(credential: OAuthCredential, now = Date.now()): number | undefined {
  return credential.expiresAtMs === undefined ? undefined : credential.expiresAtMs - now
}

/** Which record of a credential document to read, when the caller knows. */
export interface OAuthRecordPreference {
  /** The client the record must have been issued to. */
  clientId?: string
  /** The login generation the record must carry. */
  generation?: number
}

/**
 * Parse the app's credential document.
 *
 * The record key is generated per install, so the record is found by value
 * rather than by a hard-coded name — and, where the caller knows more, by the
 * client and generation it belongs to. A file can hold more than one record
 * (an older sign-in beside a newer one), and reading the first one by position
 * is how a working machine ends up reporting someone else's token.
 *
 * @param text - Raw file contents.
 * @param now - Clock, injected so expiry is testable.
 * @param preferred - Which record to prefer, when the caller knows.
 * @returns The credential, or why there is none.
 */
export function parseOAuthDocument(text: string, now = Date.now(), preferred?: OAuthRecordPreference): OAuthState {
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    return { state: 'signed-out', reason: 'unreadable' }
  }
  const records = parsed.records
  if (typeof records !== 'object' || records === null) {
    return { state: 'signed-out', reason: 'not-signed-in' }
  }
  const entry = pickRecord(records as Record<string, unknown>, preferred)
  if (entry === undefined) {
    return { state: 'signed-out', reason: 'not-signed-in' }
  }
  const token = entry.accessToken
  if (typeof token !== 'string' || token.length === 0) {
    return { state: 'signed-out', reason: 'not-signed-in' }
  }
  const expiresAtMs = typeof entry.expiresAtMs === 'number' ? entry.expiresAtMs : undefined
  const credential: OAuthCredential = {
    token,
    refreshToken: typeof entry.refreshToken === 'string' ? entry.refreshToken : undefined,
    expiresAtMs,
    clientId: typeof entry.clientId === 'string' ? entry.clientId : MINIMAX_OAUTH_CLIENT_ID,
    scopes: Array.isArray(entry.scopes) ? entry.scopes.filter((s): s is string => typeof s === 'string') : [...MINIMAX_OAUTH_SCOPES],
    audience: typeof entry.audience === 'string' ? entry.audience : MINIMAX_OAUTH_AUDIENCE,
    generation: typeof entry.generation === 'number' ? entry.generation : undefined,
  }
  return expiresAtMs !== undefined && expiresAtMs <= now
    ? { state: 'expired', credential }
    : { state: 'signed-in', credential }
}

/**
 * The record to read out of a credential document.
 *
 * A record that carries no access token cannot be used at all, so it is not a
 * candidate. Among the rest, the one issued to this plugin's client wins, and
 * the one whose generation matches the app's current sign-in wins over that;
 * with nothing to choose between them, the first in the file's own order does.
 */
function pickRecord(
  records: Record<string, unknown>,
  preferred: OAuthRecordPreference | undefined,
): Record<string, unknown> | undefined {
  const clientId = preferred?.clientId ?? MINIMAX_OAUTH_CLIENT_ID
  let best: Record<string, unknown> | undefined
  let bestScore = -1
  for (const value of Object.values(records)) {
    if (typeof value !== 'object' || value === null) continue
    const entry = value as Record<string, unknown>
    if (typeof entry.accessToken !== 'string' || entry.accessToken.length === 0) continue
    let score = 0
    if (entry.clientId === clientId) score += 2
    if (preferred?.generation !== undefined && entry.generation === preferred.generation) score += 1
    if (score > bestScore) {
      best = entry
      bestScore = score
    }
  }
  return best
}

/**
 * Read the desktop app's OAuth credential.
 *
 * Every failure is a state, not an exception: an app that is not installed, or
 * not signed in, is a normal condition the UI renders rather than an error the
 * host logs on every request.
 */
export async function readOAuthCredential(
  region: MinimaxRegion,
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now(),
  preferred?: OAuthRecordPreference,
): Promise<OAuthState> {
  let text: string
  try {
    text = await readFile(oauthAuthPath(region, env), 'utf8')
  } catch {
    return { state: 'signed-out', reason: 'app-missing' }
  }
  return parseOAuthDocument(text, now, preferred)
}

/**
 * Read the app's own sign-in state, when it keeps one.
 *
 * The file arrived in app 3.1.23; an older install has none, and its absence is
 * not a problem — the credential file alone is then the whole answer.
 *
 * @returns The state, or `undefined` when there is no readable state file.
 */
export async function readDesktopAuthState(
  region: MinimaxRegion,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DesktopAuthState | undefined> {
  let text: string
  try {
    text = await readFile(oauthStatePath(region, env), 'utf8')
  } catch {
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  const record = parsed as Record<string, unknown>
  return {
    ...typeof record.status === 'string' ? { status: record.status } : {},
    ...typeof record.storeKind === 'string' ? { storeKind: record.storeKind } : {},
    ...typeof record.generation === 'number' ? { generation: record.generation } : {},
    ...typeof record.expiresAtMs === 'number' ? { expiresAtMs: record.expiresAtMs } : {},
    ...typeof record.buildEnv === 'string' ? { buildEnv: record.buildEnv } : {},
    ...typeof record.region === 'string' ? { region: record.region } : {},
    ...typeof record.clientId === 'string' ? { clientId: record.clientId } : {},
  }
}

/**
 * Read the credential the account endpoints may be called with.
 *
 * This is a read and nothing else: an expired token stays expired, because
 * renewing it would mean writing a rotated pair back into a store the app now
 * validates against its own state file. What the app's state file adds is the
 * reason — a credential the app is not currently using, a store this plugin
 * cannot read, or a sign-in the app is in the middle of replacing — so the card
 * can say which of those it is instead of showing a bare expiry.
 *
 * @param region - Region whose credential file to read.
 * @param env - Environment used to locate the data directory.
 * @param now - Clock, injected so expiry is testable.
 * @returns The credential, or why there is none.
 */
export async function ensureOAuthCredential(
  region: MinimaxRegion,
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now(),
): Promise<OAuthState> {
  const desktop = await readDesktopAuthState(region, env)
  // A credential the app keeps somewhere other than this file is one this
  // plugin cannot read, whatever the file beside it still holds.
  if (desktop?.storeKind !== undefined && desktop.storeKind !== 'file') {
    return { state: 'signed-out', reason: 'store-not-file' }
  }
  const state = await readOAuthCredential(region, env, now, {
    clientId: MINIMAX_OAUTH_CLIENT_ID,
    ...desktop?.generation === undefined ? {} : { generation: desktop.generation },
  })
  if (state.state === 'signed-out' || desktop === undefined) return state
  const status = desktop.status
  if (status === 'anonymous' || status === 'logging_out' || status === 'logout_pending') {
    return { state: 'signed-out', reason: 'not-signed-in' }
  }
  // The app is replacing the credential right now, so whatever the file holds
  // is about to be stale. Reporting it as expired is the honest answer: the
  // plugin cannot serve it, and opening the app is what fixes it.
  if (status === 'authorizing' || status === 'refreshing' || status === 'expired') {
    return { state: 'expired', credential: state.credential }
  }
  // The app trusts a credential only when the two files agree on the sign-in;
  // when they disagree the credential belongs to a login the app has moved on
  // from, and sending it would be sending a token the app itself rejects.
  if (desktop.generation !== undefined
    && state.credential.generation !== undefined
    && desktop.generation !== state.credential.generation) {
    return { state: 'signed-out', reason: 'inconsistent' }
  }
  return state
}

/** The credit balance the desktop app shows. */
export interface CreditSummary {
  /** Remaining credits, free plus purchased. */
  total: number
  /** Remaining purchased credits. */
  purchased: number
  /** Remaining free (granted) credits. */
  free: number
}

/**
 * The plan the account subscribes to.
 *
 * An account without one still reads a balance — it simply has no rolling
 * windows, which is what the limit readout used to report as missing. With a
 * plan the upstream names the tier and the day it ends, and both are worth
 * showing: the tier says what the account has, the day says how long it has.
 */
export interface PlanSummary {
  /** The tier's name, as the upstream spells it ("Go"). */
  tier?: string
  /** When the plan ends, in milliseconds since the epoch. */
  expiresAtMs?: number
  /** Whether the upstream reports an active plan at all. */
  active: boolean
  /** The upstream's numeric kind of plan. */
  planType?: number
  /** Whether the plan renews by itself. */
  willRenewal?: boolean
  /** Whether the account may move to another plan. */
  canUpgrade?: boolean
  /** The plan the account would move to, when upstream names one. */
  nextPlanName?: string
  /** What an upgrade would be, in the upstream's own words ("Month"). */
  upgradeAction?: string
  /** Whether the account is a pro builder. */
  isProBuilder?: boolean
  /** Whether the account has moved onto the credit pool. */
  migratedToOp?: boolean
  /** The upstream's identifier for the account's credit group. */
  opGroupId?: string
  /** The upstream's identifier for the plan combination held. */
  comboId?: string
  /** Credits granted but not yet usable. */
  pendingCredit?: number
  /** Where the plan was bought. */
  purchaseSource?: number
  /** The daily login gift the account has left to claim. */
  dailyGiftCredit?: number
}

/**
 * Read the plan out of a membership response.
 *
 * The upstream only fills these in for an account that subscribes: without a
 * plan `has_token_plan` is false and the tier is absent. `subscription_type`
 * says so too — "mplan" once a plan is held, "none" before.
 *
 * @returns The plan, or `undefined` when the response carries no plan fields.
 */
export function parsePlanSummary(document: unknown): PlanSummary | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const record = document as Record<string, unknown>
  const hasTokenPlan = record.has_token_plan
  const tier = typeof record.token_plan_tier === 'string' && record.token_plan_tier.length > 0
    ? record.token_plan_tier
    : undefined
  // A zero day is not a day: an account without a plan may carry the field
  // set to zero, and reporting "expires 1970" would be noise on a card that
  // every free account sees.
  const expires = toNumber(record.token_plan_expires_at)
  const expiresAtMs = expires === undefined || expires <= 0 ? undefined : expires
  if (hasTokenPlan !== true && tier === undefined && expiresAtMs === undefined) return undefined
  return {
    tier,
    expiresAtMs,
    active: hasTokenPlan === true || tier !== undefined,
    ...readPlanExtras(record),
  }
}

/**
 * The plan fields the upstream added, read as they are.
 *
 * Upstream publishes more about the plan than the tier and the end date: what
 * kind of plan it is, whether it renews, what the next plan would be, whether
 * the account may upgrade, and the identifiers the upstream's own pages use.
 * None of it changes what the plugin does, so it is read as the upstream
 * spells it and shown as it stands.
 *
 * @param record - The membership document.
 * @returns The extra plan fields the document carries.
 */
function readPlanExtras(record: Record<string, unknown>): Partial<PlanSummary> {
  const extras: Partial<PlanSummary> = {}
  const planType = toNumber(record.plan_type)
  if (planType !== undefined) extras.planType = planType
  if (typeof record.will_renewal === 'boolean') extras.willRenewal = record.will_renewal
  if (typeof record.can_upgrade === 'boolean') extras.canUpgrade = record.can_upgrade
  if (typeof record.next_plan_name === 'string' && record.next_plan_name.length > 0) {
    extras.nextPlanName = record.next_plan_name
  }
  if (typeof record.upgrade_action === 'string' && record.upgrade_action.length > 0) {
    extras.upgradeAction = record.upgrade_action
  }
  if (typeof record.is_pro_builder === 'boolean') extras.isProBuilder = record.is_pro_builder
  if (typeof record.is_migrated_to_op === 'boolean') extras.migratedToOp = record.is_migrated_to_op
  if (typeof record.op_group_id === 'string' && record.op_group_id.length > 0) {
    extras.opGroupId = record.op_group_id
  }
  if (typeof record.token_plan_combo_id === 'string' && record.token_plan_combo_id.length > 0) {
    extras.comboId = record.token_plan_combo_id
  }
  const pending = toNumber(record.pending_credit)
  if (pending !== undefined) extras.pendingCredit = pending
  const source = toNumber(record.purchase_source)
  if (source !== undefined) extras.purchaseSource = source
  const gift = toNumber(record.daily_login_gift_credit_remaining)
  if (gift !== undefined) extras.dailyGiftCredit = gift
  return extras
}

/**
 * What the account may use of one model.
 *
 * Upstream publishes a `model_display` map beside the plan, keyed
 * `<provider>/<model id>`, e.g.
 * `{"minimax/MiniMax-M4": {"access_state": "available"}}`.
 *
 * The state is the upstream's own word and is carried through unchanged: the
 * plugin does not invent a vocabulary for it, because a state the plugin
 * guessed at would be wrong the moment upstream adds another one.
 */
export interface ModelAccess {
  /** The model id, without the provider prefix. */
  modelId: string
  /** Upstream's own access state, e.g. `available`. */
  accessState: string
  /** The upstream's own subtitle, when it sends one. */
  subtitle?: string
}

/**
 * Read the per-model access states out of a membership response.
 *
 * @param document - The membership document.
 * @returns One entry per model the upstream names, or an empty list.
 */
export function parseModelAccess(document: unknown): ModelAccess[] {
  if (typeof document !== 'object' || document === null) return []
  const display = (document as Record<string, unknown>).model_display
  if (typeof display !== 'object' || display === null) return []
  const access: ModelAccess[] = []
  for (const [key, value] of Object.entries(display as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue
    const entry = value as Record<string, unknown>
    const state = entry.access_state
    if (typeof state !== 'string' || state.length === 0) continue
    const modelId = key.includes('/') ? key.slice(key.indexOf('/') + 1) : key
    access.push({
      modelId,
      accessState: state,
      ...typeof entry.mobile_upgrade_subtitle === 'string' && entry.mobile_upgrade_subtitle.length > 0
        ? { subtitle: entry.mobile_upgrade_subtitle }
        : {},
    })
  }
  return access
}

/**
 * A limited-time activity the account can take part in.
 *
 * Upstream publishes this beside the plan as `managed_model_group_display`,
 * e.g. `{"activity_subtitle": "闲时 0.5× 消耗",
 * "tooltip": "限时活动：每日 23:00 至次日 09:00，语言模型额度消耗减半。"}`.
 *
 * It is worth showing because it changes what a request costs: the same
 * conversation costs half during the hours the notice names.
 */
export interface ActivityNotice {
  /** The upstream's own headline. */
  subtitle: string
  /** The upstream's own explanation. */
  tooltip?: string
}

/**
 * Read the activity notice out of a membership response.
 *
 * @param document - The membership document.
 * @returns The notice, or `undefined` when upstream publishes none.
 */
export function parseActivityNotice(document: unknown): ActivityNotice | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const display = (document as Record<string, unknown>).managed_model_group_display
  if (typeof display !== 'object' || display === null) return undefined
  const entry = display as Record<string, unknown>
  const subtitle = entry.activity_subtitle
  if (typeof subtitle !== 'string' || subtitle.length === 0) return undefined
  return {
    subtitle,
    ...typeof entry.tooltip === 'string' && entry.tooltip.length > 0 ? { tooltip: entry.tooltip } : {},
  }
}

/**
 * How many cards one page carries, and how many pages the plugin reads.
 *
 * The desktop app pages through the list itself (up to fifty pages of
 * twenty). The plugin reads as many pages as the account needs and no more,
 * so an account with a hundred cards does not cost a hundred requests.
 */
export const RESET_CARD_PAGE_SIZE = 20
export const MAX_RESET_CARD_PAGES = 5

/**
 * One page of cards, and the total the upstream counts.
 *
 * The total is upstream's own count of the cards the account holds; it is
 * larger than the page whenever the account has more cards than one page
 * carries.
 */
export interface ResetCardPage {
  /** The cards on this page. */
  cards: ResetCard[]
  /** How many cards the account holds in total, when upstream says. */
  total?: number
}

/**
 * One reset card, as the upstream lists it.
 *
 * A card is a permission to start a new window, so the fact that matters most
 * about it is when it stops being usable: `expire_time` is the deadline, and
 * the upstream drops the card once that has passed. `extra` is the upstream's
 * own label for the card when it sends one ("M4发布"), which is worth keeping
 * because it says why the card was issued.
 */
export interface ResetCard {
  /** The card's own identifier. */
  id: string
  /** The upstream's own label for the card, when it sends one. */
  label?: string
  /**
   * What issued the card, in the upstream's own code, e.g. `manual_renew`.
   *
   * It only travels when the upstream wrapped its label in a JSON object: a
   * plain label says all there is to say, and a code beside it would be noise.
   */
  trigger?: string
  /** Where the card came from, e.g. `mcode_signin`. */
  sourceType?: string
  /** When the card was issued, in milliseconds since the epoch. */
  createdAtMs?: number
  /** When the card stops being usable, in milliseconds since the epoch. */
  expiresAtMs: number
  /**
   * The opaque reference the spend call needs beside the source type.
   *
   * A card is named upstream by the pair (`source_type`, `out_biz_no`), so a
   * card that lists without one can be shown but not spent. It is optional
   * here for exactly that reason: the list stays readable when upstream sends
   * a card it will not let anyone use.
   */
  outBizNo?: string
}

/**
 * Take the upstream's own words out of a card's `extra`.
 *
 * A card's `extra` is not always a label. Some cards carry a JSON object
 * instead: the upstream's own sentence about the card ("MP老会员新年新缘")
 * wrapped next to the trigger that issued it and an internal reference id.
 * Shown raw, the card row reads as a line of code, so the sentence is taken
 * out of it and the trigger kept beside it; the reference id is upstream's
 * bookkeeping and is dropped.
 *
 * A plain label is returned as it is. A JSON object without a sentence gives
 * no label at all, so the card falls back to naming its own source rather
 * than showing braces.
 *
 * @param extra - The raw `extra` field, when the upstream sent one.
 * @returns The label and the trigger, each when the upstream sent it.
 */
export function parseResetCardExtra(extra: unknown): { label?: string; trigger?: string } {
  const text = typeof extra === 'string' ? extra.trim() : ''
  if (text === '') return {}
  if (!text.startsWith('{')) return { label: text }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    // Not JSON after all: it is a label that happens to begin with a brace.
    return { label: text }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { label: text }
  const record = parsed as Record<string, unknown>
  const remark = typeof record.remark === 'string' ? record.remark.trim() : ''
  const trigger = typeof record.trigger === 'string' ? record.trigger.trim() : ''
  return {
    ...remark === '' ? {} : { label: remark },
    ...trigger === '' ? {} : { trigger },
  }
}

/**
 * Read the reset cards out of a list answer.
 *
 * The answer is `{"cards": [...], "total": 3}`. A card without an id, or
 * without a usable deadline, is skipped rather than allowed to spoil the rest:
 * one malformed entry must not hide the cards that are fine, and a card
 * without a deadline cannot be told apart from one that is still usable.
 *
 * @param document - The list answer.
 * @returns The cards, soonest expiry first.
 */
export function parseResetCards(document: unknown): ResetCard[] {
  if (typeof document !== 'object' || document === null) return []
  const record = document as Record<string, unknown>
  const cards = record.cards
  if (!Array.isArray(cards)) return []
  const parsed: ResetCard[] = []
  for (const entry of cards) {
    if (typeof entry !== 'object' || entry === null) continue
    const card = entry as Record<string, unknown>
    const id = typeof card.card_id === 'string' ? card.card_id.trim() : ''
    if (id === '') continue
    const expiresAtMs = toNumber(card.expire_time)
    if (expiresAtMs === undefined || expiresAtMs <= 0) continue
    const createdAtMs = toNumber(card.create_time)
    const { label, trigger } = parseResetCardExtra(card.extra)
    const sourceType = typeof card.source_type === 'string' && card.source_type.trim() !== '' ? card.source_type.trim() : undefined
    // The spend call names a card by the pair, so the pair is kept beside the
    // id the list shows. A card missing either half can still be listed — it
    // is a real card — but the card will not offer to spend it.
    const outBizNo = typeof card.out_biz_no === 'string' && card.out_biz_no.trim() !== '' ? card.out_biz_no.trim() : undefined
    parsed.push({
      id,
      expiresAtMs,
      ...label === undefined ? {} : { label },
      ...trigger === undefined ? {} : { trigger },
      ...sourceType === undefined ? {} : { sourceType },
      ...createdAtMs === undefined ? {} : { createdAtMs },
      ...outBizNo === undefined ? {} : { outBizNo },
    })
  }
  return parsed.sort((a, b) => a.expiresAtMs - b.expiresAtMs)
}

/**
 * Read one page of cards, and the total the upstream counts.
 *
 * @param document - The list answer.
 * @returns The page's cards and the total, when upstream states one.
 */
export function parseResetCardPage(document: unknown): ResetCardPage {
  const total = typeof document === 'object' && document !== null
    ? toNumber((document as Record<string, unknown>).total)
    : undefined
  return {
    cards: parseResetCards(document),
    ...total === undefined ? {} : { total },
  }
}

/**
 * Read the reset cards the account may use.
 *
 * The endpoint lives on the open-platform host and takes the same OAuth bearer
 * the membership endpoint takes; the query is the one the desktop app sends —
 * a page and a size. The list is paged, so the read continues until every card
 * the upstream counts has been seen.
 *
 * @param credential - The account's OAuth credential.
 * @param region - The region whose open platform answers.
 * @param fetchImpl - The fetch implementation to use.
 * @returns The cards the account holds, and the total when upstream states it.
 */
export async function fetchResetCards(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<ResetCardPage> {
  const cards: ResetCard[] = []
  let total: number | undefined
  for (let page = 1; page <= MAX_RESET_CARD_PAGES; page += 1) {
    const url = `${MINIMAX_OPEN_HOSTS[region]}${RESET_CARD_LIST_PATH}?page=${page}&size=${RESET_CARD_PAGE_SIZE}`
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json', authorization: `Bearer ${credential.token}` },
    })
    if (!response.ok) {
      throw new Error(`reset card request failed: HTTP ${response.status}`)
    }
    const read = parseResetCardPage(await response.json())
    total = read.total ?? total
    cards.push(...read.cards)
    // Nothing more on this page, or everything the upstream counts has been
    // read: either way there is nothing left to ask for.
    if (read.cards.length === 0) break
    if (total === undefined || cards.length >= total) break
  }
  return { cards, ...total === undefined ? {} : { total } }
}

/**
 * Read the credit summary out of a membership response.
 *
 * The app's settings page prefers the summary and falls back to the flat
 * balance fields, so the same fallback chain is used here.
 */
export function parseCreditSummary(document: unknown): CreditSummary | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const record = document as Record<string, unknown>
  const summary = record.op_credit_summary
  if (typeof summary === 'object' && summary !== null) {
    const entry = summary as Record<string, unknown>
    const total = toNumber(entry.total_remaining_amount)
    if (total !== undefined) {
      // The split into free and purchased is optional upstream; an account
      // whose grants are all free simply has no purchased part.
      const purchased = toNumber(entry.purchased_remaining_amount) ?? 0
      const free = toNumber(entry.free_remaining_amount) ?? total - purchased
      return { total, purchased, free }
    }
  }
  // The flat balance fields are a legacy account view: on an account that has
  // migrated to the credit pool they read zero even though credits remain, so
  // they are only used when the summary is absent altogether.
  const flat = toNumber(record.opcredit_balance) ?? toNumber(record.total_remains_credit)
  return flat === undefined ? undefined : { total: flat, purchased: 0, free: flat }
}

/** Read a numeric field the upstream may send as a string. */
function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * Fetch the membership document.
 *
 * One answer carries several things: the credit balance, the plan the
 * account subscribes to, and when that plan ends. They are read together so
 * that the account is asked once.
 */
export async function fetchMembershipDocument(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown> | undefined> {
  const response = await fetchImpl(`${MINIMAX_ACCOUNT_HOSTS[region]}${MEMBERSHIP_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${credential.token}` },
    body: '{}',
  })
  if (!response.ok) {
    throw new Error(`membership request failed: HTTP ${response.status}`)
  }
  const document = await response.json()
  return typeof document === 'object' && document !== null
    ? document as Record<string, unknown>
    : undefined
}

/**
 * Fetch the current credit balance.
 *
 * @returns The balance, or `undefined` when the account has no credit summary.
 */
export async function fetchCreditSummary(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<CreditSummary | undefined> {
  const document = await fetchMembershipDocument(credential, region, fetchImpl)
  return document === undefined ? undefined : parseCreditSummary(document)
}

/** The balance plus what changed since the previous read. */
export interface CreditSnapshot {
  summary: CreditSummary
  /** Milliseconds since the epoch, when the balance was read. */
  fetchedAtMs: number
  /**
   * Credits consumed since the previous read.
   *
   * The upstream balance is a live counter, so the difference between two
   * reads is the credits actually spent in between. It can be negative when
   * credits are granted (the app grants credits daily), and it counts every
   * client of the account, not just this one.
   */
  consumed: number
}

/**
 * One grant of credits.
 *
 * Credits are granted in lots, and each lot carries its own expiry: the
 * desktop app grants credits daily, and a lot falls due thirty calendar days
 * after the day it was granted, at midnight in the account's own timezone.
 * Credits in a lot are lost when that moment arrives.
 */
export interface CreditLot {
  /** How much this lot was granted. */
  granted: number
  /** How much of it is left. */
  remaining: number
  /** How much of it has been used. */
  consumed: number
  /** When the lot was granted, in milliseconds since the epoch. */
  grantedAtMs: number
  /** When the lot expires, in milliseconds since the epoch. */
  expireAtMs: number
  /** The upstream's kind of lot, when it says. */
  creditType?: number
}

/**
 * Read the credit lots out of a ledger response.
 *
 * Lots that carry no expiry are ignored: a lot without an expiry date would
 * otherwise be treated as one that never expires.
 */
export function parseCreditLots(document: unknown): CreditLot[] {
  if (typeof document !== 'object' || document === null) return []
  const details = (document as Record<string, unknown>).details
  if (!Array.isArray(details)) return []
  const lots: CreditLot[] = []
  for (const entry of details) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const expireAtMs = toNumber(record.expire_at_ms)
    if (expireAtMs === undefined) continue
    const granted = toNumber(record.granted_amount) ?? 0
    const remaining = toNumber(record.remaining_amount) ?? 0
    lots.push({
      granted,
      remaining,
      consumed: toNumber(record.consumed_amount) ?? Math.max(0, granted - remaining),
      grantedAtMs: toNumber(record.granted_at_ms) ?? 0,
      expireAtMs,
      creditType: toNumber(record.credit_type),
    })
  }
  return lots.sort((a, b) => a.expireAtMs - b.expireAtMs)
}

/**
 * Fetch the credit ledger.
 *
 * The ledger is paginated, and the page parameter is `page_number` — `page`
 * is accepted and then ignored, which would make every page return the same
 * rows. The page size is capped upstream at 100.
 *
 * The default view already excludes expired grants, which is what this wants:
 * a grant that expired has nothing left to lose.
 */
export async function fetchCreditLots(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<CreditLot[]> {
  const pageSize = 100
  const lots: CreditLot[] = []
  let page = 1
  let total = Number.POSITIVE_INFINITY
  while (lots.length < total && page <= 50) {
    const url = `${MINIMAX_ACCOUNT_HOSTS[region]}${CREDIT_DETAILS_PATH}?page_number=${page}&page_size=${pageSize}`
    const response = await fetchImpl(url, { headers: { authorization: `Bearer ${credential.token}` } })
    if (!response.ok) {
      throw new Error(`credit ledger request failed: HTTP ${response.status}`)
    }
    const document = await response.json() as Record<string, unknown>
    const batch = parseCreditLots(document)
    const before = lots.length
    lots.push(...batch)
    const count = toNumber(document.total_count)
    if (count !== undefined) total = count
    if (batch.length < pageSize) break
    // A page that adds nothing new would otherwise loop forever.
    if (lots.length === before) break
    page += 1
  }
  return lots
}

/**
 * How far apart a claim and the grant it produced may be and still be the
 * same event.
 *
 * The two are written by different servers with their own clocks, so the
 * window is generous on both sides.
 */
export const GRANT_WINDOW_MS = 10 * 60 * 1000

/**
 * Whether a ledger shows the grant a claim promised.
 *
 * The claim's own answer is not the evidence: an unsigned claim is answered
 * with a claim id and the day's points and grants nothing (issue #18). The
 * ledger is a different endpoint that records what was really credited, so
 * it is the evidence that decides whether a claim may be reported as a
 * success.
 *
 * The grant has to sit inside the window, or it belongs to another day: the
 * points are counted together, because one day may be granted in more than
 * one lot.
 */
export function grantAppeared(
  lots: readonly CreditLot[],
  sinceMs: number,
  untilMs: number,
  points: number,
): boolean {
  let granted = 0
  for (const lot of lots) {
    if (lot.grantedAtMs < sinceMs || lot.grantedAtMs > untilMs) continue
    granted += lot.granted
  }
  // The floor is the day's points; a claim that says nothing about points
  // still needs a grant of its own.
  return granted >= Math.max(points, 1) - 0.001
}

/**
 * A picture of the ledger, taken before a claim.
 *
 * A lot carries only what it was granted and when, so nothing in it says
 * which claim produced it. What the ledger looked like before the claim does:
 * the grant that claim produced is the one the ledger did not have yet.
 */
export type CreditLotSnapshot = ReadonlyMap<string, number>

/**
 * Identify one lot.
 *
 * The moment it was granted tells two lots apart — the upstream writes them
 * in milliseconds — and its kind belongs to the identity as well, because
 * the same grant can exist once per kind.
 *
 * @param lot - The lot to name.
 * @returns The key that names it.
 */
function lotKey(lot: CreditLot): string {
  return `${lot.grantedAtMs}|${lot.creditType ?? ''}`
}

/**
 * Take a picture of the ledger.
 *
 * @param lots - The lots the ledger holds.
 * @returns How much each lot was granted, keyed by the lot itself.
 */
export function snapshotCreditLots(lots: readonly CreditLot[]): CreditLotSnapshot {
  const snapshot = new Map<string, number>()
  for (const lot of lots) snapshot.set(lotKey(lot), lot.granted)
  return snapshot
}

/**
 * Whether a ledger shows the grant a claim produced.
 *
 * When the ledger as it looked before the claim is known, only what the claim
 * added counts: a lot that was already there — a gift from another source, a
 * plan bonus, the desktop app's own check-in — is not this claim's grant, and
 * letting it stand in for one is how a check-in gets reported as a success
 * that never happened. A lot that grew counts by what it grew by.
 *
 * The picture is required: without it, a lot already in the window cannot be
 * told apart from one this claim added. A caller that does not know the
 * earlier ledger must not use this function to claim the grant arrived.
 *
 * @param lots - The lots the ledger holds now.
 * @param before - The ledger as it looked before the claim.
 * @param sinceMs - The start of the window the grant may sit in.
 * @param untilMs - The end of the window the grant may sit in.
 * @param points - How much the claim promised.
 * @returns Whether the points are there.
 */
export function grantAppearedSince(
  lots: readonly CreditLot[],
  before: CreditLotSnapshot,
  sinceMs: number,
  untilMs: number,
  points: number,
): boolean {
  let granted = 0
  for (const lot of lots) {
    if (lot.grantedAtMs < sinceMs || lot.grantedAtMs > untilMs) continue
    const previous = before.get(lotKey(lot)) ?? 0
    const delta = lot.granted - previous
    if (delta > 0) granted += delta
  }
  return granted >= Math.max(points, 1) - 0.001
}

/**
 * How long the credit-pool document is trusted.
 *
 * Short on purpose: it carries the two spending preferences, which the person
 * can change while the plugin runs. The plan key beside them does not move,
 * so a read that happens for the key alone still costs nothing extra.
 */
const POOL_TTL_MS = 5 * 60 * 1000

/** One metered window: a span of time and how much of its allowance went. */
export interface UsageWindow {
  /** The share of the window's allowance already used, in percent. */
  usedPercent: number
  /** When the window opened, in milliseconds since the epoch. */
  startAtMs: number
  /** When the window closes and the allowance resets, in milliseconds since the epoch. */
  resetAtMs: number
}

/** The two rolling windows the plan meters usage in. */
export interface RateLimitWindows {
  /** The short window (five hours on the plans seen so far). */
  interval: UsageWindow
  /** The weekly window (seven days on the plans seen so far). */
  weekly: UsageWindow
}

/**
 * Read the two rate-limit windows out of a remains response.
 *
 * The upstream answers with one entry per metered group; the general one is
 * the only one the plan meters today, and the first entry is used when it is
 * absent. The window length is derived from the entry's own endpoints rather
 * than assumed to be five hours or seven days — the plan's terms have
 * changed before, and the display should follow whatever the server says.
 *
 * A window the server marks as unlimited (`current_*_status` of 3) carries no
 * allowance to be a percentage of, so it produces no window at all: reporting
 * "0%" of an unlimited quota would be a number nobody can act on.
 *
 * **Which share the upstream reports changed.** It used to answer with the
 * share already used, as a string ("19%"); with a plan subscribed it answers
 * with the share still *remaining*, as a plain number (90). Both are
 * accepted, and the two are opposites, so what leaves this function is
 * always the share used — otherwise the same window would read 90% used on
 * a plan that has barely spent anything.
 */
export function parseRateLimitWindows(document: unknown): RateLimitWindows | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const remains = (document as Record<string, unknown>).model_remains
  if (!Array.isArray(remains) || remains.length === 0) return undefined
  const entry = remains.find(
    item => typeof item === 'object' && item !== null && (item as Record<string, unknown>).model_name === 'general',
  ) ?? remains[0]
  if (typeof entry !== 'object' || entry === null) return undefined
  const record = entry as Record<string, unknown>
  const interval = readWindow(
    usedPercentFrom(record.current_interval_used_percent, record.current_interval_remaining_percent),
    record.start_time,
    record.end_time,
    record.current_interval_status,
  )
  const weekly = readWindow(
    usedPercentFrom(record.current_weekly_used_percent, record.current_weekly_remaining_percent),
    record.weekly_start_time,
    record.weekly_end_time,
    record.current_weekly_status,
  )
  if (interval === undefined || weekly === undefined) return undefined
  return { interval, weekly }
}

/**
 * The status the upstream gives a window that is not limited at all.
 *
 * The desktop app reads it the same way: `isUnlimited: 3 === status`.
 */
const UNLIMITED_STATUS = 3

/**
 * The used share of a window, from either shape the upstream sends.
 *
 * The older path reports how much of the allowance went ("3%"); the documented
 * quota endpoint reports how much is left (96). Both describe the same window,
 * so a response that only carries the remaining share is turned into the used
 * one rather than treated as unreadable — the documented endpoint sends no
 * used field at all, which is what left the plan's windows off the card.
 */
function usedPercentFrom(used: unknown, remaining: unknown): number | undefined {
  const direct = parsePercent(used)
  if (direct !== undefined) return direct
  const rest = parsePercent(remaining)
  return rest === undefined ? undefined : 100 - rest
}

/** Assemble one window from its percent and edge fields; all must be present. */
function readWindow(
  percent: unknown,
  startAtMs: unknown,
  resetAtMs: unknown,
  status: unknown,
): UsageWindow | undefined {
  if (status === UNLIMITED_STATUS) return undefined
  const usedPercent = parsePercent(percent)
  const start = toNumber(startAtMs)
  const reset = toNumber(resetAtMs)
  if (usedPercent === undefined || start === undefined || reset === undefined) return undefined
  return { usedPercent, startAtMs: start, resetAtMs: reset }
}

/**
 * Read "19%" as 19, and a bare 19 as 19 as well.
 *
 * The desktop app parses both shapes, so both are accepted here: anything
 * unreadable stays unreadable rather than becoming a zero.
 */
function parsePercent(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const parsed = Number(value.replace(/%\s*$/, ''))
  return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * Fetch the plan's two rate-limit windows from the older open-platform path.
 *
 * The endpoint lives on the open-platform host, like the usage summary, and
 * answers the same OAuth credential the membership endpoint takes. The JWT the
 * model gateway accepts does not work here: this is an account endpoint.
 *
 * @returns The windows, or `undefined` when the response carries none.
 */
export async function fetchRateLimitWindows(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<RateLimitWindows | undefined> {
  const url = `${MINIMAX_OPEN_HOSTS[region]}${REMAINS_PERCENT_PATH}?business=Agent&device_platform=desktop`
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json', authorization: `Bearer ${credential.token}` },
  })
  if (!response.ok) {
    throw new Error(`rate-limit window request failed: HTTP ${response.status}`)
  }
  return parseRateLimitWindows(await response.json())
}

/**
 * What one read of the credit-pool document yields.
 *
 * The document answers two questions at once: which key the open platform
 * issues to this account, and how the account wants its allowance and its
 * credits spent. Reading it once gives both, which is why they are not two
 * requests.
 */
export interface CreditPoolRead {
  /** The open platform's plan key, when the account has one. */
  apiKey?: string
  /** The spending preferences beside it, when the upstream offers them. */
  preferences?: CreditPreferences
}

/**
 * Read the open platform's credit-pool document.
 *
 * The documented quota endpoint wants an API secret key, and the open
 * platform is where the account's key comes from: the desktop app asks the
 * same endpoint with its OAuth bearer and gets the key back in the answer,
 * so the key is a property of the account rather than something the person
 * has to configure. The same answer carries the two spending preferences.
 */
export async function fetchCreditPool(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<CreditPoolRead> {
  const url = `${MINIMAX_OPEN_HOSTS[region]}${TOKEN_PLAN_CREDIT_PATH}?business=Agent&device_platform=desktop`
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json', authorization: `Bearer ${credential.token}` },
  })
  if (!response.ok) {
    throw new Error(`token plan credit request failed: HTTP ${response.status}`)
  }
  const document = (await response.json()) as Record<string, unknown>
  const key = document.api_key
  const preferences = parseCreditPreferences(document)
  return {
    ...typeof key === 'string' && key.length > 0 ? { apiKey: key } : {},
    ...preferences === undefined ? {} : { preferences },
  }
}

/**
 * Read the open platform's plan key.
 *
 * @returns The key, or `undefined` when the account has none.
 */
export async function fetchTokenPlanApiKey(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<string | undefined> {
  return (await fetchCreditPool(credential, region, fetchImpl)).apiKey
}

/**
 * The account's usage profile, as the upstream summarizes it.
 *
 * The desktop app asks for this once a day and shows it as a yearly heatmap
 * with a few headline numbers. It is the only place the upstream says how the
 * account actually uses its tokens, and none of it is visible elsewhere: the
 * balance says how much is left, not how much was spent or how the account
 * compares with other users.
 */
export interface UsageProfile {
  /** Days the summary window covers. */
  totalDays?: number
  /** Days in the window that saw any usage. */
  activeDays?: number
  /** Consecutive days of use up to today. */
  currentConsecutiveDays?: number
  /** Tokens consumed in the window, in the upstream's own wording ("826.14M"). */
  totalTokenConsumed?: string
  /** Where the account sits among other users, in percent (10.3 = above 89.7% of users). */
  usageRankingPercent?: number
  /** The busiest day in the window. */
  mostActiveDay?: { date?: string; tokenCount?: string }
  /** When the upstream last refreshed the summary. */
  lastUpdateTime?: string
  /** Daily token usage, oldest first. */
  dailyTokenUsage?: number[]
  /** The same daily usage, dated: the series the heatmap draws. */
  dailyUsage?: DailyUsageSeries
  /** The window's tokens, per model, largest first. */
  modelTotals?: ModelUsageEntry[]
  /** The window's cache hit rate, in percent. */
  cacheHitPercent?: number
}

/**
 * One day of the account's token usage.
 *
 * The upstream counts a day's tokens as the input plus the output of that
 * day; the cached tokens are left out of the day total, so a day spent
 * reading from the cache reads lower here than the account's own bill would
 * put it.
 */
export interface DailyUsageEntry {
  /** The day, as `YYYY-MM-DD`. */
  date: string
  /** Tokens spent that day. */
  tokens: number
  /** The models that spent the day's tokens, when the upstream names them. */
  models?: ModelUsageEntry[]
  /** The day's cache hit rate, in percent. */
  cacheHitPercent?: number
  /**
   * The day's tokens that were read out of the cache.
   *
   * The upstream counts the cached tokens as part of the day's input, so this
   * is a part of the day's total rather than an addition to it: the day's
   * tokens are the cached ones, the fresh ones and the output, and the three
   * of them together are what the day spent.
   */
  cacheTokens?: number
  /** The day's tokens that were read as fresh input, the ones not in the cache. */
  freshTokens?: number
  /** The day's tokens that were written as output. */
  outputTokens?: number
}

/**
 * One model's share of one day's tokens.
 *
 * The upstream splits a day by model and says how much of the day's tokens
 * each model read from the cache. The two numbers together say something the
 * day's total cannot: how the account actually spent its tokens.
 */
export interface ModelUsageEntry {
  /** The model's own name, as the upstream writes it. */
  model: string
  /** The tokens this model spent that day. */
  tokens: number
  /** The tokens read as input. */
  inputTokens?: number
  /** The tokens written as output. */
  outputTokens?: number
  /** The tokens read from the cache. */
  cacheReadTokens?: number
  /** The tokens written into the cache. */
  cacheCreateTokens?: number
  /** The share of this model's tokens that came from the cache, in percent. */
  cacheHitPercent?: number
}

/**
 * The account's daily token usage over a window of days.
 *
 * The window is stated by its own ends rather than by its length, because a
 * heatmap has to place a day on a calendar: the ends say where the first and
 * the last day fall, and the days that saw usage say how much each of them
 * saw. A day with no usage is left out — an empty cell says the same thing
 * as a zero would, and keeps the payload small.
 */
export interface DailyUsageSeries {
  /** The first day the window covers, as `YYYY-MM-DD`. */
  from: string
  /** The last day the window covers, as `YYYY-MM-DD`. */
  to: string
  /** The days that saw usage, oldest first. */
  days: DailyUsageEntry[]
}

/**
 * Read a string field, ignoring anything that is not a string.
 *
 * The upstream's token counts carry their own unit ("826.14M"), so they are
 * kept as the wording it used rather than pulled apart into a number.
 */
function toText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/**
 * Read the dated daily series out of a summary response.
 *
 * The upstream sends two series of the same days. One is `daily_token_usage`:
 * a bare list of numbers, one per day, carrying no dates at all — the days
 * it covers have to be guessed from the window the request asked for. The
 * other is `date_model_usage`: a list of rows that each name their own day,
 * along with the models that spent it and the day's own totals.
 *
 * The dated one is the one used here, for two reasons: a heatmap has to put
 * every square on a calendar, and only the dated rows say which day a square
 * belongs to; and the dated rows include the current day, while the bare
 * series stops at yesterday.
 *
 * A row without a usable day, or without a usable count, is skipped rather
 * than allowed to spoil the rest: one malformed row must not cost the whole
 * series. A response that carries no dated rows yields no series, which is
 * a fact about the account rather than an error.
 *
 * @param document - The summary response.
 * @returns The dated series, when the response carries one.
 */
export function parseDailyUsage(document: unknown): DailyUsageSeries | undefined {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return undefined
  const rows = (document as Record<string, unknown>).date_model_usage
  if (!Array.isArray(rows)) return undefined
  const days: DailyUsageEntry[] = []
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue
    const record = row as Record<string, unknown>
    const date = toText(record.date)?.trim() ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const tokens = toNumber(record.total_token)
    if (tokens === undefined || tokens < 0) continue
    const models = parseModelUsage(record.models)
    const cacheHitPercent = toPercent(record.cache_hit_percent)
    const composition = models === undefined ? undefined : summarizeDayComposition(models)
    days.push({
      date,
      tokens,
      ...models === undefined ? {} : { models },
      ...cacheHitPercent === undefined ? {} : { cacheHitPercent },
      ...composition === undefined ? {} : composition,
    })
  }
  if (days.length === 0) return undefined
  days.sort((a, b) => a.date.localeCompare(b.date))
  const from = days[0]!.date
  const to = days[days.length - 1]!.date
  // The days that saw nothing are left out: an empty square says the same
  // as a zero, and the window's own ends say where the gap runs.
  return { from, to, days: days.filter(day => day.tokens > 0) }
}

/**
 * Read a percentage the upstream writes as a number or as a string.
 *
 * The upstream's cache hit rates arrive as `"94.06%"` — a string with the
 * sign already on it — while other percentages arrive as plain numbers. Both
 * are read here, and the sign is taken off, so the number is a number.
 */
function toPercent(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const text = value.trim()
    if (text === '') return undefined
    const parsed = Number(text.replace('%', '').trim())
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * Read the models that spent one day's tokens.
 *
 * A model row without a name or without a count is skipped rather than
 * allowed to spoil the day: the day's own total is still right, and a model
 * that cannot be named is not worth a row.
 */
function parseModelUsage(value: unknown): ModelUsageEntry[] | undefined {
  if (!Array.isArray(value)) return undefined
  const models: ModelUsageEntry[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as Record<string, unknown>
    const model = toText(record.model)?.trim()
    if (model === undefined || model === '') continue
    const tokens = toNumber(record.total_token)
    if (tokens === undefined || tokens < 0) continue
    const inputTokens = toNumber(record.input_token)
    const outputTokens = toNumber(record.output_token)
    const cacheReadTokens = toNumber(record.cache_read_token)
    const cacheCreateTokens = toNumber(record.cache_create_token)
    const cacheHitPercent = toPercent(record.cache_hit_percent)
    models.push({
      model,
      tokens,
      ...inputTokens === undefined ? {} : { inputTokens },
      ...outputTokens === undefined ? {} : { outputTokens },
      ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
      ...cacheCreateTokens === undefined ? {} : { cacheCreateTokens },
      ...cacheHitPercent === undefined ? {} : { cacheHitPercent },
    })
  }
  return models.length === 0 ? undefined : models
}

/**
 * One day's tokens, split by where they came from.
 *
 * The upstream counts the cached tokens as part of the day's input, so the
 * day's total is the cached part, the fresh part and the output together.
 * Splitting them here is what lets a chart say how the day was spent, not
 * only how much.
 */
function summarizeDayComposition(models: ModelUsageEntry[]): {
  cacheTokens: number
  freshTokens: number
  outputTokens: number
} {
  let inputTokens = 0
  let outputTokens = 0
  let cacheTokens = 0
  for (const model of models) {
    inputTokens += model.inputTokens ?? 0
    outputTokens += model.outputTokens ?? 0
    cacheTokens += model.cacheReadTokens ?? 0
  }
  return {
    cacheTokens,
    freshTokens: Math.max(0, inputTokens - cacheTokens),
    outputTokens,
  }
}

/**
 * The window's tokens, per model.
 *
 * The upstream says which models spent each day's tokens but never says how
 * much each model spent over the whole window, so the totals are added up
 * here. The cache hit rate of a model is weighted by its tokens: a day with a
 * million tokens counts for more than a day with a thousand, which is the
 * only way a rate means anything.
 */
export function summarizeModelUsage(days: DailyUsageEntry[]): ModelUsageEntry[] {
  const totals = new Map<string, {
    tokens: number
    inputTokens: number
    outputTokens: number
    cacheReadTokens: number
    cacheCreateTokens: number
    weightedHit: number
    hitWeight: number
  }>()
  for (const day of days) {
    for (const model of day.models ?? []) {
      const entry = totals.get(model.model) ?? {
        tokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreateTokens: 0,
        weightedHit: 0,
        hitWeight: 0,
      }
      entry.tokens += model.tokens
      entry.inputTokens += model.inputTokens ?? 0
      entry.outputTokens += model.outputTokens ?? 0
      entry.cacheReadTokens += model.cacheReadTokens ?? 0
      entry.cacheCreateTokens += model.cacheCreateTokens ?? 0
      if (model.cacheHitPercent !== undefined) {
        entry.weightedHit += model.cacheHitPercent * model.tokens
        entry.hitWeight += model.tokens
      }
      totals.set(model.model, entry)
    }
  }
  return [...totals.entries()]
    .map(([model, entry]) => ({
      model,
      tokens: entry.tokens,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cacheReadTokens: entry.cacheReadTokens,
      cacheCreateTokens: entry.cacheCreateTokens,
      ...entry.hitWeight > 0
        ? { cacheHitPercent: entry.weightedHit / entry.hitWeight }
        : {},
    }))
    .sort((a, b) => b.tokens - a.tokens)
}

/**
 * Read the usage profile out of a summary response.
 *
 * Every field is optional in practice: the upstream adds fields over time, and
 * an account with no history at all answers with a body that carries none of
 * them. A field that is missing — or that arrives in a shape this does not
 * recognise — is therefore reported as absent rather than as an error, so one
 * odd field never costs the whole profile. A body that is not an object at
 * all carries no profile and yields none.
 */
export function parseUsageProfile(document: unknown): UsageProfile | undefined {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return undefined
  const record = document as Record<string, unknown>
  const day = record.most_active_day
  const mostActiveDay = typeof day === 'object' && day !== null ? (day as Record<string, unknown>) : undefined
  const date = toText(mostActiveDay?.date)
  const tokenCount = toText(mostActiveDay?.token_count)
  const daily = Array.isArray(record.daily_token_usage)
    ? record.daily_token_usage.filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry))
    : undefined
  const dailyUsage = parseDailyUsage(document)
  const modelTotals = dailyUsage === undefined ? undefined : summarizeModelUsage(dailyUsage.days)
  const cacheHitPercent = dailyUsage === undefined
    ? undefined
    : summarizeCacheHit(dailyUsage.days)
  return {
    totalDays: toNumber(record.total_days),
    activeDays: toNumber(record.active_days),
    currentConsecutiveDays: toNumber(record.current_consecutive_days),
    totalTokenConsumed: toText(record.total_token_consumed),
    usageRankingPercent: toNumber(record.usage_ranking_percent),
    mostActiveDay: date === undefined && tokenCount === undefined ? undefined : { date, tokenCount },
    lastUpdateTime: toText(record.last_update_time),
    dailyTokenUsage: daily,
    ...dailyUsage === undefined ? {} : { dailyUsage },
    ...modelTotals === undefined ? {} : { modelTotals },
    ...cacheHitPercent === undefined ? {} : { cacheHitPercent },
  }
}

/**
 * The window's cache hit rate, in percent.
 *
 * The days are weighted by their tokens: a day with a million tokens says
 * more about the window's cache hit rate than a day with a thousand does.
 * A window with no rate to weight says nothing, and reports none.
 */
function summarizeCacheHit(days: DailyUsageEntry[]): number | undefined {
  let weighted = 0
  let weight = 0
  for (const day of days) {
    if (day.cacheHitPercent === undefined) continue
    weighted += day.cacheHitPercent * day.tokens
    weight += day.tokens
  }
  return weight > 0 ? weighted / weight : undefined
}

/**
 * Fetch the account's usage profile.
 *
 * The endpoint lives on the open-platform host and takes the same OAuth
 * bearer the membership endpoint takes; the JWT the model gateway accepts
 * does not work here. The query is the one the desktop app sends, and it is
 * not trimmed down: `token_type` picks which token kind is counted and
 * `heatmap_days` sets how far back the daily series reaches.
 *
 * @returns The profile, or `undefined` when the response carries no object.
 */
export async function fetchUsageProfile(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<UsageProfile | undefined> {
  const url = `${MINIMAX_OPEN_HOSTS[region]}${USAGE_SUMMARY_PATH}?token_type=5&heatmap_days=365&business=Agent&device_platform=desktop`
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json', authorization: `Bearer ${credential.token}` },
  })
  if (!response.ok) {
    throw new Error(`usage summary request failed: HTTP ${response.status}`)
  }
  return parseUsageProfile(await response.json())
}

/** What a quota read found. */
export interface RateLimitRead {
  /** The windows, when the plan meters any. */
  windows?: RateLimitWindows
  /** Why there are none, when the upstream said so plainly. */
  absence?: 'no-subscription'
  /** Why the read failed, when it did. */
  error?: string
}

/** The upstream's own code for "this account has no plan subscription". */
const NO_SUBSCRIPTION_CODE = 2062

/** The upstream's own code for "the request carried no usable API key". */
const MISSING_API_KEY_CODE = 1004

/** The upstream's status code inside a response body, when it carries one. */
function readBaseRespCode(document: Record<string, unknown>): number | undefined {
  const base = document.base_resp
  if (typeof base !== 'object' || base === null) return undefined
  const code = (base as Record<string, unknown>).status_code
  return typeof code === 'number' ? code : undefined
}

/**
 * Read the windows from the documented quota endpoint.
 *
 * The upstream says plainly when there is nothing to report: `2062` means
 * the account has no plan subscription, and the quota does not exist for it
 * at all. That is a fact about the plan rather than a failure to read, so
 * it is reported as such and not as an error — the windows of a plan the
 * account does not hold are not missing data.
 */
export async function fetchTokenPlanWindows(
  apiKey: string,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<RateLimitRead> {
  const url = `${MINIMAX_OPEN_HOSTS[region]}${TOKEN_PLAN_REMAINS_PATH}`
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json', authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`rate-limit window request failed: HTTP ${response.status}`)
  }
  const document = (await response.json()) as Record<string, unknown>
  const code = readBaseRespCode(document)
  if (code === NO_SUBSCRIPTION_CODE) return { absence: 'no-subscription' }
  if (code === MISSING_API_KEY_CODE) return { error: 'the open platform did not accept the plan key' }
  const windows = parseRateLimitWindows(document)
  if (windows === undefined) return { error: 'response carried no rate-limit windows' }
  return { windows }
}

/** How many days of expiry the plugin calls "about to expire". */
export const EXPIRING_WINDOW_DAYS = 3

/** How many days it looks ahead for the wider bucket. */
export const EXPIRING_HORIZON_DAYS = 30

/** What the lots say about credits that are about to be lost. */
export interface ExpirySummary {
  /** Credits in lots that expire within {@link EXPIRING_WINDOW_DAYS} days. */
  expiring: number
  /** How many lots that is. */
  expiringLots: number
  /** Credits in lots that expire within {@link EXPIRING_HORIZON_DAYS} days. */
  expiringSoon: number
  /** When the next lot with credits left expires. */
  nextExpiryAtMs?: number
  /** The next lots with credits left, soonest first. */
  upcoming: { amount: number; expireAtMs: number }[]
  /** Credits left across every lot. */
  totalRemaining: number
}

/**
 * Summarize what is about to expire.
 *
 * Only lots that still hold credits count: a lot that was granted and used up
 * expires with nothing to lose, and counting it would make every account look
 * like it is about to lose credits.
 */
export function summarizeExpiry(lots: readonly CreditLot[], now = Date.now()): ExpirySummary {
  const alive = lots.filter(lot => lot.remaining > 0 && lot.expireAtMs > now)
  const within = (days: number) => alive.filter(lot => lot.expireAtMs - now <= days * 86_400_000)
  const week = within(EXPIRING_WINDOW_DAYS)
  const month = within(EXPIRING_HORIZON_DAYS)
  return {
    expiring: week.reduce((sum, lot) => sum + lot.remaining, 0),
    expiringLots: week.length,
    expiringSoon: month.reduce((sum, lot) => sum + lot.remaining, 0),
    nextExpiryAtMs: alive[0]?.expireAtMs,
    upcoming: alive.slice(0, 5).map(lot => ({ amount: lot.remaining, expireAtMs: lot.expireAtMs })),
    totalRemaining: lots.reduce((sum, lot) => sum + lot.remaining, 0),
  }
}

/**
 * Keeps the current balance and the change between reads.
 *
 * The first read has nothing to compare against, so it reports no movement
 * rather than pretending the whole balance was spent.
 */
export class MinimaxCredits {
  #snapshot: CreditSnapshot | undefined
  #error: string | undefined
  #lots: CreditLot[] = []
  #expiry: ExpirySummary | undefined
  #ledgerAtMs: number | undefined
  #ledgerError: string | undefined
  #rateLimit: RateLimitWindows | undefined
  #rateLimitError: string | undefined
  #plan: PlanSummary | undefined
  #rateLimitAbsence: 'no-subscription' | undefined
  #rateLimitAtMs: number | undefined
  #usageProfile: UsageProfile | undefined
  #usageProfileError: string | undefined
  #apiKey: string | undefined
  #modelAccess: ModelAccess[] = []
  #activity: ActivityNotice | undefined
  #resetCards: ResetCard[] = []
  #resetCardsError: string | undefined
  #preferences: CreditPreferences | undefined
  #preferencesError: string | undefined
  #preferencesAtMs: number | undefined
  /**
   * The last credit-pool document read, and when it was read.
   *
   * The plan key and the two spending preferences arrive in the same answer,
   * so they share one cache: asking twice for one document would be a second
   * request for facts already in hand.
   */
  #pool: CreditPoolRead | undefined
  #poolAtMs = 0

  /** The balance as last read. */
  get snapshot(): CreditSnapshot | undefined {
    return this.#snapshot
  }

  /** Why the last read failed, when one did. */
  get error(): string | undefined {
    return this.#error
  }

  /** The credit lots as last read. */
  get lots(): readonly CreditLot[] {
    return this.#lots
  }

  /** What the lots say about expiry, when the ledger could be read. */
  get expiry(): ExpirySummary | undefined {
    return this.#expiry
  }

  /** When the ledger was last read. */
  get ledgerAtMs(): number | undefined {
    return this.#ledgerAtMs
  }

  /** Why the ledger could not be read, when it could not. */
  get ledgerError(): string | undefined {
    return this.#ledgerError
  }

  /** The plan's rate-limit windows as last read. */
  get rateLimit(): RateLimitWindows | undefined {
    return this.#rateLimit
  }

  /** Why the windows could not be read, when they could not. */
  get rateLimitError(): string | undefined {
    return this.#rateLimitError
  }

  /** The plan the account subscribes to, as the last read found it. */
  get plan(): PlanSummary | undefined {
    return this.#plan
  }

  /**
   * What the account may use of each model, as the last read found it.
   *
   * Upstream publishes this beside the plan, keyed `<provider>/<model id>`.
   * The states are the upstream's own words.
   */
  get modelAccess(): readonly ModelAccess[] {
    return this.#modelAccess
  }

  /**
   * The limited-time activity the account can take part in, when there is one.
   *
   * Upstream publishes it beside the plan; it is worth showing because it
   * changes what a request costs.
   */
  get activity(): ActivityNotice | undefined {
    return this.#activity
  }

  /**
   * The reset cards the account holds, as the last read found them.
   *
   * Only cards that are still usable are kept: a card whose deadline has
   * passed cannot reset anything, and listing it would invite a reader to
   * count on a card that is already gone.
   */
  get resetCards(): readonly ResetCard[] {
    return this.#resetCards
  }

  /** Why the reset cards could not be read, when they could not. */
  get resetCardsError(): string | undefined {
    return this.#resetCardsError
  }

  /** How the account wants its allowance and its credits spent, as last read. */
  get preferences(): CreditPreferences | undefined {
    return this.#preferences
  }

  /** Why the spending preferences could not be read, when they could not. */
  get preferencesError(): string | undefined {
    return this.#preferencesError
  }

  /** When the spending preferences were last read. */
  get preferencesAtMs(): number | undefined {
    return this.#preferencesAtMs
  }

  /** Why the plan has no windows, when the upstream said so plainly. */
  get rateLimitAbsence(): 'no-subscription' | undefined {
    return this.#rateLimitAbsence
  }

  /** When the windows were last read. */
  get rateLimitAtMs(): number | undefined {
    return this.#rateLimitAtMs
  }

  /** The account's usage profile as last read. */
  get usageProfile(): UsageProfile | undefined {
    return this.#usageProfile
  }

  /** Why the usage profile could not be read, when it could not. */
  get usageProfileError(): string | undefined {
    return this.#usageProfileError
  }

  /**
   * Read the balance and record how much was consumed since the last read.
   *
   * The credit ledger is read alongside it, but a ledger that cannot be read
   * never hides the balance: the two come from different endpoints and only
   * the balance is essential. The rate-limit windows and the usage profile
   * ride along under the same rule — they come from yet other endpoints, and
   * none of the four takes the others down with it.
   *
   * @returns Whether the balance changed.
   */
  async refresh(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
    now = Date.now(),
  ): Promise<boolean> {
    let changed = false
    try {
      const document = await fetchMembershipDocument(credential, region, fetchImpl)
      // The same answer carries the plan, so it is read here rather than by
      // asking the account a second time. It carries the per-model access
      // states and the activity notice as well, for the same reason.
      if (document !== undefined) {
        this.#plan = parsePlanSummary(document)
        this.#modelAccess = parseModelAccess(document)
        this.#activity = parseActivityNotice(document)
      }
      const summary = document === undefined ? undefined : parseCreditSummary(document)
      if (summary === undefined) {
        this.#error = 'membership response carried no credit summary'
      } else {
        const previous = this.#snapshot
        this.#snapshot = {
          summary,
          fetchedAtMs: now,
          consumed: previous === undefined ? 0 : previous.summary.total - summary.total,
        }
        this.#error = undefined
        changed = previous === undefined || previous.summary.total !== summary.total
      }
    } catch (error) {
      this.#error = error instanceof Error ? error.message : String(error)
    }
    await this.refreshLedger(credential, region, fetchImpl, now)
    await this.refreshRateLimit(credential, region, fetchImpl, now)
    await this.refreshUsageProfile(credential, region, fetchImpl)
    await this.refreshResetCards(credential, region, fetchImpl, now)
    await this.refreshPreferences(credential, region, fetchImpl, now)
    return changed
  }

  /**
   * Read the credit ledger and work out what is about to expire.
   *
   * A failure here is remembered but never thrown: the balance is what the
   * user needs most, and a ledger that is temporarily unavailable must not
   * take it down with it.
   */
  async refreshLedger(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
    now = Date.now(),
  ): Promise<void> {
    try {
      const lots = await fetchCreditLots(credential, region, fetchImpl)
      this.#lots = lots
      this.#expiry = summarizeExpiry(lots, now)
      this.#ledgerAtMs = now
      this.#ledgerError = undefined
    } catch (error) {
      this.#ledgerError = error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * Read the plan's rate-limit windows.
   *
   * Same rule as the ledger: a failure is remembered but never thrown, and a
   * window that cannot be read leaves the last one on display.
   */
  async refreshRateLimit(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
    now = Date.now(),
  ): Promise<void> {
    try {
      const read = await this.readWindows(credential, region, fetchImpl)
      // A read that failed keeps the last windows on display; a read that
      // succeeded replaces them, including with none when the plan has none.
      if (read.error === undefined) this.#rateLimit = read.windows
      this.#rateLimitAbsence = read.absence
      this.#rateLimitError = read.error
      this.#rateLimitAtMs = now
    } catch (error) {
      this.#rateLimitError = error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * Read the account's usage profile.
   *
   * Same rule as the ledger: a failure is remembered but never thrown, and a
   * profile that cannot be read leaves the last one on display.
   */
  async refreshUsageProfile(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
  ): Promise<void> {
    try {
      const profile = await fetchUsageProfile(credential, region, fetchImpl)
      this.#usageProfile = profile
      this.#usageProfileError = undefined
    } catch (error) {
      this.#usageProfileError = error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * Read the reset cards the account holds.
   *
   * Same rule as the ledger: a failure is remembered but never thrown, and
   * cards that cannot be read leave the last ones on display. Cards whose
   * deadline has passed are dropped, the way the desktop app drops them.
   */
  async refreshResetCards(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
    now = Date.now(),
  ): Promise<void> {
    try {
      const page = await fetchResetCards(credential, region, fetchImpl)
      this.#resetCards = page.cards.filter(card => card.expiresAtMs > now)
      this.#resetCardsError = undefined
    } catch (error) {
      this.#resetCardsError = error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * Read the spending preferences the account holds.
   *
   * Same rule as the ledger: a failure is remembered but never thrown. The
   * preferences share a document with the plan key, so a read that already
   * happened is reused rather than repeated.
   */
  async refreshPreferences(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
    now = Date.now(),
  ): Promise<void> {
    try {
      const pool = await this.readPool(credential, region, fetchImpl, now)
      this.#preferences = pool.preferences
      this.#preferencesError = undefined
      this.#preferencesAtMs = now
    } catch (error) {
      this.#preferencesError = error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * Read the credit-pool document, reusing a recent read.
   *
   * The plan key and the spending preferences are one answer, so they are one
   * read. The cache is short because the preferences are the one thing here
   * that the person can change while the plugin runs, and a stale answer would
   * show a switch in the position it no longer holds.
   */
  async readPool(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
    now = Date.now(),
  ): Promise<CreditPoolRead> {
    if (this.#pool !== undefined && now - this.#poolAtMs < POOL_TTL_MS) return this.#pool
    const pool = await fetchCreditPool(credential, region, fetchImpl)
    this.#pool = pool
    this.#poolAtMs = now
    return pool
  }

  /**
   * Forget the cached credit-pool document.
   *
   * Called when a preference was just written: the answer the write returned
   * is the new truth, and the cached document is now the old one.
   */
  invalidatePool(): void {
    this.#pool = undefined
    this.#poolAtMs = 0
  }

  /**
   * Forget everything the last account's reads brought in.
   *
   * Every value this store holds belongs to one account: the balance, the
   * ledger, the plan, the windows, the usage profile, the reset cards. When
   * the pool changes which account is in charge, the numbers left here are
   * not merely out of date — they are *another account's* numbers, and
   * showing them under the new account's name is a wrong answer rather than
   * a stale one.
   *
   * The next read refills the store; until then the card says the balance is
   * unavailable, which is the truth.
   */
  reset(): void {
    this.#snapshot = undefined
    this.#error = undefined
    this.#lots = []
    this.#expiry = undefined
    this.#ledgerAtMs = undefined
    this.#ledgerError = undefined
    this.#rateLimit = undefined
    this.#rateLimitError = undefined
    this.#plan = undefined
    this.#rateLimitAbsence = undefined
    this.#rateLimitAtMs = undefined
    this.#usageProfile = undefined
    this.#usageProfileError = undefined
    this.#apiKey = undefined
    this.#modelAccess = []
    this.#activity = undefined
    this.#resetCards = []
    this.#resetCardsError = undefined
    this.#preferences = undefined
    this.#preferencesError = undefined
    this.#preferencesAtMs = undefined
    this.#pool = undefined
    this.#poolAtMs = 0
  }

  /**
   * Record a preference that was just written.
   *
   * The write's own answer is the authority, so it is stored rather than
   * re-read: a second read would be a request spent on a fact already in
   * hand, and it could race the write it is meant to confirm.
   */
  applyPreference(which: 'fallback' | 'highCost', enabled: boolean): void {
    this.invalidatePool()
    const current = this.#preferences ?? {}
    this.#preferences = which === 'fallback'
      ? { ...current, fallbackEnabled: enabled }
      : { ...current, creditFirstForHighCost: enabled }
    this.#preferencesError = undefined
    this.#preferencesAtMs = Date.now()
  }

  /**
   * Read the windows from whichever endpoint can answer.

   *
   * The documented endpoint needs the open platform's plan key, which the
   * same platform hands out; the key is remembered because it does not
   * change from one read to the next. An account with no key at all still
   * gets the older path's answer.
   */
  async readWindows(
    credential: OAuthCredential,
    region: MinimaxRegion,
    fetchImpl: typeof fetch = fetch,
  ): Promise<RateLimitRead> {
    const apiKey = this.#apiKey ?? (await this.readPool(credential, region, fetchImpl)).apiKey
    this.#apiKey = apiKey
    if (apiKey !== undefined) {
      try {
        const read = await fetchTokenPlanWindows(apiKey, region, fetchImpl)
        // "No subscription" is the documented path's own plain answer and is
        // not worth a second request; a shape it failed to read is. The older
        // path still might carry windows the documented one did not.
        if (read.error === undefined || read.absence !== undefined) return read
        const legacy = await fetchRateLimitWindows(credential, region, fetchImpl)
        if (legacy !== undefined) return { windows: legacy }
        return read
      } catch (error) {
        // The documented path could not answer. The older one still might.
        const legacy = await fetchRateLimitWindows(credential, region, fetchImpl)
        if (legacy !== undefined) return { windows: legacy }
        throw error
      }
    }
    const legacy = await fetchRateLimitWindows(credential, region, fetchImpl)
    return legacy === undefined
      ? { error: 'response carried no rate-limit windows' }
      : { windows: legacy }
  }
}

/**
 * How the account wants its allowance and its credits spent.
 *
 * Upstream meters a request against the plan's own windows first and only
 * then against the credits the account holds, and the second half of that
 * order is a setting: with the fallback off, a request made once a window is
 * spent is refused outright — `2067`, "Token Plan usage reached its limit" —
 * however many credits sit on the account. The other flag is narrower: it
 * makes the picture and video endpoints spend paid credits first, before the
 * plan's allowance, which is what someone with a large credit balance and a
 * small allowance wants.
 *
 * Both live in the same document the plan key comes from, so reading them
 * costs no extra request; only changing them does.
 */
export interface CreditPreferences {
  /** Whether credits may be spent once a plan window is exhausted. */
  fallbackEnabled?: boolean
  /** Whether the picture and video endpoints spend paid credits first. */
  creditFirstForHighCost?: boolean
  /** The credit pool's total, as the open platform counts it. */
  totalCredits?: number
  /** The credit pool's spent share. */
  usedCredits?: number
  /** The credit pool's remaining share. */
  remainingCredits?: number
}

/**
 * Read the spending preferences out of a credit-pool answer.
 *
 * A response that carries neither flag is not an error: it says this
 * account's upstream does not offer the choice, and the card says so rather
 * than showing a switch that would do nothing.
 */
export function parseCreditPreferences(document: unknown): CreditPreferences | undefined {
  if (typeof document !== 'object' || document === null) return undefined
  const record = document as Record<string, unknown>
  const preferences: CreditPreferences = {}
  if (typeof record.token_plan_credit_fallback_enabled === 'boolean') {
    preferences.fallbackEnabled = record.token_plan_credit_fallback_enabled
  }
  if (typeof record.enable_credit_first_for_high_cost === 'boolean') {
    preferences.creditFirstForHighCost = record.enable_credit_first_for_high_cost
  }
  const total = toNumber(record.total_credits)
  if (total !== undefined) preferences.totalCredits = total
  const used = toNumber(record.used_credits)
  if (used !== undefined) preferences.usedCredits = used
  const remaining = toNumber(record.remaining_credits)
  if (remaining !== undefined) preferences.remainingCredits = remaining
  return Object.keys(preferences).length === 0 ? undefined : preferences
}

/**
 * Read the account's spending preferences.
 *
 * The same endpoint hands out the plan key, so an account that has one has
 * these too.
 */
export async function fetchCreditPreferences(
  credential: OAuthCredential,
  region: MinimaxRegion,
  fetchImpl: typeof fetch = fetch,
): Promise<CreditPreferences | undefined> {
  return (await fetchCreditPool(credential, region, fetchImpl)).preferences
}

/** The preference endpoint that answers with a boolean, and its body key. */
const PREFERENCE_WRITES = {
  fallback: { path: '/backend/account/token_plan_credit/fallback', field: 'token_plan_credit_fallback_enabled' },
  highCost: {
    path: '/backend/account/token_plan_credit/credit_first_for_high_cost',
    field: 'enable_credit_first_for_high_cost',
  },
} as const

/**
 * Change one spending preference.
 *
 * The upstream answers `200` even when it refused the change, with the reason
 * inside `base_resp`, so the body is what decides whether the preference
 * moved. The value echoed back is returned rather than assumed.
 *
 * @returns The preference's new value.
 */
async function writePreference(
  which: keyof typeof PREFERENCE_WRITES,
  credential: OAuthCredential,
  region: MinimaxRegion,
  enabled: boolean,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const { path, field } = PREFERENCE_WRITES[which]
  const url = `${MINIMAX_OPEN_HOSTS[region]}${path}?business=Agent&device_platform=desktop`
  const response = await fetchImpl(url, {
    method: 'PUT',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${credential.token}`,
    },
    body: JSON.stringify({ enabled }),
  })
  if (!response.ok) {
    throw new Error(`credit preference update failed: HTTP ${response.status}`)
  }
  const document = (await response.json()) as Record<string, unknown>
  const code = readBaseRespCode(document)
  if (code !== undefined && code !== 0) {
    throw new Error(`credit preference update refused: ${code}`)
  }
  const echoed = document[field]
  return typeof echoed === 'boolean' ? echoed : enabled
}

/** Let credits be spent once a plan window is exhausted. */
export function setCreditFallback(
  credential: OAuthCredential,
  region: MinimaxRegion,
  enabled: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  return writePreference('fallback', credential, region, enabled, fetchImpl)
}

/** Make the picture and video endpoints spend paid credits first. */
export function setCreditFirstForHighCost(
  credential: OAuthCredential,
  region: MinimaxRegion,
  enabled: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  return writePreference('highCost', credential, region, enabled, fetchImpl)
}

/** What spending a reset card did. */
export interface ResetCardOutcome {
  /** Whether the card was spent. */
  spent: boolean
  /** The upstream's own word for the result, when it gave one. */
  outcome?: string
  /** Why the card was not spent. */
  error?: string
}

/**
 * Spend one reset card.
 *
 * This is the one call in the plugin that destroys something the account
 * holds, so it reports what happened rather than throwing: a card that was
 * already used comes back as `NOT_FOUND`, which is an answer and not a
 * failure of the request.
 *
 * A card is named upstream by the pair (`source_type`, `out_biz_no`), which
 * is what the list answer carried beside the id it shows.
 */
export async function useResetCard(
  credential: OAuthCredential,
  region: MinimaxRegion,
  card: { sourceType: string; outBizNo: string },
  fetchImpl: typeof fetch = fetch,
): Promise<ResetCardOutcome> {
  const url = `${MINIMAX_OPEN_HOSTS[region]}/backend/account/reset_card/use?business=Agent&device_platform=desktop`
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${credential.token}`,
    },
    body: JSON.stringify({ source_type: card.sourceType, out_biz_no: card.outBizNo }),
  })
  if (!response.ok) {
    throw new Error(`reset card use failed: HTTP ${response.status}`)
  }
  const document = (await response.json()) as Record<string, unknown>
  const code = readBaseRespCode(document)
  if (code !== undefined && code !== 0) {
    return { spent: false, error: `reset card use refused: ${code}` }
  }
  const outcome = typeof document.outcome === 'string' ? document.outcome : undefined
  // The endpoint answers `200` with `NOT_FOUND` for a card that is gone.
  const spent = outcome === undefined || outcome === 'SUCCESS' || outcome === 'OK'
  return { spent, ...outcome === undefined ? {} : { outcome }, ...spent ? {} : { error: outcome } }
}
