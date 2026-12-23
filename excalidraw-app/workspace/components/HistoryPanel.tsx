import { exportToSvg } from "@excalidraw/excalidraw";
import { KEYS } from "@excalidraw/common";
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { useAtomValue } from "../../app-jotai";
import { LocalData } from "../../data/LocalData";
import { currentBoardIdAtom } from "../state";
import { formatDay, formatTime } from "../ui";
import { readVersion } from "../versions";
import { workspace } from "../Workspace";

import type { BoardVersion } from "../localStore";

const VersionPreview = ({ version }: { version: BoardVersion }) => {
  const [svg, setSvg] = useState("");

  useEffect(() => {
    let isCurrent = true;
    void (async () => {
      const { elements, background } = await readVersion(version);
      const ids = elements.flatMap((element) =>
        element.type === "image" && element.fileId ? [element.fileId] : [],
      );
      const { loadedFiles } = await LocalData.fileStorage.getFiles(ids);
      const node = await exportToSvg({
        elements: elements as NonDeletedExcalidrawElement[],
        appState: {
          exportBackground: true,
          viewBackgroundColor: background ?? undefined,
        },
        files: Object.fromEntries(loadedFiles.map((file) => [file.id, file])),
        exportPadding: 24,
        skipInliningFonts: true,
      });
      node.removeAttribute("width");
      node.removeAttribute("height");
      if (isCurrent) {
        setSvg(node.outerHTML);
      }
    })().catch(console.error);
    return () => {
      isCurrent = false;
    };
  }, [version]);

  return (
    <div
      className="history-panel__preview"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};

const HistoryPanel = () => {
  const boardId = useAtomValue(currentBoardIdAtom);
  const [versions, setVersions] = useState<BoardVersion[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [label, setLabel] = useState("");

  const refresh = useCallback(async () => {
    setVersions(await workspace.listVersions());
  }, []);

  useEffect(() => {
    setVersions(null);
    setSelected(null);
    void refresh();
  }, [boardId, refresh]);

  const keep = async () => {
    await workspace.saveNamedVersion(label.trim() || "Kept version");
    setLabel("");
    await refresh();
  };

  let lastDay = "";
  return (
    <div className="history-panel">
      <div className="history-panel__keep">
        <input
          className="dd-input"
          value={label}
          placeholder="Name this version"
          aria-label="Name this version"
          maxLength={80}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => setLabel(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === KEYS.ENTER) {
              void keep();
            }
          }}
        />
        <button type="button" className="dd-button" onClick={() => void keep()}>
          Keep
        </button>
      </div>
      {versions && !versions.length && (
        <p className="history-panel__empty">
          Dyldraw keeps a version every few minutes while you draw. They'll show
          up here, and you can go back to any of them.
        </p>
      )}
      <ol className="history-panel__list">
        {versions?.map((version) => {
          const day = formatDay(version.at);
          const heading = day !== lastDay ? day : null;
          lastDay = day;
          const isSelected = selected === version.at;
          return (
            <li key={version.at}>
              {heading && <h2>{heading}</h2>}
              <button
                type="button"
                className={clsx("history-panel__version", {
                  selected: isSelected,
                })}
                aria-expanded={isSelected}
                onClick={() => setSelected(isSelected ? null : version.at)}
              >
                <strong>{version.label ?? formatTime(version.at)}</strong>
                <small>
                  {version.label ? `${formatTime(version.at)}, ` : ""}
                  {version.count} {version.count === 1 ? "item" : "items"},{" "}
                  {version.device}
                </small>
              </button>
              {isSelected && (
                <div className="history-panel__details">
                  <VersionPreview version={version} />
                  <button
                    type="button"
                    className="dd-button dd-button--primary"
                    onClick={async () => {
                      await workspace.restoreVersion(version);
                      await refresh();
                    }}
                  >
                    Go back to this version
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export default HistoryPanel;
