import { isRide, type Ride } from './ride';
import { parseWorkout, type Workout } from './workout';

/** Copies everything to plain files via the local server. The browser database stays the main storage. */

type Kind = 'workouts' | 'rides';
type Job = { item: Workout | Ride } | 'delete';

const STORAGE_KEY = 'backupPending';
const TIMEOUT = 10_000;

/** Not yet confirmed by the server. Survives a crash, so the next start can catch up. */
function readPending(): Record<string, 'save' | 'delete'> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function setPending(key: string, value: 'save' | 'delete' | null) {
  const pending = readPending();
  if (value === null) delete pending[key];
  else pending[key] = value;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`/api/${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok || !data) throw new Error(data?.error ?? `Server error ${response.status}`);
  return data;
}

const list = (kind: Kind) => request(kind) as Promise<{ folder: string; ids: string[] }>;

export class Backup {
  folder = '';
  private readonly jobs = new Map<string, Job>();
  private running: Promise<void> | null = null;

  /** @param onStatus Called with an error message, or '' when everything is saved. */
  constructor(private readonly onStatus: (error: string) => void) {}

  save(kind: Kind, item: Workout | Ride): Promise<void> {
    return this.add(`${kind}/${item.id}`, { item });
  }

  remove(kind: Kind, id: string): Promise<void> {
    return this.add(`${kind}/${id}`, 'delete');
  }

  get hasPending() {
    return Object.keys(readPending()).length > 0;
  }

  /** Uploads whatever is missing on disk or was not confirmed. */
  async sync(workouts: Workout[], rides: Ride[]): Promise<void> {
    try {
      const [savedWorkouts, savedRides] = await Promise.all([list('workouts'), list('rides')]);
      this.folder = savedRides.folder;
      const pending = readPending();
      const upload = (kind: Kind, items: (Workout | Ride)[], saved: string[]) => {
        const known = new Set(saved);
        for (const item of items) {
          const key = `${kind}/${item.id}`;
          if (!this.jobs.has(key) && (!known.has(item.id) || pending[key])) void this.save(kind, item);
        }
      };
      upload('workouts', workouts, savedWorkouts.ids);
      upload('rides', rides.filter((r) => r.samples.length), savedRides.ids);
      for (const [key, action] of Object.entries(pending)) {
        if (action === 'delete' && !this.jobs.has(key)) void this.add(key, 'delete');
      }
      await (this.running ?? this.onStatus(''));
    } catch (e) {
      this.onStatus((e as Error).message);
    }
  }

  /** Loads items that exist on disk but not in the browser. */
  async missing(workouts: Workout[], rides: Ride[]): Promise<{ workouts: Workout[]; rides: Ride[] }> {
    const load = async (kind: Kind, present: { id: string }[]) => {
      const known = new Set(present.map((p) => p.id));
      const { folder, ids } = await list(kind);
      this.folder = folder;
      const items: unknown[] = [];
      for (const id of ids) if (!known.has(id)) items.push(await request(`${kind}/${id}`));
      return items;
    };
    const foundWorkouts = (await load('workouts', workouts)).map((data): Workout => {
      const { id, updatedAt } = data as Workout;
      const parsed = parseWorkout(data);
      return { ...parsed, id, updatedAt: updatedAt ?? parsed.updatedAt };
    });
    return { workouts: foundWorkouts, rides: (await load('rides', rides)).filter(isRide) };
  }

  private add(key: string, job: Job): Promise<void> {
    setPending(key, job === 'delete' ? 'delete' : 'save');
    this.jobs.set(key, job); // A newer version replaces one that is still waiting
    return (this.running ??= this.run().finally(() => (this.running = null)));
  }

  private async run() {
    await null; // Let add() store the promise first
    let error = '';
    for (let next; (next = this.jobs.entries().next().value); ) {
      const [key, job] = next;
      this.jobs.delete(key);
      try {
        await request(
          key,
          job === 'delete'
            ? { method: 'DELETE' }
            : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(job.item) },
        );
        if (!this.jobs.has(key)) setPending(key, null);
      } catch (e) {
        error = (e as Error).message;
      }
    }
    this.onStatus(error);
  }
}
