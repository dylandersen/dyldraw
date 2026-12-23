import { atom } from "../app-jotai";

import { store } from "./state";

export type BoardsView = "boards" | "templates" | "trash";

export const boardsDialogAtom = atom<BoardsView | null>(null);
export const authDialogAtom = atom(false);

export const showBoards = (view: BoardsView = "boards") =>
  store.set(boardsDialogAtom, view);
export const showSignIn = () => store.set(authDialogAtom, true);

/** how long the cloud can take to answer before that's worth mentioning */
export const CLOUD_PATIENCE = 10_000;

/** ready to be typed over, but showing where it starts */
export const selectName = (input: HTMLInputElement) => {
  input.select();
  requestAnimationFrame(() => {
    input.scrollLeft = 0;
  });
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);

export const formatDay = (time: number, now = Date.now()) => {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) {
    return "Today";
  }
  if (days === 1) {
    return "Yesterday";
  }
  const date = new Date(time);
  return date.toLocaleDateString("en-US", {
    weekday: days < 7 ? "long" : undefined,
    month: days < 7 ? undefined : "short",
    day: days < 7 ? undefined : "numeric",
    year:
      date.getFullYear() === new Date(now).getFullYear()
        ? undefined
        : "numeric",
  });
};

export const formatTime = (time: number) =>
  new Date(time).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

/** "just now", "5 min ago", "yesterday", "Mar 3" */
export const formatAgo = (time: number, now = Date.now()) => {
  const minutes = Math.floor((now - time) / MINUTE);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const day = formatDay(time, now);
  if (day === "Today") {
    return `${Math.floor(minutes / 60)} hr ago`;
  }
  return day === "Yesterday" ? "yesterday" : day;
};
