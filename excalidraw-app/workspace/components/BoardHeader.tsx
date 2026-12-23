import { getShortcutKey } from "@excalidraw/excalidraw/shortcut";
import { KEYS } from "@excalidraw/common";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

import { useAtomValue } from "../../app-jotai";
import { currentBoardAtom } from "../state";
import { selectName, showBoards } from "../ui";
import { workspace } from "../Workspace";

import { SyncStatus } from "./SyncStatus";
import { boardsIcon } from "./icons";

/** set by "Rename board" in the command palette */
export const renameEvents = new EventTarget();

const BoardName = ({ id, name }: { id: string; name: string }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isEditing = draft !== null;

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      selectName(inputRef.current);
    }
  }, [isEditing]);

  useEffect(() => {
    const start = () => setDraft(name);
    renameEvents.addEventListener("rename", start);
    return () => renameEvents.removeEventListener("rename", start);
  }, [name]);

  const finish = (save: boolean) => {
    if (save && draft !== null && draft.trim() !== name) {
      workspace.renameBoard(id, draft);
    }
    setDraft(null);
  };

  return isEditing ? (
    // as wide as the text in it, so nothing around it moves
    <span className="board-header__field" data-text={draft}>
      <input
        ref={inputRef}
        className="board-header__input"
        value={draft}
        aria-label="Board name"
        size={1}
        maxLength={120}
        autoComplete="off"
        enterKeyHint="done"
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === KEYS.ENTER) {
            finish(true);
          } else if (event.key === KEYS.ESCAPE) {
            finish(false);
          }
        }}
      />
    </span>
  ) : (
    <button
      type="button"
      className="board-header__name"
      onClick={() => setDraft(name)}
      title={`Rename “${name}”`}
      data-testid="board-name"
    >
      {name}
    </button>
  );
};

export const BoardHeader = ({ isMobile }: { isMobile?: boolean }) => {
  const board = useAtomValue(currentBoardAtom);
  if (!board) {
    return null;
  }
  return (
    <div className={clsx("board-header", { "board-header--mobile": isMobile })}>
      <button
        type="button"
        className="board-header__boards"
        onClick={() => showBoards()}
        title={`All boards (${getShortcutKey("CtrlOrCmd+O")})`}
        aria-label="All boards"
        data-testid="boards-button"
      >
        {boardsIcon}
      </button>
      <BoardName key={board.id} id={board.id} name={board.name} />
      <SyncStatus />
    </div>
  );
};
