import { describe, expect, it } from 'vitest';
import { cadenceHint } from '../src/lib/cadence';
import { convertSegments, inWatts, parseWorkout, type Workout } from '../src/lib/workout';

describe('Target cadence', () => {
  it('tells whether to pedal faster or slower, with 5 rpm tolerance', () => {
    expect([70, 84, 85, 90, 95, 96, 110].map((rpm) => cadenceHint(90, rpm))).toEqual([
      'faster',
      'faster',
      'ok',
      'ok',
      'ok',
      'slower',
      'slower',
    ]);
  });
  it('gives no hint without a target or a reading', () => {
    expect(cadenceHint(undefined, 90)).toBeNull();
    expect(cadenceHint(90, null)).toBeNull();
    expect(cadenceHint(90, 0)).toBeNull();
  });
  it('is optional in workout files and survives conversions', () => {
    const data = {
      name: 'Cadence',
      unit: 'ftp',
      segments: [
        { type: 'steady', watts: 90, seconds: 60, cadence: 95 },
        { type: 'ramp', from: 50, to: 70, seconds: 60 },
      ],
    };
    const w: Workout = parseWorkout(data);
    expect(w.segments.map((s) => s.cadence)).toEqual([95, undefined]);
    expect('cadence' in w.segments[1]!).toBe(false);
    expect(inWatts(w, 200).segments[0]).toMatchObject({ watts: 180, cadence: 95 });
    expect(convertSegments(w.segments, 'ftp', 'watts', 200)[0]!.cadence).toBe(95);
    const clamped = (cadence: number) =>
      parseWorkout({ ...data, segments: [{ type: 'steady', watts: 90, seconds: 60, cadence }] }).segments[0]!.cadence;
    expect([10, 40, 120, 500].map(clamped)).toEqual([40, 40, 120, 120]);
    expect(() => parseWorkout({ ...data, segments: [{ type: 'steady', watts: 90, seconds: 60, cadence: 'fast' }] })).toThrow();
  });
});
