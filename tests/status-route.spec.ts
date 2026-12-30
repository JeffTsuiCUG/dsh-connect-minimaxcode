import { describe, expect, it } from 'vitest'
import { statusDocument, isLoopback, MINIMAX_STATUS_PATH } from '../src/status-route.ts'

const MODELS = [{ id: 'MiniMax-M3.1-Flash', name: 'M3.1-Flash', contextWindow: 512000 }]

function base(overrides: Partial<Parameters<typeof statusDocument>[0]> = {}) {
  return {
    auth: { state: 'signed-in' as const, daysRemaining: 15, expiry: 'healthy' as const },
    region: 'cn',
    catalogSource: 'live' as const,
    models: MODELS,
    refreshing: false,
    ...overrides,
  }
}

describe('statusDocument', () => {
  it('names the route the card polls', () => {
    expect(MINIMAX_STATUS_PATH).toBe('/plugins/dsh-connect-minimaxcode/status')
  })

  it('reports remaining days when signed in', () => {
    const doc = statusDocument(base())
    expect(doc.state).toBe('signed-in')
    expect(doc.daysRemaining).toBe(15)
    expect(doc.expiry).toBe('healthy')
    expect(doc.hint).toBeUndefined()
  })

  it('surfaces the expiring state without changing the headline', () => {
    const doc = statusDocument(base({ auth: { state: 'signed-in', daysRemaining: 1, expiry: 'expiring' } }))
    expect(doc.state).toBe('signed-in')
    expect(doc.expiry).toBe('expiring')
  })

  it('gives a distinct remedy per signed-out reason', () => {
    const missing = statusDocument(base({ auth: { state: 'signed-out', reason: 'app-missing' } }))
    const signed = statusDocument(base({ auth: { state: 'signed-out', reason: 'not-signed-in' } }))
    expect(missing.hint).toContain('安装')
    expect(signed.hint).toContain('登录')
    expect(missing.hint).not.toBe(signed.hint)
  })

  it('always tells an expired user what to do', () => {
    const doc = statusDocument(base({ auth: { state: 'expired' } }))
    expect(doc.state).toBe('expired')
    expect(doc.expiry).toBe('expired')
    expect(doc.daysRemaining).toBe(0)
    expect(doc.hint).toContain('登录 MiniMax Code')
  })

  it('tells the three desktop-credential reasons apart', () => {
    // Each of these is a different thing the app's own state file says, so the
    // remedy differs: an expired grant is the app's to refresh, a store this
    // plugin cannot read needs a sign-in from the card, and a credential file
    // the app has moved on from needs the app to settle it.
    const expired = statusDocument(base({ auth: { state: 'expired', reason: 'desktop-token-expired' } }))
    const store = statusDocument(base({ auth: { state: 'signed-out', reason: 'store-not-file' } }))
    const inconsistent = statusDocument(base({ auth: { state: 'signed-out', reason: 'inconsistent' } }))
    expect(expired.hint).toContain('让它自行刷新')
    expect(store.hint).toContain('设备码')
    expect(inconsistent.hint).toContain('不一致')
    expect(new Set([expired.hint, store.hint, inconsistent.hint]).size).toBe(3)
    // The desktop grant's expiry is not the generic one: "sign in again" would
    // send the user the wrong way when opening the app once is all it takes.
    expect(expired.hint).not.toBe(statusDocument(base({ auth: { state: 'expired' } })).hint)
  })

  it('carries the reset cards through', () => {
    const doc = statusDocument(base({
      resetCards: {
        count: 2,
        cards: [
          { id: '711799', label: 'M4发布', sourceType: 'mcode_inner_privilege', expiresAtMs: 1_796_972_214_218 },
          { id: '786602', sourceType: 'mcode_signin', expiresAtMs: 1_797_004_800_000 },
        ],
      },
    }))
    expect(doc.resetCards?.count).toBe(2)
    expect(doc.resetCards?.cards[0]?.label).toBe('M4发布')
    expect(doc.resetCards?.cards[1]?.expiresAtMs).toBe(1_797_004_800_000)
  })

  it('leaves the reset cards out when there are none', () => {
    expect(statusDocument(base()).resetCards).toBeUndefined()
  })

  it('reports a catalog failure while still listing models', () => {
    const doc = statusDocument(base({ catalogSource: 'fallback', catalogError: 'HTTP 503' }))
    expect(doc.catalogError).toBe('HTTP 503')
    expect(doc.models).toHaveLength(1)
  })

  it('carries the rate-limit windows when they were read', () => {
    const doc = statusDocument(base({
      rateLimit: {
        state: 'ok',
        interval: { usedPercent: 19, startAtMs: 1, resetAtMs: 2 },
        weekly: { usedPercent: 29, startAtMs: 3, resetAtMs: 4 },
        updatedAtMs: 5,
      },
    }))
    expect(doc.rateLimit?.state).toBe('ok')
    expect(doc.rateLimit?.interval?.usedPercent).toBe(19)
    expect(doc.rateLimit?.weekly?.usedPercent).toBe(29)
  })

  it('carries the account usage profile through', () => {
    const profile = {
      state: 'ok' as const,
      totalDays: 90,
      activeDays: 30,
      consecutiveDays: 4,
      totalTokenConsumed: '826.14M',
      rankingPercent: 10.296932108741714,
      mostActiveDay: { date: '2026-10-19', tokenCount: '234.25M' },
    }
    const doc = statusDocument(base({ usageProfile: profile }))
    expect(doc.usageProfile).toEqual(profile)
  })

  it('leaves the usage profile out when there is none', () => {
    const doc = statusDocument(base())
    expect(doc.usageProfile).toBeUndefined()
  })

  it('never carries a token', () => {
    const doc = JSON.stringify(statusDocument(base()))
    expect(doc).not.toMatch(/eyJ/)
    expect(doc).not.toContain('Bearer')
  })
})

describe('isLoopback', () => {
  it('accepts loopback hosts with and without ports', () => {
    expect(isLoopback('127.0.0.1:19387')).toBe(true)
    expect(isLoopback('localhost')).toBe(true)
    expect(isLoopback('[::1]:8080')).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isLoopback('example.com')).toBe(false)
    expect(isLoopback('192.168.1.5')).toBe(false)
    expect(isLoopback(undefined)).toBe(false)
  })
})
describe('the check-in and sign-in sections', () => {
  it('carries the cycle and the sign-in state', () => {
    const document = statusDocument({
      auth: { state: 'signed-in', daysRemaining: 10, expiry: 'healthy' },
      region: 'cn',
      catalogSource: 'live',
      models: [],
      refreshing: false,
      signin: {
        state: 'ok',
        today: { dayNo: 7, points: 1000, status: 2, claimable: true, claimed: false },
        days: [{ dayNo: 7, points: 1000, status: 2, isToday: true }],
        cyclePoints: 4000,
        autoCheckin: true,
      },
      login: { state: 'signed-in', source: 'plugin' },
    })
    expect(document.signin?.today?.claimable).toBe(true)
    expect(document.signin?.cyclePoints).toBe(4000)
    expect(document.signin?.autoCheckin).toBe(true)
    expect(document.login?.source).toBe('plugin')
  })

  it('never carries a token', () => {
    const document = statusDocument({
      auth: { state: 'signed-in', daysRemaining: 10, expiry: 'healthy' },
      region: 'cn',
      catalogSource: 'live',
      models: [],
      refreshing: false,
      login: { state: 'pending', userCode: 'XW6G-QEGA', verificationUri: 'https://account.minimax.cn/oauth-authorize' },
    })
    // The device code is shown to the person; the token never is.
    expect(document.login?.userCode).toBe('XW6G-QEGA')
    expect(JSON.stringify(document)).not.toContain('mmoat_')
    expect(JSON.stringify(document)).not.toContain('accessToken')
  })
})

describe('the sidebar console choice', () => {
  it('is carried only when the server reports a boolean', () => {
    expect(statusDocument(base()).showPanel).toBeUndefined()
    expect(statusDocument(base({ showPanel: true })).showPanel).toBe(true)
    expect(statusDocument(base({ showPanel: false })).showPanel).toBe(false)
  })
})
