/** has the focus because of a click, and not because of the keyboard */
let clicked: EventTarget | null = null;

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
  if (mode === "pointer") {
    clicked = document.activeElement;
  }
};

export const rememberFocusOrigin = ({ target }: FocusEvent) => {
  clicked =
    document.documentElement.dataset.input === "pointer" ? target : null;
};

/**
 * Whether Enter and Space are meant for the control that has the focus, and not
 * for the canvas. After a click on a button they're still for the canvas, where
 * they edit text and move the view. (`:focus-visible` can't tell: it's on as
 * soon as any key is pressed.)
 */
export const isWaitingToBePressed = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.matches("button, a[href], select, input, summary") &&
  (target !== clicked || !!target.closest('[role="dialog"]'));

/** the whole canvas flying past is what the setting is there for */
export const prefersReducedMotion = () =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
