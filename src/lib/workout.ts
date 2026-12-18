export type Segment = (
  | { id: string; type: 'steady'; watts: number; seconds: number }
  | { id: string; type: 'ramp'; from: number; to: number; seconds: number }
) & {
  /** Target cadence in rpm, 40 to 120. Optional, missing means no target. */
  cadence?: number;
};

/** Unit of the power values in the segments */
export type Unit = 'watts' | 'ftp';

export interface Workout {
  id: string;
  name: string;
  /** 'ftp': values are percent of FTP and follow FTP changes. Missing in older data, which means watts. */
  unit?: Unit;
  segments: Segment[];
  updatedAt: string;
}

export const MAX_WATTS = 1000;
export const MAX_PERCENT = 400;
export const MIN_CADENCE = 40;
export const MAX_CADENCE = 120;
export const maxValue = (unit: Unit) => (unit === 'ftp' ? MAX_PERCENT : MAX_WATTS);

/** Converts power values between watts and percent of FTP, rounded to whole numbers. */
export function convertSegments(segs: Segment[], from: Unit, to: Unit, ftp: number): Segment[] {
  if (from === to) return segs;
  const value = (v: number) => {
    const converted = Math.round(to === 'ftp' ? (v / ftp) * 100 : (v * ftp) / 100);
    return Math.min(maxValue(to), converted);
  };
  return segs.map((s) =>
    s.type === 'steady' ? { ...s, watts: value(s.watts) } : { ...s, from: value(s.from), to: value(s.to) },
  );
}

/** The workout with all values in watts, as it is ridden with this FTP. */
export function inWatts(w: Workout, ftp: number): Workout {
  if (w.unit !== 'ftp') return w;
  return { ...w, unit: 'watts', segments: convertSegments(w.segments, 'ftp', 'watts', ftp) };
}
export const MAX_SECONDS = 6 * 3600;

export const newId = () => crypto.randomUUID();
export const startWatts = (s: Segment) => (s.type === 'steady' ? s.watts : s.from);
export const endWatts = (s: Segment) => (s.type === 'steady' ? s.watts : s.to);
export const totalSeconds = (segs: Segment[]) => segs.reduce((n, s) => n + s.seconds, 0);

export function averageWatts(segs: Segment[]): number {
  const total = totalSeconds(segs);
  if (!total) return 0;
  return segs.reduce((n, s) => n + ((startWatts(s) + endWatts(s)) / 2) * s.seconds, 0) / total;
}

export interface Position {
  index: number;
  segment: Segment;
  /** Start of the segment within the workout, in seconds */
  start: number;
  /** Time left in the segment, in seconds */
  remaining: number;
  /** Target power, unrounded */
  watts: number;
}

/** Segment and target power at time t. Null at or after the end. */
export function positionAt(segs: Segment[], t: number): Position | null {
  let start = 0;
  for (const [index, segment] of segs.entries()) {
    const end = start + segment.seconds;
    if (t < end) {
      const f = (t - start) / segment.seconds;
      const watts = startWatts(segment) + (endWatts(segment) - startWatts(segment)) * f;
      return { index, segment, start, remaining: end - t, watts };
    }
    start = end;
  }
  return null;
}

const clampInt = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === 'number' ? Math.round(v) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** Validates external JSON and assigns new IDs. Throws on invalid data. */
export function parseWorkout(data: unknown): Workout {
  const d = data as Partial<Workout> | null;
  if (!d || typeof d.name !== 'string' || !Array.isArray(d.segments)) {
    throw new Error('This is not a Wattever workout file.');
  }
  if (d.unit !== undefined && d.unit !== 'watts' && d.unit !== 'ftp') throw new Error('Unknown power unit.');
  const unit: Unit = d.unit ?? 'watts';
  const max = maxValue(unit);
  const segments = d.segments.map((raw: unknown, i): Segment => {
    const s = (raw ?? {}) as Record<string, unknown>;
    const seconds = clampInt(s.seconds, 1, MAX_SECONDS);
    // Out of range is clamped, so older files and backups stay readable; only non-numbers are invalid
    const cadence = s.cadence === undefined ? undefined : clampInt(s.cadence, 0, Infinity);
    const extra = cadence ? { cadence: Math.min(MAX_CADENCE, Math.max(MIN_CADENCE, cadence)) } : {};
    if (seconds !== null && cadence !== null && s.type === 'steady') {
      const watts = clampInt(s.watts, 0, max);
      if (watts !== null) return { id: newId(), type: 'steady', watts, seconds, ...extra };
    }
    if (seconds !== null && cadence !== null && s.type === 'ramp') {
      const from = clampInt(s.from, 0, max);
      const to = clampInt(s.to, 0, max);
      if (from !== null && to !== null) return { id: newId(), type: 'ramp', from, to, seconds, ...extra };
    }
    throw new Error(`Segment ${i + 1} is invalid.`);
  });
  const name = d.name.slice(0, 100);
  const updatedAt = new Date().toISOString();
  return { id: newId(), name, ...(unit === 'ftp' ? { unit } : {}), segments, updatedAt };
}

export function exampleWorkout(): Workout {
  const segments: Segment[] = [{ id: newId(), type: 'ramp', from: 80, to: 150, seconds: 600 }];
  for (let i = 0; i < 4; i++) {
    segments.push({ id: newId(), type: 'steady', watts: 180, seconds: 300 });
    segments.push({ id: newId(), type: 'steady', watts: 110, seconds: 120 });
  }
  segments.push({ id: newId(), type: 'ramp', from: 120, to: 70, seconds: 300 });
  return { id: newId(), name: 'Example 4 × 5 min', segments, updatedAt: new Date().toISOString() };
}
