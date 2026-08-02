#!/usr/bin/env tsx
/**
 * One-off geocoder for src/data/places.json.
 *
 *   npx tsx scripts/geocode.ts "El Zarape, 3038 Adams Ave, San Diego CA"
 *   npx tsx scripts/geocode.ts --file queries.txt
 *
 * Coordinates get committed to places.json. The site never geocodes at
 * runtime — that would be a third-party request on a page showing a door code,
 * and it would break the moment Nominatim rate-limits a guest.
 *
 * Nominatim's usage policy caps this at 1 request per second and requires a
 * real User-Agent. Respect both; this is a free service.
 */
import { readFileSync } from 'node:fs';

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'colliercanyon-guidebook/1.0 (guide.colliercanyon.com)';
const RATE_LIMIT_MS = 1100;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface NominatimResult {
  lat: string;
  lon: string;
  display_name: string;
  type?: string;
}

export async function geocode(query: string): Promise<NominatimResult | null> {
  const url = new URL(ENDPOINT);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'us');

  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for "${query}"`);
  const body = (await res.json()) as NominatimResult[];
  return body[0] ?? null;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let queries: string[];

  if (argv[0] === '--file') {
    if (!argv[1]) throw new Error('--file needs a path');
    queries = readFileSync(argv[1], 'utf8')
      .split('\n')
      .map((line: string) => line.trim())
      .filter((line: string) => line.length > 0 && !line.startsWith('#'));
  } else {
    queries = argv;
  }

  if (queries.length === 0) {
    console.error('Usage: npx tsx scripts/geocode.ts "<query>" [...]  |  --file <path>');
    process.exit(1);
  }

  for (const [i, query] of queries.entries()) {
    if (i > 0) await sleep(RATE_LIMIT_MS);
    try {
      const hit = await geocode(query);
      if (!hit) {
        console.log(`MISS\t${query}`);
        continue;
      }
      const lat = Number(hit.lat).toFixed(6);
      const lng = Number(hit.lon).toFixed(6);
      console.log(`${lat}\t${lng}\t${query}\t${hit.display_name}`);
    } catch (err) {
      console.log(`ERROR\t${query}\t${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('geocode.ts')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
