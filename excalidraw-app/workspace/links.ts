import { CaptureUpdateAction, reconcileElements } from "@excalidraw/excalidraw";
import { loadFromBlob } from "@excalidraw/excalidraw/data/blob";
import { parseLibraryTokensFromUrl } from "@excalidraw/excalidraw/data/library";
import { restoreElements } from "@excalidraw/excalidraw/data/restore";
import { isInitializedImageElement } from "@excalidraw/element";
import { getPublicHref } from "@excalidraw/common";

import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";

import { FIREBASE_STORAGE_PREFIXES } from "../app_constants";
import { getCollaborationLinkData, importFromBackend } from "../data";

import { getBoardIdFromUrl, workspace } from "./Workspace";

import type { CollabAPI } from "../collab/Collab";

/**
 * What a link can point to. Whatever it is becomes a board, so following a
 * link never replaces anything.
 *
 * - `#board=id`      one of the person's boards
 * - `#room=id,key`   a live session
 * - `#json=id,key`   a shared copy of a drawing
 * - `#url=address`   a file somewhere on the web
 */

const toast = (message: string) =>
  workspace.getAPI()?.setToast({ message, duration: 5000 });

const addSharedImages = async (
  linkId: string,
  key: string,
  elements: readonly ExcalidrawElement[],
) => {
  const ids = elements
    .filter(isInitializedImageElement)
    .map((element) => element.fileId);
  if (ids.length) {
    const { loadFilesFromFirebase } = await import("../data/firebase");
    const { loadedFiles } = await loadFilesFromFirebase(
      `${FIREBASE_STORAGE_PREFIXES.shareLinkFiles}/${linkId}`,
      key,
      ids,
    );
    workspace.getAPI()?.addFiles(loadedFiles);
  }
};

/** Turns a link into a board. Returns `null` if it isn't that kind of link. */
const importLinkedDrawing = async () => {
  const shared = window.location.hash.match(/^#json=([\w-]+),([\w-]+)$/);
  if (shared) {
    const [, linkId, key] = shared;
    const id = `s-${linkId}`;
    if (workspace.hasBoard(id)) {
      return { id, message: "This is your copy." };
    }
    const { elements, appState } = await importFromBackend(linkId, key);
    if (!elements) {
      return null;
    }
    const restored = restoreElements(elements, null, { repairBindings: true });
    await workspace.addBoardWith({
      id,
      elements: restored,
      background: appState?.viewBackgroundColor ?? null,
    });
    void addSharedImages(linkId, key, restored).catch(console.error);
    return { id, message: "Added to your boards" };
  }

  const external = window.location.hash.match(/^#url=(.*)$/);
  if (external) {
    try {
      const url = decodeURIComponent(external[1]);
      const response = await fetch(url);
      const scene = await loadFromBlob(await response.blob(), null, null);
      const fileName = url.split(/[?#]/)[0].split("/").pop() ?? "";
      const id = await workspace.addBoardWith({
        name: decodeURIComponent(fileName).replace(/\.\w+$/, "") || undefined,
        elements: scene.elements,
        files: Object.values(scene.files ?? {}),
        background: scene.appState?.viewBackgroundColor ?? null,
      });
      return { id, message: "Added to your boards" };
    } catch (error) {
      console.error(error);
      return { id: null, message: "Couldn't open the drawing at that address" };
    }
  }
  return null;
};

const mergeRoomScene = (
  local: readonly ExcalidrawElement[],
  remote: readonly ExcalidrawElement[],
  api: ExcalidrawImperativeAPI,
) =>
  reconcileElements(
    restoreElements(local, null),
    restoreElements(remote, null) as RemoteExcalidrawElement[],
    api.getAppState(),
  );

const joinRoom = async (
  room: { roomId: string; roomKey: string },
  collabAPI: CollabAPI,
  api: ExcalidrawImperativeAPI,
) => {
  const scene = await collabAPI.startCollaboration(room);
  const elements = mergeRoomScene(
    api.getSceneElementsIncludingDeleted(),
    scene?.elements ?? [],
    api,
  );
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER });
  if (scene?.scrollToContent) {
    api.scrollToContent(elements, { fitToContent: true, animate: false });
  }
  await fetchRoomImages(elements, collabAPI, api);
};

const fetchRoomImages = async (
  elements: readonly ExcalidrawElement[],
  collabAPI: CollabAPI,
  api: ExcalidrawImperativeAPI,
) => {
  const { loadedFiles } = await collabAPI.fetchImageFilesFromFirebase({
    elements,
    forceFetchFiles: true,
  });
  api.addFiles(loadedFiles);
};

/** The first thing on the canvas. */
export const loadFirstScene = async (
  collabAPI: CollabAPI | null,
  api: ExcalidrawImperativeAPI,
): Promise<ExcalidrawInitialDataState> => {
  const room = getCollaborationLinkData(window.location.href);
  if (room && collabAPI) {
    const local = await workspace.loadInitialScene({
      boardId: workspace.getRoomBoardId(room.roomId),
    });
    const elements = (local.elements ?? []) as ExcalidrawElement[];
    if (elements.length) {
      // show what we know, catch up with the others in the background
      window.setTimeout(() => void joinRoom(room, collabAPI, api));
      return local;
    }
    const scene = await collabAPI.startCollaboration(room);
    const merged = mergeRoomScene(
      api.getSceneElementsIncludingDeleted(),
      scene?.elements ?? [],
      api,
    );
    void fetchRoomImages(merged, collabAPI, api).catch(console.error);
    return { ...local, elements: merged, scrollToContent: true };
  }

  const imported = await workspace.ready().then(importLinkedDrawing);
  const scene = await workspace.loadInitialScene(
    imported?.id ? { boardId: imported.id } : {},
  );
  if (imported) {
    window.setTimeout(() => toast(imported.message), 400);
  }
  if (!parseLibraryTokensFromUrl() && !workspace.isWaitingForBoard()) {
    workspace.showBoardInUrl();
  }
  return scene;
};

/** The address changed while the app is open. */
export const followLink = async (
  collabAPI: CollabAPI | null,
  api: ExcalidrawImperativeAPI,
) => {
  if (parseLibraryTokensFromUrl()) {
    return;
  }
  const room = getCollaborationLinkData(window.location.href);
  if (room) {
    if (!collabAPI || collabAPI.getActiveRoomLink() === getPublicHref()) {
      return;
    }
    if (collabAPI.isCollaborating()) {
      collabAPI.stopCollaboration(false);
    }
    await workspace.createBoard({
      id: workspace.getRoomBoardId(room.roomId),
      keepUrl: true,
    });
    return joinRoom(room, collabAPI, api);
  }

  const boardId = getBoardIdFromUrl();
  if (boardId) {
    if (boardId === workspace.current?.id) {
      if (collabAPI?.isCollaborating()) {
        collabAPI.stopCollaboration(false);
      }
      return;
    }
    if (workspace.hasBoard(boardId)) {
      await workspace.openBoard(boardId, { keepUrl: true });
    } else if (!workspace.waitForBoard(boardId)) {
      toast("That board isn't in your account");
      workspace.showBoardInUrl();
    }
    return;
  }

  const imported = await importLinkedDrawing();
  if (imported?.id) {
    await workspace.openBoard(imported.id, { replaceUrl: true });
  } else {
    workspace.showBoardInUrl();
  }
  if (imported) {
    toast(imported.message);
  }
};
