import clsx from "clsx";
import { useState, useLayoutEffect, useRef } from "react";

import { THEME } from "@excalidraw/common";

import { useEditorInterface, useExcalidrawContainer } from "../components/App";
import { useUIAppState } from "../context/ui-appState";

export const useCreatePortalContainer = (opts?: {
  className?: string;
  parentSelector?: string;
}) => {
  const [div, setDiv] = useState<HTMLDivElement | null>(null);

  const editorInterface = useEditorInterface();
  const { theme } = useUIAppState();

  const { container: excalidrawContainer } = useExcalidrawContainer();

  const className = clsx("excalidraw", opts?.className, {
    "excalidraw--mobile": editorInterface.formFactor === "phone",
    "theme--dark": theme === THEME.DARK,
  });
  const classNameRef = useRef(className);
  classNameRef.current = className;

  useLayoutEffect(() => {
    if (div) {
      div.className = className;
    }
  }, [div, className]);

  useLayoutEffect(() => {
    const container = opts?.parentSelector
      ? excalidrawContainer?.querySelector(opts.parentSelector)
      : document.body;

    if (!container) {
      return;
    }

    const div = document.createElement("div");
    // from the start, or what's in it is styled twice, and everything with a
    // transition visibly changes from how it looks without our styles
    div.className = classNameRef.current;

    container.appendChild(div);

    setDiv(div);

    return () => {
      container.removeChild(div);
    };
  }, [excalidrawContainer, opts?.parentSelector]);

  return div;
};
