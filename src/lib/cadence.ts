export type CadenceHint = 'faster' | 'slower' | 'ok';

/** Deviation in rpm that still counts as on target */
export const CADENCE_TOLERANCE = 5;

/** Whether to pedal faster or slower. Null without a target or without a reading. */
export function cadenceHint(target: number | undefined, actual: number | null): CadenceHint | null {
  if (!target || actual === null || actual <= 0) return null;
  if (actual < target - CADENCE_TOLERANCE) return 'faster';
  if (actual > target + CADENCE_TOLERANCE) return 'slower';
  return 'ok';
}
