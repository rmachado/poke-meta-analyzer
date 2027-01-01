import type { AnalyzeResponse, RegulationId } from "../types";

export const SNAPSHOT_DB_NAME = "pma.meta_snapshots.v1";
export const SNAPSHOT_STORE_NAME = "snapshots";
const SNAPSHOT_DB_VERSION = 1;

interface StoredSnapshotRecord {
  regulationId: RegulationId;
  snapshot: AnalyzeResponse;
  savedAt: number;
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openSnapshotDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(SNAPSHOT_DB_NAME, SNAPSHOT_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
          db.createObjectStore(SNAPSHOT_STORE_NAME, { keyPath: "regulationId" });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

/** Reset cached DB handle (used in tests). */
export function resetSnapshotDbCache(): void {
  dbPromise = null;
}

/** Read the full persisted meta snapshot for a specific regulation from IndexedDB. */
export async function readPersistedSnapshot(
  regulationId: RegulationId,
  validate: (value: unknown, expectedReg: RegulationId) => value is AnalyzeResponse,
): Promise<AnalyzeResponse | null> {
  const db = await openSnapshotDb();
  if (!db) return null;

  return new Promise<AnalyzeResponse | null>((resolve) => {
    try {
      const tx = db.transaction(SNAPSHOT_STORE_NAME, "readonly");
      const store = tx.objectStore(SNAPSHOT_STORE_NAME);
      const req = store.get(regulationId);

      req.onsuccess = () => {
        const record = req.result as Partial<StoredSnapshotRecord> | undefined;
        if (record && validate(record.snapshot, regulationId)) {
          resolve(record.snapshot);
        } else {
          resolve(null);
        }
      };

      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Persist a full meta snapshot in IndexedDB, keyed 1:1 by `regulationId`. */
export async function writePersistedSnapshot(snapshot: AnalyzeResponse): Promise<void> {
  const db = await openSnapshotDb();
  if (!db) return;

  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(SNAPSHOT_STORE_NAME, "readwrite");
      const store = tx.objectStore(SNAPSHOT_STORE_NAME);
      const record: StoredSnapshotRecord = {
        regulationId: snapshot.regulationId,
        snapshot,
        savedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Delete the persisted meta snapshot for a single regulation from IndexedDB. */
export async function deletePersistedSnapshot(regulationId: RegulationId): Promise<void> {
  const db = await openSnapshotDb();
  if (!db) return;

  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(SNAPSHOT_STORE_NAME, "readwrite");
      const store = tx.objectStore(SNAPSHOT_STORE_NAME);
      store.delete(regulationId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
