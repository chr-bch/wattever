export type Direction = 'asc' | 'desc';

export interface SortState<K extends string> {
  key: K;
  direction: Direction;
}

/** Clicking the sorted column flips it, another column starts with its default direction. */
export function toggleSort<K extends string>(current: SortState<K>, key: K, defaultDirection: Direction): SortState<K> {
  if (current.key !== key) return { key, direction: defaultDirection };
  return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
}

/** Stable sort by a number or text value; text compares case-insensitively. */
export function sortBy<T>(items: readonly T[], value: (item: T) => number | string, direction: Direction): T[] {
  const sign = direction === 'asc' ? 1 : -1;
  return items
    .map((item, index) => ({ item, index, v: value(item) }))
    .sort((a, b) => {
      const order =
        typeof a.v === 'string' && typeof b.v === 'string'
          ? a.v.localeCompare(b.v, 'en', { sensitivity: 'base', numeric: true })
          : Number(a.v) - Number(b.v);
      return order * sign || a.index - b.index;
    })
    .map(({ item }) => item);
}

export interface Page<T> {
  items: T[];
  /** Zero-based, clamped to the existing pages */
  page: number;
  pages: number;
  /** One-based positions for "1–10 of 34"; 0 when empty */
  from: number;
  to: number;
  total: number;
}

export function paginate<T>(items: readonly T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(0, Math.floor(page)), pages - 1);
  const start = current * size;
  const slice = items.slice(start, start + size);
  return {
    items: slice,
    page: current,
    pages,
    from: slice.length ? start + 1 : 0,
    to: start + slice.length,
    total: items.length,
  };
}
