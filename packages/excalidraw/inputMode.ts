/**
 * Notes on the root element whether the last thing used was the keyboard, so
 * that styles can leave out the motion for what's opened with a shortcut.
 */
export const setInputMode = (event: KeyboardEvent | PointerEvent) => {
  const mode = event.type === "keydown" ? "keyboard" : "pointer";
  const { dataset } = document.documentElement;
  if (dataset.input !== mode) {
    dataset.input = mode;
  }
};

/** the whole canvas flying past is what the setting is there for */
export const prefersReducedMotion = () =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
