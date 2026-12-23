import { getFormFactor as getDefaultFormFactor } from "@excalidraw/excalidraw";

import type { EditorInterface } from "@excalidraw/common";

/** the full toolbar and the panel next to it need about this much */
const MIN_DESKTOP_WIDTH = 1000;

/** Everything grows with the text size set in the browser, so less fits. */
const getTextScale = () => {
  const { fontSize } = getComputedStyle(document.documentElement);
  return Math.max(1, parseFloat(fontSize) / 16 || 1);
};

export const getFormFactor = (
  editorWidth: number,
  editorHeight: number,
): EditorInterface["formFactor"] => {
  const scale = getTextScale();
  const width = editorWidth / scale;
  const formFactor = getDefaultFormFactor(width, editorHeight / scale);
  return formFactor === "desktop" && width < MIN_DESKTOP_WIDTH
    ? "tablet"
    : formFactor;
};
