/**
 * The account block on the plugin page, rendered the way the host loads it.
 *
 * A single-account installation sees one row, no risk notice and the add
 * button; the risk notice appears only once a pool is actually in use. The
 * controls speak the action names the host route answers.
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

function loadClient(answers: Record<string, unknown>): Loaded {
  const source = readFileSync(CLIENT_PATH, 'utf8')
  const loaded: Loaded = { registrations: [], slots: [], requests: [] }
  const sandbox: Record<string, unknown> = {
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const key = String(url).includes('action') ? 'action' : 'status'
      loaded.requests.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body })
      return { ok: true, json: async () => answers[key] ?? { ok: true } }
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
  return strings(node).join('\n')
}

async function settled(
  harness: ReturnType<typeof reactHarness>,
  component: (props: unknown) => unknown,
  props: unknown,
): Promise<unknown> {
  harness.render(component, props)
  await new Promise(resolve => setTimeout(resolve, 20))
  return harness.render(component, props)
}

function pageOf(loaded: Loaded): Slot {
  const slot = loaded.slots.find(entry => entry.options.name === 'plugins.bundle.config')
  expect(slot, 'the plugin page was not registered').toBeDefined()
  return slot!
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

const STATUS = {
  ok: true,
  state: 'signed-in',
  showPill: true,
  credits: { state: 'ok', total: 100, free: 60, purchased: 40 },
  rateLimit: { state: 'unavailable', reason: 'no-subscription' },
  plan: { active: true, tier: 'Go', expiresAtMs: 1797033600000 },
  login: { state: 'signed-in', source: 'plugin' },
}

const MAIN = {
  id: 'default',
  active: true,
  source: 'plugin',
  state: 'signed-in',
  daysRemaining: 12,
  signin: { claimableToday: false, claimedToday: true },
}

const BACKUP = {
  id: 'acct_backup',
  active: false,
  source: 'plugin',
  state: 'signed-in',
  daysRemaining: 30,
  signin: { claimableToday: true, claimedToday: false },
}

async function renderPage(status: unknown) {
  const loaded = loadClient({ status, action: { ok: true } })
  const harness = reactHarness()
  loaded.registrations[0]!.factory(() => harness.react).apply(host(loaded))
  // No translator is passed: the page falls back to the bundle's own Chinese
  // copy, so the wording a person sees is what these cases read.
  const rendered = await settled(harness, pageOf(loaded).component, {})
  return { loaded, rendered }
}

describe('the account block', () => {
  it('shows a single account with no risk notice, and the add button starts a device login', async () => {
    const { loaded, rendered } = await renderPage({ ...STATUS, accounts: [MAIN] })
    const block = all(rendered).find(entry => entry.props['data-minimax-accounts'] !== undefined)
    expect(block, '账号分块没有被画出').toBeDefined()
    expect(textOf(rendered)).toContain('主账号')
    expect(all(rendered).some(entry => entry.props['data-minimax-accounts-warning'] !== undefined)).toBe(false)

    const add = all(block!).find(entry => entry.props['data-minimax-account-add'] !== undefined)
    expect(add, '添加账号按钮没有被画出').toBeDefined()
    ;(add!.props.onClick as () => void)()
    await new Promise(resolve => setTimeout(resolve, 20))
    const calls = loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toContain('action=account-login-start')
  })

  it('shows a cooling-down account and which account the last request used', async () => {
    const cooling = {
      ...BACKUP,
      active: true,
      cooldownUntilMs: Date.now() + 5 * 60 * 1000,
      cooldownReason: 'rate-limited',
    }
    const { rendered } = await renderPage({
      ...STATUS,
      accounts: [{ ...MAIN, active: false }, cooling],
      rotation: { lastSelection: { accountId: 'default', reason: 'cooling-down', atMs: Date.now() } },
    })
    const text = textOf(rendered)
    expect(text).toContain('冷却中')
    expect(text).toContain('限流')
    expect(text).toContain('上一次请求由主账号发出')
    expect(all(rendered).some(entry => entry.props['data-minimax-account-cooldown'] !== undefined)).toBe(true)
    expect(all(rendered).some(entry => entry.props['data-minimax-rotation'] !== undefined)).toBe(true)
  })

  it('shows the risk notice once a pool is in use, with switch, claim and remove controls', async () => {
    const { loaded, rendered } = await renderPage({ ...STATUS, accounts: [MAIN, BACKUP] })
    const text = textOf(rendered)
    // The risk notice is the wording a person reads, not just its key.
    expect(text).toContain('风险提示')
    expect(text).toContain('仅添加你本人合法拥有的账号')
    expect(text).toContain('使用条款')
    // Phase 2a changed what the notice has to say: the pool now does move a
    // request off an account that is cooling down, so claiming otherwise
    // would be the one thing this notice must never do.
    expect(text).toContain('会把下一次请求交给下一个可用账号')
    const warning = all(rendered).find(entry => entry.props['data-minimax-accounts-warning'] !== undefined)
    expect(warning, '账号池风险提示没有被画出').toBeDefined()
    expect(text).toContain('主账号')
    expect(text).toContain('账号 2')

    const switchButton = all(rendered).find(entry => entry.props['data-minimax-account-switch'] === 'acct_backup')
    expect(switchButton, '非当前账号没有切换按钮').toBeDefined()
    ;(switchButton!.props.onClick as () => void)()
    await new Promise(resolve => setTimeout(resolve, 20))
    let calls = loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls.at(-1)!.url).toContain('action=switchAccount')
    expect(calls.at(-1)!.body).toContain('"accountId":"acct_backup"')

    const claimButton = all(rendered).find(entry => entry.props['data-minimax-account-claim'] === 'acct_backup')
    expect(claimButton, '可签到的账号没有签到按钮').toBeDefined()
    ;(claimButton!.props.onClick as () => void)()
    await new Promise(resolve => setTimeout(resolve, 20))
    calls = loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls.at(-1)!.url).toContain('action=claim')
    expect(calls.at(-1)!.body).toContain('"accountId":"acct_backup"')

    // The primary account cannot be removed from the pool.
    expect(all(rendered).some(entry => entry.props['data-minimax-account-remove'] === 'default')).toBe(false)
    const removeButton = all(rendered).find(entry => entry.props['data-minimax-account-remove'] === 'acct_backup')
    expect(removeButton).toBeDefined()
    ;(removeButton!.props.onClick as () => void)()
    await new Promise(resolve => setTimeout(resolve, 20))
    calls = loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls.at(-1)!.url).toContain('action=account-remove')
    expect(calls.at(-1)!.body).toContain('"accountId":"acct_backup"')
  })

  it('shows a refused account as needing a new sign-in, with no switch button', async () => {
    const refused = { id: 'acct_old', active: false, source: 'plugin', state: 'signed-out', needsLogin: true }
    const { rendered } = await renderPage({ ...STATUS, accounts: [MAIN, refused] })
    expect(textOf(rendered)).toContain('需重新登录')
    // Only the old account is refused; the main account still offers nothing
    // to switch to for the refused one.
    expect(all(rendered).some(entry => entry.props['data-minimax-account-switch'] === 'acct_old')).toBe(false)
    expect(all(rendered).some(entry => entry.props['data-minimax-account-claim'] === 'acct_old')).toBe(false)
  })

  it('shows a pending device login for a new account and polls it on request', async () => {
    const { loaded, rendered } = await renderPage({
      ...STATUS,
      accounts: [MAIN],
      accountLogin: {
        state: 'pending',
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://account.minimax.cn/oauth-authorize',
        verificationUriComplete: 'https://account.minimax.cn/oauth-authorize?user_code=ABCD-EFGH',
        expiresAtMs: Date.now() + 300_000,
      },
    })
    const text = textOf(rendered)
    expect(text).toContain('ABCD-EFGH')
    expect(text).toContain('等待你在浏览器里确认新账号的登录')
    const poll = all(rendered).find(entry => entry.props['data-minimax-account-login-poll'] !== undefined)
    expect(poll, '待确认的账号登录没有检查按钮').toBeDefined()
    ;(poll!.props.onClick as () => void)()
    await new Promise(resolve => setTimeout(resolve, 20))
    const calls = loaded.requests.filter(entry => entry.url.includes('action'))
    expect(calls.at(-1)!.url).toContain('action=account-login-poll')
  })
})
