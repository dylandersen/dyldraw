import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import {
  Scene,
  elementOverlapsWithFrame,
  getBoundTextElement,
  getCommonBounds,
  getOutlinedShape,
  intersectElementWithLineSegment,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isElbowArrow,
  isFlowchartNodeElement,
  isFrameLikeElement,
  isTextElement,
  measureText,
  newArrowElement,
  newElement,
  newTextElement,
  redrawTextBoundingBox,
  updateBoundElements,
} from "@excalidraw/element";
import {
  COLOR_PALETTE,
  DEFAULT_FONT_FAMILY,
  ROUNDNESS,
  arrayToMap,
  getFontString,
  getLineHeight,
} from "@excalidraw/common";
import { lineSegment, pointDistance, pointFrom } from "@excalidraw/math";

import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";
import type { ExcalidrawElementSkeleton } from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElement,
  FixedPointBinding,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { PASTELS, edit, getSelection, inReadingOrder, reveal } from "./edit";
import { layOut } from "./layout";

import type { LayoutDirection, LayoutEdge, LayoutNode } from "./layout";
import type { Outline } from "./outline";

type API = ExcalidrawImperativeAPI;
type Bindable = NonDeleted<ExcalidrawBindableElement>;
type Point = { x: number; y: number };

export type Side = "up" | "right" | "down" | "left";

const OPPOSITE: Record<Side, Side> = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
};

const GAP = 5;

/** The middle of a side, from 0 to 1 across the shape. */
const getSidePoint = (
  shape: ExcalidrawElement,
  side: Side,
): [number, number] => {
  const { width, height } = shape;
  if (getOutlinedShape(shape)) {
    // the edge of a triangle or a cloud isn't where the box around it ends
    const upright = { ...shape, x: 0, y: 0, angle: 0 as Radians };
    const [dx, dy] = {
      up: [0, -height],
      down: [0, height],
      left: [-width, 0],
      right: [width, 0],
    }[side];
    const center = pointFrom<GlobalPoint>(width / 2, height / 2);
    const [edge] = intersectElementWithLineSegment(
      upright,
      arrayToMap([upright]),
      lineSegment(
        center,
        pointFrom<GlobalPoint>(center[0] + dx, center[1] + dy),
      ),
      GAP,
    ).sort((a, b) => pointDistance(b, center) - pointDistance(a, center));
    if (edge) {
      const [x, y] = [edge[0] / width, edge[1] / height];
      return dx ? [x, 0.5001] : [0.5001, y];
    }
  }
  // exactly a half would make the arrow undecided about its side
  const middle = 0.5001;
  switch (side) {
    case "up":
      return [middle, -GAP / height];
    case "down":
      return [middle, 1 + GAP / height];
    case "left":
      return [-GAP / width, middle];
    case "right":
      return [1 + GAP / width, middle];
  }
};

/** The side of `from` that looks at `to`. */
const getFacingSide = (
  from: ExcalidrawElement,
  to: ExcalidrawElement,
): Side => {
  const right = to.x - (from.x + from.width);
  const left = from.x - (to.x + to.width);
  const down = to.y - (from.y + from.height);
  const up = from.y - (to.y + to.height);
  if (Math.max(left, right) > Math.max(up, down)) {
    return right > left ? "right" : "left";
  }
  return down > up ? "down" : "up";
};

type ArrowLook = Pick<
  ExcalidrawArrowElement,
  | "strokeColor"
  | "strokeWidth"
  | "strokeStyle"
  | "roughness"
  | "opacity"
  | "startArrowhead"
  | "endArrowhead"
  | "roundness"
> & { elbowed: boolean };

/** New arrows look like the ones the shape has, so a mind map stays one. */
const getArrowLook = (element: Bindable, scene: Scene): ArrowLook => {
  const map = scene.getNonDeletedElementsMap();
  const arrows = (element.boundElements ?? []).flatMap(({ id }) => {
    const arrow = map.get(id);
    return arrow && isArrowElement(arrow) ? [arrow] : [];
  });
  const last = arrows[arrows.length - 1];
  const { strokeColor, strokeWidth, roughness, opacity } = last ?? element;
  return {
    strokeColor:
      strokeColor === "transparent" ? COLOR_PALETTE.black : strokeColor,
    strokeWidth,
    roughness,
    opacity,
    strokeStyle: last?.strokeStyle ?? "solid",
    startArrowhead: last?.startArrowhead ?? null,
    endArrowhead: last ? last.endArrowhead : "arrow",
    elbowed: last ? isElbowArrow(last) : true,
    roundness: last?.roundness ?? null,
  };
};

const append = (scene: Scene, elements: ExcalidrawElement[]) =>
  scene.replaceAllElements(
    [...scene.getElementsIncludingDeleted(), ...elements],
    { skipValidation: true },
  );

const bind = (
  arrow: ExcalidrawArrowElement,
  end: "startBinding" | "endBinding",
  shape: ExcalidrawBindableElement,
  side: Side,
) => {
  const binding: FixedPointBinding = {
    elementId: shape.id,
    mode: "orbit",
    fixedPoint: isElbowArrow(arrow)
      ? getSidePoint(shape, side)
      : [0.5001, 0.5001],
  };
  return { [end]: binding };
};

/** Joins two shapes of a scene with an arrow that stays attached. */
export const connect = (
  scene: Scene,
  from: Bindable,
  to: Bindable,
  {
    side = getFacingSide(from, to),
    endSide = getFacingSide(to, from),
    look = getArrowLook(from, scene),
    label,
  }: { side?: Side; endSide?: Side; look?: ArrowLook; label?: string } = {},
) => {
  const getPoint = (shape: ExcalidrawElement, at: Side) => {
    const [x, y] = getSidePoint(shape, at);
    return [shape.x + x * shape.width, shape.y + y * shape.height];
  };
  const [x1, y1] = getPoint(from, side);
  const [x2, y2] = getPoint(to, endSide);
  const arrow = newArrowElement({
    type: "arrow",
    ...look,
    x: x1,
    y: y1,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
    points: [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(x2 - x1, y2 - y1),
    ],
    frameId: from.frameId === to.frameId ? from.frameId : null,
  }) as NonDeleted<ExcalidrawArrowElement>;
  append(scene, [arrow]);
  scene.mutateElement(arrow, {
    ...bind(arrow, "startBinding", from, side),
    ...bind(arrow, "endBinding", to, endSide),
  });
  for (const shape of [from, to]) {
    scene.mutateElement(shape, {
      boundElements: [
        ...(shape.boundElements ?? []),
        { id: arrow.id, type: "arrow" },
      ],
    });
  }
  updateBoundElements(from, scene);
  if (label) {
    const text = newTextElement({
      x: arrow.x,
      y: arrow.y,
      text: label,
      fontSize: 16,
      strokeColor: look.strokeColor,
      containerId: arrow.id,
      textAlign: "center",
      verticalAlign: "middle",
      frameId: arrow.frameId,
    });
    append(scene, [text]);
    scene.mutateElement(arrow, {
      boundElements: [{ id: text.id, type: "text" }],
    });
    redrawTextBoundingBox(text, arrow, scene);
  }
  return arrow;
};

const isShape = (element: ExcalidrawElement | undefined): element is Bindable =>
  !!element &&
  !element.isDeleted &&
  isBindableElement(element) &&
  !isFrameLikeElement(element) &&
  !(isTextElement(element) && isBoundToContainer(element));

const getShapes = (scene: Scene) =>
  (scene.getNonDeletedElements() as readonly ExcalidrawElement[]).filter(
    isShape,
  );

/** The shape under a point, for dropping an arrow on it. */
export const getShapeAt = (api: API, { x, y }: Point, exceptId: string) => {
  const elements = api.getSceneElements();
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (
      element.id !== exceptId &&
      !element.locked &&
      isShape(element) &&
      x >= element.x &&
      x <= element.x + element.width &&
      y >= element.y &&
      y <= element.y + element.height
    ) {
      return element;
    }
  }
  return null;
};

const select = (api: API, id: string) =>
  api.updateScene({
    appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {} },
  });

/** Joins two shapes that are on the board. */
export const connectShapes = (
  api: API,
  fromId: string,
  toId: string,
  side?: Side,
) =>
  edit(api, (scene) => {
    const from = scene.getNonDeletedElement(fromId) ?? undefined;
    const to = scene.getNonDeletedElement(toId) ?? undefined;
    if (isShape(from) && isShape(to)) {
      connect(scene, from, to, { side });
    }
  });

/** Arrows from each selected shape to the next one. */
export const connectSelected = (api: API) => {
  const ids = inReadingOrder(getSelection(api)).map(({ id }) => id);
  edit(api, (scene) => {
    const shapes = ids
      .map((id) => scene.getNonDeletedElement(id) ?? undefined)
      .filter(isShape);
    shapes.slice(1).forEach((to, index) => connect(scene, shapes[index], to));
  });
};

const NEXT_TO = 90;

/**
 * Adds a shape like this one, with an arrow to it: around `at`, or else next
 * to `side` where nothing is in the way.
 */
export const addConnectedShape = (
  api: API,
  fromId: string,
  side: Side,
  at?: Point,
) => {
  let addedId: string | null = null;
  edit(api, (scene) => {
    const from = scene.getNonDeletedElement(fromId) ?? undefined;
    if (!isShape(from)) {
      return;
    }
    const { width, height } = from;
    const isSideways = side === "left" || side === "right";
    const sign = side === "left" || side === "up" ? -1 : 1;
    let spot = at;
    if (!spot) {
      const taken = scene
        .getNonDeletedElements()
        .filter(
          (element) => !isFrameLikeElement(element) && !isArrowElement(element),
        );
      const isFree = ({ x, y }: Point) =>
        taken.every(
          (other) =>
            other.x >= x + width / 2 ||
            other.x + other.width <= x - width / 2 ||
            other.y >= y + height / 2 ||
            other.y + other.height <= y - height / 2,
        );
      const next = {
        x: from.x + width / 2 + (isSideways ? sign * (width + NEXT_TO) : 0),
        y: from.y + height / 2 + (isSideways ? 0 : sign * (height + NEXT_TO)),
      };
      // straight ahead first, then to one side and the other in turn
      const step = (isSideways ? height : width) + 40;
      for (let i = 0; i < 40 && !spot; i++) {
        const shift = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * step;
        const candidate = isSideways
          ? { x: next.x, y: next.y + shift }
          : { x: next.x + shift, y: next.y };
        if (isFree(candidate)) {
          spot = candidate;
        }
      }
      spot ??= next;
    }
    const shape = newElement({
      type: isFlowchartNodeElement(from) ? from.type : "rectangle",
      x: spot.x - width / 2,
      y: spot.y - height / 2,
      width,
      height,
      ...(isFlowchartNodeElement(from) && {
        strokeColor: from.strokeColor,
        backgroundColor: from.backgroundColor,
        fillStyle: from.fillStyle,
        strokeWidth: from.strokeWidth,
        strokeStyle: from.strokeStyle,
        roughness: from.roughness,
        roundness: from.roundness,
        opacity: from.opacity,
        customData: from.customData,
      }),
    }) as Bindable;
    const frame = from.frameId && scene.getNonDeletedElement(from.frameId);
    if (
      frame &&
      isFrameLikeElement(frame) &&
      elementOverlapsWithFrame(shape, frame, scene.getNonDeletedElementsMap())
    ) {
      Object.assign(shape, { frameId: frame.id });
    }
    append(scene, [shape]);
    connect(scene, from, shape, {
      side,
      ...(!at && { endSide: OPPOSITE[side] }),
    });
    addedId = shape.id;
  });
  if (addedId) {
    select(api, addedId);
  }
  return addedId;
};

// layout
// -----------------------------------------------------------------------------

/** An arrow without a head at its end points the other way, if at all. */
const getEdge = (arrow: ExcalidrawArrowElement): LayoutEdge | null => {
  const from = arrow.startBinding?.elementId;
  const to = arrow.endBinding?.elementId;
  if (!from || !to) {
    return null;
  }
  return arrow.startArrowhead && !arrow.endArrowhead
    ? { from: to, to: from }
    : { from, to };
};

/** The way most of the arrows lead already. */
const guessDirection = (
  shapes: Map<string, ExcalidrawElement>,
  edges: LayoutEdge[],
): LayoutDirection => {
  let sideways = 0;
  for (const { from, to } of edges) {
    const [a, b] = [shapes.get(from), shapes.get(to)];
    if (a && b) {
      const side = getFacingSide(a, b);
      sideways += side === "left" || side === "right" ? 1 : -1;
    }
  }
  return sideways > 0 ? "right" : "down";
};

/**
 * What leads onward goes from front to back. What leads back, or would run
 * into another shape, goes around on the side.
 */
const getFlowSides = (
  way: LayoutDirection,
  from: ExcalidrawElement,
  to: ExcalidrawElement,
  shapes: readonly ExcalidrawElement[],
): [Side, Side] => {
  const isDown = way === "down";
  const [x1, y1] = isDown
    ? [from.x + from.width / 2, from.y + from.height]
    : [from.x + from.width, from.y + from.height / 2];
  const [x2, y2] = isDown
    ? [to.x + to.width / 2, to.y]
    : [to.x, to.y + to.height / 2];
  const isOnward = isDown ? y2 >= y1 : x2 >= x1;
  const isBlocked = () =>
    shapes.some(
      (shape) =>
        shape.id !== from.id &&
        shape.id !== to.id &&
        [...Array(19).keys()].some((index) => {
          const share = (index + 1) / 20;
          const x = x1 + (x2 - x1) * share;
          const y = y1 + (y2 - y1) * share;
          return (
            x > shape.x &&
            x < shape.x + shape.width &&
            y > shape.y &&
            y < shape.y + shape.height
          );
        }),
    );
  if (isOnward && !isBlocked()) {
    return isDown ? ["down", "up"] : ["right", "left"];
  }
  return isDown ? ["right", "right"] : ["down", "down"];
};

const arrange = (
  scene: Scene,
  shapes: Bindable[],
  direction?: LayoutDirection,
) => {
  const map = scene.getNonDeletedElementsMap();
  // what's grouped with a shape moves along with it
  const groupOf = (element: ExcalidrawElement) =>
    element.groupIds[element.groupIds.length - 1];
  const units = new Map<string, NonDeletedExcalidrawElement[]>();
  const unitOf = new Map<string, string>();
  for (const shape of shapes) {
    const group = groupOf(shape);
    const unit = group ?? shape.id;
    unitOf.set(shape.id, unit);
    if (!units.has(unit)) {
      units.set(
        unit,
        group
          ? scene
              .getNonDeletedElements()
              .filter((element) => groupOf(element) === group)
          : [shape],
      );
    }
  }
  const arrows = scene.getNonDeletedElements().flatMap((element) => {
    const edge = isArrowElement(element) && getEdge(element);
    return edge && unitOf.has(edge.from) && unitOf.has(edge.to)
      ? [element as NonDeleted<ExcalidrawArrowElement>]
      : [];
  });
  const edges = arrows.map((arrow) => getEdge(arrow)!);
  const way =
    direction ?? guessDirection(arrayToMap(shapes) as Map<string, any>, edges);
  const nodes: LayoutNode[] = [...units].map(([id, members]) => {
    const [x1, y1, x2, y2] = getCommonBounds(members);
    return { id, x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  });
  const spots = layOut(
    nodes,
    edges.map(({ from, to }) => ({
      from: unitOf.get(from)!,
      to: unitOf.get(to)!,
    })),
    way,
  );
  for (const node of nodes) {
    const spot = spots.get(node.id)!;
    const [dx, dy] = [spot.x - node.x, spot.y - node.y];
    for (const element of units.get(node.id)!) {
      const label = getBoundTextElement(element, map);
      for (const part of label ? [element, label] : [element]) {
        scene.mutateElement(part, { x: part.x + dx, y: part.y + dy });
      }
    }
  }
  for (const arrow of arrows) {
    const from = map.get(arrow.startBinding!.elementId) as Bindable;
    const to = map.get(arrow.endBinding!.elementId) as Bindable;
    const isBack = arrow.startArrowhead && !arrow.endArrowhead;
    const [a, b] = isBack ? [to, from] : [from, to];
    const sides = getFlowSides(way, a, b, shapes);
    const [side, endSide] = isBack ? [sides[1], sides[0]] : sides;
    if (isElbowArrow(arrow)) {
      scene.mutateElement(arrow, { fixedSegments: null });
    } else if (arrow.points.length > 2) {
      scene.mutateElement(arrow, {
        points: [arrow.points[0], arrow.points[arrow.points.length - 1]],
      });
    }
    scene.mutateElement(arrow, {
      ...bind(arrow, "startBinding", from, side),
      ...bind(arrow, "endBinding", to, endSide),
    });
  }
  for (const shape of shapes) {
    updateBoundElements(shape, scene);
  }
};

const getConnected = (api: API) => {
  const ids = new Set<string>();
  for (const element of api.getSceneElements()) {
    const edge = isArrowElement(element) && getEdge(element);
    if (edge) {
      ids.add(edge.from).add(edge.to);
    }
  }
  return ids;
};

export const hasDiagram = (api: API) => getConnected(api).size > 1;

/**
 * Lays out what's connected with arrows: the selected shapes, everything
 * that hangs on the only selected one, or every diagram on the board.
 */
export const tidyDiagram = (api: API, direction?: LayoutDirection) => {
  const connected = getConnected(api);
  let ids = new Set(
    getSelection(api)
      .map(({ id }) => id)
      .filter((id) => connected.has(id)),
  );
  if (!ids.size) {
    ids = connected;
  } else if (ids.size === 1) {
    const edges = api.getSceneElements().flatMap((element) => {
      const edge = isArrowElement(element) && getEdge(element);
      return edge ? [edge] : [];
    });
    for (let size = 0; size !== ids.size; ) {
      size = ids.size;
      for (const { from, to } of edges) {
        if (ids.has(from) || ids.has(to)) {
          ids.add(from).add(to);
        }
      }
    }
  }
  edit(api, (scene) => {
    const shapes = getShapes(scene).filter(
      (shape) => ids.has(shape.id) && !shape.locked,
    );
    if (shapes.length > 1) {
      arrange(scene, shapes, direction);
    }
  });
  reveal(
    api,
    api.getSceneElements().filter(({ id }) => ids.has(id)),
  );
};

// from text
// -----------------------------------------------------------------------------

export type DiagramKind = "right" | "down" | "map";

const FONT_SIZE = 20;
const MAX_TEXT_WIDTH = 220;

const getNodeSize = (label: string, isTopic: boolean) => {
  const fontSize = isTopic ? 28 : FONT_SIZE;
  const { width } = measureText(
    label,
    getFontString({ fontSize, fontFamily: DEFAULT_FONT_FAMILY }),
    getLineHeight(DEFAULT_FONT_FAMILY),
  );
  return {
    width: Math.max(isTopic ? 180 : 120, Math.min(MAX_TEXT_WIDTH, width) + 40),
    height: isTopic ? 80 : 56,
    fontSize,
  };
};

/** A finished diagram, somewhere around the origin. */
export const buildDiagram = (
  { nodes, edges }: Outline,
  kind: DiagramKind,
): ExcalidrawElement[] => {
  const isTree =
    nodes.length > 1 && nodes.filter(({ depth }) => depth === 0).length === 1;
  const converted = convertToExcalidrawElements(
    nodes.map(({ id, label, depth, branch }) => {
      const isTopic = depth === 0 && isTree;
      const { fontSize, ...size } = getNodeSize(label, isTopic);
      return {
        type: "rectangle",
        id,
        x: 0,
        y: 0,
        ...size,
        strokeColor: COLOR_PALETTE.black,
        backgroundColor: PASTELS[branch % PASTELS.length],
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
        label: { text: label, fontSize },
      } as ExcalidrawElementSkeleton;
    }),
  );
  const scene = new Scene(converted, { skipValidation: true });
  const shapes = getShapes(scene);
  // the converter gives them new ids, in the same order
  const shapeOf = new Map(nodes.map(({ id }, index) => [id, shapes[index]]));
  const linked = edges.map((edge) => ({
    ...edge,
    from: shapeOf.get(edge.from)!,
    to: shapeOf.get(edge.to)!,
  }));

  const look: ArrowLook = {
    strokeColor: COLOR_PALETTE.black,
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    startArrowhead: null,
    endArrowhead: kind === "map" ? null : "arrow",
    elbowed: true,
    roundness: null,
  };
  const place = (
    members: Bindable[],
    direction: LayoutDirection,
    isMirrored = false,
  ) => {
    const ids = new Set(members.map(({ id }) => id));
    const spots = layOut(
      // in the order they were written
      members.map((shape, index) => ({
        id: shape.id,
        x: direction === "down" ? index * 1000 : 0,
        y: direction === "down" ? 0 : index * 1000,
        width: shape.width,
        height: shape.height,
      })),
      linked
        .filter(({ from, to }) => ids.has(from.id) && ids.has(to.id))
        .map(({ from, to }) => ({ from: from.id, to: to.id })),
      direction,
    );
    const root = members[0];
    const origin = spots.get(root.id)!;
    for (const shape of members) {
      const spot = spots.get(shape.id)!;
      const x = spot.x - origin.x;
      const next = {
        x: isMirrored ? root.width - x - shape.width : x,
        y: spot.y - origin.y,
      };
      const label = getBoundTextElement(
        shape,
        scene.getNonDeletedElementsMap(),
      );
      if (label) {
        scene.mutateElement(label, {
          x: label.x + next.x - shape.x,
          y: label.y + next.y - shape.y,
        });
      }
      scene.mutateElement(shape, next);
    }
  };

  const roots = shapes.filter(
    (shape) => !linked.some(({ to }) => to.id === shape.id),
  );
  if (kind === "map" && roots.length === 1) {
    // half of the branches on either side of the topic
    const [root] = roots;
    const childrenOf = (shape: Bindable) =>
      linked.filter(({ from }) => from.id === shape.id).map(({ to }) => to);
    const withDescendants = (shape: Bindable, seen: Set<Bindable>): void => {
      if (!seen.has(shape)) {
        seen.add(shape);
        childrenOf(shape).forEach((child) => withDescendants(child, seen));
      }
    };
    const branches = childrenOf(root);
    const half = Math.ceil(branches.length / 2);
    const right = new Set<Bindable>([root]);
    const left = new Set<Bindable>([root]);
    branches.slice(0, half).forEach((shape) => withDescendants(shape, right));
    branches
      .slice(half)
      .filter((shape) => !right.has(shape))
      .forEach((shape) => withDescendants(shape, left));
    place([...right], "right");
    if (left.size > 1) {
      place([...left], "right", true);
    }
  } else if (shapes.length) {
    place(shapes, kind === "map" ? "right" : kind);
  }

  for (const { from, to, label } of linked) {
    const [side, endSide] =
      kind === "map"
        ? [getFacingSide(from, to), getFacingSide(to, from)]
        : getFlowSides(kind, from, to, shapes);
    connect(scene, from, to, { side, endSide, look, label });
  }
  return scene.getElementsIncludingDeleted() as ExcalidrawElement[];
};
