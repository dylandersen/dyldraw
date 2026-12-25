import {
  CloseIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@excalidraw/excalidraw/components/icons";
import { getElementAbsoluteCoords } from "@excalidraw/element";
import { viewportCoordsToSceneCoords } from "@excalidraw/common";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useAtomValue } from "../app-jotai";
import { store } from "../workspace/state";

import { toView } from "./CommentLayer";
import { findShape } from "./comments";
import {
  canChangeTime,
  canChangeVotes,
  changeTime,
  changeVotes,
  closeTimer,
  countVotes,
  endVote,
  formatTime,
  getOwnVotes,
  getSelectedShape,
  getTimeLeft,
  ownTimerAtom,
  pauseTimer,
  pickUpVotes,
  showResults,
  startTimer,
  startVote,
  takeBack,
  vote,
  workshopAtom,
} from "./workshop";

import type { Ballot, Timer, Workshop } from "./workshop";

type API = ExcalidrawImperativeAPI;

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Two soft notes. */
const ring = () => {
  try {
    const context = new AudioContext();
    [660, 880].forEach((frequency, index) => {
      const start = context.currentTime + index * 0.22;
      const oscillator = context.createOscillator();
      const volume = context.createGain();
      oscillator.frequency.value = frequency;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.2, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.9);
      oscillator.connect(volume).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 1);
    });
    window.setTimeout(() => context.close(), 2000);
  } catch {
    // it can be seen too
  }
};

const Stepper = ({
  less,
  more,
  canChange,
  onChange,
  children,
}: {
  less: string;
  more: string;
  canChange: (by: number) => boolean;
  onChange: (by: number) => void;
  children: React.ReactNode;
}) => (
  <div className="workshop__stepper">
    {[-1, 1].map((by) => (
      <button
        key={by}
        type="button"
        title={by < 0 ? less : more}
        aria-label={by < 0 ? less : more}
        aria-disabled={!canChange(by)}
        onClick={() => onChange(by)}
      >
        {by < 0 ? ZoomOutIcon : ZoomInIcon}
      </button>
    ))}
    {children}
  </div>
);

const CloseButton = ({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    className="workshop__close"
    title={label}
    aria-label={label}
    onClick={onClick}
  >
    {CloseIcon}
  </button>
);

const TimerBar = ({ api, timer }: { api: API; timer: Timer }) => {
  const [, setTick] = useState(0);
  const left = getTimeLeft(timer);
  const isOver = left === 0;
  const isRunning = !!timer.endsAt && !isOver;

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    // right when the next second starts
    const timeout = window.setTimeout(
      () => setTick((tick) => tick + 1),
      (left % 1000) + 1,
    );
    return () => window.clearTimeout(timeout);
  });

  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (isOver && wasRunningRef.current) {
      if (store.get(ownTimerAtom) === timer.id) {
        ring();
      }
    }
    wasRunningRef.current = isRunning;
  }, [isOver, isRunning, timer.id]);

  return (
    <section className="workshop__bar" aria-label="Timer">
      {isOver ? (
        <strong role="status">Time’s up</strong>
      ) : (
        <Stepper
          less="One minute less"
          more="One minute more"
          canChange={(by) => canChangeTime(timer, by)}
          onChange={(by) => changeTime(api, timer, by)}
        >
          <strong
            role="timer"
            className={clsx("workshop__time", {
              "is-ending": isRunning && left <= 10_000,
            })}
          >
            {formatTime(left)}
          </strong>
        </Stepper>
      )}
      {isOver ? (
        <button
          type="button"
          className="dd-button"
          onClick={() => {
            store.set(ownTimerAtom, timer.id);
            changeTime(api, timer, 1);
          }}
        >
          One more minute
        </button>
      ) : (
        <button
          type="button"
          className={clsx("dd-button", { "dd-button--primary": !isRunning })}
          onClick={() =>
            isRunning ? pauseTimer(api, timer) : startTimer(api, timer)
          }
        >
          {isRunning ? "Pause" : "Start"}
        </button>
      )}
      <CloseButton label="Close timer" onClick={() => closeTimer(api)} />
    </section>
  );
};

const VoteBar = ({
  api,
  ballot,
  workshop,
}: {
  api: API;
  ballot: Ballot;
  workshop: Workshop;
}) => {
  const getState = () =>
    api.getAppState().activeTool.type === "hand"
      ? "voting"
      : getSelectedShape(api) ?? "";
  // whether a press is a vote now, or else the shape that is selected
  const [state, setState] = useState(getState);
  useEffect(() => api.onChange(() => setState(getState())));

  const people = new Set(workshop.votes.map(({ by }) => by)).size;
  const left = Math.max(0, ballot.each - getOwnVotes(workshop).length);
  const winners = countVotes(workshop.votes).filter(({ isTop }) => isTop);

  if (!ballot.isOpen) {
    return (
      <section className="workshop__bar" aria-label="Vote">
        <span role="status">{people ? `${people} voted` : "Nobody voted"}</span>
        {winners.length > 0 && (
          <button
            type="button"
            className="dd-button"
            onClick={() => {
              const ids = new Set(winners.map(({ on }) => on));
              api.scrollToContent(
                api.getSceneElements().filter(({ id }) => ids.has(id)),
                { fitToContent: true, maxZoom: 1, animate: true },
              );
            }}
          >
            {winners.length > 1 ? "Show winners" : "Show winner"}
          </button>
        )}
        <button
          type="button"
          className="dd-button"
          onClick={() => startVote(api)}
        >
          Vote again
        </button>
        <CloseButton label="Clear votes" onClick={() => endVote(api)} />
      </section>
    );
  }

  return (
    <section className="workshop__bar" aria-label="Vote">
      <span role="status">
        {left > 0 && state === "voting" && (
          <span className="workshop__hint">Press what you like. </span>
        )}
        {left ? `${plural(left, "vote")} left` : "No votes left"}
      </span>
      {left > 0 && state !== "voting" && (
        <button
          type="button"
          className="dd-button dd-button--primary"
          onClick={() => (state ? vote(api, state) : pickUpVotes(api))}
        >
          {state ? "Vote for this" : "Vote"}
        </button>
      )}
      {people === 0 ? (
        <Stepper
          less="One vote less each"
          more="One vote more each"
          canChange={(by) => canChangeVotes(ballot, by)}
          onChange={(by) => changeVotes(api, ballot, by)}
        >
          <span>{ballot.each} each</span>
        </Stepper>
      ) : (
        <button
          type="button"
          className="dd-button"
          onClick={() => showResults(api, ballot)}
          title="Everyone sees them, and voting ends"
        >
          Show results
          <span className="workshop__hint"> ({people} voted)</span>
        </button>
      )}
      <CloseButton label="Cancel vote" onClick={() => endVote(api)} />
    </section>
  );
};

/** While a vote is open everyone sees only their own, so nobody is swayed. */
const Dots = ({
  api,
  ballot,
  workshop,
}: {
  api: API;
  ballot: Ballot;
  workshop: Workshop;
}) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const { isOpen } = ballot;
  const results = countVotes(isOpen ? getOwnVotes(workshop) : workshop.votes);

  useEffect(() => {
    const place = () => {
      const elements = api.getSceneElementsMapIncludingDeleted();
      for (const dot of layerRef.current?.children ?? []) {
        const { style, dataset } = dot as HTMLElement;
        const element = elements.get(dataset.on!);
        if (element) {
          const [, y1, x2] = getElementAbsoluteCoords(element, elements);
          const { x, y } = toView(api, { x: x2, y: y1 });
          style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
        }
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

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    let press: { x: number; y: number; id: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      const isPress =
        // a second finger means zooming
        event.isPrimary &&
        event.button === 0 &&
        (event.target as Element).tagName === "CANVAS" &&
        api.getAppState().activeTool.type === "hand";
      press = isPress
        ? { x: event.clientX, y: event.clientY, id: event.pointerId }
        : null;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (
        press?.id === event.pointerId &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) < 6
      ) {
        const shape = findShape(
          api,
          viewportCoordsToSceneCoords(event, api.getAppState()),
        );
        if (shape) {
          vote(api, shape.id);
        }
      }
      press = null;
    };
    const options = { capture: true };
    window.addEventListener("pointerdown", onPointerDown, options);
    window.addEventListener("pointerup", onPointerUp, options);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, options);
      window.removeEventListener("pointerup", onPointerUp, options);
    };
  }, [api, isOpen]);

  return (
    <div className="workshop-votes" ref={layerRef}>
      {results.map(({ on, count, isTop }) =>
        isOpen ? (
          <button
            key={on}
            type="button"
            data-on={on}
            className="workshop-votes__dot"
            title="Take a vote back"
            aria-label={`${plural(count, "vote")} from you. Take one back`}
            onClick={() => takeBack(api, on)}
          >
            {count}
          </button>
        ) : (
          <span
            key={on}
            data-on={on}
            className={clsx("workshop-votes__dot", { "is-other": !isTop })}
            role="img"
            aria-label={plural(count, "vote")}
          >
            {count}
          </span>
        ),
      )}
    </div>
  );
};

const WorkshopBar = ({ api }: { api: API }) => {
  const workshop = useAtomValue(workshopAtom);
  const { timer, ballot } = workshop;
  return (
    <>
      {ballot && <Dots {...{ api, ballot, workshop }} />}
      <div className="workshop">
        {timer && <TimerBar key={timer.id} api={api} timer={timer} />}
        {ballot && <VoteBar {...{ api, ballot, workshop }} />}
      </div>
    </>
  );
};

export default WorkshopBar;
