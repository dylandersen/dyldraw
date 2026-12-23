import clsx from "clsx";
import React from "react";

import { MascotPose } from "./DyldrawLogo";

const ISSUES_URL = "https://github.com/dylandersen/dylDraw/issues/new";

interface TopErrorBoundaryState {
  error: Error | null;
}

/** The last resort. Drawings are stored as they're made, so nothing is lost. */
export class TopErrorBoundary extends React.Component<
  React.PropsWithChildren,
  TopErrorBoundaryState
> {
  state: TopErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error(error, errorInfo);
  }

  private startNewBoard = () => {
    // in case it's the open one that can't be shown
    window.location.assign(`${window.location.pathname}?new`);
  };

  private report = () => {
    const { error } = this.state;
    // only the error: the address could give away a private link
    const body = [
      "What were you doing when this happened?",
      "",
      "```",
      error?.stack?.replace(/https?:\/\/[^\s)]*\//g, "") ?? String(error),
      "```",
      navigator.userAgent,
    ].join("\n");
    window.open(
      `${ISSUES_URL}?body=${encodeURIComponent(body)}`,
      "_blank",
      "noopener noreferrer",
    );
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <div
        className={clsx("excalidraw crash-screen", {
          // set by the page itself, before there's an editor
          "theme--dark": document.documentElement.classList.contains("dark"),
        })}
      >
        <MascotPose pose="broken" />
        <h1>That broke something</h1>
        <p>
          Your drawing is safe. Every change was saved as you made it, so
          reloading brings it back.
        </p>
        <button
          type="button"
          className="dd-button dd-button--primary dd-button--large"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
        <div className="crash-screen__more">
          <button
            type="button"
            className="dd-button"
            onClick={this.startNewBoard}
          >
            Start a new board
          </button>
          <button type="button" className="dd-button" onClick={this.report}>
            Report this
          </button>
        </div>
      </div>
    );
  }
}
