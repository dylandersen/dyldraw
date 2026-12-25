import { vi } from "vitest";

import { getDefaultAppState } from "@excalidraw/excalidraw/appState";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { CLIENT_ID } from "../workspace/clientIdentity";
import { Presence } from "../workspace/Presence";

import type * as Cloud from "../workspace/cloud";
import type { PresenceData } from "../workspace/cloud";

type OnPresence = Parameters<typeof Cloud.subscribeToPresence>[2];

const settle = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const peer: PresenceData = {
  name: "Phone",
  device: "iPhone",
  pointer: null,
  button: "up",
  selected: [],
  view: null,
  idle: false,
};

describe("Presence", () => {
  let writes: PresenceData[];
  let push: (id: string, data: PresenceData | null) => void;
  let watched: boolean[];
  let presence: Presence;

  beforeEach(() => {
    vi.useFakeTimers();
    writes = [];
    watched = [];
    let onPresence: OnPresence;
    push = (id, data) =>
      onPresence([{ id, data, serverTime: data && Date.now() }]);
    const cloud = {
      subscribeToPresence: (_uid: string, _board: string, on: OnPresence) => {
        onPresence = on;
        return () => {};
      },
      writePresence: async (
        _uid: string,
        _board: string,
        id: string,
        data: PresenceData,
      ) => {
        expect(id).toBe(CLIENT_ID);
        writes.push(data);
      },
      clearPresence: async () => {},
      refreshIdToken: async () => {},
    } as unknown as typeof Cloud;
    const api = {
      getAppState: () => ({
        ...getDefaultAppState(),
        width: 100,
        height: 100,
        offsetLeft: 0,
        offsetTop: 0,
      }),
      updateScene: () => {},
      onUserFollow: () => () => {},
      onScrollChange: () => () => {},
    } as unknown as ExcalidrawImperativeAPI;

    presence = new Presence({
      cloud,
      uid: "me",
      boardId: "board",
      api,
      onWatched: (value) => watched.push(value),
    });
    presence.start();
    push(CLIENT_ID, peer);
  });

  afterEach(() => {
    presence.stop();
    vi.useRealTimers();
  });

  const point = (x: number) =>
    presence.onPointer({
      pointer: { x, y: 0, tool: "pointer" },
      button: "up",
      pointersMap: new Map(),
    });

  it("says hello once, then nothing while nobody else is there", async () => {
    for (let i = 0; i < 100; i++) {
      point(i);
      await settle(1000);
    }
    expect(writes).toHaveLength(1);
    expect(watched.at(-1)).toBe(false);
  });

  it("shows up for newcomers, and shares the cursor from then on", async () => {
    point(7);
    await settle(60_000);
    push("phone", peer);
    expect(watched.at(-1)).toBe(true);
    expect(writes).toHaveLength(2);
    expect(writes[1].pointer?.x).toBe(7);
    // that was an answer already
    push("phone", { ...peer, idle: true });
    expect(writes).toHaveLength(2);
    point(8);
    await settle(500);
    expect(writes).toHaveLength(3);
  });

  it("goes quiet again once the others are gone", async () => {
    push("phone", peer);
    push("phone", null);
    expect(watched.at(-1)).toBe(false);

    push("laptop", peer);
    // crashed, so it never said goodbye
    await settle(80_000);
    expect(watched.at(-1)).toBe(false);
    const { length } = writes;
    await settle(120_000);
    expect(writes).toHaveLength(length);
  });
});
