import { exportToCanvas } from "@excalidraw/excalidraw";
import { presentationIcon } from "@excalidraw/excalidraw/components/icons";
import { useEffect, useRef, useState } from "react";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { workspace } from "../workspace/Workspace";

import {
  addSlide,
  downloadSlides,
  getSlideTitle,
  getSlides,
  printBoard,
  startPresentation,
} from "./slides";

const PREVIEW_WIDTH = 560;

/** changes whenever something on the slide does */
const getSlideVersion = (
  elements: readonly ExcalidrawElement[],
  slide: ExcalidrawFrameLikeElement,
) => {
  let version = `${slide.versionNonce}`;
  for (const element of elements) {
    if (element.frameId === slide.id) {
      version += `:${element.versionNonce}`;
    }
  }
  return version;
};

const SlidePreview = ({
  api,
  slide,
  version,
}: {
  api: ExcalidrawImperativeAPI;
  slide: ExcalidrawFrameLikeElement;
  version: string;
}) => {
  const [image, setImage] = useState("");
  const slideRef = useRef(slide);
  slideRef.current = slide;
  useEffect(() => {
    let isCurrent = true;
    // An image and not an SVG, because the ids of clip paths are the same in
    // every slide's SVG and would clash.
    exportToCanvas({
      elements:
        api.getSceneElements() as readonly NonDeletedExcalidrawElement[],
      files: api.getFiles(),
      exportingFrame: slideRef.current as any,
      maxWidthOrHeight: PREVIEW_WIDTH,
      appState: {
        exportBackground: true,
        viewBackgroundColor: api.getAppState().viewBackgroundColor,
        frameRendering: {
          enabled: true,
          clip: true,
          name: false,
          outline: false,
        },
      },
    })
      .then((canvas) => {
        if (isCurrent) {
          setImage(canvas.toDataURL("image/webp", 0.85));
        }
      })
      .catch((error) => console.warn("No slide preview", error));
    return () => {
      isCurrent = false;
    };
  }, [api, version]);
  return (
    <div
      className="slides-panel__preview"
      style={{ aspectRatio: `${slide.width} / ${slide.height}` }}
    >
      {image && <img src={image} alt="" draggable={false} />}
    </div>
  );
};

const SlidesPanel = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const [slides, setSlides] = useState(() => getSlides(api.getSceneElements()));

  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = api.onChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => setSlides(getSlides(api.getSceneElements())),
        400,
      );
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [api]);

  const boardName = workspace.current?.name ?? "Board";

  return (
    <div className="slides-panel">
      <div className="slides-panel__actions">
        <button
          type="button"
          className="dd-button dd-button--primary"
          disabled={!slides.length}
          onClick={() => startPresentation(api)}
        >
          Present
        </button>
        <button
          type="button"
          className="dd-button"
          onClick={() => addSlide(api)}
        >
          Add slide
        </button>
      </div>
      {slides.length ? (
        <>
          <ol className="slides-panel__list">
            {slides.map((slide, index) => (
              <li key={slide.id}>
                <button
                  type="button"
                  className="slides-panel__slide"
                  onClick={() =>
                    api.scrollToContent(slide, {
                      fitToViewport: true,
                      viewportZoomFactor: 0.8,
                      animate: true,
                      duration: 300,
                    })
                  }
                  onDoubleClick={() => startPresentation(api, slide.id)}
                  title="Go to this slide"
                >
                  <SlidePreview
                    api={api}
                    slide={slide}
                    version={getSlideVersion(api.getSceneElements(), slide)}
                  />
                  <span>
                    {index + 1}. {getSlideTitle(slide)}
                  </span>
                </button>
                <button
                  type="button"
                  className="slides-panel__present"
                  onClick={() => startPresentation(api, slide.id)}
                  title="Present from here"
                  aria-label={`Present from slide ${index + 1}`}
                >
                  {presentationIcon}
                </button>
              </li>
            ))}
          </ol>
          <div className="slides-panel__actions">
            <button
              type="button"
              className="dd-button"
              onClick={() => void downloadSlides(api, boardName)}
            >
              Download images
            </button>
            <button
              type="button"
              className="dd-button"
              onClick={() => void printBoard(api, boardName)}
            >
              Print or PDF
            </button>
          </div>
        </>
      ) : (
        <p className="slides-panel__empty">
          Every frame on the board is a slide. Press F and draw a frame around
          something, or add an empty slide.
        </p>
      )}
    </div>
  );
};

export default SlidesPanel;
