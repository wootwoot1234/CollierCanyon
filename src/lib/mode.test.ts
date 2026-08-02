import { describe, expect, it } from 'vitest';
import {
  civilDateKey,
  civilNow,
  formatDate,
  formatHour,
  formatStay,
  isCodeLive,
  nights,
  resolveMode,
  showsSecrets,
} from './mode.js';
import type { Reservation } from './token.js';

const RES: Reservation = {
  checkIn: '2026-08-14',
  checkOut: '2026-08-17',
  checkInHour: 16,
  checkOutHour: 11,
  doorCode: '9329',
  wifiPassword: 'enjoysandiego',
};

const at = (iso: string) => new Date(iso);

describe('civil time in America/Los_Angeles', () => {
  it('reads the San Diego wall clock, not UTC', () => {
    // 06:30 UTC on Aug 15 is still Aug 14 in San Diego (PDT, UTC-7).
    expect(civilNow(at('2026-08-15T06:30:00Z'))).toEqual({
      year: 2026,
      month: 8,
      day: 14,
      hour: 23,
      minute: 30,
    });
    expect(civilNow(at('2026-08-15T07:30:00Z'))).toEqual({
      year: 2026,
      month: 8,
      day: 15,
      hour: 0,
      minute: 30,
    });
  });

  it('follows the DST offset change', () => {
    // January is PST (UTC-8), so the day rolls an hour later in UTC terms.
    expect(civilNow(at('2026-01-15T07:30:00Z')).day).toBe(14);
    expect(civilNow(at('2026-01-15T08:30:00Z')).day).toBe(15);
  });

  it('renders midnight as hour 0, never 24', () => {
    expect(civilNow(at('2026-08-15T07:00:00Z')).hour).toBe(0);
    expect(civilNow(at('2026-01-15T08:00:00Z')).hour).toBe(0);
  });

  it('builds a comparable date key', () => {
    expect(civilDateKey({ year: 2026, month: 8, day: 14, hour: 0, minute: 0 })).toBe(20260814);
  });
});

describe('resolveMode', () => {
  it('is PUBLIC with no reservation', () => {
    expect(resolveMode(null, at('2026-08-15T19:00:00Z'))).toBe('PUBLIC');
  });

  it('is UPCOMING before the check-in date', () => {
    expect(resolveMode(RES, at('2026-08-01T19:00:00Z'))).toBe('UPCOMING');
    // 06:00 UTC Aug 14 is 23:00 on Aug 13 in San Diego — still upcoming.
    expect(resolveMode(RES, at('2026-08-14T06:00:00Z'))).toBe('UPCOMING');
  });

  it('turns ACTIVE at San Diego midnight on the check-in date', () => {
    expect(resolveMode(RES, at('2026-08-14T07:00:00Z'))).toBe('ACTIVE');
    expect(resolveMode(RES, at('2026-08-14T23:00:00Z'))).toBe('ACTIVE');
  });

  it('stays ACTIVE through the whole checkout day, past the checkout hour', () => {
    // 11 AM checkout on Aug 17 — the guest still needs the code to lock up.
    expect(resolveMode(RES, at('2026-08-17T18:00:00Z'))).toBe('ACTIVE'); // 11:00 PDT
    expect(resolveMode(RES, at('2026-08-17T20:00:00Z'))).toBe('ACTIVE'); // 13:00 PDT
    // 23:59 on the checkout day, San Diego time.
    expect(resolveMode(RES, at('2026-08-18T06:59:00Z'))).toBe('ACTIVE');
  });

  it('flips to PAST at San Diego midnight after the checkout day', () => {
    expect(resolveMode(RES, at('2026-08-18T07:00:00Z'))).toBe('PAST');
    expect(resolveMode(RES, at('2026-09-01T19:00:00Z'))).toBe('PAST');
  });

  it('handles a same-day reservation', () => {
    const sameDay = { ...RES, checkOut: RES.checkIn };
    expect(resolveMode(sameDay, at('2026-08-14T06:00:00Z'))).toBe('UPCOMING');
    expect(resolveMode(sameDay, at('2026-08-14T20:00:00Z'))).toBe('ACTIVE');
    expect(resolveMode(sameDay, at('2026-08-15T07:00:00Z'))).toBe('PAST');
  });
});

describe('showsSecrets', () => {
  it('withholds the door code and WiFi outside an active or upcoming stay', () => {
    expect(showsSecrets('UPCOMING')).toBe(true);
    expect(showsSecrets('ACTIVE')).toBe(true);
    expect(showsSecrets('PAST')).toBe(false);
    expect(showsSecrets('PUBLIC')).toBe(false);
  });
});

describe('isCodeLive', () => {
  it('is false before the stay', () => {
    expect(isCodeLive(RES, at('2026-08-01T19:00:00Z'))).toBe(false);
  });

  it('is false on the check-in morning, before the check-in hour', () => {
    // 09:00 PDT on Aug 14 — the panel is ACTIVE but the lock is not armed.
    expect(resolveMode(RES, at('2026-08-14T16:00:00Z'))).toBe('ACTIVE');
    expect(isCodeLive(RES, at('2026-08-14T16:00:00Z'))).toBe(false);
  });

  it('turns true at the check-in hour', () => {
    expect(isCodeLive(RES, at('2026-08-14T22:59:00Z'))).toBe(false); // 15:59 PDT
    expect(isCodeLive(RES, at('2026-08-14T23:00:00Z'))).toBe(true); // 16:00 PDT
  });

  it('stays true through the checkout day', () => {
    expect(isCodeLive(RES, at('2026-08-16T12:00:00Z'))).toBe(true);
    expect(isCodeLive(RES, at('2026-08-18T06:00:00Z'))).toBe(true); // 23:00 PDT Aug 17
  });

  it('is false once the stay is over', () => {
    expect(isCodeLive(RES, at('2026-08-18T07:00:00Z'))).toBe(false);
  });
});

describe('display formatting', () => {
  it('formats dates without drifting a day', () => {
    expect(formatDate('2026-08-14')).toBe('Fri, Aug 14');
    expect(formatDate('2026-08-14', 'long')).toBe('Friday, August 14, 2026');
    expect(formatDate('2026-01-01')).toBe('Thu, Jan 1');
    expect(formatDate('2026-12-31')).toBe('Thu, Dec 31');
  });

  it('formats hours the way the copy reads', () => {
    expect(formatHour(16)).toBe('4:00 PM');
    expect(formatHour(11)).toBe('11:00 AM');
    expect(formatHour(0)).toBe('12:00 AM');
    expect(formatHour(12)).toBe('12:00 PM');
    expect(formatHour(23)).toBe('11:00 PM');
  });

  it('counts nights', () => {
    expect(nights(RES)).toBe(3);
    expect(nights({ ...RES, checkOut: RES.checkIn })).toBe(0);
    expect(nights({ ...RES, checkIn: '2026-02-27', checkOut: '2026-03-02' })).toBe(3);
    // Across a DST boundary — noon-UTC anchoring keeps this a whole number.
    expect(nights({ ...RES, checkIn: '2026-03-07', checkOut: '2026-03-09' })).toBe(2);
    expect(nights({ ...RES, checkIn: '2026-10-31', checkOut: '2026-11-02' })).toBe(2);
  });

  it('summarises the stay', () => {
    expect(formatStay(RES)).toBe('Fri, Aug 14 to Mon, Aug 17 · 3 nights');
    expect(formatStay({ ...RES, checkOut: '2026-08-15' })).toBe(
      'Fri, Aug 14 to Sat, Aug 15 · 1 night',
    );
  });
});
