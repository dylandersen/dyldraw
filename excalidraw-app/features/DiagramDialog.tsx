import { exportToSvg } from "@excalidraw/excalidraw";
import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { useUIAppState } from "@excalidraw/excalidraw/context/ui-appState";
import { KEYS, THEME } from "@excalidraw/common";
import clsx from "clsx";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useSetAtom } from "../app-jotai";

import { buildDiagram } from "./diagram";
import { diagramDialogAtom } from "./dialogs";
import { getSelection, getWriting, insert } from "./edit";
import { parseOutline } from "./outline";

import type { DiagramKind } from "./diagram";

const KINDS: { value: DiagramKind; label: string }[] = [
  { value: "map", label: "Mind map" },
  { value: "down", label: "Top to bottom" },
  { value: "right", label: "Left to right" },
];

const EXAMPLE = `Summer trip
  Where
    Lisbon
    Porto
  When
    June
  Who
    Ana
    Ben
  Budget`;

const DiagramDialog = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const setOpen = useSetAtom(diagramDialogAtom);
  const { theme } = useUIAppState();
  const [text, setText] = useState(() => {
    const written = getSelection(api).length ? getWriting(api) : [];
    return written.length > 1 ? written.join("\n") : EXAMPLE;
  });
  const [kind, setKind] = useState<DiagramKind>("map");
  const latest = useDeferredValue(text);
  const [preview, setPreview] = useState("");

  const elements = useMemo<ExcalidrawElement[]>(() => {
    const outline = parseOutline(latest);
    return outline.nodes.length ? buildDiagram(outline, kind) : [];
  }, [latest, kind]);

  useEffect(() => {
    let isCurrent = true;
    if (!elements.length) {
      setPreview("");
      return;
    }
    void exportToSvg({
      elements: elements as NonDeletedExcalidrawElement[],
      appState: { exportBackground: false },
      files: null,
      exportPadding: 16,
      skipInliningFonts: true,
    }).then((svg) => {
      if (isCurrent) {
        svg.removeAttribute("width");
        svg.removeAttribute("height");
        setPreview(svg.outerHTML);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [elements]);

  const add = () => {
    if (elements.length) {
      setOpen(false);
      const added = insert(api, elements);
      api.scrollToContent(added, {
        fitToViewport: true,
        viewportZoomFactor: 0.8,
        maxZoom: 1,
        animate: true,
        duration: 250,
      });
    }
  };

  return (
    <Dialog
      size="wide"
      title="Diagram from text"
      onCloseRequest={() => setOpen(false)}
      className="diagram-dialog"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <div className="diagram-dialog__text">
          <label htmlFor="diagram-text">One line for each shape</label>
          <textarea
            id="diagram-text"
            className="dd-input"
            autoFocus
            spellCheck={false}
            value={text}
            onFocus={(event) => text === EXAMPLE && event.target.select()}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === KEYS.ENTER && event[KEYS.CTRL_OR_CMD]) {
                event.preventDefault();
                add();
              }
            }}
          />
          <p>
            Indent a line to hang it on the one above. Write{" "}
            <code>Order {"->"} Pay: by card</code> for an arrow with a word on
            it.
          </p>
        </div>
        <div className="diagram-dialog__result">
          <div className="dd-choices" role="radiogroup" aria-label="Layout">
            {KINDS.map(({ value, label }) => (
              <label key={value} className={clsx({ selected: kind === value })}>
                <input
                  type="radio"
                  name="diagram-kind"
                  checked={kind === value}
                  onChange={() => setKind(value)}
                />
                {label}
              </label>
            ))}
          </div>
          <div
            className={clsx("diagram-dialog__preview", {
              "is-dark": theme === THEME.DARK,
            })}
            role="img"
            aria-label={`${elements.length ? "Preview" : "Nothing yet"}`}
            dangerouslySetInnerHTML={{ __html: preview }}
          />
          <button
            type="submit"
            className="dd-button dd-button--primary"
            disabled={!elements.length}
          >
            Add to board
          </button>
        </div>
      </form>
    </Dialog>
  );
};

export default DiagramDialog;
