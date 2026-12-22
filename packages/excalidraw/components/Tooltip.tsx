import React, { useEffect, useRef } from "react";

import "./Tooltip.scss";

export const getTooltipDiv = () => {
  const existingDiv = document.querySelector<HTMLDivElement>(
    ".excalidraw-tooltip",
  );
  if (existingDiv) {
    return existingDiv;
  }
  const div = document.createElement("div");
  document.body.appendChild(div);
  div.classList.add("excalidraw-tooltip");
  return div;
};

export const updateTooltipPosition = (
  tooltip: HTMLDivElement,
  item: {
    left: number;
    top: number;
    width: number;
    height: number;
  },
  position: "bottom" | "top" = "bottom",
) => {
  // unlike its bounding box, these don't change while it grows
  const tooltipRect = {
    width: tooltip.offsetWidth,
    height: tooltip.offsetHeight,
  };

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  const margin = 5;

  let left = item.left + item.width / 2 - tooltipRect.width / 2;
  if (left < 0) {
    left = margin;
  } else if (left + tooltipRect.width >= viewportWidth) {
    left = viewportWidth - tooltipRect.width - margin;
  }

  let top: number;

  if (position === "bottom") {
    top = item.top + item.height + margin;
    if (top + tooltipRect.height >= viewportHeight) {
      top = item.top - tooltipRect.height - margin;
    }
  } else {
    top = item.top - tooltipRect.height - margin;
    if (top < 0) {
      top = item.top + item.height + margin;
    }
  }

  Object.assign(tooltip.style, {
    top: `${top}px`,
    left: `${left}px`,
    transformOrigin: top > item.top ? "top" : "bottom",
  });
};

/** so that they don't flash up when the pointer just passes by */
const OPEN_DELAY = 400;
/** once one was open, the next ones open right away */
const WARM_DURATION = 300;
let lastVisibleAt = 0;

const hideTooltip = () => {
  const { classList } = getTooltipDiv();
  if (classList.contains("excalidraw-tooltip--visible")) {
    lastVisibleAt = Date.now();
    classList.remove("excalidraw-tooltip--visible");
  }
};

const updateTooltip = (
  item: HTMLDivElement,
  tooltip: HTMLDivElement,
  label: string,
  long: boolean,
) => {
  tooltip.classList.add("excalidraw-tooltip--visible");
  tooltip.style.minWidth = long ? "50ch" : "10ch";
  tooltip.style.maxWidth = long ? "50ch" : "15ch";

  tooltip.textContent = label;

  const itemRect = item.getBoundingClientRect();
  updateTooltipPosition(tooltip, itemRect);
};

type TooltipProps = {
  children: React.ReactNode;
  label: string;
  long?: boolean;
  style?: React.CSSProperties;
  disabled?: boolean;
};

export const Tooltip = ({
  children,
  label,
  long = false,
  style,
  disabled,
}: TooltipProps) => {
  const timerRef = useRef(0);

  const show = (item: HTMLDivElement) => {
    const tooltip = getTooltipDiv();
    const isWarm = Date.now() - lastVisibleAt < WARM_DURATION;
    tooltip.classList.toggle("excalidraw-tooltip--instant", isWarm);
    if (isWarm) {
      updateTooltip(item, tooltip, label, long);
    } else {
      timerRef.current = window.setTimeout(
        () => updateTooltip(item, tooltip, label, long),
        OPEN_DELAY,
      );
    }
  };

  const hide = () => {
    window.clearTimeout(timerRef.current);
    hideTooltip();
  };

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      hideTooltip();
    },
    [],
  );
  if (disabled) {
    return null;
  }
  return (
    <div
      className="excalidraw-tooltip-wrapper"
      onPointerEnter={(event) => show(event.currentTarget)}
      onPointerLeave={hide}
      onPointerDown={hide}
      style={style}
    >
      {children}
    </div>
  );
};
