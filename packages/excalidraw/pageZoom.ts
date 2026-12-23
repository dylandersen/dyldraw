/** magnified by the browser, which is not the zoom of the canvas */
export const isPageZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

/**
 * Two fingers zoom the canvas, except while the page is magnified. Then they
 * move the page, or there'd be no way back out: the canvas is everywhere.
 */
export const notePageZoom = () => {
  document.documentElement.toggleAttribute("data-page-zoomed", isPageZoomed());
};

/** Whether a pinch is for the page: on a touchscreen, anywhere but the canvas. */
export const isPagePinch = ({ target }: Event) =>
  isPageZoomed() ||
  (navigator.maxTouchPoints > 1 &&
    !(
      target instanceof HTMLCanvasElement ||
      target instanceof HTMLTextAreaElement
    ));
