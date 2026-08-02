#!/usr/bin/env node
/**
 * Rewrites root-absolute asset URLs in dist/ to document-relative ones.
 *
 * Astro emits `/_astro/…`, `/fonts/…`, `/favicon.svg`. Those are correct when
 * the site is served from the root of a domain — which is the intended setup,
 * guide.colliercanyon.com. They 404 when the same artifact is served from a
 * subpath, which is exactly what GitHub Pages does before a custom domain is
 * verified: wootwoot1234.github.io/CollierCanyon/.
 *
 * Making the paths relative means one build works at either mount point, so
 * the project URL stays usable as a preview and there is no base-path config
 * to remember to flip. Astro's own `base: './'` does not do this — it
 * normalises to `/./`, which is still absolute.
 *
 * Run automatically as part of `npm run build`.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** `../` repeated once per directory between the file and dist root. */
function prefixFor(file) {
  const depth = relative(DIST, dirname(file)).split(sep).filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
}

let changed = 0;
let files = 0;

for await (const file of walk(DIST)) {
  const isHtml = file.endsWith('.html');
  const isCss = file.endsWith('.css');
  if (!isHtml && !isCss) continue;

  const before = await readFile(file, 'utf8');
  const prefix = prefixFor(file);
  let after = before;

  if (isHtml) {
    // href="/x" and src="/x", but never protocol-relative "//host/x".
    after = after.replace(
      /\b(href|src)="\/(?!\/)([^"]*)"/g,
      (_m, attr, path) => `${attr}="${prefix}${path}"`,
    );
  }

  if (isCss) {
    // url(/x) with any quoting style. `url(#default#VML)` and absolute URLs
    // must be left alone.
    after = after.replace(
      /url\((['"]?)\/(?!\/)([^)'"]*)\1\)/g,
      (_m, quote, path) => `url(${quote}${prefix}${path}${quote})`,
    );
  }

  if (after !== before) {
    await writeFile(file, after, 'utf8');
    const hits = (before.match(/(href|src)="\/(?!\/)|url\((['"]?)\/(?!\/)/g) ?? []).length;
    changed += hits;
    files++;
  }
}

console.log(`relativize: rewrote ${changed} reference(s) across ${files} file(s)`);
