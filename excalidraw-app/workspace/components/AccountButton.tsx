import DropdownMenu from "@excalidraw/excalidraw/components/dropdownMenu/DropdownMenu";
import { KEYS } from "@excalidraw/common";
import { useState } from "react";

import { useAtomValue } from "../../app-jotai";
import { getDeviceName, setDeviceName } from "../Presence";
import { getDeviceLabel } from "../clientIdentity";
import { accountAtom, syncStatusAtom } from "../state";
import { showBoards, showSignIn } from "../ui";
import { workspace } from "../Workspace";

import { boardsIcon, logoutIcon } from "./icons";

import type { Account } from "../state";

const Avatar = ({ account }: { account: Account }) => {
  const [failed, setFailed] = useState(false);
  return account.photoURL && !failed ? (
    <img
      src={account.photoURL}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <span>{account.name.slice(0, 1).toUpperCase()}</span>
  );
};

export const signOutSafely = async () => {
  const { pending, state } = workspace.getSyncStatus();
  if (
    pending &&
    state !== "synced" &&
    !window.confirm(
      "Some changes haven't synced yet. They'll stay on this device and sync the next time you sign in. Sign out anyway?",
    )
  ) {
    return;
  }
  await workspace.signOut();
};

export const AccountButton = () => {
  const [open, setOpen] = useState(false);
  const account = useAtomValue(accountAtom);
  const { state } = useAtomValue(syncStatusAtom);
  const [deviceName, setName] = useState(getDeviceName);

  if (account === undefined) {
    return <span className="account-button account-button--loading" />;
  }
  if (!account) {
    return (
      <button
        type="button"
        className="dd-button dd-button--primary"
        onClick={showSignIn}
      >
        Sign in
      </button>
    );
  }
  return (
    <DropdownMenu open={open}>
      <DropdownMenu.Trigger
        onToggle={() => setOpen(!open)}
        className="account-button"
        title={account.name}
        aria-label="Account"
        aria-haspopup="dialog"
        data-state-sync={state}
      >
        <Avatar account={account} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        onClickOutside={() => setOpen(false)}
        onSelect={() => setOpen(false)}
        align="end"
        className="account-menu"
        role="dialog"
      >
        <div className="account-menu__who">
          <strong>{account.name}</strong>
          {account.email && <span>{account.email}</span>}
        </div>
        <label className="account-menu__device">
          Name of this device
          <input
            className="dd-input"
            value={deviceName}
            maxLength={40}
            autoComplete="off"
            enterKeyHint="done"
            placeholder={getDeviceLabel()}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              setDeviceName(deviceName);
              setName(getDeviceName());
              workspace.announceDevice();
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === KEYS.ENTER) {
                event.currentTarget.blur();
              }
            }}
          />
        </label>
        <DropdownMenu.Separator />
        <div role="menu" aria-label="Account" className="app-menu__items">
          <DropdownMenu.Item icon={boardsIcon} onSelect={() => showBoards()}>
            All boards
          </DropdownMenu.Item>
          <DropdownMenu.Item
            icon={logoutIcon}
            onSelect={() => void signOutSafely()}
          >
            Sign out
          </DropdownMenu.Item>
        </div>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
