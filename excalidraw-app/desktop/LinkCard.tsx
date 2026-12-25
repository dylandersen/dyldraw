import { getEmbedLink } from "@excalidraw/element";

import type {
  ExcalidrawEmbeddableElement,
  NonDeleted,
} from "@excalidraw/element/types";

import { call } from "./native";

const LinkCard = ({ link }: { link: string }) => (
  <div className="link-card">
    <span>{link.replace(/^https?:\/\/(www\.)?/, "")}</span>
    <button
      type="button"
      className="dd-button"
      onClick={() => void call("open_external", { url: link })}
    >
      Open in the browser
    </button>
  </div>
);

/**
 * Posts from X and Reddit, and gists, are a script of theirs that runs in a page
 * of ours. No script but the app's own may do that here, as it could get at the
 * drawings. Videos and everything else in a frame of its own are fine.
 */
export const renderEmbeddable = ({
  link,
}: NonDeleted<ExcalidrawEmbeddableElement>) =>
  link && getEmbedLink(link)?.type === "document" ? (
    <LinkCard link={link} />
  ) : null;
