import { useEffect } from "react";

import "./desktop.scss";

/** how long after the last step the window counts as resized */
const RESIZED_AFTER = 200;

/**
 * What the window can be moved by: a strip along the top, above the app's own
 * buttons, and the room around the traffic lights. A double click zooms the
 * window, as in every title bar. It's for the mouse only, so nothing reads it
 * out. How it looks and what's above it is in `desktop.scss`.
 */
export const TitleBar = () => {
  // When the window changes its size, things take their new place at once
  // instead of moving there
  useEffect(() => {
    const root = document.documentElement;
    let timer = 0;
    const done = () => delete root.dataset.resizing;
    const onResize = () => {
      if (!("resizing" in root.dataset)) {
        root.dataset.resizing = "";
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(done, RESIZED_AFTER);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.clearTimeout(timer);
      done();
    };
  }, []);

  return (
    <div className="title-bar" aria-hidden="true">
      <div className="title-bar__strip" data-tauri-drag-region />
      <div className="title-bar__lights" data-tauri-drag-region />
    </div>
  );
};
