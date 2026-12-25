import { ELEMENT_LINK_KEY } from "@excalidraw/common";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { getBoardIdFromUrl, workspace } from "../workspace/Workspace";

import { call } from "./native";

/** Where others open what this app links to. */
export const PUBLIC_URL = "https://dyldraw.com/";
const PUBLIC_HOSTS = ["dyldraw.com", "www.dyldraw.com"];

/** what the app follows, see workspace/links.ts */
const TARGET = /^#(board|room|json|url|addLibrary)=./;

/**
 * The part of a link that the app can follow by itself: `#board=…` in
 * `https://dyldraw.com/#board=…` or `dyldraw://open/#board=…`. `null` for
 * everything else, which belongs in the browser.
 */
export const getTarget = (link: string) => {
  try {
    const { protocol, host, hash } = new URL(link.trim());
    const isOurs =
      protocol === "dyldraw:" ||
      (protocol === "https:" && PUBLIC_HOSTS.includes(host));
    return isOurs && TARGET.test(hash) ? hash : null;
  } catch {
    return null;
  }
};

const isShapeLink = (link: string) =>
  new URL(link.trim()).searchParams.has(ELEMENT_LINK_KEY);

/** @returns false if the link isn't for this app */
export const followInApp = async (
  link: string,
  api: ExcalidrawImperativeAPI,
) => {
  const target = getTarget(link);
  if (!target) {
    return false;
  }
  if (isShapeLink(link)) {
    const boardId = getBoardIdFromUrl(target);
    if (boardId && boardId !== workspace.current?.id) {
      if (!workspace.hasBoard(boardId)) {
        api.setToast({ message: "That board isn't in your account" });
        return true;
      }
      await workspace.openBoard(boardId);
    }
    api.scrollToContent(link, { animate: true });
  } else {
    // the app listens to its address
    window.location.hash = target;
  }
  return true;
};

/** Someone clicked a link on the canvas. */
export const openLink = async (link: string, api: ExcalidrawImperativeAPI) => {
  if (await followInApp(link, api)) {
    return;
  }
  try {
    await call("open_external", { url: link });
  } catch (error) {
    console.warn(error);
    api.setToast({ message: "Dyldraw can't open links of this kind" });
  }
};

/**
 * A pasted link to a board or a drawing opens it, like in the address field of
 * a browser. One to a shape is something to put on the canvas.
 */
export const openPastedLink = (
  text: string | undefined,
  api: ExcalidrawImperativeAPI,
) => {
  const link = text?.trim();
  if (!link || !getTarget(link) || isShapeLink(link)) {
    return false;
  }
  void followInApp(link, api);
  return true;
};
