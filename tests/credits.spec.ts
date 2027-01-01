/**
 * Reading the account's credits.
 *
 * The upstream answers with three numbers in one object, and the two flat
 * balance fields beside it are a legacy view that reads zero on an account
 * that has migrated to the credit pool. These tests pin which field is the
 * balance, and how a missing split is handled.
 */

import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MinimaxCredits,
  ensureOAuthCredential,
  expiresInMs,
  fetchCreditLots,
  grantAppeared,
  grantAppearedSince,
  parseActivityNotice,
  parseCreditLots,
  parseCreditSummary,
  parseModelAccess,
  parseOAuthDocument,
  parsePlanSummary,
  parseResetCards,
  fetchResetCards,
  readDesktopAuthState,
  readOAuthCredential,
  snapshotCreditLots,
  summarizeExpiry,
  type OAuthCredential,
} from '../src/credits.ts'

/** A document shaped like the app's credential file. */
function credentialDocument(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: 1,
    records: {
      'com.minimax.mcode.oauth.prod.cn key': {
        schemaVersion: 1,
        accessToken: 'mmoat_example',
        refreshToken: 'mmort_example',
        tokenType: 'Bearer',
        clientId: 'mcode-public',
        scopes: ['agent.default'],
        audience: 'agent-backend',
        expiresAtMs: 1_800_000_000_000,
        generation: 154,
        ...overrides,
      },
    },
  })
}

const CREDENTIAL: OAuthCredential = {
  token: 'mmoat_example',
  refreshToken: 'mmort_example',
  expiresAtMs: 1_800_000_000_000,
  clientId: 'mcode-public',
  scopes: ['agent.default'],
  audience: 'agent-backend',
  generation: 154,
}

describe('parseOAuthDocument', () => {
  it('reads the credential the account endpoints accept', () => {
    const state = parseOAuthDocument(credentialDocument(), 1_700_000_000_000)
    expect(state.state).toBe('signed-in')
    if (state.state !== 'signed-in') return
    expect(state.credential.token).toBe('mmoat_example')
    expect(state.credential.refreshToken).toBe('mmort_example')
    expect(state.credential.clientId).toBe('mcode-public')
    expect(state.credential.audience).toBe('agent-backend')
    expect(state.credential.generation).toBe(154)
  })

  it('reports an expired credential without losing the refresh token', () => {
    const state = parseOAuthDocument(credentialDocument(), 1_900_000_000_000)
    expect(state.state).toBe('expired')
    if (state.state !== 'expired') return
    expect(state.credential.refreshToken).toBe('mmort_example')
  })

  it('reports a missing sign-in rather than throwing', () => {
    expect(parseOAuthDocument(JSON.stringify({ schemaVersion: 1, records: {} })).state).toBe('signed-out')
    expect(parseOAuthDocument('not json').state).toBe('signed-out')
  })
})

describe('token lifetime', () => {
  it('counts the remaining lifetime', () => {
    expect(expiresInMs(CREDENTIAL, 1_800_000_000_000 - 5000)).toBe(5000)
  })
})

describe('which record of a credential document is read', () => {
  /** A document with two records: an older sign-in beside a newer one. */
  const twoRecords = JSON.stringify({
    schemaVersion: 1,
    records: {
      'older key': {
        accessToken: 'mmoat_older',
        clientId: 'mcode-public',
        expiresAtMs: 1_800_000_000_000,
        generation: 153,
      },
      'newer key': {
        accessToken: 'mmoat_newer',
        clientId: 'mcode-public',
        expiresAtMs: 1_800_000_000_000,
        generation: 154,
      },
    },
  })

  it('prefers the record the app currently considers current', () => {
    // Reading the first record by position is how a working machine ends up
    // reporting someone else's token once a file holds more than one sign-in.
    const state = parseOAuthDocument(twoRecords, 1_700_000_000_000, { generation: 154 })
    expect(state.state === 'signed-in' && state.credential.token).toBe('mmoat_newer')
    const older = parseOAuthDocument(twoRecords, 1_700_000_000_000, { generation: 153 })
    expect(older.state === 'signed-in' && older.credential.token).toBe('mmoat_older')
  })

  it('prefers the record issued to this plugin’s client', () => {
    const state = parseOAuthDocument(JSON.stringify({
      schemaVersion: 1,
      records: {
        'other client': { accessToken: 'mmoat_other', clientId: 'someone-else', expiresAtMs: 1_800_000_000_000 },
        'ours': { accessToken: 'mmoat_ours', clientId: 'mcode-public', expiresAtMs: 1_800_000_000_000 },
      },
    }), 1_700_000_000_000)
    expect(state.state === 'signed-in' && state.credential.token).toBe('mmoat_ours')
  })

  it('still reads a document with one record, with nothing to choose between', () => {
    const state = parseOAuthDocument(credentialDocument(), 1_700_000_000_000)
    expect(state.state === 'signed-in' && state.credential.token).toBe('mmoat_example')
  })

  it('reports a document whose records carry no token', () => {
    const state = parseOAuthDocument(JSON.stringify({
      schemaVersion: 1,
      records: { key: { accessToken: '', clientId: 'mcode-public' } },
    }))
    expect(state).toEqual({ state: 'signed-out', reason: 'not-signed-in' })
  })
})

describe('parseCreditSummary', () => {
  it('reads the credit summary the desktop app shows', () => {
    const summary = parseCreditSummary({
      op_credit_summary: {
        total_remaining_amount: '11459.454',
        purchased_remaining_amount: '0',
        free_remaining_amount: '11459.454',
      },
    })
    expect(summary).toEqual({ total: 11459.454, purchased: 0, free: 11459.454 })
  })

  it('treats a missing split as an all-free balance', () => {
    const summary = parseCreditSummary({ op_credit_summary: { total_remaining_amount: '12.5' } })
    expect(summary).toEqual({ total: 12.5, purchased: 0, free: 12.5 })
  })

  it('falls back to the flat balance only when there is no summary', () => {
    const summary = parseCreditSummary({ opcredit_balance: 7, total_remains_credit: 7 })
    expect(summary).toEqual({ total: 7, purchased: 0, free: 7 })
  })

  it('reports nothing when the account carries no balance', () => {
    expect(parseCreditSummary({ plan_type: 1 })).toBeUndefined()
    expect(parseCreditSummary(null)).toBeUndefined()
  })
})

describe('credit lots and expiry', () => {
  const DAY = 86_400_000
  const NOW = Date.parse('2026-10-19T12:00:00Z')

  /** A ledger shaped like the upstream's. */
  const ledger = {
    total_count: 3,
    details: [
      {
        granted_amount: '400.00',
        remaining_amount: '0.00',
        consumed_amount: '400.00',
        granted_at_ms: NOW - 29 * DAY,
        expire_at_ms: NOW - DAY,
        credit_type: 2,
      },
      {
        granted_amount: '1000.00',
        remaining_amount: '58.09',
        consumed_amount: '941.91',
        granted_at_ms: NOW - 20 * DAY,
        expire_at_ms: NOW + 9 * DAY,
        credit_type: 2,
      },
      {
        granted_amount: '2000.00',
        remaining_amount: '2000.00',
        consumed_amount: '0.00',
        granted_at_ms: NOW - 2 * DAY,
        expire_at_ms: NOW + 27 * DAY,
        credit_type: 2,
      },
    ],
  }

  it('reads the lots, soonest expiry first', () => {
    const lots = parseCreditLots(ledger)
    expect(lots).toHaveLength(3)
    expect(lots[0]?.remaining).toBe(0)
    expect(lots[1]?.remaining).toBe(58.09)
    expect(lots[1]?.expireAtMs).toBe(NOW + 9 * DAY)
    expect(lots[2]?.remaining).toBe(2000)
  })

  it('ignores a lot without an expiry date', () => {
    const lots = parseCreditLots({ details: [{ granted_amount: '10', remaining_amount: '10' }] })
    expect(lots).toEqual([])
  })

  it('counts only the credits that are actually at risk', () => {
    const summary = summarizeExpiry(parseCreditLots(ledger), NOW)
    // The lot that expired yesterday is used up, and the 27-day lot is not
    // within the week: only the 58.09 due in nine days counts as near.
    expect(summary.expiring).toBe(0)
    expect(summary.expiringLots).toBe(0)
    expect(summary.expiringSoon).toBe(2058.09)
    expect(summary.nextExpiryAtMs).toBe(NOW + 9 * DAY)
    expect(summary.totalRemaining).toBe(2058.09)
  })

  it('counts a lot that expires inside the week', () => {
    const soon = {
      details: [{
        granted_amount: '400.00',
        remaining_amount: '400.00',
        consumed_amount: '0.00',
        granted_at_ms: NOW - 25 * DAY,
        expire_at_ms: NOW + 3 * DAY,
        credit_type: 2,
      }],
    }
    const summary = summarizeExpiry(parseCreditLots(soon), NOW)
    expect(summary.expiring).toBe(400)
    expect(summary.expiringLots).toBe(1)
    expect(summary.upcoming[0]).toEqual({ amount: 400, expireAtMs: NOW + 3 * DAY })
  })

  it('pages the ledger with the parameter the upstream reads', async () => {
    const asked: string[] = []
    const fetchImpl = (async (url: string) => {
      asked.push(String(url))
      return {
        ok: true,
        json: async () => ({ total_count: 1, details: [{
          granted_amount: '10.00',
          remaining_amount: '10.00',
          consumed_amount: '0.00',
          granted_at_ms: NOW,
          expire_at_ms: NOW + DAY,
          credit_type: 2,
        }] }),
      }
    }) as unknown as typeof fetch
    await fetchCreditLots(CREDENTIAL, 'cn', fetchImpl)
    expect(asked).toHaveLength(1)
    // `page` is accepted and then ignored upstream, so asking for it would
    // return the same rows for every page.
    expect(asked[0]).toContain('page_number=1')
    expect(asked[0]).toContain('page_size=100')
    expect(asked[0]).not.toMatch(/[?&]page=/)
  })
})

describe('the grant a claim promised', () => {
  const DAY = 86_400_000
  const NOW = Date.parse('2026-10-19T12:00:00Z')

  const lot = (grantedAtMs: number, granted: number) => ({
    granted,
    remaining: granted,
    consumed: 0,
    grantedAtMs,
    expireAtMs: grantedAtMs + DAY,
  })

  it('finds the grant of this day and not the one of yesterday', () => {
    const lots = [lot(NOW - DAY, 400), lot(NOW, 400)]
    expect(grantAppeared(lots, NOW - 60_000, NOW + 60_000, 400)).toBe(true)
    // A window that opens after the grant does not see it: yesterday's grant
    // is not today's.
    expect(grantAppeared(lots, NOW + 60_000, NOW + 120_000, 400)).toBe(false)
  })

  it('counts a day that was granted in more than one lot', () => {
    const lots = [lot(NOW, 250), lot(NOW + 1000, 150)]
    expect(grantAppeared(lots, NOW - 60_000, NOW + 60_000, 400)).toBe(true)
    expect(grantAppeared(lots, NOW - 60_000, NOW + 60_000, 1000)).toBe(false)
  })

  it('wants a grant of its own even when the claim says no points', () => {
    expect(grantAppeared([lot(NOW, 400)], NOW - 60_000, NOW + 60_000, 0)).toBe(true)
    expect(grantAppeared([], NOW - 60_000, NOW + 60_000, 0)).toBe(false)
  })
})

describe('the grant a claim added to the ledger', () => {
  const DAY = 86_400_000
  const NOW = Date.parse('2026-10-19T12:00:00Z')

  const lot = (grantedAtMs: number, granted: number) => ({
    granted,
    remaining: granted,
    consumed: 0,
    grantedAtMs,
    expireAtMs: grantedAtMs + DAY,
  })

  it('counts the lot that appeared after the claim', () => {
    const before = snapshotCreditLots([lot(NOW - 30 * 60_000, 400)])
    const after = [lot(NOW - 30 * 60_000, 400), lot(NOW, 400)]
    expect(grantAppearedSince(after, before, NOW - 60_000, NOW + 60_000, 400)).toBe(true)
  })

  it('does not count a grant that was already in the ledger', () => {
    // The grant another source made — a gift, a plan bonus, the desktop
    // app's own check-in — is not this claim's grant, and letting it stand
    // in for one is how a check-in is reported as a success that never
    // happened (issue #17).
    const before = snapshotCreditLots([lot(NOW - 30 * 60_000, 400)])
    expect(grantAppearedSince([lot(NOW - 30 * 60_000, 400)], before, NOW - 60_000, NOW + 60_000, 400)).toBe(false)
  })

  it('counts a lot that grew by what it grew by', () => {
    const before = snapshotCreditLots([lot(NOW - 60_000, 400)])
    const after = [lot(NOW - 60_000, 800)]
    expect(grantAppearedSince(after, before, NOW - 60_000, NOW + 60_000, 400)).toBe(true)
    expect(grantAppearedSince(after, before, NOW - 60_000, NOW + 60_000, 800)).toBe(false)
  })

  it('counts a new lot when the pre-claim ledger was known to be empty', () => {
    const before = snapshotCreditLots([])
    expect(grantAppearedSince([lot(NOW, 400)], before, NOW - 60_000, NOW + 60_000, 400)).toBe(true)
    expect(grantAppearedSince([], before, NOW - 60_000, NOW + 60_000, 400)).toBe(false)
  })

  it('ignores a lot that sits outside the window', () => {
    const before = snapshotCreditLots([])
    expect(grantAppearedSince([lot(NOW + DAY, 400)], before, NOW - 60_000, NOW + 60_000, 400)).toBe(false)
  })
})

describe('MinimaxCredits', () => {
  const membership = (total: string) => JSON.stringify({
    op_credit_summary: {
      total_remaining_amount: total,
      purchased_remaining_amount: '0',
      free_remaining_amount: total,
    },
  })

  it('reports the movement between two reads', async () => {
    const credits = new MinimaxCredits()
    const fetchImpl = (async () => new Response(membership('100')) as unknown as Response) as unknown as typeof fetch
    await credits.refresh(CREDENTIAL, 'cn', fetchImpl, 1000)
    expect(credits.snapshot?.summary.total).toBe(100)
    // The first read has nothing to compare against, so it claims no movement.
    expect(credits.snapshot?.consumed).toBe(0)

    const lower = (async () => new Response(membership('92.5')) as unknown as Response) as unknown as typeof fetch
    await credits.refresh(CREDENTIAL, 'cn', lower, 2000)
    expect(credits.snapshot?.summary.total).toBe(92.5)
    expect(credits.snapshot?.consumed).toBe(7.5)
  })

  it('keeps the last balance when a read fails', async () => {
    const credits = new MinimaxCredits()
    const ok = (async () => new Response(membership('100')) as unknown as Response) as unknown as typeof fetch
    await credits.refresh(CREDENTIAL, 'cn', ok, 1000)
    const broken = (async () => { throw new Error('HTTP 401') }) as unknown as typeof fetch
    await credits.refresh(CREDENTIAL, 'cn', broken, 2000)
    expect(credits.snapshot?.summary.total).toBe(100)
    expect(credits.error).toContain('401')
  })
})

/**
 * The membership answer as the upstream published it on 2026-12-03.
 *
 * The same document that carries the balance now also carries the plan's
 * details, a per-model access state, and the activity the account can take
 * part in.
 */
const MEMBERSHIP_2026_12_03 = {
  base_resp: { status_code: 0, status_msg: 'success' },
  plan_type: 3,
  plan_name: '',
  next_plan_name: '',
  will_renewal: false,
  expires_at: 1797004800000,
  total_remains_credit: 0,
  pending_credit: 0,
  purchase_source: 0,
  can_upgrade: false,
  is_pro_builder: false,
  daily_login_gift_credit_remaining: 0,
  is_migrated_to_op: true,
  op_group_id: '2086044123063652945',
  has_token_plan: true,
  token_plan_tier: 'Go',
  token_plan_expires_at: 1797004800000,
  opcredit_balance: 0,
  tp_remains: 14291634493.7,
  token_plan_combo_id: '320001',
  upgrade_action: 'Month',
  op_credit_summary: {
    total_remaining_amount: '3200.227',
    purchased_remaining_amount: '0',
    free_remaining_amount: '3200.227',
  },
  subscription_type: 'mplan',
  model_display: {
    'minimax/MiniMax-M3': { access_state: 'available' },
    'minimax/MiniMax-M3.1-Flash': { access_state: 'available' },
    'minimax/MiniMax-M4': {
      access_state: 'available',
      mobile_upgrade_subtitle: '订阅或购买积分后可用',
    },
  },
  managed_model_group_display: {
    activity_subtitle: '闲时 0.5× 消耗',
    tooltip: '限时活动：每日 23:00 至次日 09:00，语言模型额度消耗减半。',
  },
}

describe('the account fields the upstream added on 2026-12-03', () => {
  it('reads the per-model access states', () => {
    const access = parseModelAccess(MEMBERSHIP_2026_12_03)
    expect(access).toHaveLength(3)
    expect(access.find(entry => entry.modelId === 'MiniMax-M4')).toEqual({
      modelId: 'MiniMax-M4',
      accessState: 'available',
      subtitle: '订阅或购买积分后可用',
    })
    expect(access.find(entry => entry.modelId === 'MiniMax-M3')!.subtitle).toBeUndefined()
  })

  it('carries the upstream’s own access state through unchanged', () => {
    // The plugin does not invent a vocabulary for the state: upstream may add
    // another one at any time.
    const access = parseModelAccess({
      model_display: { 'minimax/MiniMax-M4': { access_state: 'needs_plan' } },
    })
    expect(access[0]!.accessState).toBe('needs_plan')
  })

  it('reads the activity notice', () => {
    expect(parseActivityNotice(MEMBERSHIP_2026_12_03)).toEqual({
      subtitle: '闲时 0.5× 消耗',
      tooltip: '限时活动：每日 23:00 至次日 09:00，语言模型额度消耗减半。',
    })
  })

  it('reports no activity when upstream publishes none', () => {
    expect(parseActivityNotice({})).toBeUndefined()
    expect(parseActivityNotice({ managed_model_group_display: {} })).toBeUndefined()
    expect(parseActivityNotice({ managed_model_group_display: { tooltip: 'x' } })).toBeUndefined()
  })

  it('reads the plan details upstream now publishes', () => {
    const plan = parsePlanSummary(MEMBERSHIP_2026_12_03)!
    expect(plan.tier).toBe('Go')
    expect(plan.active).toBe(true)
    expect(plan.planType).toBe(3)
    expect(plan.willRenewal).toBe(false)
    expect(plan.canUpgrade).toBe(false)
    expect(plan.upgradeAction).toBe('Month')
    expect(plan.isProBuilder).toBe(false)
    expect(plan.migratedToOp).toBe(true)
    expect(plan.opGroupId).toBe('2086044123063652945')
    expect(plan.comboId).toBe('320001')
    expect(plan.pendingCredit).toBe(0)
    expect(plan.dailyGiftCredit).toBe(0)
  })

  it('leaves the plan details out when upstream publishes none', () => {
    const plan = parsePlanSummary({ has_token_plan: true, token_plan_tier: 'Go' })!
    expect(plan.planType).toBeUndefined()
    expect(plan.willRenewal).toBeUndefined()
    expect(plan.comboId).toBeUndefined()
  })

  it('collects the access states and the notice while it reads the balance', async () => {
    // They come from the same answer, so the account is not asked twice.
    const credits = new MinimaxCredits()
    const fetchImpl = (async () => new Response(JSON.stringify(MEMBERSHIP_2026_12_03)) as unknown as Response) as unknown as typeof fetch
    await credits.refresh(CREDENTIAL, 'cn', fetchImpl, 1000)
    expect(credits.snapshot?.summary.total).toBe(3200.227)
    expect(credits.modelAccess).toHaveLength(3)
    expect(credits.activity?.subtitle).toBe('闲时 0.5× 消耗')
    expect(credits.plan?.tier).toBe('Go')
  })
})

describe('the desktop app credential is read, never renewed', () => {
  /** A data directory holding the app's credential file, and its state file. */
  async function useAppStore(options: {
    credential?: Record<string, unknown>
    state?: Record<string, unknown>
  } = {}): Promise<{ env: NodeJS.ProcessEnv; credentialPath: string }> {
    const dir = await mkdtemp(join(tmpdir(), 'mmx-credits-'))
    const namespace = join(dir, 'auth', 'prod', 'cn', 'mcode-public')
    await mkdir(namespace, { recursive: true })
    const credentialPath = join(namespace, 'auth.json')
    await writeFile(credentialPath, JSON.stringify({
      schemaVersion: 1,
      records: {
        key: {
          schemaVersion: 1,
          accessToken: 'mmoat_example',
          refreshToken: 'mmort_example',
          clientId: 'mcode-public',
          scopes: ['agent.default'],
          audience: 'agent-backend',
          expiresAtMs: 1_800_000_000_000,
          generation: 584,
          ...options.credential,
        },
      },
    }), 'utf8')
    if (options.state !== undefined) {
      await writeFile(
        join(namespace, 'auth-state.json'),
        JSON.stringify({ schemaVersion: 2, ...options.state }),
        'utf8',
      )
    }
    return { env: { MINIMAX_DATA_DIR: dir }, credentialPath }
  }

  it('reports a missing app rather than throwing', async () => {
    const state = await readOAuthCredential('cn', { MINIMAX_DATA_DIR: 'D:/does-not-exist' })
    expect(state.state).toBe('signed-out')
  })

  it('leaves a signed-out account alone', async () => {
    const state = await ensureOAuthCredential('cn', { MINIMAX_DATA_DIR: 'D:/does-not-exist' })
    expect(state.state).toBe('signed-out')
  })

  it('serves a credential the app and its state file agree on', async () => {
    const { env } = await useAppStore({ state: { status: 'authenticated', storeKind: 'file', generation: 584 } })
    const state = await ensureOAuthCredential('cn', env, 1_700_000_000_000)
    expect(state.state).toBe('signed-in')
  })

  it('leaves the app’s own files byte-identical, whatever it reads', async () => {
    // Nothing here writes: the app validates its credential against its own
    // state file, so a pair written from outside would leave the app reporting
    // an error and asking for a fresh sign-in.
    const { env, credentialPath } = await useAppStore({
      state: { status: 'authenticated', storeKind: 'file', generation: 584 },
    })
    const before = await readFile(credentialPath, 'utf8')
    await ensureOAuthCredential('cn', env, 1_900_000_000_000)
    expect(await readFile(credentialPath, 'utf8')).toBe(before)
  })

  it('reports an expired grant rather than renewing it', async () => {
    const { env } = await useAppStore({ state: { status: 'authenticated', storeKind: 'file', generation: 584 } })
    const state = await ensureOAuthCredential('cn', env, 1_900_000_000_000)
    expect(state.state).toBe('expired')
  })

  it('reports a credential the app keeps somewhere this plugin cannot read', async () => {
    const { env } = await useAppStore({ state: { status: 'authenticated', storeKind: 'keychain', generation: 584 } })
    expect(await ensureOAuthCredential('cn', env, 1_700_000_000_000))
      .toEqual({ state: 'signed-out', reason: 'store-not-file' })
  })

  it('reports a credential file the app has moved on from', async () => {
    // The app trusts a credential only when both files name the same sign-in;
    // sending the older one is sending a token the app itself rejects.
    const { env } = await useAppStore({ state: { status: 'authenticated', storeKind: 'file', generation: 585 } })
    expect(await ensureOAuthCredential('cn', env, 1_700_000_000_000))
      .toEqual({ state: 'signed-out', reason: 'inconsistent' })
  })

  it('treats a credential the app is replacing as expired', async () => {
    const { env } = await useAppStore({ state: { status: 'refreshing', storeKind: 'file', generation: 584 } })
    const state = await ensureOAuthCredential('cn', env, 1_700_000_000_000)
    expect(state.state).toBe('expired')
  })

  it('reports no sign-in when the app says there is none', async () => {
    const { env } = await useAppStore({ state: { status: 'anonymous', storeKind: 'file', generation: 584 } })
    expect(await ensureOAuthCredential('cn', env, 1_700_000_000_000))
      .toEqual({ state: 'signed-out', reason: 'not-signed-in' })
  })

  it('falls back to the credential file when the app keeps no state file', async () => {
    // An install older than 3.1.23 has none, and its absence is not a problem:
    // the credential file alone is then the whole answer.
    const { env } = await useAppStore()
    expect(await readDesktopAuthState('cn', env)).toBeUndefined()
    const state = await ensureOAuthCredential('cn', env, 1_700_000_000_000)
    expect(state.state).toBe('signed-in')
  })
})

describe('the reset cards the account holds', () => {
  const DAY = 86_400_000
  const NOW = Date.parse('2026-12-05T12:00:00Z')

  /**
   * The list answer as the upstream published it on 2026-12-05.
   *
   * One of the cards carries the upstream's own label — "M4发布" — which says
   * why it was issued; the others are sign-in and privilege cards.
   */
  const CARD_LIST = {
    cards: [
      {
        card_id: '589247',
        source_type: 'm4onlinetest1111',
        expire_time: 1_796_921_400_000,
        create_time: 1_796_316_783_673,
        out_biz_no: 'm4onlinetest1111_2086044123063652945_202612',
      },
      {
        card_id: '711799',
        source_type: 'mcode_inner_privilege',
        expire_time: 1_796_972_214_218,
        create_time: 1_796_371_981_458,
        extra: 'M4发布',
        out_biz_no: 'b010fbdc-c605-4c5c-95ac-46c5705a55c6:group:2086044123063652945:1',
      },
    ],
    total: 2,
  }

  it('reads the cards with their deadlines and the upstream label', () => {
    const cards = parseResetCards(CARD_LIST)
    expect(cards).toHaveLength(2)
    expect(cards[0]).toEqual({
      id: '589247',
      sourceType: 'm4onlinetest1111',
      expiresAtMs: 1_796_921_400_000,
      createdAtMs: 1_796_316_783_673,
      // The pair the spend call needs is kept beside the id the list shows.
      outBizNo: 'm4onlinetest1111_2086044123063652945_202612',
    })

    // The label is the upstream's own words and says why the card was issued.
    expect(cards[1]?.label).toBe('M4发布')
  })

  it('takes the upstream sentence out of a card that carries a JSON label', () => {
    // Some cards do not send a label but a JSON object: the upstream's own
    // sentence, the trigger that issued the card and an internal reference id.
    // Shown raw, the card row reads as a line of code, so the sentence is
    // taken out of it, the trigger is kept beside it, and the reference id —
    // the upstream's own bookkeeping — is dropped.
    const cards = parseResetCards({
      cards: [
        {
          card_id: '1365631',
          source_type: 'mplan_renew_new_year',
          expire_time: 1_799_313_161_108,
          extra: '{"remark":"MP老会员新年新缘","trigger":"manual_renew","ref_id":"2138546448927563858"}',
        },
      ],
    })
    expect(cards[0]?.label).toBe('MP老会员新年新缘')
    expect(cards[0]?.trigger).toBe('manual_renew')
    // Nothing of the JSON survives: the row must never read as code.
    expect(JSON.stringify(cards[0])).not.toContain('ref_id')
    expect(JSON.stringify(cards[0])).not.toContain('remark')
    expect(cards[0]?.label).not.toContain('{')
  })

  it('gives a JSON label without a sentence to the card source instead', () => {
    // There is no sentence to show, so the card is named by where it came
    // from rather than by braces.
    const cards = parseResetCards({
      cards: [
        {
          card_id: 'x',
          source_type: 'mplan_renew_new_year',
          expire_time: 1_799_313_161_108,
          extra: '{"trigger":"manual_renew"}',
        },
      ],
    })
    expect(cards[0]?.label).toBeUndefined()
    expect(cards[0]?.trigger).toBe('manual_renew')
  })

  it('keeps a label that only looks like JSON', () => {
    // A label that happens to begin with a brace is still a label.
    const cards = parseResetCards({
      cards: [{ card_id: 'x', expire_time: 1_799_313_161_108, extra: '{not json' }],
    })
    expect(cards[0]?.label).toBe('{not json')
    expect(cards[0]?.trigger).toBeUndefined()
  })

  it('skips a card it cannot make sense of', () => {
    // One malformed entry must not hide the cards that are fine, and a card
    // without a deadline cannot be told apart from one that is still usable.
    const cards = parseResetCards({
      cards: [
        { card_id: '', expire_time: 1_796_921_400_000 },
        { card_id: 'x', expire_time: 0 },
        { card_id: 'y' },
        'not a card',
        { card_id: 'z', expire_time: 1_796_921_400_000 },
      ],
    })
    expect(cards.map(card => card.id)).toEqual(['z'])
  })

  it('puts the card that expires first at the top', () => {
    const cards = parseResetCards({
      cards: [
        { card_id: 'later', expire_time: 1_797_004_800_000 },
        { card_id: 'sooner', expire_time: 1_796_921_400_000 },
      ],
    })
    expect(cards.map(card => card.id)).toEqual(['sooner', 'later'])
  })

  it('reports no cards for an answer that carries none', () => {
    expect(parseResetCards({ cards: [] })).toEqual([])
    expect(parseResetCards({})).toEqual([])
    expect(parseResetCards(undefined)).toEqual([])
  })

  it('asks the open platform the way the desktop app does', async () => {
    const asked: { url: string; auth?: string }[] = []
    const fetchImpl = (async (url: string, init: { headers?: Record<string, string> }) => {
      asked.push({ url: String(url), auth: init?.headers?.authorization })
      return { ok: true, json: async () => CARD_LIST }
    }) as unknown as typeof fetch
    const page = await fetchResetCards(CREDENTIAL, 'cn', fetchImpl)
    expect(page.cards).toHaveLength(2)
    expect(page.total).toBe(2)
    // The open platform's host, not the account gateway: this endpoint is
    // only served there.
    expect(asked[0]?.url.startsWith('https://www.minimaxi.com')).toBe(true)
    expect(asked[0]?.url).toContain('/backend/account/reset_card/list')
    expect(asked[0]?.url).toContain('page=1')
    expect(asked[0]?.url).toContain('size=20')
    // The account's own OAuth bearer, not the open platform's plan key: the
    // plan key answers "not login" here.
    expect(asked[0]?.auth).toBe(`Bearer ${CREDENTIAL.token}`)
  })

  it('reads the next page while the upstream counts more cards', async () => {
    const asked: string[] = []
    const fetchImpl = (async (url: string) => {
      asked.push(String(url))
      const page = new URL(String(url)).searchParams.get('page')
      return {
        ok: true,
        json: async () => (page === '1'
          ? { cards: [{ card_id: 'a', expire_time: NOW + DAY }], total: 2 }
          : { cards: [{ card_id: 'b', expire_time: NOW + 2 * DAY }], total: 2 }),
      }
    }) as unknown as typeof fetch
    const page = await fetchResetCards(CREDENTIAL, 'cn', fetchImpl)
    // The upstream counts three cards on one account today; a reader that
    // stopped at the first page would under-report every one of them.
    expect(page.cards.map(card => card.id)).toEqual(['a', 'b'])
    expect(asked).toHaveLength(2)
  })

  it('reports a failed read rather than pretending there are no cards', async () => {
    const fetchImpl = (async () => ({ ok: false, status: 500 })) as unknown as typeof fetch
    await expect(fetchResetCards(CREDENTIAL, 'cn', fetchImpl)).rejects.toThrow('HTTP 500')
  })

  it('keeps only the cards that are still usable', async () => {
    const credits = new MinimaxCredits()
    const fetchImpl = (async () => new Response(JSON.stringify({
      cards: [
        { card_id: 'alive', expire_time: NOW + DAY },
        { card_id: 'gone', expire_time: NOW - DAY },
      ],
      total: 2,
    })) as unknown as Response) as unknown as typeof fetch
    await credits.refreshResetCards(CREDENTIAL, 'cn', fetchImpl, NOW)
    // A card whose deadline has passed cannot reset anything, and listing it
    // would invite a reader to count on a card that is already gone.
    expect(credits.resetCards.map(card => card.id)).toEqual(['alive'])
  })

  it('keeps the last cards when a read fails', async () => {
    const credits = new MinimaxCredits()
    const ok = (async () => new Response(JSON.stringify(CARD_LIST)) as unknown as Response) as unknown as typeof fetch
    await credits.refreshResetCards(CREDENTIAL, 'cn', ok, NOW)
    expect(credits.resetCards).toHaveLength(2)
    const broken = (async () => { throw new Error('HTTP 401') }) as unknown as typeof fetch
    await credits.refreshResetCards(CREDENTIAL, 'cn', broken, NOW)
    expect(credits.resetCards).toHaveLength(2)
    expect(credits.resetCardsError).toContain('401')
  })
})
