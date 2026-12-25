/**
 * Calendar-day helpers for the business time zone.
 *
 * BharatSales is used in India, but the API runs on hosts whose clock is UTC
 * (Render, Docker). `new Date().setHours(0, 0, 0, 0)` gives the *server's*
 * midnight, so "today" ran from 05:30 to 05:30 IST: a rep who finished their
 * day at 23:00 IST and tried to start again after midnight UTC was blocked,
 * and dashboards split one Indian day across two.
 *
 * India Standard Time is UTC+05:30 all year (no daylight saving), so a fixed
 * offset is exact and needs no time-zone database.
 */
export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';

export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DayRange {
  /** First millisecond of the IST calendar day. */
  start: Date;
  /** Last millisecond of the IST calendar day. */
  end: Date;
}

/**
 * The IST calendar day as a UTC [start, end] range.
 *
 * - no argument: today in IST;
 * - a `YYYY-MM-DD` string: that calendar date in IST (how report screens
 *   send dates);
 * - any other Date or date string: the IST day that instant falls in.
 *
 * An unparseable input gives Invalid Dates, as `new Date(input)` did before.
 */
export function istDayRange(input?: Date | string): DayRange {
  let year: number;
  let month: number;
  let day: number;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    [year, month, day] = input.split('-').map(Number);
    month -= 1;
  } else {
    const instant = input === undefined ? new Date() : new Date(input);
    const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
    year = shifted.getUTCFullYear();
    month = shifted.getUTCMonth();
    day = shifted.getUTCDate();
  }
  const startMs = Date.UTC(year, month, day) - IST_OFFSET_MS;
  return { start: new Date(startMs), end: new Date(startMs + DAY_MS - 1) };
}

/** The IST day `days` days before the one `from` falls in (1 = yesterday). */
export function istDayRangeDaysAgo(days: number, from: Date = new Date()): DayRange {
  return istDayRange(new Date(from.getTime() - days * DAY_MS));
}

/** Today's date in IST as `YYYY-MM-DD`. */
export function istDateString(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
