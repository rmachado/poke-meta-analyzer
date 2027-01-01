import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzeResponse, RegulationId } from "../types";
import {
  SNAPSHOT_STORE_NAME,
  deletePersistedSnapshot,
  readPersistedSnapshot,
  resetSnapshotDbCache,
  writePersistedSnapshot,
} from "./snapshotStore";

function makeFakeIndexedDb() {
  const stores = new Map<string, Map<string, unknown>>();

  const makeRequest = <T,>(run: () => T) => {
    const req = {
      result: undefined as unknown as T,
      error: null as unknown,
      onsuccess: null as null | ((ev: Event) => void),
      onerror: null as null | ((ev: Event) => void),
      onupgradeneeded: null as null | ((ev: Event) => void),
      onblocked: null as null | ((ev: Event) => void),
    };
    queueMicrotask(() => {
      try {
        req.result = run();
        req.onsuccess?.(new Event("success"));
      } catch (err) {
        req.error = err;
        req.onerror?.(new Event("error"));
      }
    });
    return req;
  };

  const makeDb = () => ({
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore: (name: string) => {
      const map = new Map<string, unknown>();
      stores.set(name, map);
      return {};
    },
    close: () => {},
    onversionchange: null as null | (() => void),
    transaction: (name: string) => {
      const map = stores.get(name) ?? new Map<string, unknown>();
      stores.set(name, map);
      const tx = {
        oncomplete: null as null | (() => void),
        onerror: null as null | (() => void),
        onabort: null as null | (() => void),
        objectStore: () => ({
          get: (key: string) => makeRequest(() => map.get(key)),
          put: (value: { regulationId: string }) =>
            makeRequest(() => {
              map.set(value.regulationId, value);
              queueMicrotask(() => tx.oncomplete?.());
              return value.regulationId;
            }),
          delete: (key: string) =>
            makeRequest(() => {
              map.delete(key);
              queueMicrotask(() => tx.oncomplete?.());
              return undefined;
            }),
        }),
      };
      return tx;
    },
  });

  return {
    stores,
    indexedDB: {
      open: () => {
        const req = {
          result: makeDb(),
          onsuccess: null as null | ((ev: Event) => void),
          onerror: null as null | ((ev: Event) => void),
          onupgradeneeded: null as null | ((ev: Event) => void),
          onblocked: null as null | ((ev: Event) => void),
        };
        queueMicrotask(() => {
          if (!stores.has(SNAPSHOT_STORE_NAME)) {
            req.onupgradeneeded?.(new Event("upgradeneeded"));
          }
          req.onsuccess?.(new Event("success"));
        });
        return req;
      },
    },
  };
}

function makeSnapshot(regulationId: RegulationId, summary: string): AnalyzeResponse {
  return {
    regulationId,
    threatModel: {
      regulationId,
      sourceSummary: summary,
      totalTeams: 10,
      threats: [],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2027-01-01T00:00:00.000Z",
    },
    counterMatrix: {
      regulationId,
      poolSize: 0,
      threats: [],
      generatedAt: "2027-01-01T00:00:00.000Z",
    },
  };
}

const isValid = (value: unknown, expectedReg: RegulationId): value is AnalyzeResponse => {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as AnalyzeResponse).regulationId === expectedReg
  );
};

describe("snapshotStore (IndexedDB per-regulation persistence)", () => {
  beforeEach(() => {
    resetSnapshotDbCache();
    const fake = makeFakeIndexedDb();
    vi.stubGlobal("indexedDB", fake.indexedDB);
  });

  afterEach(() => {
    resetSnapshotDbCache();
    vi.unstubAllGlobals();
  });

  it("stores one independent snapshot per regulationId and deletes only the target regulation", async () => {
    const md = makeSnapshot("m-d", "Smogon M-D");
    const mc = makeSnapshot("m-c", "LabMaus M-C");

    await writePersistedSnapshot(md);
    await writePersistedSnapshot(mc);

    expect((await readPersistedSnapshot("m-d", isValid))?.threatModel.sourceSummary).toBe(
      "Smogon M-D",
    );
    expect((await readPersistedSnapshot("m-c", isValid))?.threatModel.sourceSummary).toBe(
      "LabMaus M-C",
    );

    // Overwriting m-d replaces only m-d
    await writePersistedSnapshot(makeSnapshot("m-d", "Munchstats M-D"));
    expect((await readPersistedSnapshot("m-d", isValid))?.threatModel.sourceSummary).toBe(
      "Munchstats M-D",
    );
    expect((await readPersistedSnapshot("m-c", isValid))?.threatModel.sourceSummary).toBe(
      "LabMaus M-C",
    );

    // Deleting m-d preserves m-c
    await deletePersistedSnapshot("m-d");
    expect(await readPersistedSnapshot("m-d", isValid)).toBeNull();
    expect((await readPersistedSnapshot("m-c", isValid))?.threatModel.sourceSummary).toBe(
      "LabMaus M-C",
    );
  });

  it("returns null gracefully when indexedDB is unavailable", async () => {
    resetSnapshotDbCache();
    vi.stubGlobal("indexedDB", undefined);

    await expect(writePersistedSnapshot(makeSnapshot("m-d", "No IDB"))).resolves.toBeUndefined();
    await expect(readPersistedSnapshot("m-d", isValid)).resolves.toBeNull();
    await expect(deletePersistedSnapshot("m-d")).resolves.toBeUndefined();
  });
});
