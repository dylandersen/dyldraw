import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { restoreElements } from "@excalidraw/excalidraw/data/restore";

import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";

import { desktopStore } from "../desktop/store";
import { localStore, writeJournal } from "../workspace/localStore";

import { fakeNative } from "./fakeNative";

import type { LocalBoard } from "../workspace/types";

const DAY = 24 * 60 * 60 * 1000;

const createBoard = (id: string, props: Partial<LocalBoard> = {}) =>
  ({
    id,
    name: "Größe & 日本 🎨",
    trashedAt: null,
    dirty: ["name"],
    ...props,
  } as LocalBoard);

const rectangle = (id: string, props: Partial<ExcalidrawElement> = {}) => ({
  ...API.createElement({ type: "rectangle", id }),
  ...props,
});

// the same promises, wherever it is kept
describe.each([
  ["in the browser", localStore],
  ["in the Mac app", desktopStore],
])("what's on this device, %s", (_, localStore) => {
  beforeAll(() => void fakeNative());
  afterEach(() => localStorage.clear());

  const store = (
    boardId: string,
    elements: readonly ExcalidrawElement[],
    cursor: number | null = null,
  ) =>
    localStore.writeElements(
      boardId,
      elements.map((element) => ({ element, acked: null })),
      cursor,
    );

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

  it("has nothing for a board it doesn't know", async () => {
    expect(await localStore.loadScene("unknown")).toEqual({
      elements: [],
      acked: new Map(),
      persisted: new Map(),
      cursor: null,
    });
    expect(await localStore.listVersions("unknown")).toEqual([]);
    expect(await localStore.get("unknown")).toBeUndefined();
  });

  it("knows what the cloud has, and how far it got", async () => {
    const one = rectangle("one", { version: 5, versionNonce: 7 });
    await localStore.writeElements(
      "synced",
      [
        { element: one, acked: [4, 3] },
        { element: rectangle("two"), acked: null },
      ],
      1234,
    );
    // nothing new about that
    await store("synced", [rectangle("three")]);

    const scene = await localStore.loadScene("synced");
    expect(scene.cursor).toBe(1234);
    expect(scene.acked).toEqual(new Map([["one", [4, 3]]]));
    expect(scene.persisted.get("one")).toEqual([5, 7]);
    expect(scene.persisted.size).toBe(3);
  });

  it("replaces elements and leaves the others alone", async () => {
    await store("moved", [rectangle("one", { x: 1 }), rectangle("two")]);
    await store("moved", [rectangle("one", { x: 2, version: 9 })]);
    const { elements } = await localStore.loadScene("moved");
    expect(elements).toHaveLength(2);
    expect(elements.find(({ id }) => id === "one")).toMatchObject({
      x: 2,
      version: 9,
    });
  });

  it("forgets deleted elements once every device can know", async () => {
    const deleted = (id: string, daysAgo: number) =>
      rectangle(id, {
        isDeleted: true,
        updated: Date.now() - daysAgo * DAY,
        version: 2,
        versionNonce: 3,
      });
    await localStore.writeElements(
      "deleted",
      [
        { element: deleted("old", 8), acked: [2, 3] },
        { element: deleted("new", 6), acked: [2, 3] },
        { element: deleted("unsent", 8), acked: [1, 1] },
      ],
      null,
    );
    const read = async () =>
      (await localStore.loadScene("deleted")).elements.map(({ id }) => id);
    expect((await read()).sort()).toEqual(["new", "unsent"]);
    expect((await read()).sort()).toEqual(["new", "unsent"]);
  });

  it("picks up what was drawn at the very last moment", async () => {
    await store("journal", [
      rectangle("one", { x: 1, version: 2 }),
      rectangle("two", { x: 1, version: 5 }),
    ]);
    writeJournal("journal", [
      rectangle("one", { x: 2, version: 3 }),
      rectangle("two", { x: 2, version: 4 }),
      rectangle("three"),
    ]);
    const { elements, persisted } = await localStore.loadScene("journal");
    const x = Object.fromEntries(elements.map(({ id, x }) => [id, x]));
    expect(x).toMatchObject({ one: 2, two: 1, three: expect.anything() });
    // so it's written properly right away
    expect(persisted.get("one")![0]).toBe(2);
    expect(persisted.has("three")).toBe(false);
  });

  it("keeps the list of boards", async () => {
    const [one, two] = [createBoard("b1"), createBoard("b2", { pinned: true })];
    await localStore.putBoards([one, two]);
    await localStore.putBoards([{ ...one, name: "New name" }]);
    const boards = await localStore.loadBoards();
    expect(boards.filter(({ id }) => /^b\d$/.test(id))).toEqual([
      { ...one, name: "New name" },
      two,
    ]);
  });

  it("deletes a board with everything that belongs to it", async () => {
    for (const id of ["gone", "gone-not"]) {
      await localStore.putBoards([createBoard(id)]);
      await store(id, [rectangle(`in-${id}`)], 5);
      await localStore.putVersion({
        boardId: id,
        at: 1,
        device: "d",
        count: 1,
        label: null,
      });
      await localStore.set(`preview:${id}`, "data:");
      writeJournal(id, [rectangle(`late-${id}`)]);
    }
    await localStore.deleteBoard("gone");

    const ids = (await localStore.loadBoards()).map(({ id }) => id);
    expect(ids).not.toContain("gone");
    expect(ids).toContain("gone-not");
    expect(await localStore.loadScene("gone")).toMatchObject({
      elements: [],
      cursor: null,
    });
    expect((await localStore.loadScene("gone-not")).elements).toHaveLength(2);
    expect(await localStore.listVersions("gone")).toEqual([]);
    expect(await localStore.listVersions("gone-not")).toHaveLength(1);
    expect(await localStore.get("preview:gone")).toBeUndefined();
    expect(await localStore.get("preview:gone-not")).toBe("data:");
  });

  it("knows which pictures are needed, also by what can come back", async () => {
    const picture = (id: string, fileId: string | null, isDeleted = false) => ({
      ...API.createElement({ type: "image", id, fileId: fileId as FileId }),
      fileId: fileId as FileId | null,
      isDeleted,
    });
    await store("pictures", [
      picture("i1", "file1"),
      picture("i2", "file2", true),
      picture("i3", "file1"),
      picture("i4", null),
    ]);
    expect(await localStore.getReferencedFileIds()).toEqual(
      new Set(["file1", "file2"]),
    );
  });

  it("finds what's written on each board", async () => {
    await store("texts", [
      API.createElement({ type: "text", id: "t1", text: "Hello Wörld" }),
      {
        ...API.createElement({ type: "frame", id: "t2" }),
        name: "First Slide",
      },
      {
        ...API.createElement({ type: "text", id: "t3", text: "secret" }),
        isDeleted: true,
      },
      rectangle("t4"),
    ]);
    const texts = await localStore.getTexts();
    expect(texts.get("texts")).toContain("hello wörld");
    expect(texts.get("texts")).toContain("first slide");
    expect(texts.get("texts")).not.toContain("secret");
    expect(texts.has("layers")).toBe(false);
  });

  it("keeps versions, with or without the drawing", async () => {
    const data = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256);
    const version = {
      boardId: "versions",
      device: "d",
      count: 3,
      label: "Before lunch",
    };
    await localStore.putVersion({ ...version, at: 2, data });
    await localStore.putVersion({ ...version, at: 1, label: null });
    await localStore.putVersion({ ...version, at: 3 });
    await localStore.deleteVersions("versions", [3]);

    const [one, two, ...rest] = await localStore.listVersions("versions");
    expect(rest).toEqual([]);
    expect(one).toMatchObject({ at: 1, label: null, count: 3 });
    expect(one.data).toBeUndefined();
    expect(two).toMatchObject({ at: 2, label: "Before lunch", device: "d" });
    expect([...two.data!]).toEqual([...data]);
    // when it's sent on
    expect([...{ ...two }.data!]).toEqual([...data]);
  });

  it("keeps all kinds of values", async () => {
    for (const value of [0, false, "", "text", [1, 2], { a: { b: null } }]) {
      await localStore.set("value", value);
      expect(await localStore.get("value")).toEqual(value);
    }
  });
});
