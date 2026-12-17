import type { Reading, Trainer, TrainerStatus } from './trainer';

export class SimulatedTrainer implements Trainer {
  readonly kind = 'simulator';
  readonly name: string;
  status: TrainerStatus = 'connected';
  pedaling = true;
  private target = 50;
  private power = 0;
  private readonly origin = Date.now();
  private last = this.origin;

  constructor(
    readonly speedup: number,
    private readonly onStatus: () => void = () => {},
  ) {
    this.name = speedup === 1 ? 'Simulator' : `Simulator ${speedup}×`;
  }

  now() {
    return this.origin + (Date.now() - this.origin) * this.speedup;
  }

  setTarget(watts: number) {
    this.target = watts;
  }

  reading(): Reading {
    const now = this.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    const goal = this.pedaling ? this.target : 0;
    this.power += (goal - this.power) * (1 - Math.exp(-dt / 1.5));
    if (!this.pedaling) return { power: Math.round(this.power), cadence: 0 };
    return {
      power: Math.max(0, Math.round(this.power + (Math.random() - 0.5) * 8)),
      cadence: Math.round(87 + Math.random() * 4),
    };
  }

  disconnect() {
    this.status = 'disconnected';
    this.onStatus();
  }
}
