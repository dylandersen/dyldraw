import "@excalidraw/excalidraw/fonts/fonts.css";
import { useEffect, useRef, useState } from "react";

import { DyldrawLogoIcon } from "../components/DyldrawLogo";
import { GoogleLogoIcon } from "../components/GoogleLogoIcon";

import "./signInHandoff.scss";

import type { Auth } from "firebase/auth";

/**
 * The Mac app can't open Google's window itself, so it opens this page in the
 * browser, and waits for the answer at an address only this Mac can reach. The
 * state proves that the answer is for what it asked.
 */
export type SignInRequest = { port: number; state: string };

/** 32 random bytes as base64url */
const REQUEST = /^([1-9]\d{3,4})\.([\w-]{43})$/;

/** `null` if the Mac app can't have sent it. */
export const parseSignInRequest = (request: string): SignInRequest | null => {
  const [, digits, state] = REQUEST.exec(request) ?? [];
  const port = Number(digits);
  return state && port >= 1024 && port <= 65535 ? { port, state } : null;
};

export const getSignInAddress = (
  { port, state }: SignInRequest,
  tokens: { idToken: string; accessToken?: string },
) => {
  const params = new URLSearchParams({ state, id_token: tokens.idToken });
  if (tokens.accessToken) {
    params.set("access_token", tokens.accessToken);
  }
  return `http://127.0.0.1:${port}/?${params}`;
};

const loadAuth = async () => {
  const [{ initializeApp }, firebaseAuth, { getFirebaseConfig }] =
    await Promise.all([
      import("firebase/app"),
      import("firebase/auth"),
      import("../data/firebaseConfig"),
    ]);
  // Apart from the app's own and gone with the page: whoever is signed in to
  // Dyldraw in this browser stays signed in
  const auth = firebaseAuth.initializeAuth(
    initializeApp(getFirebaseConfig(), "mac-sign-in"),
    {
      persistence: firebaseAuth.inMemoryPersistence,
      popupRedirectResolver: firebaseAuth.browserPopupRedirectResolver,
    },
  );
  if (import.meta.env.VITE_APP_FIREBASE_EMULATORS === "true") {
    firebaseAuth.connectAuthEmulator(auth, "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
  }
  return { auth, firebaseAuth };
};

let loading: Promise<{
  auth: Auth;
  firebaseAuth: typeof import("firebase/auth");
}> | null = null;

const getAuth = () => {
  loading ??= loadAuth().catch((error) => {
    // so that it can be tried again
    loading = null;
    throw error;
  });
  return loading;
};

const signIn = async () => {
  const { auth, firebaseAuth } = await getAuth();
  const { GoogleAuthProvider, signInWithPopup } = firebaseAuth;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const credential = GoogleAuthProvider.credentialFromResult(
    await signInWithPopup(auth, provider),
  );
  if (!credential?.idToken) {
    throw new Error("Google didn't send an ID token");
  }
  return { idToken: credential.idToken, accessToken: credential.accessToken };
};

export const getSignInErrorMessage = (error: any): string | null => {
  switch (error?.code as string | undefined) {
    case "auth/cancelled-popup-request":
      return null;
    case "auth/popup-closed-by-user":
    case "auth/user-cancelled":
      return "The Google window was closed before you were signed in. Continue with Google to open it again.";
    case "auth/popup-blocked":
      return "Your browser blocked the Google window. Allow pop-ups for this page and try again.";
    case "auth/network-request-failed":
      return "No connection to the internet. Try again when you're online.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a minute, then try again.";
    case "auth/unauthorized-domain":
    case "auth/operation-not-allowed":
    case "auth/invalid-api-key":
      return "Google sign-in isn't set up for this address. Go back to Dyldraw and use your email instead.";
  }
  return navigator.onLine === false
    ? "No connection to the internet. Try again when you're online."
    : "Signing in didn't work. Try again in a moment.";
};

type Step = "ready" | "waiting" | "done";

const LABEL: Record<Step, string> = {
  ready: "Continue with Google",
  waiting: "Waiting for Google…",
  done: "Going back to Dyldraw…",
};

const Handoff = ({ request }: { request: SignInRequest }) => {
  const [step, setStep] = useState<Step>("ready");
  const [error, setError] = useState<string | null>(null);
  const isBusyRef = useRef(false);

  useEffect(() => {
    // Browsers only open a window right after a click, so everything else has
    // to be there by then. If it can't be loaded, the click says so.
    getAuth().catch(() => {});
  }, []);

  const start = async () => {
    if (isBusyRef.current) {
      return;
    }
    isBusyRef.current = true;
    setStep("waiting");
    setError(null);
    try {
      const address = getSignInAddress(request, await signIn());
      setStep("done");
      // the page doesn't stay in the history
      window.location.replace(address);
    } catch (error: any) {
      // only its code: what comes with it may have tokens in it
      console.warn("Signing in for the Mac app failed", error?.code ?? "");
      setError(getSignInErrorMessage(error));
      setStep("ready");
      isBusyRef.current = false;
    }
  };

  return (
    <>
      <h2>Sign in to Dyldraw on your Mac</h2>
      <p className="sign-in-handoff__intro">
        The Dyldraw app on this Mac asks for your Google account. Your boards
        show up there once you've signed in.
      </p>
      <button
        type="button"
        className="dd-button dd-button--primary dd-button--large"
        aria-disabled={step !== "ready"}
        onClick={start}
      >
        <span className="sign-in-handoff__google">
          <GoogleLogoIcon size={16} />
        </span>
        {LABEL[step]}
      </button>
      {/* there from the start, or it isn't read out */}
      <p role="alert" className="sign-in-handoff__error">
        {error}
      </p>
      <p className="sign-in-handoff__hint">
        Only continue if you just chose this in Dyldraw on this Mac. If you
        didn't, close this page.
      </p>
    </>
  );
};

export const SignInHandoff = ({ request }: { request: string }) => {
  const parsed = parseSignInRequest(request);
  // set in index.html, before anything is drawn
  const [isDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );

  return (
    <main
      className={`excalidraw sign-in-handoff${isDark ? " theme--dark" : ""}`}
    >
      <div className="sign-in-handoff__content">
        <DyldrawLogoIcon size={84} />
        {parsed ? (
          <Handoff request={parsed} />
        ) : (
          <>
            <h2>This link doesn't work</h2>
            <p className="sign-in-handoff__intro">
              Part of it is missing or wrong. Go back to Dyldraw on your Mac and
              choose “Continue with Google” again.
            </p>
            <a className="sign-in-handoff__link" href="/">
              Draw in the browser
            </a>
          </>
        )}
      </div>
    </main>
  );
};

export default SignInHandoff;
