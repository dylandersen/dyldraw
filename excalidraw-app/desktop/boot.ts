import { mark } from "./native";

import type { StoredElement } from "../workspace/storedScene";
import type { LocalBoard } from "../workspace/types";

export interface StoredRows {
  rows: StoredElement[];
  cursor: number | null;
}

/** What the script at the top of index.html has asked for already. */
interface Boot {
  /** another window wrote something since */
  isStale: boolean;
  channel?: BroadcastChannel;
  boards: Promise<LocalBoard[]> | null;
  scene: { boardId: string; stored: Promise<StoredRows> } | null;
}

declare global {
  interface Window {
    __DYLDRAW_BOOT__?: Boot;
  }
}

const forget = (boot: Boot) => {
  boot.channel?.close();
  delete window.__DYLDRAW_BOOT__;
};

/**
 * Each part is good for one use, from then on storage knows better. If anything
 * is off, it's asked again.
 */
const use = async <T>(
  pick: (boot: Boot) => Promise<T> | null,
  again: () => Promise<T>,
): Promise<T> => {
  const boot = window.__DYLDRAW_BOOT__;
  if (boot) {
    try {
      const early = pick(boot);
      if (early) {
        const result = await early;
        if (!boot.isStale) {
          return result;
        }
      }
    } catch (error) {
      console.warn("Asking storage again", error);
    } finally {
      if (!boot.boards && !boot.scene) {
        forget(boot);
      }
    }
  }
  return again();
};

export const bootBoards = (again: () => Promise<LocalBoard[]>) =>
  use((boot) => {
    const { boards } = boot;
    boot.boards = null;
    return boards;
  }, again);

export const bootScene = (boardId: string, again: () => Promise<StoredRows>) =>
  use((boot) => {
    const { scene } = boot;
    // if it's for another board, that one will have changed by then
    boot.scene = null;
    return scene?.boardId === boardId ? scene.stored : null;
  }, again);

/** This window is about to change something itself. */
export const dropBoot = () => {
  const boot = window.__DYLDRAW_BOOT__;
  if (boot) {
    boot.isStale = true;
    forget(boot);
  }
};

// -----------------------------------------------------------------------------

/** for when nothing is painted, as in a window that isn't visible */
const PAINT_TIMEOUT = 1500;

let onFirstPaint: (() => void) | null = null;
let firstPaint: Promise<void> | null = null;
let hasPainted = false;

/** Resolves once the first board is on the canvas. The rest can wait for it. */
export const afterFirstPaint = () => {
  firstPaint ??= hasPainted
    ? Promise.resolve()
    : new Promise((resolve) => {
        onFirstPaint = resolve;
      });
  return firstPaint;
};

/** Called for every change on the canvas, so it's cheap after the first. */
export const notePaint = (isLoading: boolean) => {
  if (hasPainted || isLoading) {
    return;
  }
  hasPainted = true;
  const timer = setTimeout(() => onFirstPaint?.(), PAINT_TIMEOUT);
  // the first frame draws it, and it's visible by the second
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      mark("scene on canvas");
      clearTimeout(timer);
      onFirstPaint?.();
    }),
  );
};
