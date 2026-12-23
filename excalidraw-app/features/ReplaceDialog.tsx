import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { KEYS } from "@excalidraw/common";
import { useRef, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useSetAtom } from "../app-jotai";

import { replaceDialogAtom } from "./ReplaceDialogState";
import { countText, replaceText } from "./edit";

const ReplaceDialog = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const setOpen = useSetAtom(replaceDialogAtom);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const replacementRef = useRef<HTMLInputElement>(null);
  const count = countText(api, query);

  return (
    <Dialog
      size={420}
      title="Find and replace"
      onCloseRequest={() => setOpen(false)}
      className="replace-dialog"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const replaced = replaceText(api, query, replacement);
          setOpen(false);
          api.setToast({
            message: `Replaced ${replaced} ${
              replaced === 1 ? "time" : "times"
            }`,
          });
        }}
      >
        <label>
          Find
          <input
            className="dd-input"
            autoFocus
            value={query}
            autoCapitalize="off"
            autoCorrect="off"
            enterKeyHint="next"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // replacing everything with nothing is hardly what's meant
              if (event.key === KEYS.ENTER && !replacement) {
                event.preventDefault();
                replacementRef.current?.focus();
              }
            }}
          />
        </label>
        <label>
          Replace with
          <input
            ref={replacementRef}
            className="dd-input"
            autoCapitalize="off"
            autoCorrect="off"
            enterKeyHint="done"
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
          />
        </label>
        <div className="replace-dialog__footer">
          <span>
            {query &&
              (count
                ? `Found ${count} ${count === 1 ? "time" : "times"}`
                : "Not on this board")}
          </span>
          <button
            type="submit"
            className="dd-button dd-button--primary"
            disabled={!count}
          >
            Replace all
          </button>
        </div>
      </form>
    </Dialog>
  );
};

export default ReplaceDialog;
