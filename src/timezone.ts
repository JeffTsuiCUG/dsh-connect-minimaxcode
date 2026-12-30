/**
 * The local calendar, as the account sees it.
 *
 * The upstream counts its check-in days in the account's own timezone, and
 * the plugin counts its claim days in the same one. Anything that has to know
 * "which day is it" — the ledger check that confirms a grant, the clock that
 * aims at the local midnight — has to use the same zone, or the two disagree
 * by an hour or a day.
 */

const DAY_MS = 24 * 60 * 60 * 1000

interface ZoneParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/**
 * The calendar fields the zone shows for a moment.
 *
 * A zone the runtime does not know yields no fields at all: the caller then
 * falls back to the plain clock rather than guessing a zone.
 */
function zoneParts(now: number, timezone: string): ZoneParts | undefined {
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return undefined
  }
  const fields: Partial<Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>> = {}
  for (const part of formatter.formatToParts(new Date(now))) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day'
      || part.type === 'hour' || part.type === 'minute' || part.type === 'second') {
      fields[part.type] = Number(part.value)
    }
  }
  if (fields.year === undefined || fields.month === undefined || fields.day === undefined) return undefined
  return {
    year: fields.year,
    month: fields.month,
    day: fields.day,
    hour: fields.hour ?? 0,
    minute: fields.minute ?? 0,
    second: fields.second ?? 0,
  }
}

/**
 * How far the zone's clock runs ahead of UTC, in milliseconds.
 *
 * The value is whole seconds, because that is all a calendar clock keeps.
 */
export function zoneOffsetMs(now: number, timezone: string): number | undefined {
  const parts = zoneParts(now, timezone)
  if (parts === undefined) return undefined
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return asUtc - Math.floor(now / 1000) * 1000
}

/**
 * The first moment of the local day this moment falls in.
 *
 * A zone the runtime does not know falls back to the UTC day, which is the
 * best guess that does not pretend to know a local time.
 */
export function localDayStartMs(now: number, timezone: string): number {
  const parts = zoneParts(now, timezone)
  const offset = zoneOffsetMs(now, timezone)
  if (parts === undefined || offset === undefined) return Math.floor(now / DAY_MS) * DAY_MS
  return Date.UTC(parts.year, parts.month - 1, parts.day) - offset
}

/**
 * How long until the next local midnight.
 *
 * A daylight-saving day is an hour off: the clock aims at the local midnight
 * it computed, and the day it opens is still the right day.
 */
export function msUntilNextMidnight(now: number, timezone: string): number | undefined {
  const parts = zoneParts(now, timezone)
  if (parts === undefined) return undefined
  const elapsed = parts.hour * 60 * 60 * 1000 + parts.minute * 60 * 1000 + parts.second * 1000
  return DAY_MS - elapsed
}
