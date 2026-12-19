/** Maps pages to addresses, so the address bar always shows where you are and links can be shared or bookmarked. */

export const SETTINGS_TABS = ['rider', 'backup', 'folders', 'logs'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export type Route =
  | { name: 'workouts' | 'rides' | 'trainer' }
  | { name: 'ride' }
  | { name: 'settings'; tab: SettingsTab }
  | { name: 'edit' | 'summary'; id: string };

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Unknown addresses lead to the workout list. */
export function parsePath(path: string): Route {
  let parts: string[];
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: 'workouts' }; // Broken escape like %E0
  }
  const [first = '', second, ...rest] = parts;
  if (rest.length) return { name: 'workouts' };
  if (first === 'workouts' && second && ID.test(second)) return { name: 'edit', id: second };
  if (first === 'rides' && second && ID.test(second)) return { name: 'summary', id: second };
  if (first === 'settings') {
    return { name: 'settings', tab: SETTINGS_TABS.find((t) => t === second) ?? 'rider' };
  }
  if (second === undefined && (first === 'rides' || first === 'trainer')) return { name: first };
  if (second === undefined && first === 'ride') return { name: 'ride' };
  return { name: 'workouts' };
}

export function toPath(route: Route): string {
  switch (route.name) {
    case 'edit':
      return `/workouts/${route.id}`;
    case 'summary':
      return `/rides/${route.id}`;
    case 'settings':
      return `/settings/${route.tab}`;
    default:
      return `/${route.name}`;
  }
}

const TITLES: Record<Route['name'], string> = {
  workouts: 'Workouts',
  edit: 'Edit workout',
  rides: 'Rides',
  summary: 'Ride',
  trainer: 'Trainer',
  ride: 'Riding',
  settings: 'Settings',
};

/** Page title, also shown in the browser history. */
export function title(route: Route, name?: string): string {
  const tab = route.name === 'settings' ? ` · ${route.tab[0]!.toUpperCase()}${route.tab.slice(1)}` : '';
  const page = name ?? `${TITLES[route.name]}${tab}`;
  return `${page} – Wattever`;
}
