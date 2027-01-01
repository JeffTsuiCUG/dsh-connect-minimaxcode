/**
 * A check-in claim says what happened, and only when it happened.
 *
 * Issue #17: the card said a check-in had succeeded while nothing had been
 * granted. The claim route was fine — what was wrong was the card's reading
 * of the answer: anything that was not an explicit refusal, including no
 * answer at all and a plain-text HTTP refusal, was reported as a success.
 *
 * These cases drive the built client the way the host loads it, with the
 * bundle's own Chinese copy, so what they read is the wording a person sees.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_PATH = join(ROOT, 'lib', 'client.js')

interface Slot {
  options: { name?: string; id?: string; key?: string }
  component: (props: unknown) => unknown
}

interface Loaded {
  registrations: { id: string; factory(require: (id: string) => unknown): { inject: string[]; apply(ctx: unknown): void } }[]
  slots: Slot[]
  requests: { url: string; method: string; body?: string }[]
}

/** What the action route answers. A responder that throws is a request that never left. */
interface Reply {
  ok: boolean
  status: number
  body: string
}

function loadClient(status: unknown, respond: () => Reply): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], requests: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const target = String(url)
      loaded.requests.push({ url: target, method: init?.method ?? 'GET', body: init?.body })
      if (target.includes('action')) {
        const reply = respond()
        return { ok: reply.ok, status: reply.status, text: async () => reply.body }
      }
      return { ok: true, status: 200, json: async () => status, text: async () => JSON.stringify(status) }
    },
    setInterval: () => 0,
    clearInterval: () => {},
    File: globalThis.File,
    atob: (value: string) => globalThis.atob(value),
    Uint8Array,
  }
  sandbox.globalThis = sandbox
  sandbox.__ModuleLoader__ = {
    load: (config: Loaded['registrations'][number]) => { loaded.registrations.push(config) },
  }
  runInContext(source, createContext(sandbox))
  return loaded
}

function reactHarness() {
  const states: unknown[] = []
  let cursor = 0
  const react = {
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => ({
      type,
      props: (props ?? {}) as Record<string, unknown>,
      children,
    }),
    useState: (initial: unknown) => {
      const index = cursor++
      if (states.length <= index) states[index] = initial
      return [states[index], (next: unknown) => { states[index] = next }]
    },
    useEffect: (effect: () => unknown) => { void effect() },
    // The gate reads the host's model directory through this hook. This
    // synchronous stand-in only reads the snapshot; subscription behaviour
    // is covered by pill-provider-gate.spec.ts.
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
    useRef: (initial: unknown) => ({ current: initial }),
  }
  return {
    react,
    render(component: (props: unknown) => unknown, props: unknown) {
      cursor = 0
      return component(props)
    },
  }
}

interface Element {
  type: unknown
  props: Record<string, unknown>
  children: unknown[]
}

function all(node: unknown, found: Element[] = []): Element[] {
  if (Array.isArray(node)) {
    for (const child of node) all(child, found)
    return found
  }
  if (typeof node !== 'object' || node === null) return found
  const element = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown }
  if (element.props !== undefined) {
    found.push({ type: element.type, props: element.props, children: (element.children ?? []) as unknown[] })
  }
  all(element.children, found)
  return found
}

function strings(node: unknown, found: string[] = []): string[] {
  if (typeof node === 'string') { found.push(node); return found }
  if (Array.isArray(node)) { node.forEach(child => strings(child, found)); return found }
  if (typeof node !== 'object' || node === null) return found
  const element = node as { props?: { children?: unknown }; children?: unknown }
  strings(element.props?.children, found)
  strings(element.children, found)
  return found
}

function textOf(node: unknown): string {
  return strings(node).join('')
}

function host(loaded: Loaded): Record<string, unknown> {
  return {
    slots: {
      inject: (_name: string, register: () => unknown) => register(),
      register: (options: Slot['options'], component: (props: unknown) => unknown) => {
        loaded.slots.push({ options, component })
        return () => {}
      },
    },
    locale: { register: () => {}, bind: () => (key: string) => key },
    effect: (effect: () => unknown) => effect(),
  }
}

const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 25))

const SIGNIN = {
  today: { dayNo: 3, points: 400, claimable: true, claimed: false },
  days: [
    { dayNo: 1, points: 400, status: 3, isToday: false },
    { dayNo: 2, points: 400, status: 3, isToday: false },
    { dayNo: 3, points: 400, status: 2, isToday: true },
  ],
  cyclePoints: 2800,
  autoCheckin: false,
}

const STATUS = {
  ok: true,
  state: 'signed-in',
  showPill: true,
  credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
  login: { state: 'signed-in', source: 'plugin' },
  signin: SIGNIN,
}

const MAIN = { id: 'default', active: true, source: 'plugin', state: 'signed-in', daysRemaining: 12, signin: { claimableToday: false, claimedToday: true } }
const BACKUP = { id: 'acct_backup', active: false, source: 'plugin', state: 'signed-in', daysRemaining: 30, signin: { claimableToday: true, claimedToday: false } }

function json(value: unknown, status = 200): Reply {
  return { ok: status < 400, status, body: JSON.stringify(value) }
}

/** The console panel, with a helper that presses its check-in button and reads the note. */
async function consolePanel(status: unknown, respond: () => Reply) {
  const loaded = loadClient(status, respond)
  const harness = reactHarness()
  loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
  const slot = loaded.slots.find(entry => entry.options.name === 'main' && String(entry.options.key ?? '').includes('minimaxcode'))
  expect(slot, '控制台面板没有注册').toBeDefined()
  harness.render(slot!.component, {})
  await tick()
  const claim = async (): Promise<string> => {
    const box = all(harness.render(slot!.component, {})).find(entry => entry.props['data-minimax-console-signin'] !== undefined)
    expect(box, '控制台的签到块没有被画出').toBeDefined()
    const button = all(box).find(entry => entry.type === 'button')
    expect(button, '可签到的一天没有签到按钮').toBeDefined()
    ;(button!.props.onClick as () => void)()
    await tick()
    const rendered = harness.render(slot!.component, {})
    const note = all(rendered).filter(entry => entry.props.role === 'status').at(-1)
    return note === undefined ? '' : textOf(note)
  }
  return { loaded, claim }
}

/** The plugin page, with a helper that presses a control and reads the block's own note. */
async function pluginPage(status: unknown, respond: () => Reply) {
  const loaded = loadClient(status, respond)
  const harness = reactHarness()
  loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
  const slot = loaded.slots.find(entry => entry.options.name === 'plugins.bundle.config')
  expect(slot, '插件页没有注册').toBeDefined()
  harness.render(slot!.component, {})
  await tick()
  const press = async (find: (elements: Element[]) => Element | undefined, noteFlag: string): Promise<string> => {
    const button = find(all(harness.render(slot!.component, {})))
    expect(button, '没有找到要按的按钮').toBeDefined()
    ;(button!.props.onClick as () => void)()
    await tick()
    const note = all(harness.render(slot!.component, {})).find(entry => entry.props[noteFlag] === true)
    return note === undefined ? '' : textOf(note)
  }
  return { loaded, press }
}

describe('a check-in claim reports what happened', () => {
  it('says the credits it granted when the host confirms the claim', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: true, claim: { result: 1, points: 400 }, outcome: 'credited' }))
    expect(await panel.claim()).toBe('签到成功，获得 400 积分')
  })

  it('says nothing was granted when the day was already claimed', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: true, claim: { result: 2, points: 0 }, outcome: 'already' }))
    const note = await panel.claim()
    expect(note).toBe('今天已经签过到，本次没有发放积分')
    expect(note).not.toContain('签到成功')
  })

  it('does not call a claim the cycle does not confirm a success', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: true, claim: { result: 1, points: 400 }, outcome: 'unconfirmed' }))
    const note = await panel.claim()
    expect(note).toBe('签到已提交，但上游的签到周期仍显示今日未签到')
    expect(note).not.toContain('签到成功')
  })

  it('says a recorded claim is waiting for its credits, neither failed nor granted', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: false, outcome: 'pending', error: '签到已登记，额度明细暂未显示今天的入账；插件会继续核对（约每半小时一次），稍后刷新页面查看' }))
    const note = await panel.claim()
    expect(note).toBe('本次签到已登记，不用重复点；积分到账后会自动记为已确认，稍后刷新查看')
    expect(note).not.toContain('签到失败')
    expect(note).not.toContain('签到成功')
  })

  it('reports a refusal in the host\'s own words', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: false, error: '尚未登录' }))
    expect(await panel.claim()).toBe('签到失败：尚未登录')
  })

  it('treats an answer that carries no ok as a failure, not as a grant', async () => {
    const panel = await consolePanel(STATUS, () => json({ claim: { result: 1, points: 400 } }))
    const note = await panel.claim()
    expect(note).toContain('签到失败')
    expect(note).not.toContain('签到成功')
  })

  it('treats a plain-text HTTP refusal as a failure and names the status', async () => {
    const panel = await consolePanel(STATUS, () => ({ ok: false, status: 401, body: 'unauthorized' }))
    const note = await panel.claim()
    expect(note).toBe('签到失败：插件接口返回 HTTP 401')
    expect(note).not.toContain('签到成功')
  })

  it('treats an unreadable 200 answer as a failure', async () => {
    const panel = await consolePanel(STATUS, () => ({ ok: true, status: 200, body: '<html>not json</html>' }))
    const note = await panel.claim()
    expect(note).toBe('签到失败：插件的应答无法解析')
    expect(note).not.toContain('签到成功')
  })

  it('treats a request that never reached the route as a failure', async () => {
    const panel = await consolePanel(STATUS, () => { throw new Error('offline') })
    const note = await panel.claim()
    expect(note).toBe('签到失败：请求没有到达插件接口')
    expect(note).not.toContain('签到成功')
  })

  it('keeps a refusal inside a 200 body a refusal', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: false, error: '签到失败' }, 200))
    expect(await panel.claim()).toBe('签到失败：签到失败')
  })

  it('re-reads the status after every answer, granted or not', async () => {
    const panel = await consolePanel(STATUS, () => json({ ok: false, error: '尚未登录' }))
    await panel.claim()
    const statusReads = panel.loaded.requests.filter(entry => !entry.url.includes('action'))
    expect(statusReads.length).toBeGreaterThan(1)
  })
})

describe('the plugin page says what the claim did', () => {
  it('reports a refusal under the check-in block', async () => {
    const page = await pluginPage(STATUS, () => json({ ok: false, error: '尚未登录' }))
    const note = await page.press(elements => {
      const block = elements.find(entry => entry.props['data-minimax-signin'] !== undefined)
      return block === undefined ? undefined : all(block).find(entry => entry.type === 'button')
    }, 'data-minimax-signin-note')
    expect(note).toBe('签到失败：尚未登录')
  })

  it('reports a grant under the check-in block', async () => {
    const page = await pluginPage(STATUS, () => json({ ok: true, claim: { result: 1, points: 400 }, outcome: 'credited' }))
    const note = await page.press(elements => {
      const block = elements.find(entry => entry.props['data-minimax-signin'] !== undefined)
      return block === undefined ? undefined : all(block).find(entry => entry.type === 'button')
    }, 'data-minimax-signin-note')
    expect(note).toBe('签到成功，获得 400 积分')
  })

  it('reports a recorded claim waiting for its credits without calling it a failure', async () => {
    const page = await pluginPage(STATUS, () => json({ ok: false, outcome: 'pending', error: '签到已登记，额度明细暂未显示今天的入账；插件会继续核对（约每半小时一次），稍后刷新页面查看' }))
    const note = await page.press(elements => {
      const block = elements.find(entry => entry.props['data-minimax-signin'] !== undefined)
      return block === undefined ? undefined : all(block).find(entry => entry.type === 'button')
    }, 'data-minimax-signin-note')
    expect(note).toBe('本次签到已登记，不用重复点；积分到账后会自动记为已确认，稍后刷新查看')
    expect(note).not.toContain('签到失败')
    expect(note).not.toContain('签到成功')
  })

  it('reports a refusal under the account pool, for the account that was asked', async () => {
    const status = { ...STATUS, accounts: [MAIN, BACKUP] }
    const page = await pluginPage(status, () => json({ ok: false, error: '账号已退出登录' }))
    const note = await page.press(
      elements => elements.find(entry => entry.props['data-minimax-account-claim'] === 'acct_backup'),
      'data-minimax-accounts-note',
    )
    expect(note).toBe('签到失败：账号已退出登录')
    const calls = page.loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls.at(-1)!.url).toContain('action=claim')
    expect(calls.at(-1)!.body).toContain('"accountId":"acct_backup"')
  })

  it('reports a pending claim under the account pool in the same neutral words', async () => {
    const status = { ...STATUS, accounts: [MAIN, BACKUP] }
    const page = await pluginPage(status, () => json({ ok: false, outcome: 'pending', error: '签到已登记，额度明细暂未显示今天的入账；插件会继续核对（约每半小时一次），稍后刷新页面查看' }))
    const note = await page.press(
      elements => elements.find(entry => entry.props['data-minimax-account-claim'] === 'acct_backup'),
      'data-minimax-accounts-note',
    )
    expect(note).toBe('本次签到已登记，不用重复点；积分到账后会自动记为已确认，稍后刷新查看')
    expect(note).not.toContain('签到失败')
    expect(note).not.toContain('签到成功')
    const calls = page.loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls.at(-1)!.url).toContain('action=claim')
    expect(calls.at(-1)!.body).toContain('"accountId":"acct_backup"')
  })
})
