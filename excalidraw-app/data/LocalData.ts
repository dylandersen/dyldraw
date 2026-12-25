/**
 * Pictures, the library and editor settings on this device. Boards live in
 * ../workspace/localStore.ts.
 */

import { clearAppStateForLocalStorage } from "@excalidraw/excalidraw/appState";
import {
  CANVAS_SEARCH_TAB,
  DEFAULT_SIDEBAR,
  debounce,
} from "@excalidraw/common";
import {
  createStore,
  entries,
  del,
  getMany,
  set,
  setMany,
  get,
} from "idb-keyval";

import type { LibraryPersistedData } from "@excalidraw/excalidraw/data/library";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { FileId } from "@excalidraw/element/types";
import type { AppState, BinaryFileData } from "@excalidraw/excalidraw/types";
import type { MaybePromise } from "@excalidraw/common/utility-types";

import { SAVE_SETTINGS_TIMEOUT, STORAGE_KEYS } from "../app_constants";
import { IS_DESKTOP } from "../desktop/isDesktop";
import { libraryStore, pictureStore } from "../desktop/files";

import { FileManager } from "./FileManager";

// creating it opens the database already, which the Mac app doesn't have
const filesStore = IS_DESKTOP ? null! : createStore("files-db", "files-store");

const loadFiles = (ids: FileId[]) =>
  IS_DESKTOP
    ? pictureStore.load(ids)
    : getMany<BinaryFileData | undefined>(ids, filesStore);

const saveFile = (id: FileId, file: BinaryFileData) =>
  IS_DESKTOP ? pictureStore.save(id, file) : set(id, file, filesStore);

class LocalFileManager extends FileManager {
  clearObsoleteFiles = async (opts: { currentFileIds: FileId[] }) => {
    if (IS_DESKTOP) {
      return pictureStore.tidy(opts.currentFileIds);
    }
    await entries(filesStore).then((entries) => {
      for (const [id, imageData] of entries as [FileId, BinaryFileData][]) {
        // if image is unused (not on canvas) & is older than 1 day, delete it
        // from storage. We check `lastRetrieved` we care about the last time
        // the image was used (loaded on canvas), not when it was initially
        // created.
        if (
          (!imageData.lastRetrieved ||
            Date.now() - imageData.lastRetrieved > 24 * 3600 * 1000) &&
          !opts.currentFileIds.includes(id as FileId)
        ) {
          del(id, filesStore);
        }
      }
    });
  };
}

/**
 * Remembers tools, colors and settings of this device. The drawings
 * themselves are taken care of by the workspace.
 */
const saveEditorSettings = (appState: AppState) => {
  try {
    const settings = clearAppStateForLocalStorage(appState);
    if (
      settings.openSidebar?.name === DEFAULT_SIDEBAR.name &&
      settings.openSidebar.tab === CANVAS_SEARCH_TAB
    ) {
      settings.openSidebar = null;
    }
    const json = JSON.stringify(settings);
    if (json !== lastSettings) {
      lastSettings = json;
      localStorage.setItem(STORAGE_KEYS.LOCAL_STORAGE_APP_STATE, json);
    }
  } catch (error: any) {
    // Unable to access window.localStorage
    console.error(error);
  }
};
let lastSettings = "";

export class LocalData {
  static saveSettings = debounce(
    (appState: AppState) => saveEditorSettings(appState),
    SAVE_SETTINGS_TIMEOUT,
  );

  static fileStorage = new LocalFileManager({
    getFiles(ids) {
      return loadFiles(ids).then(
        async (filesData: (BinaryFileData | undefined)[]) => {
          const loadedFiles: BinaryFileData[] = [];
          const erroredFiles = new Map<FileId, true>();

          const filesToSave: [FileId, BinaryFileData][] = [];

          filesData.forEach((data, index) => {
            const id = ids[index];
            if (data) {
              const _data: BinaryFileData = {
                ...data,
                lastRetrieved: Date.now(),
              };
              filesToSave.push([id, _data]);
              loadedFiles.push(_data);
            } else {
              erroredFiles.set(id, true);
            }
          });

          if (IS_DESKTOP) {
            // reading them was noted already
            return { loadedFiles, erroredFiles };
          }

          try {
            // save loaded files back to storage with updated `lastRetrieved`
            setMany(filesToSave, filesStore);
          } catch (error) {
            console.warn(error);
          }

          return { loadedFiles, erroredFiles };
        },
      );
    },
    async saveFiles({ addedFiles }) {
      const savedFiles = new Map<FileId, BinaryFileData>();
      const erroredFiles = new Map<FileId, BinaryFileData>();

      await Promise.all(
        [...addedFiles].map(async ([id, fileData]) => {
          try {
            await saveFile(id, fileData);
            savedFiles.set(id, fileData);
          } catch (error: any) {
            console.error(error);
            erroredFiles.set(id, fileData);
          }
        }),
      );

      return { savedFiles, erroredFiles };
    },
  });
}
export class LibraryIndexedDBAdapter {
  /** IndexedDB database and store name */
  private static idb_name = STORAGE_KEYS.IDB_LIBRARY;
  /** library data store key */
  private static key = "libraryData";

  private static store = IS_DESKTOP
    ? null!
    : createStore(
        `${LibraryIndexedDBAdapter.idb_name}-db`,
        `${LibraryIndexedDBAdapter.idb_name}-store`,
      );

  static async load() {
    if (IS_DESKTOP) {
      return libraryStore.load();
    }
    const IDBData = await get<LibraryPersistedData>(
      LibraryIndexedDBAdapter.key,
      LibraryIndexedDBAdapter.store,
    );

    return IDBData || null;
  }

  static save(data: LibraryPersistedData): MaybePromise<void> {
    if (IS_DESKTOP) {
      return libraryStore.save(data);
    }
    return set(
      LibraryIndexedDBAdapter.key,
      data,
      LibraryIndexedDBAdapter.store,
    );
  }
}

/** LS Adapter used only for migrating LS library data
 * to indexedDB */
export class LibraryLocalStorageMigrationAdapter {
  static load() {
    const LSData = localStorage.getItem(
      STORAGE_KEYS.__LEGACY_LOCAL_STORAGE_LIBRARY,
    );
    if (LSData != null) {
      const libraryItems: ImportedDataState["libraryItems"] =
        JSON.parse(LSData);
      if (libraryItems) {
        return { libraryItems };
      }
    }
    return null;
  }
  static clear() {
    localStorage.removeItem(STORAGE_KEYS.__LEGACY_LOCAL_STORAGE_LIBRARY);
  }
}
