/**
 * Which account a request is sent with, and what a refusal does to that choice.
 *
 * Phase one of the pool let a person switch accounts by hand. This phase
 * chooses per request instead, from the accounts that are usable right now, so
 * an account that has just been throttled or exhausted stops receiving traffic
 * without anyone clicking anything — and an account that is merely cooling
 * down comes back on its own.
 *
 * THE CHOICE IS MADE BEFORE THE REQUEST, NOT BY REPLAYING A FAILED ONE.
 * A stream that has already produced output may have been billed, so sending
 * the same turn to a second account would pay for it twice. What this module
 * therefore decides is only *who gets the next request*, and it decides that
 * from the refusals already recorded. That is also why a refusal's cost
 * (whether the upstream had accepted the work) never enters the choice: the
 * answer to a charged failure is to stop, not to switch.
 *
 * The policy is one the production reports pointed at: use the selected
 * account while it is healthy, then the next usable one, and never the one
 * that is cooling down.
 */

import type { FailureKind } from './failure.ts'

/**
 * How long an account is skipped after a rate-limit refusal.
 *
 * The upstream's own window is the authority here; a minute is the floor the
 * published reports use (30–60s), and it is short enough that a burst does not
 * take an account out of the pool for long.
 */
export const RATE_LIMIT_COOLDOWN_MS = 60 * 1000

/**
 * How long an account is skipped after its allowance is reported spent.
 *
 * The free allowance is a daily grant, so a minute would only send the next
 * request back into the same refusal. An hour is a deliberate underestimate of
 * the reset window: a successful request clears the cooldown at once, and
 * retrying an exhausted account once an hour costs one request, while treating
 * it as dead for the day would keep a recharged account idle.
 */
export const QUOTA_COOLDOWN_MS = 60 * 60 * 1000

/** Why a call was sent with the account it was sent with. */
export type RotationReason =
  /** The selected account was healthy, so nothing changed. */
  | 'active'
  /** The selected account was cooling down, so the next usable one was used. */
  | 'cooling-down'
  /** The selected account needs a new sign-in, so the next usable one was used. */
  | 'needs-login'
  /** There is no pool; the single account is used as before. */
  | 'single-account'
  /** Every account was unusable; the selected one is used so the caller sees why. */
  | 'all-unavailable'

/** One account as the choice sees it. */
export interface RotationAccount {
  /** `'default'` for the primary account, or the extra account's id. */
  id: string
  /** Whether the account holds a credential at all. */
  usable: boolean
  /** Whether the server refused its credential, so a new sign-in is needed. */
  needsLogin?: boolean
}

/** An account that is being skipped, and why. */
export interface RotationSkip {
  /** The account that was skipped. */
  id: string
  /** What kept it out of this request. */
  reason: 'cooling-down' | 'needs-login' | 'unusable'
}

/** The account a request is sent with. */
export interface RotationPick {
  /** The chosen account id. */
  accountId: string
  /** Why it was chosen. */
  reason: RotationReason
  /** The accounts that were passed over. */
  skipped: RotationSkip[]
}

/** A cooldown recorded against one account. */
export interface AccountCooldown {
  /** When the account may be used again, in milliseconds since the epoch. */
  untilMs: number
  /** What kind of refusal put it here. */
  kind: FailureKind
  /** When the refusal happened, in milliseconds since the epoch. */
  atMs: number
}

/**
 * How long a refusal keeps an account out of the pool.
 *
 * Only the two refusals that say something about the *account* get a cooldown.
 * A refused credential is not a wait: the remedy is a new sign-in, so the
 * account is marked as needing one instead. A bad parameter says nothing about
 * the account and must not take it out of rotation.
 *
 * @param kind - The classified refusal.
 * @returns Milliseconds to skip, or `undefined` when the account stays usable.
 */
export function cooldownForKind(kind: FailureKind): number | undefined {
  if (kind === 'rate-limited') return RATE_LIMIT_COOLDOWN_MS
  if (kind === 'quota') return QUOTA_COOLDOWN_MS
  return undefined
}

/**
 * Choose the account for one request.
 *
 * The order is the selected account first, then the rest in the order the pool
 * lists them, so the default policy is "priority": the account a person picked
 * keeps the traffic while it works, and the pool only steps in to cover it.
 *
 * @param input - The pool, the recorded cooldowns and the current time.
 * @returns The chosen account and the reason, plus what was skipped.
 */
export function pickAccount(input: {
  /** The account the person selected. */
  activeId: string
  /** Every account in the pool, primary included. */
  accounts: RotationAccount[]
  /** Cooldowns recorded per account id. */
  cooldowns: Record<string, AccountCooldown>
  /** The current time, in milliseconds since the epoch. */
  now: number
}): RotationPick {
  const { activeId, accounts, cooldowns, now } = input
  const skipped: RotationSkip[] = []
  const active = accounts.find(account => account.id === activeId)
  const ordered = active === undefined
    ? accounts
    : [active, ...accounts.filter(account => account.id !== activeId)]
  const usable: RotationAccount[] = []
  for (const account of ordered) {
    if (!account.usable) {
      skipped.push({ id: account.id, reason: 'unusable' })
      continue
    }
    if (account.needsLogin === true) {
      skipped.push({ id: account.id, reason: 'needs-login' })
      continue
    }
    const cooldown = cooldowns[account.id]
    if (cooldown !== undefined && cooldown.untilMs > now) {
      skipped.push({ id: account.id, reason: 'cooling-down' })
      continue
    }
    usable.push(account)
  }
  const first = usable[0]
  if (first === undefined) {
    // Nothing is usable, so there is no better answer than the account the
    // person selected: sending from it lets the caller see the refusal and
    // report it, rather than making the request vanish into a silent fallback.
    return { accountId: activeId, reason: 'all-unavailable', skipped }
  }
  if (accounts.length === 1) return { accountId: first.id, reason: 'single-account', skipped }
  const chosen = first
  if (chosen.id === activeId) return { accountId: activeId, reason: 'active', skipped }
  const activeSkip = skipped.find(entry => entry.id === activeId)
  return {
    accountId: chosen.id,
    reason: activeSkip?.reason === 'needs-login' ? 'needs-login' : 'cooling-down',
    skipped,
  }
}

/**
 * One account's remaining credits, as the daily choice reads it.
 */
export interface AccountBalance {
  /** The account id. */
  id: string
  /** The credits left, or `undefined` when the balance could not be read. */
  remaining: number | undefined
}

/**
 * Choose the account that has the most credits left.
 *
 * This is the daily choice, not the per-request one: `pickAccount` answers
 * "who takes this request", and this answers "which account should the pool
 * be sitting on today". The two live side by side — the account chosen here
 * keeps the traffic until something refuses it, and the refusal is what moves
 * the traffic again.
 *
 * A tie is broken at random. Two accounts holding the same number of credits
 * are equally good, and a fixed preference would send every single day to the
 * same one, which is the opposite of what a daily choice is for.
 *
 * An account whose balance could not be read is not a candidate: the
 * comparison would be made against a number nobody has, and the account that
 * happens to sit first in the pool would win by default.
 *
 * @param input - The accounts with their balances, the usable ones, and the tie-break.
 * @returns The chosen account id, or `undefined` when no account qualifies.
 */
export function pickRichestAccount(input: {
  /** Every account in the pool, with the balance when one was read. */
  accounts: readonly AccountBalance[]
  /** The accounts that may be used right now. */
  usableIds: readonly string[]
  /** The tie-break's randomness; the default is `Math.random`. */
  random?: () => number
}): string | undefined {
  const usable = new Set(input.usableIds)
  let best: { id: string; remaining: number; ties: string[] } | undefined
  for (const account of input.accounts) {
    if (!usable.has(account.id) || account.remaining === undefined) continue
    if (best === undefined) {
      best = { id: account.id, remaining: account.remaining, ties: [account.id] }
      continue
    }
    if (account.remaining > best.remaining) {
      best = { id: account.id, remaining: account.remaining, ties: [account.id] }
      continue
    }
    if (account.remaining < best.remaining) continue
    best = { ...best, ties: [...best.ties, account.id] }
  }
  if (best === undefined) return undefined
  if (best.ties.length === 1) return best.id
  const random = input.random ?? Math.random
  const index = Math.min(best.ties.length - 1, Math.max(0, Math.floor(random() * best.ties.length)))
  return best.ties[index]
}

/**
 * Read a failure's HTTP status and message out of whatever was thrown.
 *
 * The transport is the host's, so the error may be an `Error` carrying a
 * `status`, or one whose message already contains the status. The business
 * code (1008 for a spent allowance) is deliberately not read as a status: it
 * is another system's identifier, and the classifier works from the words.
 *
 * @param error - What the stream threw.
 * @param hint - A status the caller already knows, when it has one.
 * @returns The message and the HTTP status, when either is available.
 */
export function failureFromError(error: unknown, hint?: number): { message: string; status?: number } {
  const message = error instanceof Error ? error.message : String(error)
  if (hint !== undefined && hint >= 100 && hint <= 599) return { message, status: hint }
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>
    for (const key of ['status', 'statusCode', 'httpStatus']) {
      const value = record[key]
      if (typeof value === 'number' && value >= 100 && value <= 599) return { message, status: value }
    }
  }
  const match = /\b(4\d{2}|5\d{2})\b/.exec(message)
  if (match !== null) return { message, status: Number(match[1]) }
  return { message }
}
