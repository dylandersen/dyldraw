import { serializeAsJSON } from "@excalidraw/excalidraw";
import { loadFromBlob } from "@excalidraw/excalidraw/data/blob";
import { fileOpen, fileSave } from "@excalidraw/excalidraw/data/filesystem";
import { isInitializedImageElement } from "@excalidraw/element";
import { MIME_TYPES } from "@excalidraw/common";

import type { RestoredDataState } from "@excalidraw/excalidraw/data/restore";

import { LocalData } from "../data/LocalData";
import { nativePanels } from "../desktop/files";
import { IS_DESKTOP } from "../desktop/isDesktop";
import { store, boardsAtom } from "../workspace/state";
import { workspace } from "../workspace/Workspace";

import { createZip } from "./zip";

import type { LocalBoard } from "../workspace/types";

export const toFileName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|]+/g, " ")
    .trim()
    .slice(0, 80) || "Untitled";

const isAbort = (error: any) => error?.name === "AbortError";

const serializeBoard = async (board: LocalBoard) => {
  const elements = await workspace.readScene(board.id);
  const ids = elements
    .filter(isInitializedImageElement)
    .map((element) => element.fileId);
  const { loadedFiles } = await LocalData.fileStorage.getFiles(ids);
  return serializeAsJSON(
    elements,
    { viewBackgroundColor: board.background ?? undefined },
    Object.fromEntries(loadedFiles.map((file) => [file.id, file])),
    "local",
  );
};

export const downloadBoard = async (board: LocalBoard) => {
  try {
    await fileSave(
      new Blob([await serializeBoard(board)], { type: MIME_TYPES.excalidraw }),
      {
        name: toFileName(board.name),
        extension: "excalidraw",
        description: "Dyldraw file",
      },
    );
  } catch (error) {
    if (!isAbort(error)) {
      throw error;
    }
  }
};

/** @returns false if the person canceled */
export const saveBlob = async (blob: Blob, fileName: string) => {
  if (IS_DESKTOP) {
    // links can't download anything there
    try {
      await nativePanels.save(blob, { fileName, description: "Zip archive" });
      return true;
    } catch (error) {
      if (isAbort(error)) {
        return false;
      }
      throw error;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return true;
};

/**
 * One archive with a file for each board.
 *
 * @returns how many, or null if the person canceled
 */
export const downloadAllBoards = async () => {
  const boards = store.get(boardsAtom).filter((board) => !board.trashedAt);
  const taken = new Set<string>();
  const files: { name: string; data: string }[] = [];
  for (const board of boards) {
    const base = toFileName(board.name);
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) {
      name = `${base} ${i}`;
    }
    taken.add(name.toLowerCase());
    files.push({
      name: `${name}.excalidraw`,
      data: await serializeBoard(board),
    });
  }
  const day = new Date().toISOString().slice(0, 10);
  const isSaved = await saveBlob(createZip(files), `Dyldraw boards ${day}.zip`);
  return isSaved ? files.length : null;
};

/** Files are never opened "in place of" something: they become boards. */
export const openSceneAsBoard = (
  scene: Pick<RestoredDataState, "elements" | "appState" | "files">,
  fileName: string,
) =>
  workspace.createBoard({
    name: fileName.replace(/(\.excalidraw)?\.\w+$/, "").trim() || undefined,
    elements: scene.elements.filter((element) => !element.isDeleted),
    files: Object.values(scene.files ?? {}),
    background: scene.appState?.viewBackgroundColor ?? null,
  });

export const importFiles = async () => {
  let files: File[];
  try {
    files = await fileOpen({
      description: "Dyldraw or Excalidraw files",
      multiple: true,
    });
  } catch (error) {
    if (isAbort(error)) {
      return 0;
    }
    throw error;
  }
  let imported = 0;
  for (const file of files) {
    const scene = await loadFromBlob(file, null, null);
    await openSceneAsBoard(scene, file.name);
    imported++;
  }
  return imported;
};
