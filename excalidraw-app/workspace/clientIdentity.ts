import { IS_DESKTOP } from "../desktop/isDesktop";

/**
 * Identifies this very tab. Two tabs in one browser are two clients: they each
 * have their own scene, cursor and undo stack.
 */
export const CLIENT_ID = (() => {
  const bytes = new Uint8Array(8);
  globalThis.crypto?.getRandomValues?.(bytes);
  const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${Date.now().toString(36)}${id.join("")}`;
})();

export const createId = () => {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(
    bytes,
    (byte) =>
      "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789_-0"[byte % 60],
  ).join("");
};

/** e.g. "Chrome on Mac" – shown next to live cursors and in history. */
export const getDeviceLabel = (ua = globalThis.navigator?.userAgent ?? "") => {
  if (IS_DESKTOP) {
    return "Dyldraw on Mac";
  }
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
    ? "Opera"
    : /Firefox\/|FxiOS\//.test(ua)
    ? "Firefox"
    : /Chrome\/|CriOS\//.test(ua)
    ? "Chrome"
    : /Safari\//.test(ua)
    ? "Safari"
    : "Browser";
  const device = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
    ? "iPhone"
    : /Android/.test(ua)
    ? "Android"
    : /CrOS/.test(ua)
    ? "Chromebook"
    : /Mac OS X/.test(ua)
    ? "Mac"
    : /Windows/.test(ua)
    ? "Windows"
    : /Linux/.test(ua)
    ? "Linux"
    : "this device";
  return `${browser} on ${device}`;
};
