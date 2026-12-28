/**
 * The range of hosts the plugin claims to work on.
 *
 * The floor is not a guess: the host publishes its packages under the same
 * version numbers as the desktop, and each host capability the plugin uses
 * was found in a specific version of those packages. The floor is
 * `0.2.2-rc.5`: the resolved route's image-count bounds
 * (`maxRequestImages`, `imageOffloadCountQuantum`) are required from there,
 * the message vocabulary the prompt extraction reads changed there, and the
 * advisor's tool registry and session surface exist there.
 *
 * The range is written as a UNION of segments rather than one wide
 * interval, and the reason is npm's own semver: a prerelease is only
 * admitted by a range that names a prerelease of the SAME tuple. The plain
 * interval `>=0.2.2-rc.5 <0.4.0-0` admits `0.3.0` but NOT `0.3.0-rc.1`, so
 * a user on the released 0.3.0 line would be refused. The union's first
 * segment keeps the 0.2.x line, its second admits the 0.3.0 line from
 * `0.3.0-rc.1` on, and its third admits the 0.4.0 line from `0.4.0-rc.1`
 * on (the first 0.4.0 release this plugin was built and tested against).
 *
 * These cases pin that range, so a later edit cannot quietly raise the
 * floor, drop the 0.3.0 or 0.4.0 line, or let the peer ranges drift away
 * from it.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  engines?: { dsh?: string }
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

/** The oldest host release where every advertised feature exists. */
const FLOOR = '0.2.2-rc.5'

/** The 0.3.0 line, from the first release of it this plugin supports. */
const NEWER_LINE = '0.3.0-rc.1'

/** The 0.4.0 line, from the first release of it this plugin supports. */
const LATEST_LINE = '0.4.0-rc.1'

/**
 * Whether a range admits a version, by the host's own rule.
 *
 * This is the exact call DSH makes when it decides whether a plugin may run
 * on the running host (`dsh-app-boot`): `semver.satisfies(version, range,
 * { includePrerelease: true })`. The option matters — without it a
 * prerelease is admitted only by a range naming a prerelease of the same
 * tuple, which is why the range has to be a union.
 *
 * @param range - The range to test.
 * @param version - The version to test against it.
 * @returns Whether the range admits the version.
 */
function admits(range: string, version: string): boolean {
  return semver.satisfies(version, range, { includePrerelease: true })
}

describe('the supported host range', () => {
  it('admits every host from the floor upwards', () => {
    const range = PACKAGE.engines?.dsh ?? ''
    expect(range).toContain(`>=${FLOOR}`)
    // Each older line keeps its own upper bound so the union stays disjoint.
    expect(range).toContain('<0.4.0-0')
    expect(range).toContain('<0.5.0-0')
  })

  it('admits the 0.3.0 line as well as the floor', () => {
    const range = PACKAGE.engines?.dsh ?? ''
    expect(admits(range, FLOOR)).toBe(true)
    expect(admits(range, NEWER_LINE)).toBe(true)
    // A stable release of the same line is admitted too.
    expect(admits(range, '0.3.0')).toBe(true)
  })

  it('refuses the host line after the one it supports', () => {
    const range = PACKAGE.engines?.dsh ?? ''
    expect(admits(range, '0.5.0-rc.1')).toBe(false)
    expect(admits(range, '0.5.0')).toBe(false)
  })

  it('admits the 0.4.0 line, prerelease and stable alike', () => {
    const range = PACKAGE.engines?.dsh ?? ''
    expect(admits(range, LATEST_LINE)).toBe(true)
    expect(admits(range, '0.4.0')).toBe(true)
    expect(admits(range, '0.4.1')).toBe(true)
  })

  it('does not let the 0.4.0 segment leak into the next minor line', () => {
    const range = PACKAGE.engines?.dsh ?? ''
    expect(admits(range, '0.5.0-rc.1')).toBe(false)
    expect(admits(range, '0.4.0-alpha.1')).toBe(false)
  })

  it('asks the host packages for the same range, so either host satisfies them', () => {
    // The host ships its packages under its own version number; a peer range
    // that starts later would leave an older host unable to satisfy it.
    for (const [name, range] of Object.entries(PACKAGE.peerDependencies ?? {})) {
      if (!name.startsWith('@deepseek-ai/dsh-')) continue
      expect(range, `${name} 的下限与宿主版本不一致`).toContain(`>=${FLOOR}`)
      // The peer range has to admit the 0.3.0 line for the same reason the
      // engines range does: a plain interval would not admit its prerelease.
      expect(admits(range, NEWER_LINE), `${name} 的区间不接纳 0.3.0`).toBe(true)
      // The peer range has to admit the 0.4.0 line too, for the same reason.
      expect(admits(range, LATEST_LINE), `${name} 的区间不接纳 0.4.0`).toBe(true)
      expect(admits(range, '0.4.0'), `${name} 的区间不接纳正式版 0.4.0`).toBe(true)
    }
  })

  it('pins the pi-ai used to build, and ships it with the plugin instead of asking the host', () => {
    // 0.17.0 left pi-ai as a peer. A DSH profile hoisted an unrelated plugin's
    // 0.82.1 at its root; that copy exports the same names but crashed M4
    // streams with PI_AI_ERROR before sending. The runtime copy now lives in
    // the emitted chunks (see bundle-deps.spec.ts), so the host must not be
    // asked to supply one.
    expect(PACKAGE.peerDependencies?.['@earendil-works/pi-ai']).toBeUndefined()
    expect(PACKAGE.devDependencies?.['@earendil-works/pi-ai']).toBe('1.12.0')
  })
})
