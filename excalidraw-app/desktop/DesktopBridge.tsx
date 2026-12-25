import {
  useApp,
  useExcalidrawActionManager,
} from "@excalidraw/excalidraw/components/App";
import { loadSceneOrLibraryFromBlob } from "@excalidraw/excalidraw/data/blob";
import { MIME_TYPES } from "@excalidraw/common";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";

import type { RestoredDataState } from "@excalidraw/excalidraw/data/restore";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Theme } from "@excalidraw/element/types";

import { useAtomValue } from "../app-jotai";
import { STORAGE_KEYS } from "../app_constants";
import { collabAPIAtom } from "../collab/Collab";
import { LocalData } from "../data/LocalData";
import { minimapAtom } from "../features/Minimap";
import { openSceneAsBoard } from "../features/files";
import {
  accountAtom,
  activeBoardsAtom,
  currentBoardAtom,
} from "../workspace/state";
import { workspace } from "../workspace/Workspace";

import { afterFirstPaint } from "./boot";
import { getTarget } from "./links";
import { hasDialog, isWriting, runMenuItem } from "./menu";
import { call } from "./native";
import { hurry, settled } from "./store";

import type { CollabAPI } from "../collab/Collab";
import type { MenuContext } from "./menu";

/** Rust goes on after 1.5 seconds, with or without an answer. */
const CLOUD_TIMEOUT = 800;
const MAX_RECENT = 10;

type Opened = {
  files: { name: string; contents: string }[];
  urls: string[];
};

/** Files from the Finder and `dyldraw://` links. */
export const openWaiting = async (api: ExcalidrawImperativeAPI) => {
  const { files, urls } = await call<Opened>("take_opened");
  const say = (message: string) => api.setToast({ message, duration: 5000 });

  const unreadable: string[] = [];
  let boards = 0;
  for (const { name, contents } of files) {
    try {
      const file = new File([contents], name);
      const { type, data } = await loadSceneOrLibraryFromBlob(file, null, null);
      if (type === MIME_TYPES.excalidrawlib) {
        await api.updateLibrary({
          libraryItems: file,
          merge: true,
          openLibraryMenu: true,
        });
      } else {
        await openSceneAsBoard(data as RestoredDataState, name);
        boards++;
      }
    } catch (error) {
      console.warn(error);
      unreadable.push(name);
    }
  }
  if (unreadable.length) {
    say(
      unreadable.length === 1
        ? `"${unreadable[0]}" isn't a Dyldraw or Excalidraw drawing`
        : `${unreadable.length} of these files aren't Dyldraw or Excalidraw drawings`,
    );
  } else if (boards > 1) {
    say(`Added ${boards} boards`);
  }

  for (const url of urls) {
    const target = getTarget(url);
    if (target) {
      // the app listens to its address
      window.location.hash = target;
      await new Promise((resolve) => setTimeout(resolve));
    } else {
      say("This link doesn't lead to a drawing");
    }
  }
};

/** The window is about to go. Everything is written when this resolves. */
export const flush = async (collabAPI: CollabAPI | null) => {
  hurry(true);
  try {
    await writeAndSend(collabAPI);
  } finally {
    // the main window only hides
    hurry(false);
  }
};

const writeAndSend = async (collabAPI: CollabAPI | null) => {
  LocalData.saveSettings.flush();
  await workspace.saveEverything();
  // the others keep on drawing, and it's in the room for the next time
  const left = collabAPI?.isCollaborating() && collabAPI.stopCollaboration();
  await settled();
  await Promise.all([
    workspace.sendEverything(CLOUD_TIMEOUT),
    Promise.race([
      left,
      new Promise((resolve) => setTimeout(resolve, CLOUD_TIMEOUT)),
    ]),
  ]);
  // somebody may have kept drawing meanwhile
  await workspace.saveEverything();
  await settled();
};

/** Tells the menu bar what to say, once things have settled. */
const useMenuState = (theme: Theme | "system") => {
  const isMapOpen = useAtomValue(minimapAtom);
  const board = useAtomValue(currentBoardAtom);
  const boards = useAtomValue(activeBoardsAtom);
  // whether there is one also depends on the last time, see `isSignedIn`
  useAtomValue(accountAtom);

  const state = JSON.stringify({
    theme,
    isMapOpen,
    isSignedIn: workspace.isSignedIn(),
    title: board?.name ?? "",
    recent: boards
      .filter(({ id }) => id !== board?.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_RECENT)
      .map(({ id, name }) => ({ id, name })),
  });
  useEffect(() => {
    const timer = setTimeout(() => {
      call("update_menu", { state: JSON.parse(state) }).catch(console.error);
    }, 100);
    return () => clearTimeout(timer);
  }, [state]);
};

/**
 * The items for the clipboard in the menu bar are the system's. It asks the
 * page whether there is something to copy, but knows nothing of the canvas.
 */
const useClipboardItems = (
  api: ExcalidrawImperativeAPI,
  actions: MenuContext["actions"],
) => {
  const app = useApp();
  useEffect(() => {
    // The editor pastes where the mouse is, and only if that's on the canvas.
    // When it has left for the menu bar, the middle is what's meant.
    const onMouseLeave = () => {
      const { offsetLeft, offsetTop, width, height } = api.getAppState();
      app.lastViewportPosition.x = offsetLeft + width / 2;
      app.lastViewportPosition.y = offsetTop + height / 2;
    };
    const isOnCanvas = () => !isWriting() && !hasDialog(api);
    const hasSelection = () =>
      Object.keys(api.getAppState().selectedElementIds).length > 0;

    const onBeforeCopy = (event: Event) => {
      if (isOnCanvas() && hasSelection()) {
        event.preventDefault();
      }
    };
    const onBeforePaste = (event: Event) => {
      if (isOnCanvas()) {
        event.preventDefault();
      }
    };
    // where "Select all" starts, as opposed to a mouse
    const onSelectStart = (event: Event) => {
      if (event.target === document.body && !isWriting()) {
        event.preventDefault();
        if (isOnCanvas() && !api.getAppState().viewModeEnabled) {
          actions.executeAction(actions.actions.selectAll);
        }
      }
    };
    document.documentElement.addEventListener("mouseleave", onMouseLeave);
    document.addEventListener("beforecopy", onBeforeCopy);
    document.addEventListener("beforecut", onBeforeCopy);
    document.addEventListener("beforepaste", onBeforePaste);
    document.addEventListener("selectstart", onSelectStart);
    return () => {
      document.documentElement.removeEventListener("mouseleave", onMouseLeave);
      document.removeEventListener("beforecopy", onBeforeCopy);
      document.removeEventListener("beforecut", onBeforeCopy);
      document.removeEventListener("beforepaste", onBeforePaste);
      document.removeEventListener("selectstart", onSelectStart);
    };
  }, [api, app, actions]);
};

/**
 * Between the app and the native side (desktop/src-tauri): what the menu bar,
 * the Finder and the window want.
 */
const DesktopBridge = ({
  api,
  theme,
  setTheme,
}: {
  api: ExcalidrawImperativeAPI;
  theme: Theme | "system";
  setTheme: (theme: Theme | "system") => void;
}) => {
  const actions = useExcalidrawActionManager();
  const collabAPI = useAtomValue(collabAPIAtom);

  useMenuState(theme);
  useClipboardItems(api, actions);

  useEffect(() => {
    call("set_theme", { theme }).catch(console.error);
  }, [theme]);

  // the other windows are the same app, so they look the same
  useEffect(() => {
    const onStorage = ({ key, newValue }: StorageEvent) => {
      if (key === STORAGE_KEYS.LOCAL_STORAGE_THEME && newValue) {
        setTheme(newValue as Theme | "system");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setTheme]);

  const latest = useRef({ api, actions, collabAPI, setTheme });
  latest.current = { api, actions, collabAPI, setTheme };

  useEffect(() => {
    // without a target, a window hears what's meant for the others
    const target = getCurrentWindow().label;
    const on = <T,>(name: string, listener: (payload: T) => void) =>
      listen<T>(name, ({ payload }) => listener(payload), { target });

    const open = () =>
      afterFirstPaint()
        .then(() => openWaiting(latest.current.api))
        .catch(console.error);

    const listeners = [
      on<{ id: string; text?: string | null }>("menu", ({ id, text }) => {
        void runMenuItem(id, { ...latest.current, text });
      }),
      on("opened", () => void open()),
      on("flush", async () => {
        try {
          await flush(latest.current.collabAPI);
        } catch (error) {
          console.error(error);
        } finally {
          await call("flushed").catch(console.error);
        }
      }),
      on("hidden", () => {
        const { collabAPI } = latest.current;
        if (collabAPI?.isCollaborating()) {
          void collabAPI.stopCollaboration();
        }
      }),
      on("shown", () => {
        const { api } = latest.current;
        // it may have moved to another screen
        api.refresh();
      }),
      on<{ on: boolean }>("fullscreen", ({ on }) => {
        document.documentElement.toggleAttribute("data-fullscreen", on);
      }),
    ];
    // a page that starts anew missed when that happened
    void getCurrentWindow()
      .isFullscreen()
      .then((on) =>
        document.documentElement.toggleAttribute("data-fullscreen", on),
      )
      .catch(console.error);
    // what came before there was someone to tell
    void Promise.all(listeners).then(open, console.error);

    return () => {
      for (const listener of listeners) {
        void listener.then((stop) => stop());
      }
    };
  }, []);

  return null;
};

export default DesktopBridge;
