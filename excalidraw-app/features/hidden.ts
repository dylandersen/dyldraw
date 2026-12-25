import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { bumpVersion, newElement } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import type { Point } from "./edit";

/**
 * Elements that nobody sees (`isHiddenElement`), for what belongs to a board
 * but not to the drawing. Whatever is in them syncs, works without a
 * connection and stays encrypted like everything else on the board.
 */
type API = ExcalidrawImperativeAPI;
type Data = Record<string, unknown>;

const update = (api: API, elements: readonly ExcalidrawElement[]) =>
  api.updateScene({
    elements,
    // undo is for the drawing
    captureUpdate: CaptureUpdateAction.NEVER,
  });

export const addHidden = (api: API, data: Data, { x, y }: Point) => {
  const element = newElement({
    type: "rectangle",
    x,
    y,
    width: 1,
    height: 1,
    opacity: 0,
    strokeColor: "transparent",
    locked: true,
    customData: data,
  });
  update(api, [...api.getSceneElementsIncludingDeleted(), element]);
  return element.id;
};

export const changeHidden = (api: API, id: string, data: Data, point?: Point) =>
  update(
    api,
    api.getSceneElementsIncludingDeleted().map((element) =>
      element.id === id
        ? bumpVersion({
            ...element,
            ...point,
            customData: { ...element.customData, ...data },
          } as ExcalidrawElement)
        : element,
    ),
  );

export const removeHidden = (api: API, ids: ReadonlySet<string>) =>
  update(
    api,
    api
      .getSceneElementsIncludingDeleted()
      .map((element) =>
        ids.has(element.id) && !element.isDeleted
          ? bumpVersion({ ...element, isDeleted: true })
          : element,
      ),
  );
