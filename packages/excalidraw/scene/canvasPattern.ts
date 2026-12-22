import {
  COLOR_PALETTE,
  THEME,
  applyDarkModeFilter,
  isTransparent,
} from "@excalidraw/common";

import type { AppState } from "../types";

export type CanvasPattern = "none" | "dots" | "grid" | "lines";

export const DEFAULT_CANVAS_BACKGROUND: string = COLOR_PALETTE.white;

const CELL_SIZE = 20;
/** on screen, cells are kept between this and twice as big */
const MIN_CELL_ON_SCREEN = 16;

let currentPattern: CanvasPattern = "none";

export const getCanvasPattern = () => currentPattern;

/** Returns whether anything changed, i.e. the canvas needs a repaint. */
export const setCanvasPattern = (pattern: CanvasPattern) => {
  const changed = pattern !== currentPattern;
  currentPattern = pattern;
  return changed;
};

const isDarkColor = (color: string) => {
  const hex = color.replace("#", "");
  if (hex.length < 6) {
    return false;
  }
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 128;
};

let tile: { key: string; canvas: HTMLCanvasElement } | null = null;

/** One cell, in device pixels. */
const getTile = (
  pattern: CanvasPattern,
  size: number,
  scale: number,
  color: string,
) => {
  const key = `${pattern}:${size}:${scale}:${color}`;
  if (tile?.key !== key) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    const line = Math.max(1, Math.round(scale));
    if (pattern === "dots") {
      const radius = scale * 1.05;
      context.beginPath();
      context.arc(radius, radius, radius, 0, Math.PI * 2);
      context.fill();
    } else {
      context.globalAlpha = 0.55;
      context.fillRect(0, 0, size, line);
      if (pattern === "grid") {
        context.fillRect(0, line, line, size - line);
      }
    }
    tile = { key, canvas };
  }
  return tile.canvas;
};

/**
 * Paints the whole pattern with a single fill, whatever the zoom level –
 * drawing dots or lines one by one would get slow when zoomed out.
 *
 * Expects an untransformed (device pixel) context.
 */
export const paintCanvasPattern = (
  context: CanvasRenderingContext2D,
  pattern: CanvasPattern,
  opts: {
    scale: number;
    zoom: number;
    scrollX: number;
    scrollY: number;
    theme: AppState["theme"];
    background: string | null;
  },
) => {
  if (pattern === "none") {
    return;
  }
  const { scale, zoom, scrollX, scrollY, theme, background } = opts;

  let cell = pattern === "lines" ? CELL_SIZE * 1.5 : CELL_SIZE;
  while (cell * zoom < MIN_CELL_ON_SCREEN) {
    cell *= 2;
  }
  while (cell * zoom > MIN_CELL_ON_SCREEN * 4) {
    cell /= 2;
  }
  const exactSize = cell * zoom * scale;
  const size = Math.max(2, Math.round(exactSize));

  const onDark =
    !!background && !isTransparent(background) && isDarkColor(background);
  const ink = onDark ? "#5c5f66" : "#c9ced6";
  const color = theme === THEME.DARK ? applyDarkModeFilter(ink) : ink;

  const fill = context.createPattern(
    getTile(pattern, size, scale, color),
    "repeat",
  );
  if (!fill) {
    return;
  }
  // tiles have whole pixels to stay crisp, the transform makes up for the rest
  const stretch = exactSize / size;
  const x = (scrollX * zoom * scale) % exactSize;
  const y = (scrollY * zoom * scale) % exactSize;
  fill.setTransform?.(new DOMMatrix([stretch, 0, 0, stretch, x, y]));

  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = fill;
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  context.restore();
};
