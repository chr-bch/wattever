import type { FolderInfo } from '../../server/folders.ts';

export type { FolderInfo };

async function call(init?: RequestInit): Promise<FolderInfo> {
  const response = await fetch('/api/folders', { ...init, signal: AbortSignal.timeout(10_000) });
  const data = (await response.json().catch(() => null)) as (FolderInfo & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? `Server error ${response.status}`);
  return data;
}

export const getFolders = () => call();

/** An empty path goes back to the default folder. */
export const chooseDataFolder = (path: string) =>
  call({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: path }) });
