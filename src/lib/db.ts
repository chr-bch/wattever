import type { Ride } from './ride';
import type { Workout } from './workout';

interface Stores {
  workouts: Workout;
  rides: Ride;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    // Name from before the project was renamed. Do not change it, or saved workouts and rides will be missing.
    const req = indexedDB.open('freeride', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('workouts', { keyPath: 'id' });
      req.result.createObjectStore('rides', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

async function run<T>(
  store: keyof Stores,
  mode: IDBTransactionMode,
  action: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode, { durability: 'strict' }); // Wait until the data is on disk
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
  });
}

export const getAll = <K extends keyof Stores>(store: K) =>
  run<Stores[K][]>(store, 'readonly', (s) => s.getAll());
export const put = <K extends keyof Stores>(store: K, value: Stores[K]) =>
  run(store, 'readwrite', (s) => s.put(value));
export const remove = (store: keyof Stores, id: string) =>
  run(store, 'readwrite', (s) => s.delete(id));
