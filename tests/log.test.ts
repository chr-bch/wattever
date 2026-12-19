// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Log, MAX_ENTRIES } from '../src/lib/log';

const memory = (initial?: string) => {
  const data = new Map<string, string>(initial === undefined ? [] : [['log', initial]]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};
const clock = () => {
  let t = Date.parse('2026-01-01T10:00:00Z');
  return () => new Date((t += 1000));
};

describe('Log', () => {
  it('keeps entries across a reload', () => {
    const store = memory();
    const log = new Log(store, clock());
    log.add('trainer', 'Connection lost');
    log.add('backup', 'Backup works again');
    const reloaded = new Log(store);
    expect(reloaded.entries.map((e) => [e.source, e.text])).toEqual([
      ['trainer', 'Connection lost'],
      ['backup', 'Backup works again'],
    ]);
  });

  it('counts repeats in a row instead of adding lines', () => {
    const log = new Log(null, clock());
    log.add('backup', 'Backup failed: offline');
    log.add('backup', 'Backup failed: offline');
    log.add('app', 'App started');
    log.add('backup', 'Backup failed: offline');
    expect(log.entries.map((e) => e.count)).toEqual([2, 1, 1]);
    expect(log.entries[0]!.time).toBe('2026-01-01T10:00:02.000Z');
    expect(log.text().split('\n')[0]).toBe('2026-01-01T10:00:02.000Z  backup   Backup failed: offline (×2)');
  });

  it('drops the oldest entries beyond the limit', () => {
    const log = new Log(null, clock());
    for (let i = 0; i < MAX_ENTRIES + 5; i++) log.add('app', `Event ${i}`);
    expect(log.entries).toHaveLength(MAX_ENTRIES);
    expect(log.entries[0]!.text).toBe('Event 5');
  });

  it('starts empty when the saved log is broken, and skips invalid entries', () => {
    expect(new Log(memory('{ broken')).entries).toEqual([]);
    const valid = { time: '2026-01-01T10:00:00.000Z', source: 'app', text: 'ok', count: 1 };
    expect(new Log(memory(JSON.stringify([valid, { text: 'no source' }]))).entries).toEqual([valid]);
  });

  it('notifies listeners and clears', () => {
    const store = memory();
    const log = new Log(store, clock());
    let calls = 0;
    const stop = log.subscribe(() => calls++);
    log.add('error', 'Boom');
    log.clear();
    stop();
    log.add('app', 'After');
    expect(calls).toBe(2);
    expect(new Log(store).entries.map((e) => e.text)).toEqual(['After']);
  });

  it('keeps working when storage is full', () => {
    const log = new Log({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
    log.add('app', 'Still here');
    expect(log.entries).toHaveLength(1);
  });
});
