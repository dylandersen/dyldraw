import { sanitizeUrl } from "@braintree/sanitize-url";

import { escapeDoubleQuotes } from "./utils";

let publicUrl: string | null = null;

/**
 * For host apps that don't run at the address others know them by. Links to
 * this app are made for that one then, and recognized with either.
 */
export const setPublicUrl = (url: string | null) => {
  publicUrl = url;
};

/** Where others can open this app. */
export const getPublicUrl = () =>
  publicUrl ?? `${location.origin}${location.pathname}`;

/** The current address, as somebody else can open it. */
export const getPublicHref = () =>
  publicUrl ? `${publicUrl}${location.search}${location.hash}` : location.href;

/** Whether an address belongs to this app. */
export const isOwnUrl = (url: URL) =>
  url.host === location.host ||
  (publicUrl !== null && url.host === new URL(publicUrl).host);

export const normalizeLink = (link: string) => {
  link = link.trim();
  if (!link) {
    return link;
  }
  return sanitizeUrl(escapeDoubleQuotes(link));
};

export const isLocalLink = (link: string | null) => {
  return !!(
    link?.includes(location.origin) ||
    link?.startsWith("/") ||
    (publicUrl && link?.startsWith(publicUrl))
  );
};

/**
 * Returns URL sanitized and safe for usage in places such as
 * iframe's src attribute or <a> href attributes.
 */
export const toValidURL = (link: string) => {
  link = normalizeLink(link);

  // make relative links into fully-qualified urls
  if (link.startsWith("/")) {
    return `${publicUrl ? new URL(publicUrl).origin : location.origin}${link}`;
  }

  try {
    new URL(link);
  } catch {
    // if link does not parse as URL, assume invalid and return blank page
    return "about:blank";
  }

  return link;
};
