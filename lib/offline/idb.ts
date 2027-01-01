/**
 * A minimal promise wrapper over IndexedDB for the offline outbox.
 *
 * One database per signed-in user (`cubedev-offline-<userId>`), so accounts
 * on a shared device never see each other's pending data, and signing out can
 * delete exactly one database.
 */
import type { OutboxOp } from "./outbox";

const DB_PREFIX = "cubedev-offline-";
const DB_VERSION = 1;
const OPS = "ops";
const META = "meta";

export function offlineDbName(userId: string): string {
  return `${DB_PREFIX}${userId}`;
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });
}

async function connect(userId: string): Promise<IDBDatabase> {
  const request = indexedDB.open(offlineDbName(userId), DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(OPS)) {
      db.createObjectStore(OPS, { keyPath: "opId" });
    }
    if (!db.objectStoreNames.contains(META)) {
      db.createObjectStore(META);
    }
  };
  return await promisify(request);
}

export class OfflineDb {
  private closed = false;

  private constructor(
    private readonly userId: string,
    private db: IDBDatabase,
  ) {
    this.adopt(db);
  }

  static async open(userId: string): Promise<OfflineDb> {
    return new OfflineDb(userId, await connect(userId));
  }

  private adopt(db: IDBDatabase) {
    this.db = db;
    // Another tab upgrading or deleting the database: step aside.
    db.onversionchange = () => db.close();
  }

  /**
   * Runs `work`, reconnecting once if the browser has dropped the connection.
   * Browsers do that on their own (iOS after time in the background, a full
   * disk, cleared data), and every later solve would fail to save.
   */
  private async run<T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> {
    try {
      return await work(this.db);
    } catch (error) {
      if (this.closed || !isConnectionError(error)) throw error;
      const db = await connect(this.userId);
      if (this.closed) {
        db.close();
        throw error;
      }
      this.adopt(db);
      return await work(db);
    }
  }

  readOps(): Promise<OutboxOp[]> {
    return this.run(async (db) => {
      const tx = db.transaction(OPS, "readonly");
      const ops = await promisify(tx.objectStore(OPS).getAll() as IDBRequest<OutboxOp[]>);
      return ops.sort((a, b) => a.seq - b.seq);
    });
  }

  /**
   * Replaces the stored outbox with `next` in one transaction, writing only
   * what changed. Either every change lands or none does.
   */
  writeOps(previous: OutboxOp[], next: OutboxOp[]): Promise<void> {
    return this.run(async (db) => {
      const tx = db.transaction(OPS, "readwrite");
      const store = tx.objectStore(OPS);
      const before = new Map(previous.map((op) => [op.opId, op]));
      const keep = new Set<string>();
      for (const op of next) {
        keep.add(op.opId);
        if (before.get(op.opId) !== op) store.put(op);
      }
      for (const opId of before.keys()) {
        if (!keep.has(opId)) store.delete(opId);
      }
      await done(tx);
    });
  }

  getMeta<T>(key: string): Promise<T | undefined> {
    return this.run(async (db) => {
      const tx = db.transaction(META, "readonly");
      return (await promisify(tx.objectStore(META).get(key))) as T | undefined;
    });
  }

  setMeta(key: string, value: unknown): Promise<void> {
    return this.run(async (db) => {
      const tx = db.transaction(META, "readwrite");
      tx.objectStore(META).put(value, key);
      await done(tx);
    });
  }

  /** Removes the cached copies, leaving only changes that haven't synced. */
  clearMeta(): Promise<void> {
    return this.run(async (db) => {
      const tx = db.transaction(META, "readwrite");
      tx.objectStore(META).clear();
      await done(tx);
    });
  }

  close() {
    this.closed = true;
    this.db.close();
  }
}

/** The connection is gone, rather than the data or the request being bad. */
function isConnectionError(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  // InvalidStateError: closed. UnknownError and AbortError: Safari losing its
  // storage process. A full disk (QuotaExceededError) isn't helped by this.
  return name === "InvalidStateError" || name === "UnknownError" || name === "AbortError";
}

/** Deletes a user's offline database (sign-out, account deletion). */
export function deleteOfflineDb(userId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return Promise.resolve();
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(offlineDbName(userId));
    // A blocked delete completes once the other tabs close the database.
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
}

/** Deletes every user's offline database on this device. */
export async function deleteAllOfflineDbs(): Promise<void> {
  if (!isIndexedDbAvailable() || typeof indexedDB.databases !== "function") return;
  const dbs = await indexedDB.databases();
  await Promise.all(
    dbs
      .map((db) => db.name)
      .filter((name): name is string => !!name?.startsWith(DB_PREFIX))
      .map((name) => deleteOfflineDb(name.slice(DB_PREFIX.length))),
  );
}

/**
 * Changes on this device that haven't reached their account, for whoever they
 * belong to: a plain count, shown on the sign-in screen after a session ends.
 */
export async function countAllPendingOps(): Promise<number> {
  if (!isIndexedDbAvailable() || typeof indexedDB.databases !== "function") return 0;
  const names = (await indexedDB.databases())
    .map((db) => db.name)
    .filter((name): name is string => !!name?.startsWith(DB_PREFIX));
  let total = 0;
  for (const name of names) {
    const db = await OfflineDb.open(name.slice(DB_PREFIX.length));
    try {
      total += (await db.readOps()).length;
    } finally {
      db.close();
    }
  }
  return total;
}
