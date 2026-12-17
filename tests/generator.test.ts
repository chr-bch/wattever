import { describe, expect, it } from 'vitest';
import { DURATIONS, generateWorkout, kindsFor, weightedPower, trainingLoad, loadOptions } from '../src/lib/generator';
import { parseWorkout, totalSeconds, type Segment } from '../src/lib/workout';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
const steady = (watts: number, seconds: number): Segment => ({ id: `${watts}-${seconds}`, type: 'steady', watts, seconds });

describe('Training load', () => {
  it('is 100 for one hour at FTP', () => {
    expect(trainingLoad([steady(260, 3600)], 260)).toBeCloseTo(100);
    expect(trainingLoad([steady(130, 3600)], 260)).toBeCloseTo(25);
    expect(trainingLoad([], 260)).toBe(0);
  });
  it('weights intervals more heavily than the average', () => {
    expect(weightedPower([steady(100, 600), steady(300, 600)])).toBeGreaterThan(240);
  });
});

describe('Generator', () => {
  it('offers common training load values for 45 minutes', () => {
    expect(loadOptions(45)).toEqual([30, 35, 40, 45, 50, 55]);
  });

  for (const ftp of [120, 260, 400]) {
    it(`hits duration and training load for every offered choice (FTP ${ftp})`, () => {
      const missing: string[] = [];
      for (const minutes of DURATIONS) {
        for (const load of loadOptions(minutes)) {
          for (const kind of kindsFor(minutes, load)) {
            for (let seed = 1; seed <= 4; seed++) {
              const w = generateWorkout({ ftp, minutes, load, kind }, seeded(seed * 7919));
              if (!w) {
                missing.push(`${minutes} min, load ${load}, ${kind}`);
                break;
              }
              const segs = w.segments;
              expect(totalSeconds(segs)).toBe(minutes * 60);
              expect(Math.abs(trainingLoad(segs, ftp) - load)).toBeLessThanOrEqual(1);
              const first = segs[0]!;
              const last = segs.at(-1)!;
              expect(first.type === 'ramp' && first.to > first.from && first.seconds >= 240).toBe(true);
              expect(last.type === 'ramp' && last.to < last.from && last.seconds >= 240).toBe(true);
              expect(segs.every((s) => s.seconds >= 30)).toBe(true);
              expect(() => parseWorkout(w)).not.toThrow();
            }
          }
        }
      }
      expect(missing).toEqual([]);
    });
  }

  it('provides variety', () => {
    const random = seeded(42);
    const names = Array.from({ length: 20 }, () => generateWorkout({ ftp: 260, minutes: 45, load: 50 }, random)!.name);
    expect(new Set(names).size).toBeGreaterThan(6);
  });
});
