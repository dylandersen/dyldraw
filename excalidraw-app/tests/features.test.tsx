import { Blob as NodeBlob } from "node:buffer";

import { Excalidraw } from "@excalidraw/excalidraw";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";
import { getCommonBounds } from "@excalidraw/element";

import type { ExcalidrawTextElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import {
  TEXT_CASES,
  countText,
  replaceText,
  tidyUp,
  toggleList,
} from "../features/edit";
import { insertTable } from "../features/tables";
import { TEMPLATES, buildTemplate } from "../features/templates";
import { createZip } from "../features/zip";
import { getAutomaticName } from "../workspace/boardName";
import { gunzipJSON, gzipJSON } from "../workspace/compression";

describe("templates", () => {
  it.each(TEMPLATES.map((template) => [template.id, template] as const))(
    "%s is complete",
    (_, template) => {
      const elements = buildTemplate(template);
      const ids = new Set(elements.map(({ id }) => id));
      expect(elements.length).toBeGreaterThan(2);
      expect(ids.size).toBe(elements.length);
      for (const element of elements) {
        expect([element.x, element.y].every(Number.isFinite)).toBe(true);
        expect(element.width + element.height).toBeGreaterThan(0);
        for (const bound of element.boundElements ?? []) {
          expect(ids).toContain(bound.id);
        }
        if (element.type === "arrow") {
          for (const end of [element.startBinding, element.endBinding]) {
            end && expect(ids).toContain(end.elementId);
          }
        }
      }
    },
  );

  it("have distinct ids", () => {
    expect(new Set(TEMPLATES.map(({ id }) => id)).size).toBe(TEMPLATES.length);
  });
});

describe("files", () => {
  // jsdom's can't be read as a stream
  beforeEach(() => void vi.stubGlobal("Blob", NodeBlob));
  afterEach(() => void vi.unstubAllGlobals());

  it("are zipped with an entry for each", async () => {
    const zip = new DataView(
      await new Response(
        createZip([
          { name: "a.txt", data: "123456789" },
          { name: "ü/日本.txt", data: "héllo" },
        ]),
      ).arrayBuffer(),
    );
    const end = zip.byteLength - 22;
    expect(zip.getUint32(end, true)).toBe(0x06054b50);
    expect(zip.getUint16(end + 10, true)).toBe(2);
    // the directory starts where it says
    expect(zip.getUint32(zip.getUint32(end + 16, true), true)).toBe(0x02014b50);
    // the well-known CRC-32 of "123456789"
    expect(zip.getUint32(14, true)).toBe(0xcbf43926);
  });

  it("are the same after compressing and unpacking", async () => {
    const json = JSON.stringify({ text: "héllo 日本 🎨".repeat(500) });
    const packed = await gzipJSON(json);
    expect(packed.length).toBeLessThan(json.length / 4);
    expect(await gunzipJSON(packed)).toBe(json);
  });
});

describe("board names", () => {
  const text = (value: string, fontSize: number, y = 0) =>
    API.createElement({ type: "text", text: value, fontSize, y });

  it("come from the headline", () => {
    expect(
      getAutomaticName([text("note", 20), text("Roadmap\nfor May", 36)]),
    ).toBe("Roadmap");
    expect(getAutomaticName([text("low", 20, 90), text("top", 20, 5)])).toBe(
      "top",
    );
    expect(getAutomaticName([text("x".repeat(80), 20)])).toHaveLength(48);
  });

  it("are left alone without any text", () => {
    expect(getAutomaticName([])).toBeNull();
    expect(getAutomaticName([text("   ", 20)])).toBeNull();
  });
});

describe("editing", () => {
  let api: ExcalidrawImperativeAPI;

  beforeEach(async () => {
    let received: ExcalidrawImperativeAPI | null = null;
    await render(<Excalidraw excalidrawAPI={(value) => (received = value)} />);
    await waitFor(() => expect(received).not.toBeNull());
    api = received!;
  });

  const texts = () =>
    api
      .getSceneElements()
      .filter((el): el is ExcalidrawTextElement => el.type === "text")
      .map((el) => el.originalText);

  it("changes case", () => {
    expect(TEXT_CASES.title("the lord of the rings")).toBe(
      "The Lord of the Rings",
    );
    expect(TEXT_CASES.sentence("HELLO THERE. BYE")).toBe("Hello there. Bye");
  });

  it("finds and replaces, taking the query literally", () => {
    API.setElements([
      API.createElement({ type: "text", text: "a.b A.B axb" }),
      API.createElement({ type: "text", text: "nothing" }),
    ]);
    expect(countText(api, "a.b")).toBe(2);
    act(() => void replaceText(api, "a.b", "$&"));
    expect(texts()).toEqual(["$& $& axb", "nothing"]);
  });

  it("turns lines into a list and back", () => {
    const element = API.createElement({ type: "text", text: "one\n\ntwo" });
    API.setElements([element]);
    API.setSelectedElements([element]);
    act(() => void toggleList(api, "numbers"));
    expect(texts()).toEqual(["1. one\n\n2. two"]);
    act(() => void toggleList(api, "bullets"));
    expect(texts()).toEqual(["• one\n\n• two"]);
    act(() => void toggleList(api, "bullets"));
    expect(texts()).toEqual(["one\n\ntwo"]);
  });

  it("tidies up without anything overlapping", () => {
    const boxes = [0, 13, 31, 44, 60].map((offset) =>
      API.createElement({
        type: "rectangle",
        x: offset,
        y: offset,
        width: 100,
        height: 60,
      }),
    );
    API.setElements(boxes);
    API.setSelectedElements(boxes);
    act(() => void tidyUp(api));
    const placed = api.getSceneElements();
    for (const a of placed) {
      for (const b of placed) {
        if (a !== b) {
          expect(
            a.x + a.width <= b.x ||
              b.x + b.width <= a.x ||
              a.y + a.height <= b.y ||
              b.y + b.height <= a.y,
          ).toBe(true);
        }
      }
    }
  });

  it("adds things where they cover nothing", () => {
    act(() => void insertTable(api, 2, 2));
    const first = getCommonBounds(api.getSceneElements());
    act(() => void insertTable(api, 2, 2));
    const second = getCommonBounds(api.getSceneElements().slice(4));
    expect(
      first[2] <= second[0] ||
        second[2] <= first[0] ||
        first[3] <= second[1] ||
        second[3] <= first[1],
    ).toBe(true);
  });
});
