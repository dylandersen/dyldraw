import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { restoreElements } from "@excalidraw/excalidraw/data/restore";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import { localStore } from "../workspace/localStore";

const store = (boardId: string, elements: readonly ExcalidrawElement[]) =>
  localStore.writeElements(
    boardId,
    elements.map((element) => ({ element, acked: null })),
    null,
  );

describe("localStore", () => {
  it("keeps what's on top of what, whatever the ids are", async () => {
    const ids = ["m", "a", "z", "c", "k", "b"];
    const drawn = restoreElements(
      ids.map((id) => API.createElement({ type: "rectangle", id })),
      null,
    );
    await store("layers", drawn);

    const { elements } = await localStore.loadScene("layers");
    expect(elements.map(({ id }) => id)).toEqual(ids);

    // opening a board isn't an edit
    const opened = restoreElements(elements, null, { repairBindings: true });
    expect(opened.map(({ version }) => version)).toEqual(
      drawn.map(({ version }) => version),
    );
  });

  it("only returns the board's own elements", async () => {
    const [one, two] = restoreElements(
      [
        API.createElement({ type: "rectangle", id: "one" }),
        API.createElement({ type: "ellipse", id: "two" }),
      ],
      null,
    );
    await store("board", [one]);
    await store("board2", [two]);
    const { elements } = await localStore.loadScene("board");
    expect(elements.map(({ id }) => id)).toEqual(["one"]);
  });
});
