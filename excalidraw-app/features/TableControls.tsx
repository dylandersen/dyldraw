import {
  ZoomInIcon,
  ZoomOutIcon,
} from "@excalidraw/excalidraw/components/icons";
import { getCommonBounds } from "@excalidraw/element";
import { useEffect, useRef, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { toView } from "./CommentLayer";
import {
  addLine,
  fitAllTables,
  fitTable,
  getSelectedTable,
  removeLine,
} from "./tables";

import type { Line } from "./tables";

type API = ExcalidrawImperativeAPI;

const OUT = 34;
const EDGE = 64;
const FIT_AFTER = 300;

const isBusy = (api: API) => {
  const appState = api.getAppState();
  return !!(
    appState.viewModeEnabled ||
    appState.cursorButton === "down" ||
    appState.editingTextElement ||
    appState.newElement ||
    appState.isResizing ||
    appState.isRotating ||
    appState.openDialog
  );
};

/**
 * Less and more next to the selected table: columns on the right, rows below.
 * Also keeps its cells together when one of them changes.
 */
export const TableControls = ({ api }: { api: API }) => {
  const [shown, setShown] = useState<{
    rows: number;
    columns: number;
    isCell: boolean;
  } | null>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let selected: ReturnType<typeof getSelectedTable> = null;
    let lastElements: unknown = null;
    let lastSelection: unknown = null;
    let checkedElements: unknown = null;
    let timer: number | undefined;

    const place = () => {
      if (!selected || !columnsRef.current || !rowsRef.current) {
        return;
      }
      const [x1, y1, x2, y2] = getCommonBounds(selected.table.cells);
      const start = toView(api, { x: x1, y: y1 });
      const end = toView(api, { x: x2, y: y2 });
      const { width, height } = api.getAppState();
      // in reach, even if the table is larger than the view
      const within = (value: number, size: number) =>
        Math.min(Math.max(value, EDGE), size - OUT);
      const put = (node: HTMLElement, x: number, y: number) => {
        node.style.transform = `translate(${within(x, width)}px, ${within(
          y,
          height,
        )}px) translate(-50%, -50%)`;
      };
      // above it when there's no room next to it
      const hasRoom = end.x + OUT * 1.5 <= width;
      columnsRef.current.classList.toggle("is-above", !hasRoom);
      put(
        columnsRef.current,
        hasRoom ? end.x + OUT : end.x,
        hasRoom ? (start.y + end.y) / 2 : start.y - OUT,
      );
      put(rowsRef.current, (start.x + end.x) / 2, end.y + OUT);
    };

    const update = () => {
      const busy = isBusy(api);
      const elements = api.getSceneElements();
      const { selectedElementIds } = api.getAppState();
      if (
        elements !== lastElements ||
        selectedElementIds !== lastSelection ||
        !selected
      ) {
        selected = Object.keys(selectedElementIds).length
          ? getSelectedTable(api)
          : null;
        lastElements = elements;
        lastSelection = selectedElementIds;
      }
      if (!busy && elements !== checkedElements) {
        checkedElements = elements;
        window.clearTimeout(timer);
        // somebody else may still be changing it
        timer = window.setTimeout(() => {
          if (!isBusy(api)) {
            fitAllTables(api);
          }
        }, FIT_AFTER);
        if (selected) {
          const { table } = selected;
          // the editor is still busy with what made this necessary
          window.queueMicrotask(() => fitTable(api, table));
        }
      }
      const next =
        selected && !busy
          ? {
              rows: selected.table.rows,
              columns: selected.table.columns,
              isCell: !!selected.cell,
            }
          : null;
      setShown((last) =>
        JSON.stringify(last) === JSON.stringify(next) ? last : next,
      );
      place();
    };
    update();
    const unsubscribeChange = api.onChange(update);
    const unsubscribeScroll = api.onScrollChange(place);
    return () => {
      window.clearTimeout(timer);
      unsubscribeChange();
      unsubscribeScroll();
    };
    // they're placed again once they're there
  }, [api, shown]);

  if (!shown) {
    return null;
  }

  const { rows, columns, isCell } = shown;
  const lines: [Line, number, React.RefObject<HTMLDivElement | null>][] = [
    ["column", columns, columnsRef],
    ["row", rows, rowsRef],
  ];
  return (
    <div className="table-controls">
      {lines.map(([line, count, ref]) => {
        const remove = `Remove ${isCell ? "this" : "the last"} ${line}`;
        const add = `Add a ${line}${isCell ? " after this one" : ""}`;
        return (
          <div key={line} ref={ref} className={`table-controls__${line}`}>
            <button
              type="button"
              title={remove}
              aria-label={remove}
              aria-disabled={count < 2}
              onClick={() => removeLine(api, line)}
            >
              {ZoomOutIcon}
            </button>
            <button
              type="button"
              title={add}
              aria-label={add}
              onClick={() => addLine(api, line)}
            >
              {ZoomInIcon}
            </button>
          </div>
        );
      })}
    </div>
  );
};
