import { useEditorInterface } from "@excalidraw/excalidraw/components/App";
import { WelcomeScreen } from "@excalidraw/excalidraw/index";
import { getShortcutKey } from "@excalidraw/excalidraw/shortcut";
import React, { Suspense, lazy } from "react";

import { useAtomValue } from "../app-jotai";
import { boardsIcon, templateIcon } from "../workspace/components/icons";
import { accountAtom, boardsAtom } from "../workspace/state";
import { showBoards, showSignIn } from "../workspace/ui";

import { DyldrawLogoIcon } from "./DyldrawLogo";

const Starters = lazy(() => import("../workspace/components/Starters"));
const TwoDevices = lazy(() => import("../workspace/components/TwoDevices"));

export const AppWelcomeScreen = React.memo(() => {
  const account = useAtomValue(accountAtom);
  const isFirstBoard = useAtomValue(boardsAtom).length < 2;
  const isPhone = useEditorInterface().formFactor === "phone";
  // whoever knows the app gets the short version
  const isNew = account === null && isFirstBoard;

  return (
    <WelcomeScreen>
      <WelcomeScreen.Hints.ToolbarHint />
      <WelcomeScreen.Center>
        {isNew ? (
          <Suspense fallback={<div className="two-devices" />}>
            <TwoDevices />
          </Suspense>
        ) : (
          <DyldrawLogoIcon size={isPhone ? 96 : 132} />
        )}
        <h1 className="welcome-screen-title">What are we drawing?</h1>
        {isNew && (
          <p className="welcome-screen-intro">
            <button type="button" onClick={showSignIn}>
              Sign in
            </button>{" "}
            and every stroke shows up on your other devices while you draw it.
          </p>
        )}
        <Suspense fallback={<div className="starters" />}>
          <Starters />
        </Suspense>
        <WelcomeScreen.Center.Menu>
          <WelcomeScreen.Center.MenuItem
            icon={templateIcon}
            onSelect={() => showBoards("templates")}
          >
            All templates
          </WelcomeScreen.Center.MenuItem>
          <WelcomeScreen.Center.MenuItem
            icon={boardsIcon}
            shortcut={getShortcutKey("CtrlOrCmd+O")}
            onSelect={() => showBoards()}
          >
            Your boards
          </WelcomeScreen.Center.MenuItem>
        </WelcomeScreen.Center.Menu>
      </WelcomeScreen.Center>
    </WelcomeScreen>
  );
});
