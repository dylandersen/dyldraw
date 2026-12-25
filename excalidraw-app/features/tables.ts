import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import {
  getBoundTextElement,
  isBoundToContainer,
  isTableCell,
  isTextElement,
  newElement,
} from "@excalidraw/element";
import {
  BOUND_TEXT_PADDING,
  COLOR_PALETTE,
  randomId,
} from "@excalidraw/common";

import { flushSync } from "react-dom";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawRectangleElement,
  NonDeleted,
} from "@excalidraw/element/types";
import type { ExcalidrawElementSkeleton, Scene } from "@excalidraw/element";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { edit, insert, place, pressEnter, readClipboard } from "./edit";

import type { Point } from "./edit";

type API = ExcalidrawImperativeAPI;

/**
 * A table is a group of rectangles that know which row and column they're in.
 * So everything that works on shapes works on cells, and other apps that open
 * the file see a plain grid.
 */
type Cell = NonDeleted<ExcalidrawRectangleElement>;
type Slot = { row: number; column: number };

export type Table = {
  groupId: string;
  cells: Cell[];
  slots: Map<string, Slot>;
  rows: number;
  columns: number;
};

export type Line = "row" | "column";

const WIDTH = 160;
const HEIGHT = 56;
/** a pixel here or there doesn't make another column */
const TOLERANCE = 2;

const getSlot = (element: ExcalidrawElement) =>
  element.customData?.table as Slot | undefined;

/** Where each cell is in a grid that was made before cells knew it. */
const guessSlots = (cells: readonly Cell[]) => {
  const collect = (values: number[]) =>
    values
      .sort((a, b) => a - b)
      .filter(
        (value, index) => !index || value - values[index - 1] > TOLERANCE,
      );
  const xs = collect(cells.map(({ x }) => x));
  const ys = collect(cells.map(({ y }) => y));
  if (cells.length < 4 || cells.length !== xs.length * ys.length) {
    return null;
  }
  const near = (values: number[], value: number) =>
    values.findIndex((one) => Math.abs(one - value) <= TOLERANCE);
  const slots = new Map<string, Slot>();
  for (const { id, x, y, width, height } of cells) {
    const slot = { row: near(ys, y), column: near(xs, x) };
    const [right, below] = [xs[slot.column + 1], ys[slot.row + 1]];
    // grouped rectangles with room in between are something else
    if (
      (right !== undefined && Math.abs(x + width - right) > TOLERANCE) ||
      (below !== undefined && Math.abs(y + height - below) > TOLERANCE)
    ) {
      return null;
    }
    slots.set(id, slot);
  }
  return slots;
};

const readTable = (
  elements: readonly ExcalidrawElement[],
  groupId: string,
): Table | null => {
  const cells: Cell[] = [];
  for (const element of elements) {
    if (
      element.isDeleted ||
      element.groupIds[0] !== groupId ||
      (isTextElement(element) && isBoundToContainer(element))
    ) {
      continue;
    }
    if (
      element.type !== "rectangle" ||
      element.angle !== 0 ||
      element.customData?.shape
    ) {
      return null;
    }
    cells.push(element as Cell);
  }
  if (!cells.length) {
    return null;
  }
  const slots = cells.every(isTableCell)
    ? new Map(cells.map((cell) => [cell.id, getSlot(cell)!]))
    : guessSlots(cells);
  if (!slots) {
    return null;
  }
  const all = [...slots.values()];
  // a copy of a cell within the table isn't a cell
  if (
    new Set(all.map(({ row, column }) => `${row}:${column}`)).size !==
    all.length
  ) {
    return null;
  }
  return {
    groupId,
    cells,
    slots,
    rows: Math.max(...all.map(({ row }) => row)) + 1,
    columns: Math.max(...all.map(({ column }) => column)) + 1,
  };
};

/** The table that is selected, or that the selected cell is in. */
export const getSelectedTable = (
  api: API,
): { table: Table; cell: Cell | null } | null => {
  const { selectedElementIds } = api.getAppState();
  const elements = api.getSceneElements();
  let groupId: string | undefined;
  const selected: ExcalidrawElement[] = [];
  for (const element of elements) {
    if (
      !selectedElementIds[element.id] ||
      (isTextElement(element) && isBoundToContainer(element))
    ) {
      continue;
    }
    if (element.type !== "rectangle" || element.locked) {
      return null;
    }
    groupId ??= element.groupIds[0];
    if (!groupId || element.groupIds[0] !== groupId) {
      return null;
    }
    selected.push(element);
  }
  const table = groupId ? readTable(elements, groupId) : null;
  return (
    table && {
      table,
      cell:
        selected.length === 1 && table.cells.length > 1
          ? (selected[0] as Cell)
          : null,
    }
  );
};

/**
 * The size of a row or a column. All of its cells have the same, and if one
 * was just made another size, that's the one that counts.
 */
const getSize = (
  cells: readonly Cell[],
  side: "width" | "height",
  changedId: string | null,
) =>
  cells.find(({ id }) => id === changedId)?.[side] ??
  Math.max(...cells.map((cell) => cell[side]));

const getSpots = (
  { cells, slots, rows, columns }: Table,
  map: ElementsMap,
  changedId: string | null,
) => {
  const inLine = (line: Line, index: number) =>
    cells.filter(({ id }) => slots.get(id)![line] === index);
  const add = (sizes: number[], start: number) => {
    const starts = [start];
    sizes.forEach((size, index) => starts.push(starts[index] + size));
    return starts;
  };
  const widths = Array.from({ length: columns }, (_, column) => {
    const line = inLine("column", column);
    return line.length ? getSize(line, "width", changedId) : 0;
  });
  const heights = Array.from({ length: rows }, (_, row) => {
    const line = inLine("row", row);
    return line.length
      ? Math.max(
          getSize(line, "height", changedId),
          // what's written in the others has to fit too
          ...line.map((cell) => {
            const text = getBoundTextElement(cell, map);
            return text ? text.height + BOUND_TEXT_PADDING * 2 : 0;
          }),
        )
      : 0;
  });
  const [first] = [...cells].sort((a, b) => {
    const [one, other] = [slots.get(a.id)!, slots.get(b.id)!];
    return one.row - other.row || one.column - other.column;
  });
  const { row, column } = slots.get(first.id)!;
  const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
  const xs = add(widths, first.x - sum(widths.slice(0, column)));
  const ys = add(heights, first.y - sum(heights.slice(0, row)));
  return new Map(
    cells.map(({ id }) => {
      const { row, column } = slots.get(id)!;
      return [
        id,
        {
          x: xs[column],
          y: ys[row],
          width: widths[column],
          height: heights[row],
        },
      ];
    }),
  );
};

const isAt = (
  cell: Cell,
  spot: Record<"x" | "y" | "width" | "height", number>,
) =>
  (["x", "y", "width", "height"] as const).every(
    (key) => Math.abs(cell[key] - spot[key]) < 0.5,
  );

const fit = (scene: Scene, groupId: string, changedId: string | null) => {
  // narrower cells can need more height, and that's known after the first time
  for (let pass = 0; pass < 2; pass++) {
    const table = readTable(scene.getNonDeletedElements(), groupId);
    if (!table) {
      return;
    }
    const spots = getSpots(table, scene.getNonDeletedElementsMap(), changedId);
    for (const cell of table.cells) {
      const spot = spots.get(cell.id)!;
      if (!isAt(cell, spot)) {
        place(cell, spot, scene);
      }
    }
  }
};

/** the sizes of cells when their table was last in order */
const knownSizes = new Map<string, { width: number; height: number }>();

/**
 * When a cell grew, shrank or was moved, the rest of the table follows.
 * Returns whether there was anything to do.
 */
export const fitTable = (api: API, { groupId }: { groupId: string }) => {
  const table = readTable(api.getSceneElements(), groupId);
  if (!table) {
    return false;
  }
  const changed = table.cells.filter(({ id, width, height }) => {
    const known = knownSizes.get(id);
    return (
      known &&
      (Math.abs(known.width - width) > 0.5 ||
        Math.abs(known.height - height) > 0.5)
    );
  });
  const changedId = changed.length === 1 ? changed[0].id : null;
  const spots = getSpots(
    table,
    api.getSceneElementsMapIncludingDeleted(),
    changedId,
  );
  const isInOrder = table.cells.every((cell) =>
    isAt(cell, spots.get(cell.id)!),
  );
  if (!isInOrder) {
    edit(
      api,
      (scene) => fit(scene, groupId, changedId),
      // it follows from another change, which is the one to undo
      CaptureUpdateAction.NEVER,
    );
  }
  for (const { id, width, height } of readTable(api.getSceneElements(), groupId)
    ?.cells ?? []) {
    knownSizes.set(id, { width, height });
  }
  return !isInOrder;
};

/** After undoing something, for example, when no table is selected. */
export const fitAllTables = (api: API) => {
  const groups = new Set<string>();
  for (const element of api.getSceneElements()) {
    if (isTableCell(element) && element.groupIds.length) {
      groups.add(element.groupIds[0]);
    }
  }
  groups.forEach((groupId) => fitTable(api, { groupId }));
};

const setSlots = (scene: Scene, table: Table, change: (slot: Slot) => Slot) => {
  for (const { id } of table.cells) {
    const cell = scene.getNonDeletedElement(id)!;
    scene.mutateElement(cell, {
      customData: { ...cell.customData, table: change(table.slots.get(id)!) },
    });
  }
};

const selectCell = (api: API, id: string, groupId: string) =>
  api.updateScene({
    appState: {
      selectedElementIds: { [id]: true },
      selectedGroupIds: {},
      editingGroupId: groupId,
    },
  });

const selectTable = (api: API, groupId: string) =>
  api.updateScene({
    appState: {
      selectedElementIds: Object.fromEntries(
        api
          .getSceneElements()
          .filter(({ groupIds }) => groupIds[0] === groupId)
          .map(({ id }) => [id, true as const]),
      ),
      selectedGroupIds: { [groupId]: true },
      editingGroupId: null,
    },
  });

/** After the selected cell, or else at the end. */
export const addLine = (api: API, line: Line) => {
  const selected = getSelectedTable(api);
  if (!selected) {
    return;
  }
  const { table, cell } = selected;
  const after = cell
    ? table.slots.get(cell.id)![line]
    : table[line === "row" ? "rows" : "columns"] - 1;
  let addedId: string | null = null;
  edit(api, (scene) => {
    const last = scene.getElementsIncludingDeleted();
    // the first row is the header, and there's only one of those
    const model = line === "row" && after === 0 && table.rows > 1 ? 1 : after;
    const isHeaderOnly = line === "row" && table.rows === 1;
    const added = table.cells
      .filter(({ id }) => table.slots.get(id)![line] === model)
      .map((one) => {
        const slot = { ...table.slots.get(one.id)!, [line]: after + 1 };
        const element = {
          ...newElement({
            ...one,
            index: null,
            type: "rectangle",
            backgroundColor: isHeaderOnly ? "transparent" : one.backgroundColor,
            boundElements: null,
            customData: { ...one.customData, table: slot },
            ...(line === "row" && {
              height: Math.min(one.height, HEIGHT),
            }),
          }),
          id: randomId(),
        };
        if (
          cell &&
          slot[line === "row" ? "column" : "row"] ===
            table.slots.get(cell.id)![line === "row" ? "column" : "row"]
        ) {
          addedId = element.id;
        }
        return element;
      });
    setSlots(scene, table, (slot) =>
      slot[line] > after ? { ...slot, [line]: slot[line] + 1 } : slot,
    );
    const index = last.findIndex(
      ({ id }) => id === table.cells[table.cells.length - 1].id,
    );
    scene.insertElementsAtIndex(added, index + 1);
    fit(scene, table.groupId, null);
  });
  if (addedId) {
    selectCell(api, addedId, table.groupId);
  } else {
    selectTable(api, table.groupId);
  }
};

/** The one with the selected cell, or else the last. */
export const removeLine = (api: API, line: Line) => {
  const selected = getSelectedTable(api);
  if (!selected) {
    return;
  }
  const { table, cell } = selected;
  const count = table[line === "row" ? "rows" : "columns"];
  if (count < 2) {
    return;
  }
  const removed = cell ? table.slots.get(cell.id)![line] : count - 1;
  const other = line === "row" ? "column" : "row";
  edit(api, (scene) => {
    const map = scene.getNonDeletedElementsMap();
    const isGone = ({ id }: Cell) => table.slots.get(id)![line] === removed;
    for (const { id } of table.cells.filter(isGone)) {
      const element = scene.getNonDeletedElement(id)!;
      const text = getBoundTextElement(element, map);
      for (const part of text ? [element, text] : [element]) {
        scene.mutateElement(part, { isDeleted: true });
      }
    }
    scene.replaceAllElements([...scene.getElementsIncludingDeleted()]);
    setSlots(
      scene,
      { ...table, cells: table.cells.filter((one) => !isGone(one)) },
      (slot) =>
        slot[line] > removed ? { ...slot, [line]: slot[line] - 1 } : slot,
    );
    fit(scene, table.groupId, null);
  });
  // stay in the same place, in what took its place
  const next = readTable(api.getSceneElements(), table.groupId);
  const slot = cell && table.slots.get(cell.id)!;
  const neighbor =
    slot &&
    next?.cells.find(({ id }) => {
      const one = next.slots.get(id)!;
      return (
        one[line] === Math.min(removed, count - 2) && one[other] === slot[other]
      );
    });
  if (neighbor) {
    selectCell(api, neighbor.id, table.groupId);
  } else {
    selectTable(api, table.groupId);
  }
};

/** From one cell to the next while writing, and on to a new row at the end. */
export const writeInNextCell = (api: API, by: 1 | -1) => {
  const { editingTextElement } = api.getAppState();
  const container =
    editingTextElement &&
    isTextElement(editingTextElement) &&
    editingTextElement.containerId &&
    api
      .getSceneElementsMapIncludingDeleted()
      .get(editingTextElement.containerId);
  const groupId = container && container.groupIds[0];
  const before = groupId && readTable(api.getSceneElements(), groupId);
  if (!container || !groupId || !before) {
    return false;
  }
  // this is how writing ends
  document
    .querySelector(".excalidraw-wysiwyg")
    ?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  // the row may have grown
  fitTable(api, { groupId });
  // right away, or the next one would open where this one was
  const select = (id: string) => flushSync(() => selectCell(api, id, groupId));
  const table = readTable(api.getSceneElements(), groupId);
  const slot = table?.slots.get(container.id);
  if (!table || !slot) {
    return true;
  }
  const order = [...table.cells].sort((a, b) => {
    const [one, other] = [table.slots.get(a.id)!, table.slots.get(b.id)!];
    return one.row - other.row || one.column - other.column;
  });
  const index = order.findIndex(({ id }) => id === container.id) + by;
  if (order[index]) {
    select(order[index].id);
  } else if (by > 0) {
    select(container.id);
    addLine(api, "row");
    const next = readTable(api.getSceneElements(), groupId);
    const first = next?.cells.find(({ id }) => {
      const { row, column } = next.slots.get(id)!;
      return row === slot.row + 1 && column === 0;
    });
    if (first) {
      select(first.id);
    }
  } else {
    select(container.id);
    return true;
  }
  // no frame in between, or a quick typist's next letter would be a shortcut
  pressEnter();
  return true;
};

// Making one
// -----------------------------------------------------------------------------

export const insertTable = (
  api: API,
  rows: number,
  columns: number,
  at?: Point,
  texts?: string[][],
) => {
  const groupId = randomId();
  const widths = Array.from({ length: columns }, (_, column) => {
    const longest = Math.max(
      0,
      ...(texts ?? []).flatMap((row) =>
        (row[column] ?? "").split("\n").map(({ length }) => length),
      ),
    );
    return texts ? Math.min(320, Math.max(80, longest * 9 + 28)) : WIDTH;
  });
  const elements = convertToExcalidrawElements(
    Array.from({ length: rows * columns }, (_, index) => {
      const row = Math.floor(index / columns);
      const column = index % columns;
      const text = texts?.[row]?.[column]?.trim();
      return {
        type: "rectangle",
        x: widths.slice(0, column).reduce((a, b) => a + b, 0),
        y: row * (texts ? 40 : HEIGHT),
        width: widths[column],
        height: texts ? 40 : HEIGHT,
        roughness: 0,
        roundness: null,
        fillStyle: "solid",
        strokeColor: COLOR_PALETTE.gray[4],
        backgroundColor: row === 0 ? COLOR_PALETTE.gray[1] : "transparent",
        groupIds: [groupId],
        customData: { table: { row, column } },
        ...(text && {
          label: { text, fontSize: 16, strokeColor: COLOR_PALETTE.black },
        }),
      } as ExcalidrawElementSkeleton;
    }),
  );
  insert(
    api,
    elements.map((element) =>
      isTextElement(element)
        ? ({ ...element, groupIds: [groupId] } as ExcalidrawElement)
        : element,
    ),
    { at },
  );
  fitTable(api, { groupId });
  selectTable(api, groupId);
};

const MAX_CELLS = 1000;

/** The rows of what was copied from a spreadsheet, or null. */
export const parseTable = (text: string): string[][] | null => {
  if (!text.includes("\t")) {
    return null;
  }
  const rows: string[][] = [[]];
  let value = "";
  let isQuoted = false;
  const source = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (isQuoted) {
      if (char === '"' && source[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        isQuoted = false;
      } else {
        value += char;
      }
    } else if (char === '"' && !value) {
      isQuoted = true;
    } else if (char === "\t" || char === "\n") {
      rows[rows.length - 1].push(value);
      value = "";
      if (char === "\n") {
        rows.push([]);
      }
    } else {
      value += char;
    }
  }
  rows[rows.length - 1].push(value);
  const columns = rows[0].length;
  // text that is indented with tabs isn't a table
  return !isQuoted &&
    columns > 1 &&
    rows.length * columns <= MAX_CELLS &&
    rows.every((row) => row.length === columns)
    ? rows
    : null;
};

export const pasteTable = (api: API, text: string | undefined) => {
  const rows = text ? parseTable(text) : null;
  if (!rows) {
    return false;
  }
  insertTable(api, rows.length, rows[0].length, undefined, rows);
  return true;
};

export const pasteAsTable = async (api: API) => {
  const text = await readClipboard(api);
  if (text !== null && !pasteTable(api, text)) {
    api.setToast({
      message: "Copy some cells from a spreadsheet first",
    });
  }
};
