import { describe, expect, it } from 'vitest';
import { riddenWorkouts, type Ride, type Sample } from '../src/lib/ride';

const samples = (seconds: number): Sample[] =>
  Array.from({ length: seconds }, (_, i) => ({
    time: '', elapsed: i + 1, position: i + 1, segment: 0, target: 100, power: 100, cadence: 80, speed: 8, distance: 8 * (i + 1),
  }));

const ride = (workoutId: string, startedAt: string, seconds: number, simulated = false): Ride => ({
  id: crypto.randomUUID(),
  workout: { id: workoutId, name: workoutId, segments: [], updatedAt: '' },
  startedAt,
  simulated,
  completed: true,
  samples: samples(seconds),
});

describe('riddenWorkouts', () => {
  it('counts trainer rides per workout and keeps the latest start', () => {
    const ridden = riddenWorkouts([
      ride('a', '2026-12-10T08:00:00.000Z', 600),
      ride('a', '2026-12-18T08:00:00.000Z', 600),
      ride('a', '2026-12-12T08:00:00.000Z', 600),
      ride('b', '2026-12-11T08:00:00.000Z', 60),
    ]);
    expect(ridden.get('a')).toEqual({ count: 3, last: '2026-12-18T08:00:00.000Z' });
    expect(ridden.get('b')).toEqual({ count: 1, last: '2026-12-11T08:00:00.000Z' });
  });

  it('ignores simulator rides and false starts', () => {
    const ridden = riddenWorkouts([
      ride('a', '2026-12-10T08:00:00.000Z', 600, true),
      ride('b', '2026-12-10T08:00:00.000Z', 59),
      ride('c', '2026-12-10T08:00:00.000Z', 0),
    ]);
    expect(ridden.size).toBe(0);
  });
});
