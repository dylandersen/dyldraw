import clsx from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";

import { CloseIcon } from "./icons";
import { ToolButton } from "./ToolButton";

import "./Toast.scss";

import type { CSSProperties } from "react";

const DEFAULT_TOAST_TIMEOUT = 5000;
/** see Toast.scss */
const CLOSING_DURATION = 150;

export const Toast = ({
  message,
  onClose,
  closable = false,
  // To prevent autoclose, pass duration as Infinity
  duration = DEFAULT_TOAST_TIMEOUT,
  style,
}: {
  message: string;
  onClose: () => void;
  closable?: boolean;
  duration?: number;
  style?: CSSProperties;
}) => {
  const timerRef = useRef<number>(0);
  const [isClosing, setIsClosing] = useState(false);

  const close = useCallback(() => {
    clearTimeout(timerRef.current);
    setIsClosing(true);
    timerRef.current = window.setTimeout(onClose, CLOSING_DURATION);
  }, [onClose]);

  const shouldAutoClose = duration !== Infinity;
  const scheduleTimeout = useCallback(() => {
    if (!shouldAutoClose) {
      return;
    }
    clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(close, duration);
  }, [close, duration, shouldAutoClose]);

  useEffect(() => {
    // there's a new message, so it has to stay
    setIsClosing(false);
    scheduleTimeout();

    // nobody can read it while the tab is in the background
    const onVisibilityChange = () => {
      if (document.hidden) {
        clearTimeout(timerRef.current);
        setIsClosing(false);
      } else {
        scheduleTimeout();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearTimeout(timerRef.current);
    };
  }, [scheduleTimeout, message]);

  const onMouseEnter = shouldAutoClose
    ? () => {
        clearTimeout(timerRef.current);
        setIsClosing(false);
      }
    : undefined;
  const onMouseLeave = shouldAutoClose ? scheduleTimeout : undefined;
  return (
    <div
      className={clsx("Toast", { "Toast--closing": isClosing })}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={style}
    >
      <p className="Toast__message">{message}</p>
      {closable && (
        <ToolButton
          icon={CloseIcon}
          aria-label="close"
          type="icon"
          onClick={close}
          className="close"
        />
      )}
    </div>
  );
};
