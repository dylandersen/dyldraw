import { DEFAULT_FONT_FAMILY, FONT_FAMILY } from "@excalidraw/common";
import {
  clearAppStateForLocalStorage,
  getDefaultAppState,
} from "@excalidraw/excalidraw/appState";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";

import { STORAGE_KEYS } from "../app_constants";

export const saveUsernameToLocalStorage = (username: string) => {
  try {
    localStorage.setItem(
      STORAGE_KEYS.LOCAL_STORAGE_COLLAB,
      JSON.stringify({ username }),
    );
  } catch (error: any) {
    // Unable to access window.localStorage
    console.error(error);
  }
};

export const importUsernameFromLocalStorage = (): string | null => {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_COLLAB);
    if (data) {
      return JSON.parse(data).username;
    }
  } catch (error: any) {
    // Unable to access localStorage
    console.error(error);
  }

  return null;
};

/**
 * The font in use is remembered, so a new default wouldn't reach anybody who
 * has been here before. Once, move those on the previous default over.
 */
const adoptDefaultFont = () => {
  const adopted = localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_DEFAULT_FONT);
  if (adopted === String(DEFAULT_FONT_FAMILY)) {
    return;
  }
  const previous = adopted ? Number(adopted) : FONT_FAMILY.Excalifont;
  const saved = localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_APP_STATE);
  const state = saved && JSON.parse(saved);
  if (state?.currentItemFontFamily === previous) {
    localStorage.setItem(
      STORAGE_KEYS.LOCAL_STORAGE_APP_STATE,
      JSON.stringify({ ...state, currentItemFontFamily: DEFAULT_FONT_FAMILY }),
    );
  }
  localStorage.setItem(
    STORAGE_KEYS.LOCAL_STORAGE_DEFAULT_FONT,
    String(DEFAULT_FONT_FAMILY),
  );
};

export const importFromLocalStorage = () => {
  let savedElements = null;
  let savedState = null;

  try {
    adoptDefaultFont();
    savedElements = localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS);
    savedState = localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_APP_STATE);
  } catch (error: any) {
    // Unable to access localStorage
    console.error(error);
  }

  let elements: ExcalidrawElement[] = [];
  if (savedElements) {
    try {
      elements = JSON.parse(savedElements);
    } catch (error: any) {
      console.error(error);
      // Do nothing because elements array is already empty
    }
  }

  let appState = null;
  if (savedState) {
    try {
      appState = {
        ...getDefaultAppState(),
        ...clearAppStateForLocalStorage(
          JSON.parse(savedState) as Partial<AppState>,
        ),
      };
    } catch (error: any) {
      console.error(error);
      // Do nothing because appState is already null
    }
  }
  return { elements, appState };
};
