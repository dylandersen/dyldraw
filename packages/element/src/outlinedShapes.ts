import { curve, lineSegment, pointFrom } from "@excalidraw/math";

import type { Curve, GlobalPoint, LineSegment } from "@excalidraw/math";

import type { ExcalidrawElement } from "./types";

/**
 * Shapes beyond the rectangle, the diamond and the ellipse. An element of this
 * kind is a rectangle whose `customData.shape` names one of them, so it holds
 * text, takes arrows and resizes like any other, and an editor that doesn't
 * know the name shows a rectangle.
 */

type XY = readonly [x: number, y: number];

type Command =
  | readonly ["M", XY]
  | readonly ["L", XY]
  | readonly ["C", XY, XY, XY];

type OutlinedShape = {
  /** closed lines around the element, in its own coordinates */
  outline: (width: number, height: number, radius: number) => Command[];
  /** lines inside of it that are drawn but don't enclose anything */
  details?: (width: number, height: number) => Command[];
  /** the share of the size on each side that text has to stay out of */
  insets?: (
    width: number,
    height: number,
  ) => { left?: number; right?: number; top?: number; bottom?: number };
};

const between = ([x1, y1]: XY, [x2, y2]: XY, share: number): XY => [
  x1 + (x2 - x1) * share,
  y1 + (y2 - y1) * share,
];

/** Lines from point to point, with corners as round as there's room for. */
const polygon = (points: XY[], roundness: number): Command[] => {
  // slanted corners look rounder than square ones
  const radius = roundness * 0.6;
  if (!radius) {
    return [
      ["M", points[0]],
      ...points.slice(1).map((point) => ["L", point] as const),
      ["L", points[0]],
    ];
  }
  const corners = points.map((corner, index) => {
    const before = points[(index + points.length - 1) % points.length];
    const after = points[(index + 1) % points.length];
    const away = (other: XY) => {
      const length = Math.hypot(other[0] - corner[0], other[1] - corner[1]);
      return between(
        corner,
        other,
        Math.min(0.4, radius / Math.max(length, 0.01)),
      );
    };
    return { corner, start: away(before), end: away(after) };
  });
  const last = corners[corners.length - 1];
  return [
    ["M", last.end],
    ...corners.flatMap(({ corner, start, end }): Command[] => [
      ["L", start],
      ["C", between(start, corner, 2 / 3), between(end, corner, 2 / 3), end],
    ]),
  ];
};

/** how far the controls of a curve are out for a quarter of an ellipse */
const ROUND = 0.5523;

const ellipse = (cx: number, cy: number, rx: number, ry: number): Command[] => [
  ["M", [cx + rx, cy]],
  ["C", [cx + rx, cy + ry * ROUND], [cx + rx * ROUND, cy + ry], [cx, cy + ry]],
  ["C", [cx - rx * ROUND, cy + ry], [cx - rx, cy + ry * ROUND], [cx - rx, cy]],
  ["C", [cx - rx, cy - ry * ROUND], [cx - rx * ROUND, cy - ry], [cx, cy - ry]],
  ["C", [cx + rx * ROUND, cy - ry], [cx + rx, cy - ry * ROUND], [cx + rx, cy]],
];

const slant = (width: number, height: number) =>
  Math.min(width * 0.2, height * 0.5);

/** half the height of the lid of a cylinder */
const lid = (width: number, height: number) =>
  Math.min(height * 0.15, width * 0.2);

const depth = (width: number, height: number) => Math.min(width, height) * 0.2;

const fold = (width: number, height: number) => Math.min(width, height) * 0.22;

const wave = (height: number) => height * 0.12;

const STAR = Array.from({ length: 10 }, (_, index): XY => {
  const angle = (index * Math.PI) / 5 - Math.PI / 2;
  const reach = index % 2 ? 0.5 : 1;
  return [Math.cos(angle) * reach, Math.sin(angle) * reach];
});

const scale = (points: XY[], width: number, height: number): XY[] => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [spanX, spanY] = [Math.max(...xs) - left, Math.max(...ys) - top];
  return points.map(([x, y]) => [
    ((x - left) / spanX) * width,
    ((y - top) / spanY) * height,
  ]);
};

const mapPoints = (commands: Command[], change: (point: XY) => XY) =>
  commands.map(
    ([type, ...points]) =>
      [type, ...points.map((point) => change(point))] as unknown as Command,
  );

/** Bulges from point to point, one unit wide and high. */
const CLOUD = (() => {
  const points: XY[] = [
    [0.2, 0.92],
    [0.08, 0.52],
    [0.24, 0.26],
    [0.5, 0.14],
    [0.76, 0.26],
    [0.92, 0.54],
    [0.8, 0.92],
    [0.5, 0.94],
  ];
  const commands: Command[] = [["M", points[0]]];
  const samples: XY[] = [];
  points.forEach((from, index) => {
    const to = points[(index + 1) % points.length];
    // out to the left of the way there, which is away from the middle
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const out: XY = [dy * 0.6, -dx * 0.6];
    const c1: XY = [from[0] + out[0], from[1] + out[1]];
    const c2: XY = [to[0] + out[0], to[1] + out[1]];
    commands.push(["C", c1, c2, to]);
    for (let t = 0; t < 1; t += 0.05) {
      const [a, b] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t];
      const [c, d] = [3 * (1 - t) * t ** 2, t ** 3];
      samples.push([
        a * from[0] + b * c1[0] + c * c2[0] + d * to[0],
        a * from[1] + b * c1[1] + c * c2[1] + d * to[1],
      ]);
    }
  });
  const [xs, ys] = [samples.map(([x]) => x), samples.map(([, y]) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [spanX, spanY] = [Math.max(...xs) - left, Math.max(...ys) - top];
  return mapPoints(commands, ([x, y]) => [
    (x - left) / spanX,
    (y - top) / spanY,
  ]);
})();

const cloud = (width: number, height: number) =>
  mapPoints(CLOUD, ([x, y]) => [x * width, y * height]);

const sides = (share: number) => ({ left: share, right: share });

const define = <Name extends string>(shapes: Record<Name, OutlinedShape>) =>
  shapes;

export const OUTLINED_SHAPES = define({
  pill: {
    outline: (w, h) => {
      const r = Math.min(w, h) / 2;
      const k = r * (1 - ROUND);
      return [
        ["M", [r, 0]],
        ["L", [w - r, 0]],
        ["C", [w - k, 0], [w, k], [w, r]],
        ["L", [w, h - r]],
        ["C", [w, h - k], [w - k, h], [w - r, h]],
        ["L", [r, h]],
        ["C", [k, h], [0, h - k], [0, h - r]],
        ["L", [0, r]],
        ["C", [0, k], [k, 0], [r, 0]],
      ];
    },
    insets: (w, h) => sides((Math.min(w, h) * 0.12) / w),
  },
  parallelogram: {
    outline: (w, h, r) => {
      const s = slant(w, h);
      return polygon(
        [
          [s, 0],
          [w, 0],
          [w - s, h],
          [0, h],
        ],
        r,
      );
    },
    insets: (w, h) => sides(slant(w, h) / w / 1.5),
  },
  trapezoid: {
    outline: (w, h, r) => {
      const s = slant(w, h);
      return polygon(
        [
          [s, 0],
          [w - s, 0],
          [w, h],
          [0, h],
        ],
        r,
      );
    },
    insets: (w, h) => sides(slant(w, h) / w / 1.5),
  },
  hexagon: {
    outline: (w, h, r) => {
      const s = slant(w, h);
      return polygon(
        [
          [s, 0],
          [w - s, 0],
          [w, h / 2],
          [w - s, h],
          [s, h],
          [0, h / 2],
        ],
        r,
      );
    },
    insets: (w, h) => sides(slant(w, h) / w / 1.5),
  },
  cylinder: {
    outline: (w, h) => {
      const e = lid(w, h);
      const out = (e * 4) / 3;
      return [
        ["M", [0, e]],
        ["C", [0, e - out], [w, e - out], [w, e]],
        ["L", [w, h - e]],
        ["C", [w, h - e + out], [0, h - e + out], [0, h - e]],
        ["L", [0, e]],
      ];
    },
    details: (w, h) => {
      const e = lid(w, h);
      const out = (e * 4) / 3;
      return [
        ["M", [0, e]],
        ["C", [0, e + out], [w, e + out], [w, e]],
      ];
    },
    insets: (w, h) => ({ top: (lid(w, h) * 1.8) / h }),
  },
  document: {
    outline: (w, h) => {
      const b = wave(h);
      return [
        ["M", [0, 0]],
        ["L", [w, 0]],
        ["L", [w, h - b]],
        [
          "C",
          [w * 0.7, h - b * 3.4],
          [w * 0.35, h + b * 1.6],
          [0, h - b * 0.6],
        ],
        ["L", [0, 0]],
      ];
    },
    insets: () => ({ bottom: 0.14 }),
  },
  subroutine: {
    outline: (w, h, r) =>
      polygon(
        [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ],
        r,
      ),
    details: (w, h) => [
      ["M", [w * 0.1, 0]],
      ["L", [w * 0.1, h]],
      ["M", [w * 0.9, 0]],
      ["L", [w * 0.9, h]],
    ],
    insets: () => sides(0.1),
  },
  cube: {
    outline: (w, h) => {
      const d = depth(w, h);
      return polygon(
        [
          [0, d],
          [d, 0],
          [w, 0],
          [w, h - d],
          [w - d, h],
          [0, h],
        ],
        0,
      );
    },
    details: (w, h) => {
      const d = depth(w, h);
      return [
        ["M", [0, d]],
        ["L", [w - d, d]],
        ["L", [w - d, h]],
        ["M", [w - d, d]],
        ["L", [w, 0]],
      ];
    },
    insets: (w, h) => ({ top: depth(w, h) / h, right: depth(w, h) / w }),
  },
  cloud: {
    outline: cloud,
    insets: () => ({ left: 0.14, right: 0.12, top: 0.18, bottom: 0.14 }),
  },
  person: {
    outline: (w, h) => {
      const head = Math.min(h * 0.22, w * 0.28);
      const neck = head * 2 + h * 0.04;
      return [
        ...ellipse(w / 2, head, head, head),
        ["M", [0, h]],
        ["C", [0, neck - h * 0.02], [w * 0.16, neck], [w / 2, neck]],
        ["C", [w * 0.84, neck], [w, neck - h * 0.02], [w, h]],
        ["L", [0, h]],
      ];
    },
    insets: () => ({ left: 0.1, right: 0.1, top: 0.52 }),
  },
  bubble: {
    outline: (w, h, r) => {
      const floor = h * 0.8;
      return polygon(
        [
          [0, 0],
          [w, 0],
          [w, floor],
          [w * 0.42, floor],
          [w * 0.2, h],
          [w * 0.22, floor],
          [0, floor],
        ],
        r,
      );
    },
    insets: () => ({ bottom: 0.2 }),
  },
  note: {
    outline: (w, h) => {
      const f = fold(w, h);
      return polygon(
        [
          [0, 0],
          [w - f, 0],
          [w, f],
          [w, h],
          [0, h],
        ],
        0,
      );
    },
    details: (w, h) => {
      const f = fold(w, h);
      return [
        ["M", [w - f, 0]],
        ["L", [w - f, f]],
        ["L", [w, f]],
      ];
    },
  },
  triangle: {
    outline: (w, h, r) =>
      polygon(
        [
          [w / 2, 0],
          [w, h],
          [0, h],
        ],
        r,
      ),
    insets: () => ({ left: 0.22, right: 0.22, top: 0.44 }),
  },
  star: {
    outline: (w, h, r) => polygon(scale(STAR, w, h), r / 2),
    insets: () => ({ left: 0.26, right: 0.26, top: 0.32, bottom: 0.24 }),
  },
  heart: {
    outline: (w, h) => [
      ["M", [w / 2, h]],
      ["C", [w * 0.2, h * 0.76], [0, h * 0.56], [0, h * 0.3]],
      ["C", [0, h * 0.12], [w * 0.12, 0], [w * 0.27, 0]],
      ["C", [w * 0.37, 0], [w * 0.46, h * 0.06], [w / 2, h * 0.17]],
      ["C", [w * 0.54, h * 0.06], [w * 0.63, 0], [w * 0.73, 0]],
      ["C", [w * 0.88, 0], [w, h * 0.12], [w, h * 0.3]],
      ["C", [w, h * 0.56], [w * 0.8, h * 0.76], [w / 2, h]],
    ],
    insets: () => ({ left: 0.12, right: 0.12, top: 0.14, bottom: 0.32 }),
  },
  step: {
    outline: (w, h, r) => {
      const s = slant(w, h);
      return polygon(
        [
          [0, 0],
          [w - s, 0],
          [w, h / 2],
          [w - s, h],
          [0, h],
          [s, h / 2],
        ],
        r / 2,
      );
    },
    insets: (w, h) => sides(slant(w, h) / w),
  },
  bigArrow: {
    outline: (w, h, r) => {
      const s = Math.min(w * 0.4, h * 0.6);
      return polygon(
        [
          [0, h * 0.24],
          [w - s, h * 0.24],
          [w - s, 0],
          [w, h / 2],
          [w - s, h],
          [w - s, h * 0.76],
          [0, h * 0.76],
        ],
        r / 2,
      );
    },
    insets: () => ({ right: 0.12, top: 0.24, bottom: 0.24 }),
  },
  plus: {
    outline: (w, h, r) =>
      polygon(
        [
          [w * 0.32, 0],
          [w * 0.68, 0],
          [w * 0.68, h * 0.32],
          [w, h * 0.32],
          [w, h * 0.68],
          [w * 0.68, h * 0.68],
          [w * 0.68, h],
          [w * 0.32, h],
          [w * 0.32, h * 0.68],
          [0, h * 0.68],
          [0, h * 0.32],
          [w * 0.32, h * 0.32],
        ],
        r / 2,
      ),
    insets: () => ({ top: 0.32, bottom: 0.32 }),
  },
});

export type OutlinedShapeName = keyof typeof OUTLINED_SHAPES;

export const getOutlinedShape = (
  element: Pick<ExcalidrawElement, "type" | "customData">,
): OutlinedShape | null => {
  const name = element.type === "rectangle" && element.customData?.shape;
  return name && Object.prototype.hasOwnProperty.call(OUTLINED_SHAPES, name)
    ? OUTLINED_SHAPES[name as OutlinedShapeName]
    : null;
};

const round = (value: number) => Math.round(value * 100) / 100;

export const toSvgPath = (commands: Command[]) =>
  commands
    .map(
      ([type, ...points]) =>
        `${type} ${points
          .map(([x, y]) => `${round(x)} ${round(y)}`)
          .join(", ")}`,
    )
    .join(" ");

/** The outline as lines and curves on the board, before rotation. */
export const getOutline = (
  shape: OutlinedShape,
  element: ExcalidrawElement,
  radius: number,
  /** how much further out, for what keeps its distance */
  offset = 0,
): [LineSegment<GlobalPoint>[], Curve<GlobalPoint>[]] => {
  const [left, top] = [element.x - offset, element.y - offset];
  const at = ([x, y]: XY) => pointFrom<GlobalPoint>(left + x, top + y);
  const lines: LineSegment<GlobalPoint>[] = [];
  const curves: Curve<GlobalPoint>[] = [];
  let last: XY = [0, 0];
  for (const command of shape.outline(
    element.width + offset * 2,
    element.height + offset * 2,
    radius,
  )) {
    const end = command[command.length - 1] as XY;
    if (command[0] === "L" && (last[0] !== end[0] || last[1] !== end[1])) {
      lines.push(lineSegment(at(last), at(end)));
    } else if (command[0] === "C") {
      curves.push(curve(at(last), at(command[1]), at(command[2]), at(end)));
    }
    last = end;
  }
  return [lines, curves];
};

/** Where text goes, as shares of the size. */
export const getTextInsets = (element: ExcalidrawElement) => {
  const {
    left = 0,
    right = 0,
    top = 0,
    bottom = 0,
  } = getOutlinedShape(element)?.insets?.(
    Math.max(element.width, 1),
    Math.max(element.height, 1),
  ) ?? {};
  return { left, right, top, bottom };
};
