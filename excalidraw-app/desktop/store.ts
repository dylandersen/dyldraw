import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";

import {
  assembleScene,
  clearJournal,
  getPictureId,
  getSearchText,
} from "../workspace/storedScene";

import { bootBoards, bootScene, dropBoot } from "./boot";
import { call } from "./native";

import type { BoardVersion, LocalStore } from "../workspace/localStore";
import type { VersionStamp } from "../workspace/types";
import type { StoredRows } from "./boot";

/**
 * Everything on this Mac is in one SQLite file, which the native side looks
 * after (desktop/src-tauri). It takes the calls of a window one after the
 * other, in the order they were made.
 */

/** how much goes over at once; bigger strings would be felt while drawing */
const MAX_BATCH = 1_000_000;
/** …and how long packing it may take without a break, in ms */
const MAX_WORK = 8;

let isInHurry = false;
/** While the window closes, nobody is drawing who would notice. */
export const hurry = (on: boolean) => {
  isInHurry = on;
};

const pause = async () => {
  if (!isInHurry) {
    await new Promise<void>((resolve) => setTimeout(resolve));
  }
};

/** a big write that is still being handed over. What comes later has to wait */
let handover: Promise<unknown> | null = null;
const underWay = new Set<Promise<unknown>>();

/** `call`, but never ahead of a write that began earlier */
export const send = async <T = void>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> => {
  while (handover) {
    await handover.catch(() => {});
  }
  return call<T>(command, args);
};

const track = <T>(work: Promise<T>): Promise<T> => {
  underWay.add(work);
  const done = () => underWay.delete(work);
  work.then(done, done);
  return work;
};

export const write = (command: string, args: Record<string, unknown>) =>
  track(send(command, args));

/** Resolves when everything written so far is stored, or has failed. */
export const settled = async () => {
  while (underWay.size) {
    await Promise.allSettled(underWay);
  }
};

type ElementRecord = { element: ExcalidrawElement; acked: VersionStamp | null };

// half an emoji can't cross over
const wellFormed = (text: string | null) =>
  text && text.replace(/\p{Surrogate}/gu, "\ufffd");

const pack = ({ element, acked }: ElementRecord) => [
  element.id,
  JSON.stringify(element),
  acked && JSON.stringify(acked),
  wellFormed(getSearchText(element)),
  getPictureId(element),
];

/**
 * Nearly always that's a single call. A big drawing goes over in parts, with
 * breaks in between, and the cursor with the last one: it must not promise more
 * than what's stored.
 */
const writeElements = async (
  boardId: string,
  records: ElementRecord[],
  cursor: number | null,
) => {
  dropBoot();
  while (handover) {
    await handover.catch(() => {});
  }

  let index = 0;
  let deadline = performance.now() + MAX_WORK;
  let batch: ReturnType<typeof pack>[] = [];
  let size = 0;
  /** @returns whether the batch is complete */
  const fill = () => {
    while (index < records.length && size < MAX_BATCH) {
      if (batch.length % 32 === 31 && performance.now() > deadline) {
        return false;
      }
      const packed = pack(records[index++]);
      size += packed[1]!.length;
      batch.push(packed);
    }
    return true;
  };
  const sendBatch = () => {
    const isLast = index === records.length;
    const sent = call("store_write_elements", {
      boardId,
      records: batch,
      cursor: isLast ? cursor : null,
    });
    batch = [];
    size = 0;
    return sent;
  };

  let isComplete = fill();
  if (isComplete && index === records.length) {
    return sendBatch();
  }

  const rest = (async () => {
    for (;;) {
      if (isComplete) {
        await sendBatch();
        if (index === records.length) {
          return;
        }
      }
      await pause();
      deadline = performance.now() + MAX_WORK;
      isComplete = fill();
    }
  })();
  handover = rest;
  try {
    await rest;
  } finally {
    handover = null;
  }
};

const toBase64 = (data: Uint8Array) => {
  let binary = "";
  // in parts, as there's a limit on arguments
  for (let i = 0; i < data.length; i += 0x8000) {
    binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

const fromBase64 = (base64: string) =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

type StoredVersion = Omit<BoardVersion, "data"> & { data: string | null };

const toVersion = ({ data, ...version }: StoredVersion): BoardVersion => {
  if (data === null) {
    return version;
  }
  // together they can be megabytes, and mostly only one of them is looked at
  let decoded: Uint8Array | undefined;
  return {
    ...version,
    get data() {
      return (decoded ??= fromBase64(data));
    },
  };
};

export const desktopStore: LocalStore = {
  loadBoards: () => bootBoards(() => send("store_load_boards")),

  putBoards: (boards) =>
    write("store_put_boards", {
      boards: boards.map((board) => [board.id, JSON.stringify(board)]),
    }),

  deleteBoard: async (boardId) => {
    dropBoot();
    clearJournal(boardId);
    await write("store_delete_board", { boardId });
  },

  loadScene: async (boardId) => {
    const { rows, cursor } = await bootScene(boardId, () =>
      send<StoredRows>("store_load_scene", { boardId }),
    );
    const { scene, expired } = assembleScene(boardId, rows, cursor);
    if (expired.length) {
      void write("store_delete_elements", { boardId, ids: expired }).catch(
        () => {},
      );
    }
    return scene;
  },

  writeElements: (boardId, records, cursor) =>
    track(writeElements(boardId, records, cursor)),

  getReferencedFileIds: async () =>
    new Set(await send<FileId[]>("store_file_ids")),

  getTexts: async () =>
    new Map(Object.entries(await send<Record<string, string>>("store_texts"))),

  listVersions: async (boardId) =>
    (await send<StoredVersion[]>("store_list_versions", { boardId })).map(
      toVersion,
    ),

  putVersion: (version) =>
    write("store_put_version", {
      version: {
        ...version,
        data: version.data ? toBase64(version.data) : null,
      },
    }),

  deleteVersions: (boardId, times) =>
    write("store_delete_versions", { boardId, times }),

  get: async <T>(key: string) =>
    (await send<T | null>("store_kv_get", { key })) ?? undefined,

  set: (key, value) =>
    write("store_kv_set", { key, value: JSON.stringify(value) }),
};
