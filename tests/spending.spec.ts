/**
 * The two spending flags, and the reset card that gets spent.
 *
 * These are the only places the plugin writes anything upstream that costs
 * the account something, so each one is pinned twice: what the request looks
 * like, and what the answer is taken to mean. The upstream answers a refusal
 * with HTTP 200 and a non-zero `base_resp`, which is the shape that would
 * otherwise read as success.
 */

import { describe, expect, it } from 'vitest'
import {
  fetchCreditPool,
  parseCreditPreferences,
  parseResetCards,
  setCreditFallback,
  setCreditFirstForHighCost,
  useResetCard,
  type OAuthCredential,
} from '../src/credits.ts'

const CREDENTIAL: OAuthCredential = {
  token: 'mmoat_example',
  clientId: 'mcode-public',
  scopes: ['agent.default'],
  audience: 'agent-backend',
}

interface Call {
  url: string
  method: string
  body: unknown
}

/** A fetch stand-in that records what was asked and answers with one body. */
function recorder(answer: unknown, status = 200): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: unknown, init?: { method?: string; body?: string }) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input)
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: init?.body === undefined ? undefined : JSON.parse(init.body) as unknown,
    })
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => answer,
      text: async () => JSON.stringify(answer),
    }
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

/** The credit-pool answer as the upstream sent it on 2026-12-06. */
function poolDocument(overrides: Record<string, unknown> = {}): unknown {
  return {
    total_credits: 0,
    used_credits: 0,
    remaining_credits: 0,
    api_key: 'sk-cp-example-plan-key',
    token_plan_credit_fallback_enabled: true,
    enable_credit_first_for_high_cost: false,
    base_resp: { status_code: 0, status_msg: 'success' },
    ...overrides,
  }
}

describe('reading the spending flags', () => {
  it('reads both flags beside the plan key, from one answer', async () => {
    // The key and the flags come from the same document, so reading them must
    // not mean two requests: an account whose quota is read every half minute
    // would otherwise pay for the flags every time.
    const { fetchImpl, calls } = recorder(poolDocument())
    const pool = await fetchCreditPool(CREDENTIAL, 'cn', fetchImpl)

    expect(calls).toHaveLength(1)
    expect(pool.apiKey).toBe('sk-cp-example-plan-key')
    expect(pool.preferences?.fallbackEnabled).toBe(true)
    expect(pool.preferences?.creditFirstForHighCost).toBe(false)
  })

  it('takes a flag that is absent as unknown, not as off', () => {
    // "The upstream did not say" and "the upstream said no" lead to different
    // screens: the first one shows a switch in an unknown position, the second
    // one shows it off. Reading the absence as `false` would show a switch
    // that claims something the upstream never said.
    const parsed = parseCreditPreferences({ api_key: 'sk-cp-x' })
    expect(parsed).toBeUndefined()
  })

  it('keeps the flags it was given and leaves the rest out', () => {
    const parsed = parseCreditPreferences({ token_plan_credit_fallback_enabled: false })
    expect(parsed).toEqual({ fallbackEnabled: false })
  })
})

describe('writing the spending flags', () => {
  it('sends the fallback flag to its own endpoint', async () => {
    const { fetchImpl, calls } = recorder({ token_plan_credit_fallback_enabled: true })
    const enabled = await setCreditFallback(CREDENTIAL, 'cn', true, fetchImpl)

    expect(enabled).toBe(true)
    expect(calls[0]?.method).toBe('PUT')
    expect(calls[0]?.url).toContain('/backend/account/token_plan_credit/fallback')
    expect(calls[0]?.body).toEqual({ enabled: true })
  })

  it('sends the high-cost flag to its own endpoint', async () => {
    const { fetchImpl, calls } = recorder({ enable_credit_first_for_high_cost: true })
    const enabled = await setCreditFirstForHighCost(CREDENTIAL, 'cn', true, fetchImpl)

    expect(enabled).toBe(true)
    expect(calls[0]?.url).toContain('/backend/account/token_plan_credit/credit_first_for_high_cost')
    expect(calls[0]?.body).toEqual({ enabled: true })
  })

  it('refuses a flag the upstream answered 200 but rejected', async () => {
    // The upstream answers a bad body with HTTP 200 and `base_resp` 2013, so a
    // writer that only looked at the status would report a change that did
    // not happen and leave the switch showing the wrong position.
    const { fetchImpl } = recorder({
      base_resp: { status_code: 2013, status_msg: 'invalid params' },
    })
    await expect(setCreditFallback(CREDENTIAL, 'cn', true, fetchImpl))
      .rejects.toThrow('credit preference update refused: 2013')
  })
})

describe('reading the reset cards', () => {
  it('keeps the pair the spend call needs, and sorts by expiry', () => {
    const cards = parseResetCards({
      cards: [
        {
          card_id: 'later',
          source_type: 'mcode_signin',
          out_biz_no: 'later:1',
          expire_time: 2_000,
        },
        {
          card_id: 'sooner',
          source_type: 'mcode_signin',
          out_biz_no: 'sooner:1',
          expire_time: 1_000,
        },
      ],
    })
    expect(cards.map(card => card.id)).toEqual(['sooner', 'later'])
    expect(cards[0]?.outBizNo).toBe('sooner:1')
  })

  it('leaves out a card that cannot be named upstream', () => {
    // A card without an id or a deadline cannot be shown, and one without the
    // pair cannot be spent: keeping it would put a button on the page that
    // can only fail.
    const cards = parseResetCards({
      cards: [
        { card_id: 'no-expiry', source_type: 'mcode_signin', out_biz_no: 'x:1' },
        { card_id: 'no-id', source_type: 'mcode_signin', out_biz_no: 'y:1', expire_time: 1_000 },
      ],
    })
    expect(cards).toHaveLength(1)
    expect(cards[0]?.id).toBe('no-id')
    // It has no pair, so it is kept but not spendable.
    expect(cards[0]?.outBizNo).toBe('y:1')
  })
})

describe('spending a reset card', () => {
  it('sends the pair the card is named by', async () => {
    const { fetchImpl, calls } = recorder({ outcome: 'SUCCESS', base_resp: { status_code: 0 } })
    const outcome = await useResetCard(CREDENTIAL, 'cn', { sourceType: 'mcode_signin', outBizNo: 'abc:1' }, fetchImpl)

    expect(outcome.spent).toBe(true)
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.url).toContain('/backend/account/reset_card/use')
    // The upstream names the fields in snake case; a camel-case body would be
    // read as empty and refused.
    expect(calls[0]?.body).toEqual({ source_type: 'mcode_signin', out_biz_no: 'abc:1' })
  })

  it('says the card was not spent when the upstream does not know it', async () => {
    const { fetchImpl } = recorder({ outcome: 'NOT_FOUND', card_id: '0', base_resp: { status_code: 0 } })
    const outcome = await useResetCard(CREDENTIAL, 'cn', { sourceType: 'x', outBizNo: 'y' }, fetchImpl)

    expect(outcome.spent).toBe(false)
    expect(outcome.outcome).toBe('NOT_FOUND')
  })

  it('does not call a refusal a spend', async () => {
    // The upstream answers a bad body with HTTP 200 and `base_resp` 2013. A
    // reader that only checked the status would report a spend, and the card
    // would be shown as gone while the account still holds it.
    const { fetchImpl } = recorder({ base_resp: { status_code: 2013, status_msg: 'invalid params' } })
    const outcome = await useResetCard(CREDENTIAL, 'cn', { sourceType: 'x', outBizNo: 'y' }, fetchImpl)

    expect(outcome.spent).toBe(false)
    expect(outcome.error).toContain('2013')
  })
})
