# Collier Canyon — guest guidebook

A static guest guidebook for a 2BR/1BA vacation rental at 2526 Collier Ave, San Diego CA 92116
(Normal Heights). One page, mobile-first, deployed to GitHub Pages behind Cloudflare at
`guide.colliercanyon.com`.

The root domain `colliercanyon.com` is reserved for a direct-booking page later. The guide stays on
the subdomain so the root stays free to rank — and the guide itself is `noindex, nofollow` with a
blanket `robots.txt` disallow.

No analytics. No third-party scripts. The only outbound request a guest makes is for map tiles, and
only if they scroll to the map.

---

## Quick start

```bash
npm install
npm test          # token + mode + CLI suites — 75 tests
npm run dev       # http://localhost:4321
npm run build     # → dist/
npm run check     # astro check (typecheck)
```

Generate a link for one booking:

```bash
npx tsx scripts/genlink.ts --ci 2026-08-14 --co 2026-08-17 --code 9329 \
  [--ci-hour 16] [--co-hour 11] [--wifi enjoysandiego] [--base <url>] [--quiet]
```

It prints the URL followed by a readback of exactly what the guest will see, so a typo in a date
shows up here rather than in someone's inbox:

```
https://guide.colliercanyon.com/?q=i21meyb6yo6zqlml0.ZW5qb3lzYW5kaWVnbw

  Stay        Fri, Aug 14 – Mon, Aug 17 · 3 nights
  Check in    Friday, August 14, 2026 at 4:00 PM
  Checkout    Monday, August 17, 2026 at 11:00 AM
  Door code   9329
  WiFi        enjoysandiego
  Renders as  UPCOMING today
```

The WiFi password is deliberately **not** defaulted in source — pass `--wifi` or set `$COLLIER_WIFI`.
Keeping it out of the repo is the whole point of carrying it in the token.

---

## The `q` token

Self-contained: it carries the values rather than referencing a record. There is no database and
nothing to look up. A random `q` decodes to garbage, fails the checksum, and the page renders as the
public guidebook.

```
plaintext (20)  yy mm dd | yy mm dd | HH | HH | dddd
checksum   (2)  BigInt(plaintext) % 97
decoys     (4)  CSPRNG, ignored on decode — two encodes of the same
                reservation look different
                ─────────────────────────────────────────────
                26 digits, scrambled through a fixed permutation,
                prefixed with a "1" sentinel, emitted as base36

q = <base36>.<base64url wifi>
```

The sentinel is load-bearing. Without it `BigInt` eats a leading zero, the decimal string comes back
26 characters instead of 27, and every field shifts by one digit. `SCRAMBLE[5] === 0`, so the first
scrambled digit is the ones digit of the check-in day — check-in on the 10th, 20th or 30th is what
actually triggers it. There is a test for each.

### This is not access control

The decoder ships in public JavaScript. It defeats a guest glancing at the URL bar; it does not
defeat anyone who opens devtools. **The real control is that the smart lock code rotates per
reservation.** `PAST` mode is a courtesy — a guest can edit the date digits and re-reveal.

Two properties worth stating plainly, both of which §8's HMAC would fix:

- **A 2-digit checksum cannot reject every single-character change.** The spec asked for that; `% 97`
  admits roughly 1 corruption in 97, and the date/hour/ordering checks only filter that down. Measured
  over 238,000 mutations, **~1 in 2,000 survives**, and widening the checksum to cover the decoys does
  not move the number — it is the modulus, not the layout. What *does* hold absolutely, and is tested
  as such: no single-character change ever decodes back to the original reservation. A survivor always
  yields different dates or a different door code, and a wrong code just fails at the keypad.
- **The WiFi segment is carried, not verified.** The checksum covers the digit body only, so a tampered
  WiFi segment yields a wrong password rather than a rejected token.

---

## Render modes

Evaluated against **America/Los_Angeles** — not UTC, not the browser's zone. A guest landing in San
Diego with their phone still on Eastern time sees what a local sees.

| Mode | Condition | Shows |
|---|---|---|
| `PUBLIC` | no `q`, or invalid | Guidebook only. No reservation panel. |
| `UPCOMING` | today < check-in date | Dates, times, WiFi, door code dimmed with "Activates at 4:00 PM on Fri, Aug 14" |
| `ACTIVE` | check-in date ≤ today ≤ checkout date | Everything |
| `PAST` | today > checkout date | Full guidebook, no door code, no WiFi. Adds the come-back block. |

`ACTIVE` runs to **the end of the checkout day**, not to the checkout hour — guests need the code at
11 AM to lock the door behind them.

On the check-in morning the panel is `ACTIVE` while the lock is not yet armed. That gap is covered by
a separate "Activates at 4:00 PM today" line driven by `isCodeLive()`, which does not change the mode.

An invalid token never surfaces an error. It renders as though no token were present.

### Mode QA

```bash
npm run build
npm run preview &
node scripts/qa-modes.mjs                 # add CHROMIUM_PATH=... if a browser is provisioned
```

Drives all four modes plus an invalid token at 360px and 768px and asserts: the door code and WiFi
appear in `UPCOMING`/`ACTIVE` and are absent from the DOM everywhere else, the come-back block appears
only in `PAST`, no horizontal overflow, no console errors, and no layout shift when the panel resolves.
It deliberately delays the island so the page always paints in its pending state first — otherwise a
real shift can score zero purely by timing.

---

## Layout stability

`§6` asks for no layout shift when the reservation panel resolves. Three things deliver it:

1. A **pre-paint inline script** in `<head>` decides whether the panel occupies space at all, before
   the first frame. It is a layout hint, not a decode — it checks the base36/27-digit/sentinel contract
   and nothing else, so garbage tokens do not reserve space they will not use. `src/lib/token.ts`
   remains the only authority on validity; if the two ever disagree the worst case is a reflow.
2. The panel is **server-rendered in full**, with representative placeholder text rather than empty
   nodes. It is `visibility: hidden` until a mode resolves, so nothing is seen or announced — the text
   exists purely so the box is already the right height when real values arrive.
3. A **`.res-slot` wrapper** holds the footprint so the card can change inside it.

**One deliberate exception.** `PAST` collapses the panel to a single quiet line, as §6 asks. Holding
the full footprint there left a 430px empty box on a phone. Collapsing costs a one-off reflow at the
top of the page in the one mode where nobody is standing at a door waiting for a code. Every other
mode measures zero. `scripts/qa-modes.mjs` reports the `PAST` number rather than enforcing it, so a
regression is still visible.

---

## Design

Modern minimalist. A warm off-white page, near-black text, hairline rules, generous space. No cards,
no shadows, no monospace — emphasis comes from contrast and whitespace rather than from colour,
borders or boxes.

- **Type** — Instrument Serif for display, Inter for everything else. Both self-hosted, 206 KB across
  7 files, split by `unicode-range`.
- **The reservation panel is the only dark element on the page.** In a palette this quiet, value does
  the job a signal colour would; nothing else is inverted, so the eye lands there first.
- **The door code is four large numerals**, not keycaps. Tap anywhere on them to copy.
- **Photographs are the structure.** Empty slots render as a soft wash with a quiet caption, never a
  dashed outline — an unfilled slot should read as restraint, not as scaffolding. Aspect ratios are
  held, so dropping real images in moves nothing.

### Adding photographs

Put files in `public/photos/` and pass `src` to the `Shot` component:

```astro
<Shot caption="The house from the street" src="/photos/street.jpg" alt="…" />
```

The hero is the first `Shot` in `src/pages/index.astro`; give it a wide image (it renders 21:9 above
768px, 3:2 below).

## Structure

```
src/
  lib/token.ts        encode/decode. Imported by both the site and the CLI, so they cannot drift.
  lib/mode.ts         PUBLIC/UPCOMING/ACTIVE/PAST + display formatting, in San Diego time.
  lib/places.ts       typed access to places.json, category metadata, directions links.
  data/site.ts        everything about this rental that isn't prose. Open items are `null`.
  data/places.json    committed coordinates. Never geocoded at runtime.
  data/sections.ts    nav targets, single source for the sticky header.
  components/         Astro components. No framework.
  scripts/            client islands — reservation, map, scroll spy. Vanilla TS.
  styles/             global.css (tokens), reservation.css, map.css, fonts.css (generated).
scripts/
  genlink.ts          per-booking link generator
  geocode.ts          one-off Nominatim lookup, for filling in places.json
  fetch-fonts.ts      downloads + subsets the woff2 files and regenerates fonts.css
  qa-modes.mjs        four-mode visual and behavioural QA
  relativize.mjs      post-build: makes asset URLs document-relative
```

### Why asset paths are relative

Astro emits root-absolute asset URLs (`/_astro/…`, `/fonts/…`). Those are right for
`guide.colliercanyon.com`, which serves from a domain root — but they all 404 when the same artifact
is served from a subpath, which is what GitHub Pages does before a custom domain is verified
(`<user>.github.io/CollierCanyon/`). `scripts/relativize.mjs` runs as part of `npm run build` and
rewrites them to `./…` (and `../…` inside `_astro/*.css`), so one build works at either mount point
with no base-path config to remember. Astro's own `base: './'` does not help — it normalises to
`/./`, which is still absolute. CI asserts no absolute asset URLs survive.

### Adding a place

Add an object to `src/data/places.json` with `name, category, section, address, lat, lng, walkable,
driveMinutes, note, url`. It appears as a card in its section and as a pin in its category
automatically. A place with `lat: null` still renders as a card, just without a pin.

Get coordinates with `npm run geocode -- "El Zarape, 3038 Adams Ave, San Diego CA"` and paste them in.

**Directions links are built from the `address` string, not from `lat`/`lng`** — some coordinates are
eyeballed rather than surveyed, and a pin that is 100m out should never send anyone to the wrong door.

---

## Deployment

GitHub Actions tests every branch and publishes `dist/` to Pages from **the default branch**. The
workflow runs the token tests and the typecheck first, then asserts `noindex`, the `robots.txt`
disallow, the `CNAME`, and that no literal WiFi password reached the build output.

The deploy is gated on `github.event.repository.default_branch` rather than a hardcoded `main`, so
renaming the default branch will not silently stop deployments.

**One-time setup:**

1. Repository → Settings → Pages → Source: **GitHub Actions**.
2. Cloudflare DNS: `guide` CNAME → `<user>.github.io`, **proxied**, SSL/TLS mode **Full (strict)**.
3. Confirm `public/CNAME` still reads `guide.colliercanyon.com`.

> **This repository is public.** That is fine as built — no door code, WiFi password, phone number or
> licence number is committed; they arrive in the URL or are still unset. Keep it that way: if you ever
> paste a real WiFi password into `site.ts`, make the repo private first. The workflow's credential
> check will catch the obvious case, not every case.

After the first deploy, check `curl -sI https://guide.colliercanyon.com` and confirm the page carries
`noindex` (`curl -s … | grep robots`).

### Security headers

The page ships a `Content-Security-Policy` as a `<meta>` tag, since GitHub Pages cannot set headers.
It shuts out every external host except the OSM tile server. `frame-ancestors` is deliberately absent —
browsers ignore it in a meta tag and log a console warning. If framing protection is wanted, set it as
a real response header in Cloudflare (Rules → Transform Rules → Modify Response Header), along with
`X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

`<meta name="referrer" content="no-referrer">` is not optional. The reservation token rides in the URL,
so without it every tile request would send the full address — door code and all — in a `Referer`
header.

---

## Open items

Everything below is unset in `src/data/site.ts` (as `null`) or in `places.json`. Nothing here is
invented: several are legally required, and the rest are recommendations that should be the host's,
not a generator's. Unfilled items render as a short honest note rather than an empty box.

- [x] Domain — `colliercanyon.com`, guide on `guide.colliercanyon.com`
- [ ] **Geocode 2526 Collier Ave** — `home` in `places.json`. It is the you-are-here pin. Until it is
      set the map simply omits it and fits its view to the other pins; no invented centre.
- [ ] Decide whether to rename the WiFi SSID to `Collier Canyon` (see below)
- [ ] Phone number and messaging channel — `site.phone`, `site.messagingChannel`
- [ ] Quiet hours — `site.quietHours`
- [ ] STRO licence number — `site.stroLicense`. San Diego requires it displayed.
- [ ] Direct booking URL and review platform — `site.directBookingUrl`, `site.reviewUrl`
- [ ] Checkout instructions — `site.checkoutInstructions`
- [ ] Emergency locations — `site.emergency` (breaker, water shutoff, extinguisher, first aid)
- [ ] Appliance instructions — `site.appliances`. The accordions are already the final layout, so
      filling them in will not move anything.
- [ ] Coffee shops, bakeries, groceries you actually send people to — `category: "supply"`
- [ ] Photos — the eight-shot list from §9. Placeholders hold a 4:3 box so real photos drop in
      without reflow.

### Coordinates

Places marked `"source": "estimated"` in `places.json` are close enough to place a pin but were not
geocoded. Verify them in one pass with `scripts/geocode.ts` and flip them to `"geocoded"`. Because
directions links use the address string, an imprecise pin cannot misroute anyone in the meantime.

---

## Two things to fix outside this project

**The WiFi SSID does not match the site name.** A guest opening their WiFi picker looks for "Collier
Canyon" and sees "Canyon View". The copy calls this out explicitly, which is a patch. Renaming the
SSID removes the friction permanently — check what smart-home devices are joined to that network first,
they will all need rejoining.

**The WiFi password is the same for every guest**, so hiding it in `PAST` mode does not accomplish much
— anyone who has stayed already wrote it down. Encoding it in `q` does keep it out of a public GitHub
repo, which is worth doing and is what this build does. But if you want the WiFi to actually expire with
the stay, that is a guest-network-with-rotating-password problem on the router, not a website problem.
You already run Home Assistant.

---

## Phase 2 — Cloudflare Worker

Not built. Once the site is live, move the decode server-side:

- The site stays static on GitHub Pages.
- A Worker at `guide.colliercanyon.com/api/reveal` holds an HMAC secret and returns `{doorCode, wifi}`
  only for a token that verifies.
- The token becomes `payload.hmac` instead of a scrambled digit blob.

This makes tampering actually fail rather than merely being inconvenient, and closes both of the
caveats listed under the token section above.

## Host Tools integration

Currently manual: run the CLI per booking and paste the URL into the reservation. Fine at one unit.

The better answer is a computed `{{guidebook_url}}` variable inside Host Tools — a scheduled message can
interpolate a door code and dates but cannot compute a scrambled token, and that variable would be
genuinely useful to other hosts, not just here.
