import { call } from "./native";

/**
 * Google doesn't let people sign in inside of an app, so this happens in their
 * browser, at dyldraw.com (see SignInHandoff.tsx).
 */
export const askGoogle = () =>
  call<{ idToken: string; accessToken: string | null }>("google_sign_in");

/** `askGoogle` fails with "canceled" then. */
export const stopAskingGoogle = () =>
  call("cancel_google_sign_in").catch(() => {});
