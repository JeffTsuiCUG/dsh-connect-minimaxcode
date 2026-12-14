/**
 * The image-request budgets the plugin's route carries.
 *
 * The route is built by hand (the host's own config resolution never runs
 * for it), so every field the host reads has to be named here. DSH 0.3.0
 * renamed one of those fields on the RESOLVED profile and added another as
 * REQUIRED, which means the route has to carry BOTH spellings: the host line
 * that knows a key reads it, and the one that does not ignores it.
 *
 * These cases pin that shape, because the failure it prevents is silent:
 * the missing divisor divided by `undefined`, and `NaN < 1` is false, so the
 * host's own guard did not fire and the NaN travelled into the attachment
 * layer and came back as INVALID_ATTACHMENT_REF.
 *
 * `PiAiAdapter` keeps no public accessor for its `profiles` callback, so the
 * constructor is mocked to capture it — that callback is exactly the map the
 * adapter resolves per operation, and capturing it leaves production
 * untouched.
 */
import { describe, expect, it, vi } from 'vitest'
import type { MinimaxCatalog } from '../src/catalog.ts'

/** The captured `profiles` callback of the most recent PiAiAdapter build. */
let lastProfiles: (() => ReadonlyMap<string, unknown>) | undefined

vi.mock('@deepseek-ai/dsh-llm-pi-ai', () => ({
  PiAiAdapter: class {
    constructor(options: { profiles: () => ReadonlyMap<string, unknown> }) {
      lastProfiles = options.profiles
    }
  },
}))

const { createMinimaxCodeAdapter } = await import('../src/adapter.ts')

/** A catalog stub with no models: the route does not depend on them. */
function emptyCatalog(): MinimaxCatalog {
  return {
    source: 'live',
    error: undefined,
    current: () => [],
    invalidate: vi.fn(),
  } as unknown as MinimaxCatalog
}

/** The route the adapter hands the host. */
function route(): Record<string, unknown> {
  expect(lastProfiles, 'PiAiAdapter was never constructed').toBeDefined()
  return [...lastProfiles!().values()][0] as unknown as Record<string, unknown>
}

/** Build the adapter and return the route it hands the host. */
function buildRoute(): Record<string, unknown> {
  lastProfiles = undefined
  createMinimaxCodeAdapter({
    catalog: emptyCatalog(),
    region: () => 'cn',
    resolveApiKey: async () => 'token',
    bearerToken: () => 'token',
  })
  return route()
}

describe('the route image budgets', () => {
  it('states both spellings of the per-image cap', () => {
    const profile = buildRoute()
    // 0.2.2 and earlier read this one.
    expect(profile.requestImageMaxBytes).toBe(1024 * 1024)
    // 0.2.3 and later read this one.
    expect(profile.maxImageBytes).toBe(1024 * 1024)
  })

  it('states the divisor 0.2.3 and later require', () => {
    // Without it the host divides by `undefined` and the NaN passes its own
    // `maxImageBytes < 1` guard, because `NaN < 1` is false.
    expect(buildRoute().requestImageBudgetCount).toBe(14)
  })

  it('keeps the divisor above the per-image cap it pins', () => {
    // The host resolves the cap as min(share, explicit cap), where the share
    // is floor(maxRequestImageBytes / requestImageBudgetCount / 4) * 3. A
    // divisor whose share falls below the pinned 1 MiB cap silently replaces
    // it with a smaller number nobody chose — the host's own default of 20
    // yields 786_432 on a 20 MiB route, a quarter below the cap.
    const aggregate = 20 * 1024 * 1024
    const pinnedCap = 1024 * 1024
    const share = (divisor: number) => Math.floor(aggregate / divisor / 4) * 3
    // 14 is the largest divisor whose share still clears the cap; 15 lands
    // one byte short of it.
    expect(share(14)).toBeGreaterThanOrEqual(pinnedCap)
    expect(share(15)).toBeLessThan(pinnedCap)
    expect(share(20)).toBeLessThan(pinnedCap)
  })
})
