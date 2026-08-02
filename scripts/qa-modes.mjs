/**
 * Mode QA — build order step 7.
 *
 *   npm run build && npm run preview &
 *   node scripts/qa-modes.mjs [baseUrl] [outDir]
 *
 * Loads the page in all four render modes plus an invalid token, at 360px and
 * 768px, and asserts the things that are easy to break and hard to notice:
 * the door code and WiFi never appearing outside an active or upcoming stay,
 * no horizontal overflow, no console errors, and — the one this exists for —
 * no layout shift when the reservation panel resolves.
 *
 * The browser is deliberately set to America/New_York. Everything about the
 * mode must be decided in San Diego time regardless of where the guest is.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const BASE = process.argv[2] ?? 'http://localhost:4321/';
const OUT = process.argv[3] ?? 'qa-shots';

/** Build a token for each mode relative to today, via the real encoder. */
function link(args) {
  const out = execFileSync(
    'npx',
    ['tsx', 'scripts/genlink.ts', ...args, '--base', BASE, '--wifi', 'enjoysandiego', '--quiet'],
    { encoding: 'utf8' },
  );
  return out.trim();
}

const today = new Date();
const iso = (offsetDays) => {
  const d = new Date(today.getTime() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
};

const MODES = {
  PUBLIC: BASE,
  UPCOMING: link(['--ci', iso(12), '--co', iso(15), '--code', '9329']),
  ACTIVE: link(['--ci', iso(-3), '--co', iso(3), '--code', '4817']),
  PAST: link(['--ci', iso(-32), '--co', iso(-28), '--code', '2064']),
  INVALID: `${BASE}?q=zzzzzzzzzzzzzzzzz.ZW5qb3lzYW5kaWVnbw`,
};

const SIZES = [360, 768];
const SECRET_MODES = new Set(['UPCOMING', 'ACTIVE']);

mkdirSync(OUT, { recursive: true });

// Honour a pre-provisioned Chromium (CI images often ship one that does not
// match the version this Playwright would download).
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
const problems = [];

for (const width of SIZES) {
  for (const [mode, url] of Object.entries(MODES)) {
    const ctx = await browser.newContext({
      viewport: { width, height: 820 },
      deviceScaleFactor: 2,
      timezoneId: 'America/New_York',
    });
    const page = await ctx.newPage();

    const consoleErrors = [];
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

    // Watch for layout shift while the panel resolves.
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__cls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    // Hold the island back so the page definitely paints in its pending state
    // first. Without this the module sometimes resolves before the first
    // frame and a real shift scores zero purely by timing.
    await page.route('**/_astro/*.js', async (route) => {
      await new Promise((r) => setTimeout(r, 900));
      await route.continue();
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    const state = await page.evaluate(() => {
      const vis = (el) => {
        if (!el) return false;
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility !== 'visible' || s.opacity === '0') return false;
        // Walk up: an ancestor with visibility:hidden hides this too.
        for (let p = el.parentElement; p; p = p.parentElement) {
          if (getComputedStyle(p).visibility === 'hidden') return false;
          if (getComputedStyle(p).display === 'none') return false;
        }
        return el.getBoundingClientRect().height > 0;
      };
      const panel = document.querySelector('[data-reservation]');
      return {
        htmlMode: document.documentElement.dataset.mode,
        htmlToken: document.documentElement.dataset.token,
        panelMode: panel?.dataset.mode ?? null,
        panelVisible: vis(panel),
        keycaps: [...document.querySelectorAll('.keycap')].map((c) => c.textContent.trim()).join(''),
        keypadVisible: vis(document.querySelector('[data-keypad]')),
        wifiVisible: [...document.querySelectorAll('[data-res-wifi]')]
          .filter(vis)
          .map((e) => e.textContent.trim()),
        secretVisible: [...document.querySelectorAll('[data-secret]')].some(vis),
        comebackVisible: vis(document.querySelector('#come-back')),
        stay: document.querySelector('[data-res-stay]')?.textContent.trim() ?? '',
        activation: document.querySelector('[data-activation]')?.textContent.trim() ?? '',
        pastLineVisible: vis(panel?.querySelector('.res__past')),
        docWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        cls: window.__cls ?? 0,
        smallTargets: [...document.querySelectorAll('a, button, summary')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ el: el.tagName + '.' + el.className, h: el.getBoundingClientRect().height }))
          .filter((t) => t.h > 0 && t.h < 24).length,
      };
    });

    const tag = `${mode}@${width}`;
    const expectSecrets = SECRET_MODES.has(mode);

    if (state.docWidth > state.viewportWidth + 1) {
      problems.push(`${tag}: horizontal overflow ${state.docWidth} > ${state.viewportWidth}`);
    }
    if (consoleErrors.length) problems.push(`${tag}: console — ${consoleErrors.join(' | ')}`);
    // PAST is the one mode allowed to reflow: the panel collapses to a single
    // line by design, and nobody is standing at a door when it does. Reported
    // rather than enforced, so a regression is still visible.
    if (mode === 'PAST') {
      console.log(`  (PAST reflow, by design: CLS ${state.cls.toFixed(3)})`);
    } else if (state.cls > 0.02) {
      problems.push(`${tag}: layout shift ${state.cls.toFixed(3)}`);
    }

    if (expectSecrets) {
      if (!/^\d{4}$/.test(state.keycaps)) problems.push(`${tag}: door code not shown (${state.keycaps})`);
      if (state.wifiVisible.length === 0) problems.push(`${tag}: WiFi password not shown`);
    } else {
      if (/\d/.test(state.keycaps) && state.keypadVisible) {
        problems.push(`${tag}: DOOR CODE LEAKED (${state.keycaps})`);
      }
      if (state.wifiVisible.some((v) => v && !/^[•\s]*$/.test(v))) {
        problems.push(`${tag}: WIFI LEAKED (${state.wifiVisible.join(',')})`);
      }
      if (state.secretVisible) problems.push(`${tag}: a [data-secret] block is visible`);
    }

    if (mode === 'PAST' && !state.comebackVisible) problems.push(`${tag}: come-back block missing`);
    if (mode !== 'PAST' && state.comebackVisible) problems.push(`${tag}: come-back block shown`);
    if (mode === 'PAST' && !state.pastLineVisible) problems.push(`${tag}: "stay has ended" missing`);
    if (mode === 'UPCOMING' && !state.activation) problems.push(`${tag}: activation line missing`);
    if (mode === 'INVALID' && state.htmlMode !== 'public') {
      problems.push(`${tag}: invalid token did not fall through to public (${state.htmlMode})`);
    }

    console.log(`\n=== ${tag} ===\n${JSON.stringify(state, null, 1)}`);
    await page.screenshot({ path: `${OUT}/${mode}-${width}.png` });
    if (width === 360 && (mode === 'ACTIVE' || mode === 'PUBLIC')) {
      await page.screenshot({ path: `${OUT}/${mode}-${width}-full.png`, fullPage: true });
    }
    await ctx.close();
  }
}

await browser.close();

console.log(`\n\n########## ${problems.length} PROBLEM(S) ##########`);
console.log(problems.length ? problems.join('\n') : 'none');
process.exit(problems.length ? 1 : 0);
