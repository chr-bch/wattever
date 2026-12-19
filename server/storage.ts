import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { fileSlug } from '../src/lib/format.ts';
import { Folders, MODEL_FILES } from './folders.ts';
import { isRide, type Ride } from '../src/lib/ride.ts';
import { toTcx } from '../src/lib/tcx.ts';
import { parseWorkout, type Workout } from '../src/lib/workout.ts';

const MAX_BYTES = 100 * 1024 * 1024;
const ROUTE = /^\/api\/(workouts|rides)(?:\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))?$/;
type Kind = 'workouts' | 'rides';

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Writes to a temporary file first, so a crash never leaves a half-written file behind. */
async function writeSafely(path: string, content: string) {
  const temporary = `${path}.tmp`;
  const file = await open(temporary, 'w', 0o600);
  try {
    await file.writeFile(content);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temporary, path);
}

async function filesIn(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

function localStamp(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
}

/** Keeps a copy of all workouts and rides as plain files, rides also as TCX. */
export class Storage {
  private current: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(folder: string) {
    this.current = folder;
  }

  get folder(): string {
    return this.current;
  }

  /** Switches folders once pending writes are done, so no item ends up split across both. */
  moveTo(folder: string): Promise<void> {
    return this.inOrder(async () => {
      this.current = folder;
    });
  }

  async ids(kind: Kind): Promise<string[]> {
    const names = await filesIn(join(this.folder, kind));
    return names.flatMap((n) => /([0-9a-f-]{36})\.json$/.exec(n)?.[1] ?? []);
  }

  async read(kind: Kind, id: string): Promise<string | null> {
    const name = (await filesIn(join(this.folder, kind))).find((n) => n.endsWith(`${id}.json`));
    return name ? readFile(join(this.folder, kind, name), 'utf8') : null;
  }

  save(kind: Kind, item: Workout | Ride): Promise<void> {
    return this.inOrder(async () => {
      const folder = join(this.folder, kind);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const files: [string, string][] = [];
      if ('samples' in item) {
        const simulation = item.simulated ? '-simulation' : '';
        const base = `${localStamp(item.startedAt)}-${fileSlug(item.workout.name)}${simulation}-${item.id}`;
        files.push([`${base}.tcx`, toTcx(item)], [`${base}.json`, JSON.stringify(item)]);
      } else {
        files.push([`${fileSlug(item.name)}-${item.id}.json`, JSON.stringify(item, null, 2)]);
      }
      for (const [name, content] of files) await writeSafely(join(folder, name), content);
      // Renamed workouts get a new file name; drop the old one only after the new one is safe.
      const current = new Set(files.map(([name]) => name));
      for (const name of await this.filesOf(kind, item.id)) {
        if (!current.has(name)) await unlink(join(folder, name));
      }
    });
  }

  /** Deleted items move aside instead of disappearing. */
  remove(kind: Kind, id: string): Promise<void> {
    return this.inOrder(async () => {
      const target = join(this.folder, 'deleted', kind);
      await mkdir(target, { recursive: true, mode: 0o700 });
      for (const name of await this.filesOf(kind, id)) {
        await rename(join(this.folder, kind, name), join(target, name));
      }
    });
  }

  private async filesOf(kind: Kind, id: string) {
    const names = await filesIn(join(this.folder, kind));
    return names.filter((n) => n.endsWith(`${id}.json`) || n.endsWith(`${id}.tcx`));
  }

  private inOrder(action: () => Promise<void>): Promise<void> {
    const result = this.queue.then(action);
    this.queue = result.catch(() => {});
    return result;
  }
}

/** Only the app itself may access the files, not other websites open in the same browser. */
function checkOrigin(req: IncomingMessage) {
  const host = req.headers.host ?? '';
  const { origin } = req.headers;
  const site = req.headers['sec-fetch-site'];
  const sameOrigin = origin === `http://${host}`;
  if (
    !/^localhost:\d+$/.test(host) ||
    (origin !== undefined && !sameOrigin) ||
    (site !== undefined && site !== 'same-origin') ||
    (req.method !== 'GET' && !sameOrigin)
  ) {
    throw new HttpError(403, 'Access denied');
  }
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new HttpError(413, 'Too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Not valid JSON');
  }
}

function checkItem(kind: Kind, id: string, data: unknown): Workout | Ride {
  if ((data as { id?: unknown } | null)?.id !== id) throw new HttpError(400, 'ID does not match');
  if (kind === 'rides') {
    if (!isRide(data)) throw new HttpError(400, 'Not a valid ride');
    return data;
  }
  try {
    parseWorkout(data);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  return data as Workout;
}

async function folderRoute(req: IncomingMessage, storage: Storage, folders: Folders | undefined): Promise<string> {
  if (!folders) throw new HttpError(404, 'Not found');
  if (req.method === 'PUT') {
    const data = (await body(req)) as { data?: unknown } | null;
    if (typeof data?.data !== 'string') throw new HttpError(400, 'Missing folder');
    try {
      await storage.moveTo(await folders.choose(data.data));
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  } else if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
  return JSON.stringify(await folders.info());
}

export function storageHandler(storage: Storage, folders?: Folders) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0]!;
    if (!path.startsWith('/api/')) return next();
    const reply = (status: number, content: string) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(content);
    };
    try {
      checkOrigin(req);
      if (path === '/api/folders') return reply(200, await folderRoute(req, storage, folders));
      const [, kind, id] = ROUTE.exec(path) ?? [];
      if (!kind) throw new HttpError(404, 'Not found');
      const store = kind as Kind;
      if (req.method === 'GET' && !id) {
        reply(200, JSON.stringify({ folder: storage.folder, ids: await storage.ids(store) }));
      } else if (req.method === 'GET' && id) {
        const content = await storage.read(store, id);
        if (content === null) throw new HttpError(404, 'Not found');
        reply(200, content);
      } else if (req.method === 'PUT' && id) {
        await storage.save(store, checkItem(store, id, await body(req)));
        reply(200, '{}');
      } else if (req.method === 'DELETE' && id) {
        await storage.remove(store, id);
        reply(200, '{}');
      } else throw new HttpError(405, 'Method not allowed');
    } catch (e) {
      reply(e instanceof HttpError ? e.status : 500, JSON.stringify({ error: (e as Error).message }));
    }
  };
}

const MODEL = /^\/models\/([^/]+)$/;

/** Serves the speech models from ./models, downloaded with `npm run models`. */
export function modelHandler(folder: string) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const name = MODEL.exec((req.url ?? '').split('?')[0]!)?.[1];
    if (!name || !MODEL_FILES.includes(name) || req.method !== 'GET') return next();
    const path = join(folder, name);
    try {
      const { size } = await stat(path);
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': size, 'Cache-Control': 'max-age=86400' });
      createReadStream(path).pipe(res);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Speech model missing. Run: npm run models');
    }
  };
}

export function storagePlugin(): Plugin {
  const folders = new Folders({ models: join(process.cwd(), 'models') });
  const handler = storageHandler(new Storage(folders.data), folders);
  const models = modelHandler(folders.models);
  return {
    name: 'wattever-storage',
    configureServer: (server) => {
      server.middlewares.use(handler);
      server.middlewares.use(models);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(handler);
      server.middlewares.use(models);
    },
  };
}
