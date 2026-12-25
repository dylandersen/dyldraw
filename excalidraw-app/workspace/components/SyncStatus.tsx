import { Island } from "@excalidraw/excalidraw/components/Island";
import clsx from "clsx";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";

import { useAtomValue } from "../../app-jotai";
import { IS_DESKTOP } from "../../desktop/isDesktop";
import {
  accountAtom,
  devicesAtom,
  storageErrorAtom,
  syncStatusAtom,
} from "../state";
import { CLOUD_PATIENCE, formatAgo, showSignIn } from "../ui";

import {
  alertIcon,
  cloudCheckIcon,
  cloudOffIcon,
  cloudUpIcon,
  deviceIcon,
  phoneIcon,
} from "./icons";

import type { SyncState, SyncStatus as Status } from "../types";

/** Uploads take a moment; only mention them if they take longer than that. */
const PATIENCE = 4000;

const useCalmState = (state: SyncState): SyncState => {
  const [calm, setCalm] = useState(state);
  const isBusy = state === "syncing" || state === "connecting";
  useEffect(() => {
    if (!isBusy) {
      setCalm(state);
      return;
    }
    const timer = setTimeout(() => setCalm(state), PATIENCE);
    return () => clearTimeout(timer);
  }, [state, isBusy]);
  return calm;
};

/** Whether it goes on for so long that something must be wrong. */
const useIsStuck = (isWaiting: boolean) => {
  const [isStuck, setIsStuck] = useState(false);
  useEffect(() => {
    if (!isWaiting) {
      return;
    }
    const timer = setTimeout(() => setIsStuck(true), CLOUD_PATIENCE);
    return () => {
      clearTimeout(timer);
      setIsStuck(false);
    };
  }, [isWaiting]);
  return isStuck;
};

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

const describe = (
  state: SyncState | "blocked",
  { pending, lastSyncedAt }: Status,
) => {
  switch (state) {
    case "blocked":
      return {
        icon: alertIcon,
        label: "Not saving",
        text: IS_DESKTOP
          ? "Dyldraw couldn't write to this Mac's disk, so your latest changes may be lost when you quit. Make some room on it, then open Dyldraw again."
          : "This browser doesn't let Dyldraw store anything, so changes are lost when you close the tab. Allow site data for this page, or leave private browsing.",
      };
    case "local":
      return {
        icon: deviceIcon,
        label: "On this device",
        text: `Everything you draw is saved ${
          IS_DESKTOP ? "on this Mac" : "in this browser"
        }. Sign in to see it on your other devices, live.`,
      };
    case "offline":
      return {
        icon: cloudOffIcon,
        label: "Offline",
        text: pending
          ? `Keep drawing. ${plural(
              pending,
              "change",
            )} will sync when you're back online.`
          : "Keep drawing. Changes will sync when you're back online.",
      };
    case "error":
      return {
        icon: alertIcon,
        label: "Trying again",
        text: "The cloud didn't answer. Your changes are safe on this device, and Dyldraw keeps trying until they're synced.",
      };
    case "connecting":
      return {
        icon: cloudUpIcon,
        label: "Connecting",
        text: "Looking for changes from your other devices.",
      };
    case "syncing":
      return {
        icon: cloudUpIcon,
        label: "Syncing",
        text: `Sending ${
          pending ? plural(pending, "change") : "your changes"
        }.`,
      };
    case "synced":
      return {
        icon: cloudCheckIcon,
        label: "Synced",
        text: lastSyncedAt
          ? `Everything is saved. Last change synced ${formatAgo(
              lastSyncedAt,
            )}.`
          : "Everything is saved, on all your devices.",
      };
  }
};

/** Worth interrupting someone for, unlike every upload. */
const TROUBLE: { [state in SyncState | "blocked"]?: string } = {
  blocked: IS_DESKTOP
    ? "Dyldraw couldn't write to this Mac's disk."
    : "This browser doesn't let Dyldraw save anything.",
  offline: "You're offline. Keep drawing, changes will sync later.",
  error: "The cloud didn't answer. Dyldraw keeps trying.",
};

/** What a screen reader says when something goes wrong, and when it's over. */
const useSpokenStatus = (state: SyncState | "blocked") => {
  const [spoken, setSpoken] = useState("");
  const hadTroubleRef = useRef(false);
  useEffect(() => {
    const trouble = TROUBLE[state];
    if (trouble) {
      hadTroubleRef.current = true;
      setSpoken(trouble);
    } else if (state === "synced" && hadTroubleRef.current) {
      hadTroubleRef.current = false;
      setSpoken("Synced again. Everything is saved.");
    }
  }, [state]);
  return spoken;
};

export const SyncStatus = () => {
  const [open, setOpen] = useState(false);
  const isLeavingWithKeyboardRef = useRef(false);
  const status = useAtomValue(syncStatusAtom);
  const account = useAtomValue(accountAtom);
  const devices = useAtomValue(devicesAtom);
  const isBlocked = useAtomValue(storageErrorAtom);
  const calm = useCalmState(status.state);
  const isStuck = useIsStuck(status.state === "connecting");
  // an account that's still being looked up isn't "signed out"
  const state = isBlocked
    ? "blocked"
    : isStuck
    ? "error"
    : calm === "local" && account !== null
    ? "connecting"
    : calm;
  const { icon, label, text } = describe(state, status);
  const spoken = useSpokenStatus(state);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <span role="status" className="sync-status__spoken">
        {spoken}
      </span>
      <Popover.Trigger
        type="button"
        className={clsx("sync-status", `sync-status--${state}`)}
        title={label}
        aria-label={`Sync status: ${label}`}
        data-testid="sync-status"
        data-state={state}
      >
        <span className="sync-status__icon">{icon}</span>
        <span className="sync-status__label">{label}</span>
      </Popover.Trigger>
      <Popover.Content
        align="start"
        sideOffset={8}
        collisionPadding={8}
        className="dropdown-menu sync-panel"
        aria-label="Sync status"
        onEscapeKeyDown={(event) => {
          // the canvas would clear the selection
          event.stopPropagation();
          isLeavingWithKeyboardRef.current = true;
        }}
        onCloseAutoFocus={(event) => {
          // Escape leads back to the button. A click goes where it goes.
          if (!isLeavingWithKeyboardRef.current) {
            event.preventDefault();
          }
          isLeavingWithKeyboardRef.current = false;
        }}
      >
        <Island
          className="dropdown-menu-container sync-panel__content"
          padding={2}
        >
          <p>{text}</p>
          {state === "local" && (
            <button
              type="button"
              className="dd-button dd-button--primary"
              onClick={() => {
                setOpen(false);
                showSignIn();
              }}
            >
              Sign in
            </button>
          )}
          {state === "error" && status.error && (
            <p className="sync-panel__detail">{status.error}</p>
          )}
          {devices.length > 1 && (
            <>
              <h2>Open right now on</h2>
              <ul className="sync-panel__devices">
                {devices.map((device) => (
                  <li key={device.id} className={clsx({ idle: device.idle })}>
                    {/iPhone|iPad|Android/.test(device.device)
                      ? phoneIcon
                      : deviceIcon}
                    <span>{device.name}</span>
                    <small>
                      {device.isThis
                        ? "this one"
                        : device.idle
                        ? "idle"
                        : "active"}
                    </small>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Island>
      </Popover.Content>
    </Popover.Root>
  );
};
