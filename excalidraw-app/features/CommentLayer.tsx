import { CloseIcon, TrashIcon } from "@excalidraw/excalidraw/components/icons";
import { getClientColor, getNameInitial } from "@excalidraw/excalidraw/clients";
import {
  KEYS,
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

import type { SocketId } from "@excalidraw/excalidraw/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { atom, useAtom, useAtomValue } from "../app-jotai";
import { checkIcon, restoreIcon } from "../workspace/components/icons";
import { store } from "../workspace/state";
import { formatAgo } from "../workspace/ui";

import {
  addThread,
  answer,
  commentsShownAtom,
  deleteMessage,
  draftAtom,
  getAuthorName,
  getThreadPosition,
  getThreads,
  isMine,
  isPlacingCommentAtom,
  isUnread,
  markSeen,
  moveThread,
  openThreadAtom,
  seenAtom,
  setResolved,
} from "./comments";

import type { Message, Thread } from "./comments";
import type { Point } from "./edit";

type API = ExcalidrawImperativeAPI;

export const threadsAtom = atom<Thread[]>([]);

const CARD_WIDTH = 300;
const DRAG_THRESHOLD = 5;

/** Reads the comments again whenever there are other elements. */
export const useThreads = (api: API) => {
  const [threads, setThreads] = useAtom(threadsAtom);
  useEffect(() => {
    let last: unknown = null;
    let signature = "";
    const read = () => {
      const elements = api.getSceneElements();
      if (elements === last) {
        return;
      }
      last = elements;
      const next = getThreads(elements);
      const nextSignature = JSON.stringify(next);
      if (nextSignature !== signature) {
        signature = nextSignature;
        setThreads(next);
      }
    };
    read();
    return api.onChange(read);
  }, [api, setThreads]);
  return threads;
};

export const Avatar = ({ message }: { message: Message }) => (
  <span
    className="comment-avatar"
    style={{
      background: getClientColor(message.author.id as SocketId, undefined),
    }}
    aria-hidden="true"
  >
    {getNameInitial(message.author.name || getAuthorName(message))}
  </span>
);

const Composer = ({
  label,
  action,
  onSend,
  onLeave,
}: {
  label: string;
  action: string;
  onSend: (text: string) => void;
  onLeave: () => void;
}) => {
  const [text, setText] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const send = () => {
    if (text.trim()) {
      onSend(text);
      setText("");
      // the button that had the focus can't be pressed anymore
      fieldRef.current?.focus();
    }
  };
  return (
    <form
      className="comment-composer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="comment-composer__field" data-text={`${text} `}>
        <textarea
          ref={fieldRef}
          className="dd-input"
          rows={1}
          autoFocus
          placeholder={label}
          aria-label={label}
          enterKeyHint="send"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === KEYS.ESCAPE) {
              onLeave();
            } else if (
              event.key === KEYS.ENTER &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              send();
            }
          }}
        />
      </div>
      <button
        type="submit"
        className="dd-button dd-button--primary"
        disabled={!text.trim()}
      >
        {action}
      </button>
    </form>
  );
};

const Card = ({
  api,
  thread,
  onClose,
}: {
  api: API;
  thread: Thread;
  onClose: () => void;
}) => {
  const listRef = useRef<HTMLOListElement>(null);
  const { length } = thread.messages;

  useEffect(() => {
    markSeen(thread);
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
    // only when there's something new
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.id, length]);

  return (
    <>
      <header>
        <strong>{thread.resolved ? "Resolved" : "Comment"}</strong>
        <button
          type="button"
          onClick={() => {
            setResolved(api, thread.id, !thread.resolved);
            if (!thread.resolved) {
              onClose();
            }
          }}
          title={thread.resolved ? "Open again" : "Resolve"}
          aria-label={thread.resolved ? "Open again" : "Resolve"}
        >
          {thread.resolved ? restoreIcon : checkIcon}
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close"
          aria-label="Close"
        >
          {CloseIcon}
        </button>
      </header>
      <ol ref={listRef}>
        {thread.messages.map((message) => (
          <li key={message.id}>
            <Avatar message={message} />
            <div>
              <strong>{getAuthorName(message)}</strong>{" "}
              <small>{formatAgo(message.at)}</small>
              <p>{message.text}</p>
            </div>
            {isMine(message) && (
              <button
                type="button"
                onClick={() => {
                  deleteMessage(api, thread, message);
                  if (message.id === thread.id) {
                    onClose();
                  }
                }}
                title={
                  message.id === thread.id && length > 1
                    ? "Delete with all answers"
                    : "Delete"
                }
                aria-label="Delete"
              >
                {TrashIcon}
              </button>
            )}
          </li>
        ))}
      </ol>
      <Composer
        label="Answer"
        action="Send"
        onSend={(text) => answer(api, thread, text)}
        onLeave={onClose}
      />
    </>
  );
};

export const toView = (api: API, { x, y }: Point): Point => {
  const appState = api.getAppState();
  const point = sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, appState);
  return {
    x: point.x - appState.offsetLeft,
    y: point.y - appState.offsetTop,
  };
};

const leave = () => store.set(isPlacingCommentAtom, false);

const placeAt = (api: API, at: { clientX: number; clientY: number }) => {
  store.set(draftAtom, viewportCoordsToSceneCoords(at, api.getAppState()));
  leave();
};

/** Covers the canvas while the next press says where the comment goes. */
const Placer = ({ api }: { api: API }) => {
  const pinRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === KEYS.ESCAPE) {
        event.stopPropagation();
        leave();
      } else if (
        event.key === KEYS.ENTER &&
        !(event.target as Element).closest("button")
      ) {
        // without a pointer it goes in the middle
        event.stopPropagation();
        event.preventDefault();
        const { width, height, offsetLeft, offsetTop } = api.getAppState();
        placeAt(api, {
          clientX: offsetLeft + width / 2,
          clientY: offsetTop + height / 2,
        });
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [api]);

  return (
    <div
      className="comment-placer"
      onPointerMove={(event) => {
        const { offsetLeft, offsetTop } = api.getAppState();
        const pin = pinRef.current;
        if (pin && event.pointerType === "mouse") {
          pin.style.transform = `translate(${event.clientX - offsetLeft}px, ${
            event.clientY - offsetTop
          }px)`;
          pin.hidden = false;
        }
      }}
      onWheel={(event) => {
        // looking around for the right spot
        document.querySelector("canvas.interactive")?.dispatchEvent(
          new WheelEvent("wheel", {
            ...(event.nativeEvent as any),
            deltaX: event.deltaX,
            deltaY: event.deltaY,
            clientX: event.clientX,
            clientY: event.clientY,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            bubbles: true,
            cancelable: true,
          }),
        );
      }}
      onClick={(event) => placeAt(api, event)}
    >
      <span className="comment-pin comment-pin--ghost" ref={pinRef} hidden />
      <div className="comment-placer__hint" role="status">
        Press where the comment goes
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            leave();
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

/** Pins on the board, and what's written behind the one that's open. */
export const CommentLayer = ({ api }: { api: API }) => {
  const threads = useThreads(api);
  const isPlacing = useAtomValue(isPlacingCommentAtom);
  const isShown = useAtomValue(commentsShownAtom);
  const seen = useAtomValue(seenAtom);
  const [openId, setOpenId] = useAtom(openThreadAtom);
  const [draft, setDraft] = useAtom(draftAtom);
  const layerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLSpanElement>(null);
  const draggedRef = useRef<string | null>(null);

  const open = threads.find((thread) => thread.id === openId) ?? null;
  const visible = threads.filter(
    (thread) => (isShown && !thread.resolved) || thread.id === openId,
  );

  useEffect(() => {
    const place = () => {
      const layer = layerRef.current;
      if (!layer) {
        return;
      }
      const elements = api.getSceneElementsMapIncludingDeleted();
      let active: Point | null = draft && toView(api, draft);
      for (const thread of visible) {
        const point = toView(api, getThreadPosition(thread, elements));
        if (thread.id === openId) {
          active = point;
        }
        const pin = layer.querySelector<HTMLElement>(
          `[data-thread="${thread.id}"]`,
        );
        if (pin && draggedRef.current !== thread.id) {
          pin.style.transform = `translate(${point.x}px, ${point.y}px)`;
        }
      }
      const pin = draftRef.current;
      if (pin && draft && active) {
        pin.style.transform = `translate(${active.x}px, ${active.y}px)`;
      }
      const card = cardRef.current;
      if (card && active) {
        const { width, height } = api.getAppState();
        const isLeft = active.x + 24 + CARD_WIDTH > width - 12;
        const x = isLeft ? active.x - CARD_WIDTH - 12 : active.x + 40;
        const y = Math.min(
          Math.max(active.y - 32, 64),
          height - card.offsetHeight - 16,
        );
        card.style.setProperty("--x", `${Math.max(12, x)}px`);
        card.style.setProperty("--y", `${Math.max(12, y)}px`);
      }
    };
    place();
    const unsubscribeChange = api.onChange(place);
    const unsubscribeScroll = api.onScrollChange(place);
    return () => {
      unsubscribeChange();
      unsubscribeScroll();
    };
  });

  const close = () => {
    const id = openId;
    setOpenId(null);
    setDraft(null);
    // back to where it was opened from
    layerRef.current
      ?.querySelector<HTMLElement>(`[data-thread="${id}"]`)
      ?.focus({ preventScroll: true });
  };

  const hasCard = !!(open || draft);
  useEffect(() => {
    if (!hasCard) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // the list opens another one itself
      if (!target.closest(".comments, .comments-panel")) {
        setOpenId(null);
        setDraft(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () =>
      window.removeEventListener("pointerdown", onPointerDown, {
        capture: true,
      });
  }, [hasCard, setOpenId, setDraft]);

  const onPinPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    thread: Thread,
  ) => {
    if (event.button !== 0) {
      return;
    }
    const pin = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    pin.setPointerCapture(event.pointerId);
    const onMove = (event: PointerEvent) => {
      if (
        draggedRef.current ||
        Math.hypot(event.clientX - start.x, event.clientY - start.y) >
          DRAG_THRESHOLD
      ) {
        draggedRef.current = thread.id;
        const { offsetLeft, offsetTop } = api.getAppState();
        pin.style.transform = `translate(${event.clientX - offsetLeft}px, ${
          event.clientY - offsetTop
        }px)`;
      }
    };
    const stop = () => {
      pin.removeEventListener("pointermove", onMove);
      pin.removeEventListener("pointerup", onUp);
      pin.removeEventListener("pointercancel", onCancel);
    };
    const onCancel = () => {
      stop();
      draggedRef.current = null;
    };
    const onUp = (event: PointerEvent) => {
      stop();
      if (draggedRef.current) {
        draggedRef.current = null;
        moveThread(
          api,
          thread.id,
          viewportCoordsToSceneCoords(event, api.getAppState()),
        );
        // it isn't a click on the pin anymore
        pin.addEventListener("click", (event) => event.stopPropagation(), {
          capture: true,
          once: true,
        });
      }
    };
    pin.addEventListener("pointermove", onMove);
    pin.addEventListener("pointerup", onUp);
    pin.addEventListener("pointercancel", onCancel);
  };

  return (
    <div className="comments" ref={layerRef}>
      {isPlacing && <Placer api={api} />}
      {visible.map((thread) => {
        const [first] = thread.messages;
        const unread = isUnread(thread, seen);
        return (
          <button
            key={thread.id}
            type="button"
            data-thread={thread.id}
            className={clsx("comment-pin", {
              "is-open": thread.id === openId,
              "is-unread": unread,
            })}
            aria-expanded={thread.id === openId}
            aria-label={`${unread ? "New comment" : "Comment"} from ${
              isMine(first) ? "you" : getAuthorName(first)
            }: ${first.text.slice(0, 80)}`}
            onPointerDown={(event) => onPinPointerDown(event, thread)}
            onClick={() => {
              setDraft(null);
              setOpenId(thread.id === openId ? null : thread.id);
            }}
          >
            <Avatar message={first} />
            {thread.messages.length > 1 && (
              <span className="comment-pin__count">
                {thread.messages.length}
              </span>
            )}
          </button>
        );
      })}
      {draft && (
        <span
          className="comment-pin comment-pin--ghost is-open"
          ref={draftRef}
        />
      )}
      {hasCard && (
        <div
          ref={cardRef}
          className="comment-card"
          role="dialog"
          aria-label={open ? "Comment" : "New comment"}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === KEYS.ESCAPE) {
              close();
            }
          }}
        >
          {open ? (
            <Card key={open.id} api={api} thread={open} onClose={close} />
          ) : (
            draft && (
              <Composer
                label="Write a comment"
                action="Comment"
                onSend={(text) => {
                  setOpenId(addThread(api, draft, text));
                  setDraft(null);
                }}
                onLeave={close}
              />
            )
          )}
        </div>
      )}
    </div>
  );
};
