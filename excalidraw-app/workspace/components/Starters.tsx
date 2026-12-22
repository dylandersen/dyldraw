import { useExcalidrawAPI } from "../../features/api";
import { insert } from "../../features/edit";
import { TEMPLATES } from "../../features/templates";
import { currentBoardAtom, store } from "../state";
import { workspace } from "../Workspace";

import { TemplatePreview } from "./TemplatePreview";

import type { Template } from "../../features/templates";

const STARTERS = ["flowchart", "kanban", "mindmap", "phone"];

const isUnnamed = (name: string) => /^untitled/i.test(name);

/** Four templates to start this empty board with. */
const Starters = () => {
  const api = useExcalidrawAPI();

  const start = (template: Template) => {
    if (!api) {
      return;
    }
    const elements = insert(api, template.build());
    api.updateScene({ appState: { selectedElementIds: {} } });
    api.scrollToContent(elements, {
      fitToViewport: true,
      viewportZoomFactor: 0.7,
      maxZoom: 1,
    });
    const board = store.get(currentBoardAtom);
    if (board && isUnnamed(board.name)) {
      workspace.renameBoard(board.id, template.name);
    }
  };

  return (
    <div className="starters">
      {STARTERS.map((id) => {
        const template = TEMPLATES.find((template) => template.id === id)!;
        return (
          <button key={id} type="button" onClick={() => start(template)}>
            <TemplatePreview template={template} isSmall />
            {template.name}
          </button>
        );
      })}
    </div>
  );
};

export default Starters;
