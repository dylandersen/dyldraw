import { getMimeType } from "@excalidraw/excalidraw/data/blob";
import { AbortError } from "@excalidraw/excalidraw/errors";

import type { FileSystemAdapter } from "@excalidraw/excalidraw/data/filesystem";
import type { LibraryPersistedData } from "@excalidraw/excalidraw/data/library";
import type { FileId } from "@excalidraw/element/types";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";

import { call } from "./native";
import { send, write } from "./store";

/** The Mac's own panels, instead of a file input and a download. */
export const nativePanels: FileSystemAdapter = {
  open: async ({ extensions = [], multiple, description }) => {
    const picked = await call<{ name: string; base64: string }[]>(
      "pick_files",
      {
        extensions: extensions.map((extension) => extension.replace(".", "")),
        multiple,
        description,
      },
    );
    if (!picked.length) {
      throw new AbortError();
    }
    return picked.map(
      ({ name, base64 }) =>
        new File(
          [Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))],
          name,
          { type: getMimeType(name) },
        ),
    );
  },

  save: async (blob, { fileName, description }) => {
    const bytes = new Uint8Array(await (await blob).arrayBuffer());
    const isSaved = await call<boolean>("save_file", bytes, {
      headers: {
        // headers can't have everything a name can
        "x-name": encodeURIComponent(fileName),
        "x-description": encodeURIComponent(description),
      },
    });
    if (!isSaved) {
      throw new AbortError();
    }
  },
};

const UNUSED_AFTER = 24 * 60 * 60 * 1000;

/** Pictures on boards, see data/LocalData.ts. */
export const pictureStore = {
  /** in the same order, with gaps for the ones that aren't here */
  load: async (ids: readonly FileId[]) => {
    const files = await send<BinaryFileData[]>("store_files_get", { ids });
    const byId = new Map(files.map((file) => [file.id, file]));
    return ids.map((id) => byId.get(id));
  },

  save: (id: FileId, file: BinaryFileData) =>
    write("store_files_put", { id, json: JSON.stringify(file) }),

  /** Deletes what no board uses, and nobody has looked at for a day. */
  tidy: async (used: readonly FileId[]) => {
    const isUsed = new Set(used);
    const files = await send<{ id: FileId; lastRetrieved: number | null }[]>(
      "store_files_list",
    );
    const ids = files
      .filter(
        ({ id, lastRetrieved }) =>
          !isUsed.has(id) &&
          (!lastRetrieved || Date.now() - lastRetrieved > UNUSED_AFTER),
      )
      .map(({ id }) => id);
    if (ids.length) {
      await write("store_files_delete", { ids });
    }
  },
};

const LIBRARY_KEY = "library";

/** The shapes in the library, see data/LocalData.ts. */
export const libraryStore = {
  load: () =>
    send<LibraryPersistedData | null>("store_kv_get", { key: LIBRARY_KEY }),
  save: (data: LibraryPersistedData) =>
    write("store_kv_set", { key: LIBRARY_KEY, value: JSON.stringify(data) }),
};
