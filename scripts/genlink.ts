#!/usr/bin/env tsx
/**
 * Generates a guidebook link for one reservation.
 *
 *   npx tsx scripts/genlink.ts --ci 2026-08-14 --co 2026-08-17 --code 9329 \
 *     [--ci-hour 16] [--co-hour 11] [--wifi enjoysandiego]
 *
 * This imports the same encoder the site imports, so the two cannot drift.
 */
import {
  buildGuideUrl,
  decodeToken,
  readTokenFromQuery,
  type Reservation,
} from '../src/lib/token.js';
import { formatDate, formatHour, formatStay, resolveMode } from '../src/lib/mode.js';

export const DEFAULT_BASE_URL = 'https://guide.colliercanyon.com/';
export const DEFAULT_CHECK_IN_HOUR = 16;
export const DEFAULT_CHECK_OUT_HOUR = 11;

const USAGE = `
Usage
  npx tsx scripts/genlink.ts --ci <YYYY-MM-DD> --co <YYYY-MM-DD> --code <4 digits> [options]

Required
  --ci <date>        Check-in date, YYYY-MM-DD
  --co <date>        Checkout date, YYYY-MM-DD
  --code <dddd>      Four-digit door code for this reservation

Options
  --ci-hour <0-23>   Check-in hour, 24h  (default ${DEFAULT_CHECK_IN_HOUR})
  --co-hour <0-23>   Checkout hour, 24h  (default ${DEFAULT_CHECK_OUT_HOUR})
  --wifi <password>  WiFi password to embed. Falls back to $COLLIER_WIFI.
                     Omit both and the link carries no WiFi password.
  --base <url>       Base URL (default ${DEFAULT_BASE_URL})
  --quiet            Print only the URL, nothing else
  --help             Show this

The token is obfuscation, not access control — anyone who opens devtools can
read it. The control is that the door code rotates per reservation.
`.trim();

export interface ParsedArgs {
  reservation: Reservation;
  baseUrl: string;
  quiet: boolean;
}

const FLAGS_WITH_VALUES = new Set([
  '--ci',
  '--co',
  '--code',
  '--ci-hour',
  '--co-hour',
  '--wifi',
  '--base',
]);

export class UsageError extends Error {}

export function parseArgs(argv: readonly string[], env: Record<string, string | undefined> = {}): ParsedArgs {
  const opts = new Map<string, string>();
  let quiet = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--quiet') {
      quiet = true;
      continue;
    }
    if (!FLAGS_WITH_VALUES.has(arg)) {
      throw new UsageError(`Unknown argument: ${arg}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new UsageError(`${arg} needs a value`);
    }
    if (opts.has(arg)) {
      throw new UsageError(`${arg} given more than once`);
    }
    opts.set(arg, value);
    i++;
  }

  for (const required of ['--ci', '--co', '--code']) {
    if (!opts.has(required)) throw new UsageError(`Missing required argument: ${required}`);
  }

  const hour = (flag: string, fallback: number): number => {
    const raw = opts.get(flag);
    if (raw === undefined) return fallback;
    if (!/^\d{1,2}$/.test(raw)) throw new UsageError(`${flag} must be an integer 0–23, got "${raw}"`);
    const n = Number(raw);
    if (n > 23) throw new UsageError(`${flag} must be an integer 0–23, got "${raw}"`);
    return n;
  };

  const baseUrl = opts.get('--base') ?? DEFAULT_BASE_URL;
  try {
    new URL(baseUrl);
  } catch {
    throw new UsageError(`--base is not a valid URL: ${baseUrl}`);
  }

  return {
    reservation: {
      checkIn: opts.get('--ci')!,
      checkOut: opts.get('--co')!,
      checkInHour: hour('--ci-hour', DEFAULT_CHECK_IN_HOUR),
      checkOutHour: hour('--co-hour', DEFAULT_CHECK_OUT_HOUR),
      doorCode: opts.get('--code')!,
      // Deliberately not defaulted in source — the shared WiFi password should
      // not live in the repo. See section 12 of the spec.
      wifiPassword: opts.get('--wifi') ?? env.COLLIER_WIFI ?? '',
    },
    baseUrl,
    quiet,
  };
}

export function run(argv: readonly string[], env: Record<string, string | undefined>): string {
  const { reservation, baseUrl, quiet } = parseArgs(argv, env);
  // buildGuideUrl throws with a specific message on anything unrepresentable.
  const url = buildGuideUrl(baseUrl, reservation);

  if (quiet) return url;

  // Decode what we just produced and describe it, so a typo in the date shows
  // up here rather than in a guest's inbox.
  const roundTripped = decodeToken(readTokenFromQuery(url));
  if (!roundTripped) throw new Error('internal error: generated link did not decode');

  const lines = [
    url,
    '',
    `  Stay        ${formatStay(roundTripped)}`,
    `  Check in    ${formatDate(roundTripped.checkIn, 'long')} at ${formatHour(roundTripped.checkInHour)}`,
    `  Checkout    ${formatDate(roundTripped.checkOut, 'long')} at ${formatHour(roundTripped.checkOutHour)}`,
    `  Door code   ${roundTripped.doorCode}`,
    `  WiFi        ${roundTripped.wifiPassword || '(none embedded — guest will not see a password)'}`,
    `  Renders as  ${resolveMode(roundTripped)} today`,
  ];
  return lines.join('\n');
}

/* Only run when invoked directly, so the tests can import this file. */
const invokedDirectly =
  typeof process !== 'undefined' && process.argv[1]?.replace(/\\/g, '/').endsWith('genlink.ts');

if (invokedDirectly) {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h') || argv.length === 0) {
    console.log(USAGE);
    process.exit(argv.length === 0 ? 1 : 0);
  }
  try {
    console.log(run(argv, process.env));
  } catch (err) {
    console.error(`\n  ${err instanceof Error ? err.message : String(err)}\n`);
    if (err instanceof UsageError) console.error(USAGE);
    process.exit(1);
  }
}
