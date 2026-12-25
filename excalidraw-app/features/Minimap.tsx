import {
  getCommonBounds,
  isCommentElement,
  isFrameLikeElement,
  isTextElement,
} from "@excalidraw/element";
import { isTransparent } from "@excalidraw/common";
import { useEffect, useRef } from "react";

import { atomWithStorage } from "jotai/utils";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export const minimapAtom = atomWithStorage("dyldraw-minimap", false);

const WIDTH = 200;
const HEIGHT = 130;
const PADDING = 8;
const REDRAW_EVERY = 250;

/** Blocks of color are enough to find your way, and cheap to draw. */
export const Minimap = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const mapping = useRef({ x: 0, y: 0, scale: 1 });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const context = canvas.getContext("2d")!;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = WIDTH * ratio;
    canvas.height = HEIGHT * ratio;

    const moveView = () => {
      const { scrollX, scrollY, zoom, width, height } = api.getAppState();
      const { x, y, scale } = mapping.current;
      const view = viewRef.current;
      if (view) {
        view.style.transform = `translate(${(-scrollX - x) * scale}px, ${
          (-scrollY - y) * scale
        }px)`;
        view.style.width = `${(width / zoom.value) * scale}px`;
        view.style.height = `${(height / zoom.value) * scale}px`;
      }
    };

    const draw = () => {
      const elements = api
        .getSceneElements()
        .filter((element) => !isCommentElement(element));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, WIDTH, HEIGHT);
      if (!elements.length) {
        const { scrollX, scrollY, width, zoom } = api.getAppState();
        mapping.current = {
          x: -scrollX - width / zoom.value / 2,
          y: -scrollY - width / zoom.value / 3,
          scale: WIDTH / ((2 * width) / zoom.value),
        };
        moveView();
        return;
      }
      const [x1, y1, x2, y2] = getCommonBounds(elements);
      const scale = Math.min(
        (WIDTH - PADDING * 2) / Math.max(1, x2 - x1),
        (HEIGHT - PADDING * 2) / Math.max(1, y2 - y1),
        0.5,
      );
      const x = (x1 + x2) / 2 - WIDTH / 2 / scale;
      const y = (y1 + y2) / 2 - HEIGHT / 2 / scale;
      mapping.current = { x, y, scale };
      for (const element of elements) {
        const [left, top] = [(element.x - x) * scale, (element.y - y) * scale];
        const width = Math.max(1, element.width * scale);
        const height = Math.max(1, element.height * scale);
        if (isFrameLikeElement(element)) {
          context.strokeStyle = "#8a8f98";
          context.lineWidth = 0.5;
          context.strokeRect(left, top, width, height);
        } else if (
          element.type === "line" ||
          element.type === "arrow" ||
          element.type === "freedraw"
        ) {
          context.strokeStyle = element.strokeColor;
          context.lineWidth = 0.75;
          context.beginPath();
          const step = Math.max(1, Math.floor(element.points.length / 40));
          for (let i = 0; i < element.points.length; i += step) {
            const [px, py] = element.points[i];
            context.lineTo(left + px * scale, top + py * scale);
          }
          context.stroke();
        } else {
          const isFilled =
            !isTextElement(element) && !isTransparent(element.backgroundColor);
          context.globalAlpha = isFilled ? 0.9 : 0.35;
          context.fillStyle = isFilled
            ? element.backgroundColor
            : element.strokeColor;
          context.fillRect(left, top, width, height);
          context.globalAlpha = 1;
        }
      }
      moveView();
    };

    let timer: number | undefined;
    const unsubscribeChange = api.onChange(() => {
      timer ??= window.setTimeout(() => {
        timer = undefined;
        draw();
      }, REDRAW_EVERY);
    });
    const unsubscribeScroll = api.onScrollChange(moveView);
    draw();
    return () => {
      window.clearTimeout(timer);
      unsubscribeChange();
      unsubscribeScroll();
    };
  }, [api]);

  const goTo = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const { x, y, scale } = mapping.current;
    const { width, height, zoom } = api.getAppState();
    api.updateScene({
      appState: {
        scrollX:
          -(x + (event.clientX - bounds.left) / scale) + width / zoom.value / 2,
        scrollY:
          -(y + (event.clientY - bounds.top) / scale) + height / zoom.value / 2,
      },
    });
  };

  return (
    <div
      className="minimap"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        goTo(event);
      }}
      onPointerMove={(event) => event.buttons === 1 && goTo(event)}
      data-testid="minimap"
    >
      <canvas ref={canvasRef} style={{ width: WIDTH, height: HEIGHT }} />
      <div className="minimap__view" ref={viewRef} />
    </div>
  );
};
