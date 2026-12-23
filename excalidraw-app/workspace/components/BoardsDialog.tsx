import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import DropdownMenu from "@excalidraw/excalidraw/components/dropdownMenu/DropdownMenu";
import {
  DuplicateIcon,
  PlusIcon,
  TrashIcon,
  downloadIcon,
  searchIcon,
} from "@excalidraw/excalidraw/components/icons";
import { DEFAULT_CANVAS_BACKGROUND } from "@excalidraw/excalidraw/scene/canvasPattern";
import { KEYS } from "@excalidraw/common";
import clsx from "clsx";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAtom, useAtomValue } from "../../app-jotai";
import { MascotPose } from "../../components/DyldrawLogo";
import { downloadBoard } from "../../features/files";
import { TEMPLATES, buildTemplate } from "../../features/templates";
import { localStore } from "../localStore";
import { requestPreview } from "../previews";
import {
  accountAtom,
  activeBoardsAtom,
  boardListAtom,
  currentBoardIdAtom,
  previewsAtom,
  syncStatusAtom,
  trashedBoardsAtom,
} from "../state";
import { boardsDialogAtom, formatAgo, selectName } from "../ui";
import { workspace } from "../Workspace";

import { dotsIcon, pencilIcon, pinIcon, restoreIcon } from "./icons";
import { TemplatePreview } from "./TemplatePreview";

import type { Template } from "../../features/templates";
import type { LocalBoard } from "../types";
import type { BoardsView } from "../ui";

type Sorting = "edited" | "name" | "created";
const SORTING_KEY = "dyldraw-boards-sorting";

const Preview = ({ board }: { board: LocalBoard }) => {
  const ref = useRef<HTMLDivElement>(null);
  const preview = useAtomValue(previewsAtom)[board.id];

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const load = () =>
      void requestPreview(board.id, workspace.getCloud(), board.updatedAt);
    if (typeof IntersectionObserver === "undefined") {
      return load();
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        load();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [board.id, board.updatedAt]);

  return (
    <div
      ref={ref}
      className="board-card__preview"
      style={{ background: board.background ?? DEFAULT_CANVAS_BACKGROUND }}
    >
      {preview ? (
        <img src={preview} alt="" draggable={false} />
      ) : (
        !board.count && <span className="board-card__empty">Empty</span>
      )}
    </div>
  );
};

const BoardCard = React.memo(
  ({
    board,
    isCurrent,
    onOpen,
    onTrash,
  }: {
    board: LocalBoard;
    isCurrent: boolean;
    onOpen: (id: string) => void;
    onTrash: (board: LocalBoard) => void;
  }) => {
    const [menuOpen, setMenuOpen] = useState(false);
    const [draft, setDraft] = useState<string | null>(null);
    const finish = (save: boolean) => {
      if (save && draft !== null && draft.trim() !== board.name) {
        workspace.renameBoard(board.id, draft);
      }
      setDraft(null);
    };

    return (
      <li
        className={clsx("board-card", {
          "board-card--current": isCurrent,
          "board-card--menu-open": menuOpen,
        })}
        data-testid="board-card"
      >
        <button
          type="button"
          className="board-card__open"
          onClick={() => onOpen(board.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            setMenuOpen(true);
          }}
          aria-label={`Open ${board.name}`}
          aria-current={isCurrent || undefined}
        >
          <Preview board={board} />
        </button>
        <div className="board-card__info">
          {draft === null ? (
            <strong
              title={board.name}
              onDoubleClick={() => setDraft(board.name)}
            >
              {board.name}
            </strong>
          ) : (
            <input
              className="dd-input"
              autoFocus
              value={draft}
              aria-label="Board name"
              maxLength={120}
              autoComplete="off"
              enterKeyHint="done"
              onFocus={(event) => selectName(event.target)}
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
          )}
          <small>
            {isCurrent ? "Open now" : `Edited ${formatAgo(board.updatedAt)}`}
          </small>
        </div>
        {board.pinned && (
          <span className="board-card__pin" title="Pinned">
            {pinIcon}
          </span>
        )}
        <div className="board-card__menu">
          <DropdownMenu open={menuOpen}>
            <DropdownMenu.Trigger
              onToggle={() => setMenuOpen(!menuOpen)}
              title="More"
              aria-label={`Options for ${board.name}`}
            >
              {dotsIcon}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content
              align="end"
              onClickOutside={() => setMenuOpen(false)}
              onSelect={() => setMenuOpen(false)}
            >
              <DropdownMenu.Item
                icon={pencilIcon}
                onSelect={() => setTimeout(() => setDraft(board.name))}
              >
                Rename
              </DropdownMenu.Item>
              <DropdownMenu.Item
                icon={pinIcon}
                onSelect={() => workspace.togglePinned(board.id)}
              >
                {board.pinned ? "Unpin" : "Pin to top"}
              </DropdownMenu.Item>
              <DropdownMenu.Item
                icon={DuplicateIcon}
                onSelect={() => void workspace.duplicateBoard(board.id)}
              >
                Duplicate
              </DropdownMenu.Item>
              <DropdownMenu.Item
                icon={downloadIcon}
                onSelect={() => void downloadBoard(board)}
              >
                Download
              </DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.Item
                icon={TrashIcon}
                onSelect={() => onTrash(board)}
              >
                Move to trash
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu>
        </div>
      </li>
    );
  },
);

/** Nothing fits what was searched for. */
const NoMatch = ({ text, onClear }: { text: string; onClear: () => void }) => (
  <div className="boards-dialog__empty">
    <MascotPose pose="search" />
    <p>{text}</p>
    <button type="button" className="dd-button" onClick={onClear}>
      Clear search
    </button>
  </div>
);

const TrashCard = ({ board }: { board: LocalBoard }) => (
  <li className="board-card board-card--trashed">
    <Preview board={board} />
    <div className="board-card__info">
      <strong title={board.name}>{board.name}</strong>
      <small>Deleted {formatAgo(board.trashedAt!)}</small>
    </div>
    <div className="board-card__actions">
      <button
        type="button"
        className="dd-button"
        onClick={() => workspace.restoreBoard(board.id)}
      >
        {restoreIcon} Restore
      </button>
      <button
        type="button"
        className="dd-button dd-button--danger"
        onClick={() => {
          if (
            window.confirm(
              `Delete “${board.name}” forever? This removes it from all your devices and can't be undone.`,
            )
          ) {
            void workspace.deleteBoardForever(board.id);
          }
        }}
      >
        Delete forever
      </button>
    </div>
  </li>
);

const TemplateCard = ({
  template,
  onUse,
}: {
  template: Template;
  onUse: (template: Template) => void;
}) => (
  <li className="board-card">
    <button
      type="button"
      className="board-card__open"
      onClick={() => onUse(template)}
      aria-label={`Start with ${template.name}`}
    >
      <TemplatePreview template={template} />
    </button>
    <div className="board-card__info">
      <strong>{template.name}</strong>
      <small>{template.description}</small>
    </div>
  </li>
);

const useTextIndex = () => {
  const [index, setIndex] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    localStore
      .getTexts()
      .then(setIndex)
      .catch(() => {});
  }, []);
  return index;
};

/** Says what happened, and stays until the next thing does. */
const TrashNotice = ({
  board,
  onDone,
}: {
  board: Pick<LocalBoard, "id" | "name"> | null;
  onDone: () => void;
}) => {
  const undoRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // the card that had the focus is gone
    undoRef.current?.focus({ preventScroll: true });
  }, [board]);
  return (
    // there from the start, or it isn't read out
    <div role="status" className="boards-dialog__notice">
      {board && (
        <p>
          <span>“{board.name}” is in the trash.</span>
          <button
            ref={undoRef}
            type="button"
            onClick={() => {
              workspace.restoreBoard(board.id);
              onDone();
            }}
          >
            Undo
          </button>
        </p>
      )}
    </div>
  );
};

const BoardsDialog = () => {
  const [view, setView] = useAtom(boardsDialogAtom);
  const boards = useAtomValue(activeBoardsAtom);
  const trashed = useAtomValue(trashedBoardsAtom);
  const currentId = useAtomValue(currentBoardIdAtom);
  const [query, setQuery] = useState("");
  const [sorting, setSorting] = useState<Sorting>(
    () => (localStorage.getItem(SORTING_KEY) as Sorting) || "edited",
  );
  const texts = useTextIndex();
  const [justTrashed, setJustTrashed] = useState<LocalBoard | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setQuery("");
    searchRef.current?.focus();
  };
  const isSignedIn = !!useAtomValue(accountAtom);
  const isOffline = useAtomValue(syncStatusAtom).state === "offline";
  const boardList = useAtomValue(boardListAtom);

  useEffect(() => workspace.updatePreviewNow(), []);

  const close = () => setView(null);
  const open = (id: string) => {
    close();
    void workspace.openBoard(id);
  };
  const trash = useCallback(async (board: LocalBoard) => {
    setJustTrashed((await workspace.trashBoard(board.id)) ? board : null);
  }, []);
  const show = (next: BoardsView) => {
    setView(next);
    setQuery("");
    setJustTrashed(null);
  };
  const create = (template?: Template) => {
    close();
    void workspace.createBoard(
      template
        ? { name: template.name, elements: buildTemplate(template) }
        : undefined,
    );
  };

  const needle = query.trim().toLowerCase();
  const found = useMemo(() => {
    const result = needle
      ? boards.filter(
          (board) =>
            board.name.toLowerCase().includes(needle) ||
            texts.get(board.id)?.includes(needle),
        )
      : boards.slice();
    if (sorting !== "edited") {
      result.sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          (sorting === "name"
            ? a.name.localeCompare(b.name)
            : b.createdAt - a.createdAt),
      );
    }
    return result;
  }, [boards, needle, texts, sorting]);

  const templates = needle
    ? TEMPLATES.filter((template) =>
        [template.name, template.description, ...template.keywords]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : TEMPLATES;

  const tabs: [BoardsView, string][] = [
    ["boards", "Boards"],
    ["templates", "Templates"],
    ["trash", trashed.length ? `Trash (${trashed.length})` : "Trash"],
  ];

  return (
    <Dialog
      size={1080}
      onCloseRequest={close}
      title={false}
      ariaLabel="All boards"
      className="boards-dialog"
      closeOnClickOutside
    >
      <div className="boards-dialog__header">
        <div
          ref={tabsRef}
          className="boards-dialog__tabs"
          role="tablist"
          aria-label="Boards, templates and trash"
          onKeyDown={(event) => {
            const step =
              event.key === KEYS.ARROW_RIGHT
                ? 1
                : event.key === KEYS.ARROW_LEFT
                ? -1
                : 0;
            if (!step) {
              return;
            }
            event.preventDefault();
            const index = tabs.findIndex(([id]) => id === view);
            const next = (index + step + tabs.length) % tabs.length;
            show(tabs[next][0]);
            tabsRef.current?.querySelectorAll("button")[next].focus();
          }}
        >
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`boards-tab-${id}`}
              aria-selected={view === id}
              aria-controls="boards-panel"
              tabIndex={view === id ? 0 : -1}
              onClick={() => show(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {view !== "trash" && (
          <label className="boards-dialog__search">
            {searchIcon}
            <input
              ref={searchRef}
              type="search"
              value={query}
              placeholder={
                view === "boards" ? "Search names and text" : "Search templates"
              }
              aria-label="Search"
              // it opens the first one
              enterKeyHint="go"
              autoCorrect="off"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === KEYS.ENTER) {
                  if (view === "boards" && found[0]) {
                    open(found[0].id);
                  } else if (view === "templates" && templates[0]) {
                    create(templates[0]);
                  }
                }
              }}
            />
          </label>
        )}
        {view === "boards" && (
          <select
            className="boards-dialog__sorting"
            value={sorting}
            aria-label="Sort by"
            onChange={(event) => {
              const next = event.target.value as Sorting;
              setSorting(next);
              localStorage.setItem(SORTING_KEY, next);
            }}
          >
            <option value="edited">Last edited</option>
            <option value="name">Name</option>
            <option value="created">Newest</option>
          </select>
        )}
        {view === "trash" && trashed.length > 0 && (
          <button
            type="button"
            className="dd-button dd-button--danger"
            onClick={() => {
              if (
                window.confirm(
                  `Delete ${
                    trashed.length === 1
                      ? "the board"
                      : `all ${trashed.length} boards`
                  } in the trash forever? This can't be undone.`,
                )
              ) {
                void workspace.emptyTrash();
              }
            }}
          >
            Empty trash
          </button>
        )}
      </div>

      <div
        role="tabpanel"
        id="boards-panel"
        aria-labelledby={`boards-tab-${view}`}
      >
        {view === "templates" ? (
          templates.length ? (
            <ul className="boards-dialog__grid">
              {templates.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  onUse={create}
                />
              ))}
            </ul>
          ) : (
            <NoMatch
              text={`No template matches “${query.trim()}”.`}
              onClear={clearSearch}
            />
          )
        ) : view === "trash" ? (
          trashed.length ? (
            <ul className="boards-dialog__grid">
              {trashed.map((board) => (
                <TrashCard key={board.id} board={board} />
              ))}
            </ul>
          ) : (
            <div className="boards-dialog__empty">
              <MascotPose pose="trash" />
              <p>
                The trash is empty. Boards you delete wait here, in case you
                change your mind.
              </p>
            </div>
          )
        ) : (
          <>
            <p role="status" className="boards-dialog__missing">
              {isSignedIn &&
                boardList !== "known" &&
                (isOffline
                  ? "You're offline. Boards from your other devices show up when you're back."
                  : boardList === "unreachable" &&
                    "Boards from your other devices couldn't load yet. Dyldraw keeps trying.")}
            </p>
            <ul className="boards-dialog__grid">
              {!needle && (
                <li className="board-card board-card--new">
                  <button
                    type="button"
                    className="board-card__open"
                    onClick={() => create()}
                    aria-label="New board"
                    data-testid="new-board"
                  >
                    <span className="board-card__preview">{PlusIcon}</span>
                  </button>
                  <div className="board-card__info">
                    <strong>New board</strong>
                    <small>Start with a blank canvas</small>
                  </div>
                </li>
              )}
              {found.map((board) => (
                <BoardCard
                  key={board.id}
                  board={board}
                  isCurrent={board.id === currentId}
                  onOpen={open}
                  onTrash={trash}
                />
              ))}
            </ul>
            {needle && !found.length && (
              <NoMatch
                text={`No board mentions “${query.trim()}”.`}
                onClear={clearSearch}
              />
            )}
          </>
        )}
      </div>
      <TrashNotice
        board={justTrashed}
        onDone={() => {
          setJustTrashed(null);
          tabsRef.current
            ?.querySelector<HTMLElement>('[aria-selected="true"]')
            ?.focus();
        }}
      />
    </Dialog>
  );
};

export default BoardsDialog;
