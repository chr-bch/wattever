import { nextSpeed, type RiderSettings } from './physics';
import type { Ride, Sample } from './ride';
import type { Trainer } from './trainer';
import { newId, positionAt, totalSeconds, type Position, type Workout } from './workout';

export type Phase = 'waiting' | 'running' | 'paused' | 'finished';
export type WaitReason = 'start' | 'idle' | 'disconnected';

/** Idle power: easy enough to start pedaling */
export const EASY_WATTS = 50;
/**
 * Time without power before pausing. The Kickr reports about once per second,
 * so a single dropout does not trigger a pause.
 */
const IDLE_SECONDS = 1.5;
const EASE_IN_SECONDS = 5;
/** Larger clock jumps mean standby, not riding time */
const MAX_GAP_SECONDS = 10;

export interface Snapshot {
  phase: Phase;
  reason: WaitReason;
  elapsed: number;
  position: number;
  current: Position | null;
  target: number;
  power: number;
  cadence: number | null;
  speed: number;
  distance: number;
  offset: number;
}

export class Player {
  readonly ride: Ride;
  private phase: Phase = 'waiting';
  private reason: WaitReason = 'start';
  private elapsed = 0;
  private position = 0;
  private speed = 0;
  private distance = 0;
  private offset = 0;
  private idle = 0;
  /** State at the last pedal stroke, which an automatic pause rewinds to */
  private stopped: { elapsed: number; position: number; distance: number } | null = null;
  private sinceResume = 0;
  private last: number;
  private sent: number | null = null;
  private readonly total: number;

  constructor(
    workout: Workout,
    private readonly trainer: Trainer,
    private readonly rider: RiderSettings & { ftp?: number },
  ) {
    this.total = totalSeconds(workout.segments);
    this.last = trainer.now();
    this.ride = {
      id: newId(),
      workout,
      startedAt: new Date(this.last).toISOString(),
      simulated: trainer.kind === 'simulator',
      ...(rider.ftp ? { ftp: rider.ftp } : {}),
      completed: false,
      samples: [],
    };
    this.applyTarget();
  }

  tick(): Snapshot {
    const now = this.trainer.now();
    const gap = (now - this.last) / 1000;
    this.last = now;
    const reading = this.trainer.reading();
    const power = Math.max(0, reading?.power ?? 0);
    const cadence = reading?.cadence ?? null;

    if (this.phase === 'running') {
      if (this.trainer.status !== 'connected') this.wait('disconnected');
      else if (gap > MAX_GAP_SECONDS) this.wait('idle');
      else this.advance(now, gap, power, cadence);
    } else if (
      this.phase === 'waiting' &&
      this.trainer.status === 'connected' &&
      power >= 20 // Cadence does not count: the Kickr keeps reporting it briefly after stopping
    ) {
      this.phase = 'running';
      this.idle = 0;
      this.stopped = null;
      this.sinceResume = 0;
    }
    this.applyTarget();
    return this.snapshot(power, cadence);
  }

  togglePause() {
    if (this.phase === 'paused') this.resume();
    else this.pause();
  }

  /** Does nothing if already paused or finished, so a repeated voice command is harmless. */
  pause() {
    if (this.phase !== 'running' && this.phase !== 'waiting') return;
    this.phase = 'paused';
    this.speed = 0;
    this.applyTarget();
  }

  /** Continues after a pause; the ride runs again as soon as there is power. */
  resume() {
    if (this.phase !== 'paused') return;
    this.wait(this.elapsed ? 'idle' : 'start');
    this.applyTarget();
  }

  skip() {
    const p = positionAt(this.ride.workout.segments, this.position);
    if (!p || this.phase === 'finished') return;
    this.position = p.start + p.segment.seconds;
    this.idle = 0;
    this.stopped = null;
    if (this.position >= this.total) this.finish();
    this.applyTarget();
  }

  adjust(watts: number) {
    this.offset += watts;
    this.applyTarget();
  }

  finish() {
    this.phase = 'finished';
    this.ride.completed = true;
    this.applyTarget();
  }

  private wait(reason: WaitReason) {
    this.phase = 'waiting';
    this.reason = reason;
    this.speed = 0;
  }

  /** Advances in steps up to the next full second, so there is exactly 1 sample per second. */
  private advance(now: number, gap: number, power: number, cadence: number | null) {
    if (power >= 10) {
      this.idle = 0;
      this.stopped = null;
    } else {
      this.stopped ??= { elapsed: this.elapsed, position: this.position, distance: this.distance };
      this.idle += gap;
    }
    let left = gap;
    while (left > 1e-6 && this.phase === 'running') {
      const toSecond = Math.floor(this.elapsed + 1e-6) + 1 - this.elapsed;
      const dt = Math.min(left, toSecond, this.total - this.position);
      const before = positionAt(this.ride.workout.segments, this.position)!;
      this.speed = nextSpeed(this.speed, power, dt, this.rider);
      this.distance += this.speed * dt;
      this.elapsed += dt;
      this.position += dt;
      this.sinceResume += dt;
      left -= dt;
      if (toSecond - dt < 1e-6) {
        this.elapsed = Math.round(this.elapsed);
        this.record(now - left * 1000, before, power, cadence);
      }
      if (this.total - this.position < 1e-6) this.finish();
    }
    if (this.phase === 'running' && this.idle >= IDLE_SECONDS) {
      this.rewind();
      this.wait('idle');
    }
  }

  /** Takes back the seconds without power, so no workout time is lost. */
  private rewind() {
    if (!this.stopped) return;
    ({ elapsed: this.elapsed, position: this.position, distance: this.distance } = this.stopped);
    this.stopped = null;
    const { samples } = this.ride;
    while (samples.length && samples.at(-1)!.elapsed > this.elapsed + 1e-6) samples.pop();
  }

  private record(at: number, p: Position, power: number, cadence: number | null) {
    const sample: Sample = {
      time: new Date(at).toISOString(),
      elapsed: this.elapsed,
      position: this.position,
      segment: p.index,
      target: this.target(),
      power,
      cadence,
      speed: this.speed,
      distance: this.distance,
    };
    if (!this.ride.samples.length) this.ride.startedAt = sample.time;
    this.ride.samples.push(sample);
  }

  /** Planned power including the ± adjustment */
  private target(): number {
    const p = positionAt(this.ride.workout.segments, this.position);
    return p ? Math.max(0, Math.round(p.watts + this.offset)) : EASY_WATTS;
  }

  private applyTarget() {
    let watts = EASY_WATTS;
    if (this.phase === 'running') {
      const ease = Math.min(1, 0.6 + (0.4 * this.sinceResume) / EASE_IN_SECONDS);
      watts = Math.round(this.target() * ease);
    }
    if (watts !== this.sent) {
      this.sent = watts;
      this.trainer.setTarget(watts);
    }
  }

  private snapshot(power: number, cadence: number | null): Snapshot {
    return {
      phase: this.phase,
      reason: this.reason,
      elapsed: this.elapsed,
      position: this.position,
      current: positionAt(this.ride.workout.segments, this.position),
      target: this.target(),
      power,
      cadence,
      speed: this.speed,
      distance: this.distance,
      offset: this.offset,
    };
  }
}
