import type { ActionManager } from "@excalidraw/excalidraw/actions/manager";
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { Theme } from "@excalidraw/element/types";

import { minimapAtom } from "../features/Minimap";
import {
  downloadCurrentBoard,
  downloadEverything,
  duplicateCurrentBoard,
  openFiles,
  openSidebarTab,
  renameCurrentBoard,
  trashCurrentBoard,
} from "../features/boardActions";
import { isPlacingCommentAtom } from "../features/comments";
import {
  addPanelAtom,
  diagramDialogAtom,
  replaceDialogAtom,
} from "../features/dialogs";
import { addStickyNote } from "../features/edit";
import {
  presentationAtom,
  printBoard,
  startPresentation,
} from "../features/slides";
import { insertTable } from "../features/tables";
import { openTimer, startVote } from "../features/workshop";
import { shareDialogStateAtom } from "../share/ShareDialog";
import { signOutSafely } from "../workspace/components/AccountButton";
import { store } from "../workspace/state";
import {
  authDialogAtom,
  boardsDialogAtom,
  showBoards,
  showSignIn,
} from "../workspace/ui";
import { workspace } from "../workspace/Workspace";

import { followInApp } from "./links";

/**
 * What the items in the menu bar do. Their ids are in
 * desktop/src-tauri/src/menu.rs.
 */

export interface MenuContext {
  api: ExcalidrawImperativeAPI;
  actions: ActionManager;
  setTheme: (theme: Theme | "system") => void;
  /** what's on the clipboard, for the item that opens a link from there */
  text?: string | null;
}

type Item = {
  run: (context: MenuContext) => unknown;
  /**
   * - `always`: doesn't touch the canvas, so nothing has to make way for it
   * - `canvas`: needs the canvas in view, but not to change anything
   * - `edit`: puts something on the board
   */
  needs: "always" | "canvas" | "edit";
};

const always = (run: Item["run"]): Item => ({ run, needs: "always" });
const canvas = (run: Item["run"]): Item => ({ run, needs: "canvas" });
const edit = (run: Item["run"]): Item => ({ run, needs: "edit" });

const openDialog = (
  api: ExcalidrawImperativeAPI,
  openDialog: AppState["openDialog"],
) => api.updateScene({ appState: { openDialog } });

export const isWriting = () =>
  !!document.activeElement?.matches(
    "input:not([type=checkbox], [type=radio], [type=range]), textarea, [contenteditable=true]",
  );

export const hasDialog = (api: ExcalidrawImperativeAPI) =>
  !!api.getAppState().openDialog || !!document.querySelector(".Modal");

const isPresenting = () => !!store.get(presentationAtom);

const zoom = (name: "zoomIn" | "zoomOut" | "resetZoom" | "zoomToFit") =>
  always(({ actions }) => {
    if (!isPresenting()) {
      actions.executeAction(actions.actions[name]);
    }
  });

const step = (name: "undo" | "redo") =>
  always(({ api, actions }) => {
    if (isWriting()) {
      // the menu can't reach the field by itself, as this isn't the system's
      document.execCommand(name);
    } else if (
      !hasDialog(api) &&
      !isPresenting() &&
      !api.getAppState().viewModeEnabled
    ) {
      actions.executeAction(actions.actions[name]);
    }
  });

const theme = (theme: Theme | "system") =>
  always(({ setTheme }) => setTheme(theme));

export const MENU: Record<string, Item> = {
  account: always(() =>
    workspace.isSignedIn() ? signOutSafely() : showSignIn(),
  ),

  "new-board": canvas(() => workspace.createBoard()),
  "new-from-template": canvas(() => showBoards("templates")),
  "all-boards": canvas(() => showBoards()),
  "open-files": canvas(openFiles),
  "open-link": canvas(async ({ api, text }) => {
    if (!text || !(await followInApp(text, api))) {
      api.setToast({
        message: "There's no link to a drawing on the clipboard",
      });
    }
  }),
  "rename-board": canvas(renameCurrentBoard),
  "duplicate-board": canvas(duplicateCurrentBoard),
  "trash-board": canvas(trashCurrentBoard),
  share: canvas(() =>
    store.set(shareDialogStateAtom, { isOpen: true, type: "share" }),
  ),
  "export-image": canvas(({ api }) => openDialog(api, { name: "imageExport" })),
  "download-board": canvas(downloadCurrentBoard),
  "download-all": canvas(downloadEverything),
  print: canvas(({ api }) =>
    printBoard(api, workspace.current?.name ?? "Board"),
  ),

  undo: step("undo"),
  redo: step("redo"),
  find: canvas(({ actions }) =>
    actions.executeAction(actions.actions.searchMenu),
  ),

  "sticky-note": edit(({ api }) => addStickyNote(api)),
  comment: canvas(() => store.set(isPlacingCommentAtom, true)),
  table: edit(({ api }) => insertTable(api, 3, 3)),
  diagram: edit(() => store.set(diagramDialogAtom, true)),
  shapes: edit(() => store.set(addPanelAtom, true)),
  timer: edit(({ api }) => openTimer(api)),
  vote: edit(({ api }) => startVote(api)),

  "zoom-in": zoom("zoomIn"),
  "zoom-out": zoom("zoomOut"),
  "zoom-reset": zoom("resetZoom"),
  "zoom-fit": zoom("zoomToFit"),
  map: always(() => store.set(minimapAtom, !store.get(minimapAtom))),
  present: canvas(({ api }) => startPresentation(api)),
  "version-history": canvas(({ api }) => openSidebarTab(api, "history")),
  "command-palette": canvas(({ api }) =>
    openDialog(api, { name: "commandPalette" }),
  ),
  "theme:light": theme("light"),
  "theme:dark": theme("dark"),
  "theme:system": theme("system"),

  shortcuts: canvas(({ api }) => openDialog(api, { name: "help" })),
};

const OPEN_BOARD = "open-board:";

const find = (id: string): Item | undefined =>
  id.startsWith(OPEN_BOARD)
    ? canvas(() => workspace.openBoard(id.slice(OPEN_BOARD.length)))
    : Object.hasOwn(MENU, id)
    ? MENU[id]
    : undefined;

/** The menu bar works while something is open, which would be in the way. */
const makeWay = async (api: ExcalidrawImperativeAPI) => {
  if (isWriting()) {
    // what was typed counts
    (document.activeElement as HTMLElement).blur();
  }
  store.set(boardsDialogAtom, null);
  store.set(authDialogAtom, false);
  store.set(replaceDialogAtom, false);
  store.set(diagramDialogAtom, false);
  store.set(addPanelAtom, false);
  store.set(isPlacingCommentAtom, false);
  store.set(presentationAtom, null);
  store.set(shareDialogStateAtom, { isOpen: false });
  api.updateScene({
    appState: { openDialog: null, openMenu: null, openPopup: null },
  });
  await new Promise((resolve) => setTimeout(resolve));
};

export const runMenuItem = async (id: string, context: MenuContext) => {
  const item = find(id);
  if (!item) {
    console.warn("The menu has something new:", id);
    return;
  }
  const { api } = context;
  try {
    if (item.needs !== "always") {
      // choosing the same again closes it, like its shortcut does
      const { openDialog } = api.getAppState();
      const isOpen =
        (id === "command-palette" && openDialog?.name === "commandPalette") ||
        (id === "all-boards" && store.get(boardsDialogAtom) === "boards") ||
        (id === "present" && isPresenting());
      await makeWay(api);
      if (isOpen) {
        return;
      }
      if (item.needs === "edit" && api.getAppState().viewModeEnabled) {
        api.setToast({ message: "Leave view mode to add something" });
        return;
      }
    }
    await item.run(context);
  } catch (error) {
    console.error(error);
    api.setToast({ message: "That didn't work. Try again in a moment." });
  }
};
