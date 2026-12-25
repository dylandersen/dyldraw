import {
  applyDarkModeFilter,
  FRAME_STYLE,
  THEME,
  isShallowEqual,
  throttleRAF,
} from "@excalidraw/common";
import { isElementLink } from "@excalidraw/element";
import { createPlaceholderEmbeddableLabel } from "@excalidraw/element";
import { getBoundTextElement } from "@excalidraw/element";
import {
  isEmbeddableElement,
  isIframeLikeElement,
  isTextElement,
} from "@excalidraw/element";
import {
  elementOverlapsWithFrame,
  getTargetFrame,
  shouldApplyFrameClip,
} from "@excalidraw/element";

import { renderElement } from "@excalidraw/element";

import {
  getElementAbsoluteCoords,
  getElementBounds,
} from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import {
  EXTERNAL_LINK_IMG,
  ELEMENT_LINK_IMG,
  getLinkHandleFromCoords,
} from "../components/hyperlink/helpers";

import { paintCanvasPattern } from "../scene/canvasPattern";

import { bootstrapCanvas, getNormalizedCanvasDimensions } from "./helpers";

import type {
  StaticCanvasRenderConfig,
  StaticSceneRenderConfig,
} from "../scene/types";
import type { StaticCanvasAppState, Zoom } from "../types";

const GridLineColor = {
  [THEME.LIGHT]: {
    bold: "#dddddd",
    regular: "#e5e5e5",
  },
  [THEME.DARK]: {
    bold: applyDarkModeFilter("#dddddd"),
    regular: applyDarkModeFilter("#e5e5e5"),
  },
} as const;

const strokeGrid = (
  context: CanvasRenderingContext2D,
  /** grid cell pixel size */
  gridSize: number,
  /** setting to 1 will disble bold lines */
  gridStep: number,
  scrollX: number,
  scrollY: number,
  zoom: Zoom,
  theme: StaticCanvasRenderConfig["theme"],
  width: number,
  height: number,
) => {
  const offsetX = (scrollX % gridSize) - gridSize;
  const offsetY = (scrollY % gridSize) - gridSize;

  const actualGridSize = gridSize * zoom.value;

  const spaceWidth = 1 / zoom.value;

  context.save();

  // Offset rendering by 0.5 to ensure that 1px wide lines are crisp.
  // We only do this when zoomed to 100% because otherwise the offset is
  // fractional, and also visibly offsets the elements.
  // We also do this per-axis, as each axis may already be offset by 0.5.
  if (zoom.value === 1) {
    context.translate(offsetX % 1 ? 0 : 0.5, offsetY % 1 ? 0 : 0.5);
  }

  // vertical lines
  for (let x = offsetX; x < offsetX + width + gridSize * 2; x += gridSize) {
    const isBold =
      gridStep > 1 && Math.round(x - scrollX) % (gridStep * gridSize) === 0;
    // don't render regular lines when zoomed out and they're barely visible
    if (!isBold && actualGridSize < 10) {
      continue;
    }

    const lineWidth = Math.min(1 / zoom.value, isBold ? 4 : 1);
    context.lineWidth = lineWidth;
    const lineDash = [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];

    context.beginPath();
    context.setLineDash(isBold ? [] : lineDash);
    context.strokeStyle = isBold
      ? GridLineColor[theme].bold
      : GridLineColor[theme].regular;
    context.moveTo(x, offsetY - gridSize);
    context.lineTo(x, Math.ceil(offsetY + height + gridSize * 2));
    context.stroke();
  }

  for (let y = offsetY; y < offsetY + height + gridSize * 2; y += gridSize) {
    const isBold =
      gridStep > 1 && Math.round(y - scrollY) % (gridStep * gridSize) === 0;
    if (!isBold && actualGridSize < 10) {
      continue;
    }

    const lineWidth = Math.min(1 / zoom.value, isBold ? 4 : 1);
    context.lineWidth = lineWidth;
    const lineDash = [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];

    context.beginPath();
    context.setLineDash(isBold ? [] : lineDash);
    context.strokeStyle = isBold
      ? GridLineColor[theme].bold
      : GridLineColor[theme].regular;
    context.moveTo(offsetX - gridSize, y);
    context.lineTo(Math.ceil(offsetX + width + gridSize * 2), y);
    context.stroke();
  }
  context.restore();
};

export const frameClip = (
  frame: ExcalidrawFrameLikeElement,
  context: CanvasRenderingContext2D,
  renderConfig: StaticCanvasRenderConfig,
  appState: StaticCanvasAppState,
) => {
  context.translate(frame.x + appState.scrollX, frame.y + appState.scrollY);
  context.beginPath();
  if (context.roundRect) {
    context.roundRect(
      0,
      0,
      frame.width,
      frame.height,
      FRAME_STYLE.radius / appState.zoom.value,
    );
  } else {
    context.rect(0, 0, frame.width, frame.height);
  }
  context.clip();
  context.translate(
    -(frame.x + appState.scrollX),
    -(frame.y + appState.scrollY),
  );
};

type LinkIconCanvas = HTMLCanvasElement & { zoom: number };

const linkIconCanvasCache: {
  regularLink: LinkIconCanvas | null;
  elementLink: LinkIconCanvas | null;
} = {
  regularLink: null,
  elementLink: null,
};

const renderLinkIcon = (
  element: NonDeletedExcalidrawElement,
  context: CanvasRenderingContext2D,
  appState: StaticCanvasAppState,
  elementsMap: ElementsMap,
) => {
  if (element.link && !appState.selectedElementIds[element.id]) {
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
    const [x, y, width, height] = getLinkHandleFromCoords(
      [x1, y1, x2, y2],
      element.angle,
      appState,
    );
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    context.save();
    context.translate(appState.scrollX + centerX, appState.scrollY + centerY);
    context.rotate(element.angle);

    const canvasKey = isElementLink(element.link)
      ? "elementLink"
      : "regularLink";

    let linkCanvas = linkIconCanvasCache[canvasKey];

    if (!linkCanvas || linkCanvas.zoom !== appState.zoom.value) {
      linkCanvas = Object.assign(document.createElement("canvas"), {
        zoom: appState.zoom.value,
      });
      linkCanvas.width = width * window.devicePixelRatio * appState.zoom.value;
      linkCanvas.height =
        height * window.devicePixelRatio * appState.zoom.value;
      linkIconCanvasCache[canvasKey] = linkCanvas;

      const linkCanvasCacheContext = linkCanvas.getContext("2d")!;
      linkCanvasCacheContext.scale(
        window.devicePixelRatio * appState.zoom.value,
        window.devicePixelRatio * appState.zoom.value,
      );
      linkCanvasCacheContext.fillStyle = appState.viewBackgroundColor || "#fff";
      linkCanvasCacheContext.fillRect(0, 0, width, height);

      if (canvasKey === "elementLink") {
        linkCanvasCacheContext.drawImage(ELEMENT_LINK_IMG, 0, 0, width, height);
      } else {
        linkCanvasCacheContext.drawImage(
          EXTERNAL_LINK_IMG,
          0,
          0,
          width,
          height,
        );
      }

      linkCanvasCacheContext.restore();
    }
    context.globalAlpha = element.opacity / 100;
    context.drawImage(linkCanvas, x - centerX, y - centerY, width, height);
    context.restore();
  }
};
const paintElements = (
  context: CanvasRenderingContext2D,
  {
    rc,
    elementsMap,
    allElementsMap,
    visibleElements,
    appState,
    renderConfig,
  }: StaticSceneRenderConfig,
) => {
  const { isExporting } = renderConfig;

  const groupsToBeAddedToFrame = new Set<string>();

  visibleElements.forEach((element) => {
    if (
      element.groupIds.length > 0 &&
      appState.frameToHighlight &&
      appState.selectedElementIds[element.id] &&
      (elementOverlapsWithFrame(
        element,
        appState.frameToHighlight,
        elementsMap,
      ) ||
        element.groupIds.find((groupId) => groupsToBeAddedToFrame.has(groupId)))
    ) {
      element.groupIds.forEach((groupId) =>
        groupsToBeAddedToFrame.add(groupId),
      );
    }
  });

  const inFrameGroupsMap = new Map<string, boolean>();

  // Paint visible elements
  visibleElements
    .filter((el) => !isIframeLikeElement(el))
    .forEach((element) => {
      try {
        const frameId = element.frameId || appState.frameToHighlight?.id;

        if (
          isTextElement(element) &&
          element.containerId &&
          elementsMap.has(element.containerId)
        ) {
          // will be rendered with the container
          return;
        }

        // saving and restoring adds up with thousands of elements
        let isClipped = false;

        if (
          frameId &&
          appState.frameRendering.enabled &&
          appState.frameRendering.clip
        ) {
          const frame = getTargetFrame(element, elementsMap, appState);
          if (
            frame &&
            shouldApplyFrameClip(
              element,
              frame,
              appState,
              elementsMap,
              inFrameGroupsMap,
            )
          ) {
            isClipped = true;
            context.save();
            frameClip(frame, context, renderConfig, appState);
          }
        }

        renderElement(
          element,
          elementsMap,
          allElementsMap,
          rc,
          context,
          renderConfig,
          appState,
        );

        const boundTextElement = getBoundTextElement(element, elementsMap);
        if (boundTextElement) {
          renderElement(
            boundTextElement,
            elementsMap,
            allElementsMap,
            rc,
            context,
            renderConfig,
            appState,
          );
        }

        if (isClipped) {
          context.restore();
        }

        if (!isExporting) {
          renderLinkIcon(element, context, appState, elementsMap);
        }
      } catch (error: any) {
        console.error(
          error,
          element.id,
          element.x,
          element.y,
          element.width,
          element.height,
        );
      }
    });

  // render embeddables on top
  visibleElements
    .filter((el) => isIframeLikeElement(el))
    .forEach((element) => {
      try {
        const render = () => {
          renderElement(
            element,
            elementsMap,
            allElementsMap,
            rc,
            context,
            renderConfig,
            appState,
          );

          if (
            isIframeLikeElement(element) &&
            (isExporting ||
              (isEmbeddableElement(element) &&
                renderConfig.embedsValidationStatus.get(element.id) !==
                  true)) &&
            element.width &&
            element.height
          ) {
            const label = createPlaceholderEmbeddableLabel(element);
            renderElement(
              label,
              elementsMap,
              allElementsMap,
              rc,
              context,
              renderConfig,
              appState,
            );
          }
          if (!isExporting) {
            renderLinkIcon(element, context, appState, elementsMap);
          }
        };
        // - when exporting the whole canvas, we DO NOT apply clipping
        // - when we are exporting a particular frame, apply clipping
        //   if the containing frame is not selected, apply clipping
        const frameId = element.frameId || appState.frameToHighlight?.id;

        if (
          frameId &&
          appState.frameRendering.enabled &&
          appState.frameRendering.clip
        ) {
          context.save();

          const frame = getTargetFrame(element, elementsMap, appState);

          if (
            frame &&
            shouldApplyFrameClip(
              element,
              frame,
              appState,
              elementsMap,
              inFrameGroupsMap,
            )
          ) {
            frameClip(frame, context, renderConfig, appState);
          }
          render();
          context.restore();
        } else {
          render();
        }
      } catch (error: any) {
        console.error(error);
      }
    });

  // render pending nodes for flowcharts
  renderConfig.pendingFlowchartNodes?.forEach((element) => {
    try {
      renderElement(
        element,
        elementsMap,
        allElementsMap,
        rc,
        context,
        renderConfig,
        appState,
      );
    } catch (error) {
      console.error(error);
    }
  });
};

/** The background and everything on it, wherever the context lets it. */
const paintScene = (config: StaticSceneRenderConfig) => {
  const { canvas, scale, appState, renderConfig } = config;
  const { renderGrid = true, isExporting } = renderConfig;

  const [normalizedWidth, normalizedHeight] = getNormalizedCanvasDimensions(
    canvas,
    scale,
  );

  const context = bootstrapCanvas({
    canvas,
    scale,
    normalizedWidth,
    normalizedHeight,
    theme: appState.theme,
    isExporting,
    viewBackgroundColor: appState.viewBackgroundColor,
  });

  if (renderConfig.canvasPattern && !isExporting) {
    paintCanvasPattern(context, renderConfig.canvasPattern, {
      scale,
      zoom: appState.zoom.value,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      theme: renderConfig.theme,
      background: appState.viewBackgroundColor,
    });
  }

  // Apply zoom
  context.scale(appState.zoom.value, appState.zoom.value);

  // Grid
  if (renderGrid) {
    strokeGrid(
      context,
      appState.gridSize,
      appState.gridStep,
      appState.scrollX,
      appState.scrollY,
      appState.zoom,
      renderConfig.theme,
      normalizedWidth / appState.zoom.value,
      normalizedHeight / appState.zoom.value,
    );
  }

  paintElements(context, config);
};

// panning
// -----------------------------------------------------------------------------

/** What's on a canvas right now. */
type Painted = {
  config: StaticSceneRenderConfig;
  /** scroll position of the last complete painting… */
  scrollX: number;
  scrollY: number;
  /** …and by how many device pixels it has been moved since */
  movedX: number;
  movedY: number;
};

const paintings = new WeakMap<HTMLCanvasElement, Painted>();
const repaintTimers = new WeakMap<HTMLCanvasElement, number>();

/** once the canvas has been moved about, it's painted anew after this long */
const REPAINT_DELAY = 200;
/** in device pixels: less than this can't be seen */
const MAX_ROUNDING = 0.02;
/** strokes and link icons reach past an element's bounds */
const STRIP_OVERFLOW_IN_SCENE = 24;
const STRIP_OVERFLOW_ON_SCREEN = 24;

/** everything that changes the picture, other than where it is */
const PAINTED_APP_STATE: readonly (keyof StaticCanvasAppState)[] = [
  "width",
  "height",
  "offsetLeft",
  "offsetTop",
  "theme",
  "viewBackgroundColor",
  "openDialog",
  "hoveredElementIds",
  "shouldCacheIgnoreZoom",
  "exportScale",
  "selectedElementsAreBeingDragged",
  "gridSize",
  "gridStep",
  "frameRendering",
  "selectedElementIds",
  "frameToHighlight",
  "editingGroupId",
  "currentHoveredFontFamily",
  "croppingElementId",
  "suggestedBinding",
];

const isSamePicture = (
  before: StaticSceneRenderConfig,
  now: StaticSceneRenderConfig,
) =>
  before.sceneNonce === now.sceneNonce &&
  before.elementsMap === now.elementsMap &&
  before.scale === now.scale &&
  before.appState.zoom.value === now.appState.zoom.value &&
  PAINTED_APP_STATE.every(
    (key) => before.appState[key] === now.appState[key],
  ) &&
  isShallowEqual(before.renderConfig, now.renderConfig);

/**
 * Panning doesn't change the picture, it only moves it. So the canvas is copied
 * onto itself and just the edges that came into view are painted, which takes
 * the same time with ten elements as with ten thousand.
 *
 * @returns whether that was possible
 */
const moveScene = (config: StaticSceneRenderConfig) => {
  const { canvas, scale, appState, renderConfig } = config;
  const painted = paintings.get(canvas);
  if (
    !painted ||
    config.sceneNonce === undefined ||
    renderConfig.isExporting ||
    // its lines are snapped to pixels in a way that depends on the position
    renderConfig.renderGrid ||
    renderConfig.pendingFlowchartNodes ||
    !isSamePicture(painted.config, config)
  ) {
    return false;
  }

  const zoom = appState.zoom.value;
  const exactX = (appState.scrollX - painted.scrollX) * zoom * scale;
  const exactY = (appState.scrollY - painted.scrollY) * zoom * scale;
  const movedX = Math.round(exactX);
  const movedY = Math.round(exactY);
  if (
    // between pixels everything would get blurry
    Math.abs(exactX - movedX) > MAX_ROUNDING ||
    Math.abs(exactY - movedY) > MAX_ROUNDING
  ) {
    return false;
  }

  const dx = movedX - painted.movedX;
  const dy = movedY - painted.movedY;
  const { width, height } = canvas;
  if (Math.abs(dx) > width / 2 || Math.abs(dy) > height / 2) {
    return false;
  }

  painted.config = config;
  painted.movedX = movedX;
  painted.movedY = movedY;
  if (!dx && !dy) {
    return true;
  }

  const context = canvas.getContext("2d")!;
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = "copy";
  context.drawImage(canvas, dx, dy);
  context.restore();

  // what came into view: a column on one side and a row for the rest
  const column = dx && {
    left: dx > 0 ? 0 : width + dx,
    top: 0,
    right: dx > 0 ? dx : width,
    bottom: height,
  };
  const row = dy && {
    left: dx > 0 ? dx : 0,
    top: dy > 0 ? 0 : height + dy,
    right: dx < 0 ? width + dx : width,
    bottom: dy > 0 ? dy : height,
  };
  const strips = [column, row].filter((strip) => !!strip);

  const overflow = STRIP_OVERFLOW_IN_SCENE + STRIP_OVERFLOW_ON_SCREEN / zoom;
  const pixel = zoom * scale;
  const areas = strips.map(({ left, top, right, bottom }) => [
    left / pixel - appState.scrollX - overflow,
    top / pixel - appState.scrollY - overflow,
    right / pixel - appState.scrollX + overflow,
    bottom / pixel - appState.scrollY + overflow,
  ]);

  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.beginPath();
  for (const { left, top, right, bottom } of strips) {
    context.rect(left, top, right - left, bottom - top);
  }
  context.clip();
  paintScene({
    ...config,
    visibleElements: config.visibleElements.filter((element) => {
      const [x1, y1, x2, y2] = getElementBounds(element, config.elementsMap);
      return areas.some(
        ([left, top, right, bottom]) =>
          x1 <= right && x2 >= left && y1 <= bottom && y2 >= top,
      );
    }),
  });
  context.restore();
  return true;
};

const cancelRepaint = (canvas: HTMLCanvasElement) => {
  window.clearTimeout(repaintTimers.get(canvas));
  repaintTimers.delete(canvas);
};

const _renderStaticScene = (config: StaticSceneRenderConfig) => {
  const { canvas, appState, sceneNonce } = config;
  if (canvas === null) {
    return;
  }

  if (sceneNonce === undefined) {
    // an export, or anything else that's painted just once
    paintScene(config);
    return;
  }

  cancelRepaint(canvas);
  if (moveScene(config)) {
    // In case anything was painted that should look different by now
    repaintTimers.set(
      canvas,
      window.setTimeout(() => {
        const latest = paintings.get(canvas);
        if (latest && canvas.isConnected) {
          paintings.delete(canvas);
          _renderStaticScene(latest.config);
        }
      }, REPAINT_DELAY),
    );
    return;
  }

  paintScene(config);
  paintings.set(canvas, {
    config,
    scrollX: appState.scrollX,
    scrollY: appState.scrollY,
    movedX: 0,
    movedY: 0,
  });
};

/** throttled to animation framerate */
export const renderStaticSceneThrottled = throttleRAF(
  (config: StaticSceneRenderConfig) => {
    _renderStaticScene(config);
  },
  { trailing: true },
);

/**
 * Static scene is the non-ui canvas where we render elements.
 */
export const renderStaticScene = (
  renderConfig: StaticSceneRenderConfig,
  throttle?: boolean,
) => {
  if (throttle) {
    renderStaticSceneThrottled(renderConfig);
    return;
  }

  _renderStaticScene(renderConfig);
};
