import { readFileSync } from 'node:fs';
import { access, constants, mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** Where the data folder setting came from. */
export type FolderSource = 'default' | 'settings' | 'environment';

export interface FolderInfo {
  data: { path: string; source: FolderSource; default: string; files: Record<string, number> };
  models: { path: string; files: { name: string; present: boolean }[] };
  /** File that remembers a folder chosen in the app */
  configFile: string;
}

export const MODEL_FILES = ['vosk-model-small-de-0.15.tar.gz', 'vosk-model-small-en-us-0.15.tar.gz'];
const SUBFOLDERS = ['workouts', 'rides', 'deleted/workouts', 'deleted/rides'];

interface Config {
  dataFolder?: string;
}

export function configFile(env: NodeJS.ProcessEnv = process.env): string {
  return env.WATTEVER_CONFIG || join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'wattever', 'config.json');
}

function readConfig(path: string): Config {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    return data && typeof data === 'object' ? (data as Config) : {};
  } catch {
    return {};
  }
}

async function writeConfig(path: string, config: Config) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(`${path}.tmp`, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  await rename(`${path}.tmp`, path);
}

/** Turns user input into an absolute, normalized path. `~` stands for the home folder. */
export function folderPath(input: string): string {
  const text = input.trim();
  const expanded = text === '~' ? homedir() : text.startsWith('~/') ? join(homedir(), text.slice(2)) : text;
  if (!expanded || !isAbsolute(expanded)) throw new Error('Enter an absolute path, for example ~/wattever-data');
  if (expanded.includes('\0')) throw new Error('Invalid path');
  return resolve(expanded);
}

async function countFiles(folder: string): Promise<number> {
  try {
    const names = await readdir(folder);
    return names.filter((n) => n.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

/** Decides which data folder to use: WATTEVER_DATA wins, then the folder chosen in the app, then the default. */
export class Folders {
  readonly defaultData: string;
  readonly configFile: string;
  readonly models: string;
  readonly fixed: boolean;
  private chosen: string | undefined;

  constructor(options: { env?: NodeJS.ProcessEnv; models: string }) {
    const env = options.env ?? process.env;
    this.models = options.models;
    this.configFile = configFile(env);
    this.fixed = Boolean(env.WATTEVER_DATA);
    this.defaultData = env.WATTEVER_DATA || join(homedir(), 'wattever-data');
    const saved = this.fixed ? undefined : readConfig(this.configFile).dataFolder;
    this.chosen = typeof saved === 'string' && isAbsolute(saved) ? saved : undefined;
  }

  get data(): string {
    return this.chosen ?? this.defaultData;
  }

  get source(): FolderSource {
    return this.fixed ? 'environment' : this.chosen ? 'settings' : 'default';
  }

  /** Switches the data folder and remembers it. An empty path goes back to the default. Returns the new folder. */
  async choose(input: string): Promise<string> {
    if (this.fixed) throw new Error('The data folder is set by WATTEVER_DATA and cannot be changed here');
    const folder = input.trim() ? folderPath(input) : this.defaultData;
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (!(await stat(folder)).isDirectory()) throw new Error('Not a folder');
    await access(folder, constants.W_OK);
    this.chosen = folder === this.defaultData ? undefined : folder;
    await writeConfig(this.configFile, this.chosen ? { dataFolder: this.chosen } : {});
    return folder;
  }

  async info(): Promise<FolderInfo> {
    const files: Record<string, number> = {};
    for (const sub of SUBFOLDERS) files[sub] = await countFiles(join(this.data, sub));
    const present = async (name: string) =>
      stat(join(this.models, name)).then(
        (s) => s.isFile(),
        () => false,
      );
    return {
      data: { path: this.data, source: this.source, default: this.defaultData, files },
      models: { path: this.models, files: await Promise.all(MODEL_FILES.map(async (name) => ({ name, present: await present(name) }))) },
      configFile: this.configFile,
    };
  }
}
