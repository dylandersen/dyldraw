import { exportToBlob, exportToSvg } from "@excalidraw/excalidraw";
import {
  getFrameLikeTitle,
  isFrameLikeElement,
  newFrameElement,
} from "@excalidraw/element";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { MIME_TYPES } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { atom } from "../app-jotai";
import { IS_DESKTOP } from "../desktop/isDesktop";
import { printPages } from "../desktop/print";
import { store } from "../workspace/state";

import { findFreeSpot, getSpot } from "./edit";
import { saveBlob, toFileName } from "./files";
import { createZip } from "./zip";

type API = ExcalidrawImperativeAPI;

/** the id of the slide on screen */
export const presentationAtom = atom<string | null>(null);

const SLIDE = { width: 960, height: 540 };

/** Frames are slides. They're shown in reading order: rows, left to right. */
export const getSlides = (elements: readonly ExcalidrawElement[]) => {
  const frames = elements.filter(
    (element): element is ExcalidrawFrameLikeElement =>
      !element.isDeleted && isFrameLikeElement(element),
  );
  const rows: ExcalidrawFrameLikeElement[][] = [];
  for (const frame of frames.sort((a, b) => a.y - b.y)) {
    const row = rows[rows.length - 1];
    if (row && frame.y < row[0].y + row[0].height / 2) {
      row.push(frame);
    } else {
      rows.push([frame]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
};

export const getSlideTitle = (slide: ExcalidrawFrameLikeElement) =>
  getFrameLikeTitle(slide);

export const startPresentation = (api: API, slideId?: string) => {
  const slides = getSlides(api.getSceneElements());
  if (!slides.length) {
    // the panel says what a slide is, and has a button to add one
    api.toggleSidebar({ name: "default", tab: "slides", force: true });
    return;
  }
  api.setToast(null);
  const { selectedElementIds } = api.getAppState();
  const first =
    slides.find((slide) => slide.id === slideId) ??
    slides.find((slide) => selectedElementIds[slide.id]) ??
    slides[0];
  store.set(presentationAtom, first.id);
};

export const addSlide = (api: API) => {
  const slides = getSlides(api.getSceneElements());
  const last = slides[slides.length - 1];
  const size = last ?? SLIDE;
  const spot = findFreeSpot(api.getSceneElements(), getSpot(api, false), SLIDE);
  const frame = {
    ...newFrameElement({
      x: last ? last.x + last.width + 80 : spot.x - SLIDE.width / 2,
      y: last ? last.y : spot.y - SLIDE.height / 2,
    }),
    width: size.width,
    height: size.height,
    name: `Slide ${slides.length + 1}`,
  };
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), frame],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent(frame, {
    fitToViewport: true,
    viewportZoomFactor: 0.7,
    animate: true,
    duration: 300,
  });
};

export const goToNextFrame = (api: API, step: 1 | -1) => {
  const slides = getSlides(api.getSceneElements());
  if (!slides.length) {
    return;
  }
  const { selectedElementIds } = api.getAppState();
  const current = slides.findIndex((slide) => selectedElementIds[slide.id]);
  const next =
    current === -1
      ? slides[step === 1 ? 0 : slides.length - 1]
      : slides[(current + step + slides.length) % slides.length];
  api.updateScene({ appState: { selectedElementIds: { [next.id]: true } } });
  api.scrollToContent(next, {
    fitToViewport: true,
    viewportZoomFactor: 0.8,
    animate: true,
    duration: 300,
  });
};

const exportOptions = (api: API, frame: ExcalidrawFrameLikeElement | null) => ({
  elements: api.getSceneElements() as readonly NonDeletedExcalidrawElement[],
  files: api.getFiles(),
  exportingFrame: frame as any,
  appState: {
    exportBackground: true,
    exportWithDarkMode: false,
    viewBackgroundColor: api.getAppState().viewBackgroundColor,
    frameRendering: { enabled: true, clip: true, name: false, outline: false },
  },
});

export const downloadSlides = async (api: API, boardName: string) => {
  const slides = getSlides(api.getSceneElements());
  const digits = String(slides.length).length;
  const files = [];
  for (const [index, slide] of slides.entries()) {
    const blob = await exportToBlob({
      ...exportOptions(api, slide),
      mimeType: MIME_TYPES.png,
      getDimensions: (width: number, height: number) => ({
        width: width * 2,
        height: height * 2,
        scale: 2,
      }),
    });
    files.push({
      name: `${String(index + 1).padStart(digits, "0")} ${toFileName(
        getSlideTitle(slide),
      )}.png`,
      data: new Uint8Array(await blob.arrayBuffer()),
    });
  }
  if (files.length) {
    await saveBlob(createZip(files), `${toFileName(boardName)} slides.zip`);
  }
  return files.length;
};

/** One page per frame, or the whole board on a page if there are none. */
export const printBoard = async (api: API, boardName: string) => {
  const slides = getSlides(api.getSceneElements());
  const iframe = document.createElement("iframe");
  if (!IS_DESKTOP) {
    iframe.style.cssText = "position:fixed;width:0;height:0;border:0;";
    document.body.appendChild(iframe);
  }
  const doc = IS_DESKTOP ? document : iframe.contentDocument!;
  const urls: string[] = [];
  let isWide = false;
  const pages = await Promise.all(
    (slides.length ? slides : [null]).map(async (slide) => {
      const svg = await exportToSvg({
        ...exportOptions(api, slide),
        exportPadding: slide ? 0 : 20,
      });
      isWide =
        Number(svg.getAttribute("width")) > Number(svg.getAttribute("height"));
      // Each page is an image of its own: the ids of clip paths would clash if
      // all the SVGs were in one document.
      const page = doc.createElement("img");
      page.src = URL.createObjectURL(
        new Blob([svg.outerHTML], { type: MIME_TYPES.svg }),
      );
      urls.push(page.src);
      await page.decode();
      return page;
    }),
  );
  if (IS_DESKTOP) {
    return printPages(pages, isWide);
  }
  doc.title = boardName;
  const style = doc.createElement("style");
  style.textContent = `
    @page { size: ${isWide ? "landscape" : "portrait"}; margin: 10mm; }
    html, body { margin: 0; height: 100%; }
    img { display: block; width: 100%; height: 100vh; object-fit: contain; break-after: page; }
    img:last-child { break-after: auto; }
  `;
  doc.head.appendChild(style);
  doc.body.append(...pages);
  const cleanUp = () => {
    iframe.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
  };
  iframe.contentWindow!.addEventListener("afterprint", cleanUp);
  iframe.contentWindow!.focus();
  iframe.contentWindow!.print();
};
