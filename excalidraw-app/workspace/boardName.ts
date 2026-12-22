import type {
  ExcalidrawElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";

const MAX_LENGTH = 48;

/**
 * Names a board after its headline: the biggest text, or the topmost one of
 * equally big texts. Free-standing text beats labels inside shapes.
 */
export const getAutomaticName = (
  elements: readonly ExcalidrawElement[],
): string | null => {
  let best: ExcalidrawTextElement | null = null;
  const rank = (element: ExcalidrawTextElement) =>
    element.fontSize * (element.containerId ? 0.6 : 1);

  for (const element of elements) {
    if (
      element.type !== "text" ||
      element.isDeleted ||
      !element.originalText?.trim()
    ) {
      continue;
    }
    if (
      !best ||
      rank(element) > rank(best) ||
      (rank(element) === rank(best) && element.y < best.y)
    ) {
      best = element;
    }
  }
  if (!best) {
    return null;
  }
  const line = best.originalText.trim().split("\n")[0].trim();
  return line.length > MAX_LENGTH
    ? `${line.slice(0, MAX_LENGTH - 1).trimEnd()}…`
    : line;
};
