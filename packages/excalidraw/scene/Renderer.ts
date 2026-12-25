import { getElementBounds, isHiddenElement } from "@excalidraw/element";

import {
  memoize,
  toBrandedType,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";

import type {
  ExcalidrawElement,
  NonDeletedElementsMap,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { renderStaticSceneThrottled } from "../renderer/staticScene";

import type { RenderableElementsMap } from "./types";

import type { AppState } from "../types";

/**
 * Strokes, arrowheads and link icons reach past an element's bounds, so
 * elements just outside of the view are painted too.
 */
const OVERFLOW_IN_SCENE = 24;
const OVERFLOW_ON_SCREEN = 24;

type Viewport = Pick<
  AppState,
  | "zoom"
  | "offsetLeft"
  | "offsetTop"
  | "scrollX"
  | "scrollY"
  | "height"
  | "width"
>;

const getVisibleCanvasElements = (
  elementsMap: NonDeletedElementsMap,
  viewport: Viewport,
) => {
  const { offsetLeft, offsetTop, width, height, zoom } = viewport;
  const overflow = OVERFLOW_IN_SCENE + OVERFLOW_ON_SCREEN / zoom.value;
  const start = viewportCoordsToSceneCoords(
    { clientX: offsetLeft, clientY: offsetTop },
    viewport,
  );
  const end = viewportCoordsToSceneCoords(
    { clientX: offsetLeft + width, clientY: offsetTop + height },
    viewport,
  );

  const visibleElements: NonDeletedExcalidrawElement[] = [];
  const paintedElements: NonDeletedExcalidrawElement[] = [];
  for (const element of elementsMap.values()) {
    const [x1, y1, x2, y2] = getElementBounds(element, elementsMap);
    if (
      x1 <= end.x + overflow &&
      y1 <= end.y + overflow &&
      x2 >= start.x - overflow &&
      y2 >= start.y - overflow
    ) {
      paintedElements.push(element);
      if (x1 <= end.x && y1 <= end.y && x2 >= start.x && y2 >= start.y) {
        visibleElements.push(element);
      }
    }
  }
  return { visibleElements, paintedElements } as {
    visibleElements: readonly NonDeletedExcalidrawElement[];
    /** the visible ones and those whose edges might be */
    paintedElements: readonly NonDeletedExcalidrawElement[];
  };
};

export class Renderer {
  private scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /** it's the same while panning and zooming, and that has to be quick */
  private getElementsMap = memoize(
    ({
      elements,
      editingTextElement,
      newElementId,
    }: {
      elements: readonly NonDeletedExcalidrawElement[];
      editingTextElement: AppState["editingTextElement"];
      newElementId: ExcalidrawElement["id"] | undefined;
      // cache-invalidation nonce
      sceneNonce: ReturnType<InstanceType<typeof Scene>["getSceneNonce"]>;
    }) => {
      const elementsMap = toBrandedType<RenderableElementsMap>(new Map());

      for (const element of elements) {
        if (newElementId === element.id || isHiddenElement(element)) {
          continue;
        }

        // we don't want to render text element that's being currently edited
        // (it's rendered on remote only)
        if (
          !editingTextElement ||
          editingTextElement.type !== "text" ||
          element.id !== editingTextElement.id
        ) {
          elementsMap.set(element.id, element);
        }
      }
      return elementsMap;
    },
  );

  public getRenderableElements = memoize(
    ({
      editingTextElement,
      newElementId,
      sceneNonce,
      ...viewport
    }: Viewport & {
      editingTextElement: AppState["editingTextElement"];
      /** note: first render of newElement will always bust the cache
       * (we'd have to prefilter elements outside of this function) */
      newElementId: ExcalidrawElement["id"] | undefined;
      // cache-invalidation nonce
      sceneNonce: ReturnType<InstanceType<typeof Scene>["getSceneNonce"]>;
    }) => {
      const elementsMap = this.getElementsMap({
        elements: this.scene.getNonDeletedElements(),
        editingTextElement,
        newElementId,
        sceneNonce,
      });

      return {
        elementsMap,
        ...getVisibleCanvasElements(elementsMap, viewport),
      };
    },
  );

  // NOTE Doesn't destroy everything (scene, rc, etc.) because it may not be
  // safe to break TS contract here (for upstream cases)
  public destroy() {
    renderStaticSceneThrottled.cancel();
    this.getRenderableElements.clear();
    this.getElementsMap.clear();
  }
}
