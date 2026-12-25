import { copyTextToSystemClipboard } from "@excalidraw/excalidraw/clipboard";
import { getPublicHref } from "@excalidraw/common";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { IS_DESKTOP } from "../desktop/isDesktop";
import { renameEvents } from "../workspace/components/BoardHeader";
import { workspace } from "../workspace/Workspace";

import { downloadAllBoards, downloadBoard, importFiles } from "./files";

/**
 * What can be done with the open board, wherever it's asked for: in the
 * command palette, in a menu, or in the menu bar of the Mac app.
 */

/** Browsers keep Command-N for themselves. */
export const NEW_BOARD_SHORTCUT = IS_DESKTOP ? "CtrlOrCmd+N" : "Alt+N";

const say = (message: string) =>
  workspace.getAPI()?.setToast({ message, duration: 4000 });

export const openSidebarTab = (api: ExcalidrawImperativeAPI, tab: string) =>
  api.toggleSidebar({ name: "default", tab, force: true });

export const renameCurrentBoard = () =>
  renameEvents.dispatchEvent(new Event("rename"));

export const duplicateCurrentBoard = async () => {
  const { id } = workspace.current ?? {};
  if (id) {
    await workspace.duplicateBoard(id);
    say("Made a copy. It's in All boards.");
  }
};

export const copyBoardLink = async () => {
  await copyTextToSystemClipboard(getPublicHref());
  say("Copied. The link opens this board when you're signed in.");
};

export const trashCurrentBoard = async () => {
  const { id, name } = workspace.current ?? {};
  if (id && (await workspace.trashBoard(id))) {
    say(`"${name}" is in the trash. You can restore it from there.`);
  }
};

export const openFiles = async () => {
  try {
    const imported = await importFiles();
    if (imported > 1) {
      say(`Added ${imported} boards`);
    }
  } catch (error) {
    console.warn(error);
    say("That file isn't a Dyldraw or Excalidraw drawing");
  }
};

export const downloadCurrentBoard = () =>
  workspace.current && downloadBoard(workspace.current);

export const downloadEverything = async () => {
  const count = await downloadAllBoards();
  if (count !== null) {
    say(`Downloaded ${count} boards`);
  }
};
