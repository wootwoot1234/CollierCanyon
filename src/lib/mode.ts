import { dateKey, type Reservation } from './token.js';

/**
 * Render modes. Everything is evaluated against America/Los_Angeles — not UTC,
 * and not the browser's local zone. A guest who lands in San Diego with their
 * phone still on Eastern time must see the same thing a local sees.
 */
export type Mode = 'PUBLIC' | 'UPCOMING' | 'ACTIVE' | 'PAST';

export const TIMEZONE = 'America/Los_Angeles';

export interface CivilTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const CIVIL_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  // h23 rather than hour12:false — some ICU builds render midnight as "24"
  // under hour12:false, which would push the date forward by a day.
  hourCycle: 'h23',
});

/** The wall-clock time in San Diego at a given instant. */
export function civilNow(now: Date = new Date()): CivilTime {
  const parts = CIVIL_FORMAT.formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((p) => p.type === type);
    return part ? Number(part.value) : NaN;
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}

/** `YYYYMMDD`, for comparing calendar days without touching time zones twice. */
export function civilDateKey(c: CivilTime): number {
  return c.year * 10000 + c.month * 100 + c.day;
}

/**
 * PUBLIC   no token, or a token that failed to verify
 * UPCOMING today in San Diego is before the check-in date
 * ACTIVE   check-in date <= today <= checkout date
 * PAST     today is after the checkout date
 *
 * ACTIVE deliberately runs to the end of the checkout day rather than to the
 * checkout hour: guests need the code at 11 AM to lock the door behind them.
 */
export function resolveMode(res: Reservation | null, now: Date = new Date()): Mode {
  if (!res) return 'PUBLIC';
  const today = civilDateKey(civilNow(now));
  if (today < dateKey(res.checkIn)) return 'UPCOMING';
  if (today <= dateKey(res.checkOut)) return 'ACTIVE';
  return 'PAST';
}

/** Door code and WiFi are withheld in PUBLIC and PAST. */
export function showsSecrets(mode: Mode): boolean {
  return mode === 'UPCOMING' || mode === 'ACTIVE';
}

/**
 * Whether the keypad code actually works yet. The mode boundary is the
 * check-in *date*, but the lock arms at the check-in *hour*, so on the morning
 * of arrival the panel is ACTIVE while the code is not yet live. That gap is
 * what the "Activates at 4:00 PM" line covers.
 */
export function isCodeLive(res: Reservation, now: Date = new Date()): boolean {
  const c = civilNow(now);
  const today = civilDateKey(c);
  const checkIn = dateKey(res.checkIn);
  if (today < checkIn) return false;
  if (today > dateKey(res.checkOut)) return false;
  if (today === checkIn) return c.hour >= res.checkInHour;
  return true;
}

/* ------------------------------------------------------------------ */
/* display formatting                                                  */
/* ------------------------------------------------------------------ */

/** Builds a Date at noon UTC so no time zone can shift the calendar day. */
function noonUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

const SHORT_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

const LONG_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

/** `2026-08-14` → `Fri, Aug 14` (short) or `Friday, August 14, 2026` (long). */
export function formatDate(iso: string, style: 'short' | 'long' = 'short'): string {
  return (style === 'short' ? SHORT_DATE : LONG_DATE).format(noonUtc(iso));
}

const HOUR = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** `16` → `4:00 PM`. */
export function formatHour(h: number): string {
  return HOUR.format(new Date(Date.UTC(2000, 0, 1, h)));
}

/** Whole nights between check-in and checkout. */
export function nights(res: Reservation): number {
  const a = noonUtc(res.checkIn).getTime();
  const b = noonUtc(res.checkOut).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** `Fri, Aug 14 to Mon, Aug 17 · 3 nights` */
export function formatStay(res: Reservation): string {
  const n = nights(res);
  const span = `${formatDate(res.checkIn)} to ${formatDate(res.checkOut)}`;
  if (n <= 0) return span;
  return `${span} · ${n} ${n === 1 ? 'night' : 'nights'}`;
}
