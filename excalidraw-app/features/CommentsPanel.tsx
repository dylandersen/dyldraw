import { useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useAtom, useAtomValue } from "../app-jotai";
import { store } from "../workspace/state";
import { formatAgo } from "../workspace/ui";

import { Avatar, threadsAtom } from "./CommentLayer";
import {
  commentsShownAtom,
  getAuthorName,
  getThreadPosition,
  isPlacingCommentAtom,
  isUnread,
  openThreadAtom,
  seenAtom,
} from "./comments";

import type { Thread } from "./comments";

const CommentsPanel = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const threads = useAtomValue(threadsAtom);
  const seen = useAtomValue(seenAtom);
  const [isShown, setShown] = useAtom(commentsShownAtom);
  const [showsResolved, setShowsResolved] = useState(false);
  const listed = threads
    .filter((thread) => thread.resolved === showsResolved)
    .reverse();
  const resolvedCount = threads.filter((thread) => thread.resolved).length;

  const goTo = (thread: Thread) => {
    const { x, y } = getThreadPosition(
      thread,
      api.getSceneElementsMapIncludingDeleted(),
    );
    const { width, height, zoom, openSidebar } = api.getAppState();
    // on a phone the panel covers what it's about
    if (api.getEditorInterface().formFactor === "phone" && openSidebar) {
      api.toggleSidebar({ name: "default", force: false });
    }
    api.updateScene({
      appState: {
        scrollX: width / zoom.value / 2 - x,
        scrollY: height / zoom.value / 2 - y,
      },
    });
    store.set(openThreadAtom, thread.id);
  };

  return (
    <div className="comments-panel">
      <div className="slides-panel__actions">
        <button
          type="button"
          className="dd-button dd-button--primary"
          onClick={() => {
            if (api.getEditorInterface().formFactor === "phone") {
              api.toggleSidebar({ name: "default", force: false });
            }
            store.set(isPlacingCommentAtom, true);
          }}
        >
          Add comment
        </button>
        <button
          type="button"
          className="dd-button"
          onClick={() => setShown(!isShown)}
        >
          {isShown ? "Hide pins" : "Show pins"}
        </button>
      </div>
      {listed.length ? (
        <ol className="comments-panel__list">
          {listed.map((thread) => {
            const [first] = thread.messages;
            const answers = thread.messages.length - 1;
            return (
              <li key={thread.id}>
                <button type="button" onClick={() => goTo(thread)}>
                  <Avatar message={first} />
                  <span>
                    <strong>{getAuthorName(first)}</strong>{" "}
                    <small>{formatAgo(first.at)}</small>
                    <span className="comments-panel__text">{first.text}</span>
                    {(answers > 0 || isUnread(thread, seen)) && (
                      <small>
                        {answers > 0 &&
                          `${answers} ${answers === 1 ? "answer" : "answers"}`}
                        {isUnread(thread, seen) && <b> New</b>}
                      </small>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="slides-panel__empty">
          {showsResolved
            ? "Nothing is resolved yet."
            : "Say something about a part of the board. Press C, then press where it goes. Everyone on the board can read it and answer."}
        </p>
      )}
      {(resolvedCount > 0 || showsResolved) && (
        <button
          type="button"
          className="dd-button"
          onClick={() => setShowsResolved(!showsResolved)}
        >
          {showsResolved
            ? "Show open comments"
            : `Show resolved (${resolvedCount})`}
        </button>
      )}
    </div>
  );
};

export default CommentsPanel;
