import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { COLOR_PALETTE, ROUNDNESS } from "@excalidraw/common";

import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";
import type { ExcalidrawElementSkeleton } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";

type Skeleton = ExcalidrawElementSkeleton;

const C = COLOR_PALETTE;
const INK = C.black;
const FILL = {
  yellow: C.yellow[1],
  green: C.green[1],
  blue: C.blue[1],
  pink: C.pink[1],
  violet: C.violet[1],
  orange: C.orange[1],
  teal: C.teal[1],
  red: C.red[1],
  gray: C.gray[1],
};

const text = (
  x: number,
  y: number,
  value: string,
  fontSize = 20,
  extra: object = {},
): Skeleton =>
  ({
    type: "text",
    x,
    y,
    text: value,
    fontSize,
    strokeColor: INK,
    ...extra,
  } as Skeleton);

const path = (...points: [number, number][]) =>
  points.map(([x, y]) => pointFrom<LocalPoint>(x, y));

const title = (x: number, y: number, value: string) => text(x, y, value, 36);

const box = (
  x: number,
  y: number,
  width: number,
  height: number,
  label?: string,
  fill: string = "transparent",
  extra: object = {},
): Skeleton =>
  ({
    type: "rectangle",
    x,
    y,
    width,
    height,
    strokeColor: INK,
    backgroundColor: fill,
    fillStyle: "solid",
    roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
    ...(label && { label: { text: label, fontSize: 20 } }),
    ...extra,
  } as Skeleton);

export const stickyNoteSkeleton = (
  x: number,
  y: number,
  value: string,
  fill: string = FILL.yellow,
  size = 180,
): Skeleton =>
  ({
    type: "rectangle",
    x,
    y,
    width: size,
    height: size,
    strokeColor: "transparent",
    backgroundColor: fill,
    fillStyle: "solid",
    roughness: 0,
    roundness: null,
    ...(value && {
      label: { text: value, fontSize: 20, strokeColor: INK },
    }),
  } as Skeleton);

const arrow = (from: string, to: string, label?: string): Skeleton =>
  ({
    type: "arrow",
    x: 0,
    y: 0,
    start: { id: from },
    end: { id: to },
    strokeColor: INK,
    ...(label && { label: { text: label, fontSize: 16 } }),
  } as Skeleton);

/** an arrow whose ends are where they should be from the start */
const connect = (
  from: string,
  to: string,
  [x1, y1]: [number, number],
  [x2, y2]: [number, number],
  label?: string,
): Skeleton =>
  ({
    ...arrow(from, to, label),
    x: x1,
    y: y1,
    width: x2 - x1,
    height: y2 - y1,
    points: path([0, 0], [x2 - x1, y2 - y1]),
  } as Skeleton);

const column = (
  x: number,
  name: string,
  fill: string,
  notes: string[],
  width = 240,
  height = 620,
): Skeleton[] => [
  box(x, 90, width, height, undefined, "transparent", {
    strokeColor: C.gray[3],
  }),
  text(x + 20, 110, name, 24),
  ...notes.map((note, index) =>
    stickyNoteSkeleton(x + 30, 170 + index * 200, note, fill, width - 60),
  ),
];

export interface Template {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  build: () => Skeleton[];
  /** the gist of it, for where there's only room for a few words */
  sketch?: () => Skeleton[];
}

export const TEMPLATES: readonly Template[] = [
  {
    id: "brainstorm",
    name: "Brainstorm",
    description: "Sticky notes around one question",
    keywords: ["ideas", "sticky", "workshop"],
    build: () => [
      title(0, 0, "What if we…"),
      ...[
        FILL.yellow,
        FILL.pink,
        FILL.blue,
        FILL.green,
        FILL.orange,
        FILL.violet,
        FILL.teal,
        FILL.yellow,
      ].map((fill, index) =>
        stickyNoteSkeleton(
          (index % 4) * 210,
          90 + Math.floor(index / 4) * 210,
          index === 0 ? "Double-click to write" : "",
          fill,
        ),
      ),
    ],
  },
  {
    id: "flowchart",
    name: "Flowchart",
    description: "Steps and a decision",
    keywords: ["process", "diagram", "decision"],
    sketch: () => [
      {
        ...box(0, 0, 164, 116, "OK?", FILL.yellow),
        type: "diamond",
        id: "check",
      } as Skeleton,
      box(196, 30, 104, 56, "Ship it", FILL.green, { id: "yes" }),
      box(30, 148, 104, 50, "Fix it", FILL.red, { id: "no" }),
      connect("check", "yes", [168, 58], [192, 58]),
      connect("check", "no", [82, 119], [82, 144]),
    ],
    build: () => [
      {
        ...box(110, 0, 180, 70, "Start", FILL.green),
        type: "ellipse",
        id: "start",
        roundness: null,
      } as Skeleton,
      box(100, 140, 200, 80, "Do something", FILL.blue, { id: "step" }),
      {
        ...box(90, 300, 220, 140, "All good?", FILL.yellow),
        type: "diamond",
        id: "check",
      } as Skeleton,
      box(100, 520, 200, 80, "Ship it", FILL.green, { id: "yes" }),
      box(430, 330, 200, 80, "Fix it", FILL.red, { id: "no" }),
      connect("start", "step", [200, 75], [200, 135]),
      connect("step", "check", [200, 225], [200, 295]),
      connect("check", "yes", [200, 445], [200, 515], "Yes"),
      connect("check", "no", [315, 370], [425, 370], "No"),
      {
        ...connect("no", "step", [530, 325], [305, 180]),
        points: path([0, 0], [0, -145], [-225, -145]),
      } as Skeleton,
    ],
  },
  {
    id: "mindmap",
    name: "Mind map",
    description: "One topic, six branches",
    keywords: ["ideas", "tree", "topic"],
    sketch: () => {
      const branches: [string, number, number, string][] = [
        ["Why", 0, 0, FILL.pink],
        ["How", 200, 0, FILL.green],
        ["Who", 0, 144, FILL.orange],
        ["When", 200, 144, FILL.violet],
      ];
      return [
        ...branches.map(([, x, y], index) => {
          const [dx, dy] = [x ? 1 : -1, y ? 1 : -1];
          return {
            ...connect(
              "topic",
              `branch-${index}`,
              [144 + dx * 42, 95 + dy * 24],
              [144 + dx * 70, 95 + dy * 49],
            ),
            endArrowhead: null,
          } as Skeleton;
        }),
        {
          ...box(84, 63, 120, 64, "Topic", FILL.blue),
          type: "ellipse",
          id: "topic",
          roundness: null,
        } as Skeleton,
        ...branches.map(([label, x, y, fill], index) =>
          box(x, y, 88, 46, label, fill, { id: `branch-${index}` }),
        ),
      ];
    },
    build: () => {
      const branches: [string, number, number, string][] = [
        ["Why", -380, -190, FILL.pink],
        ["Who", -420, 0, FILL.orange],
        ["When", -380, 190, FILL.yellow],
        ["What", 380, -190, FILL.green],
        ["How", 420, 0, FILL.teal],
        ["Risks", 380, 190, FILL.violet],
      ];
      return [
        {
          ...box(-120, -60, 240, 120, "Big topic", FILL.blue),
          type: "ellipse",
          id: "topic",
          roundness: null,
        } as Skeleton,
        ...branches.map(([label, x, y, fill], index) =>
          box(x - 80, y - 35, 160, 70, label, fill, { id: `branch-${index}` }),
        ),
        ...branches.map(
          ([, x, y], index) =>
            ({
              ...connect(
                "topic",
                `branch-${index}`,
                [Math.sign(x) * 110, y / 6],
                [x - Math.sign(x) * 85, y],
              ),
              endArrowhead: null,
              roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
            } as Skeleton),
        ),
      ];
    },
  },
  {
    id: "kanban",
    name: "Kanban board",
    description: "To do, doing, done",
    keywords: ["tasks", "scrum", "agile", "sprint"],
    sketch: () =>
      (
        [
          ["To do", FILL.yellow, 2],
          ["Doing", FILL.blue, 1],
          ["Done", FILL.green, 2],
        ] as const
      ).flatMap(([name, fill, notes], index) => {
        const x = index * 108;
        return [
          box(x, 0, 100, 190, undefined, "transparent", {
            strokeColor: C.gray[3],
          }),
          text(x + 14, 8, name, SKETCH_FONT_SIZE),
          ...Array.from({ length: notes }, (_, row) => ({
            ...stickyNoteSkeleton(x + 14, 48 + row * 66, "", fill, 72),
            height: 56,
          })),
        ] as Skeleton[];
      }),
    build: () => [
      title(0, 0, "This sprint"),
      ...column(0, "To do", FILL.yellow, ["First task", "Second task"]),
      ...column(270, "Doing", FILL.blue, ["In progress"]),
      ...column(540, "Done", FILL.green, ["Finished"]),
    ],
  },
  {
    id: "retro",
    name: "Retrospective",
    description: "Went well, didn't, try next",
    keywords: ["retro", "agile", "team", "feedback"],
    build: () => [
      title(0, 0, "Retrospective"),
      ...column(0, "Went well", FILL.green, ["", ""], 260),
      ...column(290, "Didn't go well", FILL.red, ["", ""], 260),
      ...column(580, "Try next", FILL.blue, ["", ""], 260),
    ],
  },
  {
    id: "week",
    name: "Weekly planner",
    description: "Five days and a weekend",
    keywords: ["plan", "calendar", "schedule"],
    build: () => [
      title(0, 0, "Week of"),
      ...["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].flatMap(
        (day, index) => [
          box(index * 215, 90, 200, 420, undefined, "transparent"),
          text(index * 215 + 16, 106, day, 20),
        ],
      ),
      box(1075, 90, 200, 200, undefined, FILL.yellow),
      text(1091, 106, "Weekend", 20),
      box(1075, 310, 200, 200, undefined, FILL.gray),
      text(1091, 326, "Next week", 20),
    ],
  },
  {
    id: "phone",
    name: "App wireframe",
    description: "Three phone screens to fill in",
    keywords: ["ui", "ux", "mobile", "mockup", "design"],
    sketch: () => [
      box(0, 0, 136, 190, undefined, C.white),
      box(12, 12, 112, 34, "Title", FILL.gray, { roughness: 0 }),
      ...[0, 1, 2].map((row) =>
        box(12, 58 + row * 42, 112, 32, undefined, C.gray[0]),
      ),
      box(152, 0, 136, 190, undefined, C.white),
      box(164, 12, 112, 108, "Picture", FILL.blue),
      box(164, 138, 112, 38, "Button", FILL.violet),
    ],
    build: () =>
      ["List", "Detail", "Settings"].flatMap((name, index) => {
        const x = index * 340;
        return [
          text(x, -44, name, 20),
          box(x, 0, 280, 560, undefined, C.white, { strokeWidth: 2 }),
          box(x + 20, 24, 240, 44, "Title", FILL.gray, { roughness: 0 }),
          ...(index === 1
            ? [
                box(x + 20, 84, 240, 180, "Picture", FILL.blue),
                text(x + 20, 284, "Heading", 24),
                text(x + 20, 324, "A few lines about it", 16),
              ]
            : [0, 1, 2, 3, 4].map((row) =>
                box(x + 20, 84 + row * 72, 240, 60, undefined, C.gray[0]),
              )),
          box(x + 20, 488, 240, 48, "Button", FILL.violet),
        ];
      }),
  },
  {
    id: "browser",
    name: "Web page wireframe",
    description: "Header, hero and three cards",
    keywords: ["ui", "ux", "website", "landing", "mockup"],
    build: () => [
      box(0, 0, 960, 640, undefined, C.white, { strokeWidth: 2 }),
      box(24, 24, 120, 40, "Logo", FILL.gray),
      ...["Work", "About", "Contact"].map((label, index) =>
        text(640 + index * 100, 32, label, 18),
      ),
      text(80, 140, "Say what it does", 44),
      text(80, 204, "One sentence about who it's for.", 20),
      box(80, 256, 180, 52, "Main action", FILL.violet),
      box(560, 110, 320, 220, "Picture", FILL.blue),
      ...[0, 1, 2].map((index) =>
        box(80 + index * 275, 390, 250, 180, "Feature", C.gray[0]),
      ),
    ],
  },
  {
    id: "system",
    name: "System design",
    description: "Client, API, database, cache, queue",
    keywords: ["architecture", "backend", "cloud", "infrastructure"],
    build: () => [
      box(0, 120, 160, 80, "Client", FILL.blue, { id: "client" }),
      box(260, 120, 160, 80, "API", FILL.green, { id: "api" }),
      {
        ...box(540, 0, 180, 100, "Database", FILL.orange),
        type: "ellipse",
        id: "db",
        roundness: null,
      } as Skeleton,
      box(550, 130, 160, 60, "Cache", FILL.red, { id: "cache" }),
      box(550, 230, 160, 60, "Queue", FILL.violet, { id: "queue" }),
      box(800, 220, 160, 80, "Worker", FILL.green, { id: "worker" }),
      connect("client", "api", [165, 160], [255, 160], "HTTPS"),
      connect("api", "db", [425, 140], [540, 62]),
      connect("api", "cache", [425, 160], [545, 160]),
      connect("api", "queue", [425, 180], [545, 255]),
      connect("queue", "worker", [715, 260], [795, 260]),
    ],
  },
  {
    id: "org",
    name: "Org chart",
    description: "Who works with whom",
    keywords: ["team", "people", "hierarchy", "company"],
    build: () => [
      box(280, 0, 200, 80, "Lead", FILL.yellow, { id: "lead" }),
      ...["Design", "Engineering", "Growth"].flatMap((team, index) => [
        box(index * 280, 180, 200, 80, team, FILL.blue, {
          id: `team-${index}`,
        }),
        connect(
          "lead",
          `team-${index}`,
          [340 + index * 40, 85],
          [100 + index * 280, 175],
        ),
        box(index * 280, 300, 200, 60, "Name", C.gray[0]),
        box(index * 280, 375, 200, 60, "Name", C.gray[0]),
      ]),
    ],
  },
  {
    id: "timeline",
    name: "Timeline",
    description: "Milestones from now to launch",
    keywords: ["roadmap", "plan", "project", "milestones"],
    build: () => [
      title(0, -160, "Roadmap"),
      {
        type: "arrow",
        x: 0,
        y: 0,
        width: 1000,
        height: 0,
        strokeWidth: 4,
        strokeColor: INK,
        points: path([0, 0], [1000, 0]),
      } as Skeleton,
      ...["Idea", "Prototype", "Beta", "Launch"].flatMap((name, index) => {
        const x = 90 + index * 240;
        const fill = [FILL.yellow, FILL.orange, FILL.pink, FILL.green][index];
        return [
          {
            ...box(x - 14, -14, 28, 28, undefined, fill),
            type: "ellipse",
            roundness: null,
          } as Skeleton,
          text(x - 30, -60, name, 20),
          stickyNoteSkeleton(x - 80, 50, "", fill, 160),
        ];
      }),
    ],
  },
  {
    id: "matrix",
    name: "Priority matrix",
    description: "Urgent against important",
    keywords: ["eisenhower", "prioritize", "decide", "2x2"],
    build: () => [
      text(120, -44, "Urgent", 24),
      text(440, -44, "Not urgent", 24),
      text(-160, 130, "Important", 24),
      text(-160, 420, "Less so", 24),
      box(0, 0, 300, 280, "Do it now", FILL.red),
      box(320, 0, 300, 280, "Plan it", FILL.blue),
      box(0, 300, 300, 280, "Hand it off", FILL.yellow),
      box(320, 300, 300, 280, "Let it go", FILL.gray),
    ],
  },
  {
    id: "swot",
    name: "SWOT",
    description: "Strengths, weaknesses and the rest",
    keywords: ["strategy", "business", "analysis"],
    build: () =>
      (
        [
          ["Strengths", FILL.green],
          ["Weaknesses", FILL.red],
          ["Opportunities", FILL.blue],
          ["Threats", FILL.orange],
        ] as const
      ).flatMap(([name, fill], index) => {
        const x = (index % 2) * 340;
        const y = Math.floor(index / 2) * 280;
        return [
          box(x, y, 320, 260, undefined, fill),
          text(x + 20, y + 16, name, 24),
        ];
      }),
  },
  {
    id: "meeting",
    name: "Meeting notes",
    description: "Agenda, decisions, next steps",
    keywords: ["agenda", "minutes", "notes"],
    build: () => [
      title(0, 0, "Meeting notes"),
      text(0, 60, "Date:      People:", 20, { strokeColor: C.gray[3] }),
      box(0, 110, 400, 220, undefined, "transparent"),
      text(20, 126, "Agenda", 24),
      text(20, 170, "1.\n2.\n3.", 20),
      box(420, 110, 400, 220, undefined, FILL.green),
      text(440, 126, "Decisions", 24),
      box(0, 350, 820, 200, undefined, FILL.yellow),
      text(20, 366, "Next steps: who does what by when", 24),
    ],
  },
  {
    id: "storyboard",
    name: "Storyboard",
    description: "Six frames with captions",
    keywords: ["comic", "video", "story", "scenes"],
    build: () =>
      [0, 1, 2, 3, 4, 5].flatMap((index) => {
        const x = (index % 3) * 340;
        const y = Math.floor(index / 3) * 300;
        return [
          box(x, y, 320, 200, undefined, C.white, { strokeWidth: 2 }),
          text(x, y + 212, `${index + 1}. What happens`, 18),
        ];
      }),
  },
];

/** previews are about half the size, and nobody reads 9 pixels */
const SKETCH_FONT_SIZE = 26;

const enlargeLabel = (skeleton: Skeleton): Skeleton =>
  "label" in skeleton && skeleton.label
    ? ({
        ...skeleton,
        label: { ...skeleton.label, fontSize: SKETCH_FONT_SIZE },
      } as Skeleton)
    : skeleton;

export const buildTemplate = (
  template: Template,
  isSmall = false,
): ExcalidrawElement[] =>
  convertToExcalidrawElements(
    (isSmall && template.sketch?.().map(enlargeLabel)) || template.build(),
  );
