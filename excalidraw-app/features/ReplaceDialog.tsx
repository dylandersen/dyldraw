import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useSetAtom } from "../app-jotai";

import { replaceDialogAtom } from "./ReplaceDialogState";
import { countText, replaceText } from "./edit";

const ReplaceDialog = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const setOpen = useSetAtom(replaceDialogAtom);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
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
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          Replace with
          <input
            className="dd-input"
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
