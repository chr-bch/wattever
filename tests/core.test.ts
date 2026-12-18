import { describe, expect, it } from 'vitest';
import { parseDuration } from '../src/lib/format';
import { encodeTargetPower, parseIndoorBikeData } from '../src/lib/ftms';
import { estimateDistance, nextSpeed } from '../src/lib/physics';
import { EASY_WATTS, Player } from '../src/lib/player';
import { laps } from '../src/lib/ride';
import { DEFAULTS } from '../src/lib/settings';
import { toTcx } from '../src/lib/tcx';
import type { Reading, Trainer, TrainerStatus } from '../src/lib/trainer';
import { averageWatts, convertSegments, inWatts, MAX_WATTS, parseWorkout, positionAt, type Segment, type Workout } from '../src/lib/workout';

const segments: Segment[] = [
  { id: 'a', type: 'ramp', from: 100, to: 200, seconds: 60 },
  { id: 'b', type: 'steady', watts: 180, seconds: 30 },
];
const workout: Workout = { id: 'w', name: 'Test <&> "1"', segments, updatedAt: '' };

class FakeTrainer implements Trainer {
  readonly kind = 'ftms';
  readonly name = 'fake';
  status: TrainerStatus = 'connected';
  time = Date.parse('2026-01-01T10:00:00Z');
  targets: number[] = [];
  value: Reading | null = { power: 150, cadence: 90 };
  now = () => this.time;
  reading = () => this.value;
  setTarget = (w: number) => void this.targets.push(w);
  disconnect() {}
}

function setup() {
  const trainer = new FakeTrainer();
  const player = new Player(workout, trainer, DEFAULTS);
  const run = (seconds: number, step = 0.27) => {
    let snap = player.tick();
    for (let t = 0; t < seconds; t += step) {
      trainer.time += step * 1000;
      snap = player.tick();
    }
    return snap;
  };
  return { trainer, player, run };
}

describe('Workout', () => {
  it('calculates ramps and segment boundaries', () => {
    expect(positionAt(segments, 0)!.watts).toBe(100);
    expect(positionAt(segments, 30)!.watts).toBe(150);
    expect(positionAt(segments, 60)).toMatchObject({ index: 1, watts: 180, remaining: 30 });
    expect(positionAt(segments, 90)).toBeNull();
    expect(averageWatts(segments)).toBe(160);
  });
  it('validates imported files', () => {
    expect(parseWorkout(JSON.parse(JSON.stringify(workout))).segments).toHaveLength(2);
    expect(() => parseWorkout({ name: 'x', segments: [{ type: 'steady', watts: -5, seconds: 10 }] })).toThrow();
    expect(() => parseWorkout(null)).toThrow();
  });
  it('parses durations', () => {
    expect(['5:00', '90s', '5', '1,5 min', '1:00:00'].map(parseDuration)).toEqual([300, 90, 300, 90, 3600]);
    expect(['', 'abc', '0', '-5'].map(parseDuration)).toEqual([null, null, null, null]);
  });
});

describe('Physics', () => {
  it('matches the reference values', () => {
    const steadyKmh = (w: number) => {
      let v = 0;
      for (let i = 0; i < 1200; i++) v = nextSpeed(v, w, 1, DEFAULTS);
      return v * 3.6;
    };
    expect(steadyKmh(120)).toBeGreaterThan(27);
    expect(steadyKmh(120)).toBeLessThan(29);
    expect(steadyKmh(180)).toBeGreaterThan(32);
    expect(steadyKmh(180)).toBeLessThan(33);
    expect(steadyKmh(0)).toBe(0);
  });
});

describe('FTMS', () => {
  const view = (...b: number[]) => new DataView(Uint8Array.from(b).buffer);
  it('reads Indoor Bike Data depending on the flags', () => {
    // Speed, cadence (90), power (180)
    expect(parseIndoorBikeData(view(0x44, 0, 0x10, 0x0e, 180, 0, 180, 0))).toEqual({ cadence: 90, power: 180 });
    // Without speed, with distance and resistance, power 300
    expect(parseIndoorBikeData(view(0x71, 0, 1, 2, 3, 9, 0, 0x2c, 0x01))).toEqual({ power: 300 });
    expect(parseIndoorBikeData(view(0, 0, 1, 1))).toEqual({});
  });
  it('encodes the target power', () => {
    expect([...encodeTargetPower(300)]).toEqual([0x05, 0x2c, 0x01]);
  });
});

describe('Player', () => {
  it('rides the workout with exactly one sample per second', () => {
    const { player, run } = setup();
    expect(run(95).phase).toBe('finished');
    const { samples, completed } = player.ride;
    expect(completed).toBe(true);
    expect(samples).toHaveLength(90);
    expect(samples.map((s) => s.elapsed)).toEqual(Array.from({ length: 90 }, (_, i) => i + 1));
    expect(laps(samples).map((l) => l.seconds)).toEqual([60, 30]);
    expect(samples.at(-1)!.distance).toBeGreaterThan(300);
  });
  it('waits for the first pedal stroke and pauses without power', () => {
    const { trainer, player, run } = setup();
    trainer.value = { power: 0, cadence: 0 };
    expect(run(20)).toMatchObject({ phase: 'waiting', reason: 'start', elapsed: 0 });
    trainer.value = { power: 60, cadence: 80 };
    expect(run(20).phase).toBe('running');
    expect(trainer.targets.at(-1)).toBeGreaterThan(120);
    trainer.value = { power: 0, cadence: 0 };
    const idle = run(20);
    expect(idle).toMatchObject({ phase: 'waiting', reason: 'idle' });
    expect(idle.elapsed).toBeLessThan(27);
    expect(trainer.targets.at(-1)).toBe(EASY_WATTS);
    expect(player.ride.samples.length).toBe(Math.floor(idle.elapsed));
  });
  it('pauses quickly after stopping without losing time, even if cadence lags behind', () => {
    const { trainer, player, run } = setup();
    const before = run(20);
    trainer.value = { power: 0, cadence: 66 };
    expect(run(1).phase).toBe('running');
    const paused = run(1);
    expect(paused).toMatchObject({ phase: 'waiting', reason: 'idle' });
    expect(paused.elapsed).toBeCloseTo(before.elapsed);
    expect(paused.distance).toBeCloseTo(before.distance);
    expect(run(10).phase).toBe('waiting');
    trainer.value = { power: 60, cadence: 1 };
    expect(run(100).phase).toBe('finished');
    expect(player.ride.samples.map((s) => s.elapsed)).toEqual(Array.from({ length: 90 }, (_, i) => i + 1));
  });
  it('ignores a single power dropout', () => {
    const { trainer, run } = setup();
    const before = run(20);
    trainer.value = { power: 0, cadence: 80 };
    run(1);
    trainer.value = { power: 150, cadence: 80 };
    const after = run(5);
    expect(after.phase).toBe('running');
    expect(after.elapsed).toBeGreaterThan(before.elapsed + 5);
  });
  it('does not count pauses, disconnects and standby as riding time', () => {
    const { trainer, player, run } = setup();
    const a = run(10);
    player.togglePause();
    expect(run(30)).toMatchObject({ phase: 'paused', elapsed: a.elapsed, distance: a.distance });
    player.togglePause();
    const b = run(10);
    expect(b.phase).toBe('running');
    trainer.status = 'reconnecting';
    expect(run(30)).toMatchObject({ phase: 'waiting', reason: 'disconnected', elapsed: b.elapsed });
    trainer.status = 'connected';
    const c = run(5);
    trainer.time += 3_600_000;
    expect(player.tick().elapsed).toBe(c.elapsed);
  });
  it('skips segments and adjusts the power', () => {
    const { trainer, player, run } = setup();
    run(10);
    player.skip();
    player.adjust(5);
    expect(run(6)).toMatchObject({ target: 185, current: { index: 1 } });
    expect(trainer.targets.at(-1)).toBe(185);
    player.skip();
    expect(player.tick().phase).toBe('finished');
  });
});

describe('TCX', () => {
  it('contains laps, samples and pauses', () => {
    const { player, run } = setup();
    run(20);
    player.togglePause();
    run(30);
    player.togglePause();
    run(80);
    const xml = toTcx(player.ride);
    const count = (re: RegExp) => xml.match(re)?.length;
    expect(count(/<Lap /g)).toBe(2);
    expect(count(/<Trackpoint>/g)).toBe(90);
    expect(count(/<Track>/g)).toBe(3);
    expect(xml).toContain('<Watts>150</Watts>');
    expect(xml).toContain('Test &#60;&#38;&#62; &#34;1&#34;');
  });
  it('estimates a plausible distance', () => {
    expect(estimateDistance(segments, DEFAULTS)).toBeGreaterThan(400);
  });
});

describe('Percent of FTP', () => {
  const percent: Workout = {
    id: 'p',
    name: 'Percent',
    unit: 'ftp',
    segments: [
      { id: 'a', type: 'ramp', from: 50, to: 75, seconds: 60 },
      { id: 'b', type: 'steady', watts: 90, seconds: 30 },
    ],
    updatedAt: '',
  };
  it('rides percent workouts in watts with the current FTP', () => {
    expect(inWatts(percent, 260).segments).toEqual([
      { id: 'a', type: 'ramp', from: 130, to: 195, seconds: 60 },
      { id: 'b', type: 'steady', watts: 234, seconds: 30 },
    ]);
    expect(inWatts(percent, 270).segments[1]).toMatchObject({ watts: 243 });
    expect(inWatts(workout, 270)).toBe(workout);
  });
  it('converts between the units', () => {
    expect(convertSegments(segments, 'watts', 'ftp', 200)).toEqual([
      { id: 'a', type: 'ramp', from: 50, to: 100, seconds: 60 },
      { id: 'b', type: 'steady', watts: 90, seconds: 30 },
    ]);
    expect(convertSegments(segments, 'watts', 'watts', 200)).toBe(segments);
    expect(convertSegments([{ id: 'x', type: 'steady', watts: 300, seconds: 1 }], 'ftp', 'watts', 400)[0]).toMatchObject({ watts: MAX_WATTS });
  });
  it('imports and exports the unit, older files stay watts', () => {
    expect(parseWorkout(JSON.parse(JSON.stringify(percent)))).toMatchObject({ unit: 'ftp', segments: [{ from: 50 }, { watts: 90 }] });
    expect(parseWorkout(workout).unit).toBeUndefined();
    expect(() => parseWorkout({ ...percent, unit: 'kcal' })).toThrow();
    expect(() => parseWorkout({ ...workout, segments: [{ type: 'steady', watts: 1200, seconds: 10 }] })).toThrow();
    expect(parseWorkout({ ...percent, segments: [{ type: 'steady', watts: 120, seconds: 10 }] }).segments[0]).toMatchObject({ watts: 120 });
  });
});

describe('Pause and resume', () => {
  it('pauses and resumes only when it makes sense, so repeated commands are harmless', () => {
    const { player, run } = setup();
    run(10);
    player.resume();
    expect(run(1).phase).toBe('running');
    player.pause();
    player.pause();
    expect(run(5).phase).toBe('paused');
    player.resume();
    player.resume();
    expect(run(2).phase).toBe('running');
    player.skip();
    player.skip();
    player.pause();
    expect(player.tick().phase).toBe('finished');
    player.resume();
    expect(player.tick().phase).toBe('finished');
  });
});
