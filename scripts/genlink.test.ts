import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECK_IN_HOUR, DEFAULT_CHECK_OUT_HOUR, UsageError, parseArgs, run } from './genlink.js';
import { decodeToken, readTokenFromQuery } from '../src/lib/token.js';

const BASE = ['--ci', '2026-08-14', '--co', '2026-08-17', '--code', '9329'];

describe('parseArgs', () => {
  it('applies the documented defaults', () => {
    const { reservation, baseUrl, quiet } = parseArgs(BASE, {});
    expect(reservation).toEqual({
      checkIn: '2026-08-14',
      checkOut: '2026-08-17',
      checkInHour: DEFAULT_CHECK_IN_HOUR,
      checkOutHour: DEFAULT_CHECK_OUT_HOUR,
      doorCode: '9329',
      wifiPassword: '',
    });
    expect(baseUrl).toBe('https://guide.colliercanyon.com/');
    expect(quiet).toBe(false);
  });

  it('takes explicit hours and a WiFi password', () => {
    const { reservation } = parseArgs(
      [...BASE, '--ci-hour', '15', '--co-hour', '10', '--wifi', 'enjoysandiego'],
      {},
    );
    expect(reservation.checkInHour).toBe(15);
    expect(reservation.checkOutHour).toBe(10);
    expect(reservation.wifiPassword).toBe('enjoysandiego');
  });

  it('falls back to $COLLIER_WIFI, and --wifi wins', () => {
    expect(parseArgs(BASE, { COLLIER_WIFI: 'fromenv' }).reservation.wifiPassword).toBe('fromenv');
    expect(
      parseArgs([...BASE, '--wifi', 'fromflag'], { COLLIER_WIFI: 'fromenv' }).reservation
        .wifiPassword,
    ).toBe('fromflag');
  });

  it('accepts --quiet and --base', () => {
    const parsed = parseArgs([...BASE, '--quiet', '--base', 'http://localhost:4321/'], {});
    expect(parsed.quiet).toBe(true);
    expect(parsed.baseUrl).toBe('http://localhost:4321/');
  });

  it('rejects bad input with a usage error', () => {
    expect(() => parseArgs(['--ci', '2026-08-14'], {})).toThrow(/--co/);
    expect(() => parseArgs([...BASE, '--nope', 'x'], {})).toThrow(/Unknown argument/);
    expect(() => parseArgs([...BASE, '--wifi'], {})).toThrow(/needs a value/);
    expect(() => parseArgs([...BASE, '--ci', '2026-01-01'], {})).toThrow(/more than once/);
    expect(() => parseArgs([...BASE, '--ci-hour', '24'], {})).toThrow(/0–23/);
    expect(() => parseArgs([...BASE, '--ci-hour', 'x'], {})).toThrow(/0–23/);
    expect(() => parseArgs([...BASE, '--base', 'not a url'], {})).toThrow(/valid URL/);
    expect(() => parseArgs(['--ci', '2026-08-14'], {})).toThrow(UsageError);
  });
});

describe('run', () => {
  it('prints a link that decodes back to the requested reservation', () => {
    const url = run([...BASE, '--wifi', 'enjoysandiego', '--quiet'], {});
    expect(url.startsWith('https://guide.colliercanyon.com/?q=')).toBe(true);
    expect(decodeToken(readTokenFromQuery(url))).toEqual({
      checkIn: '2026-08-14',
      checkOut: '2026-08-17',
      checkInHour: 16,
      checkOutHour: 11,
      doorCode: '9329',
      wifiPassword: 'enjoysandiego',
    });
  });

  it('summarises the reservation when not quiet', () => {
    const out = run([...BASE, '--wifi', 'enjoysandiego'], {});
    expect(out).toContain('Fri, Aug 14 to Mon, Aug 17 · 3 nights');
    expect(out).toContain('Friday, August 14, 2026 at 4:00 PM');
    expect(out).toContain('Monday, August 17, 2026 at 11:00 AM');
    expect(out).toContain('9329');
    expect(out).toContain('enjoysandiego');
  });

  it('says plainly when no WiFi password is embedded', () => {
    expect(run(BASE, {})).toContain('none embedded');
  });

  it('surfaces encoder validation failures', () => {
    expect(() => run(['--ci', '2026-02-30', '--co', '2026-03-02', '--code', '9329'], {})).toThrow(
      /valid date/,
    );
    expect(() => run(['--ci', '2026-08-17', '--co', '2026-08-14', '--code', '9329'], {})).toThrow(
      /before/,
    );
    expect(() => run([...BASE.slice(0, 4), '--code', '93'], {})).toThrow(/4 digits/);
  });
});
