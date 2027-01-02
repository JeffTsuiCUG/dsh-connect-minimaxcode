/**
 * The browser half: the credit balance, in the composer and on the page.
 *
 * The host loads a client bundle as a classic script and calls
 * `window.__ModuleLoader__.load`, handing the factory a `require` that
 * resolves against the browser's own module table. React therefore comes from
 * the host — this file installs no React of its own, and ships no bundler
 * output: it is a script, so it can be dropped into the page as-is.
 *
 * Two surfaces read the same data: a pill in the composer's dock, and a card
 * on the plugin's own page. Both read it through one store with one ticker,
 * so the account API is asked once per interval no matter how many surfaces
 * are on screen.
 */

/** The host's module loader, as the desktop app's own bundles use it. */
interface ModuleLoader {
  load(config: { id: string; factory(require: (id: string) => unknown): unknown }): void
}

/** What the host's model-selection projection reports. */
interface ModelSelection {
  /** The selection the next request will use, when the picker has written one. */
  next?: { provider?: string; model?: string }
  /** The selection the previous request used, before `next` was written. */
  lastUsed?: { provider?: string; model?: string }
}

/** The part of a session's model-directory snapshot the pill gate reads. */
interface ModelDirectoryState {
  /** The effective selection: saved choice, or the catalog default on a new session. */
  current?: { provider?: string; model?: string } | null
}

/** The host's per-session model-directory store, as far as this half uses it. */
interface ModelDirectoryStore {
  subscribe(listener: () => void): () => void
  getSnapshot(): ModelDirectoryState | undefined
}

/** The host's `modelDirectories` service, when it offers one. */
interface ModelDirectoriesFace {
  directoryFor(sessionId: string): { store?: ModelDirectoryStore } | undefined
}

/** The props the host's slots hand to a registered component. */
interface SlotProps {
  t?: (key: string, params?: Record<string, unknown>) => string
  view?: 'summary' | 'page'
  /**
   * The session the composer belongs to.
   *
   * The tool row is session-scoped, so it knows which conversation a picture
   * should go into; the plugin page is root-scoped and has no session at all.
   * The host hands it over through the slot's own injection, which receives
   * the session it is scoped to.
   */
  sessionId?: string
  /** The composer's own attachment channel, used to fill the input box. */
  inputActions?: {
    addAttachments?: (ids: string[]) => unknown
  }
  /**
   * The host's raw projection reader, handed to tool-row entries.
   *
   * This only records selections already written to the session. A new
   * session has none, so the pill gate uses the effective directory
   * selection when the host offers `modelDirectories`, and falls back to
   * this projection on older hosts: only an explicit MiniMax provider shows.
   */
  useProjection?: (name: string) => ModelSelection | undefined
  /** Requested square edge for a sidebar icon. */
  size?: number
  /** Whether the sidebar panel this icon addresses is selected. */
  active?: boolean
  /** Optional navigation back to the conversation, injected into the main panel. */
  onClose?: () => void
}

/**
 * The shape this half needs from the host's sessions service.
 *
 * `binding(id).session.prompt(content, mode, signal, requestId)` is how the
 * composer itself sends a message, so using it puts a generated picture into
 * the conversation by exactly the road a dragged-in picture would take.
 */
interface SessionsContext {
  /** The session's own face, which is how the composer sends a message. */
  binding?: (id: string) => {
    session?: {
      prompt?: (
        content: unknown[],
        mode: string,
        signal?: AbortSignal,
        requestId?: string,
      ) => Promise<unknown>
      /**
       * Registers the local submission echo the host shows for a prompt it
       * accepted. The identity it mints is the one `prompt` must carry.
       */
      beginSubmission?: (input: {
        mode: 'queue' | 'steer'
        text: string
        attachments: unknown[]
      }) => { requestId: string; abandon?: () => void }
    }
  } | undefined
  /** The session's scope, which carries the conversation service. */
  scope?: (id: string) => {
    get?: (key: string) => {
      createDrafts?: (
        sessionId: string,
        files: unknown[],
        uploadImages: boolean,
      ) => { id: string }[]
      releaseDraftAttachments?: (drafts: { id: string }[]) => unknown
    } | undefined
  } | undefined
}

/** The shape this half needs from the host's slot registry. */
interface SlotContext {
  slots: {
    inject(name: string, register: () => unknown): unknown
    register(options: {
      name: string
      id?: string
      key?: string
      order?: number
      locale?: string
      /** Resolved label for list slots such as the sidebar panel rail. */
      label?: () => string
      /**
       * Extra props the host hands to the component.
       *
       * The composer and plugin-page slots do not carry a translator in
       * their standard props, so the bound locale is injected here.
       */
      inject?: (sessionId?: string) => Record<string, unknown>
    }, component: (props: SlotProps) => unknown): unknown
  }
  locale: {
    register(namespace: string, messages: { zh: Record<string, string>; en: Record<string, string> }): unknown
    bind(namespace: string): (key: string, params?: Record<string, unknown>) => string
  }
  /** The host's sessions service, when it offers one. */
  sessions?: SessionsContext
  /**
   * The host's service reader.
   *
   * Cordis refuses a direct read of a service the plugin never declared in
   * its `inject` list: the read throws, and the throw takes the whole client
   * half down with it. Optional services are read through here instead.
   */
  get?: (name: string, strict?: boolean) => unknown
  effect(effect: () => unknown, label?: string): unknown
}

/**
 * The host's layout service, as far as this half uses it.
 *
 * Only the panel selection matters: the console closes itself by handing the
 * conversation back to the host.
 */
interface LayoutFace {
  panelInfo?: {
    getSnapshot?: () => { activePanelId?: string | null }
  }
  selectPanel?: (id: string | null) => unknown
}

/**
 * Read an optional host service without tripping Cordis' inject guard.
 *
 * `get(name, false)` is the loose form: it yields the service when the host
 * provides one and `undefined` when it does not, and it never throws — not
 * even on a host that predates the service.
 */
function readService<T>(context: SlotContext, name: string): T | undefined {
  try {
    const service = context.get?.(name, false)
    return service === undefined || service === null ? undefined : service as T
  } catch {
    return undefined
  }
}

/** The plugin's own status document, as far as this half reads it. */
interface StatusDocument {
  credits?: {
    state: 'ok' | 'unavailable' | 'expired' | 'signed-out'
    total?: number
    purchased?: number
    free?: number
    consumed?: number
    updatedAtMs?: number
    error?: string
    expiring?: number
    expiringLots?: number
    expiringSoon?: number
    nextExpiryAtMs?: number
    upcoming?: { amount: number; expireAtMs: number }[]
    ledgerAtMs?: number
    ledgerError?: string
  }
  usage?: {
    inputTokens: number
    outputTokens: number
    cacheReadTokens: number
    estimatedCny: number
    lastCny?: number
    lastModel?: string
    requests: number
  }
  rateLimit?: {
    state: 'ok' | 'unavailable' | 'expired' | 'signed-out'
    interval?: { usedPercent: number; startAtMs: number; resetAtMs: number }
    weekly?: { usedPercent: number; startAtMs: number; resetAtMs: number }
    updatedAtMs?: number
    reason?: 'no-subscription'
    error?: string
  }
  plan?: {
    active: boolean
    tier?: string
    expiresAtMs?: number
    planType?: number
    willRenewal?: boolean
    canUpgrade?: boolean
    nextPlanName?: string
    upgradeAction?: string
    isProBuilder?: boolean
    migratedToOp?: boolean
    comboId?: string
    pendingCredit?: number
    dailyGiftCredit?: number
  }
  /**
   * The limited-time activity the account can take part in.
   *
   * Upstream publishes it beside the plan; it is worth showing because it
   * changes what a request costs while it runs.
   */
  activity?: {
    subtitle: string
    tooltip?: string
  }
  /**
   * The models on offer, as the upstream catalog describes them.
   *
   * The upstream says more about each model than its name: which one it
   * recommends, which reasoning levels it serves, how many attachments it
   * takes, and whether this account may use it.
   */
  models?: {
    id: string
    name: string
    contextWindow: number
    recommended?: boolean
    effortLevels?: string[]
    maxAttachments?: number
    /** How many images one request may carry, when upstream declares a ceiling. */
    maxImages?: number
    /** Upstream's own free-text hint for the model. */
    hint?: string
    accessState?: string
  }[]
  /**
   * Why the credential or the balance is not usable, in the status route's own
   * words.
   *
   * It names the specific reason — the desktop app's grant has expired, the app
   * keeps its login somewhere this plugin cannot read, or the app's two files
   * disagree — and what to do about it, so the page can say more than
   * "unavailable".
   */
  hint?: string
  /**
   * How the account wants its allowance and its credits spent.
   *
   * Both flags are the upstream's own settings. They are shown here rather
   * than decided: the plugin's job is to say what the position is and to offer
   * to change it, and the upstream is what meters a request.
   */
  preferences?: {
    fallbackEnabled?: boolean
    creditFirstForHighCost?: boolean
    updatedAtMs?: number
    error?: string
  }
  /**
   * The reset cards the account holds, when it holds any.
   *
   * A reset card starts a new limit window once the old one is spent, so the
   * deadline is the fact worth having: a card that expires unused is a card
   * the account never really had.
   */
  resetCards?: {
    count: number
    cards: {
      id: string
      label?: string
      /** What issued the card, in the upstream's own code. */
      trigger?: string
      sourceType?: string
      expiresAtMs: number
      outBizNo?: string
    }[]
  }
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
  /** Active default aspect ratio and output area for direct image-model calls. */
  imageDefaults?: { aspectRatio: string; area: string }
  usageProfile?: {
    state: 'ok' | 'unavailable'
    totalDays?: number
    activeDays?: number
    consecutiveDays?: number
    totalTokenConsumed?: string
    rankingPercent?: number
    mostActiveDay?: { date?: string; tokenCount?: string }
    /** The window's daily token usage, dated: what the heatmap draws. */
    dailyUsage?: {
      from: string
      to: string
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
    /** The window's tokens, per model, largest first. */
    models?: {
      model: string
      tokens: number
      sharePercent: number
      cacheHitPercent?: number
    }[]
    /** The window's cache hit rate, in percent. */
    cacheHitPercent?: number
    updatedAt?: string
    error?: string
  }
  generation?: {
    imageModels: string[]
    imageAspectRatios: string[]
    imageAreas: string[]
    videoModels?: string[]
    videoDurations: number[]
    videoResolutions: string[]
    videoRatios: string[]
    /** What each video model accepts, keyed by model id. */
    videoModelOptions?: Record<string, { durations: number[]; resolutions: string[]; ratios: string[] }>
  }
  signin?: {
    state: 'ok' | 'unavailable'
    today?: { dayNo: number; points: number; status: number; claimable: boolean; claimed: boolean }
    days?: { dayNo: number; points: number; status: number; isToday: boolean }[]
    cyclePoints?: number
    autoCheckin: boolean
    lastClaimDay?: string
    lastClaimAtMs?: number
    lastClaimPoints?: number
    lastClaimResult?: number
    lastClaimConfirmed?: boolean
    error?: string
  }
  login?: {
    state: 'signed-in' | 'signed-out' | 'pending'
    source?: 'plugin' | 'desktop-app'
    userCode?: string
    verificationUri?: string
    verificationUriComplete?: string
    expiresAtMs?: number
  }
  accounts?: {
    id: string
    label?: string
    active: boolean
    source: 'plugin' | 'desktop-app' | 'none'
    needsLogin?: boolean
    cooldownUntilMs?: number
    cooldownReason?: string
    state: 'signed-in' | 'expired' | 'signed-out'
    daysRemaining?: number
    expiresAtMs?: number
    expiry?: 'healthy' | 'expiring' | 'expired'
    signin?: {
      claimableToday?: boolean
      claimedToday?: boolean
      lastClaimDay?: string
      lastClaimAtMs?: number
      lastClaimPoints?: number
      lastClaimResult?: number
      lastClaimConfirmed?: boolean
      error?: string
    }
    error?: string
  }[]
  /** Whether the pool moves itself onto the account with the most credits each day. */
  autoSelect?: boolean
  accountLogin?: {
    state: 'signed-in' | 'signed-out' | 'pending'
    userCode?: string
    verificationUri?: string
    verificationUriComplete?: string
    expiresAtMs?: number
  }
  rotation?: {
    lastSelection?: { accountId: string; reason: string; atMs: number }
    recent?: Array<{ accountId: string; reason: string; atMs: number }>
  }
}

/**
 * The facts a report needs, gathered in one place.
 *
 * The plugin's own section of the status document: a read-only list of what
 * this installation is and what it last heard from the upstream.
 */
interface DiagnosticsStatus {
  pluginVersion?: string
  region?: string
  hosts?: string[]
  authSource?: string
  catalogSource?: string
  lastUpstreamError?: string
  capability?: Record<string, string>
}

/**
 * What a failed generation call tells the person.
 *
 * A refusal is three things at once: what to do next, whether the upstream
 * had already accepted the work (so a retry is not made to pay twice), and
 * the upstream's own words — the evidence a report needs, and the only part
 * nobody can paraphrase for them.
 */
interface GenerationNote {
  /** What to do next, in the reader's language. */
  text: string
  /** The upstream's own words, kept verbatim. */
  upstream?: string
  /** Whether the upstream had already accepted the work. */
  charged?: boolean
}

/**
 * What the card shows below its controls.
 *
 * A plain sentence for the refusals this plugin makes itself, and a
 * structured note for a failed call, which carries more than one sentence.
 */
type Note = string | GenerationNote

/** What a failed generation call answered. */
interface GenerationFailure {
  ok?: boolean
  error?: string
  /** The kind of failure, as the server classified it. */
  kind?: 'credentials' | 'parameters' | 'subscription' | 'quota' | 'rate-limited' | 'upstream' | 'local'
  /** Whether the upstream had already accepted the work. */
  charged?: boolean
  /** How long to hold off before trying again, in milliseconds. */
  cooldownMs?: number
  /** The upstream's own words. */
  upstream?: { status: number; code?: number; message: string }
}

;(function bootstrapMinimaxCodeClient(): void {
  const BUNDLE_NAME = 'dsh-connect-minimaxcode'
  const NAMESPACE = 'dsh-connect-minimaxcode'
  const STATUS_PATH = '/plugins/dsh-connect-minimaxcode/status'
  const ACTION_PATH = '/plugins/dsh-connect-minimaxcode/action'
  const PANEL_ID = `${BUNDLE_NAME}:panel`
  const GENERATE_PATH = '/plugins/dsh-connect-minimaxcode/generate'
  const CAPABILITY_PATH = '/plugins/dsh-connect-minimaxcode/capability'
  /** Where this plugin's own stars live, for the page's Star link. */
  const REPO_STAR_URL = 'https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/stargazers'
  const POLL_INTERVAL_MS = 20_000
  /** How often a running video task is asked for its result. */
  const VIDEO_POLL_INTERVAL_MS = 10_000
  /** How many times a video task is asked before the entry gives up. */
  const VIDEO_POLL_ATTEMPTS = 60
  /**
   * The provider id the host side registers with `llm.registerAdapter`.
   *
   * Duplicated here on purpose: this half is a classic script that cannot
   * import the host's module, and the id is the one the projection reports.
   */
  const MINIMAX_PROVIDER_ID = 'minimaxcode'

  const zh: Record<string, string> = {
    title: 'MiniMax Code',
    balance: '积分 {total}',
    free: '签到积分',
    purchased: '购买积分',
    consumed: '上次读取后消耗',
    tokens: '本机累计 {count} tokens',
    cost: '等效金额 ≈ ¥{amount}',
    requests: '{count} 次请求',
    updated: '更新于 {time}',
    unavailable: '积分不可用',
    expired: '登录态已过期',
    signedOut: '未登录 MiniMax Code',
    expiring: '即将过期',
    expiringIn: '{amount} 积分 · {date} 到期',
    expiringNone: '3 天内没有积分到期',
    expiringSoon: '30 天内到期 {amount} 积分',
    expiring3d: '3天内过期',
    expiringAmount: '{amount} 积分',
    nextExpiry: '最近到期日',
    creditsBox: '积分',
    planTitle: 'Plan',
    usageTitle: '本机用量',
    usageTotal: '累计',
    lots: '到期批次',
    noLots: '没有待到期的积分批次',
    loginTitle: '登录',
    loginPlugin: '已在插件内登录',
    loginDesktop: '使用 MiniMax Code 桌面 App 的登录态',
    loginSignedOut: '未登录',
    loginPending: '等待你在浏览器里确认',
    loginCode: '设备码',
    loginOpen: '打开授权页面',
    loginPolled: '我已授权，检查一下',
    loginStart: '登录 MiniMax Code',
    signinTitle: '每日签到',
    signinToday: '第 {day} 天 · {points} 积分',
    signinClaimed: '今日已签到',
    signinClaimable: '今日可签到',
    signinUnavailable: '签到信息不可用',
    signinCycle: '一轮共 {points} 积分',
    signinLast: '上次签到 {day}，{points} 积分',
    signinAuto: '每天自动签到',
    signinClaim: '签到',
    claimableToday: '今日可签到',
    accountsTitle: '账号',
    accountMain: '主账号',
    accountN: '账号 {n}',
    accountCurrent: '当前使用',
    accountSignedIn: '已登录 · 剩余 {days} 天',
    accountSignedInNoExpiry: '已登录',
    accountExpired: '登录已过期',
    accountNeedsLogin: '需重新登录',
    accountSignedOut: '未登录',
    accountSwitch: '切换到此账号',
    accountClaim: '签到',
    accountClaimedToday: '今日已签到',
    accountClaimable: '今日可签到',
    accountLastClaim: '上次签到 {day}，{points} 积分',
    accountRemove: '移除',
    accountAdd: '添加账号',
    accountLoginPending: '等待你在浏览器里确认新账号的登录',
    accountsRisk: '风险提示：请仅添加你本人合法拥有的账号。通过多个账号轮流使用来绕过单账号的每日免费额度或限流，可能违反 MiniMax 的使用条款，并导致账号被限制或封禁，后果由你自行承担。某个账号被限流或额度用尽后，插件会把下一次请求交给下一个可用账号；你也可以随时手动切换。',
    accountCoolingDown: '冷却中，约 {minutes} 分钟后恢复（{reason}）',
    rotationLastPick: '上一次请求由{account}发出（{reason}）',
    rotationReasonActive: '正常',
    rotationReasonCoolingDown: '上一个账号在冷却',
    rotationReasonNeedsLogin: '上一个账号需重新登录',
    rotationReasonAllUnavailable: '所有账号都不可用',
    rotationReasonRateLimited: '限流',
    rotationReasonQuota: '额度用尽',
    rotationReasonCredentials: '凭据被拒',
    autoSelectLabel: '每天自动切到剩余积分最多的账号',
    autoSelectOn: '已开启每天自动选择：插件会挑剩余积分最多的账号。',
    autoSelectChosen: '已开启每天自动选择，当前账号：{account}',
    autoSelectFailed: '无法完成自动选择：账号余额没有全部读到，请稍后再试。',
    usageWindow: '{duration}限额',
    resetIn: '{duration}后',
    accountUsage: '账户用量',
    usageStreak: '连续使用 {days} 天',
    usageActiveDays: '近 {total} 天中有 {active} 天用过',
    usageTotalTokens: '累计消耗 {count} tokens',
    usageRanking: '用量排名前 {percent}%',
    usageBestDay: '最活跃的一天 {date}',
    usageHeatmapTitle: '每日 Token 用量',
    usageHeatmapMonth: '{month}月',
    usageHeatmapCell: '{date} · {tokens} tokens',
    usageHeatmapLess: '少',
    usageHeatmapMore: '多',
    usageDailyTitle: '最近 {days} 天用量',
    usageDailyAverage: '日均 {tokens}',
    usageDailyPeak: '峰值 {tokens}',
    usageDailyNone: '无用量',
    usageStatsTitle: '账户用量概览',
    usageStatTotal: '累计消耗',
    usageStatTotalTitle: '上游统计的整个窗口累计消耗的 token',
    usageStatActive: '活跃天数',
    usageStatStreak: '连续天数',
    usageStatAverage: '日均消耗',
    usageStatCache: '缓存命中率',
    usageStatCacheTitle: '从缓存读出的 token 占全部 token 的比例',
    usageStatRanking: '用量排名',
    usageStatRankingTitle: '在所有用户中用量排名的百分位，数值越小越靠前',
    usageUnitDays: '天',
    usageUnitTokens: 'tokens',
    usageModelsTitle: '模型分布',
    usageModelTitle: '{model} · {tokens} tokens · 占窗口 {percent}%',
    usageWeekdayTitle: '星期分布',
    usageWeekdayTitle2: '{day} · {tokens} tokens · {days} 天',
    usageWeekdayMon: '一',
    usageWeekdayTue: '二',
    usageWeekdayWed: '三',
    usageWeekdayThu: '四',
    usageWeekdayFri: '五',
    usageWeekdaySat: '六',
    usageWeekdaySun: '日',
    usageCompositionCache: '缓存命中',
    usageCompositionFresh: '新输入',
    usageCompositionOutput: '输出',
    usageCompositionCell: '{date} · {tokens}（缓存 {cache} · 新输入 {fresh} · 输出 {output}）',
    usageDeltaUp: '较前 7 天 ↑ {value}%',
    usageDeltaDown: '较前 7 天 ↓ {value}%',
    usageDeltaFlat: '与前 7 天持平',
    usageDeltaPoints: ' 个百分点',
    usageDeltaTitle: '最近 7 天与前 7 天相比',
    planNoSubscription: '未订阅 M Plan（仅积分包），因此没有限额窗口',
    quotaNoticeModels: 'M4、DeepSeek Flash、图片、视频只消耗周额度，不占用 5 小时额度；其他模型（如 M3.1 Flash）两个额度都消耗。',
    quotaNoticeAll: 'Scale 档：所有模型都只消耗周额度，不占用 5 小时额度。',
    displayTitle: '显示',
    showPill: '在对话输入框显示积分余额',
    showGenerateDock: '在对话输入框显示「生成图片」入口',
    showPanel: '在侧栏显示控制台',
    remaining: '剩 {percent}%',
    pageSubtitle: '积分、计划额度、签到与图像生成',
    starCta: '点个 Star',
    diagnosticsTitle: '诊断信息',
    diagnosticsHint: '这一栏是只读的，可整段复制进 issue，它不会改变任何设置。',
    diagnosticsPluginVersion: '插件版本',
    diagnosticsRegion: '区域',
    diagnosticsHosts: '上游地址',
    diagnosticsAuthSource: '登录来源',
    diagnosticsCatalogSource: '模型目录来源',
    diagnosticsCapability: '宿主能力',
    diagnosticsLastError: '最近一次上游错误',
    failureCredentials: '登录凭据被拒绝。请在插件页重新登录 MiniMax Code。',
    failureParameters: '请求的参数被上游拒绝。请调整提示词或选项后重试。',
    failureSubscription: '账户没有可用的订阅套餐，因此调用被拒绝。请确认 M Plan 订阅是否生效。',
    failureQuota: '账户的额度已用尽。请等待额度恢复，或查看套餐的限额窗口。',
    failureRateLimited: '上游正在限流。请稍后重试。',
    failureLocal: '请求没有发出，因此没有产生任何消耗。',
    failureUpstream: '上游拒绝了这次请求。请把下面的原文一并反馈，以便定位。',
    failureCharged: '本次请求可能已被上游计费，请勿立即重试。',
    failureUpstreamDetail: '上游原文',
    planGeneric: 'M Plan 订阅',
    planExpires: '{date} 到期',
    planExpiresIn: '{date} 到期（还有 {days} 天）',
    resetCardsTitle: '重置卡',
    resetCardsCount: '持有 {count} 张',
    resetCardGeneric: '重置卡',
    resetCardExpires: '{date} 到期',
    resetCardSourceInner: '内置权益卡',
    resetCardSourceRenew: '会员续费卡',
    resetCardSourceSignin: '签到卡',
    resetCardTriggerManualRenew: '手动续费',
    resetCardReminder: '额度用完后可用它重置限额窗口',
    resetCardReminderNow: '{window} 限额已用完，现在可以用它重置',
    spendTitle: '消耗顺序',
    spendOrder: '先用订阅额度（5 小时与周额度），用尽之后才动用积分 —— 这个顺序由上游固定，插件改不了。',
    spendFallback: '额度用尽后使用积分',
    spendFallbackHint: '关掉时，额度一旦用尽，请求会被上游直接拒绝（错误码 2067），哪怕账户里仍有积分。',
    spendHighCost: '图片与视频优先消耗付费积分',
    spendHighCostHint: '只影响生成接口。需要先开启上面那一项。',
    spendNeedFallback: '请先开启「额度用尽后使用积分」',
    spendUpdated: '已更新',
    spendFailed: '设置没有更新成功：{error}',
    spendUnknown: '上游没有给出这两个开关的状态 —— 不知道不等于关着，所以这里不画勾。',
    resetTitle: '重置额度',
    resetHint: '重置卡是账户里的一次性额度重置。用掉就没了，而且会过期 —— 所以要挑一张最该用的。',
    resetEmpty: '账户里没有可用的重置卡',
    resetAvailable: '可用 {count} 张',
    resetCardLine: '{name} · {date} 到期',
    resetUse: '用这张卡重置额度',
    resetConfirm: '确认用掉这张卡？',
    resetWorking: '正在重置…',
    resetDone: '已用掉一张重置卡，额度窗口已重置',
    resetFailed: '重置没有成功：{error}',
    activityTitle: '限时活动',
    modelsTitle: '可用模型',
    modelRecommended: '推荐',
    modelEfforts: '思考档位 {levels}',
    modelAttachments: '最多 {count} 个附件',
    modelImages: '最多 {count} 张图片',
    generateTitle: '生成',
    generateImage: '图片',
    generateVideo: '视频',
    generatePrompt: '描述你想要的画面',
    generateAspect: '画幅',
    generateArea: '清晰度',
    generateDuration: '时长',
    generateResolution: '分辨率',
    generateRatio: '画幅',
    generateRun: '生成',
    generateRunning: '生成中…',
    generateVideoRunning: '视频生成中，约需 1–2 分钟…',
    generateImageDone: '图片已生成',
    generateVideoDone: '视频已生成',
    generateDownload: '下载',
    generateSaved: '已存入 DSH 附件库',
    generateFailed: '生成失败',
    generateHint: '生成走 MiniMax 的开放平台，用的是你账号自己的额度。图片会并存进 DSH 的附件库。',
    generateToChat: '生成图片',
    generateToChatHint: '生成的图片会作为这一轮消息的一部分发给模型。',
    generateSent: '图片已发送到对话',
    generateDrafted: '图片已放入输入框',
    generateSendFailed: '无法发送到对话，请到插件页生成后下载。',
    generateNoSession: '宿主没有给出会话标识，无法定位对话。',
    generateNoSessions: '宿主没有提供会话服务，无法定位对话。',
    generateNoBinding: '当前会话不可达（宿主没有给出它的绑定）。',
    generateNoPrompt: '当前会话不支持发送消息。',
    generateNoDraft: '当前会话不支持草稿附件。',
    generateNoInput: '输入框不接受附件。',
    generateVideoOpen: '打开视频',
    generateVideoCancel: '取消',
    generateVideoCancelled: '已取消视频生成，任务仍在 MiniMax 侧继续。',
    generateVideoTimeout: '视频生成超时，请到插件页查看结果。',
    generateDockVideoHint: '视频不会发进对话，生成完成后在这里打开或下载。',
    imageOptionsTitle: 'H3 生图参数',
    imageOptionsLabel: '画幅 {aspect} · {area}',
    imageOptionsHint: '选定后即刻生效；也可在提示词里写 --ar 16:9 --2k --n 2 单次覆盖。',
    imageOptionsSaveFailed: '保存生图参数失败',
    panel: 'MiniMax Code',
    panelTitle: 'MiniMax Code 控制台',
    panelSubtitle: '数据由插件自身维护，这里只做展示与操作',
    panelBack: '返回对话',
    panelReload: '刷新',
    panelUpdating: '更新中…',
    windowShort: '短窗口',
    windowWeekly: '周窗口',
    used: '已用 {percent}%',
    planUnavailable: '限额窗口不可用',
    creditsUnavailable: '积分信息不可用',
    spendNeedFallbackShort: '需先开启「额度用尽后使用积分」',
    spendUnknownShort: '上游未给出开关状态',
    resetFail: '重置失败：{error}',
    signinWorking: '签到中…',
    signinDone: '签到成功，获得 {points} 积分',
    signinAlready: '今天已经签过到，本次没有发放积分',
    signinUnconfirmed: '签到已提交，但上游的签到周期仍显示今日未签到',
    signinPending: '本次签到已登记，不用重复点；积分到账后会自动记为已确认，稍后刷新查看',
    signinFail: '签到失败：{error}',
    autoUpdated: '自动签到设置已更新',
    actionFailed: '操作未成功',
    actionHttp: '插件接口返回 HTTP {status}',
    actionUnreadable: '插件的应答无法解析',
    actionNetwork: '请求没有到达插件接口',
    requestFail: '操作失败：{error}',
    displaySaveFailed: '这个选择没有生效：{error}',
  }
  const en: Record<string, string> = {
    title: 'MiniMax Code',
    balance: '{total} credits',
    free: 'Check-in credits',
    purchased: 'Purchased credits',
    consumed: 'Spent since last read',
    tokens: '{count} tokens used here',
    cost: 'Equivalent ≈ ¥{amount}',
    requests: '{count} requests',
    updated: 'Updated {time}',
    unavailable: 'Credits unavailable',
    expired: 'Sign-in expired',
    signedOut: 'MiniMax Code not signed in',
    expiring: 'Expiring soon',
    expiringIn: '{amount} credits · expires {date}',
    expiringNone: 'No credits expire within 3 days',
    expiringSoon: '{amount} credits expire within 30 days',
    expiring3d: 'Expires in 3 days',
    expiringAmount: '{amount} credits',
    nextExpiry: 'Next expiry',
    creditsBox: 'Credits',
    planTitle: 'Plan',
    usageTitle: 'Local usage',
    usageTotal: 'Total',
    lots: 'Expiring grants',
    noLots: 'No grant is waiting to expire',
    loginTitle: 'Sign-in',
    loginPlugin: 'Signed in through the plugin',
    loginDesktop: 'Using the MiniMax Code desktop app sign-in',
    loginSignedOut: 'Not signed in',
    loginPending: 'Waiting for you to confirm in the browser',
    loginCode: 'Device code',
    loginOpen: 'Open the authorization page',
    loginPolled: 'I authorized it — check',
    loginStart: 'Sign in to MiniMax Code',
    signinTitle: 'Daily check-in',
    signinToday: 'Day {day} · {points} credits',
    signinClaimed: 'Claimed today',
    signinClaimable: 'Claimable today',
    signinUnavailable: 'Check-in information unavailable',
    signinCycle: '{points} credits per cycle',
    signinLast: 'Last claim on {day}, {points} credits',
    signinAuto: 'Claim daily on its own',
    signinClaim: 'Claim',
    claimableToday: 'Claimable today',
    accountsTitle: 'Accounts',
    accountMain: 'Main account',
    accountN: 'Account {n}',
    accountCurrent: 'in use',
    accountSignedIn: 'Signed in · {days} days left',
    accountSignedInNoExpiry: 'Signed in',
    accountExpired: 'Sign-in expired',
    accountNeedsLogin: 'Needs a new sign-in',
    accountSignedOut: 'Not signed in',
    accountSwitch: 'Switch to this account',
    accountClaim: 'Claim',
    accountClaimedToday: 'Claimed today',
    accountClaimable: 'Claimable today',
    accountLastClaim: 'Last claim on {day}, {points} credits',
    accountRemove: 'Remove',
    accountAdd: 'Add account',
    accountLoginPending: 'Waiting for you to confirm the new account in the browser',
    accountsRisk: 'Risk notice: only add accounts you legitimately own. Cycling through multiple accounts to get around a single account\'s daily free allowance or rate limits may violate MiniMax\'s terms of use and lead to accounts being restricted or banned, at your own risk. Once an account is rate-limited or out of allowance, the plugin sends the next request with the next usable account; you can still switch by hand at any time.',
    accountCoolingDown: 'cooling down, back in about {minutes} min ({reason})',
    rotationLastPick: 'last request went to {account} ({reason})',
    rotationReasonActive: 'healthy',
    rotationReasonCoolingDown: 'the previous account was cooling down',
    rotationReasonNeedsLogin: 'the previous account needs a new sign-in',
    rotationReasonAllUnavailable: 'every account was unavailable',
    rotationReasonRateLimited: 'rate-limited',
    rotationReasonQuota: 'allowance spent',
    rotationReasonCredentials: 'credential refused',
    autoSelectLabel: 'Move to the account with the most credits left, every day',
    autoSelectOn: 'The daily choice is on: the plugin picks the account with the most credits left.',
    autoSelectChosen: 'The daily choice is on. Current account: {account}',
    autoSelectFailed: 'The daily choice could not be made: not every balance could be read. Try again later.',
    usageWindow: '{duration} limit',
    resetIn: 'resets in {duration}',
    accountUsage: 'Account usage',
    usageStreak: '{days} days in a row',
    usageActiveDays: 'Used on {active} of the last {total} days',
    usageTotalTokens: '{count} tokens consumed',
    usageRanking: 'Top {percent}% by usage',
    usageBestDay: 'Busiest day {date}',
    usageHeatmapTitle: 'Daily token usage',
    usageHeatmapMonth: '{month}',
    usageHeatmapCell: '{date} · {tokens} tokens',
    usageHeatmapLess: 'Less',
    usageHeatmapMore: 'More',
    usageDailyTitle: 'Usage of the last {days} days',
    usageDailyAverage: '{tokens} per day on average',
    usageDailyPeak: 'Peak {tokens}',
    usageDailyNone: 'none',
    usageStatsTitle: 'Usage at a glance',
    usageStatTotal: 'Total spent',
    usageStatTotalTitle: 'Tokens spent over the whole window, as the upstream counts them',
    usageStatActive: 'Active days',
    usageStatStreak: 'Streak',
    usageStatAverage: 'Average day',
    usageStatCache: 'Cache hit',
    usageStatCacheTitle: 'The share of tokens that came out of the cache',
    usageStatRanking: 'Ranking',
    usageStatRankingTitle: 'The percentile of this account by usage — smaller is further ahead',
    usageUnitDays: 'days',
    usageUnitTokens: 'tokens',
    usageModelsTitle: 'Models',
    usageModelTitle: '{model} · {tokens} tokens · {percent}% of the window',
    usageWeekdayTitle: 'By weekday',
    usageWeekdayTitle2: '{day} · {tokens} tokens over {days} days',
    usageWeekdayMon: 'Mon',
    usageWeekdayTue: 'Tue',
    usageWeekdayWed: 'Wed',
    usageWeekdayThu: 'Thu',
    usageWeekdayFri: 'Fri',
    usageWeekdaySat: 'Sat',
    usageWeekdaySun: 'Sun',
    usageCompositionCache: 'Cache hits',
    usageCompositionFresh: 'Fresh input',
    usageCompositionOutput: 'Output',
    usageCompositionCell: '{date} · {tokens} (cache {cache} · fresh {fresh} · output {output})',
    usageDeltaUp: '↑ {value}% vs the 7 days before',
    usageDeltaDown: '↓ {value}% vs the 7 days before',
    usageDeltaFlat: 'the same as the 7 days before',
    usageDeltaPoints: ' points',
    usageDeltaTitle: 'The last 7 days against the 7 days before them',
    planNoSubscription: 'No M Plan subscription (credits only), so there are no usage windows',
    quotaNoticeModels: 'M4, DeepSeek Flash, image and video draw on the weekly allowance only — the 5-hour window does not apply to them. Every other model, M3.1 Flash included, draws on both.',
    quotaNoticeAll: 'Scale: every model draws on the weekly allowance only — the 5-hour window does not apply.',
    displayTitle: 'Display',
    showPill: 'Show the credit balance in the composer',
    showGenerateDock: 'Show the "generate a picture" entry in the composer',
    showPanel: 'Show the console in the sidebar',
    remaining: '{percent}% left',
    pageSubtitle: 'Credits, plan allowance, check-in and image generation',
    starCta: 'Give it a Star',
    diagnosticsTitle: 'Diagnostics',
    diagnosticsHint: 'This section is read-only. Copy it into an issue as it stands; it changes nothing.',
    diagnosticsPluginVersion: 'Plugin version',
    diagnosticsRegion: 'Region',
    diagnosticsHosts: 'Upstream hosts',
    diagnosticsAuthSource: 'Signed in via',
    diagnosticsCatalogSource: 'Catalog source',
    diagnosticsCapability: 'Host capabilities',
    diagnosticsLastError: 'Last upstream error',
    failureCredentials: 'The credential was refused. Sign in to MiniMax Code again on the plugin page.',
    failureParameters: 'The upstream rejected the request parameters. Adjust the prompt or the options and try again.',
    failureSubscription: 'The account holds no plan, so the call was refused. Check whether the M Plan subscription is active.',
    failureQuota: "The allowance is spent. Wait for it to recover, or check the plan's limit windows.",
    failureRateLimited: 'The upstream is throttling. Try again a little later.',
    failureLocal: 'The request never left the plugin, so nothing was spent.',
    failureUpstream: 'The upstream refused the request. Please report the original words below so it can be traced.',
    failureCharged: 'This request may already have been charged for upstream; do not retry it at once.',
    failureUpstreamDetail: 'Upstream words',
    planGeneric: 'M Plan subscription',

    planExpires: 'until {date}',
    planExpiresIn: 'until {date} ({days} days left)',
    resetCardsTitle: 'Reset cards',
    resetCardsCount: '{count} held',
    resetCardGeneric: 'Reset card',
    resetCardExpires: 'until {date}',
    resetCardSourceInner: 'Inner privilege card',
    resetCardSourceRenew: 'Plan renewal card',
    resetCardSourceSignin: 'Check-in card',
    resetCardTriggerManualRenew: 'Manual renewal',
    resetCardReminder: 'Use one to restart the limit window once the allowance is spent',
    resetCardReminderNow: 'The {window} limit is spent — use one to restart it now',
    spendTitle: 'Spending order',
    spendOrder: 'The subscription allowance (five-hour and weekly) is spent first; credits only come into play once it is gone. The upstream fixes that order — the plugin cannot change it.',
    spendFallback: 'Use credits once the allowance is spent',
    spendFallbackHint: 'While this is off, a request that lands after the allowance is gone is refused upstream with error 2067, even when the account still holds credits.',
    spendHighCost: 'Spend paid credits first for pictures and video',
    spendHighCostHint: 'Affects the generation endpoints only. The switch above has to be on first.',
    spendNeedFallback: 'Turn on "Use credits once the allowance is spent" first',
    spendUpdated: 'Updated',
    spendFailed: 'The setting was not updated: {error}',
    spendUnknown: 'Upstream did not say where these switches stand — not knowing is not the same as off, so nothing is ticked.',
    resetTitle: 'Reset the allowance',
    resetHint: 'A reset card is a one-off restart of the allowance. It is gone once spent and it expires, so it is worth picking the one that is about to run out.',
    resetEmpty: 'The account holds no usable reset cards',
    resetAvailable: '{count} available',
    resetCardLine: '{name} · until {date}',
    resetUse: 'Spend this card to reset the allowance',
    resetConfirm: 'Spend this card?',
    resetWorking: 'Resetting…',
    resetDone: 'One reset card was spent and the window was reset',
    resetFailed: 'The reset did not go through: {error}',
    activityTitle: 'Limited-time activity',
    modelsTitle: 'Available models',
    modelRecommended: 'Recommended',
    modelEfforts: 'effort {levels}',
    modelAttachments: 'up to {count} attachments',
    modelImages: 'up to {count} images',
    generateTitle: 'Generate',
    generateImage: 'Image',
    generateVideo: 'Video',
    generatePrompt: 'Describe what you want',
    generateAspect: 'Aspect',
    generateArea: 'Area',
    generateDuration: 'Length',
    generateResolution: 'Resolution',
    generateRatio: 'Aspect',
    generateRun: 'Generate',
    generateRunning: 'Generating…',
    generateVideoRunning: 'Generating the video, about 1–2 minutes…',
    generateImageDone: 'Image ready',
    generateVideoDone: 'Video ready',
    generateDownload: 'Download',
    generateSaved: 'Saved to DSH attachments',
    generateFailed: 'Generation failed',
    generateHint: 'Generation runs on MiniMax\'s open platform with your own account\'s allowance. Images are also stored in DSH\'s attachment store.',
    generateToChat: 'Generate an image',
    generateToChatHint: 'The generated picture is sent as part of this turn.',
    generateSent: 'The picture is on its way to the conversation',
    generateDrafted: 'The picture is in the input box',
    generateSendFailed: 'Could not send it to the conversation; generate on the plugin page and download it instead.',
    generateNoSession: 'The host named no session, so the conversation cannot be located.',
    generateNoSessions: 'The host offers no sessions service, so the conversation cannot be located.',
    generateNoBinding: 'This session is not reachable (the host gave no binding for it).',
    generateNoPrompt: 'This session cannot send messages.',
    generateNoDraft: 'This session cannot hold draft attachments.',
    generateNoInput: 'The input box does not take attachments.',
    generateVideoOpen: 'Open the video',
    generateVideoCancel: 'Cancel',
    generateVideoCancelled: 'Video generation cancelled; the task carries on at MiniMax.',
    generateVideoTimeout: 'The video timed out; check the plugin page for the result.',
    generateDockVideoHint: 'The video is not sent to the conversation; open or download it here.',
    imageOptionsTitle: 'H3 Image Options',
    imageOptionsLabel: 'Aspect {aspect} · {area}',
    imageOptionsHint: 'Applies immediately; override per prompt with --ar 16:9 --2k --n 2.',
    imageOptionsSaveFailed: 'Failed to save image options',
    panel: 'MiniMax Code',
    panelTitle: 'MiniMax Code console',
    panelSubtitle: 'Data is maintained by the plugin itself; this panel only displays and operates it',
    panelBack: 'Back to conversation',
    panelReload: 'Refresh',
    panelUpdating: 'Updating…',
    windowShort: 'Short window',
    windowWeekly: 'Weekly window',
    used: '{percent}% used',
    planUnavailable: 'Limit windows unavailable',
    creditsUnavailable: 'Credit information unavailable',
    spendNeedFallbackShort: 'Enable "Use credits once the allowance is spent" first',
    spendUnknownShort: 'The upstream did not report the switch state',
    resetFail: 'Reset failed: {error}',
    signinWorking: 'Claiming…',
    signinDone: 'Check-in claimed, {points} credits granted',
    signinAlready: 'Already claimed today; nothing was granted',
    signinUnconfirmed: 'The claim was submitted, but the upstream cycle still shows today as unclaimed',
    signinPending: 'This check-in is recorded; no need to claim again. Once the credits reach the ledger, it will be marked as confirmed. Refresh later to check.',
    signinFail: 'Check-in failed: {error}',
    autoUpdated: 'Auto check-in setting updated',
    actionFailed: 'The action did not succeed',
    actionHttp: 'The plugin route answered HTTP {status}',
    actionUnreadable: 'The plugin answered something unreadable',
    actionNetwork: 'The request never reached the plugin route',
    requestFail: 'Action failed: {error}',
    displaySaveFailed: 'The change did not take: {error}',
  }

  const loader = (globalThis as { __ModuleLoader__?: ModuleLoader }).__ModuleLoader__
  if (loader === undefined) return

  loader.load({
    id: BUNDLE_NAME,
    factory(require: (id: string) => unknown) {
      const React = require('react') as {
        createElement: (type: unknown, props?: unknown, ...children: unknown[]) => unknown
        useEffect: (effect: () => (() => void) | void, deps?: unknown[]) => void
        useRef: <T>(initial: T) => { current: T }
        useState: <T>(initial: T) => [T, (next: T) => void]
        useSyncExternalStore: <T>(
          subscribe: (onStoreChange: () => void) => () => void,
          getSnapshot: () => T,
          getServerSnapshot?: () => T,
        ) => T
      }
      const h = React.createElement

      /**
       * The host's client context, once the plugin is applied.
       *
       * The components are closures over the module, not over the context, so
       * this is how they reach the host's services.
       */
      let clientContext: SlotContext | undefined

      /** Format a credit amount without pretending to more precision. */
      function credits(value: number | undefined, digits: number): string {
        if (value === undefined || !Number.isFinite(value)) return '—'
        return value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 })
      }

      /**
       * Format a token count compactly.
       *
       * The counts the upstream writes are already short ("826.14M"), and the
       * same shape is used here so the two never disagree: a number under ten
       * keeps two decimals, a larger one keeps one.
       */
      function tokens(value: number): string {
        if (!Number.isFinite(value)) return '—'
        if (value < 1000) return String(value)
        if (value < 1_000_000) {
          const scaled = value / 1000
          return `${scaled < 10 ? scaled.toFixed(1) : Math.round(scaled)}K`
        }
        if (value < 1_000_000_000) {
          const scaled = value / 1_000_000
          return `${scaled < 10 ? scaled.toFixed(2) : scaled.toFixed(1)}M`
        }
        const scaled = value / 1_000_000_000
        return `${scaled < 10 ? scaled.toFixed(2) : scaled.toFixed(1)}B`
      }

      /** Format a small amount of money. */
      function money(value: number | undefined): string {
        if (value === undefined || !Number.isFinite(value)) return '—'
        if (value === 0) return '0'
        if (value < 0.01) return value.toFixed(4)
        return value.toFixed(2)
      }

      /** Format a date as a short day. */
      function day(value: number | undefined): string {
        if (value === undefined) return '—'
        const date = new Date(value)
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
      }

      /** A day in milliseconds. */
      const DAY_MS = 86_400_000

      /**
       * Read a `YYYY-MM-DD` day as a UTC timestamp.
       *
       * The days of the heatmap are read in UTC on purpose: a day is a day
       * here, and reading it in the viewer's own time zone would move every
       * square one step across the calendar.
       */
      function calendarDay(text: string): number | undefined {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined
        const parsed = Date.parse(`${text}T00:00:00Z`)
        return Number.isFinite(parsed) ? parsed : undefined
      }

      /**
       * The shared status store.
       *
       * One ticker serves every surface, so a second surface costs no extra
       * request. The store starts when the first surface subscribes and stops
       * when the last one leaves.
       */
      const listeners = new Set<(status: StatusDocument | undefined) => void>()
      let snapshot: StatusDocument | undefined
      let timer: ReturnType<typeof setInterval> | undefined
      /**
       * The newest status read.
       *
       * Reads overlap: the poll does not wait for the read before it, and a
       * finished action asks for a fresh status as well. A read that started
       * earlier but lands later describes a state the host has already moved
       * on from, so it is dropped instead of being allowed to put an older
       * answer back — the host's newest word is the one that counts.
       */
      let statusRead = 0

      async function load(): Promise<void> {
        const read = ++statusRead
        try {
          const response = await fetch(STATUS_PATH, { headers: { accept: 'application/json' } })
          if (!response.ok) return
          const document = await response.json() as StatusDocument
          // Out of date: a newer read is already on its way.
          if (read !== statusRead) return
          snapshot = document
          // The display choices come from the host too, but a local choice
          // that is newer than the read keeps its place.
          adoptDisplayValues(document)
          for (const listener of listeners) listener(snapshot)
        } catch {
          // Keep the last value: a failed poll is not worth a blank pill.
        }
      }

      function subscribe(listener: (status: StatusDocument | undefined) => void): () => void {
        listeners.add(listener)
        // A surface that mounts after the first read (for example the pill
        // when the user switches to MiniMax) gets the latest status at once,
        // rather than showing its empty placeholder until the next poll.
        if (snapshot !== undefined) listener(snapshot)
        if (listeners.size === 1) {
          void load()
          timer = setInterval(() => { void load() }, POLL_INTERVAL_MS)
        }
        return () => {
          listeners.delete(listener)
          if (listeners.size === 0 && timer !== undefined) {
            clearInterval(timer)
            timer = undefined
          }
        }
      }

      /** Read the shared status into a component's state. */
      function useStatus(): [StatusDocument | undefined, () => void] {
        const [status, setStatus] = React.useState<StatusDocument | undefined>(undefined)
        React.useEffect(() => subscribe(setStatus), [])
        return [status, () => { void load() }]
      }

      /**
       * The display choices, and the one place they live.
       *
       * Four values decide what the plugin draws: the balance pill, the
       * composer entry, the sidebar console, and the kind of generation that
       * entry starts with. The host keeps them in its own state, but the
       * browser knows a choice before the host has answered it, and a
       * refresh that shows the defaults first is a refresh that contradicts
       * the setting. So the choices are cached in this browser, applied at
       * once, and the host's answer only wins when it is not older than a
       * local choice.
       */
      type DisplayKey = 'showPill' | 'showGenerateDock' | 'showPanel' | 'dockMode'
      type DisplayValue = boolean | 'image' | 'video'

      interface DisplayValues {
        showPill?: boolean
        showGenerateDock?: boolean
        showPanel?: boolean
        dockMode?: 'image' | 'video'
      }

      /** Why the last choice did not take, when it did not. */
      interface DisplayNote {
        /** The locale key of the hint. */
        key: string
        /** The answer that refused the choice, so the reason is the host's own. */
        answer: Record<string, unknown>
      }

      /** The choices as they are drawn now. */
      interface DisplaySnapshot {
        values: DisplayValues
        note: DisplayNote | undefined
      }

      /** What a surface gets: the choices, the hint, and the way to change them. */
      interface DisplayPreferences {
        values: DisplayValues
        note: DisplayNote | undefined
        save: (key: DisplayKey, value: boolean | 'image' | 'video') => void
      }

      /** Where the cached choices live. */
      const DISPLAY_CACHE_KEY = `${NAMESPACE}.display`

      /** The action each choice is saved through. */
      const DISPLAY_ACTIONS: Record<DisplayKey, string> = {
        showPill: 'pillVisible',
        showGenerateDock: 'dockVisible',
        showPanel: 'panelVisible',
        dockMode: 'dockMode',
      }

      /** The storage this browser offers, when it offers one at all. */
      function displayStorage(): Storage | undefined {
        try {
          // Reading the property itself can throw: a browser that refuses
          // storage (a blocked frame, private mode) throws on the access
          // rather than handing back nothing.
          const scope = globalThis as { localStorage?: Storage }
          const storage = scope.localStorage
          return storage === undefined || storage === null ? undefined : storage
        } catch {
          return undefined
        }
      }

      /**
       * The cached choices, when there are any that can be trusted.
       *
       * A cache is a convenience, not a fact: a storage that is missing,
       * disabled or full, a value that is not JSON, and a value of the wrong
       * type all mean the same thing — there is no cache. Nothing here
       * throws into the page.
       */
      function readDisplayCache(): DisplayValues {
        const storage = displayStorage()
        if (storage === undefined) return {}
        try {
          const raw = storage.getItem(DISPLAY_CACHE_KEY)
          if (typeof raw !== 'string' || raw.length === 0) return {}
          const parsed = JSON.parse(raw) as unknown
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
          const record = parsed as Record<string, unknown>
          const values: DisplayValues = {}
          if (typeof record.showPill === 'boolean') values.showPill = record.showPill
          if (typeof record.showGenerateDock === 'boolean') values.showGenerateDock = record.showGenerateDock
          if (typeof record.showPanel === 'boolean') values.showPanel = record.showPanel
          if (record.dockMode === 'image' || record.dockMode === 'video') values.dockMode = record.dockMode
          return values
        } catch {
          return {}
        }
      }

      /** Write the choices back, when the browser lets us. */
      function writeDisplayCache(values: DisplayValues): void {
        const storage = displayStorage()
        if (storage === undefined) return
        try {
          const record: Record<string, unknown> = {}
          if (typeof values.showPill === 'boolean') record.showPill = values.showPill
          if (typeof values.showGenerateDock === 'boolean') record.showGenerateDock = values.showGenerateDock
          if (typeof values.showPanel === 'boolean') record.showPanel = values.showPanel
          if (values.dockMode === 'image' || values.dockMode === 'video') record.dockMode = values.dockMode
          storage.setItem(DISPLAY_CACHE_KEY, JSON.stringify(record))
        } catch {
          // A storage that refuses the write (private mode, a full quota)
          // costs the cache, not the setting.
        }
      }

      /** The choices as they are drawn now, seeded from the cache. */
      const displayValues: DisplayValues = readDisplayCache()
      /** The choices the host last confirmed; a refusal puts these back. */
      const displayConfirmed: DisplayValues = { ...displayValues }
      /**
       * The choices this browser has made.
       *
       * A choice made here is newer than anything the host has said: the
       * host only learns of it through the request that carries it, and a
       * read that is already on its way describes a state the person has
       * moved on from. So once a choice has been made here, the host's word
       * about that choice no longer replaces it.
       */
      const displayTouched = new Set<DisplayKey>()
      /** The choices still waiting to be sent. */
      const displayPending = new Map<DisplayKey, DisplayValue>()
      /** The choices whose request is on its way. */
      const displayInFlight = new Set<DisplayKey>()
      /** Why the last choice did not take, when it did not. */
      let displayNote: DisplayNote | undefined
      /** The surfaces that draw the choices. */
      const displayListeners = new Set<(snapshot: DisplaySnapshot) => void>()
      /** The surfaces that only need to know that something changed. */
      const displayWatchers = new Set<() => void>()

      /** The snapshot as it is now, and the one a surface reads. */
      let displaySnapshotCache: DisplaySnapshot | undefined

      function displaySnapshot(): DisplaySnapshot {
        // The same object until something changes: a snapshot that changed
        // identity on every read would ask React to draw again for ever.
        if (displaySnapshotCache === undefined) {
          displaySnapshotCache = { values: { ...displayValues }, note: displayNote }
        }
        return displaySnapshotCache
      }

      function notifyDisplay(): void {
        displaySnapshotCache = undefined
        const snapshot = displaySnapshot()
        for (const listener of [...displayListeners]) listener(snapshot)
        for (const watcher of [...displayWatchers]) watcher()
      }

      function subscribeDisplay(listener: (snapshot: DisplaySnapshot) => void): () => void {
        displayListeners.add(listener)
        return () => { displayListeners.delete(listener) }
      }

      /** Watch the choices without drawing them. */
      function subscribeDisplayWatcher(watcher: () => void): () => void {
        displayWatchers.add(watcher)
        return () => { displayWatchers.delete(watcher) }
      }

      /**
       * Take the host's choices, unless a local choice is newer.
       *
       * The host is the source of truth for a choice nobody has made here:
       * a fresh browser takes the host's word as it stands. A choice made
       * in this browser is newer than the host's word, whether that word
       * arrived before the choice or after it — a late read must not put
       * back a setting the person has just moved.
       */
      function adoptDisplayValues(status: StatusDocument): void {
        let changed = false
        if (status.showPill !== undefined && !displayTouched.has('showPill') && displayValues.showPill !== status.showPill) {
          displayValues.showPill = status.showPill
          displayConfirmed.showPill = status.showPill
          changed = true
        }
        if (status.showGenerateDock !== undefined && !displayTouched.has('showGenerateDock') && displayValues.showGenerateDock !== status.showGenerateDock) {
          displayValues.showGenerateDock = status.showGenerateDock
          displayConfirmed.showGenerateDock = status.showGenerateDock
          changed = true
        }
        if (status.showPanel !== undefined && !displayTouched.has('showPanel') && displayValues.showPanel !== status.showPanel) {
          displayValues.showPanel = status.showPanel
          displayConfirmed.showPanel = status.showPanel
          changed = true
        }
        if (status.dockMode !== undefined && !displayTouched.has('dockMode') && displayValues.dockMode !== status.dockMode) {
          displayValues.dockMode = status.dockMode
          displayConfirmed.dockMode = status.dockMode
          changed = true
        }
        if (!changed) return
        writeDisplayCache(displayValues)
        notifyDisplay()
      }

      /** The body each choice is sent in. */
      function displayBody(key: DisplayKey, value: DisplayValue): Record<string, unknown> {
        // The mode is the one choice the route names differently.
        return key === 'dockMode' ? { mode: value } : { [key]: value }
      }

      /**
       * Change a choice: it takes effect at once, and the host is asked to
       * keep it.
       */
      function saveDisplayPreference(key: DisplayKey, value: boolean | 'image' | 'video'): void {
        if (key === 'dockMode') {
          if (value !== 'image' && value !== 'video') return
          displayValues.dockMode = value
        } else {
          if (typeof value !== 'boolean') return
          if (key === 'showPill') displayValues.showPill = value
          else if (key === 'showGenerateDock') displayValues.showGenerateDock = value
          else displayValues.showPanel = value
        }
        // The choice is this browser's now: the person who pressed the
        // switch must not wait for a round trip to see it.
        displayTouched.add(key)
        displayPending.set(key, value)
        displayNote = undefined
        writeDisplayCache(displayValues)
        notifyDisplay()
        scheduleDisplaySaves()
      }

      /**
       * Send the choices that are waiting, and only the latest of them.
       *
       * Two presses in a row are one intent, not two: the first one is
       * already on its way out when the second arrives, and only the last
       * choice is worth persisting. Deferring the send to the end of the
       * current turn lets the second press replace the first before it
       * leaves.
       */
      let displaySaveScheduled = false
      function scheduleDisplaySaves(): void {
        if (displaySaveScheduled) return
        displaySaveScheduled = true
        void Promise.resolve().then(() => {
          displaySaveScheduled = false
          void sendDisplaySaves()
        })
      }

      async function sendDisplaySaves(): Promise<void> {
        for (const [key, value] of [...displayPending]) {
          // A choice whose request is still on its way waits: its own
          // answer decides whether it took.
          if (displayInFlight.has(key)) continue
          displayPending.delete(key)
          displayInFlight.add(key)
          void sendDisplayChoice(key, value)
        }
      }

      async function sendDisplayChoice(key: DisplayKey, value: DisplayValue): Promise<void> {
        const answer = await act(DISPLAY_ACTIONS[key], displayBody(key, value))
        displayInFlight.delete(key)
        const waiting = displayPending.has(key)
        if (answer.ok === true) {
          // The host has it now.
          setDisplayConfirmed(key, value)
        } else if (!waiting) {
          // Nothing newer is waiting, so this choice did not take: the last
          // one the host confirmed comes back, and the page says why.
          restoreDisplayValue(key)
          displayNote = { key: 'displaySaveFailed', answer }
        }
        writeDisplayCache(displayValues)
        notifyDisplay()
        if (displayPending.size > 0) void sendDisplaySaves()
      }

      function setDisplayConfirmed(key: DisplayKey, value: DisplayValue): void {
        if (key === 'dockMode') {
          if (value === 'image' || value === 'video') displayConfirmed.dockMode = value
          return
        }
        if (typeof value !== 'boolean') return
        if (key === 'showPill') displayConfirmed.showPill = value
        else if (key === 'showGenerateDock') displayConfirmed.showGenerateDock = value
        else displayConfirmed.showPanel = value
      }

      /** Put back the last value the host confirmed. */
      function restoreDisplayValue(key: DisplayKey): void {
        if (key === 'showPill') displayValues.showPill = displayConfirmed.showPill
        else if (key === 'showGenerateDock') displayValues.showGenerateDock = displayConfirmed.showGenerateDock
        else if (key === 'showPanel') displayValues.showPanel = displayConfirmed.showPanel
        else displayValues.dockMode = displayConfirmed.dockMode
        // The rollback is a choice of its own, and the key is already
        // marked as touched: a read that went out before it must not undo
        // it either.
      }

      /**
       * The display choices, as they are now, and the way to change them.
       *
       * The store lives outside React on purpose: the page, the gates and
       * the dock all read the same choices, and a change made in one of
       * them has to show in the others.
       */
      function useDisplayPreferences(): DisplayPreferences {
        // A store rather than a piece of state: the page, the gates and the
        // dock all read the same choices, and a hook of the component's own
        // would take a slot of its own, which moves the hooks that follow it
        // out of place.
        const snapshot = React.useSyncExternalStore(subscribeDisplay, displaySnapshot)
        return { values: snapshot.values, note: snapshot.note, save: saveDisplayPreference }
      }

      /** A row of label and value. */
      function row(label: string, value: string): unknown {
        return h('div', { style: rowStyle }, h('span', null, label), h('span', null, value))
      }

      /**
       * The expiry rows, shared by the pill's detail and the page card.
       *
       * The label names the window the count actually covers, and the value
       * carries only the amount: when the lot falls due is the next row's
       * business, not a suffix on this one.
       */
      function expiryRows(t: (key: string, params?: Record<string, unknown>) => string, credits_?: StatusDocument['credits']): unknown[] {
        if (credits_ === undefined) return []
        const expiring = credits_.expiring ?? 0
        const next = credits_.nextExpiryAtMs
        return [
          h('div', { style: rowStyle },
            h('span', null, t('expiring3d')),
            h('span', { style: expiring > 0 ? warnStyle : undefined },
              expiring > 0 ? t('expiringAmount', { amount: credits(expiring, 2) }) : t('expiringNone'))),
          next !== undefined ? row(t('nextExpiry'), day(next)) : null,
        ]
      }

      /**
       * A countdown to a window reset, coarse on purpose: minutes below an
       * hour, hours and minutes below a day, days and hours beyond. It is
       * computed at render time, so it is as fresh as the last status read.
       */
      function countdown(resetAtMs: number): string {
        const minutes = Math.max(0, Math.ceil((resetAtMs - Date.now()) / 60_000))
        if (minutes < 60) return `${minutes}m`
        if (minutes < 1_440) return `${Math.floor(minutes / 60)}h${minutes % 60}m`
        return `${Math.floor(minutes / 1_440)}d${Math.floor((minutes % 1_440) / 60)}h`
      }

      /**
       * The length of a window, as the server defines it.
       *
       * The window's own edges give the length, so the label follows the plan
       * instead of the plan's terms today: five hours today reads "5h", and a
       * plan that moved to a three-hour window reads "3h" without a code
       * change. Only the word around it is translated.
       */
      function windowLabel(window: { startAtMs: number; resetAtMs: number }): string {
        const minutes = Math.max(1, Math.round((window.resetAtMs - window.startAtMs) / 60_000))
        if (minutes >= 1_440) return `${Math.round(minutes / 1_440)}d`
        if (minutes >= 60) {
          const hours = minutes / 60
          return Number.isInteger(hours) ? `${hours}h` : `${Math.floor(hours)}h${minutes % 60}m`
        }
        return `${minutes}m`
      }

      /**
       * What a window still has, as a whole percent and never below zero.
       *
       * The upstream reports the share already used, and what is left is the
       * number most people are looking for, so it is derived here once rather
       * than in every place that shows a window.
       */
      function remainingPercent(usedPercent: number): number {
        return Math.max(0, 100 - Math.round(usedPercent))
      }

      /**
       * Where a reset card came from, said in words.
       *
       * The upstream names the source in its own codes (`mcode_inner_privilege`,
       * `mplan_renew_new_year`). A card that has no label of its own would
       * otherwise be named by that code, which tells the reader nothing; the
       * codes the plugin knows are said in words instead, and one it does not
       * know is left out rather than shown raw.
       */
      function resetCardSourceName(
        t: (key: string, params?: Record<string, unknown>) => string,
        sourceType: string | undefined,
      ): string | undefined {
        if (sourceType === undefined) return undefined
        switch (sourceType) {
          case 'mcode_inner_privilege': return t('resetCardSourceInner')
          case 'mplan_renew_new_year': return t('resetCardSourceRenew')
          case 'mcode_signin': return t('resetCardSourceSignin')
          default: return undefined
        }
      }

      /**
       * What issued a reset card, said in words.
       *
       * The upstream sends this as a code beside its own label
       * (`manual_renew`). The code says nothing to a reader, so the ones the
       * plugin knows are said in words, and one it does not know is left out
       * rather than shown raw.
       */
      function resetCardTriggerName(
        t: (key: string, params?: Record<string, unknown>) => string,
        trigger: string | undefined,
      ): string | undefined {
        if (trigger === undefined) return undefined
        switch (trigger) {
          case 'manual_renew': return t('resetCardTriggerManualRenew')
          default: return undefined
        }
      }

      /**
       * A reset card's name, in one line.
       *
       * The upstream's own label comes first, because it says why the card
       * was issued. A card with no label falls back to its source, and a
       * card with neither is named by the plugin. The trigger is appended
       * when the upstream sent one, because it tells the reader how the card
       * came to be — a renewal that was asked for says something a renewal
       * that was automatic does not.
       */
      function resetCardName(
        t: (key: string, params?: Record<string, unknown>) => string,
        card: { label?: string; sourceType?: string; trigger?: string },
      ): string {
        const name = card.label
          ?? resetCardSourceName(t, card.sourceType)
          ?? card.sourceType
          ?? t('resetCardGeneric')
        const trigger = resetCardTriggerName(t, card.trigger)
        return trigger === undefined ? name : `${name} · ${trigger}`
      }

      /**
       * The plan's two rolling usage windows, shared by the pill's detail and
       * the page card.
       *
       * The percent sits on the right with the reset countdown in
       * parentheses, and the window length is derived from the window itself
       * rather than written into the label: the plan's terms have changed
       * before, and the display should follow whatever the server says.
       */
      function rateLimitRows(t: (key: string, params?: Record<string, unknown>) => string, rateLimit?: StatusDocument['rateLimit']): unknown[] {
        if (rateLimit === undefined || rateLimit.state !== 'ok') return []
        if (rateLimit.interval === undefined || rateLimit.weekly === undefined) return []
        return [
          row(t('usageWindow', { duration: windowLabel(rateLimit.interval) }), `${rateLimit.interval.usedPercent}%(${t('resetIn', { duration: countdown(rateLimit.interval.resetAtMs) })})`),
          // The weekly window is the one the allowance is really spent from,
          // so its row also says what is left.
          row(t('usageWindow', { duration: windowLabel(rateLimit.weekly) }), `${rateLimit.weekly.usedPercent}%(${t('resetIn', { duration: countdown(rateLimit.weekly.resetAtMs) })}) · ${t('remaining', { percent: remainingPercent(rateLimit.weekly.usedPercent) })}`),
        ]
      }

      /**
       * The account's own usage history, as label lines.
       *
       * This is not the token count of this host — the pill reports that
       * separately — but the account's days, consumption and standing, which
       * is what the upstream knows and nobody else does. It belongs to the
       * page card only, laid out in two columns.
       */
      function usageProfileRows(t: (key: string, params?: Record<string, unknown>) => string, profile?: StatusDocument['usageProfile']): string[] {
        if (profile === undefined || profile.state !== 'ok') return []
        const lines: string[] = []
        if (profile.consecutiveDays !== undefined && profile.consecutiveDays > 0) {
          lines.push(t('usageStreak', { days: profile.consecutiveDays }))
        }
        if (profile.activeDays !== undefined) {
          lines.push(t('usageActiveDays', { active: profile.activeDays, total: profile.totalDays ?? '' }))
        }
        if (profile.totalTokenConsumed !== undefined) {
          lines.push(t('usageTotalTokens', { count: profile.totalTokenConsumed }))
        }
        if (profile.rankingPercent !== undefined) {
          lines.push(t('usageRanking', { percent: profile.rankingPercent.toFixed(1) }))
        }
        if (profile.mostActiveDay?.date !== undefined) {
          lines.push(t('usageBestDay', { date: profile.mostActiveDay.date }))
        }
        return lines
      }

      /**
       * The account's dated daily series, ready to draw.
       *
       * The upstream's dated rows carry only the days that saw something, so
       * the window is rebuilt here: every day between the first and the last
       * one the upstream knows about has a row, and a day without a row
       * counts as a day without usage.
       */
      interface UsageDay {
        /** What the day spent. */
        tokens: number
        /** The part of the day that came out of the cache. */
        cacheTokens?: number
        /** The part of the day that was read as fresh input. */
        freshTokens?: number
        /** The part of the day that was written as output. */
        outputTokens?: number
      }

      function usageSeries(profile: StatusDocument['usageProfile']): {
        byDate: Map<string, UsageDay>
        from: number
        to: number
      } | undefined {
        const series = profile?.state === 'ok' ? profile.dailyUsage : undefined
        if (series === undefined || series.days.length === 0) return undefined
        const from = calendarDay(series.from)
        const to = calendarDay(series.to)
        if (from === undefined || to === undefined) return undefined
        return {
          byDate: new Map(series.days.map(day => [
            day.date,
            {
              tokens: day.tokens,
              ...day.cacheTokens === undefined ? {} : { cacheTokens: day.cacheTokens },
              ...day.freshTokens === undefined ? {} : { freshTokens: day.freshTokens },
              ...day.outputTokens === undefined ? {} : { outputTokens: day.outputTokens },
            },
          ])),
          from,
          to,
        }
      }

      /**
       * The shades of the charts, cut from the days that saw something.
       *
       * The cut points are quantiles of the used days rather than shares of
       * the busiest day: measured against the busiest day alone every
       * ordinary day would end up the same pale shade, and the chart would
       * say nothing.
       */
      function usageThresholds(used: number[]): { low: number; mid: number; high: number } {
        const sorted = [...used].sort((a, b) => a - b)
        const quantile = (fraction: number): number => {
          if (sorted.length === 0) return 0
          const at = Math.min(sorted.length - 1, Math.floor(fraction * (sorted.length - 1)))
          return sorted[at]!
        }
        return { low: quantile(0.25), mid: quantile(0.5), high: quantile(0.75) }
      }

      /** The shade of one day, from the day's own count. */
      function usageLevel(count: number, thresholds: { low: number; mid: number; high: number }): number {
        if (count <= 0) return 0
        if (count > thresholds.high) return 4
        if (count > thresholds.mid) return 3
        if (count > thresholds.low) return 2
        return 1
      }

      /**
       * The window of days the charts draw, one row per day.
       *
       * The window keeps its last days, so every chart ends at the newest day
       * the upstream knows about, and a window that reaches further back than
       * the account did is cut back to the account's own first day.
       */
      function usageRows(
        profile: StatusDocument['usageProfile'],
        days: number,
      ): { rows: { date: string; tokens: number; level: number; day: UsageDay }[] } | undefined {
        const series = usageSeries(profile)
        if (series === undefined) return undefined
        const { byDate, from, to } = series
        const used: number[] = []
        for (const value of byDate.values()) if (value.tokens > 0) used.push(value.tokens)
        const thresholds = usageThresholds(used)
        const start = Math.max(from, to - (Math.max(1, days) - 1) * DAY_MS)
        const dayCount = Math.round((to - start) / DAY_MS) + 1
        const rows: { date: string; tokens: number; level: number; day: UsageDay }[] = []
        for (let index = 0; index < dayCount; index += 1) {
          const date = new Date(start + index * DAY_MS).toISOString().slice(0, 10)
          const day = byDate.get(date) ?? { tokens: 0 }
          rows.push({ date, tokens: day.tokens, level: usageLevel(day.tokens, thresholds), day })
        }
        return { rows }
      }

      /**
       * The account's daily token usage, drawn as a heatmap.
       *
       * One column per week and one row per weekday, the way the upstream
       * draws its own chart: a run of squares that says at a glance when the
       * account was busy and when it was quiet. The shade of a square is the
       * day's own share of the window's ordinary days rather than of its
       * busiest one — measured against the busiest day alone, every ordinary
       * day would end up the same pale shade and the chart would say nothing.
       *
       * The window can be shortened for the surfaces with less room: the
       * console and the pill's popover show the last few weeks, the plugin
       * page the whole year. The squares carry their day and their count in
       * the tooltip, so a mouse is enough to read one of them.
       */
      function usageHeatmap(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
        options: { weeks?: number; cell?: number; gap?: number; fluid?: boolean } = {},
      ): unknown {
        const series = usageSeries(profile)
        if (series === undefined) return null
        const { byDate, from, to } = series
        const cell = options.cell ?? 10
        const gap = options.gap ?? 3
        const fluid = options.fluid === true
        const weeks = options.weeks
        // A shortened window keeps its last weeks, so the chart always ends
        // at the newest day the upstream knows about.
        const start = weeks === undefined
          ? from
          : Math.max(from, to - (weeks * 7 - 1) * DAY_MS)
        const dayCount = Math.round((to - start) / DAY_MS) + 1
        const squares: { date: string; tokens: number; level: number }[] = []
        const used: number[] = []
        for (const value of byDate.values()) if (value.tokens > 0) used.push(value.tokens)
        const thresholds = usageThresholds(used)
        for (let index = 0; index < dayCount; index += 1) {
          const date = new Date(start + index * DAY_MS).toISOString().slice(0, 10)
          const count = byDate.get(date)?.tokens ?? 0
          squares.push({ date, tokens: count, level: usageLevel(count, thresholds) })
        }
        // A week is a column, so the window's first day may sit further down
        // its own column: those squares above it are the days of that week
        // that fall outside the window.
        const leading = new Date(start).getUTCDay()
        const columns = Math.ceil((leading + dayCount) / 7)
        const monthLabels: { column: number; text: string }[] = []
        const monthCursor = new Date(start)
        monthCursor.setUTCDate(1)
        monthCursor.setUTCHours(0, 0, 0, 0)
        while (monthCursor.getTime() <= to) {
          const dayIndex = Math.round((monthCursor.getTime() - start) / DAY_MS)
          // The first month of the window is named in the window's first
          // column even when its first day lies just before the window: the
          // label belongs to the month the window opens in, not to a day that
          // is not drawn at all.
          const column = dayIndex < 0 ? 0 : Math.floor((leading + dayIndex) / 7)
          const previous = monthLabels[monthLabels.length - 1]
          // Two months that start in the same column would write over each
          // other, so the second one is left out.
          if (previous === undefined || column > previous.column) {
            monthLabels.push({
              column,
              text: t('usageHeatmapMonth', { month: monthCursor.getUTCMonth() + 1 }),
            })
          }
          monthCursor.setUTCMonth(monthCursor.getUTCMonth() + 1)
        }
        // The squares and the month names share one column template, so a
        // name always sits over the week it names. The fluid layout shares
        // the width the card has, and every square keeps its shape through
        // its own ratio; the fixed layout measures the columns in pixels,
        // and the card scrolls sideways when they do not fit.
        const columnTemplate = fluid
          ? `repeat(${columns}, minmax(0, 1fr))`
          : `repeat(${columns}, ${cell}px)`
        const cellStyle = fluid
          ? { ...heatmapCellStyle, width: '100%', height: 'auto', aspectRatio: '1 / 1' }
          : { ...heatmapCellStyle, width: `${cell}px`, height: `${cell}px` }
        const gridStyle = {
          ...heatmapGridStyle,
          gridTemplateRows: fluid ? 'repeat(7, auto)' : `repeat(7, ${cell}px)`,
          gridTemplateColumns: columnTemplate,
          gap: `${gap}px`,
        }
        const monthsStyle = {
          ...heatmapMonthsStyle,
          gridTemplateColumns: columnTemplate,
          gap: `${gap}px`,
        }
        const range = `${new Date(start).toISOString().slice(0, 10)} – ${new Date(to).toISOString().slice(0, 10)}`
        return h('div', { style: { ...heatmapWrapStyle, overflowX: fluid ? 'visible' : 'auto' }, 'data-minimax-heatmap': true },
          h('div', { style: monthsStyle },
            ...monthLabels.map(label => h('span', {
              key: `month-${label.column}`,
              style: { gridColumnStart: label.column + 1 },
            }, label.text))),
          h('div', { style: gridStyle },
            ...Array.from({ length: leading }, (_unused, index) =>
              h('div', { key: `pad-${index}`, style: { ...cellStyle, background: 'transparent' } })),
            ...squares.map(square => h('div', {
              key: square.date,
              style: { ...cellStyle, background: heatmapLevels[square.level] },
              title: t('usageHeatmapCell', { date: square.date, tokens: tokens(square.tokens) }),
              'data-minimax-heatmap-day': square.date,
            }))),
          h('div', { style: heatmapLegendStyle },
            h('span', null, t('usageHeatmapLess')),
            ...heatmapLevels.map((color, index) => h('span', {
              key: `level-${index}`,
              style: { ...cellStyle, width: '9px', height: '9px', background: color },
            })),
            h('span', null, t('usageHeatmapMore')),
            h('span', { style: { marginLeft: 'auto' } }, range)),
        )
      }

      /**
       * The heatmap, with a title of its own.
       *
       * A block of its own rather than a row inside another box, so the same
       * picture can be placed where it has room — the plugin page — and
       * where it has little — the console, the pill's popover.
       */
      function usageHeatmapBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
        options: { weeks?: number; cell?: number; gap?: number; fluid?: boolean } = {},
      ): unknown {
        const heatmap = usageHeatmap(t, profile, options)
        if (heatmap === null) return null
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage-heatmap': true },
          h('div', { style: boxTitleStyle }, t('usageHeatmapTitle')),
          heatmap,
        )
      }

      /**
       * The daily usage as a bar chart.
       *
       * A bar a day: the height says how much the day used and the shade says
       * how much of an ordinary day that is, so the shape of the window reads
       * at a glance and the bars fill the width they are given instead of
       * huddling in one corner. The exact count of a bar is in its tooltip,
       * and the numbers themselves are written out by `usageDailyNumbers`.
       */
      function usageDailyBars(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
        options: { days?: number } = {},
      ): unknown {
        const window = usageRows(profile, options.days ?? 30)
        if (window === undefined) return null
        const { rows } = window
        const peak = rows.reduce((max, row) => Math.max(max, row.tokens), 0)
        const total = rows.reduce((sum, row) => sum + row.tokens, 0)
        const average = rows.length > 0 ? total / rows.length : 0
        // Each day is drawn as the three parts its tokens came from, stacked:
        // the cached ones, the fresh ones and the output. The three together
        // are the day's own total, so the bar says how the day was spent and
        // not only how much.
        const partsOf = (row: { tokens: number; day: UsageDay }): {
          key: string
          value: number
          color: string
        }[] => {
          const { cacheTokens, freshTokens, outputTokens } = row.day
          if (cacheTokens === undefined && freshTokens === undefined && outputTokens === undefined) return []
          const parts: { key: string; value: number; color: string }[] = []
          if (cacheTokens !== undefined && cacheTokens > 0) {
            parts.push({ key: 'cache', value: cacheTokens, color: usageCompositionColors.cache })
          }
          if (freshTokens !== undefined && freshTokens > 0) {
            parts.push({ key: 'fresh', value: freshTokens, color: usageCompositionColors.fresh })
          }
          if (outputTokens !== undefined && outputTokens > 0) {
            parts.push({ key: 'output', value: outputTokens, color: usageCompositionColors.output })
          }
          return parts
        }
        // The axis names a month where the month starts, and every few days
        // otherwise, so that the names cannot write over each other.
        const step = Math.max(1, Math.ceil(rows.length / 8))
        const labels: (string | undefined)[] = []
        let lastMonth = -1
        for (let index = 0; index < rows.length; index += 1) {
          const row = rows[index]!
          const month = Number(row.date.slice(5, 7))
          if (month !== lastMonth) {
            lastMonth = month
            labels.push(t('usageHeatmapMonth', { month }))
            continue
          }
          labels.push(index % step === 0 ? String(Number(row.date.slice(8, 10))) : undefined)
        }
        const range = rows.length > 0
          ? `${rows[0]!.date} – ${rows[rows.length - 1]!.date}`
          : ''
        const composed = rows.filter(row => partsOf(row).length > 0).length
        return h('div', { style: { ...usageBarsStyle }, 'data-minimax-usage-bars': true },
          h('div', { style: usageBarsPlotStyle },
            ...rows.map(row => {
              const height = row.tokens > 0
                ? Math.max(4, Math.round((row.tokens / Math.max(peak, 1)) * usageBarPlotHeight))
                : 2
              const parts = partsOf(row)
              const sum = parts.reduce((count, part) => count + part.value, 0)
              const title = parts.length === 0
                ? t('usageHeatmapCell', { date: row.date, tokens: tokens(row.tokens) })
                : t('usageCompositionCell', {
                  date: row.date,
                  tokens: tokens(row.tokens),
                  cache: tokens(row.day.cacheTokens ?? 0),
                  fresh: tokens(row.day.freshTokens ?? 0),
                  output: tokens(row.day.outputTokens ?? 0),
                })
              return h('div', {
                key: `bar-${row.date}`,
                style: usageBarSlotStyle,
                title,
                'data-minimax-usage-bar': row.date,
              },
                h('div', {
                  style: {
                    ...usageBarStyle,
                    height: `${height}px`,
                    background: parts.length === 0 ? heatmapLevels[row.level] : 'transparent',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-end',
                    overflow: 'hidden',
                  },
                  'data-minimax-usage-bar-parts': parts.length,
                },
                ...parts.map(part => h('div', {
                  key: `part-${part.key}`,
                  style: {
                    height: `${sum > 0 ? Math.max(1, Math.round((part.value / sum) * height)) : 0}px`,
                    background: part.color,
                  },
                  'data-minimax-usage-part': part.key,
                }))))
            })),
          h('div', { style: usageBarsAxisStyle },
            ...labels.map((label, index) => h('span', {
              key: `axis-${index}`,
              style: usageBarsAxisLabelStyle,
            }, label ?? ''))),
          composed > 0
            ? h('div', { style: usageCompositionLegendStyle, 'data-minimax-usage-legend': true },
              ...([
                ['cache', usageCompositionColors.cache, t('usageCompositionCache')],
                ['fresh', usageCompositionColors.fresh, t('usageCompositionFresh')],
                ['output', usageCompositionColors.output, t('usageCompositionOutput')],
              ] as const).map(([key, color, label]) => h('span', {
                key: `legend-${key}`,
                style: usageCompositionChipStyle,
              },
                h('span', { style: { ...usageCompositionSwatchStyle, background: color } }),
                h('span', null, label))),
              h('span', { style: { marginLeft: 'auto' } },
                t('usageDailyAverage', { tokens: tokens(Math.round(average)) }),
                ' · ',
                t('usageDailyPeak', { tokens: tokens(peak) })),
              h('span', null, range))
            : h('div', { style: heatmapLegendStyle },
              h('span', null, t('usageHeatmapLess')),
              ...heatmapLevels.map((color, index) => h('span', {
                key: `level-${index}`,
                style: { ...heatmapCellStyle, width: '9px', height: '9px', background: color },
              })),
              h('span', null, t('usageHeatmapMore')),
              h('span', { style: { marginLeft: 'auto' } },
                t('usageDailyAverage', { tokens: tokens(Math.round(average)) }),
                ' · ',
                t('usageDailyPeak', { tokens: tokens(peak) })),
              h('span', null, range)),
        )
      }

      /**
       * The daily usage as a list of numbers.
       *
       * The chart says how much, this says exactly how much: one line a day,
       * newest first, the shade of the day beside the number so the list and
       * the chart can be read together. The columns are laid out by the
       * browser, so the list fits the width it is given — a wide console
       * shows many days side by side, a narrow one stacks them.
       */
      function usageDailyNumbers(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
        options: { days?: number } = {},
      ): unknown {
        const window = usageRows(profile, options.days ?? 30)
        if (window === undefined) return null
        const rows = [...window.rows].reverse()
        return h('div', { style: usageNumbersStyle, 'data-minimax-usage-days': true },
          ...rows.map(row => h('div', {
            key: `day-${row.date}`,
            style: usageNumberRowStyle,
            title: t('usageHeatmapCell', { date: row.date, tokens: tokens(row.tokens) }),
            'data-minimax-usage-day': row.date,
          },
            h('span', { style: usageNumberDateStyle }, row.date.slice(5)),
            h('span', { style: { ...usageNumberSwatchStyle, background: heatmapLevels[row.level] } }),
            h('span', { style: usageNumberValueStyle },
              row.tokens > 0 ? tokens(row.tokens) : t('usageDailyNone')))),
        )
      }

      /**
       * The daily usage, with a title of its own.
       *
       * A block of its own rather than a row inside another box, so the same
       * chart can be placed where it has room — the console — and where it has
       * little — the plugin page.
       */
      function usageDailyBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
        options: { days?: number; chart?: boolean; list?: boolean } = {},
      ): unknown {
        const days = options.days ?? 30
        const chart = options.chart === false ? null : usageDailyBars(t, profile, { days })
        const list = options.list === false ? null : usageDailyNumbers(t, profile, { days })
        if (chart === null && list === null) return null
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage-daily': true },
          h('div', { style: boxTitleStyle }, t('usageDailyTitle', { days })),
          chart,
          list,
        )
      }

      /**
       * How the last seven days compare with the seven days before them.
       *
       * Two numbers are worth the comparison: what the days spent, and the
       * share of it that came out of the cache. A window with nothing in it
       * has nothing to compare against, so no delta is reported for it — a
       * rise from nothing is not a rise.
       */
      function usageDelta(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
      ): {
        tokens?: { text: string; tone: 'up' | 'down' | 'flat'; title: string }
        cache?: { text: string; tone: 'up' | 'down' | 'flat'; title: string }
      } | undefined {
        const series = usageSeries(profile)
        if (series === undefined) return undefined
        const { byDate, to } = series
        const window = (offset: number): { tokens: number; cache: number; fresh: number } => {
          let tokens = 0
          let cache = 0
          let fresh = 0
          for (let index = 0; index < 7; index += 1) {
            const date = new Date(to - (offset + index) * DAY_MS).toISOString().slice(0, 10)
            const day = byDate.get(date)
            if (day === undefined) continue
            tokens += day.tokens
            cache += day.cacheTokens ?? 0
            fresh += day.freshTokens ?? 0
          }
          return { tokens, cache, fresh }
        }
        const last = window(0)
        const previous = window(7)
        const result: {
          tokens?: { text: string; tone: 'up' | 'down' | 'flat'; title: string }
          cache?: { text: string; tone: 'up' | 'down' | 'flat'; title: string }
        } = {}
        if (previous.tokens > 0 && last.tokens > 0) {
          const percent = ((last.tokens - previous.tokens) / previous.tokens) * 100
          result.tokens = {
            text: percent > 0.5
              ? t('usageDeltaUp', { value: percent.toFixed(0) })
              : percent < -0.5
                ? t('usageDeltaDown', { value: Math.abs(percent).toFixed(0) })
                : t('usageDeltaFlat'),
            tone: percent > 0.5 ? 'up' : percent < -0.5 ? 'down' : 'flat',
            title: t('usageDeltaTitle'),
          }
        }
        const lastRate = last.cache + last.fresh > 0
          ? (last.cache / (last.cache + last.fresh)) * 100
          : undefined
        const previousRate = previous.cache + previous.fresh > 0
          ? (previous.cache / (previous.cache + previous.fresh)) * 100
          : undefined
        if (lastRate !== undefined && previousRate !== undefined) {
          const points = lastRate - previousRate
          result.cache = {
            text: Math.abs(points) < 0.05
              ? t('usageDeltaFlat')
              : `${points > 0 ? '+' : '−'}${Math.abs(points).toFixed(1)}${t('usageDeltaPoints')}`,
            tone: points > 0.05 ? 'up' : points < -0.05 ? 'down' : 'flat',
            title: t('usageDeltaTitle'),
          }
        }
        return result
      }

      /**
       * The account's history as a row of figures.
       *
       * The same facts the plain lines carry, but each in its own tile with
       * the number large and the label small, so a reader takes in the shape
       * of the account's use before reading any of it: how much it has spent,
       * how many days it has spent it on, how long the streak is, what an
       * ordinary day costs, how much of the traffic came out of the cache,
       * and where the account stands against the others.
       *
       * A fact the upstream does not know is left out rather than shown as a
       * zero: a zero would say the account has no cache hit rate, which is a
       * different claim from "the upstream did not say".
       */
      function usageStatsBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
      ): unknown {
        if (profile === undefined || profile.state !== 'ok') return null
        const tiles: {
          label: string
          value: string
          unit?: string
          title?: string
          delta?: { text: string; tone: 'up' | 'down' | 'flat'; title: string }
        }[] = []
        const series = usageSeries(profile)
        const windowTokens = series === undefined
          ? 0
          : [...series.byDate.values()].reduce((sum, day) => sum + day.tokens, 0)
        const delta = usageDelta(t, profile)
        const totalText = profile.totalTokenConsumed ?? (windowTokens > 0 ? tokens(windowTokens) : undefined)
        if (totalText !== undefined) {
          tiles.push({ label: t('usageStatTotal'), value: totalText, title: t('usageStatTotalTitle') })
        }
        if (profile.activeDays !== undefined) {
          tiles.push({
            label: t('usageStatActive'),
            value: String(profile.activeDays),
            unit: profile.totalDays === undefined ? t('usageUnitDays') : `/ ${profile.totalDays}`,
          })
        }
        if (profile.consecutiveDays !== undefined) {
          tiles.push({ label: t('usageStatStreak'), value: String(profile.consecutiveDays), unit: t('usageUnitDays') })
        }
        if (profile.activeDays !== undefined && profile.activeDays > 0 && windowTokens > 0) {
          tiles.push({
            label: t('usageStatAverage'),
            value: tokens(Math.round(windowTokens / profile.activeDays)),
            unit: t('usageUnitTokens'),
            ...delta?.tokens === undefined ? {} : { delta: delta.tokens },
          })
        }
        if (profile.cacheHitPercent !== undefined) {
          tiles.push({
            label: t('usageStatCache'),
            value: profile.cacheHitPercent.toFixed(1),
            unit: '%',
            title: t('usageStatCacheTitle'),
            ...delta?.cache === undefined ? {} : { delta: delta.cache },
          })
        }
        if (profile.rankingPercent !== undefined) {
          tiles.push({
            label: t('usageStatRanking'),
            value: profile.rankingPercent.toFixed(1),
            unit: '%',
            title: t('usageStatRankingTitle'),
          })
        }
        if (tiles.length === 0) return null
        const rendered = tiles.map((tile, index) => h('div', {
          key: `stat-${index}`,
          style: usageStatStyle,
          title: tile.title,
        },
          h('span', { style: usageStatLabelStyle }, tile.label),
          h('span', { style: usageStatValueStyle },
            tile.value,
            tile.unit === undefined ? null : h('span', { style: usageStatUnitStyle }, tile.unit)),
          tile.delta === undefined
            ? null
            : h('span', {
              style: { ...usageDeltaStyle, color: usageDeltaColors[tile.delta.tone] },
              title: tile.delta.title,
              'data-minimax-usage-delta': tile.delta.tone,
            }, tile.delta.text),
        ))
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage-stats': true },
          h('div', { style: boxTitleStyle }, t('usageStatsTitle')),
          h('div', { style: usageStatsStyle }, ...rendered),
        )
      }

      /**
       * The window's tokens, per model.
       *
       * The upstream splits every day by model but never says how much each
       * model spent over the whole window, so the totals are added up on the
       * server and drawn here: a name, a bar of its share, and the share
       * written out. The bar is drawn against the busiest model rather than
       * against the whole, so a small model still shows a bar and the
       * picture stays readable.
       *
       * The cache hit rate of a model is written beside it when the upstream
       * gave one, because a model that reads most of its tokens from the
       * cache is a cheaper model to run than one that does not.
       */
      function usageModelsBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
      ): unknown {
        const models = profile?.state === 'ok' ? profile.models : undefined
        if (models === undefined || models.length === 0) return null
        const busiest = models.reduce((max, entry) => Math.max(max, entry.tokens), 0)
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage-models': true },
          h('div', { style: boxTitleStyle }, t('usageModelsTitle')),
          h('div', { style: usageModelsStyle },
            ...models.map(entry => h('div', {
              key: `model-${entry.model}`,
              style: usageModelRowStyle,
              title: t('usageModelTitle', {
                model: entry.model,
                tokens: tokens(entry.tokens),
                percent: entry.sharePercent.toFixed(1),
              }),
              'data-minimax-usage-model': entry.model,
            },
              h('span', { style: usageModelNameStyle }, entry.model),
              h('span', { style: usageModelTrackStyle },
                h('span', {
                  style: {
                    ...usageModelFillStyle,
                    width: `${busiest > 0 ? Math.max(2, (entry.tokens / busiest) * 100) : 0}%`,
                  },
                })),
              h('span', { style: usageModelValueStyle },
                `${entry.sharePercent.toFixed(1)}%`,
                entry.cacheHitPercent === undefined
                  ? null
                  : ` · ${entry.cacheHitPercent.toFixed(0)}%`)))),
        )
      }

      /**
       * The window's tokens, by weekday.
       *
       * The day-by-day chart says when the account was busy; this says on
       * which days it is busy. Seven columns, one for each weekday, each as
       * tall as the tokens that weekday drew over the whole window — a small
       * thing to draw, and the one that turns a list of days into a habit.
       */
      function usageWeekdayBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        profile: StatusDocument['usageProfile'],
      ): unknown {
        const series = usageSeries(profile)
        if (series === undefined) return null
        const totals = [0, 0, 0, 0, 0, 0, 0]
        const counts = [0, 0, 0, 0, 0, 0, 0]
        for (const [date, day] of series.byDate) {
          if (day.tokens <= 0) continue
          const parsed = calendarDay(date)
          if (parsed === undefined) continue
          // The week starts on Monday, the way the calendar reads.
          const index = (new Date(parsed).getUTCDay() + 6) % 7
          totals[index] = (totals[index] ?? 0) + day.tokens
          counts[index] = (counts[index] ?? 0) + 1
        }
        const peak = totals.reduce((max, value) => Math.max(max, value), 0)
        if (peak <= 0) return null
        const labels = [
          t('usageWeekdayMon'),
          t('usageWeekdayTue'),
          t('usageWeekdayWed'),
          t('usageWeekdayThu'),
          t('usageWeekdayFri'),
          t('usageWeekdaySat'),
          t('usageWeekdaySun'),
        ]
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage-weekday': true },
          h('div', { style: boxTitleStyle }, t('usageWeekdayTitle')),
          h('div', { style: usageWeekdayStyle },
            ...totals.map((total, index) => h('div', {
              key: `weekday-${index}`,
              style: usageWeekdayColumnStyle,
              title: t('usageWeekdayTitle2', {
                day: labels[index] ?? '',
                tokens: tokens(total),
                days: counts[index] ?? 0,
              }),
              'data-minimax-usage-weekday': String(index),
            },
              h('span', { style: usageWeekdayPlotStyle },
                h('span', {
                  style: {
                    ...usageWeekdayBarStyle,
                    height: `${Math.max(4, Math.round((total / peak) * 56))}px`,
                    opacity: total > 0 ? 1 : 0.25,
                  },
                })),
              h('span', { style: usageWeekdayLabelStyle }, labels[index] ?? '')))),
        )
      }

      /**
       * Why there are no usage windows, when there are none because the plan
       * has none to give.
       *
       * The rolling windows belong to the subscription; an account holding
       * only a credit package has none, and saying so is more useful than
       * leaving the reader to wonder whether a read failed.
       */
      function planNotice(t: (key: string, params?: Record<string, unknown>) => string, rateLimit?: StatusDocument['rateLimit']): unknown {
        if (rateLimit?.reason !== 'no-subscription') return null
        return h('div', { style: mutedStyle, 'data-minimax-plan-notice': true }, t('planNoSubscription'))
      }

      /**
       * Which window a request actually draws on.
       *
       * The two windows on the card are not interchangeable: on the Go,
       * Explore and Build plans M4, DeepSeek Flash, image and video models
       * spend the weekly allowance only and leave the 5-hour window untouched,
       * while every other model — M3.1 Flash among them — spends both. So a
       * 5-hour window that still reads low says nothing about an M4 or a
       * DeepSeek Flash conversation. On Scale every model is weekly-only. The
       * rule is the plan's, not the plugin's, so it is stated per tier rather
       * than once for everyone; an account without a plan has no windows to
       * explain.
       */
      function quotaNotice(t: (key: string, params?: Record<string, unknown>) => string, plan?: StatusDocument['plan']): unknown {
        if (plan === undefined || plan.active !== true) return null
        const scale = typeof plan.tier === 'string' && plan.tier.trim().toLowerCase() === 'scale'
        return h('div', { style: mutedStyle, 'data-minimax-quota-notice': true }, t(scale ? 'quotaNoticeAll' : 'quotaNoticeModels'))
      }

      /**
       * The sentence that says what to do about a failed generation call.
       *
       * The kind is the server's verdict on what the failure *is*, and each
       * kind has one remedy; the upstream's own words are kept beside it
       * rather than in place of it, because the words are the evidence and
       * the remedy is the help.
       */
      function generationRemedy(t: (key: string, params?: Record<string, unknown>) => string, kind?: GenerationFailure['kind']): string {
        switch (kind) {
          case 'credentials': return t('failureCredentials')
          case 'parameters': return t('failureParameters')
          case 'subscription': return t('failureSubscription')
          case 'quota': return t('failureQuota')
          case 'rate-limited': return t('failureRateLimited')
          case 'local': return t('failureLocal')
          default: return t('failureUpstream')
        }
      }

      /**
       * Turn a failed call into what the person is shown.
       *
       * Three things travel together: the remedy, whether the upstream had
       * already accepted the work, and the upstream's own words. The last
       * one is shown collapsed rather than inline — it can be long, and it is
       * read when a report is being written, not when the failure happens.
       */
      function generationNote(
        t: (key: string, params?: Record<string, unknown>) => string,
        failure: GenerationFailure,
      ): GenerationNote {
        const upstream = failure.upstream?.message ?? failure.error
        return {
          text: generationRemedy(t, failure.kind),
          upstream,
          charged: failure.charged === true,
        }
      }

      /**
       * The diagnostics section: a read-only list of facts about this
       * installation.
       *
       * Its purpose is to be copied. Every line is a fact, nothing here
       * changes a setting, and the whole thing can be pasted into a report
       * as it stands — which is the whole point, because the facts a report
       * needs are exactly the ones nobody can be expected to remember.
       */
      function diagnosticsBlock(t: (key: string, params?: Record<string, unknown>) => string, diagnostics?: DiagnosticsStatus): unknown {
        if (diagnostics === undefined) return null
        const lines: string[] = []
        const add = (label: string, value: string | undefined): void => {
          if (value !== undefined && value.length > 0) lines.push(`${label}: ${value}`)
        }
        add(t('diagnosticsPluginVersion'), diagnostics.pluginVersion)
        add(t('diagnosticsRegion'), diagnostics.region)
        add(t('diagnosticsHosts'), diagnostics.hosts?.join('  '))
        add(t('diagnosticsAuthSource'), diagnostics.authSource)
        add(t('diagnosticsCatalogSource'), diagnostics.catalogSource)
        add(t('diagnosticsCapability'), diagnostics.capability === undefined
          ? undefined
          : Object.entries(diagnostics.capability).map(([key, value]) => `${key}=${value}`).join('  '))
        add(t('diagnosticsLastError'), diagnostics.lastUpstreamError)
        if (lines.length === 0) return null
        // The same rounded sub-card the rest of the page uses, spanning both
        // columns, with the same rows: the facts are ordinary rows, and the
        // one long value (the upstream's own words) is the only thing that is
        // collapsed, because it is read when a report is written.
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-diagnostics': true },
          h('div', { style: boxTitleStyle }, t('diagnosticsTitle')),
          ...lines.map((line, index) =>
            h('div', { key: `diag-${index}`, style: rowStyle, 'data-minimax-diagnostics-row': true },
              h('span', null, line.slice(0, line.indexOf(': '))),
              h('span', { style: { textAlign: 'right' as const, opacity: 0.85 } }, line.slice(line.indexOf(': ') + 2)),
            )),
          diagnostics.lastUpstreamError === undefined
            ? null
            : h('details', { style: mutedStyle, 'data-minimax-generation-upstream': true },
              h('summary', null, t('failureUpstreamDetail')),
              h('pre', { style: upstreamTextStyle }, diagnostics.lastUpstreamError),
            ),
          h('div', { style: mutedStyle }, t('diagnosticsHint')),
        )
      }

      /**
       * A note the card shows.
       *
       * Most notes are one sentence — the delivery refusals name what is
       * missing — while a failed call carries its evidence with it. Both are
       * drawn by the same helper, so the two kinds sit in one place.
       */
      function noteBlock(t: (key: string, params?: Record<string, unknown>) => string, note: Note): unknown {
        if (typeof note === 'string') return h('span', { style: mutedStyle }, note)
        return generationNoteBlock(t, note)
      }

      /**
       * The note as it is drawn: the remedy, then the upstream's words.
       *
       * The charged case says so in its own line: a person who was told
       * only "try again" would spend again, and the upstream may already
       * have taken the first one.
       */
      function generationNoteBlock(t: (key: string, params?: Record<string, unknown>) => string, note: GenerationNote): unknown {
        return h('div', { style: noticeStyle, 'data-minimax-generation-note': true },
          h('div', null, note.text),
          note.charged === true
            ? h('div', { style: warnStyle, 'data-minimax-generation-charged': true }, t('failureCharged'))
            : null,
          note.upstream === undefined
            ? null
            : h('details', { style: mutedStyle, 'data-minimax-generation-upstream': true },
              h('summary', null, t('failureUpstreamDetail')),
              h('pre', { style: upstreamTextStyle }, note.upstream),
            ),
        )
      }

      /**
       * What the page card's plan box says when it has no windows to show.
       *
       * An empty box would read as "nothing loaded yet" and invite a refresh
       * that cannot help. Every state has a reason worth naming: no sign-in,
       * a stale one, a plan without windows, or a read that failed — the
       * upstream's own message is shown as it arrived, because it is the
       * most specific answer available.
       */
      function rateLimitFallback(t: (key: string, params?: Record<string, unknown>) => string, rateLimit?: StatusDocument['rateLimit']): unknown {
        if (rateLimit === undefined) {
          return h('div', { style: mutedStyle }, t('unavailable'))
        }
        if (rateLimit.reason === 'no-subscription') {
          return h('div', { style: mutedStyle, 'data-minimax-plan-notice': true }, t('planNoSubscription'))
        }
        if (rateLimit.state === 'signed-out') {
          return h('div', { style: mutedStyle }, t('signedOut'))
        }
        if (rateLimit.state === 'expired') {
          return h('div', { style: mutedStyle }, t('expired'))
        }
        if (rateLimit.error !== undefined && rateLimit.error.length > 0) {
          return h('div', { style: mutedStyle }, rateLimit.error)
        }
        return h('div', { style: mutedStyle }, t('unavailable'))
      }

      /**
       * The plan the account holds, when it holds one.
       *
       * An account without a plan has nothing to say here, and the card shows
       * it nothing: the rolling windows it does not have are already
       * explained by the notice beside them. What this adds is for the
       * accounts that do hold one — the tier's name and the day it ends.
       *
       * It heads the plan box rather than standing on its own below it: the
       * tier is the plan's headline fact, so it wears the balance's own big
       * number size. The day it ends is a detail beside the tier, and keeps
       * the row size.
       */
      function planLine(t: (key: string, params?: Record<string, unknown>) => string, plan?: StatusDocument['plan']): unknown {
        if (plan === undefined || !plan.active) return null
        const tier = plan.tier ?? t('planGeneric')
        const expiry = plan.expiresAtMs === undefined
          ? null
          : planExpiryLine(t, plan.expiresAtMs)
        return h('div', { style: planHeadStyle, 'data-minimax-plan': true },
          h('span', null, tier),
          h('span', { style: planExpiryStyle }, expiry ?? ''),
        )
      }

      /**
       * When the subscription ends, and how long that is from now.
       *
       * The date is what the upstream states; the days are what a reader acts
       * on — "six days left" is a decision, a bare date is a lookup. The count
       * is whole days, so a subscription that ends tonight says the date alone
       * rather than "0 days left".
       */
      function planExpiryLine(t: (key: string, params?: Record<string, unknown>) => string, expiresAtMs: number): string {
        const days = Math.ceil((expiresAtMs - Date.now()) / 86_400_000)
        if (days <= 0) return t('planExpires', { date: day(expiresAtMs) })
        return t('planExpiresIn', { date: day(expiresAtMs), days })
      }

      /**
       * The spending order, as the account has set it.
       *
       * Two switches, both the upstream's own. The order itself — allowance
       * first, credits after — is not a choice: the upstream fixes it and says
       * so in its own words. What the account may choose is whether credits
       * are reachable at all once the allowance is gone, and whether the
       * generation endpoints reach for paid credits first.
       */
      function spendBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        preferences: StatusDocument['preferences'],
        onChanged: () => void,
      ): unknown {
        const [note, setNote] = React.useState<string | undefined>(undefined)
        const [busy, setBusy] = React.useState(false)
        const fallback = preferences?.fallbackEnabled
        const highCost = preferences?.creditFirstForHighCost
        // The upstream refuses the high-cost flag while the fallback one is
        // off, so the switch says so instead of sending a request that can
        // only come back refused.
        const highCostBlocked = fallback === false

        const change = async (action: string, enabled: boolean, failure: string): Promise<void> => {
          setBusy(true)
          setNote(undefined)
          const answer = await act(action, { enabled })
          setBusy(false)
          if (answer !== undefined && answer.ok === false) {
            setNote(t(failure, { error: typeof answer.error === 'string' ? answer.error : '' }))
            return
          }
          setNote(t('spendUpdated'))
          onChanged()
        }

        const switchRow = (
          attribute: string,
          label: string,
          hint: string,
          checked: boolean | undefined,
          disabled: boolean,
          onToggle: (next: boolean) => void,
        ): unknown => h('div', { style: { display: 'flex', flexDirection: 'column' as const, gap: '2px' } },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' } },
            h('input', {
              type: 'checkbox',
              [attribute]: true,
              checked: checked === true,
              disabled: disabled || busy,
              onChange: (event: { target: { checked: boolean } }) => onToggle(event.target.checked),
            }),
            h('span', null, label),
          ),
          h('div', { style: mutedStyle }, hint),
        )

        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-spend': true },
          h('div', { style: boxTitleStyle }, t('spendTitle')),
          h('div', { style: mutedStyle, 'data-minimax-spend-order': true }, t('spendOrder')),
          preferences === undefined
            ? h('div', { style: mutedStyle, 'data-minimax-spend-unknown': true }, t('spendUnknown'))
            : null,
          switchRow(
            'data-minimax-credit-fallback',
            t('spendFallback'),
            t('spendFallbackHint'),
            fallback,
            false,
            next => { void change('creditFallback', next, 'spendFailed') },
          ),
          switchRow(
            'data-minimax-credit-high-cost',
            t('spendHighCost'),
            highCostBlocked ? t('spendNeedFallback') : t('spendHighCostHint'),
            highCost,
            highCostBlocked,
            next => { void change('creditFirstForHighCost', next, 'spendFailed') },
          ),
          note === undefined ? null : h('div', { style: mutedStyle, 'data-minimax-spend-note': true }, note),
        )
      }

      /**
       * The reset cards, and the one button that spends one.
       *
       * A reset card restarts a spent allowance window, and it is spent for
       * good: the button is therefore a two-step — pick the card, then confirm
       * that card — rather than one click that could be a mis-click.
       */
      function resetBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        resetCards: StatusDocument['resetCards'],
        onChanged: () => void,
      ): unknown {
        const [pending, setPending] = React.useState<string | undefined>(undefined)
        const [note, setNote] = React.useState<string | undefined>(undefined)
        const [busy, setBusy] = React.useState(false)
        const cards = resetCards?.cards ?? []
        const spendable = cards.filter(card => card.outBizNo !== undefined && card.sourceType !== undefined)

        const spend = async (card: { sourceType?: string; outBizNo?: string }): Promise<void> => {
          setBusy(true)
          setNote(undefined)
          const answer = await act('resetCardUse', {
            sourceType: card.sourceType,
            outBizNo: card.outBizNo,
            confirm: true,
          })
          setBusy(false)
          setPending(undefined)
          if (answer !== undefined && answer.ok === false) {
            setNote(t('resetFailed', { error: typeof answer.error === 'string' ? answer.error : '' }))
            return
          }
          setNote(t('resetDone'))
          onChanged()
        }

        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-reset-cards': true },
          h('div', { style: boxTitleStyle }, t('resetTitle')),
          h('div', { style: mutedStyle, 'data-minimax-reset-hint': true }, t('resetHint')),
          spendable.length === 0
            ? h('div', { style: mutedStyle, 'data-minimax-reset-empty': true }, t('resetEmpty'))
            : h('div', { style: mutedStyle, 'data-minimax-reset-available': true },
              t('resetAvailable', { count: spendable.length })),
          ...spendable.map(card => h('div', { key: card.id, style: resetCardStyle, 'data-minimax-reset-card': card.id },
            h('div', { style: resetCardHeadStyle },
              h('span', { style: resetCardNameStyle }, resetCardName(t, card)),
              h('span', { style: resetCardDateStyle }, day(card.expiresAtMs))),
            h('div', { style: resetCardActionsStyle },
              pending === card.id
                ? h('button', {
                  type: 'button',
                  style: { ...buttonStyle, ...nowrapButtonStyle },
                  'data-minimax-reset-use': card.id,
                  disabled: busy,
                  onClick: () => { void spend(card) },
                }, busy ? t('resetWorking') : t('resetConfirm'))
                : h('button', {
                  type: 'button',
                  style: { ...buttonStyle, ...nowrapButtonStyle },
                  'data-minimax-reset-use': card.id,
                  disabled: busy,
                  onClick: () => { setPending(card.id); setNote(undefined) },
                }, t('resetUse')),
              pending === card.id
                ? h('button', {
                  type: 'button',
                  style: { ...buttonStyle, ...nowrapButtonStyle },
                  disabled: busy,
                  onClick: () => setPending(undefined),
                }, '✕')
                : null),
          )),
          note === undefined ? null : h('div', { style: mutedStyle, 'data-minimax-reset-note': true }, note),
        )
      }

      /**
       * The reset cards the account holds, and what to do with them.
       *
       * A reset card starts a new limit window once the old one is spent, so
       * two things are worth saying: when each card stops working — a card
       * that expires unused is a card the account never really had — and
       * whether the moment to use one has come. The upstream's own rule is
       * that a card applies once the allowance is spent, so the wording says
       * so rather than suggesting a card can be spent at any time.
       *
       * The window's own length is the server's, not the plugin's: the plan
       * meters a three-hour window on some accounts, and a reminder that said
       * "5-hour" there would be a wrong sentence.
       */
      function resetCardRows(
        t: (key: string, params?: Record<string, unknown>) => string,
        resetCards: StatusDocument['resetCards'],
        rateLimit: StatusDocument['rateLimit'],
        error: string | undefined,
      ): unknown[] {
        if (resetCards === undefined || resetCards.count === 0) {
          // A card list that is simply absent and a card list that could not
          // be read are different facts, and only the second one is a
          // problem worth saying out loud.
          return error === undefined
            ? []
            : [h('div', { style: mutedStyle, 'data-minimax-reset-cards-error': true }, t('resetCardsError', { error }))]
        }
        const spent = rateLimit?.state === 'ok'
          && rateLimit.interval !== undefined
          && rateLimit.interval.usedPercent >= 100
        const windowName = spent && rateLimit?.interval !== undefined
          ? windowLabel(rateLimit.interval)
          : undefined
        return [
          row(t('resetCardsTitle'), t('resetCardsCount', { count: resetCards.count })),
          ...resetCards.cards.map(card => h('div', { style: rowStyle, 'data-minimax-reset-card': card.id },
            // The upstream's own words first: the label it gives the card
            // ("M4发布") says why it was issued, and where it has no label the
            // source it came from is still the upstream's word. Only a card
            // with neither gets a name of the plugin's own, because an empty
            // row would be a card nobody can ask about.
            h('span', null, resetCardName(t, card)),
            h('span', null, t('resetCardExpires', { date: day(card.expiresAtMs) })),
          )),
          h('div', { style: mutedStyle, 'data-minimax-reset-cards': true },
            t(spent ? 'resetCardReminderNow' : 'resetCardReminder',
              windowName === undefined ? undefined : { window: windowName })),
        ]
      }

      /**
       * The limited-time activity the account can take part in.
       *
       * Upstream publishes it beside the plan, and it is worth a line of its
       * own because it changes what a request costs *right now*: the same
       * conversation costs half during the hours the notice names. The
       * upstream's own words are shown, because the hours they name are the
       * upstream's, not the plugin's.
       */
      function activityBlock(t: (key: string, params?: Record<string, unknown>) => string, activity?: StatusDocument['activity']): unknown {
        if (activity === undefined) return null
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-activity': true },
          h('div', { style: boxTitleStyle }, t('activityTitle')),
          h('div', { style: rowStyle },
            h('span', null, activity.subtitle)),
          activity.tooltip === undefined
            ? null
            : h('div', { style: mutedStyle }, activity.tooltip),
        )
      }

      /**
       * The models on offer, as the upstream catalog describes them.
       *
       * The list is the upstream's own, in the upstream's own order, and each
       * line carries what upstream now says about that model: the reasoning
       * levels it serves, how many attachments it takes, and whether this
       * account may use it. The recommended model is marked as such, because
       * upstream marks it.
       */
      function modelsBlock(t: (key: string, params?: Record<string, unknown>) => string, models?: StatusDocument['models']): unknown {
        if (models === undefined || models.length === 0) return null
        return h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-models': true },
          h('div', { style: boxTitleStyle }, t('modelsTitle')),
          ...models.map(model => h('div', { key: model.id, style: rowStyle, 'data-minimax-model': true },
            h('span', null,
              model.name,
              model.recommended === true
                ? h('span', { style: badgeStyle, 'data-minimax-model-recommended': true }, t('modelRecommended'))
                : null),
            h('span', { style: mutedStyle },
              [
                model.contextWindow >= 1000 ? `${Math.round(model.contextWindow / 1000)}K` : `${model.contextWindow}`,
                model.effortLevels === undefined || model.effortLevels.length === 0
                  ? undefined
                  : t('modelEfforts', { levels: model.effortLevels.join('/') }),
                model.maxAttachments === undefined
                  ? undefined
                  : t('modelAttachments', { count: model.maxAttachments }),
                model.maxImages === undefined
                  ? undefined
                  : t('modelImages', { count: model.maxImages }),
                model.accessState === undefined ? undefined : model.accessState,
                // Upstream's own words about the model, shown as it sent them.
                model.hint === undefined || model.hint.length === 0 ? undefined : model.hint,
              ].filter(part => part !== undefined).join(' · ')),
          )),
        )
      }

      /** The pill itself; the gate decides whether it is drawn at all. */
      function CreditPill(props: SlotProps) {
        const [status] = useStatus()
        const [open, setOpen] = React.useState(false)
        // Two ways to open, and they must not fight each other: hovering the
        // pill shows the detail, and a click pins it so it stays after the
        // cursor leaves. A pinned detail closes on the next click — even under
        // the cursor, which is why the click also suppresses the hover that is
        // still in progress until the cursor actually leaves.
        const pinned = React.useRef(false)
        const skipHover = React.useRef(false)
        // The pill's own node, so a press elsewhere can be told apart from a
        // press on the pill itself.
        const rootRef = React.useRef<unknown>(null)
        const t = props.t ?? ((key: string, params?: Record<string, unknown>) => {
          const template = zh[key] ?? key
          return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''))
        })

        // Escape closes the detail, and so does a press anywhere outside the
        // pill: the two ways a small popover is expected to go away without
        // hunting for the button again. Hover is left alone — the cursor
        // leaving already closes a detail that is not pinned.
        React.useEffect(() => {
          if (!open || typeof document === 'undefined') return
          const close = (): void => {
            pinned.current = false
            skipHover.current = true
            setOpen(false)
          }
          const onKey = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') close()
          }
          const onPointer = (event: MouseEvent): void => {
            const root = rootRef.current as { contains?: (node: unknown) => boolean } | null
            if (root?.contains?.(event.target) === true) return
            close()
          }
          document.addEventListener('keydown', onKey)
          document.addEventListener('mousedown', onPointer)
          return () => {
            document.removeEventListener('keydown', onKey)
            document.removeEventListener('mousedown', onPointer)
          }
        }, [open])

        const credits_ = status?.credits
        const usage = status?.usage
        const rateLimit = status?.rateLimit
        const available = credits_?.state === 'ok' && credits_.total !== undefined
        const windows = rateLimit?.state === 'ok' && rateLimit.interval !== undefined && rateLimit.weekly !== undefined
          ? { interval: rateLimit.interval, weekly: rateLimit.weekly }
          : undefined
        // A window that is used up means the plan cannot serve the next
        // request right now, so the balance is the number worth seeing.
        // Otherwise the pill leads with what the weekly window still has —
        // the allowance most requests are drawn from, and the number that
        // lasts — followed by the short window's used share. Both are named by
        // the length the server gives them. No windows, the balance again:
        // the pill never shows nothing just because one read failed, and an
        // account without a plan reads exactly as it did before.
        const exhausted = windows !== undefined
          && (windows.interval.usedPercent >= 100 || windows.weekly.usedPercent >= 100)
        const balance = available
          ? t('balance', { total: credits(credits_!.total, 2) })
          : t(credits_?.state === 'expired' ? 'expired' : credits_?.state === 'signed-out' ? 'signedOut' : 'unavailable')
        const label = windows === undefined || exhausted
          ? balance
          : `${windowLabel(windows.weekly)} ${t('remaining', { percent: remainingPercent(windows.weekly.usedPercent) })} · ${windowLabel(windows.interval)} ${windows.interval.usedPercent}%`

        const detail = available
          ? h('div', { style: detailStyle, 'data-minimax-credits-detail': true },
            h('div', { style: detailFlowStyle },
              h('div', { style: boxStyle },
                row(t('free'), credits(credits_!.free, 3)),
                row(t('purchased'), credits(credits_!.purchased, 3)),
                credits_!.consumed !== undefined && credits_!.consumed > 0
                  ? row(t('consumed'), credits(credits_!.consumed, 3))
                  : null,
              ),
              h('div', { style: boxStyle, 'data-minimax-credits-expiry': true },
                ...expiryRows(t, credits_)),
              h('div', { style: boxStyle, 'data-minimax-rate-limit': true },
                ...rateLimitRows(t, status?.rateLimit)),
              usage !== undefined
                ? h('div', { style: boxStyle },
                  row(t('usageTotal'), `${tokens(usage.inputTokens + usage.outputTokens + usage.cacheReadTokens)} tokens(≈¥${money(usage.estimatedCny)})`))
                : null,
              planNotice(t, status?.rateLimit),
              quotaNotice(t, status?.plan),
              ...resetCardRows(t, status?.resetCards, status?.rateLimit, status?.resetCardsError),
              // A few weeks of daily usage, small enough for the popover.
              usageHeatmapBlock(t, status?.usageProfile, { weeks: 8, cell: 9, gap: 2 }),
              credits_!.updatedAtMs !== undefined
                ? h('div', { style: mutedStyle }, t('updated', { time: new Date(credits_!.updatedAtMs).toLocaleTimeString() }))
                : null,
            ))
          : null

        return h('div', { style: wrapStyle, 'data-minimax-credits': true, ref: rootRef },
          h('button', {
            type: 'button',
            style: buttonStyle,
            title: t('title'),
            onMouseEnter: () => {
              if (pinned.current || skipHover.current) return
              setOpen(true)
            },
            onMouseLeave: () => {
              skipHover.current = false
              if (!pinned.current) setOpen(false)
            },
            onClick: () => {
              if (pinned.current) {
                pinned.current = false
                skipHover.current = open
                setOpen(false)
              } else {
                pinned.current = true
                setOpen(true)
              }
            },
          }, label),
          open ? detail : null,
        )
      }

      /** Stable fallbacks while no directory store is available to subscribe to. */
      const subscribeNoModelDirectory = () => () => {}
      const getNoModelDirectory = (): ModelDirectoryState | undefined => undefined

      /**
       * The session's effective model-directory view, when the host offers it.
       *
       * `undefined` means the host has no `modelDirectories` service (an older
       * host, where the gate falls back to the raw projection). `null` means
       * the service exists but this session's store cannot be read: that is a
       * real "I do not know", and the gate hides rather than guesses.
       */
      function modelDirectoryView(sessionId: string | undefined) {
        if (clientContext === undefined) return undefined
        const models = readService<ModelDirectoriesFace>(clientContext, 'modelDirectories')
        if (models === undefined) return undefined
        if (typeof models.directoryFor !== 'function') return null
        try {
          if (typeof sessionId !== 'string' || sessionId.length === 0) return null
          const store = models.directoryFor(sessionId)?.store
          if (store === undefined || typeof store.subscribe !== 'function' || typeof store.getSnapshot !== 'function') return null
          return {
            subscribe: (listener: () => void) => store.subscribe(listener),
            getSnapshot: (): ModelDirectoryState | undefined => store.getSnapshot(),
          }
        } catch {
          // Unknown session, disposed scope, or a host without this store yet.
          return null
        }
      }

      /**
       * Follow the effective directory selection for one session.
       *
       * Resolved on every render, not memoized: a lookup that failed before
       * the service existed must not stay cached for the whole session. The
       * store's snapshot is stable between changes, so subscribing through
       * React's external-store hook cannot loop, and a provider switch made
       * in the host's picker re-renders the gate directly.
       */
      function useModelDirectorySelection(sessionId: string | undefined) {
        const view = modelDirectoryView(sessionId)
        const selection = React.useSyncExternalStore(
          view?.subscribe ?? subscribeNoModelDirectory,
          view?.getSnapshot ?? getNoModelDirectory,
          view?.getSnapshot ?? getNoModelDirectory,
        )
        return { available: view !== undefined, selection }
      }

      /**
       * The pill, only while MiniMax Code is the provider the next request
       * will actually use.
       *
       * The raw `modelSelection` projection only records selections already
       * written to the session. A new session has none even though the host
       * has already resolved a default provider, so that projection cannot
       * gate the pill. The host's model directory holds the effective choice
       * in `current` (the saved selection, or the catalog default) and is
       * what the model picker itself reads. Following its store keeps the
       * readout in step with the picker, including the initial default and
       * every switch. Another provider hides the pill: its balance is not
       * drawn there. (The shared status subscription remains owned by the
       * gate; only the readout is provider-specific.)
       *
       * When the directory exists but has no usable selection (loading,
       * missing session, lookup failure), hide rather than guess.
       *
       * An older host without `modelDirectories` falls back to the raw
       * projection, but only an explicit MiniMax provider shows the pill.
       * Unknown, absent or not-yet-loaded selection stays hidden. Treating
       * "not known yet" as MiniMax is what put this balance on another
       * provider's new session in the first place.
       */
      function CreditPillGate(props: SlotProps) {
        // Every hook runs on every render, before any conditional return:
        // React tracks them by order, and a hook that only runs on some
        // renders makes the component collapse the moment the order changes.
        // That was a real bug: the balance vanished whenever another
        // connector's model was selected and then re-selected.
        const [status] = useStatus()
        const display = useDisplayPreferences()
        const projection = props.useProjection?.('modelSelection')
        const directory = useModelDirectorySelection(props.sessionId)
        if (directory.available) {
          if (directory.selection?.current?.provider !== MINIMAX_PROVIDER_ID) return null
        } else {
          const provider = (projection?.next ?? projection?.lastUsed)?.provider
          if (provider !== MINIMAX_PROVIDER_ID) return null
        }
        // The balance may be hidden: a display choice, applied at once.
        const showPill = display.values.showPill ?? status?.showPill
        if (showPill === false) return null
        return h(CreditPill, props)
      }

      const DEFAULT_ASPECT_RATIOS = ['auto', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '3:1', '1:3']
      const DEFAULT_IMAGE_AREAS = ['1K', '2K', '4K']

      /** Whether the selected model id targets a MiniMax H3 image model. */
      function isImageModelId(model: string | undefined): boolean {
        if (typeof model !== 'string' || model.trim().length === 0) return false
        const slash = model.lastIndexOf('/')
        const bare = (slash >= 0 ? model.slice(slash + 1) : model).trim().toLowerCase()
        return bare === 'minimax-h3-image' || bare === 'minimax-h3-image-highspeed'
      }

      /** Composer popover for aspect ratio & resolution when an H3 image model is active. */
      function ImageOptionsPill(props: SlotProps & { status?: StatusDocument; refresh?: () => void }) {
        const [open, setOpen] = React.useState(false)
        const [localAspect, setLocalAspect] = React.useState<string | undefined>(undefined)
        const [localArea, setLocalArea] = React.useState<string | undefined>(undefined)
        const [saving, setSaving] = React.useState(false)
        const [error, setError] = React.useState<string | undefined>(undefined)
        const t = props.t ?? ((key: string, params?: Record<string, unknown>) => {
          const template = zh[key] ?? key
          return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''))
        })

        const aspectOptions = props.status?.generation?.imageAspectRatios ?? DEFAULT_ASPECT_RATIOS
        const areaOptions = props.status?.generation?.imageAreas ?? DEFAULT_IMAGE_AREAS
        const aspect = localAspect ?? props.status?.imageDefaults?.aspectRatio ?? 'auto'
        const area = localArea ?? props.status?.imageDefaults?.area ?? '1K'

        const save = async (nextAspect: string, nextArea: string): Promise<void> => {
          setLocalAspect(nextAspect)
          setLocalArea(nextArea)
          setSaving(true)
          setError(undefined)
          try {
            const response = await fetch(`${ACTION_PATH}?action=imageOptions`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({ aspectRatio: nextAspect, area: nextArea }),
            })
            const result = await response.json() as { ok?: boolean; error?: string }
            if (!response.ok || result.ok !== true) {
              setError(result.error ?? t('imageOptionsSaveFailed'))
            } else {
              props.refresh?.()
            }
          } catch {
            setError(t('imageOptionsSaveFailed'))
          } finally {
            setSaving(false)
          }
        }

        const selectField = (
          label: string,
          value: string,
          options: string[],
          onChange: (next: string) => void,
          attr: string,
        ) => h('div', { style: rowStyle },
          h('span', null, label),
          h('select', {
            style: selectStyle,
            value,
            disabled: saving,
            [attr]: true,
            onChange: (event: { target: { value: string } }) => { onChange(event.target.value) },
          }, ...options.map(option => h('option', { key: option, value: option }, option))),
        )

        const popover = h('div', { style: detailStyle, 'data-minimax-image-options-detail': true },
          h('div', { style: detailFlowStyle },
            h('div', { style: cardTitleStyle }, t('imageOptionsTitle')),
            h('div', { style: boxStyle },
              selectField(
                t('generateAspect'),
                aspect,
                aspectOptions,
                next => { void save(next, area) },
                'data-minimax-aspect-select',
              ),
              selectField(
                t('generateArea'),
                area,
                areaOptions,
                next => { void save(aspect, next) },
                'data-minimax-area-select',
              ),
            ),
            h('div', { style: mutedStyle }, t('imageOptionsHint')),
            error !== undefined ? h('div', { style: warnStyle }, error) : null,
          ),
        )

        return h('div', { style: wrapStyle, 'data-minimax-image-options': true },
          h('button', {
            type: 'button',
            style: buttonStyle,
            title: t('imageOptionsTitle'),
            onClick: () => { setOpen(!open) },
          }, t('imageOptionsLabel', { aspect, area })),
          open ? popover : null,
        )
      }

      /** Gate that shows image options only when a MiniMax H3 image model is selected. */
      function ImageOptionsGate(props: SlotProps) {
        const [status, refresh] = useStatus()
        const projection = props.useProjection?.('modelSelection')
        const active = projection?.next ?? projection?.lastUsed
        if (active?.provider !== MINIMAX_PROVIDER_ID || !isImageModelId(active?.model)) {
          return null
        }
        return h(ImageOptionsPill, { ...props, status, refresh })
      }

      /**
       * Generate a picture and send it to the conversation.
       *
       * The composer already knows how to send a message with an image in it,
       * and the picture the upstream produces is an ordinary image file, so
       * the dock does the same thing the composer does: it asks the session
       * to accept a turn whose content is the picture plus the prompt.
       *
       * Nothing here is required of the host beyond what the composer itself
       * uses. A host that does not expose the session face simply gets the
       * message that says so, and the plugin page still offers the picture.
       */
      /**
       * The video choices that are valid right now.
       *
       * Which lengths, resolutions and ratios a video model accepts is the
       * model's business, and the plan decides which models the account may
       * use at all. A choice that belonged to the previous model stops being
       * valid when either changes, so the value that is posted falls back to
       * the first one still offered instead of a combination the endpoint
       * would refuse.
       *
       * The plugin page and the composer entry share this one function, so
       * the entry cannot offer a combination the page would not.
       */
      interface VideoChoice {
        models: string[]
        model: string
        durations: number[]
        resolutions: string[]
        ratios: string[]
        duration: number
        resolution: string
        ratio: string
      }

      function videoChoice(
        options: StatusDocument['generation'] | undefined,
        wanted: { model: string; duration: number; resolution: string; ratio: string },
      ): VideoChoice {
        const models = options?.videoModels ?? ['MiniMax-H3', 'MiniMax-H3-Max', 'MiniMax-Hailuo-2.3']
        const model = models.includes(wanted.model) ? wanted.model : models[0]!
        const limits = options?.videoModelOptions?.[model]
        const durations = limits?.durations ?? options?.videoDurations ?? [5, 10]
        const resolutions = limits?.resolutions ?? options?.videoResolutions ?? ['768P', '2K']
        const resolution = resolutions.includes(wanted.resolution) ? wanted.resolution : resolutions[0]!
        // `720P` accepts only the two wide ratios, so the list follows the
        // resolution that will actually be posted.
        const ratios = resolution === '720P'
          ? ['16:9', '9:16']
          : (limits?.ratios ?? options?.videoRatios ?? ['16:9', '9:16']).filter(option => option !== 'adaptive')
        const ratio = ratios.includes(wanted.ratio) ? wanted.ratio : ratios[0]!
        const duration = durations.includes(wanted.duration) ? wanted.duration : durations[0]!
        return { models, model, durations, resolutions, ratios, duration, resolution, ratio }
      }

      /**
       * The video runs the composer entry has started.
       *
       * A video takes a minute and a half, and the person who started it may
       * close the entry while it is still running. The flag lives outside the
       * component, because the button that cancels it is drawn by a later
       * render than the one that started the run.
       */
      const dockRuns = new Map<string, { cancelled: boolean }>()

      function GenerateDock(props: SlotProps) {
        const t = props.t ?? ((key: string, params?: Record<string, unknown>) => {
          const template = zh[key] ?? key
          return template.replace(/\\{(\\w+)\\}/g, (_match, name: string) => String(params?.[name] ?? ''))
        })
        const [status] = useStatus()
        const [open, setOpen] = React.useState(false)
        /**
         * The session the picture belongs to.
         *
         * The host hands the session id to the slot through its injection,
         * because the slot is session-scoped; it is also carried on the
         * standard props, so either may deliver it. It is read here, before
         * anything else in the dock uses it, because an effect can fire
         * before the rest of the body has run.
         */
        const sessionId = (): string | undefined => props.sessionId

        /**
         * What the host offers this dock, described once.
         *
         * Delivering a picture needs several pieces of the host and they
         * arrive in different ways, so a failure otherwise reads as one
         * undifferentiated message. The report is sent to the plugin's own
         * route, so it can be read from the status document — by whoever is
         * looking at the problem, not only by the person who hit it.
         */
        const reportCapability = (): void => {
          const id = sessionId()
          const services = clientContext?.sessions
          const binding = id === undefined ? undefined : services?.binding?.(id)
          const scoped = id === undefined ? undefined : services?.scope?.(id)
          const conversation = scoped?.get?.('conversation')
          const findings: Record<string, string> = {
            sessionId: id === undefined ? 'missing' : 'present',
            sessionsService: services === undefined ? 'missing' : 'present',
            binding: binding === undefined ? 'missing' : 'present',
            sessionPrompt: typeof binding?.session?.prompt === 'function' ? 'present' : 'missing',
            scope: scoped === undefined ? 'missing' : 'present',
            conversationService: conversation === undefined ? 'missing' : 'present',
            createDrafts: typeof conversation?.createDrafts === 'function' ? 'present' : 'missing',
            inputActions: typeof props.inputActions?.addAttachments === 'function' ? 'present' : 'missing',
          }
          void fetch(`${CAPABILITY_PATH}?report=${encodeURIComponent(JSON.stringify(findings))}`).catch(() => {
            // The report is a courtesy; failing to send it changes nothing.
          })
        }
        React.useEffect(() => {
          reportCapability()
        }, [])

        const [prompt, setPrompt] = React.useState('')
        const [busy, setBusy] = React.useState(false)
        const [note, setNote] = React.useState<Note | undefined>(undefined)
        const display = useDisplayPreferences()
        /**
         * Which kind of generation the entry starts with.
         *
         * The picture is what the entry did before it could make videos, so
         * it is the default. The choice is remembered in this browser and
         * kept by the host, so it is read from the shared display store
         * rather than from a copy of it here: the page and the dock must
         * never disagree about which kind of generation is next.
         */
        const mode = display.values.dockMode ?? 'image'
        const [videoModel, setVideoModel] = React.useState('')
        const [duration, setDuration] = React.useState(5)
        const [resolution, setResolution] = React.useState('2K')
        const [ratio, setRatio] = React.useState('16:9')
        const [video, setVideo] = React.useState<{ url: string } | undefined>(undefined)

        const options = status?.generation
        const choice = videoChoice(options, { model: videoModel, duration, resolution, ratio })

        /** The key a run of this entry is filed under. */
        const runKey = (): string => sessionId() ?? 'no-session'

        /** Stop waiting for a task that is still running upstream. */
        const cancelRun = (): void => {
          const run = dockRuns.get(runKey())
          if (run !== undefined) run.cancelled = true
        }

        /** Switch between the two kinds of generation, and remember it. */
        const switchMode = (next: 'image' | 'video'): void => {
          setNote(undefined)
          setVideo(undefined)
          // The store applies the choice at once and asks the host to keep
          // it, so the tabs move without waiting for the round trip.
          display.save('dockMode', next)
        }

        /** One of the small drop-downs the video mode offers. */
        const select = (value: string, onChange: (next: string) => void, values: string[]) =>
          h('select', {
            value,
            style: selectStyle,
            onChange: (event: { target: { value: string } }) => onChange(event.target.value),
          }, ...values.map(option => h('option', { key: option, value: option }, option)))

        /**
         * The session's own send path.
         *
         * `binding(id).session.prompt(content, mode, signal, requestId)` is
         * what the composer calls when the person presses send, so a picture
         * sent this way is a normal turn.
         *
         * The method is taken off the session object, so it has to be bound to
         * that object before it is called. `prompt` reaches the gateway
         * through `this.remote`, and an unbound call runs with `this` pointing
         * at the wrapper below instead of at the session — which throws
         * `undefined is not an object (evaluating 'this.remote.session')` and
         * leaves the dock reporting that it cannot send the picture.
         */
        const sessionFace = (): {
          prompt: (
            content: unknown[],
            mode: string,
            signal?: AbortSignal,
            requestId?: string,
          ) => Promise<unknown>
          beginSubmission?: (input: {
            mode: 'queue' | 'steer'
            text: string
            attachments: unknown[]
          }) => { requestId: string; abandon?: () => void }
        } | undefined => {
          const id = sessionId()
          if (id === undefined) return undefined
          const binding = clientContext?.sessions?.binding?.(id)
          const session = binding?.session
          const send = session?.prompt
          if (typeof send !== 'function') return undefined
          // `beginSubmission` is taken off the session for the same reason: it
          // is a method of the session and must keep its receiver.
          const begin = session?.beginSubmission
          return {
            prompt: send.bind(session) as typeof send,
            ...(typeof begin === 'function'
              ? { beginSubmission: begin.bind(session) as typeof begin }
              : {}),
          }
        }

        /**
         * The conversation's own draft channel.
         *
         * The composer builds a draft from a browser File and hands its id to
         * the input box, which is how a picture attached by hand appears
         * there. Using the same two steps leaves the picture in the input box
         * for the person to send, rather than sending on their behalf.
         */
        const draftFace = (): {
          createDrafts: (
            sessionId: string,
            files: unknown[],
            uploadImages: boolean,
          ) => { id: string }[]
        } | undefined => {
          const id = sessionId()
          if (id === undefined) return undefined
          const scoped = clientContext?.sessions?.scope?.(id)
          const conversation = scoped?.get?.('conversation')
          const create = conversation?.createDrafts
          return typeof create === 'function'
            ? { createDrafts: create.bind(conversation) as typeof create }
            : undefined
        }

        /** The bytes behind a data URL. */
        const base64Bytes = (dataUrl: string): Uint8Array<ArrayBuffer> => {
          const comma = dataUrl.indexOf(',')
          const base64 = comma < 0 ? dataUrl : dataUrl.slice(comma + 1)
          const binary = atob(base64)
          const bytes = new Uint8Array(new ArrayBuffer(binary.length))
          for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index)
          }
          return bytes
        }

        /** Turn a data URL into the parts the session's admission accepts. */
        const imagePart = (dataUrl: string, mediaType: string): { type: string; mediaType: string; data: string } | undefined => {
          const comma = dataUrl.indexOf(',')
          if (comma < 0) return undefined
          return { type: 'image', mediaType, data: dataUrl.slice(comma + 1) }
        }

        async function send(): Promise<void> {
          const text = prompt.trim()
          if (text === '') return
          setBusy(true)
          setNote(undefined)
          try {
            const response = await fetch(GENERATE_PATH, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ kind: 'image', prompt: text, area: '1K' }),
            })
            const body = await response.json() as GenerationFailure & {
              ok?: boolean
              dataUrl?: string
              mediaType?: string
            }
            if (body.ok !== true || body.dataUrl === undefined) {
              setNote(generationNote(t, body))
              return
            }
            const part = imagePart(body.dataUrl, body.mediaType ?? 'image/jpeg')
            if (part === undefined) {
              setNote(t('generateFailed'))
              return
            }
            // Sending the picture as a turn is what the dock promises; the
            // draft channel is the fallback for a host that only offers that.
            const face = sessionFace()
            if (face === undefined) {
              const id = sessionId()
              setNote(
                id === undefined
                  ? t('generateNoSession')
                  : clientContext?.sessions === undefined
                    ? t('generateNoSessions')
                    : t('generateNoBinding'),
              )
            }
            if (face !== undefined) {
              // The host registers a local submission echo before it prompts,
              // and the identity that registration mints is the one the prompt
              // must carry — that is how the sent picture shows up as this
              // turn's message. A made-up identity reaches the model but leaves
              // no echo, so the conversation would not show what was sent.
              const submission = face.beginSubmission?.({
                mode: 'queue',
                text,
                attachments: [],
              })
              const result = await face.prompt(
                [part, { type: 'text', text }],
                'queue',
                undefined,
                submission?.requestId,
              )
              // A refused prompt resolves with `{ ok: false }` rather than
              // throwing, so the outcome has to be read: either way the picture
              // did not arrive.
              if (result === undefined || (result as { ok?: boolean }).ok !== true) {
                setNote(t('generateSendFailed'))
                return
              }
              setPrompt('')
              setOpen(false)
              // The picture's own arrival is the feedback: it is in the
              // conversation now, so the composer needs no banner.
              setNote(undefined)
              return
            }
            const drafts = draftFace()
            const addAttachments = props.inputActions?.addAttachments
            if (drafts === undefined) {
              setNote(
                sessionId() === undefined
                  ? t('generateNoSession')
                  : clientContext?.sessions === undefined
                    ? t('generateNoSessions')
                    : t('generateNoDraft'),
              )
              return
            }
            if (typeof addAttachments !== 'function') {
              setNote(t('generateNoInput'))
              return
            }
            {
              const file = new File(
                [base64Bytes(body.dataUrl)],
                'minimax-h3-image.jpg',
                { type: body.mediaType ?? 'image/jpeg' },
              )
              const created = drafts.createDrafts(sessionId()!, [file], true)
              addAttachments(created.map(draft => draft.id))
              setPrompt('')
              setOpen(false)
              setNote(undefined)
              return
            }
            setNote(t('generateSendFailed'))
          } catch {
            setNote(t('generateSendFailed'))
          } finally {
            setBusy(false)
          }
        }

        /**
         * Start a video and wait for it.
         *
         * A video is a task, not a picture: it takes a minute and a half, and
         * it cannot be handed to the conversation as an attachment. So the
         * entry waits for the result and offers it here — opened or
         * downloaded — instead of pretending it is an image.
         */
        async function sendVideo(): Promise<void> {
          const text = prompt.trim()
          if (text === '') return
          setBusy(true)
          setNote(undefined)
          setVideo(undefined)
          const run = { cancelled: false }
          dockRuns.set(runKey(), run)
          try {
            const response = await fetch(GENERATE_PATH, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                kind: 'video',
                prompt: text,
                model: choice.model,
                duration: choice.duration,
                resolution: choice.resolution,
                ratio: choice.ratio,
              }),
            })
            const body = await response.json() as GenerationFailure & { ok?: boolean; taskId?: string }
            if (body.ok !== true || body.taskId === undefined) {
              setNote(generationNote(t, body))
              return
            }
            // The task takes a minute and a half; the upstream is asked every
            // ten seconds, the way its own documentation recommends.
            for (let attempt = 0; attempt < VIDEO_POLL_ATTEMPTS; attempt += 1) {
              await new Promise(resolve => setTimeout(resolve, VIDEO_POLL_INTERVAL_MS))
              if (run.cancelled) {
                setNote(t('generateVideoCancelled'))
                return
              }
              const polled = await fetch(`${GENERATE_PATH}?taskId=${encodeURIComponent(body.taskId)}`)
              const task = await polled.json() as GenerationFailure & { status?: string; url?: string }
              if (task.url !== undefined) {
                setVideo({ url: task.url })
                setNote(undefined)
                return
              }
              if (task.status !== undefined && /fail|cancel/i.test(task.status)) {
                setNote(generationNote(t, task))
                return
              }
            }
            setNote(t('generateVideoTimeout'))
          } catch {
            setNote(t('generateFailed'))
          } finally {
            setBusy(false)
            if (dockRuns.get(runKey()) === run) dockRuns.delete(runKey())
          }
        }

        if (!open) {
          return h('button', {
            type: 'button',
            style: buttonStyle,
            title: t('generateToChatHint'),
            onClick: () => { setOpen(true); setNote(undefined) },
          }, t('generateToChat'))
        }
        return h('div', { style: dockStyle, 'data-minimax-generate-dock': true },
          h('div', { style: rowStyle },
            h('button', {
              type: 'button',
              style: mode === 'image' ? tabActiveStyle : tabStyle,
              'data-minimax-dock-mode': 'image',
              onClick: () => { switchMode('image') },
            }, t('generateImage')),
            h('button', {
              type: 'button',
              style: mode === 'video' ? tabActiveStyle : tabStyle,
              'data-minimax-dock-mode': 'video',
              onClick: () => { switchMode('video') },
            }, t('generateVideo'))),
          h('input', {
            value: prompt,
            placeholder: t('generatePrompt'),
            style: dockInputStyle,
            disabled: busy,
            onChange: (event: { target: { value: string } }) => setPrompt(event.target.value),
          }),
          mode === 'video'
            ? h('div', { style: rowStyle, 'data-minimax-dock-video-options': true },
              select(choice.model, next => setVideoModel(next), choice.models),
              select(String(choice.duration), next => setDuration(Number(next)), choice.durations.map(String)),
              select(choice.resolution, next => setResolution(next), choice.resolutions),
              select(choice.ratio, next => setRatio(next), choice.ratios))
            : null,
          h('div', { style: rowStyle },
            h('button', {
              type: 'button',
              style: buttonStyle,
              disabled: busy || prompt.trim() === '',
              onClick: () => { void (mode === 'video' ? sendVideo() : send()) },
            }, busy ? (mode === 'video' ? t('generateVideoRunning') : t('generateRunning')) : t('generateRun')),
            busy && mode === 'video'
              ? h('button', {
                type: 'button',
                style: buttonStyle,
                'data-minimax-dock-cancel': true,
                onClick: () => { cancelRun() },
              }, t('generateVideoCancel'))
              : null,
            h('button', {
              type: 'button',
              style: buttonStyle,
              disabled: busy,
              onClick: () => { setOpen(false); setPrompt(''); setNote(undefined) },
            }, '✕')),
          note === undefined ? null : noteBlock(t, note),
          h('div', { style: mutedStyle }, mode === 'video' ? t('generateDockVideoHint') : t('generateToChatHint')),
          video === undefined
            ? null
            : h('div', { style: rowStyle, 'data-minimax-dock-video': true },
              h('span', null, t('generateVideoDone')),
              h('a', {
                href: video.url,
                target: '_blank',
                rel: 'noreferrer',
                style: linkStyle,
              }, t('generateVideoOpen')),
              h('a', { href: video.url, download: 'minimax-h3-video.mp4', style: linkStyle }, t('generateDownload'))),
        )
      }

      /**
       * The dock, only while it is switched on and this plugin's provider is
       * the one in effect.
       *
       * The entry spends this account's generation allowance, so it belongs to
       * the MiniMax provider the same way the balance does: with another
       * connector's model selected it would offer a picture the next request
       * has nothing to do with. It is also off until the person asks for it,
       * because it is a button in the tool row of every composer.
       */
      function GenerateDockGate(props: SlotProps) {
        const [status] = useStatus()
        const display = useDisplayPreferences()
        const projection = props.useProjection?.('modelSelection')
        const directory = useModelDirectorySelection(props.sessionId)
        // The entry belongs to the provider the next request will actually
        // use, so it follows the same rule as the balance: with the model
        // directory present the directory decides, and a selection that
        // cannot be read hides the entry rather than guessing. A host
        // without the directory falls back to the raw projection.
        if (directory.available) {
          if (directory.selection?.current?.provider !== MINIMAX_PROVIDER_ID) return null
        } else {
          const provider = (projection?.next ?? projection?.lastUsed)?.provider
          if (provider !== undefined && provider !== MINIMAX_PROVIDER_ID) return null
        }
        const showDock = display.values.showGenerateDock ?? status?.showGenerateDock
        if (showDock !== true) return null
        return h(GenerateDock, props)
      }

      /** The small count-up icon in the sidebar rail. */
      function PanelIcon(props: SlotProps): unknown {
        const size = props.size ?? 18
        return h('svg', {
          viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
        },
          h('path', { d: 'M4 16.5c3.4-1 4.7-6.6 8.2-6.6 2.2 0 2.9 3.1 5.4 3.1' }),
          h('path', { d: 'M4 20h16' }),
          h('circle', { cx: 12, cy: 5.5, r: 2 }),
        )
      }

      /**
       * Compact panel grid style.
       *
       * The console keeps the same information as the plugin page, but leaves
       * out the generation form: the sidebar is for a glance at the account,
       * while a generation belongs in the conversation or on the plugin page.
       */
      const panelRootStyle = {
        height: '100%', boxSizing: 'border-box' as const, overflowY: 'auto' as const,
        padding: '16px', background: 'var(--dsh-panel-background, Canvas)',
        color: 'var(--dsh-panel-foreground, CanvasText)', fontSize: '13px', lineHeight: 1.6,
      }
      const panelHeadStyle = { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }
      const panelGridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '8px' }
      const panelButtonStyle = {
        appearance: 'none' as const, borderRadius: '6px',
        border: '1px solid var(--dsh-panel-border, currentColor)', background: 'transparent',
        color: 'inherit', cursor: 'pointer', font: 'inherit', fontSize: '12px', padding: '2px 10px',
      }
      const panelPrimaryButtonStyle = {
        ...panelButtonStyle, borderColor: 'var(--dsh-success, #15803d)',
        background: 'var(--dsh-success, #15803d)', color: 'var(--dsh-panel-background, Canvas)',
      }
      const panelBarStyle = {
        height: '4px', borderRadius: '999px', overflow: 'hidden',
        background: 'var(--dsh-muted, rgba(127,127,127,0.1))', marginTop: '4px',
      }
      const panelBarFillStyle = { height: '100%', background: 'var(--dsh-success, #15803d)' }

      /**
       * One limit window in the console: a label, the percent, a bar, and the
       * reset the server announced.
       */
      function panelWindowRow(
        t: (key: string, params?: Record<string, unknown>) => string,
        label: string,
        value?: { usedPercent: number; resetAtMs: number },
        showRemaining = false,
      ): unknown {
        if (value === undefined) return null
        const percent = Math.max(0, Math.min(100, value.usedPercent))
        return h('div', { style: { borderTop: '1px solid var(--dsh-panel-border, currentColor)', paddingTop: '6px' } },
          h('div', { style: rowStyle },
            h('span', null, label),
            h('span', null, showRemaining
              ? t('remaining', { percent: remainingPercent(value.usedPercent) })
              : t('used', { percent: Math.round(value.usedPercent) }))),
          h('div', { style: panelBarStyle }, h('div', { style: { ...panelBarFillStyle, width: `${percent}%` } })),
          h('div', { style: mutedStyle }, t('resetIn', { duration: countdown(value.resetAtMs) })),
        )
      }

      /** The sidebar console: one ticker, one action path, no separate state source. */
      function ConsolePanel(props: SlotProps): unknown {
        const [status, refresh] = useStatus()
        const t = props.t ?? ((key: string, params?: Record<string, unknown>) => {
          const template = zh[key] ?? key
          return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''))
        })
        // All hooks stay above the render, including the switch component's
        // own state, so no status value can change the hook order.
        const [busy, setBusy] = React.useState<string | undefined>(undefined)
        const [note, setNote] = React.useState<string | undefined>(undefined)
        const [pendingCard, setPendingCard] = React.useState<string | undefined>(undefined)

        const run = async (action: string, body: Record<string, unknown>, failure: string, success?: string, already?: string): Promise<void> => {
          setBusy(action)
          setNote(undefined)
          const answer = await act(action, body)
          const text = actionNote(answer, t, failure, success, already)
          if (text !== undefined) setNote(text)
          setPendingCard(undefined)
          setBusy(undefined)
        }

        const credits_ = status?.credits
        const rateLimit = status?.rateLimit
        const preferences = status?.preferences
        const signin = status?.signin
        const fallback = preferences?.fallbackEnabled
        const highCost = preferences?.creditFirstForHighCost
        const highCostBlocked = fallback === false
        const cards = (status?.resetCards?.cards ?? []).filter(card =>
          card.outBizNo !== undefined && card.sourceType !== undefined && card.expiresAtMs > Date.now())
        const creditFallbackLabel = t('spendFallback')
        const creditHighCostLabel = highCostBlocked ? t('spendNeedFallbackShort') : t('spendHighCost')
        const updated = credits_?.updatedAtMs === undefined
          ? undefined
          : t('updated', { time: new Date(credits_!.updatedAtMs!).toLocaleTimeString() })

        return h('main', { style: panelRootStyle, 'data-minimax-console': true },
          h('div', { style: panelHeadStyle },
            h('h1', { style: { margin: 0, fontSize: '18px', fontWeight: 600 } }, t('panelTitle')),
            h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button', style: panelButtonStyle, disabled: busy !== undefined,
              onClick: () => { refresh() },
            }, t('panelReload')),
            h('button', { type: 'button', style: panelButtonStyle, onClick: () => props.onClose?.() }, t('panelBack')),
          ),
          h('div', { style: mutedStyle, marginBottom: '10px' }, t('panelSubtitle'), updated === undefined ? '' : ` · ${updated}`),
          status === undefined ? h('div', { style: mutedStyle }, t('panelUpdating')) : null,
          h('div', { style: panelGridStyle },
            h('div', { style: boxStyle, 'data-minimax-console-credits': true },
              h('div', { style: boxTitleStyle }, t('creditsBox')),
              credits_?.state === 'ok'
                ? h('div', null,
                  h('div', { style: bigNumberStyle }, credits(credits_.total, 2)),
                  row(t('free'), credits(credits_.free, 3)),
                  row(t('purchased'), credits(credits_.purchased, 3)),
                  credits_.expiring !== undefined && credits_.expiring > 0
                    ? row(t('expiring'), credits(credits_.expiring, 2))
                    : null,
                  row(t('nextExpiry'), day(credits_.nextExpiryAtMs)))
                : h('div', { style: mutedStyle }, t('creditsUnavailable')),
            ),
            h('div', { style: boxStyle, 'data-minimax-console-plan': true },
              h('div', { style: boxTitleStyle }, t('planTitle')),
              planLine(t, status?.plan),
              rateLimit?.state === 'ok'
                ? h('div', null,
                  panelWindowRow(t, t('windowShort'), rateLimit.interval),
                  panelWindowRow(t, t('windowWeekly'), rateLimit.weekly, true))
                : h('div', { style: mutedStyle },
                  rateLimit?.reason === 'no-subscription' ? t('planNoSubscription') : t('planUnavailable')),
            ),
            h('div', { style: boxStyle, 'data-minimax-console-spend': true },
              h('div', { style: boxTitleStyle }, t('spendTitle')),
              h('div', { style: mutedStyle }, t('spendOrder')),
              preferences === undefined ? h('div', { style: mutedStyle }, t('spendUnknownShort')) : null,
              h('label', { style: checkboxStyle },
                h('input', {
                  type: 'checkbox', checked: fallback === true, disabled: busy !== undefined,
                  onChange: (event: { target: { checked: boolean } }) => {
                    void run('creditFallback', { enabled: event.target.checked }, 'spendFailed', 'spendUpdated')
                  },
                }),
                h('span', null, creditFallbackLabel)),
              h('label', { style: checkboxStyle, opacity: highCostBlocked ? 0.6 : 1 },
                h('input', {
                  type: 'checkbox', checked: highCost === true, disabled: highCostBlocked || busy !== undefined,
                  onChange: (event: { target: { checked: boolean } }) => {
                    void run('creditFirstForHighCost', { enabled: event.target.checked }, 'spendFailed', 'spendUpdated')
                  },
                }),
                h('span', null, creditHighCostLabel)),
            ),
            h('div', { style: boxStyle, 'data-minimax-console-reset': true },
              h('div', { style: boxTitleStyle }, t('resetTitle')),
              cards.length === 0
                ? h('div', { style: mutedStyle }, t('resetEmpty'))
                : h('div', null, ...cards.map(card => {
                  const key = card.id ?? card.outBizNo!
                  return h('div', { key, style: resetCardStyle, 'data-minimax-console-reset-card': key },
                    h('div', { style: resetCardHeadStyle },
                      h('span', { style: resetCardNameStyle }, resetCardName(t, card)),
                      h('span', { style: resetCardDateStyle }, day(card.expiresAtMs))),
                    h('div', { style: resetCardActionsStyle },
                      pendingCard === key
                        ? h('button', {
                          type: 'button', style: { ...panelPrimaryButtonStyle, ...nowrapButtonStyle }, disabled: busy !== undefined,
                          onClick: () => {
                            void run('resetCardUse', {
                              sourceType: card.sourceType, outBizNo: card.outBizNo, confirm: true,
                            }, 'resetFail', 'resetDone')
                          },
                        }, busy === 'resetCardUse' ? t('resetWorking') : t('resetConfirm'))
                        : h('button', {
                          type: 'button', style: { ...panelButtonStyle, ...nowrapButtonStyle }, disabled: busy !== undefined,
                          onClick: () => { setPendingCard(key); setNote(undefined) },
                        }, t('resetUse')),
                      pendingCard === key
                        ? h('button', {
                          type: 'button', style: { ...panelButtonStyle, ...nowrapButtonStyle }, disabled: busy !== undefined,
                          onClick: () => setPendingCard(undefined),
                        }, '✕')
                        : null),
                  )
                })),
            ),
            h('div', { style: boxStyle, 'data-minimax-console-signin': true },
              h('div', { style: boxTitleStyle }, t('signinTitle')),
              signin?.today === undefined
                ? h('div', { style: mutedStyle }, t('signinUnavailable'))
                : h('div', null,
                  h('div', { style: bigNumberStyle }, t('signinToday', {
                    day: signin.today!.dayNo, points: signin.today!.points,
                  })),
                  h('div', { style: mutedStyle },
                    signin.today!.claimed ? t('signinClaimed') : signin.today!.claimable ? t('signinClaimable') : t('signinUnavailable')),
                  signin.cyclePoints === undefined
                    ? null
                    : h('div', { style: mutedStyle }, t('signinCycle', { points: signin.cyclePoints })),
                  h('label', { style: checkboxStyle },
                    h('input', {
                      type: 'checkbox', checked: signin.autoCheckin === true, disabled: busy !== undefined,
                      'data-minimax-auto-checkin': true,
                      onChange: (event: { target: { checked: boolean } }) => {
                        void run('settings', { autoCheckin: event.target.checked }, 'requestFail', 'autoUpdated')
                      },
                    }),
                    h('span', null, t('signinAuto'))),
                  signin.today!.claimable === true
                    ? h('button', {
                      type: 'button', style: panelPrimaryButtonStyle, disabled: busy !== undefined,
                      onClick: () => { void run('claim', {}, 'signinFail', 'signinDone', 'signinAlready') },
                    }, busy === 'claim' ? t('signinWorking') : t('signinClaim'))
                    : null),
            ),
            // The account's own daily usage, as a bar chart across the whole
            // row with the numbers written out under it: the console has the
            // width for a day a bar, and the plugin page carries the year.
            usageDailyBlock(t, status?.usageProfile, { days: 30 }),
          ),
          note === undefined ? null : h('div', { style: { marginTop: '8px', fontSize: '12px' }, role: 'status' }, note),
        )
      }

      /**
       * Ask the host to do something, and let the card read the result.
       *
       * The answer is returned as well as read: an action that was refused
       * says why in its own body, and a control that shows the reason is more
       * use than one that only re-reads the state and looks unchanged.
       *
       * A request that never reached the route, and one the route answered
       * with something other than JSON, come back as a refusal carrying a
       * machine reason. The answer is never `undefined`: a caller that cannot
       * tell a refusal from silence has to guess, and guessing is how a
       * check-in that granted nothing came to be reported as a success
       * (issue #17).
       */
      async function act(action: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
        let answer: Record<string, unknown> = { ok: false, reason: 'network' }
        try {
          const response = await fetch(`${ACTION_PATH}?action=${encodeURIComponent(action)}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body ?? {}),
          })
          const text = await response.text()
          let parsed: Record<string, unknown> | undefined
          try {
            if (text.length > 0) {
              const value = JSON.parse(text) as unknown
              if (typeof value === 'object' && value !== null) parsed = value as Record<string, unknown>
            }
          } catch {
            // A body that is not JSON is still an answer; it is the status
            // that says what kind.
            parsed = undefined
          }
          if (parsed === undefined) {
            answer = { ok: false, reason: response.ok ? 'unreadable' : 'http', status: response.status }
          } else if (!response.ok && parsed.ok !== false) {
            // A refusal that arrived with a status and a body that does not
            // say so: the status is the stronger of the two, since a route
            // that succeeded answers 200.
            answer = { ...parsed, ok: false, reason: 'http', status: response.status }
          } else {
            answer = parsed
          }
        } catch {
          answer = { ok: false, reason: 'network' }
        }
        // Read the state the host produced, so the card shows what happened.
        void load()
        return answer
      }

      /**
       * Why an action did not succeed, in the host's own words when it gave
       * any and in this card's words when it did not.
       */
      function answerError(
        answer: Record<string, unknown>,
        t: (key: string, params?: Record<string, unknown>) => string,
      ): string {
        if (typeof answer.error === 'string' && answer.error.length > 0) return answer.error
        if (answer.reason === 'http') return t('actionHttp', { status: answer.status ?? '' })
        if (answer.reason === 'unreadable') return t('actionUnreadable')
        if (answer.reason === 'network') return t('actionNetwork')
        return t('actionFailed')
      }

      /**
       * The note an action's answer earns.
       *
       * Only `ok === true` is a success. A pending outcome is neither a
       * success nor a failure: the check-in is recorded, and the credits are
       * still waiting to appear in the ledger, so it says that without a
       * "failed" prefix. Everything else — a refusal, a host that answered
       * with something other than JSON, a request that never left — is a
       * failure, and says why. A check-in the server says was already claimed
       * grants nothing, so it says that rather than report a success (issue
       * #17).
       */
      function actionNote(
        answer: Record<string, unknown>,
        t: (key: string, params?: Record<string, unknown>) => string,
        failure: string,
        success?: string,
        already?: string,
      ): string | undefined {
        const outcome = typeof answer.outcome === 'string' ? answer.outcome : undefined
        if (outcome === 'pending') return t('signinPending')
        if (answer.ok !== true) return t(failure, { error: answerError(answer, t) })
        const claim = typeof answer.claim === 'object' && answer.claim !== null
          ? answer.claim as { result?: unknown; points?: unknown }
          : undefined
        if (already !== undefined && (outcome === 'already' || claim?.result === 2)) return t(already)
        if (outcome === 'unconfirmed') return t('signinUnconfirmed')
        if (success === undefined) return undefined
        return t(success, { points: typeof claim?.points === 'number' ? claim.points : 0 })
      }

      /**
       * The check-in as the plugin page offers it: the same answer the
       * console reads, reported beside the block that asked for it.
       */
      async function claimWithFeedback(
        accountId: string | undefined,
        t: (key: string, params?: Record<string, unknown>) => string,
        report: (text: string) => void,
      ): Promise<void> {
        const answer = await act('claim', accountId === undefined ? {} : { accountId })
        const text = actionNote(answer, t, 'signinFail', 'signinDone', 'signinAlready')
        if (text !== undefined) report(text)
      }

      /**
       * The sign-in block.
       *
       * The plugin can sign in on its own: the person authorizes in their own
       * browser, and the plugin never sees a password. When the desktop app
       * is already signed in, that credential is used and this block says so.
       */
      function loginBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        login: StatusDocument['login'],
        refresh: () => void,
      ): unknown {
        if (login === undefined) return null
        if (login.state === 'signed-in') {
          return h('div', { style: boxStyle, 'data-minimax-login': true },
            row(t('loginTitle'), login.source === 'plugin' ? t('loginPlugin') : t('loginDesktop')),
          )
        }
        if (login.state === 'pending') {
          return h('div', { style: boxStyle, 'data-minimax-login': true },
            row(t('loginTitle'), t('loginPending')),
            login.userCode !== undefined && login.userCode.length > 0
              ? row(t('loginCode'), login.userCode)
              : null,
            login.verificationUriComplete !== undefined && login.verificationUriComplete.length > 0
              ? h('a', {
                  href: login.verificationUriComplete,
                  target: '_blank',
                  rel: 'noreferrer',
                  style: linkStyle,
                }, t('loginOpen'))
              : null,
            h('button', { type: 'button', style: actionButtonStyle, onClick: () => { void act('login-poll') } }, t('loginPolled')),
          )
        }
        return h('div', { style: boxStyle, 'data-minimax-login': true },
          row(t('loginTitle'), t('loginSignedOut')),
          h('button', { type: 'button', style: actionButtonStyle, onClick: () => { void act('login-start') } }, t('loginStart')),
        )
      }

      /**
       * The check-in block.
       *
       * The cycle is seven days; the card shows which day it is and what the
       * day is worth, and lets the person claim it — or leave it to the
       * plugin, once a day, and only when the server says the day can be
       * claimed.
       */
      function signinBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        signin: StatusDocument['signin'],
        refresh: () => void,
        note?: string,
        report?: (text: string) => void,
      ): unknown {
        if (signin === undefined) return null
        // The day's status sits at the title's right end: it is a property of
        // the whole block, not of the day-count row below it.
        return h('div', { style: boxStyle, 'data-minimax-signin': true },
          h('div', { style: rowStyle },
            h('span', { style: boxTitleStyle }, t('signinTitle')),
            h('span', { style: mutedStyle },
              signin.today === undefined
                ? t('signinUnavailable')
                : signin.today.claimed
                  ? t('signinClaimed')
                  : signin.today.claimable ? t('signinClaimable') : t('signinUnavailable'))),
          signin.today === undefined
            ? h('div', { style: mutedStyle }, t('signinUnavailable'))
            : h('div', { style: rowStyle },
              h('span', null, t('signinToday', { day: signin.today.dayNo, points: signin.today.points }))),
          (signin.days ?? []).length === 0
            ? null
            : h('div', { style: dayRowStyle },
              ...(signin.days ?? []).map(day_ =>
                h('span', {
                  key: `day-${day_.dayNo}`,
                  title: `${day_.dayNo}: ${day_.points}`,
                  style: {
                    ...dayDotStyle,
                    ...day_.isToday ? dayTodayStyle : {},
                    ...day_.status === 3 ? dayClaimedStyle : {},
                  },
                }, String(day_.dayNo)))),
          signin.cyclePoints !== undefined
            ? h('div', { style: mutedStyle }, t('signinCycle', { points: signin.cyclePoints }))
            : null,
          signin.lastClaimDay !== undefined && signin.lastClaimConfirmed === true
            ? h('div', { style: mutedStyle }, t('signinLast', { day: signin.lastClaimDay, points: signin.lastClaimPoints ?? 0 }))
            : null,
          h('div', { style: rowStyle },
            h('label', { style: checkboxStyle },
              h('input', {
                type: 'checkbox',
                checked: signin.autoCheckin === true,
                onChange: (event: { target?: { checked?: boolean } }) => {
                  void act('settings', { autoCheckin: event.target?.checked === true })
                },
              }),
              h('span', null, t('signinAuto'))),
            signin.today?.claimable === true
              ? h('button', {
                type: 'button',
                style: actionButtonStyle,
                onClick: () => {
                  if (report === undefined) void act('claim')
                  else void claimWithFeedback(undefined, t, report)
                },
              }, t('signinClaim'))
              : null,
          ),
          note === undefined
            ? null
            : h('div', { style: mutedStyle, role: 'status', 'data-minimax-signin-note': true }, note),
          signin.error !== undefined ? h('div', { style: mutedStyle }, signin.error) : null,
        )
      }

      /**
       * The account pool: every account the plugin holds, which one requests
       * are sent with, and the per-account check-in.
       *
       * A single-account installation sees one row and the add button; nothing
       * about its sign-in changes. Once a second account is added, the risk
       * notice is shown beside the list: pooling accounts to get around one
       * account's daily allowance is what MiniMax's terms speak to.
       */
      /** The label for a cooldown's reason, in the reader's language. */
      const cooldownReasonKey = (reason: string | undefined): string =>
        reason === 'rate-limited' ? 'rotationReasonRateLimited'
          : reason === 'quota' ? 'rotationReasonQuota'
            : reason === 'credentials' ? 'rotationReasonCredentials'
              : 'rotationReasonActive'

      /** The label for why the pool chose the account it chose. */
      const selectionReasonKey = (reason: string | undefined): string =>
        reason === 'cooling-down' ? 'rotationReasonCoolingDown'
          : reason === 'needs-login' ? 'rotationReasonNeedsLogin'
            : reason === 'all-unavailable' ? 'rotationReasonAllUnavailable'
              : 'rotationReasonActive'

      function accountsBlock(
        t: (key: string, params?: Record<string, unknown>) => string,
        accounts: StatusDocument['accounts'],
        accountLogin: StatusDocument['accountLogin'],
        rotation: StatusDocument['rotation'],
        autoSelect: boolean | undefined,
        note?: string,
        report?: (text: string) => void,
      ): unknown {
        if (accounts === undefined && accountLogin === undefined) return null
        const list = accounts ?? []
        const pooled = list.length > 1 || accountLogin !== undefined
        const labelOf = (id: string): string => {
          if (id === 'default') return t('accountMain')
          const index = list.findIndex(account => account.id === id)
          const found = list[index]
          return found === undefined ? id : found.label ?? t('accountN', { n: index + 1 })
        }
        return h('div', { style: boxStyle, 'data-minimax-accounts': true },
          h('div', { style: boxTitleStyle }, t('accountsTitle')),
          pooled
            ? h('div', { style: { ...mutedStyle, ...warnStyle }, 'data-minimax-accounts-warning': true }, t('accountsRisk'))
            : null,
          ...list.map((account, index) => {
            const label = account.id === 'default'
              ? t('accountMain')
              : account.label ?? t('accountN', { n: index + 1 })
            const statusLine = account.state === 'signed-in'
              ? account.daysRemaining === undefined
                ? t('accountSignedInNoExpiry')
                : t('accountSignedIn', { days: account.daysRemaining })
              : account.state === 'expired'
                ? t('accountExpired')
                : account.needsLogin === true ? t('accountNeedsLogin') : t('accountSignedOut')
            const cooldownMs = account.cooldownUntilMs === undefined ? 0 : account.cooldownUntilMs - Date.now()
            const cooldownLine = cooldownMs > 0
              ? t('accountCoolingDown', {
                  minutes: Math.max(1, Math.ceil(cooldownMs / 60000)),
                  reason: t(cooldownReasonKey(account.cooldownReason)),
                })
              : null
            const signin = account.signin
            const signinLine = signin === undefined
              ? null
              : signin.claimedToday === true
                ? t('accountClaimedToday')
                : signin.claimableToday === true
                  ? t('accountClaimable')
                  : signin.lastClaimDay !== undefined && signin.lastClaimConfirmed === true
                    ? t('accountLastClaim', { day: signin.lastClaimDay, points: signin.lastClaimPoints ?? 0 })
                    : null
            return h('div', {
              key: account.id,
              style: { display: 'flex', flexDirection: 'column', gap: '2px' },
              'data-minimax-account': account.id,
            },
              h('div', { style: rowStyle },
                h('span', null,
                  label,
                  account.active === true ? ` · ${t('accountCurrent')}` : ''),
                h('span', { style: mutedStyle }, statusLine)),
              signinLine === null ? null : h('div', { style: mutedStyle }, signinLine),
              cooldownLine === null ? null : h('div', { style: mutedStyle, 'data-minimax-account-cooldown': true }, cooldownLine),
              signin?.error !== undefined ? h('div', { style: mutedStyle }, signin.error) : null,
              h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                account.active !== true && account.state === 'signed-in'
                  ? h('button', {
                      type: 'button',
                      'data-minimax-account-switch': account.id,
                      style: actionButtonStyle,
                      onClick: () => { void act('switchAccount', { accountId: account.id }) },
                    }, t('accountSwitch'))
                  : null,
                signin?.claimableToday === true && account.state === 'signed-in'
                  ? h('button', {
                      type: 'button',
                      'data-minimax-account-claim': account.id,
                      style: actionButtonStyle,
                      onClick: () => {
                        if (report === undefined) void act('claim', { accountId: account.id })
                        else void claimWithFeedback(account.id, t, report)
                      },
                    }, t('accountClaim'))
                  : null,
                account.id !== 'default'
                  ? h('button', {
                      type: 'button',
                      'data-minimax-account-remove': account.id,
                      style: actionButtonStyle,
                      onClick: () => { void act('account-remove', { accountId: account.id }) },
                    }, t('accountRemove'))
                  : null,
              ),
            )
          }),
          rotation?.lastSelection === undefined || list.length < 2
            ? null
            : h('div', { style: mutedStyle, 'data-minimax-rotation': true },
                t('rotationLastPick', {
                  account: labelOf(rotation.lastSelection.accountId),
                  reason: t(selectionReasonKey(rotation.lastSelection.reason)),
                })),
          pooled
            ? h('label', { style: checkboxStyle, 'data-minimax-auto-select': true },
                h('input', {
                  type: 'checkbox',
                  checked: autoSelect === true,
                  onChange: (event: { target?: { checked?: boolean } }) => {
                    const enabled = event.target?.checked === true
                    void act('autoSelect', { autoSelect: enabled }).then(answer => {
                      if (report === undefined) return
                      if (answer.ok !== true) {
                        report(t('autoSelectFailed'))
                        return
                      }
                      const chosen = answer.activeId
                      report(typeof chosen === 'string' && chosen.length > 0
                        ? t('autoSelectChosen', { account: labelOf(chosen) })
                        : t('autoSelectOn'))
                    })
                  },
                }),
                h('span', null, t('autoSelectLabel')))
            : null,
          accountLogin === undefined
            ? h('button', {
                type: 'button',
                'data-minimax-account-add': true,
                style: actionButtonStyle,
                onClick: () => { void act('account-login-start') },
              }, t('accountAdd'))
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' }, 'data-minimax-account-login': true },
                h('div', { style: mutedStyle }, t('accountLoginPending')),
                accountLogin.userCode !== undefined && accountLogin.userCode.length > 0
                  ? row(t('loginCode'), accountLogin.userCode)
                  : null,
                accountLogin.verificationUriComplete !== undefined && accountLogin.verificationUriComplete.length > 0
                  ? h('a', {
                      href: accountLogin.verificationUriComplete,
                      target: '_blank',
                      rel: 'noreferrer',
                      style: linkStyle,
                    }, t('loginOpen'))
                  : null,
                h('button', {
                    type: 'button',
                    'data-minimax-account-login-poll': true,
                    style: actionButtonStyle,
                    onClick: () => { void act('account-login-poll') },
                  }, t('loginPolled')),
              ),
          note === undefined
            ? null
            : h('div', { style: mutedStyle, role: 'status', 'data-minimax-accounts-note': true }, note),
        )
      }

      /**
       * The card on the plugin's own page.
       *
       * The summary view is the one line the plugin list shows; the page view
       * is the full card, where the expiry detail belongs.
       */
      /**
       * The generation panel.
       *
       * A picture comes back in one answer; a video is a task that takes a
       * minute and a half, so it is polled until the upstream says it is
       * done. The choices come from the server rather than from this half, so
       * they are the ones the upstream actually serves.
       */
      function GenerationPanel(props: SlotProps) {
        const [status] = useStatus()
        const t = props.t ?? ((key: string, params?: Record<string, unknown>) => {
          const template = zh[key] ?? key
          return template.replace(/\\{(\\w+)\\}/g, (_match, name: string) => String(params?.[name] ?? ''))
        })
        const options = status?.generation
        const [mode, setMode] = React.useState<'image' | 'video'>('image')
        const [prompt, setPrompt] = React.useState('')
        const [model, setModel] = React.useState('')
        const [aspect, setAspect] = React.useState('auto')
        const [area, setArea] = React.useState('4K')
        const [videoModelChosen, setVideoModel] = React.useState('')
        const [duration, setDuration] = React.useState(5)
        const [resolution, setResolution] = React.useState('2K')
        const [ratio, setRatio] = React.useState('16:9')
        const [busy, setBusy] = React.useState(false)
        const [note, setNote] = React.useState<Note | undefined>(undefined)
        const [picture, setPicture] = React.useState<{ dataUrl: string; size?: string; saved?: boolean } | undefined>(undefined)
        const [video, setVideo] = React.useState<{ url: string; status?: string } | undefined>(undefined)

        const imageModels = options?.imageModels ?? ['MiniMax-H3-Image']

        // The video models do not accept the same lengths, resolutions or
        // ratios, and which model an account may use at all is the plan's
        // decision. So the lists below follow the chosen model rather than a
        // single global set: offering a combination that is certain to be
        // refused only spends the reader's time. The composer entry asks the
        // same question through the same function, so the two cannot drift
        // apart.
        const choice = videoChoice(options, { model: videoModelChosen, duration, resolution, ratio })
        const videoModels = choice.models
        const videoModel = choice.model
        const videoDurations = choice.durations
        const videoResolutions = choice.resolutions
        const videoRatios = choice.ratios
        const chosenDuration = choice.duration
        const chosenResolution = choice.resolution
        const chosenRatio = choice.ratio

        /** Ask for a picture; the answer carries the bytes inline. */
        async function makeImage(): Promise<void> {
          setBusy(true)
          setNote(undefined)
          setVideo(undefined)
          try {
            const response = await fetch(GENERATE_PATH, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                kind: 'image',
                prompt,
                model: model === '' ? undefined : model,
                aspectRatio: aspect,
                area,
              }),
            })
            const body = await response.json() as GenerationFailure & {
              ok?: boolean
              dataUrl?: string
              size?: string
              attachment?: { attachmentId?: string }
            }
            if (body.ok !== true || body.dataUrl === undefined) {
              setNote(generationNote(t, body))
              return
            }
            setPicture({ dataUrl: body.dataUrl, size: body.size, saved: body.attachment !== undefined })
          } catch {
            setNote(t('generateFailed'))
          } finally {
            setBusy(false)
          }
        }

        /** Start a video task, then wait for it the way the upstream does. */
        async function makeVideo(): Promise<void> {
          setBusy(true)
          setNote(undefined)
          setPicture(undefined)
          try {
            const response = await fetch(GENERATE_PATH, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                kind: 'video',
                prompt,
                model: videoModel,
                duration: chosenDuration,
                resolution: chosenResolution,
                ratio: chosenRatio,
              }),
            })
            const body = await response.json() as GenerationFailure & { ok?: boolean; taskId?: string }
            if (body.ok !== true || body.taskId === undefined) {
              setNote(generationNote(t, body))
              return
            }
            // The task takes a minute and a half; the upstream is asked every
            // ten seconds, the way its own documentation recommends.
            for (let attempt = 0; attempt < 60; attempt += 1) {
              await new Promise(resolve => setTimeout(resolve, 10000))
              const polled = await fetch(`${GENERATE_PATH}?taskId=${encodeURIComponent(body.taskId)}`)
              const task = await polled.json() as GenerationFailure & { status?: string; url?: string }
              if (task.url !== undefined) {
                setVideo({ url: task.url, status: task.status })
                setNote(undefined)
                return
              }
              if (task.status !== undefined && /fail|cancel/i.test(task.status)) {
                setNote(generationNote(t, task))
                return
              }
            }
            setNote(t('generateFailed'))
          } catch {
            setNote(t('generateFailed'))
          } finally {
            setBusy(false)
          }
        }

        const select = (value: string, onChange: (next: string) => void, values: string[]) =>
          h('select', {
            value,
            style: selectStyle,
            onChange: (event: { target: { value: string } }) => onChange(event.target.value),
          }, ...values.map(option => h('option', { key: option, value: option }, option)))

        return h('div', { style: genCardStyle, 'data-minimax-generation': true },
          h('div', { style: cardTitleStyle }, t('generateTitle')),
          h('div', { style: rowStyle },
            h('button', {
              type: 'button',
              style: mode === 'image' ? tabActiveStyle : tabStyle,
              onClick: () => { setMode('image'); setPicture(undefined); setVideo(undefined) },
            }, t('generateImage')),
            h('button', {
              type: 'button',
              style: mode === 'video' ? tabActiveStyle : tabStyle,
              onClick: () => { setMode('video'); setPicture(undefined); setVideo(undefined) },
            }, t('generateVideo'))),
          h('textarea', {
            value: prompt,
            placeholder: t('generatePrompt'),
            style: promptStyle,
            rows: 3,
            onChange: (event: { target: { value: string } }) => setPrompt(event.target.value),
          }),
          mode === 'image'
            ? h('div', { style: rowStyle },
              select(model === '' ? imageModels[0]! : model, setModel, imageModels),
              select(aspect, setAspect, options?.imageAspectRatios ?? ['auto', '16:9', '1:1']),
              select(area, setArea, options?.imageAreas ?? ['1K', '2K', '4K']))
            : h('div', { style: rowStyle },
              select(videoModel, setVideoModel, videoModels),
              select(String(chosenDuration), next => setDuration(Number(next)), videoDurations.map(String)),
              select(chosenResolution, setResolution, videoResolutions),
              select(chosenRatio, setRatio, videoRatios)),
          h('div', { style: rowStyle },
            h('button', {
              type: 'button',
              style: actionButtonStyle,
              disabled: busy || prompt.trim() === '',
              onClick: () => { void (mode === 'image' ? makeImage() : makeVideo()) },
            }, busy ? (mode === 'video' ? t('generateVideoRunning') : t('generateRunning')) : t('generateRun'))),
          note === undefined ? null : noteBlock(t, note),
          picture === undefined
            ? null
            : h('div', { style: generationResultStyle, 'data-minimax-generation-image': true },
              h('img', { src: picture.dataUrl, alt: prompt, style: generatedImageStyle }),
              h('div', { style: rowStyle },
                h('span', null, picture.size === undefined ? t('generateImageDone') : `${t('generateImageDone')} · ${picture.size}`),
                picture.saved === true ? h('span', null, t('generateSaved')) : null,
                h('a', { href: picture.dataUrl, download: 'minimax-h3-image.jpg', style: linkStyle }, t('generateDownload')))),
          video === undefined
            ? null
            : h('div', { style: generationResultStyle, 'data-minimax-generation-video': true },
              h('video', { src: video.url, controls: true, style: generatedVideoStyle }),
              h('div', { style: rowStyle },
                h('span', null, t('generateVideoDone')),
                h('a', { href: video.url, download: 'minimax-h3-video.mp4', style: linkStyle }, t('generateDownload')))),
          h('div', { style: mutedStyle }, t('generateHint')),
        )
      }

      /**
       * The page's opening: what this is, and where to say thanks.
       *
       * The Star link is the one thing on the page that leaves the app, so it
       * opens in a new tab and sends no referrer. It is a plain link: nothing
       * in the plugin's state depends on it. The version beside it is the
       * plugin's own, so a report can start with it.
       */
      function pageHeader(t: (key: string, params?: Record<string, unknown>) => string, status?: StatusDocument): unknown {
        const version = status?.diagnostics?.pluginVersion
        return h('div', { style: headerStyle, 'data-minimax-page-header': true },
          h('div', { style: logoStyle, 'aria-hidden': true }, 'M'),
          h('div', { style: { minWidth: 0 } },
            h('div', { style: titleStyle }, t('title')),
            h('div', { style: subtitleStyle }, t('pageSubtitle'))),
          h('div', { style: headerSideStyle },
            h('a', {
              style: starLinkStyle,
              href: REPO_STAR_URL,
              target: '_blank',
              rel: 'noreferrer',
              'data-minimax-star': true,
            }, t('starCta'), h('span', { style: starGlyphStyle }, '★')),
            version === undefined ? null : h('span', { style: versionBadgeStyle }, `v${version}`)),
        )
      }

      function PluginPage(props: SlotProps) {
        const [status, refresh] = useStatus()
        // The display choices, read from the shared store: the page draws
        // the switches, and the gate and the dock read the same values.
        const display = useDisplayPreferences()
        const t = props.t ?? ((key: string, params?: Record<string, unknown>) => {
          const template = zh[key] ?? key
          return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''))
        })
        // The page's own action note. It sits above every early return for
        // the same reason the two blocks below do: a hook that first appears
        // on a later render tears the page down.
        const [pageNote, setPageNote] = React.useState<string | undefined>(undefined)
        // spendBlock and resetBlock call React.useState internally but are
        // invoked as plain functions. They must therefore run before every
        // early return, otherwise the first render (status still undefined)
        // draws two fewer hooks than the next one and React tears the page
        // down with "Rendered more hooks than during the previous render".
        const spendSection = spendBlock(t, status?.preferences, refresh)
        const resetSection = resetBlock(t, status?.resetCards, refresh)
        const credits_ = status?.credits
        const usage = status?.usage
        const signin = status?.signin
        const login = status?.login
        const accounts = status?.accounts
        const accountLogin = status?.accountLogin
        const available = credits_?.state === 'ok' && credits_.total !== undefined

        if (props.view === 'summary') {
          if (!available) return h('span', null, t('unavailable'))
          return h('span', { 'data-minimax-credits-summary': true },
            t('balance', { total: credits(credits_!.total, 2) }),
            credits_!.expiring !== undefined && credits_!.expiring > 0
              ? ` · ${t('expiringIn', { amount: credits(credits_!.expiring, 2), date: day(credits_!.nextExpiryAtMs) })}`
              : '',
            signin?.today?.claimable === true ? ` · ${t('claimableToday')}` : '',
          )
        }

        if (!available) {
          return h('div', { style: pageStyle, 'data-minimax-page': true },
            pageHeader(t, status),
            h('div', { style: cardStyle, 'data-minimax-credits-card': true },
              h('div', { style: cardTitleStyle }, t('title')),
              h('div', { style: rowStyle },
                h('span', null, t('unavailable')),
                h('span', null, credits_?.state === 'expired' ? t('expired') : '')),
              // The reason, in the status route's own words: an expired desktop
              // grant is fixed by opening the app once, and a store this plugin
              // cannot read needs a sign-in from the card. Saying only
              // "unavailable" would send the reader the wrong way.
              status?.hint === undefined
                ? null
                : h('div', { style: mutedStyle, 'data-minimax-hint': true }, status.hint),
              loginBlock(t, login, refresh),
              accountsBlock(t, accounts, accountLogin, status?.rotation, status?.autoSelect, pageNote, setPageNote),
            ),
            // The generation panel does not need the balance: it spends the
            // account's generation allowance, not its credits, so it stays
            // usable even when the balance cannot be read.
            h(GenerationPanel, props),
          )
        }

        // The page's rows of hairline sections are gone: the card now reads as
        // a two-column grid of soft sub-cards. Row one is the balance and the
        // plan's windows, row two the check-in cycle and the next grants due,
        // row three this host's own usage across both columns, row four the
        // account's usage history across both.
        const lots = [...(credits_!.upcoming ?? [])].sort((a, b) => a.expireAtMs - b.expireAtMs)
        const windows = rateLimitRows(t, status?.rateLimit)
        // The tier and the day it ends, for an account that holds one. It
        // heads the plan box rather than standing on its own below it.
        const planHead = planLine(t, status?.plan)
        const profileLines = usageProfileRows(t, status?.usageProfile)
        const updated = credits_!.updatedAtMs !== undefined
          ? t('updated', { time: new Date(credits_!.updatedAtMs).toLocaleTimeString() })
          : undefined
        const loginLine = login?.state === 'signed-in'
          ? (login.source === 'plugin' ? t('loginPlugin') : t('loginDesktop'))
          : undefined
        return h('div', { style: pageStyle, 'data-minimax-page': true },
          pageHeader(t, status),
          h('div', { style: cardStyle, 'data-minimax-credits-card': true },
            h('div', { style: cardHeadStyle },
              h('span', { style: cardTitleStyle }, t('title')),
              h('span', { style: mutedStyle },
                [loginLine, updated].filter(line => line !== undefined).join(' · '))),
            h('div', { style: gridStyle },
              h('div', { style: boxStyle },
                h('div', { style: boxTitleStyle }, t('creditsBox')),
                h('div', { style: bigNumberStyle }, credits(credits_!.total, 2)),
                row(t('free'), credits(credits_!.free, 3)),
                row(t('purchased'), credits(credits_!.purchased, 3)),
                ...expiryRows(t, credits_).slice(0, 1)),
              h('div', { style: boxStyle, 'data-minimax-rate-limit': true },
                h('div', { style: boxTitleStyle }, t('planTitle')),
                // The tier heads the box, wearing the balance's own big number
                // size. An account without a plan has no headline to show, and
                // the invisible number keeps the windows lined up with the
                // balance box's rows instead.
                ...(planHead !== null
                  ? [planHead]
                  : windows.length > 0
                    ? [h('div', { style: { ...bigNumberStyle, visibility: 'hidden' as const }, 'aria-hidden': 'true' }, '—')]
                    : []),
                ...(windows.length > 0
                  ? windows
                  : [rateLimitFallback(t, status?.rateLimit)]),
                // Which window a request draws on is the plan's rule, and it
                // differs per model — the reason a 5-hour window can read low
                // while an M4 conversation is still spending.
                quotaNotice(t, status?.plan),
                ...resetCardRows(t, status?.resetCards, status?.rateLimit, status?.resetCardsError)),
              // The activity, above the rest of the grid: it says what a
              // request costs right now, which is the first thing worth
              // knowing before sending one.
              activityBlock(t, status?.activity),
              modelsBlock(t, status?.models),
              signinBlock(t, signin, refresh, pageNote, setPageNote),
              h('div', { style: boxStyle },
                h('div', { style: boxTitleStyle }, t('lots')),
                // The upstream already caps the list at the five soonest lots
                // with credits left; the sort only keeps that promise honest.
                ...(lots.length === 0
                  ? [h('div', { style: mutedStyle }, t('noLots'))]
                  : lots.map((lot, index) =>
                    h('div', { key: `${lot.expireAtMs}-${index}`, style: rowStyle },
                      h('span', null, day(lot.expireAtMs)),
                      h('span', null, credits(lot.amount, 2)))))),
              usage !== undefined
                ? h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage': true },
                  h('div', { style: boxTitleStyle }, t('usageTitle')),
                  row(t('usageTotal'), `${tokens(usage.inputTokens + usage.outputTokens + usage.cacheReadTokens)} tokens(≈¥${money(usage.estimatedCny)})`),
                  usage.requests > 0 ? row(t('requests', { count: usage.requests }), usage.lastModel ?? '') : null,
                )
                : null,
              profileLines.length > 0
                ? h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-usage-profile': true },
                  h('div', { style: boxTitleStyle }, t('accountUsage')),
                  h('div', { style: profileGridStyle },
                    ...profileLines.map((line, index) => h('div', { key: `profile-${index}` }, line))))
                : null,
              // The same history, read three ways: the figures in a row, the
              // models that spent the tokens, and the weekdays they were
              // spent on. The plain lines above say the same facts in words;
              // these say them in shapes.
              usageStatsBlock(t, status?.usageProfile),
              usageModelsBlock(t, status?.usageProfile),
              usageWeekdayBlock(t, status?.usageProfile),
              // The whole year of daily usage, at the page's own width, and
              // the numbers of the days that matter most: the year says
              // which days were busy, the list says how much.
              usageHeatmapBlock(t, status?.usageProfile, { cell: 10, gap: 3, fluid: true }),
              usageDailyBlock(t, status?.usageProfile, { days: 14, chart: false }),
              login !== undefined && login.state !== 'signed-in'
                ? h('div', { style: span2Style }, loginBlock(t, login, refresh))
                : null,
              accounts === undefined && accountLogin === undefined
                ? null
                : h('div', { style: span2Style }, accountsBlock(t, accounts, accountLogin, status?.rotation, status?.autoSelect, pageNote, setPageNote)),
              // The read-only facts, last in the card: a report is made from
              // them, and they are of no use to the person using the plugin.
              diagnosticsBlock(t, status?.diagnostics),
              // How the allowance and the credits are spent, and the one
              // control that spends a reset card: both are choices the person
              // makes, and both change something upstream.
              spendSection,
              resetSection,
              // Display choices: they take effect at once, with no draft to
              // save. The other things on this page are facts to read; these
              // are the controls, and they change only what is drawn. Each
              // sits in a block of its own, so one switch is one block.
              h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-pill-toggle': true },
                h('div', { style: boxTitleStyle }, t('displayTitle')),
                h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' } },
                  h('input', {
                    type: 'checkbox',
                    checked: (display.values.showPill ?? status?.showPill) !== false,
                    onChange: (event: { target: { checked: boolean } }) => {
                      // The switch moves at once and the host is asked to
                      // keep it; a refusal puts it back and says so.
                      display.save('showPill', event.target.checked)
                    },
                  }),
                  h('span', null, t('showPill')),
                ),
              ),
              // The picture entry is off until it is asked for: it is a
              // button in the tool row of every composer, and it spends the
              // account's generation allowance when it is used.
              h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-dock-toggle': true },
                h('div', { style: boxTitleStyle }, t('displayTitle')),
                h('label', { style: checkboxStyle },
                  h('input', {
                    type: 'checkbox',
                    checked: (display.values.showGenerateDock ?? status?.showGenerateDock) === true,
                    onChange: (event: { target: { checked: boolean } }) => {
                      display.save('showGenerateDock', event.target.checked)
                    },
                  }),
                  h('span', null, t('showGenerateDock')),
                ),
              ),
              // The sidebar console is on by default. Turning this off removes
              // both its rail entry and its main-panel registration, so no
              // empty console entry is left in the sidebar.
              h('div', { style: { ...boxStyle, ...span2Style } },
                h('div', { style: boxTitleStyle }, t('displayTitle')),
                h('label', { style: checkboxStyle },
                  h('input', {
                    type: 'checkbox',
                    'data-minimax-panel-toggle': true,
                    checked: (display.values.showPanel ?? status?.showPanel) !== false,
                    onChange: (event: { target: { checked: boolean } }) => {
                      display.save('showPanel', event.target.checked)
                    },
                  }),
                  h('span', null, t('showPanel')),
                ),
              ),
              // A choice the host refused is said here, in the same place the
              // choice was made, and says why in the host's own words.
              display.note === undefined
                ? null
                : h('div', { style: { ...boxStyle, ...span2Style }, 'data-minimax-display-note': true },
                  h('div', { style: mutedStyle }, t(display.note.key, { error: answerError(display.note.answer, t) }))),
            ),
          ),
          // The generation panel does not need the balance: it spends the
          // account's generation allowance, not its credits, so it stays
          // usable even when the balance cannot be read.
          h(GenerationPanel, props),
        )
      }
      /**
       * The colours, named once.
       *
       * The host's own tokens win wherever it offers one, so a surface follows
       * the theme the host is in. The fallbacks are translucent grays rather
       * than fixed colours, so the same value reads on a light and on a dark
       * panel. The accent and the Star's gold are the only fixed hues.
       */
      const color = {
        panel: 'var(--dsh-panel-background, Canvas)',
        ink: 'var(--dsh-panel-foreground, CanvasText)',
        line: 'var(--dsh-panel-border, rgba(127, 127, 127, 0.28))',
        row: 'var(--dsh-muted, rgba(127, 127, 127, 0.10))',
        accent: 'var(--dsh-accent, #5686fe)',
        accentSoft: 'rgba(86, 134, 254, 0.07)',
        accentLine: 'rgba(86, 134, 254, 0.17)',
        star: '#f5b942',
        shadowCard: '0 5px 18px rgba(0, 0, 0, 0.03)',
        shadowPopover: '0 12px 35px rgba(0, 0, 0, 0.13)',
      }
      // The page's opening line: the mark, the name and what the page is for,
      // with the Star link and the version pushed to the far side.
      const headerStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: '14px',
        flexWrap: 'wrap' as const,
      }
      const logoStyle = {
        alignItems: 'center',
        background: color.accentSoft,
        border: `1px solid ${color.line}`,
        borderRadius: '14px',
        color: color.accent,
        display: 'inline-flex',
        flex: '0 0 auto',
        fontSize: '24px',
        fontWeight: 650,
        height: '56px',
        justifyContent: 'center',
        width: '56px',
      }
      const titleStyle = { fontSize: '20px', fontWeight: 650, letterSpacing: '-0.4px', lineHeight: 1.3 }
      const subtitleStyle = { fontSize: '12px', opacity: 0.7, marginTop: '2px' }
      const headerSideStyle = { alignItems: 'center', display: 'flex', gap: '10px', marginLeft: 'auto' }
      const starLinkStyle = {
        alignItems: 'center',
        color: color.accent,
        display: 'inline-flex',
        fontSize: '12px',
        fontWeight: 500,
        gap: '4px',
        padding: '4px',
        textDecoration: 'none',
      }
      const starGlyphStyle = { color: color.star }
      const versionBadgeStyle = {
        border: `1px solid ${color.line}`,
        borderRadius: '8px',
        fontFamily: 'var(--dsh-mono, ui-monospace, monospace)',
        fontSize: '11px',
        padding: '3px 10px',
      }
      // A notice is the page's one tinted block: it says "read this" without
      // competing with the numbers.
      const noticeStyle = {
        background: color.accentSoft,
        border: `1px solid ${color.accentLine}`,
        borderRadius: '9px',
        fontSize: '12px',
        padding: '13px 15px',
      }
      const wrapStyle = {
        position: 'relative' as const,
        display: 'inline-flex',
        alignItems: 'center',
      }
      const buttonStyle = {
        appearance: 'none' as const,
        background: color.row,
        border: 'none',
        borderRadius: '8px',
        color: 'inherit',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '12px',
        lineHeight: 1.4,
        minHeight: '30px',
        padding: '5px 10px',
        whiteSpace: 'nowrap' as const,
      }
      const dockStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
      }
      const dockInputStyle = {
        width: '160px',
        padding: '2px 6px',
        borderRadius: '999px',
        border: '1px solid var(--dsh-composer-dock-inset, currentColor)',
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
        fontSize: '12px',
      }
      const detailStyle = {
        position: 'absolute' as const,
        bottom: 'calc(100% + 6px)',
        left: 0,
        zIndex: 10,
        width: '360px',
        maxWidth: 'min(360px, calc(100vw - 28px))',
        boxSizing: 'border-box' as const,
        borderRadius: '12px',
        background: color.panel,
        color: color.ink,
        border: `1px solid ${color.line}`,
        boxShadow: color.shadowPopover,
        padding: '18px 20px',
        fontSize: '12px',
        lineHeight: 1.6,
        textAlign: 'left' as const,
      }
      const rowStyle = {
        display: 'flex',
        justifyContent: 'space-between',
        gap: '16px',
      }
      // The rounded sub-card every section of the detail and the page card
      // lives in. The fill is a translucent gray so one value works on both
      // themes; the host's own muted token wins when it offers one.
      const boxStyle = {
        background: 'var(--dsh-muted, rgba(127, 127, 127, 0.1))',
        borderRadius: '10px',
        padding: '7px 10px',
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '4px',
      }
      const boxTitleStyle = { fontWeight: 600, fontSize: '12px', opacity: 0.85 }
      const detailFlowStyle = { display: 'flex', flexDirection: 'column' as const, gap: '6px' }
      const warnStyle = { color: 'var(--dsh-warning, #b45309)' }
      // A small marker beside a model name: the upstream recommends it.
      const badgeStyle = {
        marginLeft: '6px',
        padding: '0 6px',
        borderRadius: '999px',
        fontSize: '11px',
        fontWeight: 600,
        color: 'var(--dsh-success, #15803d)',
        border: '1px solid currentColor',
        opacity: 0.9,
      }
      const cardStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '10px',
        fontSize: '13px',
        lineHeight: 1.6,
        background: color.panel,
        border: `1px solid ${color.line}`,
        borderRadius: '12px',
        boxShadow: color.shadowCard,
        padding: '14px 16px',
      }
      const cardHeadStyle = {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '8px',
        flexWrap: 'wrap' as const,
      }
      // The page card's two-column grid: credits beside the plan, the check-in
      // beside the grants, and the wide rows spanning both columns below.
      const gridStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '8px',
      }
      const span2Style = { gridColumn: '1 / -1' }
      // A reset card, laid out as a small block of its own: the card's name
      // and its expiry on one line, the button on the next one, right-aligned.
      // The button used to share the name's line, and in the console's narrow
      // column that squeezed the wording into three broken lines.
      const resetCardStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '6px',
        padding: '8px 0',
        borderTop: '1px solid var(--dsh-panel-border, rgba(127, 127, 127, 0.2))',
      }
      const resetCardHeadStyle = {
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: '10px',
      }
      const resetCardNameStyle = { minWidth: 0, fontSize: '12px' }
      const resetCardDateStyle = { fontSize: '11px', opacity: 0.7, whiteSpace: 'nowrap' as const }
      const resetCardActionsStyle = { display: 'flex', justifyContent: 'flex-end', gap: '6px' }
      // A button that says one thing says it on one line.
      const nowrapButtonStyle = { whiteSpace: 'nowrap' as const }
      // The account usage box lays its lines out two across.
      const profileGridStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '4px 16px',
      }
      // The heatmap: one column per week, one row per weekday. The squares
      // are laid out by the grid itself, so the month labels above them can
      // sit in the very same columns and stay over the week they name.
      const heatmapWrapStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '4px',
        maxWidth: '100%',
        overflowX: 'auto' as const,
      }
      const heatmapMonthsStyle = {
        display: 'grid',
        gridAutoColumns: 'var(--minimax-heatmap-cell, 10px)',
        // The names have a row of their own, and the row is exactly as tall
        // as the text in it: a name that is taller than its row would reach
        // down into the squares and cover them.
        gridTemplateRows: 'repeat(1, 14px)',
        alignItems: 'start',
        gap: 'var(--minimax-heatmap-gap, 3px)',
        fontSize: '10px',
        lineHeight: '14px',
        whiteSpace: 'nowrap',
        opacity: 0.75,
      }
      const heatmapGridStyle = {
        display: 'grid',
        gridAutoFlow: 'column' as const,
        gridTemplateRows: 'repeat(7, var(--minimax-heatmap-cell, 10px))',
        gridAutoColumns: 'var(--minimax-heatmap-cell, 10px)',
        gap: 'var(--minimax-heatmap-gap, 3px)',
      }
      const heatmapCellStyle = {
        width: 'var(--minimax-heatmap-cell, 10px)',
        height: 'var(--minimax-heatmap-cell, 10px)',
        borderRadius: '2px',
      }
      // The squares, from an empty day to the busiest one. The colour is
      // mixed from the host's own accent, so the picture follows the theme
      // the plugin is drawn in instead of holding on to one blue.
      const heatmapLevels = [
        'var(--dsh-muted, rgba(127, 127, 127, 0.14))',
        'color-mix(in srgb, var(--dsh-accent, #0969da) 28%, transparent)',
        'color-mix(in srgb, var(--dsh-accent, #0969da) 50%, transparent)',
        'color-mix(in srgb, var(--dsh-accent, #0969da) 72%, transparent)',
        'var(--dsh-accent, #0969da)',
      ]
      const heatmapLegendStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: '3px',
        fontSize: '10px',
        opacity: 0.75,
      }
      // The three parts a day's tokens can come from, drawn as one ramp: the
      // cached ones the palest, the fresh ones in the middle, the output the
      // deepest. A bar therefore says how the day was spent, not only how
      // much it spent, and the colours follow the host's own accent.
      const usageCompositionColors = {
        cache: 'color-mix(in srgb, var(--dsh-accent, #0969da) 30%, transparent)',
        fresh: 'color-mix(in srgb, var(--dsh-accent, #0969da) 62%, transparent)',
        output: 'var(--dsh-accent, #0969da)',
      }
      const usageCompositionLegendStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        flexWrap: 'wrap' as const,
        fontSize: '10px',
        opacity: 0.85,
      }
      const usageCompositionChipStyle = {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
      }
      const usageCompositionSwatchStyle = {
        width: '9px',
        height: '9px',
        borderRadius: '2px',
      }
      // The bar chart: a bar a day, standing on a common baseline, and the
      // height of the tallest one is the whole plot.
      const usageBarPlotHeight = 120
      const usageBarsStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '4px',
        width: '100%',
      }
      const usageBarsPlotStyle = {
        display: 'flex',
        alignItems: 'flex-end',
        gap: '2px',
        height: `${usageBarPlotHeight}px`,
        width: '100%',
      }
      const usageBarSlotStyle = {
        flex: '1 1 0',
        minWidth: 0,
        height: '100%',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }
      const usageBarStyle = {
        width: '100%',
        borderRadius: '3px 3px 0 0',
        minHeight: '2px',
      }
      const usageBarsAxisStyle = {
        display: 'flex',
        gap: '2px',
        width: '100%',
        height: '12px',
      }
      const usageBarsAxisLabelStyle = {
        flex: '1 1 0',
        minWidth: 0,
        fontSize: '9px',
        lineHeight: '12px',
        textAlign: 'center' as const,
        whiteSpace: 'nowrap' as const,
        opacity: 0.7,
      }
      // The daily numbers: one line a day, in as many columns as the width
      // allows.
      const usageNumbersStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))',
        gap: '2px 14px',
        fontSize: '11px',
      }
      const usageNumberRowStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '2px 0',
        whiteSpace: 'nowrap' as const,
      }
      const usageNumberDateStyle = {
        fontVariantNumeric: 'tabular-nums',
        opacity: 0.65,
      }
      const usageNumberSwatchStyle = {
        width: '6px',
        height: '6px',
        borderRadius: '2px',
        flex: '0 0 auto',
      }
      const usageNumberValueStyle = {
        marginLeft: 'auto',
        fontVariantNumeric: 'tabular-nums',
      }
      // The tone of the usage charts. One accent colour, taken from the
      // host's own theme, and every tint of it derived from it: the charts
      // then follow the theme they are drawn in, in the light one and in the
      // dark one alike, instead of carrying a colour of their own.
      const usageTone = 'var(--dsh-accent, #0969da)'
      const usageToneSoft = (percent: number): string =>
        `color-mix(in srgb, ${usageTone} ${percent}%, transparent)`
      // The statistics: one tile per fact, the number large and the label
      // small, the way a dashboard reads. The numbers are tabular so that a
      // figure that changes does not shift the tile it sits in.
      const usageStatsStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))',
        gap: '8px',
      }
      const usageStatStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '2px',
        padding: '8px 10px',
        borderRadius: '10px',
        background: 'var(--dsh-muted, rgba(127, 127, 127, 0.08))',
        borderLeft: `2px solid ${usageTone}`,
        minWidth: 0,
      }
      const usageStatLabelStyle = {
        fontSize: '10px',
        lineHeight: '14px',
        opacity: 0.7,
        whiteSpace: 'nowrap' as const,
        overflow: 'hidden' as const,
        textOverflow: 'ellipsis' as const,
      }
      const usageStatValueStyle = {
        display: 'flex',
        alignItems: 'baseline',
        gap: '3px',
        fontSize: '17px',
        fontWeight: 700,
        lineHeight: '22px',
        fontVariantNumeric: 'tabular-nums' as const,
        letterSpacing: '-0.02em',
      }
      const usageStatUnitStyle = {
        fontSize: '10px',
        fontWeight: 500,
        opacity: 0.65,
      }
      // The comparison chip under a figure: what the last seven days say
      // against the seven days before them. The arrow carries the direction
      // and the colour only separates a change from no change, so the chip
      // never claims that more usage is good or bad.
      const usageDeltaStyle = {
        fontSize: '10px',
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums' as const,
        marginTop: '2px',
      }
      const usageDeltaColors = {
        up: 'var(--dsh-accent, #0969da)',
        down: 'var(--dsh-accent, #0969da)',
        flat: 'var(--dsh-muted, #6e7781)',
      }
      // The models: a name, a bar, a share. The bar is the share of the
      // busiest model rather than of the whole, so the smallest model still
      // shows something, and the share is written out beside it in case the
      // bar alone is not enough to read.
      const usageModelsStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '6px',
      }
      const usageModelRowStyle = {
        display: 'grid',
        gridTemplateColumns: 'minmax(84px, 1.1fr) minmax(60px, 2fr) minmax(52px, auto)',
        alignItems: 'center',
        gap: '8px',
        fontSize: '11px',
      }
      const usageModelNameStyle = {
        overflow: 'hidden' as const,
        textOverflow: 'ellipsis' as const,
        whiteSpace: 'nowrap' as const,
        fontWeight: 600,
      }
      const usageModelTrackStyle = {
        height: '6px',
        borderRadius: '999px',
        background: 'var(--dsh-muted, rgba(127, 127, 127, 0.14))',
        overflow: 'hidden' as const,
      }
      const usageModelFillStyle = {
        height: '100%',
        borderRadius: 'inherit',
        background: `linear-gradient(90deg, ${usageTone}, ${usageToneSoft(70)})`,
        transition: 'width .45s cubic-bezier(.3, .7, .4, 1)',
      }
      const usageModelValueStyle = {
        textAlign: 'right' as const,
        fontVariantNumeric: 'tabular-nums' as const,
        whiteSpace: 'nowrap' as const,
        opacity: 0.85,
      }
      // The weekdays: seven columns, each one a bar of the account's use on
      // that weekday. It answers a question the day-by-day chart cannot: not
      // when the account was busy, but on which days it is busy.
      const usageWeekdayStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
        gap: '6px',
        alignItems: 'end',
      }
      const usageWeekdayColumnStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        alignItems: 'center',
        gap: '4px',
        minWidth: 0,
      }
      const usageWeekdayPlotStyle = {
        display: 'flex',
        alignItems: 'flex-end',
        height: '56px',
        width: '100%',
      }
      const usageWeekdayBarStyle = {
        width: '100%',
        borderRadius: '3px 3px 0 0',
        minHeight: '2px',
        background: usageTone,
      }
      const usageWeekdayLabelStyle = {
        fontSize: '9px',
        lineHeight: '12px',
        opacity: 0.7,
        fontVariantNumeric: 'tabular-nums' as const,
      }
      // The page stacks the balance card and the generation panel.
      const pageStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '10px',
      }
      // The generation panel wears the same rounded shell as the balance
      // card, so the page reads as a stack of two cards rather than a card
      // above a bare section.
      const genCardStyle = {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '10px',
        fontSize: '13px',
        lineHeight: 1.6,
        background: color.panel,
        border: `1px solid ${color.line}`,
        borderRadius: '12px',
        boxShadow: color.shadowCard,
        padding: '14px 16px',
      }
      const cardTitleStyle = { fontWeight: 600 }
      const bigNumberStyle = { fontSize: '20px', fontWeight: 600, marginBottom: '2px' }
      // The plan's headline line: the tier wears the balance's own big number
      // size, so the two boxes' headline lines are the same height, and the
      // day it ends stays at the row size beside it.
      const planHeadStyle = {
        ...bigNumberStyle,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '16px',
      }
      const planExpiryStyle = { fontSize: '13px', fontWeight: 400, lineHeight: '1.6' }
      const mutedStyle = { opacity: 0.7, fontSize: '12px' }
      /**
       * The upstream's own words, as they arrive.
       *
       * Kept monospaced and wrapped, because it is quoted evidence: a report
       * should carry it exactly as the upstream wrote it.
       */
      const upstreamTextStyle = {
        margin: '4px 0 0',
        whiteSpace: 'pre-wrap' as const,
        wordBreak: 'break-word' as const,
        fontFamily: 'var(--dsh-mono, ui-monospace, monospace)',
        fontSize: '11px',
        opacity: 0.9,
      }
      const actionButtonStyle = {
        appearance: 'none' as const,
        background: color.panel,
        border: `1px solid ${color.line}`,
        borderRadius: '8px',
        color: 'inherit',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '12px',
        fontWeight: 500,
        minHeight: '28px',
        padding: '4px 12px',
        width: 'fit-content',
      }
      const linkStyle = { color: 'inherit', fontSize: '12px' }
      const checkboxStyle = { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }
      const dayRowStyle = { display: 'flex', gap: '6px', flexWrap: 'wrap' as const }
      const dayDotStyle = {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '22px',
        height: '22px',
        borderRadius: '999px',
        border: '1px solid var(--dsh-panel-border, currentColor)',
        fontSize: '11px',
        opacity: 0.6,
      }
      const dayTodayStyle = { opacity: 1, fontWeight: 600 }
      const dayClaimedStyle = { background: 'var(--dsh-panel-border, currentColor)', opacity: 0.9 }

      // The mode switch reads as tabs rather than as a pair of buttons: the one
      // in effect carries a hairline in the accent colour, the other nothing.
      const tabStyle = {
        appearance: 'none' as const,
        background: 'transparent',
        border: 'none',
        borderBottom: '2px solid transparent',
        color: 'inherit',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '13px',
        opacity: 0.7,
        padding: '6px 10px 7px',
      }
      const tabActiveStyle = {
        ...tabStyle,
        borderBottom: `2px solid ${color.accent}`,
        fontWeight: 600,
        opacity: 1,
      }
      const promptStyle = {
        width: '100%',
        boxSizing: 'border-box',
        padding: '8px 10px',
        borderRadius: '8px',
        border: `1px solid ${color.line}`,
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
        lineHeight: 1.6,
        resize: 'vertical',
      }
      const selectStyle = {
        padding: '4px 8px',
        borderRadius: '8px',
        border: `1px solid ${color.line}`,
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
      }
      const generationResultStyle = {
        marginTop: '8px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      }
      const generatedImageStyle = {
        maxWidth: '100%',
        borderRadius: '8px',
        border: '1px solid var(--dsh-panel-border, currentColor)',
      }
      const generatedVideoStyle = {
        maxWidth: '100%',
        borderRadius: '8px',
      }

      return {
        // The sessions service is what lets a generated picture be delivered
        // into the conversation the composer belongs to.
        inject: ['slots', 'locale', 'sessions'],
        apply(ctx: unknown) {
          const context = ctx as SlotContext
          // The components need the host's sessions service to deliver a
          // generated picture into the conversation, so it is kept where the
          // components can reach it.
          clientContext = context
          // Visible text goes through the host's locale service.
          context.effect(() => context.locale.register(NAMESPACE, { zh, en }), `${BUNDLE_NAME}: locale`)
          // The composer and plugin-page slots carry no translator in their
          // standard props, so the bound one is injected into both. Without
          // this the components fall back to their own Chinese copy and an
          // English host shows Chinese labels.
          const t = context.locale.bind(NAMESPACE)
          // The tool row to the left of the composer — beside the model
          // picker — rather than the ambient strip below it: the balance
          // belongs to the provider that is selected, so it sits where that
          // selection is made, and the gate hides it when another connector's
          // model is in effect.
          context.slots.inject('conversation.input.left', () => context.slots.register({
            name: 'conversation.input.left',
            id: 'minimax-credits',
            order: 4,
            locale: NAMESPACE,
            // The slot is session-scoped; the gate needs that session to read
            // the effective provider from the host's model directory.
            inject: (sessionId?: string) => ({ t, sessionId }),
          }, CreditPillGate))
          // The image dock sits beside the balance: it is the same provider's
          // capability, and it needs the session the composer belongs to. It
          // goes through a gate — off until it is switched on, and hidden
          // whenever another connector's model is in effect.
          context.slots.inject('conversation.input.left', () => context.slots.register({
            name: 'conversation.input.left',
            id: 'minimax-generate',
            order: 5,
            locale: NAMESPACE,
            // The slot is session-scoped, and its injection receives the
            // session it is scoped to — which is how the dock learns which
            // conversation a picture belongs to.
            inject: (sessionId?: string) => ({ t, sessionId }),
          }, GenerateDockGate))
          // Aspect-ratio and resolution pill: visible only when an H3 image
          // model is selected in the host's model picker.
          context.slots.inject('conversation.input.left', () => context.slots.register({
            name: 'conversation.input.left',
            id: 'minimax-image-options',
            order: 6,
            locale: NAMESPACE,
            inject: () => ({ t }),
          }, ImageOptionsGate))
          // The plugin's own page, keyed by the package name, where the
          // balance and the expiry schedule are spelled out.
          context.slots.inject('plugins.bundle.config', () => context.slots.register({
            name: 'plugins.bundle.config',
            key: BUNDLE_NAME,
            locale: NAMESPACE,
            inject: () => ({ t }),
          }, PluginPage))
          // Sidebar console: the host's main panel plus the sidebar panel
          // rail. Both slots are optional — a host that declares neither
          // simply never renders the console, and the composer pill and the
          // plugin page above are registered exactly as before.
          //
          // The layout service is read lazily, through the service reader:
          // Cordis throws when a plugin reads a service it never declared
          // in its `inject` list, and that throw kills the whole client half
          // (0.12.0 lost the credits pill that way).
          const closePanel = (): void => {
            const layout = readService<LayoutFace>(context, 'layout')
            if (layout === undefined) return
            const active = layout.panelInfo?.getSnapshot?.().activePanelId
            if (active !== undefined && active !== null && active !== PANEL_ID) return
            layout.selectPanel?.(null)
          }
          // Visibility is part of the shared status contract. The console is
          // mounted by default; when the stored choice is off, both slot
          // registrations are disposed, not merely hidden with CSS. Disposing
          // the registrations removes the rail entry itself. If this plugin's
          // console was the active panel, hand the layout back to the host
          // first so it does not point at a panel that is no longer mounted.
          // Keep the status subscription alive while hidden so switching the
          // console back on restores it without reloading the host.
          context.effect(() => {
            let disposers: (() => void) | undefined
            let active = true
            const mountConsole = (): void => {
              if (!active || disposers !== undefined) return
              const released: (() => void)[] = []
              try {
                const disposeMain = context.slots.inject('main', () => context.slots.register({
                  name: 'main', key: PANEL_ID, locale: NAMESPACE,
                  inject: () => ({ t, onClose: closePanel }),
                }, ConsolePanel))
                if (typeof disposeMain === 'function') released.push(disposeMain as () => void)
                const disposeEntry = context.slots.inject('sidebar.panellist', () => context.slots.register({
                  name: 'sidebar.panellist', id: PANEL_ID, order: 20,
                  locale: NAMESPACE, label: () => t('panel'),
                }, PanelIcon))
                if (typeof disposeEntry === 'function') released.push(disposeEntry as () => void)
              } catch (error) {
                // Do not leave half a console behind if a host refuses one
                // of the two registrations.
                for (const dispose of released.reverse()) dispose()
                throw error
              }
              disposers = () => {
                for (const dispose of released.reverse()) dispose()
              }
            }
            const unmountConsole = (): void => {
              if (disposers === undefined) return
              closePanel()
              const dispose = disposers
              disposers = undefined
              dispose()
            }
            const syncConsole = (): void => {
              if (!active) return
              // The shared display store knows the choice, and knows it
              // before the host has answered: the console follows the
              // switch at once, and comes back if the host refuses.
              const showPanel = displayValues.showPanel ?? snapshot?.showPanel
              if (showPanel === false) unmountConsole()
              else mountConsole()
            }
            const unsubscribe = subscribe(syncConsole)
            const unsubscribeDisplay = subscribeDisplayWatcher(syncConsole)
            try {
              syncConsole()
            } catch (error) {
              // The effect never produced a cleanup function, so release the
              // subscription here if the initial mount was refused.
              active = false
              unsubscribe()
              unsubscribeDisplay()
              throw error
            }
            return () => {
              active = false
              unsubscribe()
              unsubscribeDisplay()
              unmountConsole()
            }
          }, `${BUNDLE_NAME}: sidebar console`)
        },
      }
    },
  })
})()
