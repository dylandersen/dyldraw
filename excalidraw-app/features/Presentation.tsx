import { CloseIcon } from "@excalidraw/excalidraw/components/icons";
import { KEYS } from "@excalidraw/common";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useAtom } from "../app-jotai";

import { getSlides, presentationAtom } from "./slides";

/**
 * Shows one frame at a time. It moves the real canvas instead of drawing its
 * own pictures, so the laser pointer, links and embeds keep working.
 */
const Presentation = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const [slideId, setSlideId] = useAtom(presentationAtom);
  const [slides] = useState(() => getSlides(api.getSceneElements()));
  const maskRef = useRef<HTMLDivElement>(null);
  const index = Math.max(
    0,
    slides.findIndex((slide) => slide.id === slideId),
  );
  const slide = slides[index];

  const go = useCallback(
    (step: number) => {
      const next = slides[index + step];
      if (next) {
        setSlideId(next.id);
      }
    },
    [index, setSlideId, slides],
  );
  const stop = useCallback(() => setSlideId(null), [setSlideId]);

  useEffect(() => {
    const before = api.getAppState();
    const { scrollX, scrollY, zoom, viewModeEnabled, zenModeEnabled } = before;
    const { frameRendering } = before;
    api.updateScene({
      appState: {
        viewModeEnabled: true,
        zenModeEnabled: true,
        openSidebar: null,
        openMenu: null,
        openDialog: null,
        selectedElementIds: {},
      },
    });
    api.updateFrameRendering({
      enabled: true,
      clip: true,
      name: false,
      outline: false,
    });
    document.documentElement.requestFullscreen?.().catch(() => {});
    let wasFullscreen = false;
    const onFullscreen = () => {
      if (document.fullscreenElement) {
        wasFullscreen = true;
      } else if (wasFullscreen) {
        stop();
      }
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      api.setActiveTool({
        type: api.getAppState().preferredSelectionTool.type,
      });
      api.updateFrameRendering(frameRendering);
      api.updateScene({
        appState: { scrollX, scrollY, zoom, viewModeEnabled, zenModeEnabled },
      });
    };
  }, [api, stop]);

  // keep everything around the slide dark
  useEffect(() => {
    if (!slide) {
      return;
    }
    const fit = (animate: boolean) =>
      api.scrollToContent(slide, {
        fitToViewport: true,
        viewportZoomFactor: 1,
        maxZoom: 10,
        animate,
        duration: 250,
      });
    const cover = (
      scrollX: number,
      scrollY: number,
      zoom: { value: number },
    ) => {
      const mask = maskRef.current;
      if (mask) {
        mask.style.transform = `translate(${
          (slide.x + scrollX) * zoom.value
        }px, ${(slide.y + scrollY) * zoom.value}px)`;
        mask.style.width = `${slide.width * zoom.value}px`;
        mask.style.height = `${slide.height * zoom.value}px`;
      }
    };
    const stopListening = api.onScrollChange(cover);
    fit(true);
    const { scrollX, scrollY, zoom } = api.getAppState();
    cover(scrollX, scrollY, zoom);
    const onResize = () => setTimeout(() => fit(false), 50);
    window.addEventListener("resize", onResize);
    return () => {
      stopListening();
      window.removeEventListener("resize", onResize);
    };
  }, [api, slide]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      let handled = true;
      switch (event.key) {
        case KEYS.ARROW_RIGHT:
        case KEYS.ARROW_DOWN:
        case KEYS.PAGE_DOWN:
        case KEYS.SPACE:
        case KEYS.ENTER:
          go(1);
          break;
        case KEYS.ARROW_LEFT:
        case KEYS.ARROW_UP:
        case KEYS.PAGE_UP:
        case KEYS.BACKSPACE:
          go(-1);
          break;
        case "Home":
          setSlideId(slides[0].id);
          break;
        case "End":
          setSlideId(slides[slides.length - 1].id);
          break;
        case "l":
        case KEYS.K: {
          const isLaser = api.getAppState().activeTool.type === "laser";
          api.setActiveTool({ type: isLaser ? "hand" : "laser" });
          break;
        }
        case KEYS.ESCAPE:
          stop();
          break;
        default:
          handled = false;
      }
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [api, go, setSlideId, slides, stop]);

  if (!slide) {
    return null;
  }

  return (
    <div className="presentation" data-testid="presentation">
      <div className="presentation__mask" ref={maskRef} />
      <div className="presentation__controls">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0}
          aria-label="Previous slide"
        >
          ‹
        </button>
        <span>
          {index + 1} of {slides.length}
        </span>
        <button
          type="button"
          onClick={() => go(1)}
          disabled={index === slides.length - 1}
          aria-label="Next slide"
        >
          ›
        </button>
        <button type="button" onClick={stop} aria-label="Stop presenting">
          {CloseIcon}
        </button>
      </div>
    </div>
  );
};

export default Presentation;
