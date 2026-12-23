import { useEffect, useRef } from "react";

/**
 * Notes on the element how much room it has, for the styles to go by. The size
 * of the window doesn't tell: a docked sidebar takes some of it, and with
 * larger text less fits.
 */
export const useRoom = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { fontSize } = getComputedStyle(document.documentElement);
      const width = contentRect.width / (parseFloat(fontSize) || 16);
      node.dataset.room =
        width < 60 ? "little" : width < 74 ? "some" : "plenty";
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return ref;
};
