import { loginIcon } from "@excalidraw/excalidraw/components/icons";
import { useEditorInterface } from "@excalidraw/excalidraw/components/App";
import { WelcomeScreen } from "@excalidraw/excalidraw/index";
import { getShortcutKey } from "@excalidraw/excalidraw/shortcut";
import React, { Suspense, lazy } from "react";

import { useAtomValue } from "../app-jotai";
import { boardsIcon, templateIcon } from "../workspace/components/icons";
import { accountAtom } from "../workspace/state";
import { showBoards, showSignIn } from "../workspace/ui";

import { DyldrawLogoIcon } from "./DyldrawLogo";

const Starters = lazy(() => import("../workspace/components/Starters"));

export const AppWelcomeScreen = React.memo(() => {
  const account = useAtomValue(accountAtom);
  const isPhone = useEditorInterface().formFactor === "phone";

  return (
    <WelcomeScreen>
      <WelcomeScreen.Hints.ToolbarHint />
      <WelcomeScreen.Center>
        <DyldrawLogoIcon size={isPhone ? 96 : 132} />
        <h1 className="welcome-screen-title">What are we drawing?</h1>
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
          {account === null && (
            <WelcomeScreen.Center.MenuItem
              icon={loginIcon}
              onSelect={showSignIn}
            >
              Sign in
            </WelcomeScreen.Center.MenuItem>
          )}
        </WelcomeScreen.Center.Menu>
      </WelcomeScreen.Center>
    </WelcomeScreen>
  );
});
