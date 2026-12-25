import fs from "fs";
import path from "path";

import { createPasteEvent } from "@excalidraw/excalidraw/clipboard";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";
import { emit } from "@tauri-apps/api/event";
import { fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";

import ExcalidrawApp from "../App";
import { renderEmbeddable } from "../desktop/LinkCard";
import { MENU } from "../desktop/menu";
import { store } from "../workspace/state";
import { boardsDialogAtom } from "../workspace/ui";
import { workspace } from "../workspace/Workspace";

import { fakeNative } from "./fakeNative";

vi.mock("../desktop/isDesktop", () => ({ IS_DESKTOP: true }));
vi.mock("../workspace/cloud", async () => {
  const { askGoogle } = await import("../desktop/googleSignIn");
  return { signInWithGoogle: askGoogle, subscribeToAuth: () => () => {} };
});

const { h } = window;

let native: ReturnType<typeof fakeNative>;
let opened: {
  files: { name: string; contents: string }[];
  urls: string[];
} = { files: [], urls: [] };

const choose = async (id: string, text?: string | null) => {
  await act(async () => {
    await emit("menu", { id, text });
    // it lets other things make way first
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

const tell = (name: string, payload?: unknown) =>
  act(async () => {
    await emit(name, payload);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const notes = () => h.elements.filter((element) => !element.isDeleted);
const lastMenu = () => native.argsOf("update_menu").at(-1)?.state;

beforeAll(() => {
  document.execCommand = vi.fn();
  native = fakeNative();
  native.answers.take_opened = () => {
    const now = opened;
    opened = { files: [], urls: [] };
    return now;
  };
});

beforeEach(async () => {
  native.calls.length = 0;
  await render(<ExcalidrawApp />);
  await waitFor(() => expect(h.state.isLoading).toBe(false));
  // it's listening
  await waitFor(() => expect(native.argsOf("take_opened")).toHaveLength(1), {
    timeout: 5000,
  });
});

describe("the Mac app", () => {
  it("starts with a board, and keeps it on the Mac", async () => {
    expect(workspace.current).not.toBeNull();
    await waitFor(() => {
      const marks = native.argsOf("startup_mark").map(({ name }) => name);
      expect(marks).toEqual(["boards loaded", "scene on canvas"]);
      expect(native.boards.size).toBe(1);
    });
    expect(native.argsOf("set_theme").at(-1)).toEqual({ theme: "system" });
  });

  it("has something to do for each item in the menu bar", () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "../../desktop/src-tauri/src/menu.rs"),
      "utf8",
    );
    const ids = [...source.matchAll(/\b(?:item|check)\(\s*"([\w:-]+)"/g)]
      .map(([, id]) => id)
      // these don't get to the page
      .filter((id) => id !== "new-window" && id !== "website");
    expect(ids.length).toBeGreaterThan(30);
    expect(Object.keys(MENU).sort()).toEqual(ids.sort());
  });

  it("makes boards and switches between them", async () => {
    const first = workspace.current!;
    await choose("new-board");
    await waitFor(() => expect(workspace.current!.id).not.toBe(first.id));
    await waitFor(() =>
      expect(lastMenu()).toMatchObject({
        theme: "system",
        isMapOpen: false,
        isSignedIn: false,
        title: workspace.current!.name,
        recent: [{ id: first.id, name: first.name }],
      }),
    );
    await choose(`open-board:${first.id}`);
    await waitFor(() => expect(workspace.current!.id).toBe(first.id));
  });

  it("puts things on the canvas and takes them back", async () => {
    const before = notes().length;
    await choose("sticky-note");
    await waitFor(() => expect(notes().length).toBeGreaterThan(before));
    // writing on it ends
    await choose("find");
    expect(h.state.openSidebar).toMatchObject({ tab: "search" });
    (document.activeElement as HTMLElement).blur();

    const after = notes().length;
    await choose("undo");
    expect(notes().length).toBeLessThan(after);
    await choose("redo");
    expect(notes().length).toBe(after);
    expect(document.execCommand).not.toHaveBeenCalled();
  });

  it("leaves the canvas alone while someone is writing", async () => {
    const input = document.createElement("input");
    input.type = "email";
    document.body.appendChild(input);
    input.focus();
    const count = notes().length;
    await choose("undo");
    expect(document.execCommand).toHaveBeenCalledWith("undo");
    expect(notes()).toHaveLength(count);
    input.remove();
  });

  it("adds nothing in view mode", async () => {
    const count = notes().length;
    API.setAppState({ viewModeEnabled: true });
    await choose("table");
    expect(notes()).toHaveLength(count);
    expect(h.state.toast?.message).toBe("Leave view mode to add something");
    API.setAppState({ viewModeEnabled: false });
    await choose("table");
    expect(notes().length).toBeGreaterThan(count);
  });

  it("closes what's open before it opens something else", async () => {
    await choose("all-boards");
    expect(store.get(boardsDialogAtom)).toBe("boards");
    await choose("command-palette");
    expect(store.get(boardsDialogAtom)).toBeNull();
    expect(h.state.openDialog?.name).toBe("commandPalette");
    // the same again closes it
    await choose("command-palette");
    expect(h.state.openDialog).toBeNull();
  });

  it("zooms, shows the map and changes the theme", async () => {
    const zoom = h.state.zoom.value;
    await choose("zoom-in");
    expect(h.state.zoom.value).toBeGreaterThan(zoom);
    await choose("zoom-reset");
    expect(h.state.zoom.value).toBe(1);

    await choose("map");
    await choose("theme:dark");
    expect(h.state.theme).toBe("dark");
    expect(native.argsOf("set_theme").at(-1)).toEqual({ theme: "dark" });
    await waitFor(() =>
      expect(lastMenu()).toMatchObject({ theme: "dark", isMapOpen: true }),
    );
    await choose("map");
    await choose("theme:system");
  });

  it("leaves the menu bar its shortcuts", () => {
    const seen = vi.fn();
    document.addEventListener("keydown", seen);
    const press = (init: KeyboardEventInit) =>
      fireEvent.keyDown(document.body, { bubbles: true, ...init });
    // `true` means that nobody prevented it, so the menu gets it
    expect(press({ key: "p", metaKey: true })).toBe(true);
    expect(press({ key: "n", metaKey: true })).toBe(true);
    expect(press({ key: "S", metaKey: true, shiftKey: true })).toBe(true);
    expect(press({ key: "f", metaKey: true, ctrlKey: true })).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    document.removeEventListener("keydown", seen);
  });

  it("opens links from the clipboard", async () => {
    const [target] = [...native.boards.keys()].filter(
      (id) => id !== workspace.current!.id,
    );
    await choose("open-link", `https://dyldraw.com/#board=${target}`);
    await waitFor(() => expect(workspace.current!.id).toBe(target));

    for (const text of [null, "https://example.com/#board=1", "hello"]) {
      API.setAppState({ toast: null });
      await choose("open-link", text);
      expect(h.state.toast?.message).toBe(
        "There's no link to a drawing on the clipboard",
      );
    }
    expect(workspace.current!.id).toBe(target);
  });

  it("opens a link that's pasted on the canvas", async () => {
    const [target] = [...native.boards.keys()].filter(
      (id) => id !== workspace.current!.id,
    );
    const texts = () => notes().filter(({ type }) => type === "text").length;
    API.setSelectedElements([]);
    document.elementFromPoint = () => document.querySelector("canvas");
    const paste = (text: string) => {
      document.querySelector<HTMLElement>(".excalidraw-container")!.focus();
      document.dispatchEvent(
        createPasteEvent({ types: { "text/plain": text } }),
      );
    };
    paste(`https://dyldraw.com/#board=${target}`);
    await waitFor(() => expect(workspace.current!.id).toBe(target));
    const count = texts();

    // with words around it, it's a text
    paste(`look: https://dyldraw.com/#board=${target}`);
    await waitFor(() => expect(texts()).toBe(count + 1));
  });

  it("opens links with the address of the app", async () => {
    const [target] = [...native.boards.keys()].filter(
      (id) => id !== workspace.current!.id,
    );
    opened.urls = [`dyldraw://open/#board=${target}`];
    await tell("opened");
    await waitFor(() => expect(workspace.current!.id).toBe(target));
  });

  it("opens files from the Finder", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const drawing = JSON.stringify({
      type: "excalidraw",
      elements: [API.createElement({ type: "rectangle", id: "in-file" })],
      appState: {},
    });
    opened.files = [
      { name: "Plans.excalidraw", contents: drawing },
      { name: "broken.excalidraw", contents: "{" },
    ];
    await tell("opened");
    await waitFor(() => expect(workspace.current!.name).toBe("Plans"));
    expect(h.elements.map(({ id }) => id)).toEqual(["in-file"]);
    await waitFor(() =>
      expect(h.state.toast?.message).toBe(
        `"broken.excalidraw" isn't a Dyldraw or Excalidraw drawing`,
      ),
    );
    vi.restoreAllMocks();
  });

  it("signs in with Google in the browser", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let fail: (reason: string) => void = () => {};
    native.answers.google_sign_in = () =>
      new Promise((_, reject) => (fail = reject));
    native.answers.cancel_google_sign_in = () => fail("canceled");

    await choose("account");
    const google = await screen.findByText("Continue with Google");
    fireEvent.click(google);
    await screen.findByText("Sign in on the page that opened");
    expect(google).toHaveTextContent("Waiting for your browser…");

    fireEvent.click(screen.getByText("Cancel"));
    await waitFor(() =>
      expect(google).toHaveTextContent("Continue with Google"),
    );
    expect(
      document.querySelector(".auth-dialog__message.error"),
    ).toBeEmptyDOMElement();

    fireEvent.click(google);
    await screen.findByText("Sign in on the page that opened");
    fail("timeout");
    await screen.findByText(/Nothing came back from your browser/);

    // closing the dialog is enough
    fireEvent.click(google);
    await screen.findByText("Sign in on the page that opened");
    native.calls.length = 0;
    await choose("new-from-template");
    expect(native.argsOf("cancel_google_sign_in")).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it("writes everything before it closes", async () => {
    API.setElements([
      ...h.elements,
      API.createElement({ type: "ellipse", id: "last-moment" }),
    ]);
    await tell("flush");
    await waitFor(() => expect(native.argsOf("flushed")).toHaveLength(1));
    const rows = native.elements.get(workspace.current!.id)!;
    expect([...rows.keys()]).toContain("last-moment");
    const last = native.calls.map(({ command }) => command);
    expect(last.lastIndexOf("store_write_elements")).toBeLessThan(
      last.indexOf("flushed"),
    );
  });

  it("answers even if it can't write", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    native.failing.add("store_write_elements");
    API.setElements([
      ...h.elements,
      API.createElement({ type: "diamond", id: "too-late" }),
    ]);
    await tell("flush");
    await waitFor(() => expect(native.argsOf("flushed")).toHaveLength(1));
    await waitFor(() =>
      expect(h.state.toast?.message).toContain("Make some room"),
    );
    native.failing.clear();
    vi.restoreAllMocks();
  });

  it("knows when it fills the screen", async () => {
    await tell("fullscreen", { on: true });
    expect(document.documentElement).toHaveAttribute("data-fullscreen");
    await tell("fullscreen", { on: false });
    expect(document.documentElement).not.toHaveAttribute("data-fullscreen");
  });

  it("tells other windows which board is open here", async () => {
    const other = new BroadcastChannel("dyldraw");
    const heard: any[] = [];
    other.onmessage = ({ data }) => heard.push(data);
    other.postMessage({ type: "what's open?" });
    await waitFor(() =>
      expect(heard).toContainEqual({
        type: "open",
        boardId: workspace.current!.id,
      }),
    );
    other.close();
  });

  it("shows a link where a post would need a script", () => {
    const show = (link: string) =>
      renderEmbeddable({ type: "embeddable", link } as any);
    expect(show("https://x.com/someone/status/1234567890")).not.toBeNull();
    expect(show("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
  });
});
