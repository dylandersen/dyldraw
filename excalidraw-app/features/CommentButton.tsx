import clsx from "clsx";

import { useAtom } from "../app-jotai";
import { commentIcon } from "../workspace/components/icons";

import { isPlacingCommentAtom } from "./comments";

export const CommentButton = () => {
  const [isPlacing, setPlacing] = useAtom(isPlacingCommentAtom);
  return (
    <button
      type="button"
      className={clsx("toolbar-button", { "is-open": isPlacing })}
      title="Comment — C"
      aria-label="Comment"
      aria-keyshortcuts="C"
      aria-pressed={isPlacing}
      data-testid="toolbar-comment"
      onClick={() => setPlacing(!isPlacing)}
    >
      {commentIcon}
    </button>
  );
};
