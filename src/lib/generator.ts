import { endWatts, newId, startWatts, totalSeconds, type Segment, type Workout } from './workout';

/** Weighted power: fourth-power mean of the rolling 30-second average. */
export function weightedPower(segs: Segment[]): number {
  const total = totalSeconds(segs);
  if (!total) return 0;
  // Segment by segment instead of positionAt() per second: the generator calls this thousands of times.
  const watts: number[] = [];
  for (const s of segs) {
    const from = startWatts(s);
    const change = endWatts(s) - from;
    for (let t = 0; t < s.seconds; t++) watts.push(from + change * (t / s.seconds));
  }
  const window = Math.min(30, total);
  let sum = 0;
  let fourth = 0;
  for (let t = 0; t < total; t++) {
    sum += watts[t]! - (t >= window ? watts[t - window]! : 0);
    if (t >= window - 1) fourth += (sum / window) ** 4;
  }
  return (fourth / (total - window + 1)) ** 0.25;
}

/** Training load: 100 equals one hour at FTP. */
export function trainingLoad(segs: Segment[], ftp: number): number {
  return (totalSeconds(segs) / 36) * (weightedPower(segs) / ftp) ** 2;
}

type Range = readonly [number, number];
export type Kind = 'endurance' | 'tempo' | 'sweetspot' | 'threshold' | 'overunder' | 'vo2max' | 'short';

interface Recipe {
  label: string;
  /** Intensity range (weighted power as a fraction of FTP) this kind is suited for */
  intensity: Range;
  /** One interval as a sequence of [seconds, range as fractions of FTP] */
  interval: (pick: Pick) => [number, Range][];
  rest: Range;
  restSeconds: readonly number[];
  reps: Range;
  /** Upper limit for hard time in the whole workout, in seconds */
  maxWork: number;
  /** Short bursts after the warm-up */
  primer: boolean;
}
type Pick = <T>(options: readonly T[]) => T;

const repeat = <T>(n: number, items: T[]): T[] => Array.from({ length: n }, () => items).flat();

const RECIPES: Record<Kind, Recipe> = {
  endurance: {
    label: 'Endurance',
    intensity: [0.6, 0.72],
    interval: (pick) => [[pick([300, 480, 600]), [0.62, 0.76]]],
    rest: [0.56, 0.68],
    restSeconds: [180, 300],
    reps: [2, 8],
    maxWork: 4800,
    primer: false,
  },
  tempo: {
    label: 'Tempo',
    intensity: [0.69, 0.79],
    interval: (pick) => [[pick([480, 600, 720, 900]), [0.77, 0.87]]],
    rest: [0.5, 0.65],
    restSeconds: [120, 180, 240],
    reps: [2, 5],
    maxWork: 3600,
    primer: false,
  },
  sweetspot: {
    label: 'Sweetspot',
    intensity: [0.74, 0.85],
    interval: (pick) => [[pick([360, 480, 600, 720, 900]), [0.88, 0.94]]],
    rest: [0.5, 0.62],
    restSeconds: [120, 180, 240],
    reps: [2, 5],
    maxWork: 3300,
    primer: false,
  },
  threshold: {
    label: 'Threshold',
    intensity: [0.77, 0.87],
    interval: (pick) => [[pick([300, 360, 480, 600]), [0.95, 1.02]]],
    rest: [0.48, 0.58],
    restSeconds: [120, 180, 240],
    reps: [2, 5],
    maxWork: 2400,
    primer: true,
  },
  overunder: {
    label: 'Over-Under',
    intensity: [0.77, 0.85],
    interval: (pick) => repeat(pick([2, 3, 4]), [[120, [0.88, 0.94]], [60, [1.03, 1.08]]] as [number, Range][]),
    rest: [0.48, 0.58],
    restSeconds: [180, 240],
    reps: [2, 4],
    maxWork: 2400,
    primer: true,
  },
  vo2max: {
    label: 'VO2max',
    intensity: [0.77, 0.87],
    interval: (pick) => [[pick([120, 150, 180, 240]), [1.08, 1.18]]],
    rest: [0.45, 0.55],
    restSeconds: [150, 180, 240],
    reps: [3, 7],
    maxWork: 1200,
    primer: true,
  },
  short: {
    label: 'Short intervals 30/30',
    intensity: [0.74, 0.81],
    interval: (pick) => repeat(pick([6, 8, 10]), [[30, [1.15, 1.25]], [30, [0.48, 0.55]]] as [number, Range][]),
    rest: [0.48, 0.58],
    restSeconds: [180, 240],
    reps: [1, 3],
    maxWork: 1800,
    primer: true,
  },
};

export const KINDS = (Object.keys(RECIPES) as Kind[]).map((id) => ({ id, label: RECIPES[id].label }));
export const DURATIONS = [30, 45, 60, 75, 90];

const intensityOf = (minutes: number, load: number) => Math.sqrt((load * 0.6) / minutes);

/** Kinds that can sensibly reach this training load in this time */
export const kindsFor = (minutes: number, load: number): Kind[] =>
  KINDS.map((k) => k.id).filter((id) => {
    const [min, max] = RECIPES[id].intensity;
    const value = intensityOf(minutes, load);
    return value >= min && value <= max;
  });

/** Selectable training load values in steps of five, from easy to hard */
export const loadOptions = (minutes: number): number[] =>
  Array.from({ length: 40 }, (_, i) => (i + 1) * 5).filter((load) => kindsFor(minutes, load).length > 0);

/** Part with power as a range. The target load later decides where in the range to ride. */
interface Part {
  seconds: number;
  from: Range;
  to: Range;
}
const steady = (seconds: number, watts: Range): Part => ({ seconds, from: watts, to: watts });

function blueprint(kind: Kind, seconds: number, random: () => number): { parts: Part[]; detail: string } | null {
  const pick: Pick = (options) => options[Math.floor(random() * options.length)]!;
  const recipe = RECIPES[kind];
  const minute = (share: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round((seconds * share) / 60))) * 60;
  const warmup = minute(0.15 + random() * 0.07, 5, 15);
  let cooldown = minute(0.1 + random() * 0.05, 4, 10);

  const primer: Part[] =
    recipe.primer && seconds >= 2700
      ? repeat(pick([2, 3]), [steady(30, [0.95, 1.05]), steady(60, [0.5, 0.58])])
      : [];
  const interval = recipe.interval(pick).map(([s, range]) => steady(s, range));
  const length = interval.reduce((n, p) => n + p.seconds, 0);
  const rest = pick(recipe.restSeconds);
  const primerSeconds = primer.reduce((n, p) => n + p.seconds, 0);
  const space = seconds - warmup - cooldown - primerSeconds;

  const most = Math.min(recipe.reps[1], Math.floor(recipe.maxWork / length), Math.floor((space + rest) / (length + rest)));
  if (most < recipe.reps[0]) return null;
  const reps = recipe.reps[0] + Math.floor(random() * (most - recipe.reps[0] + 1));
  const main = repeat(reps, [...interval, steady(rest, recipe.rest)]).slice(0, -1);

  // Remaining time: easy riding before or after the main set, otherwise a longer cool-down
  let left = space - reps * length - (reps - 1) * rest;
  const easy: Range = [0.55, 0.73];
  const before = left >= 360 ? Math.round((left * pick([0, 0.4, 0.6])) / 60) * 60 : 0;
  left -= before;
  if (left < 180) {
    cooldown += left;
    left = 0;
  }
  if (cooldown > 720) return null;

  const parts: Part[] = [{ seconds: warmup, from: [0.42, 0.5], to: [0.68, 0.76] }, ...primer];
  if (before) parts.push(steady(before, easy));
  else if (!primer.length && kind !== 'endurance') {
    // Ease off briefly before it gets serious
    parts[0]!.seconds -= 60;
    parts.push(steady(60, recipe.rest));
  }
  parts.push(...main);
  if (left) parts.push(steady(left, easy));
  parts.push({ seconds: cooldown, from: [0.56, 0.62], to: [0.38, 0.44] });
  const each = kind === 'short' ? `${length / 60} × 30/30 s` : `${(length / 60).toLocaleString('en-GB')} min`;
  return { parts, detail: `${reps} × ${each}` };
}

/**
 * Builds a random workout with exactly this duration, at most 1 point of training load off target.
 * Null if the requirements do not fit together.
 */
export function generateWorkout(
  options: { ftp: number; minutes: number; load: number; kind?: Kind | undefined },
  random: () => number = Math.random,
): Workout | null {
  const { ftp, minutes, load } = options;
  const open = options.kind ? [options.kind] : kindsFor(minutes, load);
  while (open.length) {
    const [kind] = open.splice(Math.floor(random() * open.length), 1) as [Kind];
    for (let attempt = 0; attempt < 150; attempt++) {
      const plan = blueprint(kind, minutes * 60, random);
      if (!plan) continue;
      const build = (level: number) =>
        plan.parts.map(({ seconds, from, to }): Segment => {
          const watts = ([min, max]: Range) => Math.round(((min + (max - min) * level) * ftp) / 5) * 5;
          return from === to
            ? { id: newId(), type: 'steady', watts: watts(from), seconds }
            : { id: newId(), type: 'ramp', from: watts(from), to: watts(to), seconds };
        });
      if (trainingLoad(build(0), ftp) > load + 1 || trainingLoad(build(1), ftp) < load - 1) continue;
      let low = 0;
      let high = 1;
      for (let i = 0; i < 8; i++) {
        const middle = (low + high) / 2;
        if (trainingLoad(build(middle), ftp) < load) low = middle;
        else high = middle;
      }
      const segments = [build(low), build(high)].find((s) => Math.abs(trainingLoad(s, ftp) - load) <= 1);
      if (!segments) continue;
      const name = `${RECIPES[kind].label} ${plan.detail}`;
      return { id: newId(), name, segments, updatedAt: new Date().toISOString() };
    }
  }
  return null;
}
