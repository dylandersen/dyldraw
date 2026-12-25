import { PlusIcon } from "@excalidraw/excalidraw/components/icons";
import { getShortcutKey } from "@excalidraw/excalidraw/shortcut";
import { getSelectedElements } from "@excalidraw/excalidraw/scene";
import { isFlowchartNodeElement, isTableCell } from "@excalidraw/element";
import {
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import { addConnectedShape, connectShapes, getShapeAt } from "./diagram";
import { startWriting } from "./edit";

import type { Side } from "./diagram";

const SIDES: {
  side: Side;
  label: string;
  key: string;
  /** which way it is */
  x: number;
  y: number;
  /** how far from the edge */
  out: number;
}[] = [
  // further out, to leave room for the handle that rotates
  { side: "up", label: "above", key: "ArrowUp", x: 0, y: -1, out: 52 },
  {
    side: "right",
    label: "on the right",
    key: "ArrowRight",
    x: 1,
    y: 0,
    out: 30,
  },
  { side: "down", label: "below", key: "ArrowDown", x: 0, y: 1, out: 30 },
  {
    side: "left",
    label: "on the left",
    key: "ArrowLeft",
    x: -1,
    y: 0,
    out: 30,
  },
];

const DRAG_THRESHOLD = 6;
const SMALLEST = 24;

type Point = { x: number; y: number };

const isPointing = ({ activeTool }: AppState) =>
  activeTool.type === "selection" || activeTool.type === "lasso";

const getTarget = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
) => {
  if (
    appState.viewModeEnabled ||
    appState.zenModeEnabled ||
    appState.cursorButton === "down" ||
    appState.editingTextElement ||
    appState.newElement ||
    appState.openDialog ||
    appState.contextMenu ||
    appState.isRotating ||
    appState.isCropping ||
    !isPointing(appState)
  ) {
    return null;
  }
  const ids = Object.keys(appState.selectedElementIds);
  if (ids.length === 0 || ids.length > 2) {
    return null;
  }
  const selected = getSelectedElements(elements as any, appState);
  const [element] = selected;
  return selected.length === 1 &&
    isFlowchartNodeElement(element) &&
    // a table has its own buttons
    !isTableCell(element) &&
    !element.locked &&
    Math.max(element.width, element.height) * appState.zoom.value > SMALLEST
    ? element
    : null;
};

/** Around the center of the element, in pixels on the screen. */
const getSpots = (element: ExcalidrawElement, appState: AppState) => {
  const zoom = appState.zoom.value;
  const { x, y } = sceneCoordsToViewportCoords(
    {
      sceneX: element.x + element.width / 2,
      sceneY: element.y + element.height / 2,
    },
    appState,
  );
  const center = { x: x - appState.offsetLeft, y: y - appState.offsetTop };
  const [halfWidth, halfHeight] = [
    (element.width * zoom) / 2,
    (element.height * zoom) / 2,
  ];
  const [sin, cos] = [Math.sin(element.angle), Math.cos(element.angle)];
  const turn = (dx: number, dy: number): Point => ({
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  });
  return SIDES.map(({ out, x, y }) => ({
    edge: turn(x * halfWidth, y * halfHeight),
    button: turn(x * (halfWidth + out), y * (halfHeight + out)),
  }));
};

/**
 * A plus on each side of the selected shape. Pressing one adds a shape like
 * it with an arrow, and dragging one draws the arrow to wherever it's let go.
 */
export const QuickConnect = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{
    from: Point;
    to: Point;
    over: { x: number; y: number; width: number; height: number } | null;
  } | null>(null);
  const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const targetRef = useRef<ExcalidrawElement | null>(null);

  useEffect(() => {
    const update = () => {
      const appState = api.getAppState();
      const target = getTarget(api.getSceneElements(), appState);
      targetRef.current = target;
      setTargetId(target?.id ?? null);
      if (target) {
        getSpots(target, appState).forEach(({ button }, index) => {
          const node = buttonsRef.current[index];
          if (node) {
            node.style.transform = `translate(${button.x}px, ${button.y}px)`;
          }
        });
      }
    };
    update();
    const unsubscribeChange = api.onChange(update);
    const unsubscribeScroll = api.onScrollChange(update);
    return () => {
      unsubscribeChange();
      unsubscribeScroll();
    };
    // the buttons are placed again once they're there
  }, [api, targetId]);

  if (!targetId) {
    return null;
  }

  const add = (side: Side, at?: Point) => {
    if (addConnectedShape(api, targetId, side, at)) {
      startWriting();
    }
  };

  const onPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const target = targetRef.current;
    if (event.button !== 0 || !target) {
      return;
    }
    const { side } = SIDES[index];
    const button = event.currentTarget;
    const appState = api.getAppState();
    const from = getSpots(target, appState)[index].edge;
    const start = { x: event.clientX, y: event.clientY };
    let hasMoved = false;
    button.setPointerCapture(event.pointerId);

    const getScenePoint = (event: PointerEvent) =>
      viewportCoordsToSceneCoords(event, api.getAppState());

    const onMove = (event: PointerEvent) => {
      hasMoved ||=
        Math.hypot(event.clientX - start.x, event.clientY - start.y) >
        DRAG_THRESHOLD;
      if (!hasMoved) {
        return;
      }
      const { offsetLeft, offsetTop, scrollX, scrollY, zoom } =
        api.getAppState();
      const over = getShapeAt(api, getScenePoint(event), target.id);
      setDrag({
        from,
        to: { x: event.clientX - offsetLeft, y: event.clientY - offsetTop },
        over: over && {
          x: (over.x + scrollX) * zoom.value,
          y: (over.y + scrollY) * zoom.value,
          width: over.width * zoom.value,
          height: over.height * zoom.value,
        },
      });
    };
    const stop = () => {
      button.removeEventListener("pointermove", onMove);
      button.removeEventListener("pointerup", onUp);
      button.removeEventListener("pointercancel", stop);
      setDrag(null);
    };
    const onUp = (event: PointerEvent) => {
      stop();
      if (!hasMoved) {
        return;
      }
      const point = getScenePoint(event);
      const over = getShapeAt(api, point, target.id);
      if (over) {
        connectShapes(api, target.id, over.id, side);
      } else {
        add(side, point);
      }
      // it isn't a click on the button anymore
      button.addEventListener("click", (event) => event.stopPropagation(), {
        capture: true,
        once: true,
      });
    };
    button.addEventListener("pointermove", onMove);
    button.addEventListener("pointerup", onUp);
    button.addEventListener("pointercancel", stop);
  };

  return (
    <div className="quick-connect">
      {drag && (
        <svg aria-hidden="true">
          <line
            x1={drag.from.x}
            y1={drag.from.y}
            x2={drag.to.x}
            y2={drag.to.y}
          />
          {drag.over && <rect rx={6} {...drag.over} />}
        </svg>
      )}
      {SIDES.map(({ side, label, key }, index) => (
        <button
          key={side}
          ref={(node) => {
            buttonsRef.current[index] = node;
          }}
          type="button"
          className={clsx({ "is-dragging": drag })}
          // the shortcut does the same without going through all four
          tabIndex={-1}
          aria-label={`Add a connected shape ${label}`}
          title={`Add a connected shape, or drag to connect (${getShortcutKey(
            `CtrlOrCmd+${key}`,
          )})`}
          data-testid={`quick-connect-${side}`}
          onPointerDown={(event) => onPointerDown(event, index)}
          onClick={() => add(side)}
        >
          <span>{PlusIcon}</span>
        </button>
      ))}
    </div>
  );
};
