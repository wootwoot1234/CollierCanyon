/**
 * Self-contained reservation token.
 *
 * The token carries its values rather than referencing a record. There is no
 * database and nothing to look up, so a random `q` decodes to garbage, fails
 * the checksum, and the page renders in public mode.
 *
 * THIS IS NOT ACCESS CONTROL. The decoder ships in public JS. It defeats a
 * guest glancing at the URL bar; it does not defeat anyone who opens devtools.
 * The real control is that the smart lock code rotates per reservation.
 * See section 8 of the spec for the Cloudflare Worker + HMAC follow-up that
 * makes tampering actually fail.
 *
 * Layout, before scrambling (26 digits):
 *
 *   [0..19]  plaintext  yy mm dd | yy mm dd | HH | HH | dddd
 *   [20..21] checksum   BigInt(plaintext) % 97
 *   [22..25] decoys     cryptographically random, ignored on decode
 *
 * Wire format: `q=<base36>.<base64url wifi>`
 */

/** Fixed permutation applied on encode as `output[SCRAMBLE[i]] = source[i]`. */
export const SCRAMBLE: readonly number[] = [
  7, 22, 3, 18, 11, 0, 25, 14, 5, 20, 9, 2, 16, 23, 12, 6, 19, 1, 10, 24, 15, 4, 21, 8, 17, 13,
];

/** Digits in the scrambled body, before the sentinel is prepended. */
export const BODY_LENGTH = 26;

/** Digits in the decimal string after the sentinel is prepended. */
export const DECIMAL_LENGTH = BODY_LENGTH + 1;

/**
 * A permutation that is not a permutation would silently corrupt every token,
 * so this runs at module load and takes the build down with it.
 */
function assertPermutation(p: readonly number[], n: number): void {
  if (p.length !== n) {
    throw new Error(`SCRAMBLE must have ${n} entries, got ${p.length}`);
  }
  const seen = new Array<boolean>(n).fill(false);
  for (const v of p) {
    if (!Number.isInteger(v) || v < 0 || v >= n) {
      throw new Error(`SCRAMBLE entry out of range 0..${n - 1}: ${v}`);
    }
    if (seen[v]) {
      throw new Error(`SCRAMBLE contains a duplicate entry: ${v}`);
    }
    seen[v] = true;
  }
}

assertPermutation(SCRAMBLE, BODY_LENGTH);

export interface Reservation {
  /** `YYYY-MM-DD` */
  checkIn: string;
  /** `YYYY-MM-DD` */
  checkOut: string;
  /** 0–23, America/Los_Angeles */
  checkInHour: number;
  /** 0–23, America/Los_Angeles */
  checkOutHour: number;
  /** Exactly 4 digits. Leading zeros are significant. */
  doorCode: string;
  /** Empty string when the token carries no WiFi segment. */
  wifiPassword: string;
}

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

const pad2 = (n: number): string => String(n).padStart(2, '0');

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses `YYYY-MM-DD` and verifies it is a real calendar date. */
export function parseIsoDate(s: string): { y: number; m: number; d: number } | null {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return isRealDate(y, mo, d) ? { y, m: mo, d } : null;
}

/** Rejects 2026-02-30 and friends by round-tripping through Date. */
export function isRealDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** `YYYYMMDD` as a number, for ordering comparisons. */
export function dateKey(iso: string): number {
  return Number(iso.slice(0, 4) + iso.slice(5, 7) + iso.slice(8, 10));
}

/**
 * Four unbiased random digits. Rejection sampling — `byte % 10` on the full
 * 0–255 range would over-represent 0–5.
 */
function randomDigits(n: number): string {
  const out: string[] = [];
  const buf = new Uint8Array(Math.max(n * 2, 8));
  while (out.length < n) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && out.length < n; i++) {
      const b = buf[i];
      if (b < 250) out.push(String(b % 10));
    }
  }
  return out.join('');
}

/* ------------------------------------------------------------------ */
/* base36 / base64url                                                  */
/* ------------------------------------------------------------------ */

/** `BigInt` has no base-36 parser, so decode by hand. */
export function base36ToBigInt(s: string): bigint {
  if (s.length === 0) throw new Error('empty base36 string');
  let v = 0n;
  for (const ch of s) {
    const d = parseInt(ch, 36);
    if (Number.isNaN(d)) throw new Error(`invalid base36 character: ${ch}`);
    v = v * 36n + BigInt(d);
  }
  return v;
}

export function base64UrlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(s: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const rem = b64.length % 4;
  if (rem === 1) return null; // no valid base64 has this length
  const padded = rem === 0 ? b64 : b64 + '='.repeat(4 - rem);
  try {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* encode                                                              */
/* ------------------------------------------------------------------ */

/** Builds the 20-digit plaintext. Throws on anything it cannot represent. */
export function buildPlaintext(res: Reservation): string {
  const ci = parseIsoDate(res.checkIn);
  const co = parseIsoDate(res.checkOut);
  if (!ci) throw new Error(`check-in is not a valid date: ${res.checkIn}`);
  if (!co) throw new Error(`checkout is not a valid date: ${res.checkOut}`);
  if (ci.y < 2000 || ci.y > 2099 || co.y < 2000 || co.y > 2099) {
    throw new Error('the 2-digit year field only covers 2000–2099');
  }
  if (dateKey(res.checkOut) < dateKey(res.checkIn)) {
    throw new Error('checkout is before check-in');
  }
  for (const [label, h] of [
    ['check-in hour', res.checkInHour],
    ['checkout hour', res.checkOutHour],
  ] as const) {
    if (!Number.isInteger(h) || h < 0 || h > 23) {
      throw new Error(`${label} must be an integer 0–23, got ${h}`);
    }
  }
  if (!/^\d{4}$/.test(res.doorCode)) {
    throw new Error(`door code must be exactly 4 digits, got "${res.doorCode}"`);
  }

  return (
    pad2(ci.y % 100) +
    pad2(ci.m) +
    pad2(ci.d) +
    pad2(co.y % 100) +
    pad2(co.m) +
    pad2(co.d) +
    pad2(res.checkInHour) +
    pad2(res.checkOutHour) +
    res.doorCode
  );
}

/** `BigInt(plaintext) % 97`, zero-padded to 2 digits. */
export function checksum(plaintext: string): string {
  return String(BigInt(plaintext) % 97n).padStart(2, '0');
}

/**
 * Encodes a reservation into the `q` value (without the `q=` prefix).
 *
 * `decoys` is only for tests — production always uses fresh CSPRNG digits so
 * two encodes of the same reservation produce different-looking tokens.
 */
export function encodeToken(res: Reservation, decoys?: string): string {
  const plaintext = buildPlaintext(res);
  const ck = checksum(plaintext);

  const d = decoys ?? randomDigits(4);
  if (!/^\d{4}$/.test(d)) throw new Error('decoys must be exactly 4 digits');

  const source = plaintext + ck + d;
  /* istanbul ignore next -- guarded by buildPlaintext */
  if (source.length !== BODY_LENGTH) {
    throw new Error(`assembled source must be ${BODY_LENGTH} digits, got ${source.length}`);
  }

  const scrambled = new Array<string>(BODY_LENGTH);
  for (let i = 0; i < BODY_LENGTH; i++) {
    scrambled[SCRAMBLE[i]] = source[i];
  }

  // The sentinel "1" is what stops BigInt from eating leading zeros when the
  // scrambled body happens to start with one. Without it, a January check-in
  // can round-trip into a 25-digit string and every field shifts.
  const decimal = '1' + scrambled.join('');
  const payload = BigInt(decimal).toString(36);

  const wifi = res.wifiPassword ? base64UrlEncode(res.wifiPassword) : '';
  return wifi ? `${payload}.${wifi}` : payload;
}

/* ------------------------------------------------------------------ */
/* decode                                                              */
/* ------------------------------------------------------------------ */

/**
 * Decodes a `q` value. Returns `null` for anything that does not verify —
 * the caller renders public mode and never surfaces an error to the guest.
 */
export function decodeToken(q: string | null | undefined): Reservation | null {
  if (typeof q !== 'string') return null;
  const raw = q.trim();
  if (!raw) return null;

  const parts = raw.split('.');
  if (parts.length > 2) return null;

  // `toString(36)` emits lowercase; accept uppercase in case something along
  // the way case-folded the URL.
  const payload = parts[0].toLowerCase();
  const wifiSegment = parts.length === 2 ? parts[1] : '';
  if (!/^[0-9a-z]+$/.test(payload)) return null;
  // `toString(36)` never emits a leading zero, so one means the payload was
  // padded or spliced. Base36 parsing would silently ignore it.
  if (payload.length > 1 && payload[0] === '0') return null;

  let value: bigint;
  try {
    value = base36ToBigInt(payload);
  } catch {
    return null;
  }

  const decimal = value.toString(10);
  if (decimal.length !== DECIMAL_LENGTH) return null;
  if (decimal[0] !== '1') return null;

  const scrambled = decimal.slice(1);
  const source = new Array<string>(BODY_LENGTH);
  for (let i = 0; i < BODY_LENGTH; i++) {
    source[i] = scrambled[SCRAMBLE[i]];
  }
  const body = source.join('');

  const plaintext = body.slice(0, 20);
  const ck = body.slice(20, 22);
  // body.slice(22, 26) is decoy padding and carries no meaning.

  if (checksum(plaintext) !== ck) return null;

  const ciY = 2000 + Number(plaintext.slice(0, 2));
  const ciM = Number(plaintext.slice(2, 4));
  const ciD = Number(plaintext.slice(4, 6));
  const coY = 2000 + Number(plaintext.slice(6, 8));
  const coM = Number(plaintext.slice(8, 10));
  const coD = Number(plaintext.slice(10, 12));
  const ciH = Number(plaintext.slice(12, 14));
  const coH = Number(plaintext.slice(14, 16));
  const doorCode = plaintext.slice(16, 20);

  if (!isRealDate(ciY, ciM, ciD)) return null;
  if (!isRealDate(coY, coM, coD)) return null;
  if (ciH > 23 || coH > 23) return null;

  const checkIn = `${ciY}-${pad2(ciM)}-${pad2(ciD)}`;
  const checkOut = `${coY}-${pad2(coM)}-${pad2(coD)}`;
  if (dateKey(checkOut) < dateKey(checkIn)) return null;

  // The WiFi segment is carried, not verified — the checksum covers the digit
  // body only. A tampered WiFi segment yields a wrong password rather than a
  // rejected token. Section 8's HMAC is what closes this.
  let wifiPassword = '';
  if (wifiSegment) {
    const decoded = base64UrlDecode(wifiSegment);
    if (decoded === null) return null;
    wifiPassword = decoded;
  }

  return { checkIn, checkOut, checkInHour: ciH, checkOutHour: coH, doorCode, wifiPassword };
}

/* ------------------------------------------------------------------ */
/* url plumbing                                                        */
/* ------------------------------------------------------------------ */

/** Pulls `q` out of a query string, a full URL, or `location.search`. */
export function readTokenFromQuery(search: string): string | null {
  if (!search) return null;
  try {
    const hashless = search.split('#')[0];
    if (!hashless) return null;
    const qs = hashless.includes('?') ? hashless.slice(hashless.indexOf('?')) : `?${hashless}`;
    return new URLSearchParams(qs).get('q');
  } catch {
    return null;
  }
}

/** Convenience for the CLI: full shareable link. */
export function buildGuideUrl(baseUrl: string, res: Reservation): string {
  const url = new URL(baseUrl);
  url.searchParams.set('q', encodeToken(res));
  // URLSearchParams percent-encodes "." as-is, but be explicit that the
  // separator must survive.
  return url.toString();
}
