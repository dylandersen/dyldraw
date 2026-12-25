import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";

import type { LocalBoard, VersionStamp } from "./types";

/**
 * Everything on this device lives in IndexedDB:
 *
 * - no 5 MB limit, and nothing blocks the main thread like localStorage does
 * - one record per element, so moving a single shape in a board of ten
 *   thousand writes a single record
 */

const DB_NAME = "dyldraw";
const DB_VERSION = 1;

type ElementRow = {
  b: string;
  id: string;
  e: ExcalidrawElement;
  a: VersionStamp | null;
};

export interface BoardVersion {
  boardId: string;
  at: number;
  device: string;
  count: number;
  label: string | null;
  /**
   * Gzipped JSON of `{ elements, background }`. It stays in the cloud until it's
   * needed if another device kept this version.
   */
  data?: Uint8Array;
}

let dbPromise: Promise<IDBDatabase> | null = null;

const openDB = () => {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("boards", { keyPath: "id" });
        db.createObjectStore("elements", { keyPath: ["b", "id"] });
        db.createObjectStore("cursors", { keyPath: "b" });
        db.createObjectStore("versions", { keyPath: ["boardId", "at"] });
        db.createObjectStore("kv");
      };
      request.onsuccess = () => {
        const db = request.result;
        // let a newer version of the app in another tab upgrade
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Local database is blocked"));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
};

type StoreName = "boards" | "elements" | "cursors" | "versions" | "kv";

const transact = async <T>(
  stores: StoreName | StoreName[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => T | IDBRequest<T>,
): Promise<T> => {
  const db = await openDB();
  return new Promise<T>((resolve, reject) => {
    // "relaxed": don't wait for the disk to spin, the OS has our data
    const tx = db.transaction(stores, mode, { durability: "relaxed" });
    const result = run(tx);
    tx.oncomplete = () =>
      resolve(
        result && typeof result === "object" && "readyState" in result
          ? (result as IDBRequest<T>).result
          : (result as T),
      );
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Aborted"));
  });
};

const boardRange = (boardId: string) =>
  IDBKeyRange.bound([boardId], [boardId, []]);

/**
 * Edits from the very last moment before the tab closes. IndexedDB can't be
 * trusted to finish then, localStorage is synchronous.
 */
const JOURNAL_PREFIX = "dyldraw-journal:";
const MAX_JOURNAL_BYTES = 1_500_000;

export const writeJournal = (
  boardId: string,
  elements: readonly ExcalidrawElement[],
) => {
  if (!elements.length) {
    return;
  }
  try {
    const json = JSON.stringify(elements);
    if (json.length < MAX_JOURNAL_BYTES) {
      localStorage.setItem(JOURNAL_PREFIX + boardId, json);
    }
  } catch {
    // storage full or unavailable; IndexedDB most likely made it anyway
  }
};

const readJournal = (boardId: string): ExcalidrawElement[] => {
  try {
    const json = localStorage.getItem(JOURNAL_PREFIX + boardId);
    return json ? JSON.parse(json) : [];
  } catch {
    return [];
  }
};

export const clearJournal = (boardId: string) => {
  try {
    localStorage.removeItem(JOURNAL_PREFIX + boardId);
  } catch {
    // nothing to clear then
  }
};

const TOMBSTONE_LIFETIME = 7 * 24 * 60 * 60 * 1000;

export interface StoredScene {
  elements: ExcalidrawElement[];
  acked: Map<string, VersionStamp>;
  persisted: Map<string, VersionStamp>;
  cursor: number | null;
}

const byLayer = (a: ExcalidrawElement, b: ExcalidrawElement) => {
  if (a.index === b.index) {
    return a.id < b.id ? -1 : 1;
  }
  if (!a.index || !b.index) {
    return a.index ? -1 : 1;
  }
  return a.index < b.index ? -1 : 1;
};

export const localStore = {
  loadBoards: () =>
    transact<LocalBoard[]>("boards", "readonly", (tx) =>
      tx.objectStore("boards").getAll(),
    ),

  putBoards: (boards: readonly LocalBoard[]) =>
    transact("boards", "readwrite", (tx) => {
      const store = tx.objectStore("boards");
      boards.forEach((board) => store.put(board));
    }),

  deleteBoard: async (boardId: string) => {
    clearJournal(boardId);
    await transact(
      ["boards", "elements", "cursors", "versions", "kv"],
      "readwrite",
      (tx) => {
        tx.objectStore("boards").delete(boardId);
        tx.objectStore("elements").delete(boardRange(boardId));
        tx.objectStore("cursors").delete(boardId);
        tx.objectStore("versions").delete(boardRange(boardId));
        tx.objectStore("kv").delete(`preview:${boardId}`);
      },
    );
  },

  loadScene: async (boardId: string): Promise<StoredScene> => {
    const db = await openDB();
    const [rows, cursor] = await new Promise<[ElementRow[], number | null]>(
      (resolve, reject) => {
        const tx = db.transaction(["elements", "cursors"], "readonly");
        const rows = tx.objectStore("elements").getAll(boardRange(boardId));
        const cursor = tx.objectStore("cursors").get(boardId);
        tx.oncomplete = () =>
          resolve([rows.result, cursor.result?.cursor ?? null]);
        tx.onerror = () => reject(tx.error);
      },
    );

    const scene: StoredScene = {
      elements: [],
      acked: new Map(),
      persisted: new Map(),
      cursor,
    };
    const expired: string[] = [];
    const byId = new Map<string, number>();
    const horizon = Date.now() - TOMBSTONE_LIFETIME;

    for (const { id, e, a } of rows) {
      const confirmed = a && a[0] === e.version && a[1] === e.versionNonce;
      if (e.isDeleted && confirmed && e.updated < horizon) {
        expired.push(id);
        continue;
      }
      byId.set(id, scene.elements.push(e) - 1);
      scene.persisted.set(id, [e.version, e.versionNonce]);
      if (a) {
        scene.acked.set(id, a);
      }
    }

    // not `persisted`, so that the engine writes them properly right away
    for (const element of readJournal(boardId)) {
      const index = byId.get(element.id);
      if (index === undefined) {
        scene.elements.push(element);
      } else if (scene.elements[index].version < element.version) {
        scene.elements[index] = element;
      }
    }

    // rows come sorted by id, which says nothing about what's on top
    scene.elements.sort(byLayer);

    if (expired.length) {
      void transact("elements", "readwrite", (tx) => {
        const store = tx.objectStore("elements");
        expired.forEach((id) => store.delete([boardId, id]));
      }).catch(() => {});
    }
    return scene;
  },

  writeElements: (
    boardId: string,
    records: { element: ExcalidrawElement; acked: VersionStamp | null }[],
    cursor: number | null,
  ) =>
    transact(["elements", "cursors"], "readwrite", (tx) => {
      const store = tx.objectStore("elements");
      for (const { element, acked } of records) {
        const row: ElementRow = {
          b: boardId,
          id: element.id,
          e: element,
          a: acked,
        };
        store.put(row);
      }
      if (cursor !== null) {
        tx.objectStore("cursors").put({ b: boardId, cursor });
      }
    }),

  /** ids of images used by any board on this device */
  getReferencedFileIds: async (): Promise<Set<FileId>> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const ids = new Set<FileId>();
      const request = db
        .transaction("elements", "readonly")
        .objectStore("elements")
        .openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          return resolve(ids);
        }
        const { e } = cursor.value as ElementRow;
        if (e.type === "image" && e.fileId) {
          ids.add(e.fileId);
        }
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
  },

  /** everything written on each board, for searching */
  getTexts: async (): Promise<Map<string, string>> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const texts = new Map<string, string>();
      const request = db
        .transaction("elements", "readonly")
        .objectStore("elements")
        .openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          return resolve(texts);
        }
        const { b, e } = cursor.value as ElementRow;
        const text =
          e.type === "text"
            ? e.originalText
            : e.type === "frame" || e.type === "magicframe"
            ? e.name
            : null;
        if (text && !e.isDeleted) {
          texts.set(b, `${texts.get(b) ?? ""}\n${text.toLowerCase()}`);
        }
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
  },

  listVersions: (boardId: string) =>
    transact<BoardVersion[]>("versions", "readonly", (tx) =>
      tx.objectStore("versions").getAll(boardRange(boardId)),
    ),

  putVersion: (version: BoardVersion) =>
    transact("versions", "readwrite", (tx) => {
      tx.objectStore("versions").put(version);
    }),

  deleteVersions: (boardId: string, times: readonly number[]) =>
    transact("versions", "readwrite", (tx) => {
      const store = tx.objectStore("versions");
      times.forEach((at) => store.delete([boardId, at]));
    }),

  get: <T>(key: string) =>
    transact<T | undefined>("kv", "readonly", (tx) =>
      tx.objectStore("kv").get(key),
    ),

  set: (key: string, value: unknown) =>
    transact("kv", "readwrite", (tx) => {
      tx.objectStore("kv").put(value, key);
    }),
};
