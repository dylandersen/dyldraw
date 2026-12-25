import { vi } from "vitest";

import type {
  ExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import { BoardSyncEngine, isNewer } from "../workspace/BoardSyncEngine";

import type {
  BoardPersistence,
  BoardSnapshot,
  BoardTransport,
  SceneAdapter,
} from "../workspace/BoardSyncEngine";
import type { RemoteRecord, SyncStatus } from "../workspace/types";

type El = OrderedExcalidrawElement;

let nonce = 1;
const makeElement = (id: string, props: Partial<El> = {}): El =>
  ({
    id,
    type: "rectangle",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    version: 1,
    versionNonce: nonce++,
    isDeleted: false,
    ...props,
  } as unknown as El);

/** Last write wins by arrival, like Firestore. */
class FakeCloud {
  docs = new Map<string, RemoteRecord>();
  clock = 1000;
  writes = 0;
  listeners = new Set<{
    push: (records: RemoteRecord[]) => void;
    delay: () => number;
    arrivesAt?: number;
  }>();

  store(elements: ExcalidrawElement[]) {
    const time = ++this.clock;
    const records = elements.map((element) => {
      this.writes++;
      const record: RemoteRecord = {
        id: element.id,
        version: element.version,
        nonce: element.versionNonce,
        deleted: element.isDeleted,
        element: element.isDeleted ? null : element,
        serverTime: time,
      };
      this.docs.set(element.id, record);
      return record;
    });
    for (const listener of this.listeners) {
      // however slow the connection, a stream never overtakes itself
      const now = Date.now();
      listener.arrivesAt = Math.max(
        now + listener.delay(),
        listener.arrivesAt ?? 0,
      );
      setTimeout(() => listener.push(records), listener.arrivesAt - now);
    }
  }
}

class Client {
  elements: El[] = [];
  busy = new Set<string>();
  disk = new Map<string, { element: ExcalidrawElement; acked: any }>();
  diskCursor: number | null = null;
  online = true;
  failNext: (() => Error | null) | null = null;
  status: SyncStatus | null = null;
  engine!: BoardSyncEngine;

  constructor(
    private cloud: FakeCloud,
    private latency: () => number = () => 20,
  ) {}

  scene: SceneAdapter = {
    getElements: () => this.elements,
    getElementsMap: () => new Map(this.elements.map((e) => [e.id, e])),
    getBusyIds: () => this.busy,
    isSyncable: (element) => element.width > 0,
    applyRemote: (records) => {
      for (const record of records) {
        const index = this.elements.findIndex((e) => e.id === record.id);
        const next = record.deleted
          ? index >= 0
            ? {
                ...this.elements[index],
                isDeleted: true,
                version: record.version,
                versionNonce: record.nonce,
              }
            : null
          : ({ ...record.element } as El);
        if (!next) {
          continue;
        }
        if (index >= 0) {
          this.elements[index] = next as El;
        } else {
          this.elements.push(next as El);
        }
      }
    },
    bumpAbove: (element, version) => {
      Object.assign(element, { version: version + 1, versionNonce: nonce++ });
    },
  };

  persistence: BoardPersistence = {
    write: async (_, records, cursor) => {
      for (const { element, acked } of records) {
        this.disk.set(element.id, { element, acked });
      }
      this.diskCursor = cursor;
    },
  };

  transport: BoardTransport = {
    subscribe: (_, since, { onRecords }) => {
      const listener = {
        delay: () => (this.online ? this.latency() : 1e9),
        push: (records: RemoteRecord[]) => onRecords(records, true),
      };
      setTimeout(() => {
        onRecords(
          [...this.cloud.docs.values()].filter(
            (record) => since === null || record.serverTime > since,
          ),
          true,
        );
        this.cloud.listeners.add(listener);
      }, this.latency());
      return () => this.cloud.listeners.delete(listener);
    },
    commit: (_, elements) => {
      const copy = elements.map((element) => ({ ...element }));
      return new Promise((resolve, reject) => {
        const error = this.failNext?.();
        setTimeout(() => {
          if (error) {
            return reject(error);
          }
          this.cloud.store(copy as ExcalidrawElement[]);
          setTimeout(
            () => resolve({ bytes: copy.length * 300 }),
            this.latency(),
          );
        }, this.latency());
      });
    },
    isPermanentError: (error: any) => error.message === "permanent",
  };

  start(snapshot?: Partial<BoardSnapshot>) {
    this.engine = new BoardSyncEngine({
      boardId: "b",
      scene: this.scene,
      persistence: this.persistence,
      snapshot,
      onStatus: (status) => (this.status = status),
    });
    return this;
  }

  connect() {
    this.engine.connect(this.transport);
    return this;
  }

  edit(id: string, props: Partial<El>) {
    const element = this.elements.find((e) => e.id === id)!;
    Object.assign(element, props, {
      version: element.version + 1,
      versionNonce: Math.floor(Math.random() * 1e9),
    });
    this.engine.noteChange();
  }

  add(element: El) {
    this.elements.push(element);
    this.engine.noteChange();
  }

  get(id: string) {
    return this.elements.find((e) => e.id === id);
  }

  view() {
    return JSON.stringify(
      this.elements
        .filter((e) => !e.isDeleted)
        .map((e) => [e.id, e.x, e.y, e.version, e.versionNonce])
        .sort(),
    );
  }
}

/** mulberry32 */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const settle = (ms = 5000) => vi.advanceTimersByTimeAsync(ms);

describe("BoardSyncEngine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("orders edits like the editor does", () => {
    expect(isNewer([2, 5], [1, 1])).toBe(true);
    expect(isNewer([2, 5], [2, 9])).toBe(true);
    expect(isNewer([2, 9], [2, 5])).toBe(false);
    expect(isNewer([2, 5], [2, 5])).toBe(false);
  });

  it("shows one client's drawing to the other within half a second", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    await settle(200);
    a.add(makeElement("rect", { x: 5 }));
    await settle(500);
    expect(b.get("rect")?.x).toBe(5);
    b.edit("rect", { x: 50 });
    await settle(500);
    expect(a.get("rect")?.x).toBe(50);
    expect(a.status?.state).toBe("synced");
  });

  it("streams while someone keeps drawing instead of waiting for a pause", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    a.add(makeElement("line"));
    await settle(300);
    const seen = new Set<number>();
    for (let i = 1; i <= 60; i++) {
      a.edit("line", { x: i });
      await settle(33);
      seen.add(b.get("line")!.x);
    }
    expect(seen.size).toBeGreaterThan(6);
    // …without sending every single frame
    expect(cloud.writes).toBeLessThan(20);
  });

  it("sends far less while nobody is watching", async () => {
    const draw = async (watched: boolean) => {
      const cloud = new FakeCloud();
      const a = new Client(cloud).start().connect();
      a.engine.setWatched(watched);
      await settle(200);
      a.add(makeElement("stroke"));
      for (let i = 0; i < 100; i++) {
        a.edit("stroke", { width: 10 + i });
        await settle(30);
      }
      await settle(3000);
      expect(cloud.docs.get("stroke")?.version).toBe(a.get("stroke")?.version);
      return cloud.writes;
    };
    expect(await draw(true)).toBeGreaterThan(10);
    expect(await draw(false)).toBeLessThanOrEqual(3);
  });

  it("hurries once somebody starts watching, or the page may close", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    a.engine.setWatched(false);
    await settle(200);

    a.add(makeElement("one"));
    await settle(300);
    expect(cloud.writes).toBe(0);
    // and says so
    expect(a.status).toMatchObject({ state: "syncing", pending: 1 });
    a.engine.setWatched(true);
    await settle(100);
    expect(cloud.writes).toBe(1);
    expect(a.status).toMatchObject({ state: "synced", pending: 0 });

    a.engine.setWatched(false);
    a.add(makeElement("two"));
    a.engine.sendNow();
    await settle(100);
    expect(cloud.writes).toBe(2);
  });

  it("sends only the elements that changed", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    for (let i = 0; i < 300; i++) {
      a.add(makeElement(`e${i}`));
    }
    await settle();
    expect(cloud.writes).toBe(300);
    a.edit("e7", { x: 1 });
    await settle();
    expect(cloud.writes).toBe(301);
  });

  it("doesn't echo received changes back", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    await settle(200);
    a.add(makeElement("rect"));
    await settle();
    expect(b.get("rect")).toBeTruthy();
    expect(cloud.writes).toBe(1);
  });

  it("merges edits to different elements made at the same time", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    a.add(makeElement("one"));
    a.add(makeElement("two"));
    await settle();
    a.edit("one", { x: 111 });
    b.edit("two", { x: 222 });
    await settle();
    for (const client of [a, b]) {
      expect(client.get("one")?.x).toBe(111);
      expect(client.get("two")?.x).toBe(222);
    }
  });

  it("converges when a slow, older write lands on top of a newer one", async () => {
    const cloud = new FakeCloud();
    const slow = new Client(cloud, () => 400).start().connect();
    const fast = new Client(cloud, () => 5).start().connect();
    slow.add(makeElement("rect"));
    await settle();
    slow.edit("rect", { x: 1 });
    await settle(60);
    fast.edit("rect", { x: 2 });
    fast.edit("rect", { x: 3 });
    fast.edit("rect", { x: 4 });
    await settle(20000);
    expect(slow.view()).toBe(fast.view());
    expect(slow.get("rect")?.x).toBe(4);
    expect(cloud.docs.get("rect")?.version).toBe(slow.get("rect")?.version);
  });

  it("keeps working offline and catches up afterwards", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    await settle();
    a.engine.disconnect();
    a.add(makeElement("offline"));
    await settle();
    expect(b.get("offline")).toBeUndefined();
    expect(a.disk.has("offline")).toBe(true);
    a.connect();
    await settle();
    expect(b.get("offline")).toBeTruthy();
  });

  it("resumes from disk, sending what was never confirmed", async () => {
    const cloud = new FakeCloud();
    const first = new Client(cloud).start().connect();
    first.add(makeElement("sent"));
    await settle();
    first.engine.disconnect();
    first.add(makeElement("unsent"));
    first.edit("sent", { x: 9 });
    await settle();
    expect(first.diskCursor).not.toBeNull();

    const reopened = new Client(cloud);
    reopened.elements = [...first.disk.values()].map(
      ({ element }) => ({ ...element } as El),
    );
    reopened
      .start({
        acked: new Map(
          [...first.disk].flatMap(([id, { acked }]) =>
            acked ? [[id, acked]] : [],
          ),
        ),
        persisted: new Map(
          [...first.disk].map(([id, { element }]) => [
            id,
            [element.version, element.versionNonce],
          ]),
        ),
        cursor: first.diskCursor,
      })
      .connect();
    const before = cloud.writes;
    await settle();
    expect(cloud.writes - before).toBe(2);
    expect(cloud.docs.get("sent")?.element?.x).toBe(9);
    expect(cloud.docs.has("unsent")).toBe(true);
  });

  it("propagates deletion, and undoing it", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    a.add(makeElement("rect"));
    await settle();
    a.edit("rect", { isDeleted: true } as Partial<El>);
    await settle();
    expect(b.get("rect")?.isDeleted).toBe(true);
    a.edit("rect", { isDeleted: false } as Partial<El>);
    await settle();
    expect(b.get("rect")?.isDeleted).toBe(false);
  });

  it("doesn't disturb an element being edited, and lets that edit win", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    a.add(makeElement("text"));
    await settle();
    a.busy.add("text");
    b.edit("text", { x: 1 });
    b.edit("text", { x: 2 });
    b.edit("text", { x: 3 });
    await settle();
    expect(a.get("text")?.x).toBe(0);
    a.edit("text", { x: 99 });
    a.busy.clear();
    a.engine.noteChange();
    await settle();
    expect(a.get("text")?.x).toBe(99);
    expect(b.get("text")?.x).toBe(99);
  });

  it("takes the remote edit if the local one came to nothing", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    a.add(makeElement("text"));
    await settle();
    a.busy.add("text");
    b.edit("text", { x: 3 });
    await settle();
    a.busy.clear();
    a.engine.noteChange();
    await settle();
    expect(a.get("text")?.x).toBe(3);
  });

  it("retries after an error without losing anything", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    await settle(200);
    let failures = 3;
    a.failNext = () => (failures-- > 0 ? new Error("unavailable") : null);
    a.add(makeElement("rect"));
    await settle(500);
    expect(a.status?.state).toBe("error");
    expect(a.status?.pending).toBe(1);
    await settle(30000);
    expect(a.status?.state).toBe("synced");
    expect(cloud.docs.has("rect")).toBe(true);
  });

  it("isolates an element the server refuses", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start();
    const commit = a.transport.commit;
    a.transport.commit = (board, elements) =>
      elements.some((element) => element.id === "bad")
        ? Promise.reject(new Error("permanent"))
        : commit(board, elements);
    a.connect();
    for (const id of ["a", "b", "bad", "c", "d"]) {
      a.add(makeElement(id));
    }
    await settle();
    expect([...cloud.docs.keys()].sort()).toEqual(["a", "b", "c", "d"]);
    expect(a.status?.state).toBe("synced");
  });

  it("splits a big first upload into batches", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start();
    const spy = vi.spyOn(a.transport, "commit");
    for (let i = 0; i < 1000; i++) {
      a.elements.push(makeElement(`e${i}`));
    }
    a.connect();
    await settle(20000);
    expect(cloud.docs.size).toBe(1000);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("drops elements the server cleaned up long ago", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud);
    const old = makeElement("old");
    a.elements = [old];
    a.start({
      acked: new Map([["old", [old.version, old.versionNonce]]]),
      persisted: new Map([["old", [old.version, old.versionNonce]]]),
      cursor: null,
    }).connect();
    await settle();
    expect(a.get("old")?.isDeleted).toBe(true);
    expect(cloud.writes).toBe(0);
  });

  it("lets the tab that made a change send it", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    await settle(200);
    const element = makeElement("rect");
    a.add(element);
    b.engine.receiveFromPeer([{ ...element }]);
    expect(b.get("rect")).toBeTruthy();
    await settle(20000);
    expect(cloud.writes).toBe(1);
  });

  it("sends another tab's change itself if that tab went away", async () => {
    const cloud = new FakeCloud();
    const b = new Client(cloud).start().connect();
    await settle(200);
    b.engine.receiveFromPeer([makeElement("orphan")]);
    await settle(20000);
    expect(cloud.docs.has("orphan")).toBe(true);
  });

  it("ignores what an earlier stream still delivers after reconnecting", async () => {
    const since: (number | null)[] = [];
    const streams: ((records: RemoteRecord[], complete: boolean) => void)[] =
      [];
    const client = new Client(new FakeCloud());
    client.transport.subscribe = (_, cursor, { onRecords }) => {
      since.push(cursor);
      streams.push(onRecords);
      return () => {};
    };
    const record = (id: string, serverTime: number): RemoteRecord => {
      const element = makeElement(id);
      return {
        id,
        version: element.version,
        nonce: element.versionNonce,
        deleted: false,
        element,
        serverTime,
      };
    };
    client.start().connect();
    streams[0]([record("a", 10)], true);
    client.engine.disconnect();
    client.connect();
    streams[0]([record("c", 30)], true);
    client.engine.disconnect();
    client.connect();
    // 30 would skip whatever was stored between 10 and 30
    expect(since).toEqual([null, 10, 10]);
  });

  it("asks again for a change that was waiting when the page closed", async () => {
    const cloud = new FakeCloud();
    const a = new Client(cloud).start().connect();
    const b = new Client(cloud).start().connect();
    await settle();
    a.add(makeElement("a", { x: 1 }));
    await settle();
    b.busy.add("a");
    a.edit("a", { x: 2 });
    await settle();
    expect(b.get("a")!.x).toBe(1);
    await b.engine.flushLocal();
    b.engine.disconnect();

    const reopened = new Client(cloud);
    reopened.elements = [...b.disk.values()].map(
      ({ element }) => ({ ...element } as El),
    );
    reopened
      .start({
        acked: new Map([...b.disk].map(([id, { acked }]) => [id, acked])),
        cursor: b.diskCursor,
      })
      .connect();
    await settle();
    expect(reopened.get("a")!.x).toBe(2);
  });

  it("converges under random edits, latency and disconnects", async () => {
    // seeded, so that a failure can be repeated: SYNC_SEED=<seed> yarn test:app
    const first = Number(process.env.SYNC_SEED ?? 1);
    const rounds = Number(process.env.SYNC_ROUNDS ?? 15);
    for (let round = first; round < first + rounds; round++) {
      vi.spyOn(Math, "random").mockImplementation(seeded(round));
      const cloud = new FakeCloud();
      const clients = [30, 90, 250].map((base) =>
        new Client(cloud, () => base * (0.5 + Math.random())).start().connect(),
      );
      await settle(1000);
      for (let step = 0; step < 120; step++) {
        const client = clients[Math.floor(Math.random() * clients.length)];
        const roll = Math.random();
        const alive = client.elements.filter((e) => !e.isDeleted);
        if (roll < 0.25 || !alive.length) {
          client.add(makeElement(`r${round}s${step}`, { x: step }));
        } else {
          const target = alive[Math.floor(Math.random() * alive.length)];
          if (roll < 0.85) {
            client.edit(target.id, { x: Math.random() });
          } else if (roll < 0.93) {
            client.edit(target.id, { isDeleted: true } as Partial<El>);
          } else {
            client.engine.disconnect();
            setTimeout(() => client.connect(), 700);
          }
        }
        await settle(Math.random() * 120);
      }
      await settle(30000);
      expect(clients[1].view(), `seed ${round}`).toBe(clients[0].view());
      expect(clients[2].view(), `seed ${round}`).toBe(clients[0].view());
      for (const element of clients[0].elements) {
        if (element.isDeleted && !cloud.docs.has(element.id)) {
          // drawn and deleted before it was ever sent: nobody needs to know
          continue;
        }
        expect(cloud.docs.get(element.id)?.version).toBe(element.version);
      }
    }
  }, 30000);
});
