import { describe, expect, it } from 'vitest'
import {
  QUOTA_COOLDOWN_MS,
  RATE_LIMIT_COOLDOWN_MS,
  cooldownForKind,
  failureFromError,
  pickAccount,
  pickRichestAccount,
  type AccountCooldown,
} from '../src/rotation.ts'

const now = 1_800_000_000_000

const resting = (untilMs: number, kind: 'rate-limited' | 'quota' = 'rate-limited'): AccountCooldown =>
  ({ untilMs, kind, atMs: now })

describe('the account a request is sent with', () => {
  it('keeps the selected account while it is healthy', () => {
    const pick = pickAccount({
      activeId: 'default',
      accounts: [
        { id: 'default', usable: true },
        { id: 'acct_a', usable: true },
      ],
      cooldowns: {},
      now,
    })
    expect(pick).toEqual({ accountId: 'default', reason: 'active', skipped: [] })
  })

  it('steps to the next usable account while the selected one cools down', () => {
    const pick = pickAccount({
      activeId: 'default',
      accounts: [
        { id: 'default', usable: true },
        { id: 'acct_a', usable: true },
        { id: 'acct_b', usable: true },
      ],
      cooldowns: { default: resting(now + 30_000) },
      now,
    })
    expect(pick.accountId).toBe('acct_a')
    expect(pick.reason).toBe('cooling-down')
    expect(pick.skipped).toEqual([{ id: 'default', reason: 'cooling-down' }])
  })

  it('treats a cooldown that has elapsed as usable again', () => {
    const pick = pickAccount({
      activeId: 'default',
      accounts: [{ id: 'default', usable: true }, { id: 'acct_a', usable: true }],
      cooldowns: { default: resting(now - 1) },
      now,
    })
    expect(pick.accountId).toBe('default')
    expect(pick.reason).toBe('active')
  })

  it('skips an account that needs a new sign-in', () => {
    const pick = pickAccount({
      activeId: 'acct_a',
      accounts: [
        { id: 'acct_a', usable: true, needsLogin: true },
        { id: 'default', usable: true },
      ],
      cooldowns: {},
      now,
    })
    expect(pick.accountId).toBe('default')
    expect(pick.reason).toBe('needs-login')
  })

  it('falls back to the selected account when nothing is usable', () => {
    const pick = pickAccount({
      activeId: 'acct_a',
      accounts: [
        { id: 'default', usable: true },
        { id: 'acct_a', usable: true },
      ],
      cooldowns: {
        default: resting(now + 60_000),
        acct_a: resting(now + 60_000, 'quota'),
      },
      now,
    })
    // No better answer exists: sending from the selected account is what lets
    // the caller see the refusal instead of the request disappearing.
    expect(pick.accountId).toBe('acct_a')
    expect(pick.reason).toBe('all-unavailable')
    expect(pick.skipped.map(entry => entry.id).sort()).toEqual(['acct_a', 'default'])
  })

  it('leaves a single-account installation exactly as it was', () => {
    const pick = pickAccount({
      activeId: 'default',
      accounts: [{ id: 'default', usable: true }],
      cooldowns: {},
      now,
    })
    expect(pick).toEqual({ accountId: 'default', reason: 'single-account', skipped: [] })
  })
})

describe('what a refusal does to an account', () => {
  it('cools a throttled account down and keeps a spent allowance out longer', () => {
    expect(cooldownForKind('rate-limited')).toBe(RATE_LIMIT_COOLDOWN_MS)
    expect(cooldownForKind('quota')).toBe(QUOTA_COOLDOWN_MS)
    expect(QUOTA_COOLDOWN_MS).toBeGreaterThan(RATE_LIMIT_COOLDOWN_MS)
  })

  it('does not cool an account down for a failure that says nothing about it', () => {
    // A bad parameter is the request's fault; taking the account out of the
    // pool for it would strand healthy accounts. A refused credential is a
    // sign-in problem, handled by marking the account rather than by waiting.
    expect(cooldownForKind('parameters')).toBeUndefined()
    expect(cooldownForKind('credentials')).toBeUndefined()
    expect(cooldownForKind('upstream')).toBeUndefined()
    expect(cooldownForKind('local')).toBeUndefined()
  })
})

describe('the account with the most credits left', () => {
  it('takes the account that has the most', () => {
    const chosen = pickRichestAccount({
      accounts: [
        { id: 'default', remaining: 100 },
        { id: 'acct_rich', remaining: 900 },
        { id: 'acct_mid', remaining: 400 },
      ],
      usableIds: ['default', 'acct_rich', 'acct_mid'],
    })
    expect(chosen).toBe('acct_rich')
  })

  it('breaks a tie at random', () => {
    const accounts = [
      { id: 'default', remaining: 500 },
      { id: 'acct_other', remaining: 500 },
    ]
    const usableIds = ['default', 'acct_other']
    // Two accounts with the same number of credits are equally good, and a
    // fixed preference would send every single day to the same one.
    expect(pickRichestAccount({ accounts, usableIds, random: () => 0 })).toBe('default')
    expect(pickRichestAccount({ accounts, usableIds, random: () => 0.99 })).toBe('acct_other')
  })

  it('does not take an account whose balance could not be read', () => {
    const chosen = pickRichestAccount({
      accounts: [
        { id: 'default', remaining: 100 },
        { id: 'acct_unknown', remaining: undefined },
      ],
      usableIds: ['default', 'acct_unknown'],
    })
    expect(chosen).toBe('default')
  })

  it('does not take an account that may not be used right now', () => {
    const chosen = pickRichestAccount({
      accounts: [
        { id: 'default', remaining: 100 },
        { id: 'acct_rich', remaining: 900 },
      ],
 usableIds: ['default'],
    })
    expect(chosen).toBe('default')
  })

  it('has no answer when no account qualifies', () => {
    expect(pickRichestAccount({
      accounts: [{ id: 'acct_unknown', remaining: undefined }],
      usableIds: ['acct_unknown'],
    })).toBeUndefined()
  })
})

describe('reading a failure out of a thrown error', () => {
  it('reads the status the transport attached', () => {
    const error = Object.assign(new Error('rate limit exceeded'), { status: 429 })
    expect(failureFromError(error)).toEqual({ message: 'rate limit exceeded', status: 429 })
  })

  it('reads the status the message carries', () => {
    expect(failureFromError(new Error('HTTP 402: insufficient_balance')))
      .toEqual({ message: 'HTTP 402: insufficient_balance', status: 402 })
  })

  it('prefers a status the caller already knows', () => {
    expect(failureFromError(new Error('boom'), 401)).toEqual({ message: 'boom', status: 401 })
  })

  it('reports no status rather than guessing one', () => {
    expect(failureFromError(new Error('socket hang up'))).toEqual({ message: 'socket hang up' })
  })
})
