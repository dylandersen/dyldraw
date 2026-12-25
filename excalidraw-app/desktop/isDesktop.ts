/**
 * Whether this is the native Mac app (see desktop/). The build puts in the
 * answer, so the website doesn't carry any of what only the app needs.
 */
export const IS_DESKTOP = import.meta.env.VITE_APP_DESKTOP === "true";
