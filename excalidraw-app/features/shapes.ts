import { OUTLINED_SHAPES, toSvgPath } from "@excalidraw/element";

import type { OutlinedShapeName } from "@excalidraw/element";

export type AddableShape = {
  name: string;
  keywords: string[];
  type: "rectangle" | "diamond" | "ellipse";
  shape?: OutlinedShapeName;
  width: number;
  height: number;
};

const outlined = (
  shape: OutlinedShapeName,
  name: string,
  keywords: string[],
  width = 160,
  height = 100,
): AddableShape => ({
  name,
  keywords,
  type: "rectangle",
  shape,
  width,
  height,
});

/** In the order they're needed most. Seven to a row. */
export const SHAPES: AddableShape[] = [
  {
    name: "Rectangle",
    keywords: ["box", "process", "square"],
    type: "rectangle",
    width: 160,
    height: 100,
  },
  outlined("pill", "Start or end", ["terminator", "pill", "oval"], 160, 70),
  {
    name: "Decision",
    keywords: ["diamond", "if", "question", "rhombus"],
    type: "diamond",
    width: 180,
    height: 130,
  },
  {
    name: "Circle",
    keywords: ["ellipse", "round", "oval"],
    type: "ellipse",
    width: 130,
    height: 130,
  },
  outlined("parallelogram", "Input or output", ["parallelogram", "data"]),
  outlined("document", "Document", ["file", "paper", "report"]),
  outlined("cylinder", "Database", ["cylinder", "storage", "disk"], 130, 130),
  outlined("subroutine", "Subprocess", ["subroutine", "function", "module"]),
  outlined("hexagon", "Hexagon", ["preparation", "setup"]),
  outlined("trapezoid", "Manual step", ["trapezoid", "by hand"]),
  outlined("step", "Step", ["chevron", "phase", "roadmap", "timeline"]),
  outlined("bigArrow", "Block arrow", ["direction", "next"]),
  outlined("cloud", "Cloud", ["internet", "network", "service"], 180, 120),
  outlined("cube", "Server", ["cube", "box", "container", "3d"], 130, 130),
  outlined("person", "Person", ["user", "actor", "customer"], 110, 150),
  outlined("bubble", "Speech bubble", ["comment", "talk", "quote"], 180, 120),
  outlined("note", "Card", ["note", "page", "folded corner"], 160, 120),
  outlined("triangle", "Triangle", ["pyramid", "warning"], 150, 130),
  outlined("star", "Star", ["favorite", "rating"], 150, 150),
  outlined("heart", "Heart", ["love", "like"], 140, 130),
  outlined("plus", "Plus", ["cross", "health", "add"], 130, 130),
];

const [WIDTH, HEIGHT] = [24, 18];

/** The path of a small picture of a shape, on a canvas of 28 by 24. */
export const getShapePath = ({ type, shape, width, height }: AddableShape) => {
  const scale = Math.min(WIDTH / width, HEIGHT / height);
  const [w, h] = [width * scale, height * scale];
  if (type === "diamond") {
    return {
      d: `M ${w / 2} 0 L ${w} ${h / 2} L ${w / 2} ${h} L 0 ${h / 2} Z`,
      w,
      h,
    };
  }
  if (type === "ellipse") {
    const [rx, ry] = [w / 2, h / 2];
    return {
      d: `M 0 ${ry} A ${rx} ${ry} 0 0 1 ${w} ${ry} A ${rx} ${ry} 0 0 1 0 ${ry} Z`,
      w,
      h,
    };
  }
  if (!shape) {
    return { d: `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`, w, h };
  }
  const { outline, details } = OUTLINED_SHAPES[shape];
  return {
    d: toSvgPath([...outline(w, h, 0), ...(details?.(w, h) ?? [])]),
    w,
    h,
  };
};
