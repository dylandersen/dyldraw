import { exportToSvg } from "@excalidraw/excalidraw";
import { useEffect, useState } from "react";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { buildTemplate } from "../../features/templates";

import type { Template } from "../../features/templates";

const cache = new Map<string, string>();

export const TemplatePreview = ({
  template,
  isSmall = false,
}: {
  template: Template;
  /** simplified, so that its words can still be read */
  isSmall?: boolean;
}) => {
  const key = isSmall ? `${template.id}-small` : template.id;
  const [svg, setSvg] = useState(cache.get(key));

  useEffect(() => {
    if (cache.has(key)) {
      return;
    }
    let isCurrent = true;
    void exportToSvg({
      elements: buildTemplate(
        template,
        isSmall,
      ) as NonDeletedExcalidrawElement[],
      appState: { exportBackground: false },
      files: null,
      exportPadding: isSmall ? 10 : 24,
      skipInliningFonts: true,
    }).then((node) => {
      node.removeAttribute("width");
      node.removeAttribute("height");
      cache.set(key, node.outerHTML);
      if (isCurrent) {
        setSvg(node.outerHTML);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [template, key, isSmall]);

  return (
    <div
      className="board-card__preview board-card__preview--svg"
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
};
