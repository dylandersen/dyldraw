import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RoomSocket } from "../collab/RoomSocket";

import type { RoomClient, RoomMessage, RoomStore } from "../collab/RoomSocket";

type ClientChanges = Parameters<
  Parameters<RoomStore["subscribeToClients"]>[0]
>[0];

/** A room in memory, with the same promises as the real one. */
const createRoom = () => {
  const clients = new Map<string, { client: RoomClient; at: number }>();
  const messages = new Map<number, { message: RoomMessage; at: number }>();
  const onClients = new Set<(changes: ClientChanges) => void>();
  const onMessages = new Set<(messages: RoomMessage[]) => void>();
  let count = 0;

  const store: RoomStore = {
    subscribeToClients: (onChanges) => {
      onClients.add(onChanges);
      queueMicrotask(() =>
        onChanges([...clients].map(([id, entry]) => ({ id, ...entry }))),
      );
      return () => onClients.delete(onChanges);
    },
    subscribeToMessages: (joinedAt, listener) => {
      onMessages.add(listener);
      listener(
        [...messages.values()]
          .filter(({ at }) => at >= (joinedAt as number))
          .map(({ message }) => message),
      );
      return () => onMessages.delete(listener);
    },
    join: async (id, client) => {
      await store.writeClient(id, client);
      return Date.now();
    },
    writeClient: async (id, client) => {
      const entry = { client: structuredClone(client), at: Date.now() };
      clients.set(id, entry);
      onClients.forEach((run) => run([{ id, ...entry }]));
    },
    removeClient: async (id) => {
      clients.delete(id);
      onClients.forEach((run) => run([{ id, client: null, at: null }]));
    },
    removeClientOnUnload: (id) => void store.removeClient(id),
    addMessage: async (message) => {
      const id = count++;
      messages.set(id, { message, at: Date.now() });
      onMessages.forEach((run) => run([message]));
      return async () => messages.delete(id);
    },
  };
  return { store, clients, messages };
};

const EVENTS = [
  "first-in-room",
  "new-user",
  "room-user-change",
  "client-broadcast",
  "user-follow-room-change",
  "woke-up",
];

describe("RoomSocket", () => {
  let room: ReturnType<typeof createRoom>;
  const sockets: RoomSocket[] = [];

  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  const join = async () => {
    const socket = new RoomSocket(room.store);
    sockets.push(socket);
    const events: [string, ...any[]][] = [];
    EVENTS.forEach((event) =>
      socket.on(event, (...args) => events.push([event, ...args])),
    );
    socket.on("init-room", () => socket.emit("join-room", "room"));
    await settle(1);
    return {
      socket,
      events,
      take: (name: string) => {
        const taken = events.filter(([event]) => event === name);
        events.length = 0;
        return taken.map(([, ...args]) => args);
      },
    };
  };

  const text = (data: ArrayBuffer) => new TextDecoder().decode(data);
  const bytes = (value: string) => new TextEncoder().encode(value);
  const iv = new Uint8Array(12);

  beforeEach(() => {
    vi.useFakeTimers();
    room = createRoom();
  });
  afterEach(() => {
    sockets.splice(0).forEach((socket) => socket.close());
    vi.useRealTimers();
  });

  it("tells who's first and who joins", async () => {
    const a = await join();
    expect(a.events.map(([name]) => name)).toEqual([
      "room-user-change",
      "first-in-room",
    ]);
    a.events.length = 0;

    const b = await join();
    expect(b.events.some(([name]) => name === "first-in-room")).toBe(false);
    expect(a.events).toEqual([
      ["room-user-change", [a.socket.id, b.socket.id]],
      ["new-user", b.socket.id],
    ]);
  });

  it("has at most two people send the drawing to a newcomer", async () => {
    const people = [];
    for (let i = 0; i < 5; i++) {
      people.push(await join());
    }
    people.forEach(({ events }) => (events.length = 0));
    await join();
    expect(people.flatMap(({ take }) => take("new-user"))).toHaveLength(2);
  });

  it("delivers messages to the others, only those sent after joining", async () => {
    const a = await join();
    const b = await join();
    a.socket.emit("server-broadcast", "room", bytes("one").buffer, iv);
    await settle(5);
    expect(b.take("client-broadcast").map(([data]) => text(data))).toEqual([
      "one",
    ]);
    expect(a.take("client-broadcast")).toEqual([]);

    const c = await join();
    expect(c.take("client-broadcast")).toEqual([]);
  });

  it("splits what doesn't fit into one document", async () => {
    const a = await join();
    const b = await join();
    const data = Uint8Array.from({ length: 2_000_003 }, (_, i) => i % 251);
    a.socket.emit("server-broadcast", "room", data.buffer, iv);
    await settle(5);
    expect(room.messages.size).toBe(3);
    const [[received]] = b.take("client-broadcast");
    // all at once: number by number takes seconds on a busy computer
    expect(Buffer.from(received).equals(Buffer.from(data))).toBe(true);
  });

  it("sends cursors at a limited rate, and not to an empty room", async () => {
    const a = await join();
    const write = vi.spyOn(room.store, "writeClient");
    const move = (value: string) =>
      a.socket.emit(
        "server-volatile-broadcast",
        "room",
        bytes(value).buffer,
        iv,
        "MOUSE_LOCATION",
      );
    move("0");
    await settle(500);
    expect(write).not.toHaveBeenCalled();

    const b = await join();
    await settle(500);
    b.events.length = 0;
    write.mockClear();
    for (let i = 1; i <= 100; i++) {
      move(String(i));
      await settle(10);
    }
    await settle(200);
    expect(write.mock.calls.length).toBeLessThan(13);
    const received = b.take("client-broadcast").map(([data]) => text(data));
    expect(received.at(-1)).toBe("100");
    expect(new Set(received).size).toBe(received.length);
  });

  it("knows who follows whom", async () => {
    const a = await join();
    const b = await join();
    a.events.length = 0;
    const userToFollow = { socketId: a.socket.id, username: "A" };
    b.socket.emit("user-follow", { userToFollow, action: "FOLLOW" });
    await settle(1);
    expect(a.take("user-follow-room-change")).toEqual([[[b.socket.id]]]);
    b.socket.emit("user-follow", { userToFollow, action: "UNFOLLOW" });
    await settle(1);
    expect(a.take("user-follow-room-change")).toEqual([[[]]]);
  });

  it("notices people leaving and those who just vanish", async () => {
    const a = await join();
    const b = await join();
    a.events.length = 0;
    b.socket.close();
    await settle(1);
    expect(a.take("room-user-change")).toEqual([[[a.socket.id]]]);

    await room.store.writeClient("ghost", { follows: null, signals: {} });
    expect(a.take("room-user-change")).toEqual([[[a.socket.id, "ghost"]]]);
    await settle(3 * 60_000);
    expect(a.take("room-user-change")).toEqual([[[a.socket.id]]]);
  });

  it("ignores those left behind long ago", async () => {
    await room.store.writeClient("ghost", { follows: null, signals: {} });
    await settle(10 * 60_000);
    const a = await join();
    expect(a.events.map(([name]) => name)).toContain("first-in-room");
  });

  it("cleans up its messages once everyone had time to read them", async () => {
    const a = await join();
    a.socket.emit("server-broadcast", "room", bytes("one").buffer, iv);
    await settle(5);
    expect(room.messages.size).toBe(1);
    await settle(11 * 60_000);
    expect(room.messages.size).toBe(0);
  });

  it("notices that the computer was asleep", async () => {
    const a = await join();
    const b = await join();
    a.events.length = 0;
    vi.setSystemTime(Date.now() + 60 * 60_000);
    await settle(25_000);
    expect(a.events.map(([name]) => name)).toEqual(["woke-up"]);
    expect(b.socket.id).not.toBe(a.socket.id);
  });

  it("removes listeners, also those that run once", () => {
    const socket = new RoomSocket(room.store);
    sockets.push(socket);
    const listener = vi.fn();
    socket.once("x", listener);
    socket.off("x", listener);
    (socket as any).fire("x");
    expect(listener).not.toHaveBeenCalled();
    socket.once("x", listener);
    (socket as any).fire("x");
    (socket as any).fire("x");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
