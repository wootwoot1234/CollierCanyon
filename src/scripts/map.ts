/**
 * Leaflet + OpenStreetMap raster tiles. No API key, no billing, no account.
 *
 * Leaflet itself is a dynamic import so it lands in its own chunk: a guest who
 * opens the page to read the door code and closes it again downloads neither
 * the library nor a single tile. The stylesheet stays static — it is small,
 * and having it present up front means the map does not flash unstyled when it
 * finally builds.
 */
import type * as LeafletNS from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  directionsUrl,
  distanceLabel,
  home,
  mappedPlaces,
  type Category,
  type Place,
} from '../lib/places';

const container = document.querySelector<HTMLElement>('[data-map]');

interface Pin {
  place: Place;
  marker: LeafletNS.Marker;
  category: Category;
}

let L: typeof LeafletNS | null = null;
let map: LeafletNS.Map | null = null;
let pins: Pin[] = [];
let building: Promise<void> | null = null;
const disabled = new Set<Category>();

function pinIcon(lib: typeof LeafletNS, category: Category, isHome: boolean): LeafletNS.DivIcon {
  const html = isHome
    ? `<span class="pin pin--home" style="background: var(--pin-home)">
         <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
           <path d="M2.6 7.2 8 2.8l5.4 4.4V13a.8.8 0 0 1-.8.8H3.4a.8.8 0 0 1-.8-.8z"/>
         </svg>
       </span>`
    : `<span class="pin" style="--pin: var(--pin-${category})"></span>`;

  const size = isHome ? 24 : 18;
  return lib.divIcon({
    className: '',
    html,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 2],
  });
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

function popupHtml(place: Place, isHome: boolean): string {
  const badge = isHome ? null : distanceLabel(place);
  const links = [
    `<a href="${esc(directionsUrl(place.address))}" target="_blank" rel="noopener noreferrer">Directions</a>`,
  ];
  // Every pin links back to its card, and every card links to its pin.
  if (!isHome) {
    links.push(`<a href="#place-${esc(place.id)}" data-popup-card="${esc(place.id)}">Details</a>`);
  }

  return [
    `<div class="popup__name">${esc(place.name)}</div>`,
    `<div class="popup__address">${esc(place.address)}</div>`,
    badge ? `<span class="badge">${esc(badge)}</span>` : '',
    `<div class="popup__links">${links.join('')}</div>`,
  ].join('');
}

/** The home entry, shaped like a Place so it can share the pin code path. */
function homeAsPlace(): Place | null {
  if (home.lat === null || home.lng === null) return null;
  return {
    id: home.id,
    name: home.name,
    category: 'home',
    section: 'getting-in',
    address: home.address,
    lat: home.lat,
    lng: home.lng,
    source: 'geocoded',
    walkable: true,
    driveMinutes: null,
    note: home.note,
    url: null,
  };
}

function build(lib: typeof LeafletNS, el: HTMLElement): void {
  const entries: { place: Place; isHome: boolean }[] = [];
  const homePlace = homeAsPlace();
  if (homePlace) entries.push({ place: homePlace, isHome: true });
  for (const place of mappedPlaces) entries.push({ place, isHome: false });

  if (entries.length === 0) return;

  el.textContent = '';
  map = lib.map(el, {
    scrollWheelZoom: false, // never hijack a scroll down a long page
    zoomControl: true,
    attributionControl: true,
  });

  // Non-sharded host: OSM's current guidance is to skip {s} subdomains, since
  // HTTP/2 makes the sharding pointless and they would rather serve one origin.
  lib
    .tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    })
    .addTo(map);

  pins = entries.map(({ place, isHome }) => {
    const marker = lib
      .marker([place.lat as number, place.lng as number], {
        icon: pinIcon(lib, place.category, isHome),
        title: place.name,
        riseOnHover: true,
      })
      .bindPopup(popupHtml(place, isHome), { closeButton: true, maxWidth: 280 })
      .addTo(map as LeafletNS.Map);

    marker.getElement()?.setAttribute('aria-label', place.name);
    return { place, marker, category: place.category };
  });

  // No invented centre: the opening view is derived from the pins themselves,
  // which is also why a missing home coordinate does not break anything.
  map.fitBounds(
    lib.latLngBounds(pins.map((p) => [p.place.lat as number, p.place.lng as number])),
    { padding: [40, 40], maxZoom: 14 },
  );

  // Wheel zoom only after a deliberate click on the map.
  map.once('click', () => map?.scrollWheelZoom.enable());

  map.on('popupopen', (e) => {
    const popup = e.popup.getElement() as HTMLElement | undefined;
    const link = popup?.querySelector<HTMLAnchorElement>('[data-popup-card]');
    link?.addEventListener('click', (ev) => {
      ev.preventDefault();
      document.getElementById(`place-${link.dataset.popupCard}`)?.scrollIntoView({ block: 'center' });
    });
  });
}

async function ensureMap(): Promise<void> {
  if (map || !container) return;
  if (building) return building;

  building = (async () => {
    const mod = await import('leaflet');
    L = (mod as unknown as { default?: typeof LeafletNS }).default ?? mod;
    build(L, container);
    applyFilters();
  })();

  return building;
}

function applyFilters(): void {
  if (!map) return;
  for (const pin of pins) {
    const on = !disabled.has(pin.category);
    if (on && !map.hasLayer(pin.marker)) pin.marker.addTo(map);
    if (!on && map.hasLayer(pin.marker)) map.removeLayer(pin.marker);
  }
}

if (container) {
  // Start loading a little before the map scrolls into view.
  const io = new IntersectionObserver(
    (records) => {
      if (records.some((r) => r.isIntersecting)) {
        io.disconnect();
        void ensureMap();
      }
    },
    { rootMargin: '300px 0px' },
  );
  io.observe(container);

  document.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      const category = chip.dataset.chip as Category;
      const nowOn = chip.getAttribute('aria-pressed') !== 'true';
      chip.setAttribute('aria-pressed', String(nowOn));
      if (nowOn) disabled.delete(category);
      else disabled.add(category);
      await ensureMap();
      applyFilters();
    });
  });

  // "On the map" on a recommendation card.
  document.querySelectorAll<HTMLButtonElement>('[data-show-on-map]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = button.dataset.showOnMap;
      await ensureMap();

      const pin = pins.find((p) => p.place.id === id);
      if (!pin || !map) return;

      // A filtered-out pin has to come back before it can be shown.
      if (disabled.has(pin.category)) {
        disabled.delete(pin.category);
        document.querySelector(`[data-chip="${pin.category}"]`)?.setAttribute('aria-pressed', 'true');
        applyFilters();
      }

      document.getElementById('map')?.scrollIntoView({ block: 'start' });
      map.setView(pin.marker.getLatLng(), Math.max(map.getZoom(), 14), { animate: true });
      pin.marker.openPopup();
    });
  });
}

export {};
