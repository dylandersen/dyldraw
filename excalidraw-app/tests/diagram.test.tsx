import { Excalidraw } from "@excalidraw/excalidraw";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";

import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import {
  addConnectedShape,
  buildDiagram,
  connectShapes,
  tidyDiagram,
} from "../features/diagram";
import { layOut } from "../features/layout";
import { parseOutline } from "../features/outline";

type Box = { x: number; y: number; width: number; height: number };

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

const expectApart = (boxes: Box[]) =>
  boxes.forEach((a, index) =>
    boxes
      .slice(index + 1)
      .forEach((b) => expect(overlap(a, b), "shapes overlap").toBe(false)),
  );

const node = (id: string, x = 0, y = 0) => ({
  id,
  x,
  y,
  width: 100,
  height: 50,
});
const edge = (pair: string) => ({ from: pair[0], to: pair[1] });

describe("layout", () => {
  it("puts parents above their children, in the middle", () => {
    const nodes = ["a", "b", "c"].map((id, index) => node(id, index));
    const spots = layOut(nodes, ["ab", "ac"].map(edge), "down");
    expect(spots.get("a")!.y).toBeLessThan(spots.get("b")!.y);
    expect(spots.get("b")!.y).toBe(spots.get("c")!.y);
    expect(spots.get("a")!.x).toBeCloseTo(
      (spots.get("b")!.x + spots.get("c")!.x) / 2,
    );
  });

  it("survives loops, double arrows and unknown shapes", () => {
    const nodes = ["a", "b", "c", "d"].map((id) => node(id));
    const spots = layOut(
      nodes,
      ["ab", "bc", "ca", "ab", "aa", "ax"].map(edge),
      "right",
    );
    expect(spots.size).toBe(4);
    expect([...spots.values()].every(({ x, y }) => isFinite(x + y))).toBe(true);
    expectApart(nodes.map((one) => ({ ...one, ...spots.get(one.id)! })));
  });

  it("keeps a big random graph apart", () => {
    const ids = [..."abcdefghijklmnopqrstuvwxyz"];
    const nodes = ids.map((id, index) => node(id, index * 7, index * 3));
    const edges = ids.flatMap((id, index) =>
      [ids[(index * 7 + 3) % 26], ids[(index * 5 + 11) % 26]].map((to) =>
        edge(id + to),
      ),
    );
    const spots = layOut(nodes, edges, "down");
    expectApart(nodes.map((one) => ({ ...one, ...spots.get(one.id)! })));
  });
});

describe("outline", () => {
  it("reads what's indented as a tree", () => {
    const { nodes, edges } = parseOutline(
      "- Trip\n  1. Where\n    Rome\n  * When",
    );
    expect(nodes.map(({ label }) => label)).toEqual([
      "Trip",
      "Where",
      "Rome",
      "When",
    ]);
    expect(nodes.map(({ depth }) => depth)).toEqual([0, 1, 2, 1]);
    expect(edges.map(({ from, to }) => `${from}>${to}`)).toEqual([
      "node-0>node-1",
      "node-1>node-2",
      "node-0>node-3",
    ]);
  });

  it("reads arrows, and knows a shape by its name", () => {
    const { nodes, edges } = parseOutline("A -> B -> C: done\nc --> a");
    expect(nodes.map(({ label }) => label)).toEqual(["A", "B", "C"]);
    expect(edges).toEqual([
      { from: "node-0", to: "node-1" },
      { from: "node-1", to: "node-2", label: "done" },
      { from: "node-2", to: "node-0" },
    ]);
  });

  it.each(["map", "down", "right"] as const)("becomes a %s", (kind) => {
    const outline = parseOutline("Trip\n  Where\n    Rome\n  When\n  Who");
    const elements = buildDiagram(outline, kind);
    const shapes = elements.filter(({ type }) => type === "rectangle");
    const arrows = elements.filter(({ type }) => type === "arrow");
    expect(shapes).toHaveLength(5);
    expect(arrows).toHaveLength(4);
    expectApart(shapes);
  });

  it("is nothing without any text", () => {
    expect(parseOutline(" \n\n").nodes).toEqual([]);
  });
});

describe("diagrams on the board", () => {
  let api: ExcalidrawImperativeAPI;
  let box: ExcalidrawElement;

  beforeEach(async () => {
    let received: ExcalidrawImperativeAPI | null = null;
    await render(<Excalidraw excalidrawAPI={(value) => (received = value)} />);
    await waitFor(() => expect(received).not.toBeNull());
    api = received!;
    box = API.createElement({
      type: "rectangle",
      id: "box",
      width: 100,
      height: 60,
    });
    API.setElements([box]);
  });

  const shapes = () =>
    api.getSceneElements().filter(({ type }) => type === "rectangle");
  const arrows = () =>
    api
      .getSceneElements()
      .filter((one): one is ExcalidrawArrowElement => one.type === "arrow");

  it("adds shapes on a side without covering the last one", () => {
    const add = () => act(() => void addConnectedShape(api, "box", "right"));
    [add, add, add, add].forEach((run) => run());
    expect(shapes()).toHaveLength(5);
    expectApart(shapes());
    for (const arrow of arrows()) {
      expect(arrow.startBinding?.elementId).toBe("box");
      expect(arrow.endBinding).not.toBeNull();
    }
    const [selected] = Object.keys(api.getAppState().selectedElementIds);
    expect(selected).toBe(shapes()[4].id);
  });

  it("tidies what's connected and leaves the rest", () => {
    const [a, b, c, loose] = ["a", "b", "c", "loose"].map((id, index) =>
      API.createElement({
        type: "rectangle",
        id,
        x: index * 20,
        y: index * 30,
        width: 100,
        height: 60,
      }),
    );
    API.setElements([a, b, c, loose]);
    act(() => {
      connectShapes(api, "a", "b");
      connectShapes(api, "a", "c");
    });
    act(() => tidyDiagram(api, "down"));
    const at = (id: string) => shapes().find((one) => one.id === id)!;
    expectApart([at("a"), at("b"), at("c")]);
    expect(at("b").y).toBeGreaterThan(at("a").y + 60);
    expect([at("loose").x, at("loose").y]).toEqual([60, 90]);
  });
});
