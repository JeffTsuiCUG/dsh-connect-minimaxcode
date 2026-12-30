import { msUntilNextMidnight } from './timezone.ts'

/**
 * The plugin's own check-in clock.
 *
 * The check-in is a daily event, but until now it was only ever asked for by
 * the person opening the card: a plugin that is loaded and never opened never
 * claims its day, and the day is gone at midnight. The clock is the plugin's
 * own timer — it starts with the plugin and stops with it — so the claim
 * happens whether or not anybody is looking.
 */

/** How long after the plugin starts the clock first wakes. */
export const SIGNIN_CLOCK_STARTUP_MS = 20 * 1000

/** How often the clock wakes. */
export const SIGNIN_CLOCK_INTERVAL_MS = 30 * 60 * 1000

/**
 * How long after the local midnight the clock wakes to catch the new day.
 *
 * A minute past midnight is enough: the upstream's own day turns then, and the
 * claim it accepts starts there.
 */
export const SIGNIN_CLOCK_MIDNIGHT_OFFSET_MS = 60 * 1000

export interface SigninClockOptions {
  /** How long after the plugin starts the clock first wakes. */
  startupMs?: number
  /** How often the clock wakes. */
  intervalMs?: number
  /** The zone whose midnight the clock aims at. */
  timezone?: string
}

/**
 * Start the clock.
 *
 * @param refresh - the work each wake does; it is given no argument and may
 *   take as long as it likes.
 * @param options - the timings, for a test that does not want to wait.
 * @returns the stop function, which ends the clock.
 */
export function createSigninClock(refresh: () => Promise<void>, options: SigninClockOptions = {}): () => void {
  const startupMs = options.startupMs ?? SIGNIN_CLOCK_STARTUP_MS
  const intervalMs = options.intervalMs ?? SIGNIN_CLOCK_INTERVAL_MS
  const timezone = options.timezone
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let stopped = false

  const clear = (): void => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
  }

  const schedule = (delay: number): void => {
    if (stopped) return
    clear()
    timer = setTimeout(() => {
      timer = undefined
      wake()
    }, delay)
    // The clock must not keep the host's process alive on its own.
    ;(timer as unknown as { unref?: () => void } | undefined)?.unref?.()
  }

  /**
   * How long until the next wake.
   *
   * The day turns at the local midnight, and a claim that waits half an hour
   * for a day that has already begun is late for no reason. A wake that would
   * land before the midnight waits for it instead, and one that would land
   * after it waits a minute past it, so the day it opens is the new one.
   */
  const nextDelay = (): number => {
    if (timezone === undefined) return intervalMs
    const untilMidnight = msUntilNextMidnight(Date.now(), timezone)
    if (untilMidnight === undefined) return intervalMs
    const pastMidnight = untilMidnight + SIGNIN_CLOCK_MIDNIGHT_OFFSET_MS
    if (pastMidnight <= intervalMs) return pastMidnight
    if (intervalMs >= untilMidnight) return pastMidnight
    return intervalMs
  }

  const wake = (): void => {
    if (stopped) return
    // The next wake is set before the work starts, so a slow read cannot make
    // the clock drift.
    schedule(nextDelay())
    if (running) return
    running = true
    void Promise.resolve()
      .then(refresh)
      .catch(() => undefined)
      .finally(() => {
        running = false
      })
  }

  schedule(startupMs)
  return () => {
    stopped = true
    clear()
  }
}
