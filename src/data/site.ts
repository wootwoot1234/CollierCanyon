/**
 * Everything about this specific rental that isn't prose.
 *
 * Fields set to `null` (or an empty array) are the open items from section 11
 * of the build spec. They are not placeholders to be invented — several are
 * legally required or are the host's own recommendations. Anything unset
 * renders as a short, honest note rather than as empty space or fake content.
 */

export interface Appliance {
  id: string;
  name: string;
  /** null until written. */
  body: string[] | null;
}

export const site = {
  name: 'Collier Canyon',
  tagline: '2 bedrooms on the edge of a canyon in Normal Heights.',

  /**
   * Page title and link preview. Nothing here is reservation-specific: a
   * preview scraper never runs the decoder, so a shared link shows the house
   * rather than anybody's door code.
   */
  shareTitle: 'Collier Canyon guest guide',
  shareDescription:
    'Everything you need for your stay at 2526 Collier Ave in Normal Heights, San Diego. ' +
    'Getting in, the house manual, and the places we actually go.',
  shareImage: '/og.png',
  neighborhood: 'Normal Heights',
  address: {
    street: '2526 Collier Ave',
    cityStateZip: 'San Diego, CA 92116',
    full: '2526 Collier Ave, San Diego, CA 92116',
  },

  /** The SSID as it appears in a WiFi picker today. See §4.4 — it does not
   *  match the name of the house, which is why the copy calls it out. */
  wifiSsid: 'Canyon View',

  checkoutHour: 11,
  checkInHour: 16,

  /* ---- open items, spec §11 ---------------------------------------- */

  /** TODO: phone number and preferred messaging channel. */
  phone: null as string | null,
  messagingChannel: null as string | null,

  /** TODO: confirm the quiet hours you want stated. */
  quietHours: null as string | null,

  /** TODO: look up in the City of San Diego account. San Diego requires the
   *  STRO licence number be displayed. */
  stroLicense: null as string | null,

  /** TODO: direct booking URL, and which review platform to point guests at. */
  directBookingUrl: null as string | null,
  reviewUrl: null as string | null,
  reviewPlatform: null as string | null,

  /** TODO: what you want guests to do before they leave. */
  checkoutInstructions: [] as string[],

  /** TODO: breaker panel, water shutoff, fire extinguisher, first aid. */
  emergency: [
    { id: 'breaker', label: 'Breaker panel', location: null as string | null },
    { id: 'water', label: 'Water shutoff', location: null as string | null },
    { id: 'extinguisher', label: 'Fire extinguisher', location: null as string | null },
    { id: 'first-aid', label: 'First aid kit', location: null as string | null },
  ],

  /** TODO: fill each body in. The accordion shell is already the final layout,
   *  so adding copy will not move anything on the page. */
  appliances: [
    { id: 'washer-dryer', name: 'Washer and dryer', body: null },
    { id: 'dishwasher', name: 'Dishwasher', body: null },
    { id: 'coffee', name: 'Coffee maker', body: null },
    { id: 'tv', name: 'TV and streaming', body: null },
  ] as Appliance[],
} as const;

/** Shown wherever a TODO from §11 has not been filled in yet. */
export const PENDING_NOTE = "We're still writing this one up. Message us and we'll walk you through it.";
