import { atom, appJotaiStore } from "../app-jotai";

import type { LocalBoard, SyncStatus } from "./types";

export interface Account {
  uid: string;
  name: string;
  email: string | null;
  photoURL: string | null;
}

export interface Device {
  id: string;
  name: string;
  device: string;
  isThis: boolean;
  idle: boolean;
}

export const boardsAtom = atom<readonly LocalBoard[]>([]);
export const currentBoardIdAtom = atom<string | null>(null);
/** `undefined` while we don't know yet */
export const accountAtom = atom<Account | null | undefined>(undefined);
export const syncStatusAtom = atom<SyncStatus>({
  state: "local",
  pending: 0,
  lastSyncedAt: null,
  error: null,
});
/** whether the boards from your other devices are here yet */
export const boardListAtom = atom<"loading" | "known" | "unreachable">(
  "loading",
);
export const devicesAtom = atom<readonly Device[]>([]);
/** the browser refuses to store anything on this device */
export const storageErrorAtom = atom(false);
/** bumped whenever a thumbnail changed, keyed by board */
export const previewsAtom = atom<Readonly<Record<string, string>>>({});

export const currentBoardAtom = atom((get) => {
  const id = get(currentBoardIdAtom);
  return get(boardsAtom).find((board) => board.id === id) ?? null;
});

export const activeBoardsAtom = atom((get) =>
  get(boardsAtom)
    .filter((board) => !board.trashedAt)
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt,
    ),
);

export const trashedBoardsAtom = atom((get) =>
  get(boardsAtom)
    .filter((board) => board.trashedAt)
    .sort((a, b) => b.trashedAt! - a.trashedAt!),
);

export const store = appJotaiStore;
