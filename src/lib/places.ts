import data from '../data/places.json';

export type Category = 'home' | 'food' | 'supply' | 'beach' | 'outdoor' | 'attraction' | 'kids';

export interface Place {
  id: string;
  name: string;
  category: Category;
  section: string;
  address: string;
  lat: number | null;
  lng: number | null;
  source: 'spec' | 'geocoded' | 'estimated' | 'pending';
  walkable: boolean;
  driveMinutes: number | null;
  note: string;
  url: string | null;
}

export interface Home {
  id: string;
  name: string;
  category: 'home';
  address: string;
  lat: number | null;
  lng: number | null;
  source: string;
  note: string;
}

/** Order here is the order the filter chips render in. */
export const CATEGORIES: { id: Category; label: string; token: string }[] = [
  { id: 'home', label: 'The apartment', token: '--pin-home' },
  { id: 'food', label: 'Eat and drink', token: '--pin-food' },
  { id: 'supply', label: 'Coffee and groceries', token: '--pin-supply' },
  { id: 'beach', label: 'Beaches', token: '--pin-beach' },
  { id: 'outdoor', label: 'Parks and trails', token: '--pin-outdoor' },
  { id: 'attraction', label: 'Attractions', token: '--pin-attraction' },
  { id: 'kids', label: 'With kids', token: '--pin-kids' },
];

export const home = data.home as Home;
export const places = data.places as Place[];

/** Places that can actually be drawn. */
export const mappedPlaces = places.filter(
  (p): p is Place & { lat: number; lng: number } => p.lat !== null && p.lng !== null,
);

export function placesInSection(section: string): Place[] {
  return places.filter((p) => p.section === section);
}

export function isMapped(place: Place): boolean {
  return place.lat !== null && place.lng !== null;
}

/**
 * Directions are built from the address string rather than from lat/lng on
 * purpose: some coordinates are eyeballed rather than surveyed, and a pin that
 * is 100m out should never send anyone to the wrong door.
 */
export function directionsUrl(address: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

/** `Walkable` or `12 min drive`, whichever applies. */
export function distanceLabel(place: Place): string | null {
  if (place.walkable) return 'Walkable';
  if (place.driveMinutes !== null) return `${place.driveMinutes} min drive`;
  return null;
}

/** Categories that actually have a pin on the map right now. */
export function activeCategories(): typeof CATEGORIES {
  const present = new Set(mappedPlaces.map((p) => p.category));
  if (home.lat !== null && home.lng !== null) present.add('home');
  return CATEGORIES.filter((c) => present.has(c.id));
}
