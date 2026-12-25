import { Excalidraw } from "@excalidraw/excalidraw";
import { getCommonBounds } from "@excalidraw/element";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import {
  changeTime,
  changeVotes,
  closeTimer,
  countVotes,
  endVote,
  formatTime,
  getTimeLeft,
  openTimer,
  pauseTimer,
  readWorkshop,
  showResults,
  startTimer,
  startVote,
  takeBack,
  vote,
} from "../features/workshop";
import { addHidden } from "../features/hidden";

describe("workshop", () => {
  let api: ExcalidrawImperativeAPI;
  const read = () => readWorkshop(api.getSceneElements());

  beforeEach(async () => {
    localStorage.clear();
    let received: ExcalidrawImperativeAPI | null = null;
    await render(<Excalidraw excalidrawAPI={(value) => (received = value)} />);
    await waitFor(() => expect(received).not.toBeNull());
    api = received!;
    API.setElements([
      API.createElement({ id: "a", x: 100, y: 100, width: 50, height: 50 }),
      API.createElement({ id: "b", x: 300, y: 100, width: 50, height: 50 }),
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts down, stops and goes on", () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    act(() => openTimer(api));
    expect(formatTime(getTimeLeft(read().timer!))).toBe("5:00");
    act(() => startTimer(api, read().timer!));
    vi.setSystemTime(1_000_000 + 61_000);
    expect(formatTime(getTimeLeft(read().timer!))).toBe("3:59");
    act(() => changeTime(api, read().timer!, 1));
    expect(formatTime(getTimeLeft(read().timer!))).toBe("4:59");
    act(() => pauseTimer(api, read().timer!));
    vi.setSystemTime(1_000_000 + 600_000);
    expect(formatTime(getTimeLeft(read().timer!))).toBe("4:59");
    // never below nothing
    const less = () => act(() => changeTime(api, read().timer!, -1));
    Array.from({ length: 9 }).forEach(less);
    expect(formatTime(getTimeLeft(read().timer!))).toBe("0:59");
    act(() => startTimer(api, read().timer!));
    vi.setSystemTime(1_000_000 + 700_000);
    expect(getTimeLeft(read().timer!)).toBe(0);
    // and it's gone when nobody closed it
    vi.setSystemTime(1_000_000 + 2_000_000);
    expect(read().timer).toBeNull();
    act(() => closeTimer(api));
    expect(api.getSceneElements().length).toBe(2);
  });

  it("gives everyone the same number of votes", () => {
    act(() => startVote(api));
    act(() => changeVotes(api, read().ballot!, -1));
    act(() => {
      expect(vote(api, "a")).toBe(true);
      expect(vote(api, "b")).toBe(true);
      expect(vote(api, "b")).toBe(false);
    });
    act(() => takeBack(api, "a"));
    act(() => {
      expect(vote(api, "b")).toBe(true);
    });
    const { round } = read().ballot!;
    act(() => {
      addHidden(
        api,
        { workshop: { vote: { round, on: "a", by: "somebody else" } } },
        { x: 0, y: 0 },
      );
      // from an earlier round
      addHidden(
        api,
        { workshop: { vote: { round: "old", on: "a", by: "x" } } },
        { x: 0, y: 0 },
      );
    });
    expect(countVotes(read().votes)).toEqual([
      { on: "b", count: 2, isTop: true },
      { on: "a", count: 1, isTop: false },
    ]);
    act(() => showResults(api, read().ballot!));
    act(() => {
      expect(vote(api, "a")).toBe(false);
    });
    act(() => endVote(api));
    expect(api.getSceneElements().length).toBe(2);
  });

  it("doesn't count votes on what was deleted", () => {
    act(() => startVote(api));
    act(() => {
      vote(api, "a");
    });
    act(() =>
      api.updateScene({
        elements: api
          .getSceneElementsIncludingDeleted()
          .map((element) =>
            element.id === "a" ? { ...element, isDeleted: true } : element,
          ),
      }),
    );
    expect(read().votes).toEqual([]);
  });

  it("doesn't make the drawing any larger", () => {
    const before = getCommonBounds(api.getSceneElements());
    act(() => {
      addHidden(api, { workshop: {} }, { x: 9000, y: 9000 });
    });
    expect(getCommonBounds(api.getSceneElements())).toEqual(before);
  });
});
