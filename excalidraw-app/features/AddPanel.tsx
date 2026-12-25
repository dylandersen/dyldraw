import { PlusIcon } from "@excalidraw/excalidraw/components/icons";
import {
  KEYS,
  isArrowKey,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";
import clsx from "clsx";
import { Popover } from "radix-ui";
import { useMemo, useRef, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useAtom } from "../app-jotai";
import {
  commentIcon,
  diagramIcon,
  templateIcon,
  timerIcon,
  voteIcon,
} from "../workspace/components/icons";
import { store } from "../workspace/state";
import { showBoards } from "../workspace/ui";

import { isPlacingCommentAtom } from "./comments";
import { hasDiagram, tidyDiagram } from "./diagram";
import { addPanelAtom, diagramDialogAtom } from "./dialogs";
import {
  PASTELS,
  STAMPS,
  addShape,
  addStickyNote,
  stamp,
  startWriting,
} from "./edit";
import { SHAPES, getShapePath } from "./shapes";
import { insertTable } from "./tables";
import { openTimer, startVote } from "./workshop";

import type { AddableShape } from "./shapes";
import type { Point } from "./edit";

type API = ExcalidrawImperativeAPI;

type Item = {
  id: string;
  name: string;
  keywords: string[];
  picture: React.ReactNode;
  /** in the middle of `at`, or else where there's room */
  add: (api: API, at?: Point) => void;
  /** whether something can be written in it right away */
  isWritable?: boolean;
};

const ShapePicture = ({ shape }: { shape: AddableShape }) => {
  const { d, w, h } = getShapePath(shape);
  return (
    <svg viewBox="0 0 28 24" aria-hidden="true">
      <path d={d} transform={`translate(${(28 - w) / 2} ${(24 - h) / 2})`} />
    </svg>
  );
};

const COLOR_NAMES = [
  "Yellow",
  "Pink",
  "Blue",
  "Green",
  "Orange",
  "Violet",
  "Teal",
];

const shapes: Item[] = SHAPES.map((shape) => ({
  id: shape.name,
  name: shape.name,
  keywords: ["shape", ...shape.keywords],
  picture: <ShapePicture shape={shape} />,
  add: (api, at) => addShape(api, shape, at),
  isWritable: true,
}));

const notes: Item[] = PASTELS.map((color, index) => ({
  id: color,
  name: `${COLOR_NAMES[index]} sticky note`,
  keywords: ["post-it", "card"],
  picture: <span className="add-panel__note" style={{ background: color }} />,
  add: (api, at) => addStickyNote(api, color, at),
}));

const stamps: Item[] = STAMPS.map(([emoji, name]) => ({
  id: emoji,
  name,
  keywords: ["emoji", "stamp", "sticker", "reaction"],
  picture: <span className="add-panel__stamp">{emoji}</span>,
  add: (api, at) => stamp(api, emoji, at),
}));

const SECTIONS = [
  { title: "Shapes", items: shapes },
  { title: "Sticky notes", items: notes },
  { title: "Stamps", items: stamps },
];

const DRAG_THRESHOLD = 6;

const isOverCanvas = ({ clientX, clientY }: PointerEvent) =>
  document.elementFromPoint(clientX, clientY)?.tagName === "CANVAS";

/** Press it to add it, or drag it to where it should go. */
const ItemButton = ({
  api,
  item,
  onAdd,
}: {
  api: API;
  item: Item;
  onAdd: (item: Item) => void;
}) => {
  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    // a finger scrolls the panel instead
    if (event.button !== 0 || event.pointerType === "touch") {
      return;
    }
    const button = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    let ghost: HTMLElement | null = null;
    button.setPointerCapture(event.pointerId);

    const onMove = (event: PointerEvent) => {
      if (
        !ghost &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) >
          DRAG_THRESHOLD
      ) {
        ghost = button.cloneNode(true) as HTMLElement;
        ghost.classList.add("add-panel__ghost");
        ghost.setAttribute("aria-hidden", "true");
        button.closest(".add-panel")?.after(ghost);
      }
      if (ghost) {
        ghost.style.left = `${event.clientX}px`;
        ghost.style.top = `${event.clientY}px`;
      }
    };
    const stop = () => {
      button.removeEventListener("pointermove", onMove);
      button.removeEventListener("pointerup", onUp);
      button.removeEventListener("pointercancel", stop);
      ghost?.remove();
    };
    const onUp = (event: PointerEvent) => {
      const wasDragged = !!ghost;
      stop();
      if (!wasDragged) {
        return;
      }
      if (isOverCanvas(event)) {
        item.add(api, viewportCoordsToSceneCoords(event, api.getAppState()));
      }
      // it isn't a click on the button anymore
      button.addEventListener("click", (event) => event.stopPropagation(), {
        capture: true,
        once: true,
      });
    };
    button.addEventListener("pointermove", onMove);
    button.addEventListener("pointerup", onUp);
    button.addEventListener("pointercancel", stop);
  };
  return (
    <button
      type="button"
      className="add-panel__item"
      title={item.name}
      aria-label={item.name}
      onPointerDown={onPointerDown}
      onClick={() => onAdd(item)}
    >
      {item.picture}
    </button>
  );
};

const COLUMNS = 7;
const ROWS = 4;

/** As many squares as the table gets. */
const TablePicker = ({
  onPick,
}: {
  onPick: (rows: number, columns: number) => void;
}) => {
  const [size, setSize] = useState({ rows: 3, columns: 3 });
  const gridRef = useRef<HTMLDivElement>(null);
  const label = `${size.columns} ${
    size.columns === 1 ? "column" : "columns"
  }, ${size.rows} ${size.rows === 1 ? "row" : "rows"}`;

  return (
    <section>
      <h3>
        Table <small>{label}</small>
      </h3>
      <div
        ref={gridRef}
        className="add-panel__table"
        onKeyDown={(event) => {
          if (!isArrowKey(event.key)) {
            return;
          }
          event.preventDefault();
          const next = {
            rows: Math.min(
              ROWS,
              Math.max(
                1,
                size.rows +
                  Number(event.key === KEYS.ARROW_DOWN) -
                  Number(event.key === KEYS.ARROW_UP),
              ),
            ),
            columns: Math.min(
              COLUMNS,
              Math.max(
                1,
                size.columns +
                  Number(event.key === KEYS.ARROW_RIGHT) -
                  Number(event.key === KEYS.ARROW_LEFT),
              ),
            ),
          };
          setSize(next);
          const index = (next.rows - 1) * COLUMNS + next.columns - 1;
          (gridRef.current?.children[index] as HTMLElement)?.focus();
        }}
      >
        {Array.from({ length: ROWS * COLUMNS }, (_, index) => {
          const row = Math.floor(index / COLUMNS) + 1;
          const column = (index % COLUMNS) + 1;
          const isLast = row === size.rows && column === size.columns;
          return (
            <button
              key={index}
              type="button"
              // Tab goes to one of them, and the arrow keys to the others
              tabIndex={isLast ? 0 : -1}
              className={clsx({
                selected: row <= size.rows && column <= size.columns,
              })}
              aria-label={`Table with ${column} by ${row} cells`}
              onPointerEnter={({ pointerType }) =>
                pointerType !== "touch" &&
                setSize({ rows: row, columns: column })
              }
              onClick={() => onPick(row, column)}
            />
          );
        })}
      </div>
    </section>
  );
};

export const AddPanel = ({
  api,
  isMobile,
}: {
  api: API;
  isMobile: boolean;
}) => {
  const [open, setOpen] = useAtom(addPanelAtom);
  const [query, setQuery] = useState("");
  const shouldReturnRef = useRef(false);

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length
      ? SECTIONS.flatMap(({ items }) => items).filter(({ name, keywords }) => {
          const text = [name, ...keywords].join(" ").toLowerCase();
          return words.every((word) => text.includes(word));
        })
      : null;
  }, [query]);

  const onOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    setQuery("");
  };

  const close = () => {
    shouldReturnRef.current = false;
    onOpenChange(false);
  };

  const onAdd = (item: Item) => {
    close();
    item.add(api);
    // a phone's keyboard would cover half of the drawing
    if (item.isWritable && !isMobile) {
      startWriting();
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        type="button"
        className={clsx("toolbar-button", { "is-open": open })}
        title="Shapes, stamps and more — /"
        aria-label="Shapes, stamps and more"
        aria-keyshortcuts="/"
        data-testid="toolbar-add"
      >
        {PlusIcon}
      </Popover.Trigger>
      <Popover.Content
        side={isMobile ? "top" : "bottom"}
        align={isMobile ? "end" : "center"}
        sideOffset={isMobile ? 16 : 12}
        collisionPadding={12}
        className="dropdown-menu add-panel"
        aria-label="Add to the board"
        onEscapeKeyDown={(event) => {
          // the canvas would clear the selection
          event.stopPropagation();
          shouldReturnRef.current = true;
        }}
        onOpenAutoFocus={(event) => {
          // a phone's keyboard would cover the panel
          if (isMobile) {
            event.preventDefault();
          }
        }}
        onCloseAutoFocus={(event) => {
          if (!shouldReturnRef.current) {
            event.preventDefault();
          }
          shouldReturnRef.current = false;
        }}
      >
        <input
          className="dd-input"
          type="search"
          placeholder="Find a shape or a stamp"
          aria-label="Find a shape or a stamp"
          autoCapitalize="off"
          autoCorrect="off"
          enterKeyHint="done"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === KEYS.ENTER && found?.length) {
              event.preventDefault();
              onAdd(found[0]);
            }
          }}
        />
        <div className="add-panel__content">
          {isMobile && !found && (
            // on larger screens it's in the toolbar
            <button
              type="button"
              className="dd-button"
              onClick={() => {
                close();
                store.set(isPlacingCommentAtom, true);
              }}
            >
              {commentIcon} Comment
            </button>
          )}
          {found ? (
            found.length ? (
              <div className="add-panel__grid">
                {found.map((item) => (
                  <ItemButton key={item.id} {...{ api, item, onAdd }} />
                ))}
              </div>
            ) : (
              <p>Nothing with that name. Try "database" or "arrow".</p>
            )
          ) : (
            <>
              {SECTIONS.map(({ title, items }) => (
                <section key={title}>
                  <h3>{title}</h3>
                  <div className="add-panel__grid">
                    {items.map((item) => (
                      <ItemButton key={item.id} {...{ api, item, onAdd }} />
                    ))}
                  </div>
                </section>
              ))}
              <TablePicker
                onPick={(rows, columns) => {
                  close();
                  insertTable(api, rows, columns);
                }}
              />
              <section>
                <h3>Diagrams</h3>
                <div className="add-panel__actions">
                  <button
                    type="button"
                    className="dd-button"
                    onClick={() => {
                      close();
                      store.set(diagramDialogAtom, true);
                    }}
                  >
                    {diagramIcon} From text
                  </button>
                  <button
                    type="button"
                    className="dd-button"
                    onClick={() => {
                      close();
                      showBoards("templates");
                    }}
                  >
                    {templateIcon} Templates
                  </button>
                  {hasDiagram(api) && (
                    <button
                      type="button"
                      className="dd-button"
                      onClick={() => {
                        close();
                        tidyDiagram(api);
                      }}
                    >
                      Tidy diagram
                    </button>
                  )}
                </div>
              </section>
              <section>
                <h3>Together</h3>
                <div className="add-panel__actions">
                  <button
                    type="button"
                    className="dd-button"
                    onClick={() => {
                      close();
                      openTimer(api);
                    }}
                  >
                    {timerIcon} Timer
                  </button>
                  <button
                    type="button"
                    className="dd-button"
                    onClick={() => {
                      close();
                      startVote(api);
                    }}
                  >
                    {voteIcon} Vote
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </Popover.Content>
    </Popover.Root>
  );
};
