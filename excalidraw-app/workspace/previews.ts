import { exportToCanvas } from "@excalidraw/excalidraw";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";

import { localStore } from "./localStore";
import { previewsAtom, store } from "./state";

import type { CloudHandle } from "./versions";

const PREVIEW_SIZE = 480;

export const publishPreview = (boardId: string, dataURL: string) => {
  store.set(previewsAtom, (previews) =>
    previews[boardId] === dataURL
      ? previews
      : { ...previews, [boardId]: dataURL },
  );
};

export const renderPreview = async (
  boardId: string,
  scene: {
    elements: readonly NonDeletedExcalidrawElement[];
    background: string;
    files: BinaryFiles;
  },
) => {
  if (!scene.elements.length) {
    publishPreview(boardId, "");
    await localStore.set(`preview:${boardId}`, "");
    return "";
  }
  const canvas = await exportToCanvas({
    elements: scene.elements,
    appState: {
      exportBackground: true,
      viewBackgroundColor: scene.background,
      exportWithDarkMode: false,
    },
    files: scene.files,
    exportPadding: 24,
    maxWidthOrHeight: PREVIEW_SIZE,
  });
  const dataURL = canvas.toDataURL("image/webp", 0.82);
  publishPreview(boardId, dataURL);
  await localStore.set(`preview:${boardId}`, dataURL);
  return dataURL;
};

const requested = new Set<string>();

/** Called when a board card scrolls into view. */
export const requestPreview = async (
  boardId: string,
  cloud: CloudHandle,
  updatedAt: number,
) => {
  const key = `${boardId}:${updatedAt}`;
  if (requested.has(key)) {
    return;
  }
  requested.add(key);
  const local = await localStore
    .get<string>(`preview:${boardId}`)
    .catch(() => undefined);
  if (local) {
    publishPreview(boardId, local);
  }
  if (cloud) {
    try {
      const remote = await cloud.api.loadPreview(cloud.uid, boardId);
      if (remote && remote !== local) {
        publishPreview(boardId, remote);
        await localStore.set(`preview:${boardId}`, remote);
      }
    } catch {
      requested.delete(key);
    }
  }
};
