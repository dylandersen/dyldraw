import { Excalidraw } from "@excalidraw/excalidraw";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";
import { isTextElement } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import {
  addLine,
  fitAllTables,
  getSelectedTable,
  insertTable,
  parseTable,
  pasteTable,
  removeLine,
} from "../features/tables";

describe("tables", () => {
  let api: ExcalidrawImperativeAPI;

  /** the cells, and whether they're a grid without gaps */
  const readGrid = () => {
    const grid: ExcalidrawElement[][] = [];
    for (const element of api.getSceneElements()) {
      if (element.type === "rectangle") {
        const { row, column } = element.customData!.table;
        (grid[row] ??= [])[column] = element;
      }
    }
    grid.forEach((cells, row) =>
      cells.forEach((cell, column) => {
        expect(cell.width).toBeCloseTo(grid[0][column].width);
        expect(cell.height).toBeCloseTo(cells[0].height);
        if (column) {
          const before = cells[column - 1];
          expect(cell.x).toBeCloseTo(before.x + before.width);
        }
        if (row) {
          const above = grid[row - 1][column];
          expect(cell.y).toBeCloseTo(above.y + above.height);
        }
      }),
    );
    return grid;
  };

  const select = (element: ExcalidrawElement) =>
    act(() =>
      api.updateScene({
        appState: {
          selectedElementIds: { [element.id]: true },
          selectedGroupIds: {},
          editingGroupId: element.groupIds[0],
        },
      }),
    );

  const change = (id: string, updates: Partial<ExcalidrawElement>) =>
    act(() =>
      api.updateScene({
        elements: api.getSceneElementsIncludingDeleted().map((element) =>
          element.id === id
            ? ({
                ...element,
                ...updates,
                version: element.version + 1,
              } as ExcalidrawElement)
            : element,
        ),
      }),
    );

  beforeEach(async () => {
    let received: ExcalidrawImperativeAPI | null = null;
    await render(<Excalidraw excalidrawAPI={(value) => (received = value)} />);
    await waitFor(() => expect(received).not.toBeNull());
    api = received!;
  });

  it("gets more and fewer rows and columns", () => {
    act(() => insertTable(api, 2, 3));
    act(() => addLine(api, "row"));
    act(() => addLine(api, "column"));
    let grid = readGrid();
    expect([grid.length, grid[0].length]).toEqual([3, 4]);
    // only the first row is a header
    expect(grid[1][0].backgroundColor).toBe("transparent");
    expect(grid[2][0].backgroundColor).toBe("transparent");

    const [first, second] = grid[0];
    select(first);
    act(() => addLine(api, "column"));
    grid = readGrid();
    expect(grid[0].length).toBe(5);
    expect(grid[0][0].id).toBe(first.id);
    expect(grid[0][2].id).toBe(second.id);
    expect(getSelectedTable(api)!.cell!.id).toBe(grid[0][1].id);

    act(() => removeLine(api, "column"));
    grid = readGrid();
    expect(grid[0][1].id).toBe(second.id);
    act(() => removeLine(api, "row"));
    act(() => removeLine(api, "row"));
    act(() => removeLine(api, "row"));
    // the last one stays
    expect(readGrid().length).toBe(1);
  });

  it("stays a grid when a cell changes", () => {
    act(() => insertTable(api, 3, 3));
    let grid = readGrid();
    change(grid[1][1].id, { width: 300, height: 90 });
    act(() => fitAllTables(api));
    grid = readGrid();
    expect(grid[2][1].width).toBe(300);
    expect(grid[1][2].height).toBe(90);
    // also smaller, and out of place
    change(grid[1][1].id, { width: 100, x: 5000 });
    act(() => fitAllTables(api));
    expect(readGrid()[0][1].width).toBe(100);
  });

  it("knows a grid from before cells knew their place", () => {
    const make = (x: number, y: number) =>
      API.createElement({
        type: "rectangle",
        x,
        y,
        width: 100,
        height: 50,
        groupIds: ["g"],
      });
    const cells = [make(0, 0), make(100, 0), make(0, 50), make(100, 50)];
    const selectAll = () => ({
      selectedElementIds: Object.fromEntries(
        cells.map(({ id }) => [id, true as const]),
      ),
    });
    API.setElements(cells);
    act(() => api.updateScene({ appState: selectAll() }));
    act(() => addLine(api, "row"));
    expect(readGrid().length).toBe(3);

    // four rectangles with room in between are something else
    API.setElements(cells.map((cell) => ({ ...cell, x: cell.x * 1.5 })));
    act(() => api.updateScene({ appState: selectAll() }));
    expect(getSelectedTable(api)).toBeNull();
  });

  it("comes from a spreadsheet", () => {
    expect(parseTable('a\tb\r\n"c ""d""\ne"\tf\r\n')).toEqual([
      ["a", "b"],
      ['c "d"\ne', "f"],
    ]);
    expect(parseTable("\tindented\n\t\tmore")).toBeNull();
    expect(parseTable("no table")).toBeNull();

    act(() => {
      expect(pasteTable(api, "Name\tRole\nAda\tEngineer")).toBe(true);
    });
    readGrid();
    const texts = api.getSceneElements().filter(isTextElement);
    expect(texts.map(({ originalText }) => originalText)).toEqual([
      "Name",
      "Role",
      "Ada",
      "Engineer",
    ]);
    // they move along with the table
    expect(new Set(texts.map(({ groupIds }) => groupIds[0])).size).toBe(1);
  });
});
