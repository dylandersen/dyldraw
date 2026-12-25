import { Excalidraw, exportToSvg } from "@excalidraw/excalidraw";
import { actionUnlockAllElements } from "@excalidraw/excalidraw/actions/actionElementLock";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import {
  addThread,
  answer,
  deleteMessage,
  getThreadPosition,
  getThreads,
  isUnread,
  moveThread,
  setResolved,
} from "../features/comments";

describe("comments", () => {
  let api: ExcalidrawImperativeAPI;

  const threads = () => getThreads(api.getSceneElements());
  const add = (x: number, y: number, text: string) =>
    act(() => {
      addThread(api, { x, y }, text);
    });

  beforeEach(async () => {
    localStorage.clear();
    let resolved: ExcalidrawImperativeAPI | null = null;
    await render(<Excalidraw excalidrawAPI={(value) => (resolved = value)} />);
    await waitFor(() => expect(resolved).not.toBe(null));
    api = resolved!;
    API.setElements([
      API.createElement({ id: "box", x: 100, y: 100, width: 200, height: 100 }),
    ]);
  });

  it("keeps answers in order and deletes them with the first", () => {
    add(0, 0, "  First  ");
    act(() => answer(api, threads()[0], "Second"));
    act(() => answer(api, threads()[0], "Third"));
    const [thread] = threads();
    expect(thread.messages.map(({ text }) => text)).toEqual([
      "First",
      "Second",
      "Third",
    ]);
    act(() => deleteMessage(api, thread, thread.messages[1]));
    expect(threads()[0].messages.length).toBe(2);
    act(() => deleteMessage(api, threads()[0], threads()[0].messages[0]));
    expect(threads()).toEqual([]);
    expect(api.getSceneElements().map(({ id }) => id)).toEqual(["box"]);
  });

  it("moves with the shape it's about, until that is gone", () => {
    add(150, 150, "Here");
    const position = () =>
      getThreadPosition(
        threads()[0],
        api.getSceneElementsMapIncludingDeleted(),
      );
    expect(position()).toEqual({ x: 150, y: 150 });
    act(() =>
      api.updateScene({
        elements: api
          .getSceneElementsIncludingDeleted()
          .map((element) =>
            element.id === "box"
              ? { ...element, x: 500, width: 400, version: element.version + 1 }
              : element,
          ),
      }),
    );
    expect(position()).toEqual({ x: 600, y: 150 });
    act(() => moveThread(api, threads()[0].id, { x: 20, y: 30 }));
    expect(threads()[0].on).toBe(undefined);
    expect(position()).toEqual({ x: 20, y: 30 });
  });

  it("opens again when somebody answers", () => {
    add(0, 0, "Done?");
    act(() => setResolved(api, threads()[0].id, true));
    expect(threads()[0].resolved).toBe(true);
    act(() => answer(api, threads()[0], "Not yet"));
    expect(threads()[0].resolved).toBe(false);
  });

  it("tells what others wrote since it was last looked at", () => {
    add(0, 0, "Mine");
    const [thread] = threads();
    expect(isUnread(thread, {})).toBe(false);
    const other = { id: "2", text: "", author: { id: "x", name: "X" }, at: 50 };
    const answered = { ...thread, messages: [...thread.messages, other] };
    expect(isUnread(answered, {})).toBe(true);
    expect(isUnread(answered, { [thread.id]: 50 })).toBe(false);
  });

  it("isn't part of the picture", async () => {
    const draw = async () =>
      (
        await exportToSvg({
          elements: api.getSceneElements(),
          appState: api.getAppState(),
          files: null,
        })
      ).getAttribute("viewBox");
    const before = await draw();
    add(5000, 5000, "Far away");
    expect(await draw()).toBe(before);
    act(() => API.executeAction(actionUnlockAllElements));
    expect(api.getSceneElements().map(({ locked }) => locked)).toEqual([
      false,
      true,
    ]);
    expect(api.getAppState().selectedElementIds).toEqual({});
  });
});
