import {
  getPublicHref,
  isLocalLink,
  setPublicUrl,
  toValidURL,
} from "@excalidraw/common";
import {
  defaultGetElementLinkFromSelection,
  isElementLink,
} from "@excalidraw/element";

import { PUBLIC_URL, getTarget } from "../desktop/links";

describe("links the Mac app opens by itself", () => {
  it.each([
    ["https://dyldraw.com/#board=a-b_1", "#board=a-b_1"],
    ["  https://dyldraw.com/#room=1,2\n", "#room=1,2"],
    ["https://www.dyldraw.com/#json=1,2", "#json=1,2"],
    ["https://dyldraw.com/?element=x#board=1", "#board=1"],
    ["dyldraw://open/#board=1", "#board=1"],
    ["dyldraw://open#url=https%3A%2F%2Fa.b", "#url=https%3A%2F%2Fa.b"],
    [
      "dyldraw://open/#addLibrary=https%3A%2F%2Fa.b&token=t",
      "#addLibrary=https%3A%2F%2Fa.b&token=t",
    ],
  ])("%s", (link, target) => {
    expect(getTarget(link)).toBe(target);
  });

  it.each([
    "https://dyldraw.com/",
    "https://dyldraw.com/#",
    "https://dyldraw.com/#board=",
    "https://dyldraw.com/#about",
    "http://dyldraw.com/#board=1",
    "https://dyldraw.com.evil.com/#board=1",
    "https://evil.com/#board=1",
    "https://evil.com/?dyldraw.com/#room=1,2",
    "file:///dyldraw.com/#board=1",
    "look: https://dyldraw.com/#board=1",
    "dyldraw://open/",
    "board=1",
    "",
  ])("not %s", (link) => {
    expect(getTarget(link)).toBeNull();
  });
});

describe("links to the Mac app", () => {
  beforeEach(() => {
    setPublicUrl(PUBLIC_URL);
    window.history.replaceState({}, "", "/#board=1");
  });
  afterEach(() => {
    setPublicUrl(null);
    window.history.replaceState({}, "", "/");
  });

  it("are for the address others can open", () => {
    expect(getPublicHref()).toBe("https://dyldraw.com/#board=1");
    expect(defaultGetElementLinkFromSelection("shape", "element")).toBe(
      "https://dyldraw.com/?element=shape#board=1",
    );
    expect(toValidURL("/#board=2")).toBe("https://dyldraw.com/#board=2");
  });

  it("are recognized", () => {
    expect(isElementLink("https://dyldraw.com/?element=shape")).toBe(true);
    expect(isElementLink("https://example.com/?element=shape")).toBe(false);
    expect(isLocalLink("https://dyldraw.com/#board=1")).toBe(true);
    expect(isLocalLink("https://dyldraw.com.evil.com/")).toBe(false);
  });

  it("are as they were on the web", () => {
    setPublicUrl(null);
    expect(getPublicHref()).toBe(window.location.href);
    expect(isLocalLink("https://dyldraw.com/#board=1")).toBe(false);
    expect(isElementLink("https://dyldraw.com/?element=shape")).toBe(false);
  });
});
