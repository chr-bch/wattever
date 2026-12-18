import { describe, expect, it } from 'vitest';
import { rampStops, zoneOf } from '../src/lib/zones';

describe('Zones', () => {
  it('assigns zones by percent of FTP, upper limit included', () => {
    const names = [0, 110, 111, 150, 151, 180, 181, 210, 211, 240, 241, 300, 301, 2000].map((w) => zoneOf(w, 200).name);
    expect(names).toEqual(['Z1', 'Z1', 'Z2', 'Z2', 'Z3', 'Z3', 'Z4', 'Z4', 'Z5', 'Z5', 'Z6', 'Z6', 'Z7', 'Z7']);
  });
  it('colors ramps with hard edges at the zone limits', () => {
    // FTP 200: limits at 110, 150, 180 and 210 W
    expect(rampStops(100, 160, 200)).toEqual([
      { offset: 0, color: 'var(--z1)' },
      { offset: 1 / 6, color: 'var(--z1)' },
      { offset: 1 / 6, color: 'var(--z2)' },
      { offset: 5 / 6, color: 'var(--z2)' },
      { offset: 5 / 6, color: 'var(--z3)' },
      { offset: 1, color: 'var(--z3)' },
    ]);
    expect(rampStops(160, 100, 200).map((s) => [+s.offset.toFixed(3), s.color])).toEqual([
      [0, 'var(--z3)'],
      [0.167, 'var(--z3)'],
      [0.167, 'var(--z2)'],
      [0.833, 'var(--z2)'],
      [0.833, 'var(--z1)'],
      [1, 'var(--z1)'],
    ]);
    expect(rampStops(120, 140, 200)).toHaveLength(2);
    // Across five zones: four limits, each a hard edge
    expect(rampStops(100, 320, 200).map((s) => s.color)).toEqual(
      ['z1', 'z1', 'z2', 'z2', 'z3', 'z3', 'z4', 'z4', 'z5', 'z5', 'z6', 'z6', 'z7', 'z7'].map((z) => `var(--${z})`),
    );
  });
});
