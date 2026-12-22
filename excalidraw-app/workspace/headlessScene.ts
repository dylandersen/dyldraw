import { isInvisiblySmallElement } from "@excalidraw/element";
import { randomInteger } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import type { SceneAdapter } from "./BoardSyncEngine";

const NONE: ReadonlySet<string> = new Set();

/** Lets a board sync in the background without being open in the editor. */
export const createHeadlessScene = (
  initial: readonly ExcalidrawElement[],
): SceneAdapter => {
  const elements = new Map(
    initial.map((element) => [element.id, element as OrderedExcalidrawElement]),
  );
  return {
    getElements: () => [...elements.values()],
    getElementsMap: () => elements,
    getBusyIds: () => NONE,
    isSyncable: (element) => !isInvisiblySmallElement(element),
    applyRemote: (records) => {
      for (const { id, deleted, element, version, nonce } of records) {
        const local = elements.get(id);
        if (element) {
          elements.set(id, element as OrderedExcalidrawElement);
        } else if (deleted && local) {
          elements.set(id, {
            ...local,
            isDeleted: true,
            version,
            versionNonce: nonce,
            updated: Date.now(),
          });
        }
      }
    },
    bumpAbove: (element, version) => {
      elements.set(element.id, {
        ...element,
        version: version + 1,
        versionNonce: randomInteger(),
      });
    },
  };
};
