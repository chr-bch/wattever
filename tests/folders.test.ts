import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { folderPath, Folders, type FolderInfo } from '../server/folders';
import { Storage, storageHandler } from '../server/storage';
import { Backup } from '../src/lib/backup';
import { exampleWorkout } from '../src/lib/workout';

let root: string;
const env = (extra: Record<string, string> = {}) => ({ WATTEVER_CONFIG: join(root, 'config', 'config.json'), ...extra });
const folders = (extra: Record<string, string> = {}) => new Folders({ env: env(extra), models: join(root, 'models') });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'wattever-folders-'));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true });
});

describe('folderPath', () => {
  it('expands ~ and normalizes', () => {
    expect(folderPath(' ~/rides/../data ')).toBe(join(homedir(), 'data'));
    expect(folderPath('~')).toBe(homedir());
  });
  it('rejects relative and empty paths', () => {
    expect(() => folderPath('data')).toThrow(/absolute/);
    expect(() => folderPath('  ')).toThrow(/absolute/);
  });
});

describe('Folders', () => {
  it('uses the default until a folder is chosen, and remembers the choice', async () => {
    const first = folders();
    expect(first.data).toBe(join(homedir(), 'wattever-data'));
    expect(first.source).toBe('default');
    const chosen = join(root, 'new', 'data');
    expect(await first.choose(chosen)).toBe(chosen);
    expect(first.source).toBe('settings');

    const restarted = folders();
    expect(restarted.data).toBe(chosen);
    expect(restarted.source).toBe('settings');
    expect(await readdir(chosen)).toEqual([]);
  });

  it('goes back to the default with an empty path', async () => {
    const f = folders();
    await f.choose(join(root, 'data'));
    await f.choose('');
    expect(f.source).toBe('default');
    expect(folders().source).toBe('default');
  });

  it('lets WATTEVER_DATA win and refuses changes', async () => {
    const fixed = join(root, 'fixed');
    await mkdir(join(root, 'config'));
    await writeFile(join(root, 'config', 'config.json'), JSON.stringify({ dataFolder: join(root, 'other') }));
    const f = folders({ WATTEVER_DATA: fixed });
    expect(f.data).toBe(fixed);
    expect(f.source).toBe('environment');
    await expect(f.choose(join(root, 'x'))).rejects.toThrow(/WATTEVER_DATA/);
  });

  it('ignores a broken config file', async () => {
    await mkdir(join(root, 'config'));
    await writeFile(join(root, 'config', 'config.json'), '{ broken');
    expect(folders().source).toBe('default');
  });

  it('rejects a file as folder', async () => {
    await writeFile(join(root, 'file'), '');
    await expect(folders().choose(join(root, 'file'))).rejects.toThrow();
  });

  it('counts saved items and finds the speech models', async () => {
    const data = join(root, 'data');
    const f = folders({ WATTEVER_DATA: data });
    await mkdir(join(data, 'workouts'), { recursive: true });
    await writeFile(join(data, 'workouts', 'a.json'), '{}');
    await mkdir(join(root, 'models'));
    await writeFile(join(root, 'models', 'vosk-model-small-de-0.15.tar.gz'), 'x');
    const info = await f.info();
    expect(info.data.files).toEqual({ workouts: 1, rides: 0, 'deleted/workouts': 0, 'deleted/rides': 0 });
    expect(info.models.files.map((m) => m.present)).toEqual([true, false]);
    expect(info.configFile).toBe(join(root, 'config', 'config.json'));
  });
});

describe('Folder endpoint', () => {
  let server: Server;
  let origin: string;
  const realFetch = globalThis.fetch;

  beforeEach(async () => {
    const f = folders();
    // Start in a temporary folder, never in the real one
    await f.choose(join(root, 'first'));
    const handler = storageHandler(new Storage(f.data), f);
    server = createServer((req, res) => void handler(req, res, () => res.writeHead(418).end()));
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    origin = `http://localhost:${(server.address() as AddressInfo).port}`;
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => realFetch(origin + path, { ...init, headers: { ...init.headers, Origin: origin } }));
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const put = (data: unknown, headers: Record<string, string> = { Origin: origin }) =>
    realFetch(`${origin}/api/folders`, { method: 'PUT', body: JSON.stringify(data), headers });

  it('switches the backup to the new folder', async () => {
    const errors: string[] = [];
    const backup = new Backup((e) => errors.push(e));
    const w = exampleWorkout();
    await backup.save('workouts', w);
    expect(await readdir(join(root, 'first', 'workouts'))).toHaveLength(1);

    const second = join(root, 'second');
    const response = await put({ data: second });
    expect(response.status).toBe(200);
    const info = (await response.json()) as FolderInfo;
    expect(info.data).toMatchObject({ path: second, source: 'settings' });

    // The app copies everything it has into the new folder
    await backup.sync([w], []);
    expect(errors.at(-1)).toBe('');
    expect(backup.folder).toBe(second);
    const [name] = await readdir(join(second, 'workouts'));
    expect(JSON.parse(await readFile(join(second, 'workouts', name!), 'utf8')).id).toBe(w.id);
  });

  it('rejects other websites, relative paths and missing input', async () => {
    expect((await put({ data: join(root, 'evil') }, { Origin: 'https://example.com' })).status).toBe(403);
    expect((await put({ data: 'relative' })).status).toBe(400);
    expect((await put({})).status).toBe(400);
    expect((await realFetch(`${origin}/api/folders`, { method: 'DELETE', headers: { Origin: origin } })).status).toBe(405);
    expect(await readdir(root)).not.toContain('evil');
  });
});
