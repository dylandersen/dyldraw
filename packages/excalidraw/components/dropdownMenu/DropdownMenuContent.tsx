import clsx from "clsx";
import React, { useCallback, useEffect, useRef } from "react";

import {
  CLASSES,
  EVENT,
  KEYS,
  queryFocusableElements,
} from "@excalidraw/common";

import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";

import { useOutsideClick } from "../../hooks/useOutsideClick";
import { useStable } from "../../hooks/useStable";
import { useEditorInterface } from "../App";
import { Island } from "../Island";
import Stack from "../Stack";

import { DropdownMenuContentPropsContext } from "./common";

const MENU_ITEM = '[role^="menuitem"]';

/**
 * Arrow keys walk through the items. Whatever else is in the menu (say, a
 * select) is reached with Tab, which then leads back to the items.
 */
const moveFocusWithTab = (menu: HTMLElement, isBackwards: boolean) => {
  const firstItem = menu.querySelector<HTMLElement>(
    `${MENU_ITEM}:not([data-disabled])`,
  );
  const controls = queryFocusableElements(menu).filter(
    (element) =>
      !element.matches(MENU_ITEM) &&
      // a group of radios is one stop
      !(
        element instanceof HTMLInputElement &&
        element.type === "radio" &&
        !element.checked
      ),
  );
  const stops = firstItem ? [firstItem, ...controls] : controls;
  if (!controls.length) {
    return;
  }
  const index = Math.max(
    0,
    stops.indexOf(document.activeElement as HTMLElement),
  );
  stops[(index + (isBackwards ? -1 : 1) + stops.length) % stops.length].focus();
};

const MenuContent = ({
  children,
  onClickOutside,
  className = "",
  onSelect,
  open = true,
  align = "end",
  style,
  role,
}: {
  children?: React.ReactNode;
  onClickOutside?: () => void;
  className?: string;
  /**
   * Called when any menu item is selected (clicked on).
   */
  onSelect?: (event: Event) => void;
  open?: boolean;
  style?: React.CSSProperties;
  align?: "start" | "center" | "end";
  role?: "menu" | "dialog";
}) => {
  const editorInterface = useEditorInterface();
  const menuRef = useRef<HTMLDivElement>(null);

  const isLeavingWithKeyboardRef = useRef(false);

  const callbacksRef = useStable({ onClickOutside });

  useOutsideClick(
    menuRef,
    useCallback(
      (event) => {
        // prevents closing if clicking on the trigger button
        if (
          !menuRef.current
            ?.closest(`.${CLASSES.DROPDOWN_MENU_EVENT_WRAPPER}`)
            ?.contains(event.target)
        ) {
          callbacksRef.onClickOutside?.();
        }
      },
      [callbacksRef],
    ),
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === KEYS.ESCAPE) {
        event.stopImmediatePropagation();
        isLeavingWithKeyboardRef.current = true;
        callbacksRef.onClickOutside?.();
      }
    };

    const option = {
      // so that we can stop propagation of the event before it reaches
      // event handlers that were bound before this one
      capture: true,
    };

    document.addEventListener(EVENT.KEYDOWN, onKeyDown, option);
    return () => {
      document.removeEventListener(EVENT.KEYDOWN, onKeyDown, option);
    };
  }, [callbacksRef, open]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const menu = menuRef.current;
    if (!menu || target.closest("[data-radix-menu-content]") !== menu) {
      // it's in a submenu, or in a popup opened from here
      return;
    }
    if (event.key === KEYS.TAB) {
      event.preventDefault();
      event.stopPropagation();
      moveFocusWithTab(menu, event.shiftKey);
    } else if (target !== menu && !target.closest(MENU_ITEM)) {
      // keys belong to the control, and not to the menu, which would jump to
      // the item that starts with the letter
      event.stopPropagation();
    }
  };

  const classNames = clsx(`dropdown-menu ${className}`, {
    "dropdown-menu--mobile": editorInterface.formFactor === "phone",
  }).trim();

  return (
    <DropdownMenuContentPropsContext.Provider value={{ onSelect }}>
      <DropdownMenuPrimitive.Content
        ref={menuRef}
        className={classNames}
        style={style}
        data-testid="dropdown-menu"
        align={align}
        sideOffset={8}
        collisionPadding={8}
        onCloseAutoFocus={(event: Event) => {
          // Escape leads back to the button. A click goes where it goes.
          if (!isLeavingWithKeyboardRef.current) {
            event.preventDefault();
          }
          isLeavingWithKeyboardRef.current = false;
        }}
        {...(role && {
          role,
          // only means something to a menu
          "aria-orientation": role === "menu" ? "vertical" : undefined,
        })}
      >
        <div style={{ display: "contents" }} onKeyDown={onKeyDown}>
          {/* the zIndex ensures this menu has higher stacking order,
    see https://github.com/excalidraw/excalidraw/pull/1445 */}
          {editorInterface.formFactor === "phone" ? (
            <Stack.Col className="dropdown-menu-container">
              {children}
            </Stack.Col>
          ) : (
            <Island className="dropdown-menu-container" padding={2}>
              {children}
            </Island>
          )}
        </div>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuContentPropsContext.Provider>
  );
};
MenuContent.displayName = "DropdownMenuContent";

export default MenuContent;
