import { randomId } from "@excalidraw/common";
import { isTextElement } from "@excalidraw/element";
import { atomWithStorage } from "jotai/utils";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { atom } from "../app-jotai";
import { store } from "../workspace/state";

import { getAuthorId } from "./comments";
import { addHidden, changeHidden, removeHidden } from "./hidden";

type API = ExcalidrawImperativeAPI;

const MINUTE = 60_000;
/** nobody wants to hear about a timer from yesterday */
const FORGET_AFTER = 5 * MINUTE;
const MAX_LEFT = 180 * MINUTE;
const MAX_EACH = 10;

export type Timer = {
  id: string;
  /** when it was last changed */
  at: number;
  /** what's left while it doesn't run */
  left: number;
  endsAt: number | null;
};

export type Ballot = {
  id: string;
  at: number;
  round: string;
  /** how many votes each person has */
  each: number;
  isOpen: boolean;
};

export type Vote = { id: string; round: string; on: string; by: string };

export type Workshop = {
  timer: Timer | null;
  ballot: Ballot | null;
  votes: Vote[];
};

type Data = {
  timer?: Omit<Timer, "id">;
  ballot?: Omit<Ballot, "id">;
  /** one element each, so none get lost when everybody votes at once */
  vote?: Omit<Vote, "id">;
};

export const workshopAtom = atom<Workshop>({
  timer: null,
  ballot: null,
  votes: [],
});

/** the timer that was started here, which is where it's heard */
export const ownTimerAtom = atom<string | null>(null);

const lastLengthAtom = atomWithStorage("dyldraw-timer", 5 * MINUTE, undefined, {
  getOnInit: true,
});

const getData = (element: ExcalidrawElement) =>
  element.customData?.workshop as Data | undefined;

export const readWorkshop = (
  elements: readonly ExcalidrawElement[],
): Workshop => {
  let timer: Timer | null = null;
  let ballot: Ballot | null = null;
  const all: Vote[] = [];
  const shapes = new Set<string>();
  for (const element of elements) {
    if (element.isDeleted) {
      continue;
    }
    const data = getData(element);
    if (!data) {
      shapes.add(element.id);
      continue;
    }
    // two people may have started one at the same time
    if (data.timer && data.timer.at >= (timer?.at ?? 0)) {
      timer = { ...data.timer, id: element.id };
    }
    if (data.ballot && data.ballot.at >= (ballot?.at ?? 0)) {
      ballot = { ...data.ballot, id: element.id };
    }
    if (data.vote) {
      all.push({ ...data.vote, id: element.id });
    }
  }
  const round = ballot?.round;
  return {
    timer:
      timer?.endsAt && timer.endsAt < Date.now() - FORGET_AFTER ? null : timer,
    ballot,
    votes: all.filter((vote) => vote.round === round && shapes.has(vote.on)),
  };
};

const read = (api: API) => readWorkshop(api.getSceneElements());

const remove = (api: API, matches: (data: Data) => boolean) =>
  removeHidden(
    api,
    new Set(
      api
        .getSceneElements()
        .filter((element) => {
          const data = getData(element);
          return data && matches(data);
        })
        .map(({ id }) => id),
    ),
  );

const inTheMiddle = (api: API) => {
  const { scrollX, scrollY } = api.getAppState();
  return { x: -scrollX, y: -scrollY };
};

// Timer
// -----------------------------------------------------------------------------

export const getTimeLeft = (timer: Timer, now = Date.now()) =>
  timer.endsAt ? Math.max(0, timer.endsAt - now) : timer.left;

export const formatTime = (time: number) => {
  const seconds = Math.ceil(time / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** Doesn't run yet, so there's a moment to choose how long. */
export const openTimer = (api: API) => {
  const { timer } = read(api);
  if (timer && getTimeLeft(timer)) {
    return;
  }
  closeTimer(api);
  addHidden(
    api,
    {
      workshop: {
        timer: {
          at: Date.now(),
          left: store.get(lastLengthAtom),
          endsAt: null,
        },
      },
    },
    inTheMiddle(api),
  );
};

export const closeTimer = (api: API) => remove(api, (data) => !!data.timer);

const setTimer = (api: API, { id }: Timer, left: number, isRunning: boolean) =>
  changeHidden(api, id, {
    workshop: {
      timer: {
        at: Date.now(),
        left,
        endsAt: isRunning ? Date.now() + left : null,
      },
    },
  });

export const startTimer = (api: API, timer: Timer) => {
  store.set(ownTimerAtom, timer.id);
  store.set(lastLengthAtom, Math.max(MINUTE, timer.left));
  setTimer(api, timer, timer.left, true);
};

export const pauseTimer = (api: API, timer: Timer) =>
  setTimer(api, timer, getTimeLeft(timer), false);

export const canChangeTime = (timer: Timer, minutes: number) => {
  const left = getTimeLeft(timer) + minutes * MINUTE;
  return left > 0 && left <= MAX_LEFT;
};

export const changeTime = (api: API, timer: Timer, minutes: number) => {
  if (canChangeTime(timer, minutes)) {
    const left = getTimeLeft(timer) + minutes * MINUTE;
    setTimer(api, timer, left, !!timer.endsAt);
  }
};

// Voting
// -----------------------------------------------------------------------------

/** A press on a shape is a vote while the hand is the tool. */
export const pickUpVotes = (api: API) => api.setActiveTool({ type: "hand" });

export const startVote = (api: API) => {
  const { ballot } = read(api);
  if (!ballot?.isOpen) {
    const each = ballot?.each ?? 3;
    endVote(api);
    addHidden(
      api,
      {
        workshop: {
          ballot: { at: Date.now(), round: randomId(), each, isOpen: true },
        },
      },
      inTheMiddle(api),
    );
  }
  pickUpVotes(api);
};

/** Takes the votes away too. */
export const endVote = (api: API) =>
  remove(api, (data) => !!(data.ballot || data.vote));

const setBallot = (
  api: API,
  { id, ...ballot }: Ballot,
  updates: Partial<Ballot>,
) =>
  changeHidden(api, id, {
    workshop: { ballot: { ...ballot, ...updates, at: Date.now() } },
  });

export const showResults = (api: API, ballot: Ballot) => {
  setBallot(api, ballot, { isOpen: false });
  if (api.getAppState().activeTool.type === "hand") {
    api.setActiveTool({ type: "selection" });
  }
};

export const canChangeVotes = ({ each }: Ballot, by: number) =>
  each + by >= 1 && each + by <= MAX_EACH;

export const changeVotes = (api: API, ballot: Ballot, by: number) => {
  if (canChangeVotes(ballot, by)) {
    setBallot(api, ballot, { each: ballot.each + by });
  }
};

export const getOwnVotes = ({ votes }: Workshop) => {
  const person = getAuthorId();
  return votes.filter((vote) => vote.by === person);
};

/** Returns whether there was a vote left for it. */
export const vote = (api: API, shapeId: string) => {
  const workshop = read(api);
  const { ballot } = workshop;
  if (!ballot?.isOpen || getOwnVotes(workshop).length >= ballot.each) {
    return false;
  }
  addHidden(
    api,
    {
      workshop: {
        vote: { round: ballot.round, on: shapeId, by: getAuthorId() },
      },
    },
    inTheMiddle(api),
  );
  return true;
};

export const takeBack = (api: API, shapeId: string) => {
  const own = getOwnVotes(read(api)).filter(({ on }) => on === shapeId);
  if (own.length) {
    removeHidden(api, new Set([own[own.length - 1].id]));
  }
};

export type Result = { on: string; count: number; isTop: boolean };

/** Most votes first. */
export const countVotes = (votes: readonly Vote[]): Result[] => {
  const counts = new Map<string, number>();
  for (const { on } of votes) {
    counts.set(on, (counts.get(on) ?? 0) + 1);
  }
  const top = Math.max(0, ...counts.values());
  return [...counts]
    .map(([on, count]) => ({ on, count, isTop: count === top }))
    .sort((a, b) => b.count - a.count);
};

/** The text of a shape belongs to the shape. */
export const getSelectedShape = (api: API) => {
  const { selectedElementIds } = api.getAppState();
  const selected = api
    .getSceneElements()
    .filter(
      (element) =>
        selectedElementIds[element.id] &&
        !(isTextElement(element) && element.containerId),
    );
  return selected.length === 1 ? selected[0].id : null;
};
