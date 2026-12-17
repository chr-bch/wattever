import { positionAt, totalSeconds, type Segment } from './workout';

export interface RiderSettings {
  riderKg: number;
  bikeKg: number;
  crr: number;
  cda: number;
}

const G = 9.81;
const AIR_DENSITY = 1.225;
const EFFICIENCY = 0.97;

/** Speed after dt seconds on a flat road without wind (dt at most 1 s). */
export function nextSpeed(speed: number, power: number, dt: number, r: RiderSettings): number {
  const mass = r.riderKg + r.bikeKg;
  // Drive force is capped below 1 m/s, otherwise it would be infinite when starting off.
  const drive = (power * EFFICIENCY) / Math.max(speed, 1);
  const resistance = speed > 0 ? r.crr * mass * G + 0.5 * AIR_DENSITY * r.cda * speed * speed : 0;
  return Math.max(0, speed + ((drive - resistance) / mass) * dt);
}

export function estimateDistance(segs: Segment[], r: RiderSettings): number {
  let speed = 0;
  let distance = 0;
  for (let t = 0; t < totalSeconds(segs); t++) {
    speed = nextSpeed(speed, positionAt(segs, t)!.watts, 1, r);
    distance += speed;
  }
  return distance;
}
