/** App events for troubleshooting: connections, backup, voice control, errors. Raw trainer data stays in the trainer view. */

export type LogSource = 'app' | 'trainer' | 'backup' | 'voice' | 'error';
export const LOG_SOURCES: readonly LogSource[] = ['app', 'trainer', 'backup', 'voice', 'error'];

export interface LogEntry {
  /** ISO timestamp of the latest occurrence */
  time: string;
  source: LogSource;
  text: string;
  /** How often it happened in a row, for example a backup retry that keeps failing */
  count: number;
}

type Store = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const KEY = 'log';
export const MAX_ENTRIES = 500;

function isEntry(e: unknown): e is LogEntry {
  const x = e as LogEntry | null;
  return (
    !!x &&
    typeof x.time === 'string' &&
    typeof x.text === 'string' &&
    typeof x.count === 'number' &&
    LOG_SOURCES.includes(x.source)
  );
}

export class Log {
  entries: LogEntry[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: Store | null,
    private readonly now: () => Date = () => new Date(),
  ) {
    try {
      const saved = JSON.parse(store?.getItem(KEY) ?? '[]') as unknown;
      if (Array.isArray(saved)) this.entries = saved.filter(isEntry).slice(-MAX_ENTRIES);
    } catch {
      // A broken log is not worth an error; start over
    }
  }

  add(source: LogSource, text: string) {
    const time = this.now().toISOString();
    const last = this.entries.at(-1);
    if (last && last.source === source && last.text === text) {
      this.entries = [...this.entries.slice(0, -1), { ...last, time, count: last.count + 1 }];
    } else {
      this.entries = [...this.entries, { time, source, text, count: 1 }].slice(-MAX_ENTRIES);
    }
    this.changed();
  }

  clear() {
    this.entries = [];
    this.changed();
  }

  /** Calls back on every change. Returns a function to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Plain text for downloading, times in UTC like the trainer log. */
  text(): string {
    return this.entries
      .map((e) => `${e.time}  ${e.source.padEnd(7)}  ${e.text}${e.count > 1 ? ` (×${e.count})` : ''}`)
      .join('\n');
  }

  private changed() {
    try {
      this.store?.setItem(KEY, JSON.stringify(this.entries));
    } catch {
      // Storage full: the log still works for this session
    }
    for (const listener of this.listeners) listener();
  }
}

// Checking window first avoids touching Node's experimental localStorage in tests
export const log = new Log(typeof window === 'undefined' ? null : localStorage);
