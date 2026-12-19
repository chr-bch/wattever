import type { Workout } from './workout';

export interface Sample {
  time: string;
  /** Riding time without pauses, in seconds */
  elapsed: number;
  /** Position in the workout; differs from elapsed after skipped segments */
  position: number;
  segment: number;
  target: number;
  power: number;
  cadence: number | null;
  /** m/s */
  speed: number;
  /** Meters, cumulative */
  distance: number;
}

export interface Ride {
  id: string;
  workout: Workout;
  startedAt: string;
  simulated: boolean;
  /** FTP at the time of the ride. Missing in older rides. */
  ftp?: number;
  /** false while the ride is in progress or if it ended in a crash */
  completed: boolean;
  samples: Sample[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** Checks the fields that display and TCX export rely on. */
export function isRide(data: unknown): data is Ride {
  return (
    isObject(data) &&
    typeof data.id === 'string' &&
    isDate(data.startedAt) &&
    isObject(data.workout) &&
    typeof data.workout.name === 'string' &&
    Array.isArray(data.workout.segments) &&
    Array.isArray(data.samples) &&
    data.samples.every(
      (s) =>
        isObject(s) &&
        isDate(s.time) &&
        (s.cadence === null || Number.isFinite(s.cadence)) &&
        [s.segment, s.power, s.speed, s.distance].every(Number.isFinite),
    )
  );
}

export interface Summary {
  seconds: number;
  distance: number;
  avgPower: number;
  maxPower: number;
  avgCadence: number | null;
}

export function summarize(samples: Sample[], startDistance = 0): Summary {
  const cadences = samples.flatMap((s) => (s.cadence ? [s.cadence] : []));
  const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
  return {
    seconds: samples.length,
    distance: (samples.at(-1)?.distance ?? startDistance) - startDistance,
    avgPower: avg(samples.map((s) => s.power)),
    maxPower: samples.reduce((m, s) => Math.max(m, s.power), 0),
    avgCadence: cadences.length ? avg(cadences) : null,
  };
}

export interface Lap extends Summary {
  segment: number;
  samples: Sample[];
}

/** One lap per ridden segment. */
export function laps(samples: Sample[]): Lap[] {
  const groups: Sample[][] = [];
  for (const s of samples) {
    const last = groups.at(-1);
    if (last && last[0]!.segment === s.segment) last.push(s);
    else groups.push([s]);
  }
  let distance = 0;
  return groups.map((group) => {
    const lap = { segment: group[0]!.segment, samples: group, ...summarize(group, distance) };
    distance = group.at(-1)!.distance;
    return lap;
  });
}

export interface RiddenInfo {
  count: number;
  /** Start of the latest ride, ISO */
  last: string;
}

/** Minimum riding time for a ride to mark its workout as ridden, so a quick false start does not count */
export const RIDDEN_MIN_SECONDS = 60;

/** How often each workout was ridden on the trainer, by workout id. Simulator rides do not count. */
export function riddenWorkouts(rides: Ride[]): Map<string, RiddenInfo> {
  const result = new Map<string, RiddenInfo>();
  for (const ride of rides) {
    if (ride.simulated || (ride.samples.at(-1)?.elapsed ?? 0) < RIDDEN_MIN_SECONDS) continue;
    const info = result.get(ride.workout.id);
    if (!info) result.set(ride.workout.id, { count: 1, last: ride.startedAt });
    else {
      info.count++;
      if (ride.startedAt > info.last) info.last = ride.startedAt;
    }
  }
  return result;
}

export interface RideTotals {
  rides: number;
  seconds: number;
  /** Meters */
  distance: number;
}

/** Totals over all trainer rides. Simulator rides do not count. */
export function rideTotals(rides: Ride[]): RideTotals {
  const totals: RideTotals = { rides: 0, seconds: 0, distance: 0 };
  for (const ride of rides) {
    if (ride.simulated) continue;
    const sum = summarize(ride.samples);
    totals.rides++;
    totals.seconds += sum.seconds;
    totals.distance += sum.distance;
  }
  return totals;
}
