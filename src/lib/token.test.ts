import { describe, expect, it } from 'vitest';
import {
  BODY_LENGTH,
  DECIMAL_LENGTH,
  SCRAMBLE,
  base36ToBigInt,
  base64UrlDecode,
  base64UrlEncode,
  buildGuideUrl,
  buildPlaintext,
  checksum,
  dateKey,
  decodeToken,
  encodeToken,
  isRealDate,
  readTokenFromQuery,
  type Reservation,
} from './token.js';

/* ------------------------------------------------------------------ */
/* deterministic helpers — no Math.random, so a failure reproduces     */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

const WIFI_SAMPLES = ['', 'enjoysandiego', 'p@ss w0rd!', 'canyon-view-2026', 'ñandú café ☕', 'a'];

function randomReservation(rnd: () => number): Reservation {
  const y = 2000 + Math.floor(rnd() * 99); // 2000–2098
  const m = 1 + Math.floor(rnd() * 12);
  const d = 1 + Math.floor(rnd() * daysInMonth(y, m));
  const checkIn = iso(y, m, d);
  return {
    checkIn,
    checkOut: addDays(checkIn, Math.floor(rnd() * 30)),
    checkInHour: Math.floor(rnd() * 24),
    checkOutHour: Math.floor(rnd() * 24),
    doorCode: String(Math.floor(rnd() * 10000)).padStart(4, '0'),
    wifiPassword: WIFI_SAMPLES[Math.floor(rnd() * WIFI_SAMPLES.length)],
  };
}

/** Recovers the 26-digit scrambled body from a token, for white-box checks. */
function scrambledBody(token: string): string {
  return base36ToBigInt(token.split('.')[0]).toString(10).slice(1);
}

const SAMPLE: Reservation = {
  checkIn: '2026-08-14',
  checkOut: '2026-08-17',
  checkInHour: 16,
  checkOutHour: 11,
  doorCode: '9329',
  wifiPassword: 'enjoysandiego',
};

/* ------------------------------------------------------------------ */

describe('SCRAMBLE', () => {
  it('is a valid permutation of 0..25', () => {
    expect(SCRAMBLE).toHaveLength(BODY_LENGTH);
    expect([...SCRAMBLE].sort((a, b) => a - b)).toEqual(
      Array.from({ length: BODY_LENGTH }, (_, i) => i),
    );
  });
});

describe('plaintext layout', () => {
  it('matches the worked example from the spec', () => {
    expect(buildPlaintext(SAMPLE)).toBe('26081426081716119329');
  });

  it('rejects reservations it cannot represent', () => {
    expect(() => buildPlaintext({ ...SAMPLE, checkIn: '2026-02-30' })).toThrow();
    expect(() => buildPlaintext({ ...SAMPLE, checkIn: '1999-08-14' })).toThrow(/2000/);
    expect(() => buildPlaintext({ ...SAMPLE, checkOut: '2026-08-13' })).toThrow(/before/);
    expect(() => buildPlaintext({ ...SAMPLE, checkInHour: 24 })).toThrow(/0–23/);
    expect(() => buildPlaintext({ ...SAMPLE, checkInHour: -1 })).toThrow(/0–23/);
    expect(() => buildPlaintext({ ...SAMPLE, doorCode: '932' })).toThrow(/4 digits/);
    expect(() => buildPlaintext({ ...SAMPLE, doorCode: '93a9' })).toThrow(/4 digits/);
  });

  it('allows a same-day checkout', () => {
    expect(() => buildPlaintext({ ...SAMPLE, checkOut: SAMPLE.checkIn })).not.toThrow();
  });

  it('computes the checksum over the plaintext string, leading zeros included', () => {
    expect(checksum('26081426081716119329')).toBe(
      String(26081426081716119329n % 97n).padStart(2, '0'),
    );
    expect(checksum('05081426081716119329')).toHaveLength(2);
  });
});

describe('round trip', () => {
  it('preserves every field across 10,000 random reservations', () => {
    const rnd = mulberry32(0xc011e1);
    for (let i = 0; i < 10_000; i++) {
      const res = randomReservation(rnd);
      const decoded = decodeToken(encodeToken(res));
      expect(decoded, `reservation #${i}: ${JSON.stringify(res)}`).toEqual(res);
    }
  });

  it('survives a scrambled body that starts with a leading zero', () => {
    // The sentinel exists for exactly this case: without it BigInt drops the
    // leading zero, the decimal string comes back 26 chars, and every field
    // shifts by one digit.
    //
    // SCRAMBLE[5] === 0, so the first scrambled digit is source[5] — the ones
    // digit of the check-in day. Days 10, 20 and 30 are what actually trigger
    // it. (The spec suggests 2026-01-05, which does not; it is covered below
    // as an ordinary round trip.)
    for (const checkIn of ['2026-01-10', '2026-01-20', '2026-01-30']) {
      const res: Reservation = { ...SAMPLE, checkIn, checkOut: addDays(checkIn, 3) };
      const token = encodeToken(res, '0000');
      expect(scrambledBody(token).startsWith('0'), `${checkIn} should scramble to a 0`).toBe(true);
      expect(decodeToken(token)).toEqual(res);
    }

    const specExample: Reservation = { ...SAMPLE, checkIn: '2026-01-05', checkOut: '2026-01-09' };
    expect(decodeToken(encodeToken(specExample))).toEqual(specExample);
  });

  it('exercises leading-zero bodies across the random corpus', () => {
    const rnd = mulberry32(0x5ea11);
    let leadingZero = 0;
    for (let i = 0; i < 2000; i++) {
      const res = randomReservation(rnd);
      const token = encodeToken(res);
      if (scrambledBody(token).startsWith('0')) leadingZero++;
      expect(decodeToken(token)).toEqual(res);
    }
    // ~10% of bodies should start with 0. If this ever hits zero the test has
    // stopped covering the bug it exists to catch.
    expect(leadingZero).toBeGreaterThan(50);
  });

  it('always produces a 27-digit decimal string beginning with the sentinel', () => {
    const rnd = mulberry32(0x2717);
    for (let i = 0; i < 2000; i++) {
      const token = encodeToken(randomReservation(rnd));
      const decimal = base36ToBigInt(token.split('.')[0]).toString(10);
      expect(decimal).toHaveLength(DECIMAL_LENGTH);
      expect(decimal[0]).toBe('1');
    }
  });

  it('preserves door codes with leading zeros', () => {
    for (const doorCode of ['0000', '0001', '0329', '9000']) {
      const res = { ...SAMPLE, doorCode };
      expect(decodeToken(encodeToken(res))?.doorCode).toBe(doorCode);
    }
  });

  it('preserves midnight hours', () => {
    const res = { ...SAMPLE, checkInHour: 0, checkOutHour: 0 };
    expect(decodeToken(encodeToken(res))).toEqual(res);
  });

  it('handles a token with no WiFi segment', () => {
    const res = { ...SAMPLE, wifiPassword: '' };
    const token = encodeToken(res);
    expect(token).not.toContain('.');
    expect(decodeToken(token)).toEqual(res);
  });

  it('handles a leap day', () => {
    const res = { ...SAMPLE, checkIn: '2028-02-29', checkOut: '2028-03-02' };
    expect(decodeToken(encodeToken(res))).toEqual(res);
  });
});

describe('decoys', () => {
  it('make two encodes of the same reservation look different but decode alike', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const token = encodeToken(SAMPLE);
      tokens.add(token);
      expect(decodeToken(token)).toEqual(SAMPLE);
    }
    // 200 draws from 10,000 possible decoy values.
    expect(tokens.size).toBeGreaterThan(50);
  });

  it('are ignored by the decoder', () => {
    const a = decodeToken(encodeToken(SAMPLE, '0000'));
    const b = decodeToken(encodeToken(SAMPLE, '9999'));
    expect(a).toEqual(b);
  });
});

describe('tamper resistance', () => {
  /**
   * The spec asks that flipping any single character of a valid token fail
   * validation. A 2-digit checksum cannot deliver that: `% 97` admits roughly
   * 1 corruption in 97, and the date/hour/ordering checks only filter that
   * down, they do not close it. Measured over 238,000 mutations the survival
   * rate is ~1 in 2,000, and widening the checksum to cover the decoy digits
   * as well does not move it — this is the modulus, not the layout.
   *
   * What does hold absolutely is the part that matters: no single-character
   * change ever decodes back to the original reservation. A surviving mutation
   * always yields different dates or a different door code, and a wrong door
   * code simply fails at the keypad. Section 8's HMAC is what turns tampering
   * into a hard failure.
   */
  function mutatePayloads(count: number, seed: number) {
    const rnd = mulberry32(seed);
    const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
    let mutations = 0;
    let survived = 0;
    let survivedAsOriginal = 0;

    for (let n = 0; n < count; n++) {
      const res = randomReservation(rnd);
      const token = encodeToken(res, '1234');
      const payload = token.split('.')[0];
      const suffix = token.slice(payload.length);

      for (let i = 0; i < payload.length; i++) {
        for (const ch of ALPHABET) {
          if (ch === payload[i]) continue;
          mutations++;
          const decoded = decodeToken(payload.slice(0, i) + ch + payload.slice(i + 1) + suffix);
          if (decoded === null) continue;
          survived++;
          const { wifiPassword: _w, ...fields } = decoded;
          const { wifiPassword: _w2, ...want } = res;
          if (JSON.stringify(fields) === JSON.stringify(want)) survivedAsOriginal++;
        }
      }
    }
    return { mutations, survived, survivedAsOriginal };
  }

  it('never lets a single-character change decode back to the same reservation', () => {
    const { mutations, survivedAsOriginal } = mutatePayloads(400, 0xbadf00d);
    expect(mutations).toBeGreaterThan(200_000);
    expect(survivedAsOriginal).toBe(0);
  });

  it('rejects at least 99.9% of single-character changes to the payload', () => {
    const { mutations, survived } = mutatePayloads(400, 0xbadf00d);
    const rejected = (mutations - survived) / mutations;
    expect(rejected, `${survived}/${mutations} survived`).toBeGreaterThan(0.999);
  });

  it('rejects truncated and extended payloads', () => {
    const token = encodeToken(SAMPLE);
    const payload = token.split('.')[0];
    expect(decodeToken(payload.slice(0, -1))).toBeNull();
    expect(decodeToken(payload + '0')).toBeNull();
    expect(decodeToken('0' + payload)).toBeNull();
  });

  it('rejects a body assembled without the sentinel', () => {
    const body = scrambledBody(encodeToken(SAMPLE, '0000'));
    expect(decodeToken(BigInt(body).toString(36))).toBeNull();
  });

  it('rejects a sentinel that is not 1', () => {
    const body = scrambledBody(encodeToken(SAMPLE, '0000'));
    for (const sentinel of ['2', '3', '9']) {
      expect(decodeToken(BigInt(sentinel + body).toString(36))).toBeNull();
    }
  });
});

describe('malformed input falls through to public mode', () => {
  const bad = [
    null,
    undefined,
    '',
    '   ',
    '.',
    'a.b.c',
    'ZZZZ',
    '!!!!',
    'k3n9x2mq8fp1wd7',
    'q=abc',
    '-1',
    '0',
    '1',
    'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
  ];

  it.each(bad)('returns null for %j', (value) => {
    expect(decodeToken(value as string | null | undefined)).toBeNull();
  });

  it('rejects a valid payload with a corrupt WiFi segment', () => {
    const payload = encodeToken(SAMPLE).split('.')[0];
    expect(decodeToken(payload + '.!!!')).toBeNull();
    // Length % 4 === 1 is not reachable by any base64 encoding.
    expect(decodeToken(payload + '.YWJjY')).toBeNull();
    // Valid base64url, invalid UTF-8.
    expect(decodeToken(payload + '.__8')).toBeNull();
  });

  it('rejects impossible calendar dates that survive the checksum', () => {
    // Hand-build a body whose plaintext says February 30th.
    const plaintext = '26023026030216119329';
    const source = plaintext + checksum(plaintext) + '0000';
    const scrambled = new Array<string>(BODY_LENGTH);
    for (let i = 0; i < BODY_LENGTH; i++) scrambled[SCRAMBLE[i]] = source[i];
    const forged = BigInt('1' + scrambled.join('')).toString(36);
    expect(decodeToken(forged)).toBeNull();
  });

  it('rejects an out-of-range hour that survives the checksum', () => {
    const plaintext = '26081426081725119329'; // check-in hour 25
    const source = plaintext + checksum(plaintext) + '0000';
    const scrambled = new Array<string>(BODY_LENGTH);
    for (let i = 0; i < BODY_LENGTH; i++) scrambled[SCRAMBLE[i]] = source[i];
    expect(decodeToken(BigInt('1' + scrambled.join('')).toString(36))).toBeNull();
  });

  it('rejects a checkout before check-in that survives the checksum', () => {
    const plaintext = '26081426081016119329'; // checkout Aug 10, check-in Aug 14
    const source = plaintext + checksum(plaintext) + '0000';
    const scrambled = new Array<string>(BODY_LENGTH);
    for (let i = 0; i < BODY_LENGTH; i++) scrambled[SCRAMBLE[i]] = source[i];
    expect(decodeToken(BigInt('1' + scrambled.join('')).toString(36))).toBeNull();
  });
});

describe('base36 / base64url primitives', () => {
  it('parses base36 the same way BigInt.toString(36) writes it', () => {
    const rnd = mulberry32(0x36);
    for (let i = 0; i < 500; i++) {
      const v = BigInt(Math.floor(rnd() * Number.MAX_SAFE_INTEGER));
      expect(base36ToBigInt(v.toString(36))).toBe(v);
    }
  });

  it('accepts an uppercased payload', () => {
    const token = encodeToken(SAMPLE);
    const [payload, wifi] = token.split('.');
    expect(decodeToken(`${payload.toUpperCase()}.${wifi}`)).toEqual(SAMPLE);
  });

  it('round-trips unicode through base64url without padding', () => {
    for (const s of WIFI_SAMPLES.filter(Boolean)) {
      const enc = base64UrlEncode(s);
      expect(enc).not.toContain('=');
      expect(enc).not.toContain('+');
      expect(enc).not.toContain('/');
      expect(base64UrlDecode(enc)).toBe(s);
    }
  });

  it('matches the shape shown in the spec', () => {
    expect(base64UrlEncode('enjoysandiego')).toBe('ZW5qb3lzYW5kaWVnbw');
  });
});

describe('date helpers', () => {
  it('rejects impossible dates', () => {
    expect(isRealDate(2026, 2, 30)).toBe(false);
    expect(isRealDate(2026, 2, 29)).toBe(false);
    expect(isRealDate(2028, 2, 29)).toBe(true);
    expect(isRealDate(2026, 13, 1)).toBe(false);
    expect(isRealDate(2026, 0, 1)).toBe(false);
    expect(isRealDate(2026, 4, 31)).toBe(false);
  });

  it('orders dates by numeric key', () => {
    expect(dateKey('2026-08-14')).toBe(20260814);
    expect(dateKey('2026-01-05')).toBeLessThan(dateKey('2026-08-14'));
  });
});

describe('url plumbing', () => {
  it('reads q from a query string in any shape', () => {
    expect(readTokenFromQuery('?q=abc')).toBe('abc');
    expect(readTokenFromQuery('q=abc')).toBe('abc');
    expect(readTokenFromQuery('https://guide.colliercanyon.com/?q=abc#x')).toBe('abc');
    expect(readTokenFromQuery('')).toBeNull();
    expect(readTokenFromQuery('?other=1')).toBeNull();
  });

  it('builds a link that survives a round trip through the URL', () => {
    const url = buildGuideUrl('https://guide.colliercanyon.com/', SAMPLE);
    const q = new URL(url).searchParams.get('q');
    expect(decodeToken(q)).toEqual(SAMPLE);
  });
});
