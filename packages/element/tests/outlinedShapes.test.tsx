import { pointFrom } from "@excalidraw/math";
import { arrayToMap } from "@excalidraw/common";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";

import type { GlobalPoint } from "@excalidraw/math";

import {
  OUTLINED_SHAPES,
  getContainerCoords,
  getOutlinedShape,
  getTextShare,
  hitElementItself,
  isPointInElement,
  mutateElement,
  ShapeCache,
} from "../src";
import { deconstructRectanguloidElement } from "../src/utils";

const create = (shape: string, size: object = {}) => ({
  ...API.createElement({
    type: "rectangle",
    x: 100,
    y: 50,
    width: 200,
    height: 120,
    backgroundColor: "red",
    ...size,
  }),
  customData: { shape },
});

const names = Object.keys(OUTLINED_SHAPES);

describe("outlined shapes", () => {
  it.each(names)("%s stays within its size and closes", (name) => {
    for (const size of [{}, { width: 20, height: 300 }, { height: 8 }]) {
      const element = create(name, size);
      const [lines, curves] = deconstructRectanguloidElement(element as any);
      const points = [...lines.flat(), ...curves.flatMap((c) => [c[0], c[3]])];
      expect(points.length).toBeGreaterThan(3);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(element.x - 0.01);
        expect(x).toBeLessThanOrEqual(element.x + element.width + 0.01);
        expect(y).toBeGreaterThanOrEqual(element.y - 0.01);
        expect(y).toBeLessThanOrEqual(element.y + element.height + 0.01);
      }
    }
  });

  it.each(names)("%s has room for text", (name) => {
    const element = create(name);
    const share = getTextShare(element);
    expect(share.width).toBeGreaterThan(0.3);
    expect(share.height).toBeGreaterThan(0.3);
    const { x, y } = getContainerCoords(element as any);
    expect(x).toBeGreaterThan(element.x);
    expect(y).toBeGreaterThan(element.y);
  });

  it("are hit where they are, not in the corners around them", () => {
    const triangle = create("triangle");
    const map = arrayToMap([triangle]);
    const isIn = (x: number, y: number) =>
      isPointInElement(pointFrom<GlobalPoint>(x, y), triangle, map);
    expect(isIn(200, 130)).toBe(true);
    expect(isIn(105, 60)).toBe(false);
    expect(
      hitElementItself({
        element: triangle,
        elementsMap: map,
        point: pointFrom<GlobalPoint>(105, 60),
        threshold: 5,
      }),
    ).toBe(false);
  });

  it("are rectangles if the name isn't known", () => {
    expect(getOutlinedShape(create("dodecahedron"))).toBeNull();
    expect(getOutlinedShape(create("constructor"))).toBeNull();
    expect(getOutlinedShape(create("star"))).not.toBeNull();
  });

  it("are drawn again when the shape changes", () => {
    const element = create("star");
    const before = ShapeCache.generateElementShape(element as any, null);
    mutateElement(element as any, new Map(), {
      customData: { shape: "heart" },
    });
    expect(ShapeCache.generateElementShape(element as any, null)).not.toBe(
      before,
    );
  });
});
