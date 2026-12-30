/**
 * The plugin's own check-in clock.
 *
 * The check-in is a daily event: it happens whether or not anybody opens the
 * card, and the day it is for is gone at midnight. The clock is what makes
 * that true — it starts with the plugin, it stops with it, and it aims at the
 * local midnight so a new day is claimed right after it turns.
 */

import { describe, expect, it, vi } from 'vitest'
import { createSigninClock, SIGNIN_CLOCK_MIDNIGHT_OFFSET_MS } from '../src/signin-clock.ts'
import { localDayStartMs, msUntilNextMidnight, zoneOffsetMs } from '../src/timezone.ts'

describe("the plugin's own check-in clock", () => {
  it('wakes after the startup delay, keeps waking, and stops when it is stopped', async () => {
    vi.useFakeTimers()
    try {
      let wakes = 0
      const stop = createSigninClock(async () => { wakes += 1 }, { startupMs: 1000, intervalMs: 5000 })
      await vi.advanceTimersByTimeAsync(999)
      expect(wakes).toBe(0)
      await vi.advanceTimersByTimeAsync(1)
      expect(wakes).toBe(1)
      await vi.advanceTimersByTimeAsync(5000)
      expect(wakes).toBe(2)
      stop()
      await vi.advanceTimersByTimeAsync(50000)
      expect(wakes).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('wakes a minute after the local midnight, so the day it opens is the new one', async () => {
    vi.useFakeTimers()
    try {
      // 23:00 in Shanghai.
      vi.setSystemTime(new Date('2026-12-30T15:00:00Z'))
      let wakes = 0
      const stop = createSigninClock(async () => { wakes += 1 }, {
        startupMs: 1000,
        intervalMs: 30 * 60 * 1000,
        timezone: 'Asia/Shanghai',
      })
      await vi.advanceTimersByTimeAsync(1000)
      expect(wakes).toBe(1)
      // Half an hour later the clock is at 23:30 local time; the wake it sets
      // next is the one that opens the new day.
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
      expect(wakes).toBe(2)
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000 + 58 * 1000)
      expect(wakes).toBe(2)
      // A minute past the local midnight — 16:01 UTC is 00:01 in Shanghai.
      await vi.advanceTimersByTimeAsync(1000)
      expect(wakes).toBe(3)
      expect(new Date(Date.now()).toISOString()).toBe('2026-12-30T16:01:00.000Z')
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the midnight offset it promises', () => {
    expect(SIGNIN_CLOCK_MIDNIGHT_OFFSET_MS).toBe(60 * 1000)
  })
})

describe('the local calendar', () => {
  it('reads the zone the account is in', () => {
    const noon = Date.parse('2026-12-30T04:00:00Z')
    expect(zoneOffsetMs(noon, 'Asia/Shanghai')).toBe(8 * 60 * 60 * 1000)
    expect(zoneOffsetMs(noon, 'UTC')).toBe(0)
    // A zone the runtime does not know yields nothing rather than a guess.
    expect(zoneOffsetMs(noon, 'Mars/Olympus')).toBeUndefined()
  })

  it('knows the first moment of the local day', () => {
    const noon = Date.parse('2026-12-30T04:00:00Z')
    // Midnight in Shanghai on that day is 16:00 UTC on the day before.
    expect(localDayStartMs(noon, 'Asia/Shanghai')).toBe(Date.parse('2026-12-29T16:00:00Z'))
    expect(localDayStartMs(noon, 'UTC')).toBe(Date.parse('2026-12-30T00:00:00Z'))
  })

  it('knows how long until the next local midnight', () => {
    const noon = Date.parse('2026-12-30T04:00:00Z')
    // 12:00 in Shanghai is half a day away from the next midnight there;
    // the same moment is 04:00 UTC, so twenty hours away from the UTC one.
    expect(msUntilNextMidnight(noon, 'Asia/Shanghai')).toBe(12 * 60 * 60 * 1000)
    expect(msUntilNextMidnight(noon, 'UTC')).toBe(20 * 60 * 60 * 1000)
  })
})
