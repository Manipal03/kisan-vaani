// Offline queue in IndexedDB. When the network is down we save the request here,
// tell the farmer "saved", and the farmer screen sends it automatically when the network is back.

export interface QueuedUnderstand {
  type: "understand";
  transcript: string;
  confidence: number | null;
  lang: string;
  context: unknown;
  lat: number | null;
  lon: number | null;
  demo?: boolean;
}

export interface QueuedEscalation {
  type: "escalation";
  lang: string;
  transcript: string;
  crop: string;
  lat: number | null;
  lon: number | null;
  reason: string;
  photo?: Blob | null;
  summary?: string;
}

export type QueueItem = (QueuedUnderstand | QueuedEscalation) & { id?: number; savedAt: number };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("kisan-vaani", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("queue", mode);
    const req = fn(tx.objectStore("queue"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function queueAdd(item: Omit<QueuedUnderstand, never> | QueuedEscalation): Promise<void> {
  try {
    await run("readwrite", (s) => s.add({ ...item, savedAt: Date.now() }));
  } catch {
    /* IndexedDB blocked (private mode): nothing we can do, keep going */
  }
}

export async function queueAll(): Promise<QueueItem[]> {
  try {
    return await run("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>);
  } catch {
    return [];
  }
}

export async function queueDelete(id: number): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(id));
  } catch {
    /* ignore */
  }
}
