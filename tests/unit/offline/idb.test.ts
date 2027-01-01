import { afterEach, describe, expect, it, vi } from "vitest";
import { clearUserDeviceData } from "@/lib/offline/device-data";
import { OfflineDb } from "@/lib/offline/idb";

/** Just enough IndexedDB: connections over one shared store, that can die. */
function fakeIndexedDb() {
  const ops = new Map<string, { opId: string; seq: number }>();
  const cleared: boolean[] = [];
  const connections: Array<{ dead: Error | null }> = [];
  const request = <T,>(result: T) => {
    const r = { result, onsuccess: null as null | (() => void) };
    queueMicrotask(() => r.onsuccess?.());
    return r;
  };
  const open = () => {
    const connection = { dead: null as Error | null };
    connections.push(connection);
    return request({
      close: () => {},
      transaction: () => {
        if (connection.dead) throw connection.dead;
        const tx = { oncomplete: null as null | (() => void), objectStore: () => objectStore };
        setTimeout(() => tx.oncomplete?.(), 0);
        return tx;
      },
    });
  };
  const objectStore = {
    getAll: () => request([...ops.values()]),
    put: (op: { opId: string; seq: number }) => void ops.set(op.opId, op),
    delete: (id: string) => void ops.delete(id),
    clear: () => void cleared.push(true),
  };
  return { open, connections, ops, cleared };
}

const op = (opId: string, seq: number) => ({ opId, seq }) as never;
const named = (name: string) => Object.assign(new Error(name), { name });

afterEach(() => vi.unstubAllGlobals());

describe("OfflineDb", () => {
  it("reconnects when the browser has closed the connection", async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal("indexedDB", idb);
    const db = await OfflineDb.open("u1");
    await db.writeOps([], [op("a", 1)]);

    idb.connections[0].dead = named("InvalidStateError");
    await db.writeOps([op("a", 1)], [op("a", 1), op("b", 2)]);
    expect((await db.readOps()).map((o) => o.opId)).toEqual(["a", "b"]);
    expect(idb.connections).toHaveLength(2);
  });

  it("reports a full disk instead of retrying it", async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal("indexedDB", idb);
    const db = await OfflineDb.open("u1");
    idb.connections[0].dead = named("QuotaExceededError");
    await expect(db.writeOps([], [op("a", 1)])).rejects.toThrow("QuotaExceededError");
    expect(idb.connections).toHaveLength(1);
  });

  it("keeps only unsynced changes when signing out and keeping them", async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal("indexedDB", idb);
    vi.stubGlobal("localStorage", { length: 0, key: () => null, removeItem: () => {} });
    const db = await OfflineDb.open("u1");
    await db.writeOps([], [op("a", 1)]);
    await clearUserDeviceData("u1", { keepOutbox: true });
    expect(idb.cleared).toHaveLength(1);
    expect(await db.readOps()).toHaveLength(1);
  });

  it("stays closed once closed", async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal("indexedDB", idb);
    const db = await OfflineDb.open("u1");
    db.close();
    idb.connections[0].dead = named("InvalidStateError");
    await expect(db.readOps()).rejects.toThrow();
    expect(idb.connections).toHaveLength(1);
  });
});
