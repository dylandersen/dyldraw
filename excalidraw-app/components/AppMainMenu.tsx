import {
  PlusIcon,
  downloadIcon,
  eyeIcon,
  loginIcon,
  presentationIcon,
} from "@excalidraw/excalidraw/components/icons";
import DropdownMenuItemCheckbox from "@excalidraw/excalidraw/components/dropdownMenu/DropdownMenuItemCheckbox";
import { MainMenu } from "@excalidraw/excalidraw/index";
import { getCanvasPattern } from "@excalidraw/excalidraw/scene/canvasPattern";
import { getShortcutKey } from "@excalidraw/excalidraw/shortcut";
import { isDevEnv } from "@excalidraw/common";
import React, { useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Theme } from "@excalidraw/element/types";

import { useAtom, useAtomValue } from "../app-jotai";
import { LanguageList } from "../app-language/LanguageList";
import { minimapAtom } from "../features/Minimap";
import { PATTERNS, openSidebarTab } from "../features/commands";
import { downloadBoard } from "../features/files";
import { startPresentation } from "../features/slides";
import { signOutSafely } from "../workspace/components/AccountButton";
import {
  boardsIcon,
  historyIcon,
  logoutIcon,
  templateIcon,
} from "../workspace/components/icons";
import { accountAtom } from "../workspace/state";
import { showBoards, showSignIn } from "../workspace/ui";
import { workspace } from "../workspace/Workspace";

import { saveDebugState } from "./DebugCanvas";

const PatternPicker = () => {
  const [selected, setSelected] = useState(getCanvasPattern);
  return (
    <div className="pattern-picker" role="radiogroup" aria-label="Paper">
      {PATTERNS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={selected === value}
          title={label}
          className={`pattern-picker__option pattern-picker__option--${value}`}
          onClick={() => {
            workspace.setPattern(value);
            setSelected(value);
          }}
        >
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
};

export const AppMainMenu: React.FC<{
  excalidrawAPI: ExcalidrawImperativeAPI | null;
  onCollabDialogOpen: () => any;
  isCollaborating: boolean;
  isCollabEnabled: boolean;
  theme: Theme | "system";
  setTheme: (theme: Theme | "system") => void;
  refresh: () => void;
}> = React.memo(({ excalidrawAPI, ...props }) => {
  const account = useAtomValue(accountAtom);
  const [isMapOpen, setIsMapOpen] = useAtom(minimapAtom);

  return (
    <MainMenu role="dialog">
      <div role="menu" aria-label="Menu" className="app-menu__items">
        <MainMenu.Item
          icon={boardsIcon}
          shortcut={getShortcutKey("CtrlOrCmd+O")}
          onSelect={() => showBoards()}
        >
          All boards
        </MainMenu.Item>
        <MainMenu.Item
          icon={PlusIcon}
          shortcut={getShortcutKey("Alt+N")}
          onSelect={() => void workspace.createBoard()}
        >
          New board
        </MainMenu.Item>
        <MainMenu.Item
          icon={templateIcon}
          onSelect={() => showBoards("templates")}
        >
          New from a template
        </MainMenu.Item>
        <MainMenu.Separator />
        {props.isCollabEnabled && (
          <MainMenu.DefaultItems.LiveCollaborationTrigger
            isCollaborating={props.isCollaborating}
            onSelect={() => props.onCollabDialogOpen()}
          />
        )}
        <MainMenu.Item
          icon={presentationIcon}
          shortcut={getShortcutKey("Alt+P")}
          onSelect={() => excalidrawAPI && startPresentation(excalidrawAPI)}
        >
          Present
        </MainMenu.Item>
        <MainMenu.Item
          icon={historyIcon}
          onSelect={() =>
            excalidrawAPI && openSidebarTab(excalidrawAPI, "history")
          }
        >
          Version history
        </MainMenu.Item>
        <MainMenu.DefaultItems.SaveAsImage />
        <MainMenu.Item
          icon={downloadIcon}
          onSelect={() => workspace.current && downloadBoard(workspace.current)}
        >
          Download a copy
        </MainMenu.Item>
        <MainMenu.Separator />
        <MainMenu.DefaultItems.CommandPalette className="highlighted" />
        <MainMenu.DefaultItems.SearchMenu />
        <MainMenu.DefaultItems.Preferences
          additionalItems={
            <DropdownMenuItemCheckbox
              checked={isMapOpen}
              shortcut={getShortcutKey("Alt+M")}
              onSelect={(event) => {
                setIsMapOpen(!isMapOpen);
                event.preventDefault();
              }}
            >
              Map
            </DropdownMenuItemCheckbox>
          }
        />
        <MainMenu.DefaultItems.Help />
        <MainMenu.DefaultItems.ClearCanvas />
        {isDevEnv() && (
          <MainMenu.Item
            icon={eyeIcon}
            onSelect={() => {
              if (window.visualDebug) {
                delete window.visualDebug;
                saveDebugState({ enabled: false });
              } else {
                window.visualDebug = { data: [] };
                saveDebugState({ enabled: true });
              }
              props?.refresh();
            }}
          >
            Visual Debug
          </MainMenu.Item>
        )}
        <MainMenu.Separator />
        {account ? (
          <MainMenu.Item
            icon={logoutIcon}
            onSelect={() => void signOutSafely()}
          >
            Sign out
          </MainMenu.Item>
        ) : (
          <MainMenu.Item icon={loginIcon} onSelect={showSignIn}>
            Sign in to sync
          </MainMenu.Item>
        )}
      </div>
      <MainMenu.Separator />
      <div role="group" aria-label="Settings" className="app-menu__settings">
        <MainMenu.DefaultItems.ToggleTheme
          allowSystemTheme
          theme={props.theme}
          onSelect={props.setTheme}
        />
        <MainMenu.ItemCustom>
          <LanguageList style={{ width: "100%" }} />
        </MainMenu.ItemCustom>
        <MainMenu.DefaultItems.ChangeCanvasBackground />
        <PatternPicker />
      </div>
    </MainMenu>
  );
});
