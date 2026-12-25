import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import {
  bumpVersion,
  getElementAbsoluteCoords,
  isBindableElement,
  isBoundToContainer,
  isCommentElement,
  isTextElement,
  newElement,
} from "@excalidraw/element";
import { atomWithStorage } from "jotai/utils";
import { pointFrom, pointRotateRads } from "@excalidraw/math";

import type { ExcalidrawElement, ElementsMap } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { GlobalPoint, Radians } from "@excalidraw/math";

import { atom } from "../app-jotai";
import { collabAPIAtom } from "../collab/Collab";
import { createId } from "../workspace/clientIdentity";
import { accountAtom, store } from "../workspace/state";
import { workspace } from "../workspace/Workspace";

import type { Point } from "./edit";

type API = ExcalidrawImperativeAPI;

/**
 * Each message is an element of its own that nobody sees. That way comments
 * sync, work without a connection and stay encrypted like everything else on
 * the board, and two people can answer at the same time without one of the
 * answers getting lost.
 */
type CommentData = {
  /** the first message of the thread, or null if this is it */
  thread: string | null;
  text: string;
  author: { id: string; name: string };
  at: number;
  /** only on the first message */
  resolved?: boolean;
  /** the shape it's about, and where on it, from 0 to 1 */
  on?: { id: string; x: number; y: number };
};

export type Message = Omit<CommentData, "thread" | "resolved" | "on"> & {
  id: string;
};

export type Thread = {
  id: string;
  x: number;
  y: number;
  on: CommentData["on"];
  resolved: boolean;
  messages: Message[];
};

/** the pointer places the next comment */
export const isPlacingCommentAtom = atom(false);
export const openThreadAtom = atom<string | null>(null);
/** where a comment goes that isn't written yet */
export const draftAtom = atom<Point | null>(null);
export const commentsShownAtom = atomWithStorage("dyldraw-comments", true);

/** when a thread was last looked at, by its id */
export const seenAtom = atomWithStorage<Record<string, number>>(
  "dyldraw-comments-seen",
  {},
  undefined,
  { getOnInit: true },
);

const PERSON_KEY = "dyldraw-person";

let personId: string | null = null;

/** The account, or this browser for those who don't have one. */
const getAuthorId = () => {
  const account = store.get(accountAtom);
  if (account) {
    return account.uid;
  }
  if (!personId) {
    try {
      personId = localStorage.getItem(PERSON_KEY) ?? createId();
      localStorage.setItem(PERSON_KEY, personId);
    } catch {
      personId ??= createId();
    }
  }
  return personId;
};

const getAuthor = () => ({
  id: getAuthorId(),
  name:
    store.get(accountAtom)?.name ??
    (store.get(collabAPIAtom)?.getUsername() || workspace.getUsername()),
});

export const isMine = (message: Message) => message.author.id === getAuthorId();

export const getAuthorName = (message: Message) =>
  isMine(message) ? "You" : message.author.name || "Someone";

const getData = (element: ExcalidrawElement) =>
  element.customData?.comment as CommentData | undefined;

/** Oldest first, also the messages in them. */
export const getThreads = (elements: readonly ExcalidrawElement[]) => {
  const threads = new Map<string, Thread>();
  const comments = elements.filter(
    (element) => !element.isDeleted && isCommentElement(element),
  );
  const toMessage = (id: string, data: CommentData): Message => ({
    id,
    text: String(data.text ?? ""),
    author: data.author ?? { id: "", name: "" },
    at: data.at ?? 0,
  });
  for (const element of comments) {
    const data = getData(element)!;
    if (!data.thread) {
      threads.set(element.id, {
        id: element.id,
        x: element.x,
        y: element.y,
        on: data.on,
        resolved: !!data.resolved,
        messages: [toMessage(element.id, data)],
      });
    }
  }
  for (const element of comments) {
    const data = getData(element)!;
    if (data.thread) {
      threads.get(data.thread)?.messages.push(toMessage(element.id, data));
    }
  }
  for (const thread of threads.values()) {
    const [first, ...answers] = thread.messages;
    thread.messages = [first, ...answers.sort((a, b) => a.at - b.at)];
  }
  return [...threads.values()].sort(
    (a, b) => a.messages[0].at - b.messages[0].at,
  );
};

export const isUnread = (thread: Thread, seen: Record<string, number>) => {
  const last = [...thread.messages].reverse().find((one) => !isMine(one));
  return !!last && last.at > (seen[thread.id] ?? 0);
};

export const markSeen = (thread: Thread) => {
  const last = thread.messages[thread.messages.length - 1].at;
  if ((store.get(seenAtom)[thread.id] ?? 0) < last) {
    store.set(seenAtom, { ...store.get(seenAtom), [thread.id]: last });
  }
};

/** On the board. It moves along with the shape it's about. */
export const getThreadPosition = (
  { x, y, on }: Pick<Thread, "x" | "y" | "on">,
  elements: ElementsMap,
): Point => {
  const shape = on && elements.get(on.id);
  if (!shape || shape.isDeleted) {
    return { x, y };
  }
  const [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(shape, elements);
  const [px, py] = pointRotateRads(
    pointFrom<GlobalPoint>(x1 + (x2 - x1) * on.x, y1 + (y2 - y1) * on.y),
    pointFrom<GlobalPoint>(cx, cy),
    shape.angle,
  );
  return { x: px, y: py };
};

const findShape = (api: API, point: Point): CommentData["on"] => {
  const elements = api.getSceneElements();
  const map = api.getSceneElementsMapIncludingDeleted();
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (
      isCommentElement(element) ||
      !isBindableElement(element) ||
      (isTextElement(element) && isBoundToContainer(element))
    ) {
      continue;
    }
    const [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(element, map);
    const [px, py] = pointRotateRads(
      pointFrom<GlobalPoint>(point.x, point.y),
      pointFrom<GlobalPoint>(cx, cy),
      -element.angle as Radians,
    );
    if (px >= x1 && px <= x2 && py >= y1 && py <= y2) {
      return {
        id: element.id,
        x: (px - x1) / (x2 - x1 || 1),
        y: (py - y1) / (y2 - y1 || 1),
      };
    }
  }
  return undefined;
};

const update = (api: API, elements: readonly ExcalidrawElement[]) =>
  api.updateScene({
    elements,
    // undo is for the drawing
    captureUpdate: CaptureUpdateAction.NEVER,
  });

const append = (api: API, point: Point, comment: CommentData) => {
  const element = newElement({
    type: "rectangle",
    ...point,
    width: 1,
    height: 1,
    opacity: 0,
    strokeColor: "transparent",
    locked: true,
    customData: { comment },
  });
  update(api, [...api.getSceneElementsIncludingDeleted(), element]);
  return element.id;
};

export const MAX_LENGTH = 4000;

export const addThread = (api: API, point: Point, text: string) =>
  append(api, point, {
    thread: null,
    text: text.trim().slice(0, MAX_LENGTH),
    author: getAuthor(),
    at: Date.now(),
    on: findShape(api, point),
  });

export const answer = (api: API, thread: Thread, text: string) => {
  append(
    api,
    { x: thread.x, y: thread.y },
    {
      thread: thread.id,
      text: text.trim().slice(0, MAX_LENGTH),
      author: getAuthor(),
      // after what it answers, even if the clocks of two devices disagree
      at: Math.max(
        Date.now(),
        thread.messages[thread.messages.length - 1].at + 1,
      ),
    },
  );
  if (thread.resolved) {
    setResolved(api, thread.id, false);
  }
};

const change = (
  api: API,
  id: string,
  updates: Partial<ExcalidrawElement>,
  comment?: Partial<CommentData>,
) =>
  update(
    api,
    api.getSceneElementsIncludingDeleted().map((element) =>
      element.id === id
        ? bumpVersion({
            ...element,
            ...updates,
            customData: {
              ...element.customData,
              comment: { ...getData(element)!, ...comment },
            },
          } as ExcalidrawElement)
        : element,
    ),
  );

export const setResolved = (api: API, id: string, resolved: boolean) =>
  change(api, id, {}, { resolved });

export const moveThread = (api: API, id: string, point: Point) =>
  change(api, id, point, { on: findShape(api, point) });

/** The first message takes the whole thread with it. */
export const deleteMessage = (api: API, thread: Thread, message: Message) => {
  const ids = new Set(
    message.id === thread.id
      ? thread.messages.map(({ id }) => id)
      : [message.id],
  );
  update(
    api,
    api
      .getSceneElementsIncludingDeleted()
      .map((element) =>
        ids.has(element.id)
          ? bumpVersion({ ...element, isDeleted: true })
          : element,
      ),
  );
};
