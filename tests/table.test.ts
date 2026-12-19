import { describe, expect, it } from 'vitest';
import { formatHours } from '../src/lib/format';
import { rideTotals, type Ride } from '../src/lib/ride';
import { paginate, sortBy, toggleSort } from '../src/lib/table';

describe('sortBy', () => {
  const items = [
    { name: 'b', n: 2 },
    { name: 'A', n: 10 },
    { name: 'c', n: 2 },
  ];
  it('sorts numbers both ways and keeps ties in their order', () => {
    expect(sortBy(items, (i) => i.n, 'asc').map((i) => i.name)).toEqual(['b', 'c', 'A']);
    expect(sortBy(items, (i) => i.n, 'desc').map((i) => i.name)).toEqual(['A', 'b', 'c']);
  });
  it('sorts text without regard to case and with numbers in order', () => {
    expect(sortBy(items, (i) => i.name, 'asc').map((i) => i.name)).toEqual(['A', 'b', 'c']);
    expect(sortBy(['VO2 10', 'VO2 9'], (s) => s, 'asc')).toEqual(['VO2 9', 'VO2 10']);
  });
  it('does not change the input', () => {
    const copy = [...items];
    sortBy(items, (i) => i.n, 'asc');
    expect(items).toEqual(copy);
  });
});

describe('toggleSort', () => {
  it('flips the same column and starts a new one with its default', () => {
    expect(toggleSort({ key: 'date', direction: 'desc' }, 'date', 'desc')).toEqual({ key: 'date', direction: 'asc' });
    expect(toggleSort({ key: 'date', direction: 'asc' }, 'name', 'asc')).toEqual({ key: 'name', direction: 'asc' });
  });
});

describe('paginate', () => {
  const items = Array.from({ length: 23 }, (_, i) => i);
  it('cuts pages of the given size', () => {
    expect(paginate(items, 0, 10)).toMatchObject({ items: items.slice(0, 10), page: 0, pages: 3, from: 1, to: 10, total: 23 });
    expect(paginate(items, 2, 10)).toMatchObject({ items: [20, 21, 22], from: 21, to: 23 });
  });
  it('clamps the page, for example after deleting the last item of the last page', () => {
    expect(paginate(items, 5, 10).page).toBe(2);
    expect(paginate(items, -1, 10).page).toBe(0);
  });
  it('handles an empty list', () => {
    expect(paginate([], 0, 10)).toMatchObject({ items: [], page: 0, pages: 1, from: 0, to: 0, total: 0 });
  });
});

describe('rideTotals', () => {
  const ride = (seconds: number, simulated = false): Ride => ({
    id: crypto.randomUUID(),
    workout: { id: 'w', name: 'w', segments: [], updatedAt: '' },
    startedAt: '2026-12-18T08:00:00.000Z',
    simulated,
    completed: true,
    samples: Array.from({ length: seconds }, (_, i) => ({
      time: '', elapsed: i + 1, position: i + 1, segment: 0, target: 100, power: 100, cadence: 80, speed: 8, distance: 8 * (i + 1),
    })),
  });
  it('adds up time and distance of trainer rides only', () => {
    expect(rideTotals([ride(600), ride(1200), ride(3600, true)])).toEqual({ rides: 2, seconds: 1800, distance: 14400 });
    expect(rideTotals([])).toEqual({ rides: 0, seconds: 0, distance: 0 });
  });
});

describe('formatHours', () => {
  it('shows hours and minutes for long totals', () => {
    expect(formatHours(0)).toBe('0 min');
    expect(formatHours(45 * 60 + 59)).toBe('45 min');
    expect(formatHours(12 * 3600 + 5 * 60)).toBe('12 h 05 min');
  });
});
