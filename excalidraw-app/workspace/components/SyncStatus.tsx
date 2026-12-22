import DropdownMenu from "@excalidraw/excalidraw/components/dropdownMenu/DropdownMenu";
import clsx from "clsx";
import { useEffect, useState } from "react";

import { useAtomValue } from "../../app-jotai";
import {
  accountAtom,
  devicesAtom,
  storageErrorAtom,
  syncStatusAtom,
} from "../state";
import { formatAgo, showSignIn } from "../ui";

import {
  alertIcon,
  cloudCheckIcon,
  cloudOffIcon,
  cloudUpIcon,
  deviceIcon,
  phoneIcon,
} from "./icons";

import type { SyncState, SyncStatus as Status } from "../types";

/** Uploads take a blink; only mention them if they take longer than that. */
const PATIENCE = 900;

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
        text: "This browser doesn't let Dyldraw store anything, so changes are lost when you close the tab. Allow site data for this page, or leave private browsing.",
      };
    case "local":
      return {
        icon: deviceIcon,
        label: "On this device",
        text: "Everything you draw is saved in this browser. Sign in to see it on your other devices, live.",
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

export const SyncStatus = () => {
  const [open, setOpen] = useState(false);
  const status = useAtomValue(syncStatusAtom);
  const account = useAtomValue(accountAtom);
  const devices = useAtomValue(devicesAtom);
  const isBlocked = useAtomValue(storageErrorAtom);
  const calm = useCalmState(status.state);
  // an account that's still being looked up isn't "signed out"
  const state = isBlocked
    ? "blocked"
    : calm === "local" && account !== null
    ? "connecting"
    : calm;
  const { icon, label, text } = describe(state, status);

  return (
    <DropdownMenu open={open}>
      <DropdownMenu.Trigger
        onToggle={() => setOpen(!open)}
        className={clsx("sync-status", `sync-status--${state}`)}
        title={label}
        aria-label={`Sync status: ${label}`}
        data-testid="sync-status"
        data-state={state}
      >
        <span className="sync-status__icon">{icon}</span>
        <span className="sync-status__label">{label}</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        onClickOutside={() => setOpen(false)}
        align="start"
        className="sync-panel"
      >
        <div className="sync-panel__content">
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
              <h4>Open right now on</h4>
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
        </div>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
