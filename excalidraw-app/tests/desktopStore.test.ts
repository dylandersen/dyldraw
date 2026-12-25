import { API } from "@excalidraw/excalidraw/tests/helpers/api";

import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";

import { libraryStore, pictureStore } from "../desktop/files";
import { desktopStore, settled } from "../desktop/store";

import { fakeNative } from "./fakeNative";

import type { LocalBoard } from "../workspace/types";

let native: ReturnType<typeof fakeNative>;

beforeEach(() => {
  delete window.__DYLDRAW_BOOT__;
  native = fakeNative();
});

const records = (elements: readonly ExcalidrawElement[]) =>
  elements.map((element) => ({ element, acked: null }));

/** about 4 MB */
const bigDrawing = () =>
  Array.from({ length: 200 }, (_, i) =>
    API.createElement({
      type: "text",
      id: `e${String(i).padStart(3, "0")}`,
      text: "x".repeat(10_000),
    }),
  );

describe("writing to the Mac", () => {
  it("does with a single call for nearly everything", async () => {
    const element = API.createElement({ type: "rectangle", id: "one" });
    await desktopStore.writeElements("b", [{ element, acked: [1, 2] }], null);
    expect(native.argsOf("store_write_elements")).toEqual([
      {
        boardId: "b",
        records: [["one", JSON.stringify(element), "[1,2]", null, null]],
        cursor: null,
      },
    ]);
    // also when it's only about how far it got
    await desktopStore.writeElements("b", [], 7);
    expect(native.cursors.get("b")).toBe(7);
  });

  it("hands over a big drawing in parts, and the cursor at the end", async () => {
    const drawing = bigDrawing();
    await desktopStore.writeElements("big", records(drawing), 99);
    const parts = native.argsOf("store_write_elements");
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.map(({ cursor }) => cursor)).toEqual([
      ...parts.slice(1).map(() => null),
      99,
    ]);
    const { elements } = await desktopStore.loadScene("big");
    expect(elements.map(({ id }) => id)).toEqual(drawing.map(({ id }) => id));
  });

  it("stays in order while a big drawing is on its way", async () => {
    const drawing = bigDrawing();
    void desktopStore.writeElements("big", records(drawing), 1);
    const newer = { ...drawing[199], version: 99 };
    void desktopStore.writeElements("big", records([newer]), 2);
    const { elements, cursor } = await desktopStore.loadScene("big");
    expect(elements).toHaveLength(200);
    expect(elements[199].version).toBe(99);
    expect(cursor).toBe(2);
  });

  it("says so when something can't be stored, and goes on", async () => {
    native.failing.add("store_write_elements");
    await expect(
      desktopStore.writeElements("full", records(bigDrawing()), 1),
    ).rejects.toThrow("disk is full");
    expect(native.cursors.has("full")).toBe(false);

    native.failing.clear();
    await desktopStore.writeElements("full", records(bigDrawing()), 1);
    expect(native.elements.get("full")!.size).toBe(200);
  });

  it("survives half an emoji", async () => {
    const element = API.createElement({
      type: "text",
      id: "half",
      text: "ok \ud83d",
    });
    await desktopStore.writeElements("emoji", records([element]), null);
    const { elements } = await desktopStore.loadScene("emoji");
    expect(elements[0]).toMatchObject({ text: "ok \ud83d" });
    expect((await desktopStore.getTexts()).get("emoji")).toBe("ok \ufffd");
  });

  it("tells when everything is stored", async () => {
    void desktopStore.writeElements("late", records(bigDrawing()), 5);
    void desktopStore.set("late", 1);
    await settled();
    expect(native.cursors.get("late")).toBe(5);
    expect(native.kv.get("late")).toBe("1");
  });
});

describe("what was asked for before the app was there", () => {
  const board = { id: "b1", name: "Early" } as LocalBoard;
  const element = API.createElement({ type: "rectangle", id: "early" });

  const boot = (isStale = false) => {
    const close = vi.fn();
    window.__DYLDRAW_BOOT__ = {
      isStale,
      channel: { close } as unknown as BroadcastChannel,
      boards: Promise.resolve([board]),
      scene: {
        boardId: "b1",
        stored: Promise.resolve({
          rows: [{ id: element.id, e: element, a: null }],
          cursor: 3,
        }),
      },
    };
    return close;
  };

  it("is used once", async () => {
    const close = boot();
    expect(await desktopStore.loadBoards()).toEqual([board]);
    expect(await desktopStore.loadScene("b1")).toMatchObject({
      elements: [{ id: "early" }],
      cursor: 3,
    });
    expect(native.calls).toEqual([]);
    expect(close).toHaveBeenCalledOnce();
    expect(window.__DYLDRAW_BOOT__).toBeUndefined();

    expect(await desktopStore.loadBoards()).toEqual([]);
    expect((await desktopStore.loadScene("b1")).elements).toEqual([]);
  });

  it("isn't used for another board", async () => {
    boot();
    expect((await desktopStore.loadScene("b2")).elements).toEqual([]);
    expect((await desktopStore.loadScene("b1")).elements).toEqual([]);
  });

  it("isn't used after another window has written", async () => {
    boot(true);
    expect(await desktopStore.loadBoards()).toEqual([]);
    expect((await desktopStore.loadScene("b1")).elements).toEqual([]);
  });

  it("isn't used after this window has written", async () => {
    boot();
    const newer = API.createElement({ type: "rectangle", id: "newer" });
    await desktopStore.writeElements("b1", records([newer]), null);
    const { elements } = await desktopStore.loadScene("b1");
    expect(elements.map(({ id }) => id)).toEqual(["newer"]);
  });

  it("is asked for again if it failed", async () => {
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    boot();
    const failed = Promise.reject(new Error("locked"));
    failed.catch(() => {});
    window.__DYLDRAW_BOOT__!.boards = failed;
    expect(await desktopStore.loadBoards()).toEqual([]);
    expect(native.argsOf("store_load_boards")).toHaveLength(1);
  });
});

describe("pictures on the Mac", () => {
  const picture = (id: string) =>
    ({
      id: id as FileId,
      mimeType: "image/png",
      dataURL: `data:image/png;base64,${id}`,
      created: 1,
    } as BinaryFileData);
  const DAY = 24 * 60 * 60 * 1000;

  it("come back in order, with gaps", async () => {
    await pictureStore.save("a" as FileId, picture("a"));
    await pictureStore.save("c" as FileId, picture("c"));
    const ids = ["c", "b", "a"] as FileId[];
    expect(await pictureStore.load(ids)).toEqual([
      picture("c"),
      undefined,
      picture("a"),
    ]);
  });

  it("stay while a board uses them, or somebody just did", async () => {
    for (const id of ["used", "recent", "old"]) {
      await pictureStore.save(id as FileId, picture(id));
      native.files.get(id)!.lastRetrieved = Date.now() - 2 * DAY;
    }
    native.files.get("recent")!.lastRetrieved = Date.now() - DAY / 2;
    await pictureStore.tidy(["used"] as FileId[]);
    expect([...native.files.keys()]).toEqual(["used", "recent"]);
  });
});

it("keeps the library on the Mac", async () => {
  expect(await libraryStore.load()).toBeNull();
  await libraryStore.save({ libraryItems: [] });
  expect(await libraryStore.load()).toEqual({ libraryItems: [] });
});
