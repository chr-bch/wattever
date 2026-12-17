export interface Reading {
  power: number;
  cadence: number | null;
}

export type TrainerStatus = 'connected' | 'reconnecting' | 'disconnected';

export interface Trainer {
  readonly kind: 'ftms' | 'simulator';
  readonly name: string;
  readonly status: TrainerStatus;
  /** Latest reading, null if there is no current data */
  reading(): Reading | null;
  setTarget(watts: number): void;
  /** Clock in ms; the simulator can run faster */
  now(): number;
  disconnect(): void;
}
