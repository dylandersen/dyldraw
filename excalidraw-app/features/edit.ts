import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import {
  Scene,
  getBoundTextElement,
  getCommonBounds,
  getContainerElement,
  getElementBounds,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isFrameLikeElement,
  isLinearElement,
  isTextElement,
  redrawTextBoundingBox,
  updateBoundElements,
} from "@excalidraw/element";
import {
  COLOR_PALETTE,
  ROUGHNESS,
  ROUNDNESS,
  arrayToMap,
  randomId,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";

import type { ExcalidrawElementSkeleton } from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawTextElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { stickyNoteSkeleton } from "./templates";

type API = ExcalidrawImperativeAPI;

const GAP = 40;

export const PASTELS = [
  COLOR_PALETTE.yellow[1],
  COLOR_PALETTE.pink[1],
  COLOR_PALETTE.blue[1],
  COLOR_PALETTE.green[1],
  COLOR_PALETTE.orange[1],
  COLOR_PALETTE.violet[1],
  COLOR_PALETTE.teal[1],
];

// selection
// -----------------------------------------------------------------------------

/** What's selected, without the text that belongs to a selected shape. */
export const getSelection = (api: API) => {
  const { selectedElementIds } = api.getAppState();
  return api
    .getSceneElements()
    .filter(
      (element) =>
        selectedElementIds[element.id] &&
        !(isTextElement(element) && isBoundToContainer(element)),
    );
};

const select = (api: API, elements: readonly ExcalidrawElement[]) =>
  api.updateScene({
    appState: {
      selectedElementIds: Object.fromEntries(
        elements.map((element) => [element.id, true as const]),
      ),
      selectedGroupIds: {},
      editingGroupId: null,
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });

const selectable = (api: API) =>
  api
    .getSceneElements()
    .filter(
      (element) =>
        !element.locked &&
        !(isTextElement(element) && isBoundToContainer(element)),
    );

const selectLike =
  (isAlike: (a: ExcalidrawElement, b: ExcalidrawElement) => boolean) =>
  (api: API) => {
    const selected = getSelection(api);
    select(
      api,
      selectable(api).filter((element) =>
        selected.some((other) => isAlike(element, other)),
      ),
    );
  };

export const selectSameKind = selectLike((a, b) => a.type === b.type);
export const selectSameFill = selectLike(
  (a, b) => a.backgroundColor === b.backgroundColor,
);
export const selectSameStroke = selectLike(
  (a, b) => a.strokeColor === b.strokeColor,
);

export const invertSelection = (api: API) => {
  const { selectedElementIds } = api.getAppState();
  select(
    api,
    selectable(api).filter((element) => !selectedElementIds[element.id]),
  );
};

export const selectAllText = (api: API) =>
  select(api, selectable(api).filter(isTextElement));

export const selectAllArrows = (api: API) =>
  select(api, selectable(api).filter(isLinearElement));

// changing elements
// -----------------------------------------------------------------------------

/**
 * Runs `change` on a copy of the scene, so that everything it touches ends up
 * in a single undo step and nothing is mutated behind the editor's back.
 */
export const edit = (api: API, change: (scene: Scene) => void) => {
  const originals = api.getSceneElementsIncludingDeleted();
  const scene = new Scene(
    originals.map((element) => ({ ...element })) as ExcalidrawElement[],
    { skipValidation: true },
  );
  change(scene);
  const before = arrayToMap(originals);
  api.updateScene({
    elements: scene.getElementsIncludingDeleted().map((element) => {
      const original = before.get(element.id);
      return original?.version === element.version ? original : element;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
};

const editSelected = (
  api: API,
  change: (
    elements: NonDeletedExcalidrawElement[],
    scene: Scene,
  ) => void | boolean,
) => {
  const ids = new Set(getSelection(api).map((element) => element.id));
  edit(api, (scene) => {
    const elements = scene
      .getNonDeletedElements()
      .filter((element) =>
        ids.has(element.id),
      ) as NonDeletedExcalidrawElement[];
    change(elements, scene);
  });
};

/** Moves an element with its label, and keeps its arrows attached. */
const place = (
  element: NonDeletedExcalidrawElement,
  {
    x,
    y,
    width = element.width,
    height = element.height,
  }: {
    x: number;
    y: number;
    width?: number;
    height?: number;
  },
  scene: Scene,
) => {
  scene.mutateElement(element, { x, y, width, height });
  const label = getBoundTextElement(element, scene.getNonDeletedElementsMap());
  if (label) {
    redrawTextBoundingBox(label, element, scene);
  }
  if (isBindableElement(element)) {
    updateBoundElements(element, scene);
  }
};

/** Texts in the selection, including the labels of selected shapes. */
const forEachText = (
  api: API,
  change: (text: ExcalidrawTextElement) => string,
) =>
  editSelected(api, (elements, scene) => {
    const map = scene.getNonDeletedElementsMap();
    for (const element of elements) {
      const text = isTextElement(element)
        ? element
        : getBoundTextElement(element, map);
      if (text) {
        setText(text, change(text), scene);
      }
    }
  });

const setText = (text: ExcalidrawTextElement, value: string, scene: Scene) => {
  if (value === text.originalText) {
    return;
  }
  const container = getContainerElement(text, scene.getNonDeletedElementsMap());
  scene.mutateElement(text, { originalText: value, text: value });
  redrawTextBoundingBox(text, container, scene);
};

const SMALL_WORDS = /^(a|an|and|as|at|but|by|for|in|of|on|or|the|to|with)$/;

export const TEXT_CASES = {
  upper: (text: string) => text.toLocaleUpperCase(),
  lower: (text: string) => text.toLocaleLowerCase(),
  title: (text: string) =>
    text
      .toLocaleLowerCase()
      .replace(/\p{L}[\p{L}\p{N}'’]*/gu, (word, offset: number) =>
        offset > 0 && SMALL_WORDS.test(word)
          ? word
          : word[0].toLocaleUpperCase() + word.slice(1),
      ),
  sentence: (text: string) =>
    text
      .toLocaleLowerCase()
      .replace(/(^|[.!?]\s+|\n)(\p{L})/gu, (match) =>
        match.toLocaleUpperCase(),
      ),
};

export const changeCase = (api: API, to: keyof typeof TEXT_CASES) =>
  forEachText(api, (text) => TEXT_CASES[to](text.originalText));

const BULLET = /^\s*(?:[•–-]|\d+[.)])\s+/;

export const toggleList = (api: API, kind: "bullets" | "numbers") =>
  forEachText(api, ({ originalText }) => {
    const lines = originalText.split("\n");
    const written = lines.filter((line) => line.trim());
    const isOn = (line: string) =>
      kind === "bullets" ? /^\s*•\s/.test(line) : /^\s*\d+[.)]\s/.test(line);
    const remove = written.length > 0 && written.every(isOn);
    let number = 0;
    return lines
      .map((line) => {
        const bare = line.replace(BULLET, "");
        if (remove || !bare.trim()) {
          return bare;
        }
        return kind === "bullets" ? `• ${bare}` : `${++number}. ${bare}`;
      })
      .join("\n");
  });

const countMatches = (text: string, query: string) =>
  query ? text.toLowerCase().split(query.toLowerCase()).length - 1 : 0;

export const countText = (api: API, query: string) =>
  api
    .getSceneElements()
    .reduce(
      (sum, element) =>
        sum +
        (isTextElement(element)
          ? countMatches(element.originalText, query)
          : 0),
      0,
    );

export const replaceText = (api: API, query: string, replacement: string) => {
  const count = countText(api, query);
  if (count) {
    const pattern = new RegExp(
      query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "gi",
    );
    edit(api, (scene) => {
      for (const element of scene.getNonDeletedElements()) {
        if (isTextElement(element)) {
          setText(
            element,
            element.originalText.replace(pattern, () => replacement),
            scene,
          );
        }
      }
    });
  }
  return count;
};

// arranging
// -----------------------------------------------------------------------------

/** Reading order: rows from top to bottom, each from left to right. */
const inReadingOrder = <T extends ExcalidrawElement>(
  elements: readonly T[],
) => {
  const rows: T[][] = [];
  for (const element of [...elements].sort((a, b) => a.y - b.y)) {
    const row = rows[rows.length - 1];
    const first = row?.[0];
    if (first && element.y < first.y + first.height / 2) {
      row.push(element);
    } else {
      rows.push([element]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
};

const isArrangeable = (element: ExcalidrawElement) =>
  !isArrowElement(element) && !element.locked && !isFrameLikeElement(element);

/** Lays the selection out in a neat grid that starts where it is now. */
export const tidyUp = (api: API, columns?: number) =>
  editSelected(api, (elements, scene) => {
    const items = inReadingOrder(elements.filter(isArrangeable));
    if (items.length < 2) {
      return;
    }
    const [left, top] = getCommonBounds(items);
    const perRow = columns ?? Math.ceil(Math.sqrt(items.length));
    const widths = Array.from({ length: perRow }, (_, column) =>
      Math.max(
        0,
        ...items
          .filter((_, index) => index % perRow === column)
          .map((item) => item.width),
      ),
    );
    let y = top;
    for (let start = 0; start < items.length; start += perRow) {
      const row = items.slice(start, start + perRow);
      let x = left;
      for (const [column, item] of row.entries()) {
        place(item, { x, y }, scene);
        x += widths[column] + GAP;
      }
      y += Math.max(...row.map((item) => item.height)) + GAP;
    }
  });

export const matchSize = (api: API, dimension: "width" | "height" | "both") =>
  editSelected(api, (elements, scene) => {
    const items = elements.filter(
      (element) =>
        isArrangeable(element) &&
        !isLinearElement(element) &&
        element.type !== "freedraw" &&
        !isTextElement(element),
    );
    const width = Math.max(...items.map((item) => item.width));
    const height = Math.max(...items.map((item) => item.height));
    for (const item of items) {
      place(
        item,
        {
          x: item.x,
          y: item.y,
          width: dimension === "height" ? item.width : width,
          height: dimension === "width" ? item.height : height,
        },
        scene,
      );
    }
  });

export const swapPlaces = (api: API) =>
  editSelected(api, (elements, scene) => {
    const [a, b] = elements.filter(isArrangeable);
    if (!a || !b) {
      return;
    }
    const centerOf = (element: ExcalidrawElement) => [
      element.x + element.width / 2,
      element.y + element.height / 2,
    ];
    const [ax, ay] = centerOf(a);
    const [bx, by] = centerOf(b);
    place(a, { x: bx - a.width / 2, y: by - a.height / 2 }, scene);
    place(b, { x: ax - b.width / 2, y: ay - b.height / 2 }, scene);
  });

export const rotateSelected = (api: API, degrees: number | null) =>
  editSelected(api, (elements, scene) => {
    for (const element of elements) {
      if (isFrameLikeElement(element) || isArrowElement(element)) {
        continue;
      }
      const angle =
        degrees === null
          ? 0
          : (element.angle + (degrees * Math.PI) / 180 + 2 * Math.PI) %
            (2 * Math.PI);
      scene.mutateElement(element, { angle } as Partial<typeof element>);
      const label = getBoundTextElement(
        element,
        scene.getNonDeletedElementsMap(),
      );
      if (label) {
        scene.mutateElement(label, { angle } as Partial<typeof label>);
        redrawTextBoundingBox(label, element, scene);
      }
      if (isBindableElement(element)) {
        updateBoundElements(element, scene);
      }
    }
  });

/** Arrows from each selected shape to the next one. */
export const connectSelected = (api: API) => {
  const shapes = inReadingOrder(
    getSelection(api).filter(
      (element) => isBindableElement(element) && !isFrameLikeElement(element),
    ),
  );
  if (shapes.length < 2) {
    return;
  }
  const arrows = shapes.slice(1).map((shape, index) => {
    const from = shapes[index];
    const [x1, y1] = [from.x + from.width / 2, from.y + from.height / 2];
    const [x2, y2] = [shape.x + shape.width / 2, shape.y + shape.height / 2];
    return {
      type: "arrow",
      x: x1,
      y: y1,
      width: x2 - x1,
      height: y2 - y1,
      points: [
        [0, 0],
        [x2 - x1, y2 - y1],
      ],
      start: { id: from.id },
      end: { id: shape.id },
    } as unknown as ExcalidrawElementSkeleton;
  });
  // the shapes go through the converter too, so the arrows can bind to them
  const converted = convertToExcalidrawElements(
    [...(shapes as unknown as ExcalidrawElementSkeleton[]), ...arrows],
    { regenerateIds: false },
  );
  const added = converted.filter((element) =>
    isArrowElement(element),
  ) as ExcalidrawArrowElement[];
  edit(api, (scene) => {
    for (const shape of converted) {
      const current = scene.getNonDeletedElement(shape.id);
      if (current && !isArrowElement(shape)) {
        scene.mutateElement(current, {
          boundElements: [
            ...(current.boundElements ?? []),
            ...added
              .filter(
                (arrow) =>
                  arrow.startBinding?.elementId === shape.id ||
                  arrow.endBinding?.elementId === shape.id,
              )
              .map((arrow) => ({ id: arrow.id, type: "arrow" as const })),
          ],
        });
      }
    }
    scene.replaceAllElements(
      [...scene.getElementsIncludingDeleted(), ...added],
      { skipValidation: true },
    );
    for (const shape of shapes) {
      const current = scene.getNonDeletedElement(shape.id);
      if (current) {
        updateBoundElements(current, scene);
      }
    }
  });
};

// looks
// -----------------------------------------------------------------------------

type Look = {
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: ExcalidrawElement["fillStyle"];
  strokeWidth?: number;
  strokeStyle?: ExcalidrawElement["strokeStyle"];
  roughness?: number;
  opacity?: number;
};

export const LOOKS: {
  id: string;
  name: string;
  look: Look;
  round?: boolean;
}[] = [
  {
    id: "sketch",
    name: "Sketch",
    look: {
      strokeColor: COLOR_PALETTE.black,
      backgroundColor: "transparent",
      fillStyle: "hachure",
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: ROUGHNESS.cartoonist,
    },
  },
  {
    id: "clean",
    name: "Clean",
    round: true,
    look: {
      strokeColor: COLOR_PALETTE.black,
      backgroundColor: COLOR_PALETTE.gray[0],
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: ROUGHNESS.architect,
    },
  },
  {
    id: "blueprint",
    name: "Blueprint",
    look: {
      strokeColor: COLOR_PALETTE.blue[4],
      backgroundColor: COLOR_PALETTE.blue[0],
      fillStyle: "cross-hatch",
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: ROUGHNESS.architect,
    },
  },
  {
    id: "marker",
    name: "Marker",
    round: true,
    look: {
      strokeColor: COLOR_PALETTE.black,
      backgroundColor: COLOR_PALETTE.yellow[2],
      fillStyle: "solid",
      strokeWidth: 4,
      strokeStyle: "solid",
      roughness: ROUGHNESS.artist,
    },
  },
  {
    id: "idea",
    name: "Just an idea",
    look: {
      strokeColor: COLOR_PALETTE.gray[3],
      backgroundColor: "transparent",
      strokeWidth: 1,
      strokeStyle: "dashed",
      roughness: ROUGHNESS.artist,
    },
  },
];

export const applyLook = (api: API, id: string) => {
  const preset = LOOKS.find((look) => look.id === id)!;
  editSelected(api, (elements, scene) => {
    for (const element of elements) {
      if (isFrameLikeElement(element) || element.type === "image") {
        continue;
      }
      const { strokeColor, ...shapeLook } = preset.look;
      scene.mutateElement(
        element,
        isTextElement(element)
          ? { strokeColor }
          : {
              ...preset.look,
              ...shapeLook,
              ...(element.type === "rectangle" && {
                roundness: preset.round
                  ? { type: ROUNDNESS.ADAPTIVE_RADIUS }
                  : null,
              }),
            },
      );
    }
  });
};

export const setRoughness = (api: API, roughness: number) =>
  editSelected(api, (elements, scene) => {
    for (const element of elements) {
      scene.mutateElement(element, { roughness });
    }
  });

export const swapColors = (api: API) =>
  editSelected(api, (elements, scene) => {
    for (const element of elements) {
      if (!isTextElement(element) && !isFrameLikeElement(element)) {
        scene.mutateElement(element, {
          strokeColor: element.backgroundColor,
          backgroundColor: element.strokeColor,
        });
      }
    }
  });

export const colorEach = (api: API) =>
  editSelected(api, (elements, scene) => {
    inReadingOrder(
      elements.filter(
        (element) => isBindableElement(element) && !isTextElement(element),
      ),
    ).forEach((element, index) =>
      scene.mutateElement(element, {
        backgroundColor: PASTELS[index % PASTELS.length],
        fillStyle: "solid",
      }),
    );
  });

export const setLocked = (api: API, locked: boolean) =>
  edit(api, (scene) => {
    for (const element of scene.getNonDeletedElements()) {
      scene.mutateElement(element, { locked });
    }
  });

// adding
// -----------------------------------------------------------------------------

let pointer = { x: 0, y: 0, at: 0 };

export const trackPointer = () => {
  const onMove = (event: PointerEvent) => {
    pointer = {
      x: event.clientX,
      y: event.clientY,
      at: (event.target as Element)?.tagName === "CANVAS" ? Date.now() : 0,
    };
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  return () => window.removeEventListener("pointermove", onMove);
};

/** Under the pointer if it's on the canvas, or else the middle of the view. */
export const getSpot = (api: API, atPointer: boolean) => {
  const appState = api.getAppState();
  return viewportCoordsToSceneCoords(
    atPointer && pointer.at
      ? { clientX: pointer.x, clientY: pointer.y }
      : {
          clientX: appState.offsetLeft + appState.width / 2,
          clientY: appState.offsetTop + appState.height / 2,
        },
    appState,
  );
};

type Point = { x: number; y: number };

/**
 * The spot closest to `spot` where something of this size covers nothing. It
 * looks around in growing squares, so what's added stays in sight if there's
 * any room.
 */
export const findFreeSpot = (
  elements: readonly ExcalidrawElement[],
  spot: Point,
  { width, height }: { width: number; height: number },
): Point => {
  const map = arrayToMap(elements);
  const taken = elements
    .filter((element) => !element.isDeleted && !isFrameLikeElement(element))
    .map((element) => getElementBounds(element, map));
  const isFree = ({ x, y }: Point) => {
    const [left, right] = [x - width / 2 - GAP, x + width / 2 + GAP];
    const [top, bottom] = [y - height / 2 - GAP, y + height / 2 + GAP];
    return taken.every(
      ([x1, y1, x2, y2]) =>
        x2 <= left || x1 >= right || y2 <= top || y1 >= bottom,
    );
  };
  if (isFree(spot)) {
    return spot;
  }
  const step = 60;
  for (let ring = 1; ring <= 40; ring++) {
    const around: Point[] = [];
    for (let i = -ring; i <= ring; i++) {
      around.push(
        { x: spot.x + ring * step, y: spot.y + i * step },
        { x: spot.x - ring * step, y: spot.y + i * step },
        { x: spot.x + i * step, y: spot.y + ring * step },
        { x: spot.x + i * step, y: spot.y - ring * step },
      );
    }
    const distance = ({ x, y }: Point) => Math.hypot(x - spot.x, y - spot.y);
    const free = around.sort((a, b) => distance(a) - distance(b)).find(isFree);
    if (free) {
      return free;
    }
  }
  const [, y1, x2] = getCommonBounds(elements);
  return { x: x2 + GAP + width / 2, y: y1 + height / 2 };
};

/** Scrolls just when something that was added is out of sight. */
const reveal = (api: API, elements: readonly ExcalidrawElement[]) => {
  const { scrollX, scrollY, width, height, zoom } = api.getAppState();
  const [x1, y1, x2, y2] = getCommonBounds(elements);
  if (
    x1 < -scrollX ||
    y1 < -scrollY ||
    x2 > -scrollX + width / zoom.value ||
    y2 > -scrollY + height / zoom.value
  ) {
    api.scrollToContent(elements, { animate: true, duration: 250 });
  }
};

/**
 * Adds elements and selects them: under the pointer, around `at`, or else in
 * free space close to the middle of the view.
 */
export const insert = (
  api: API,
  skeletons: ExcalidrawElementSkeleton[],
  { atPointer = false, at }: { atPointer?: boolean; at?: Point } = {},
) => {
  const elements = convertToExcalidrawElements(skeletons);
  const [x1, y1, x2, y2] = getCommonBounds(elements);
  const spot =
    at ??
    (atPointer
      ? getSpot(api, true)
      : findFreeSpot(api.getSceneElements(), getSpot(api, false), {
          width: x2 - x1,
          height: y2 - y1,
        }));
  const [dx, dy] = [spot.x - (x1 + x2) / 2, spot.y - (y1 + y2) / 2];
  const moved = elements.map((element) => ({
    ...element,
    x: element.x + dx,
    y: element.y + dy,
  }));
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...moved],
    appState: {
      selectedElementIds: Object.fromEntries(
        moved
          .filter(
            (element) =>
              !(isTextElement(element) && isBoundToContainer(element)),
          )
          .map((element) => [element.id, true as const]),
      ),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (!at && !atPointer) {
    reveal(api, moved);
  }
  return moved;
};

let noteCount = 0;

/** Adds a sticky note and starts writing on it. */
export const addStickyNote = (api: API) => {
  const { gridSize } = api.getAppState();
  insert(
    api,
    [
      stickyNoteSkeleton(
        0,
        0,
        "",
        PASTELS[noteCount++ % PASTELS.length],
        Math.max(180, gridSize),
      ),
    ],
    { atPointer: true },
  );
  api.setActiveTool({ type: "selection" });
  // Enter starts writing in the selected shape
  requestAnimationFrame(() =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
};

export const MAX_NOTES = 200;

/** One sticky note for each line or paragraph. */
export const addNotes = (api: API, text: string) => {
  const notes = text
    .split(/\n+/)
    .map((line) => line.replace(BULLET, "").trim())
    .filter(Boolean)
    .slice(0, MAX_NOTES);
  if (!notes.length) {
    return 0;
  }
  const perRow = Math.ceil(Math.sqrt(notes.length * 1.5));
  insert(
    api,
    notes.map((note, index) =>
      stickyNoteSkeleton(
        (index % perRow) * 200,
        Math.floor(index / perRow) * 200,
        note.length > 160 ? `${note.slice(0, 159)}…` : note,
        PASTELS[index % PASTELS.length],
      ),
    ),
  );
  return notes.length;
};

export const pasteAsNotes = async (api: API) => {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch {
    api.setToast({
      message:
        "Your browser didn't share the clipboard. Allow it and try again.",
    });
    return;
  }
  if (!addNotes(api, text)) {
    api.setToast({ message: "There's no text on the clipboard" });
  }
};

/** Breaks a text into one sticky note per line. */
export const textToNotes = (api: API) =>
  addNotes(
    api,
    getSelection(api)
      .flatMap((element) =>
        isTextElement(element) ? [element.originalText] : [],
      )
      .join("\n"),
  );

export const insertTable = (api: API, rows: number, columns: number) => {
  const groupId = randomId();
  const [width, height] = [160, 56];
  insert(
    api,
    Array.from({ length: rows * columns }, (_, index) => {
      const row = Math.floor(index / columns);
      return {
        type: "rectangle",
        x: (index % columns) * width,
        y: row * height,
        width,
        height,
        roughness: 0,
        roundness: null,
        fillStyle: "solid",
        strokeColor: COLOR_PALETTE.gray[4],
        backgroundColor: row === 0 ? COLOR_PALETTE.gray[1] : "transparent",
        groupIds: [groupId],
      } as ExcalidrawElementSkeleton;
    }),
  );
};

export const insertText = (api: API, text: string, fontSize = 20) =>
  insert(api, [
    { type: "text", x: 0, y: 0, text, fontSize } as ExcalidrawElementSkeleton,
  ]);

export const STAMPS = [
  ["👍", "Like"],
  ["❤️", "Love"],
  ["⭐️", "Star"],
  ["✅", "Done"],
  ["❌", "No"],
  ["❓", "Question"],
  ["🔥", "Fire"],
  ["💡", "Idea"],
  ["🎉", "Celebrate"],
  ["👀", "Look at this"],
  ["🚧", "In progress"],
  ["⚠️", "Careful"],
] as const;

/** On the corner of what's selected, or on its own. */
export const stamp = (api: API, emoji: string) => {
  const selected = getSelection(api);
  if (!selected.length) {
    insertText(api, emoji, 64);
    return;
  }
  const [, y1, x2] = getCommonBounds(selected);
  insert(
    api,
    [
      {
        type: "text",
        x: 0,
        y: 0,
        text: emoji,
        fontSize: 36,
      } as ExcalidrawElementSkeleton,
    ],
    { at: { x: x2 - 8, y: y1 + 4 } },
  );
};

// text out
// -----------------------------------------------------------------------------

/** All the writing in reading order, from the selection or the whole board. */
export const getWriting = (api: API) => {
  const selected = getSelection(api);
  const map = arrayToMap(api.getSceneElements());
  const texts: ExcalidrawTextElement[] = selected.length
    ? selected.flatMap((element): ExcalidrawTextElement[] => {
        const text = isTextElement(element)
          ? element
          : getBoundTextElement(element, map);
        return text ? [text] : [];
      })
    : api
        .getSceneElements()
        .flatMap((element) => (isTextElement(element) ? [element] : []));
  return inReadingOrder(texts).map((text) => text.originalText);
};
