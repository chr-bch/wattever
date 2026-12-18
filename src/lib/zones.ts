/** Seven power zones as percent of FTP; each zone includes its upper limit. */
export const ZONES = [
  { name: 'Z1', label: 'Active Recovery', upTo: 55, color: 'var(--z1)' },
  { name: 'Z2', label: 'Endurance', upTo: 75, color: 'var(--z2)' },
  { name: 'Z3', label: 'Tempo', upTo: 90, color: 'var(--z3)' },
  { name: 'Z4', label: 'Lactate Threshold', upTo: 105, color: 'var(--z4)' },
  { name: 'Z5', label: 'VO2 Max', upTo: 120, color: 'var(--z5)' },
  { name: 'Z6', label: 'Anaerobic Capacity', upTo: 150, color: 'var(--z6)' },
  { name: 'Z7', label: 'Neuromuscular Power', upTo: Infinity, color: 'var(--z7)' },
] as const;

export type Zone = (typeof ZONES)[number];

export function zoneOf(watts: number, ftp: number): Zone {
  const percent = (watts / ftp) * 100;
  return ZONES.find((z) => percent <= z.upTo + 1e-9)!;
}

/**
 * Color stops along a ramp from `from` to `to` watts, offsets 0 to 1.
 * Zones change with a hard edge where the ramp crosses a limit.
 */
export function rampStops(from: number, to: number, ftp: number): { offset: number; color: string }[] {
  const start = zoneOf(from, ftp);
  const end = zoneOf(to, ftp);
  const stops: { offset: number; color: string }[] = [{ offset: 0, color: start.color }];
  if (start === end) return [...stops, { offset: 1, color: start.color }];
  const up = to > from;
  const range = ZONES.slice(Math.min(ZONES.indexOf(start), ZONES.indexOf(end)), Math.max(ZONES.indexOf(start), ZONES.indexOf(end)));
  const limits = range.map((z, i) => ({ watts: (z.upTo * ftp) / 100, below: z, above: range[i + 1] ?? end }));
  if (!up) limits.reverse();
  let color: string = start.color;
  for (const { watts, below, above } of limits) {
    const offset = (watts - from) / (to - from);
    const next: string = up ? above.color : below.color;
    stops.push({ offset, color }, { offset, color: next });
    color = next;
  }
  return [...stops, { offset: 1, color: end.color }];
}
