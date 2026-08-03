#!/usr/bin/env node
/**
 * Renders scripts/og-template.html to public/og.png at 1200x630, the size
 * every link-preview scraper expects.
 *
 *   node scripts/og-image.mjs
 *
 * Committed as a PNG rather than generated at build time, so the deploy has no
 * browser dependency. Re-run it whenever the template or the fonts change.
 */
import { chromium } from 'playwright';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = resolve(ROOT, 'scripts/og-template.html');
const OUT = resolve(ROOT, 'public/og.png');

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });

// file:// so the @font-face URLs resolve straight off disk.
await page.goto(pathToFileURL(TEMPLATE).href, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(150);

await page.screenshot({ path: OUT, type: 'png' });
await browser.close();

console.log(`wrote ${OUT}`);
