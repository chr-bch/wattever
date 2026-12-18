import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Storage, storageHandler } from '../server/storage';
import { Backup } from '../src/lib/backup';
import type { Ride, Sample } from '../src/lib/ride';
import { exampleWorkout, newId, type Workout } from '../src/lib/workout';

let folder: string;
let server: Server;
let origin: string;
const realFetch = globalThis.fetch;

const listen = (port = 0) =>
  new Promise<void>((resolve) => {
    const handler = storageHandler(new Storage(folder));
    server = createServer((req, res) => void handler(req, res, () => res.writeHead(418).end()));
    server.listen(port, 'localhost', () => {
      origin = `http://localhost:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
const stop = () =>
  new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wattever-test-'));
  await listen();
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  // Behave like the browser: relative address, own origin
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) =>
    realFetch(origin + path, { ...init, headers: { ...init.headers, Origin: origin } }),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await stop();
  await rm(folder, { recursive: true });
});

function sample(i: number): Sample {
  const time = new Date(Date.parse('2026-01-01T10:00:00Z') + i * 1000).toISOString();
  return { time, elapsed: i, position: i, segment: 0, target: 100, power: 100, cadence: 90, speed: 8, distance: i * 8 };
}
const ride = (seconds: number): Ride => ({
  id: newId(),
  workout: exampleWorkout(),
  startedAt: sample(1).time,
  simulated: false,
  completed: false,
  samples: Array.from({ length: seconds }, (_, i) => sample(i + 1)),
});
const files = (sub: string) => readdir(join(folder, sub)).catch(() => [] as string[]);
const setup = () => {
  const errors: string[] = [];
  return { backup: new Backup((e) => errors.push(e)), errors };
};

describe('Backup', () => {
  it('keeps JSON and TCX of an unfinished ride up to date', async () => {
    const { backup, errors } = setup();
    const r = ride(5);
    await backup.save('rides', r);
    r.samples.push(sample(6));
    await backup.save('rides', r);
    const names = await files('rides');
    expect(names).toHaveLength(2);
    const read = (ending: string) => readFile(join(folder, 'rides', names.find((n) => n.endsWith(ending))!), 'utf8');
    expect(JSON.parse(await read('.json'))).toEqual(r);
    expect((await read('.tcx')).match(/<Trackpoint>/g)).toHaveLength(6);
    expect(errors.at(-1)).toBe('');
  });

  it('catches up after the server was gone, even after a restart of the app', async () => {
    const { backup, errors } = setup();
    const r = ride(5);
    await backup.save('rides', r);
    const port = Number(new URL(origin).port);
    await stop();
    r.samples.push(sample(6));
    await backup.save('rides', r);
    expect(errors.at(-1)).not.toBe('');
    expect(backup.hasPending).toBe(true);

    await listen(port);
    const later = setup();
    const other = ride(3);
    await later.backup.sync([], [r, other]);
    expect(later.errors.at(-1)).toBe('');
    expect(later.backup.hasPending).toBe(false);
    const { rides } = await later.backup.missing([], []);
    expect(rides.map((x) => x.samples.length).sort()).toEqual([3, 6]);
  });

  it('restores missing items with their IDs, but no deleted ones', async () => {
    const { backup } = setup();
    const [keep, gone]: Workout[] = [exampleWorkout(), exampleWorkout()] as [Workout, Workout];
    await Promise.all([backup.save('workouts', keep!), backup.save('workouts', gone!)]);
    await backup.remove('workouts', gone!.id);
    const found = await backup.missing([], []);
    expect(found.workouts.map((w) => [w.id, w.name, w.updatedAt])).toEqual([[keep!.id, keep!.name, keep!.updatedAt]]);
    expect((await backup.missing([keep!], [])).workouts).toEqual([]);
    expect(await files('deleted/workouts')).toHaveLength(1);
  });

  it('replaces the file when a workout is renamed', async () => {
    const { backup } = setup();
    const w = exampleWorkout();
    await backup.save('workouts', w);
    await backup.save('workouts', { ...w, name: '../../Evil name' });
    expect(await files('workouts')).toEqual([`evil-name-${w.id}.json`]);
  });
});

describe('Storage server', () => {
  const put = (id: string, data: unknown, headers: Record<string, string>) =>
    realFetch(`${origin}/api/workouts/${id}`, { method: 'PUT', body: JSON.stringify(data), headers });

  it('rejects other websites', async () => {
    const w = exampleWorkout();
    expect((await put(w.id, w, { Origin: 'https://example.com' })).status).toBe(403);
    expect((await put(w.id, w, {})).status).toBe(403);
    expect((await realFetch(`${origin}/api/rides`, { headers: { Origin: 'http://localhost:1' } })).status).toBe(403);
    expect(await files('workouts')).toEqual([]);
  });

  it('rejects invalid data and paths', async () => {
    const w = exampleWorkout();
    const own = { Origin: origin };
    expect((await put(newId(), w, own)).status).toBe(400);
    expect((await put(w.id, { ...w, segments: 'x' }, own)).status).toBe(400);
    expect((await put('..%2F..%2Fx', w, own)).status).toBe(404);
    expect((await realFetch(`${origin}/other`)).status).toBe(418);
    expect(await files('workouts')).toEqual([]);
  });
});

describe('Speech models', () => {
  it('serves only known model files', async () => {
    const { modelHandler } = await import('../server/storage');
    const { writeFile, mkdir } = await import('node:fs/promises');
    await mkdir(join(folder, 'models'));
    await writeFile(join(folder, 'models', 'vosk-model-small-de-0.15.tar.gz'), 'model');
    const handler = modelHandler(join(folder, 'models'));
    const get = (url: string) =>
      new Promise<{ status: number; body: string }>((resolve) => {
        const res = {
          status: 0,
          writeHead(status: number) {
            this.status = status;
            return this;
          },
          chunks: [] as string[],
          write(c: Buffer) {
            this.chunks.push(String(c));
            return true;
          },
          end(c?: string) {
            if (c) this.chunks.push(c);
            resolve({ status: this.status, body: this.chunks.join('') });
          },
          on() {
            return this;
          },
          once() {
            return this;
          },
          emit() {
            return true;
          },
        };
        void handler({ url, method: 'GET' } as never, res as never, () => resolve({ status: 418, body: '' }));
      });
    expect((await get('/models/vosk-model-small-de-0.15.tar.gz')).status).toBe(200);
    expect((await get('/models/vosk-model-small-en-us-0.15.tar.gz')).status).toBe(404);
    expect((await get('/models/../../etc/passwd')).status).toBe(418);
    expect((await get('/models/other.tar.gz')).status).toBe(418);
  });
});
