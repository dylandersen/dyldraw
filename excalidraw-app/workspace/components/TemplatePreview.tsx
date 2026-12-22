import { exportToSvg } from "@excalidraw/excalidraw";
import { useEffect, useState } from "react";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { buildTemplate } from "../../features/templates";

import type { Template } from "../../features/templates";

const cache = new Map<string, string>();

export const TemplatePreview = ({ template }: { template: Template }) => {
  const [svg, setSvg] = useState(cache.get(template.id));

  useEffect(() => {
    if (cache.has(template.id)) {
      return;
    }
    let isCurrent = true;
    void exportToSvg({
      elements: buildTemplate(template) as NonDeletedExcalidrawElement[],
      appState: { exportBackground: false },
      files: null,
      exportPadding: 24,
      skipInliningFonts: true,
    }).then((node) => {
      node.removeAttribute("width");
      node.removeAttribute("height");
      cache.set(template.id, node.outerHTML);
      if (isCurrent) {
        setSvg(node.outerHTML);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [template]);

  return (
    <div
      className="board-card__preview board-card__preview--svg"
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
};
