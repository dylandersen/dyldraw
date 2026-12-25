import { KEYS, isWritableElement } from "@excalidraw/common";
import { useEffect } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { IS_DESKTOP } from "../desktop/isDesktop";
import { store } from "../workspace/state";
import { boardsDialogAtom, showBoards } from "../workspace/ui";
import { workspace } from "../workspace/Workspace";

import { minimapAtom } from "./Minimap";
import { isPlacingCommentAtom } from "./comments";
import { tidyDiagram } from "./diagram";
import { addPanelAtom } from "./dialogs";
import { addStickyNote, tidyUp, trackPointer } from "./edit";
import { presentationAtom, startPresentation } from "./slides";
import { writeInNextCell } from "./tables";

/**
 * What the menu bar of the Mac app takes care of. It only hears about keys the
 * page left alone, and the editor has other plans for some of these.
 */
const isForMenuBar = (event: KeyboardEvent) => {
  if (!event.metaKey || event.altKey) {
    return false;
  }
  if (event.ctrlKey) {
    // like full screen, or the picker for emoji
    return true;
  }
  const key = event.key.toLowerCase();
  return event.shiftKey
    ? key === KEYS.S || key === KEYS.O
    : key === KEYS.P || key === "n";
};

/**
 * Handles a shortcut before the editor sees it. Returns whether it did
 * anything.
 */
const handleShortcut = (event: KeyboardEvent, api: ExcalidrawImperativeAPI) => {
  if (store.get(presentationAtom)) {
    return false;
  }
  const isCommand = event[KEYS.CTRL_OR_CMD] && !event.altKey && !event.shiftKey;
  const key = event.key.toLowerCase();

  if (isCommand && key === KEYS.S) {
    // people press it out of habit
    workspace.flush();
    api.setToast({
      message: "No need to save. Dyldraw keeps every change as you make it.",
      duration: 3500,
    });
    return true;
  }
  if (isCommand && key === KEYS.O) {
    if (store.get(boardsDialogAtom)) {
      store.set(boardsDialogAtom, null);
    } else {
      showBoards();
    }
    return true;
  }

  const appState = api.getAppState();
  if (
    event.key === KEYS.TAB &&
    !event.isComposing &&
    appState.editingTextElement &&
    writeInNextCell(api, event.shiftKey ? -1 : 1)
  ) {
    return true;
  }
  const isBusy =
    isWritableElement(event.target) ||
    !!appState.editingTextElement ||
    !!appState.openDialog ||
    !!appState.newElement ||
    !!store.get(boardsDialogAtom) ||
    !!document.querySelector(".excalidraw-modal-container .Modal");
  if (isBusy) {
    return false;
  }

  const isPlain =
    !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
  if (isPlain && key === "n" && !appState.viewModeEnabled) {
    addStickyNote(api);
    return true;
  }

  if (
    event.altKey &&
    event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    event.code === "KeyT"
  ) {
    tidyDiagram(api);
    return true;
  }

  if (isPlain && key === "c") {
    store.set(isPlacingCommentAtom, !store.get(isPlacingCommentAtom));
    return true;
  }
  if (isPlain && event.key === "/" && !appState.viewModeEnabled) {
    store.set(addPanelAtom, !store.get(addPanelAtom));
    return true;
  }

  const isAlt =
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey;
  if (isAlt) {
    // Option changes `key` on Macs, so go by the position
    switch (event.code) {
      case "KeyN":
        void workspace.createBoard();
        return true;
      case "KeyT":
        tidyUp(api);
        return true;
      case "KeyM":
        store.set(minimapAtom, !store.get(minimapAtom));
        return true;
      case "KeyP":
        startPresentation(api);
        return true;
    }
  }
  return false;
};

export const useAppShortcuts = (api: ExcalidrawImperativeAPI | null) => {
  useEffect(() => {
    if (!api) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (IS_DESKTOP && isForMenuBar(event)) {
        event.stopImmediatePropagation();
        return;
      }
      if (handleShortcut(event, api)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    const stopTracking = trackPointer();
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      stopTracking();
    };
  }, [api]);
};
