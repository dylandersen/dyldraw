import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";

import type { VersionStamp } from "./types";

/** What a board's elements are like in storage, whichever that is. */
export interface StoredElement {
  id: string;
  e: ExcalidrawElement;
  a: VersionStamp | null;
}

export interface StoredScene {
  elements: ExcalidrawElement[];
  acked: Map<string, VersionStamp>;
  persisted: Map<string, VersionStamp>;
  cursor: number | null;
}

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

const byLayer = (a: ExcalidrawElement, b: ExcalidrawElement) => {
  if (a.index === b.index) {
    return a.id < b.id ? -1 : 1;
  }
  if (!a.index || !b.index) {
    return a.index ? -1 : 1;
  }
  return a.index < b.index ? -1 : 1;
};

/** Also returns what was deleted so long ago that it can be forgotten. */
export const assembleScene = (
  boardId: string,
  rows: readonly StoredElement[],
  cursor: number | null,
): { scene: StoredScene; expired: string[] } => {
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
  return { scene, expired };
};

/** What searching looks at. */
export const getSearchText = (element: ExcalidrawElement): string | null => {
  const text = element.isDeleted
    ? null
    : element.type === "text"
    ? element.originalText
    : element.type === "frame" || element.type === "magicframe"
    ? element.name
    : null;
  return text ? text.toLowerCase() : null;
};

/** The picture it needs, also once it's deleted: that can be undone. */
export const getPictureId = (element: ExcalidrawElement): FileId | null =>
  (element.type === "image" && element.fileId) || null;
