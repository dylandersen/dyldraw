import {
  applyDarkModeFilter,
  COLOR_PALETTE,
  isTransparent,
  THEME,
} from "@excalidraw/common";

import type { AppState } from "@excalidraw/excalidraw/types";

/** around a slide, see `presentation.scss` */
const AROUND_SLIDE = "#0b1118";

let shown = "";

/**
 * Phones color their status bar and the browser's own bars after the page:
 * Safari takes the page's background, others the `theme-color`. Both follow the
 * canvas, which is what's next to them.
 */
export const matchPageToCanvas = (
  { theme, viewBackgroundColor }: AppState,
  isPresenting: boolean,
) => {
  const isDark = theme === THEME.DARK;
  const canvas =
    !viewBackgroundColor || isTransparent(viewBackgroundColor)
      ? COLOR_PALETTE.white
      : viewBackgroundColor;
  const color = isPresenting
    ? AROUND_SLIDE
    : isDark
    ? applyDarkModeFilter(canvas)
    : canvas;

  const next = `${theme} ${color}`;
  if (next === shown) {
    return;
  }
  shown = next;

  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.style.backgroundColor = color;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => {
      meta.content = color;
    });
};
