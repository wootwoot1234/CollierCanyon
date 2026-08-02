/** Section jump targets, in page order. Single source for the header nav. */
export interface NavItem {
  id: string;
  label: string;
  /** Shorter label for the sticky header, where space is tight. */
  short?: string;
}

export const NAV: NavItem[] = [
  { id: 'getting-in', label: 'Getting in' },
  { id: 'manual', label: 'House manual', short: 'Manual' },
  { id: 'eat', label: 'Eat and drink', short: 'Eat' },
  { id: 'map', label: 'Map' },
  { id: 'beaches', label: 'Beaches' },
  { id: 'things-to-do', label: 'Things to do', short: 'Do' },
  { id: 'outdoors', label: 'Outdoors' },
  { id: 'with-kids', label: 'With kids', short: 'Kids' },
  { id: 'day-trips', label: 'Day trips' },
  { id: 'getting-around', label: 'Getting around', short: 'Around' },
  { id: 'weather', label: 'Weather' },
];
