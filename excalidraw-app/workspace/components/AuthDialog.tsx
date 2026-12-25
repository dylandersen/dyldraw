import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { KEYS } from "@excalidraw/common";
import { useEffect, useRef, useState } from "react";

import { useSetAtom } from "../../app-jotai";
import { DyldrawLogoIcon } from "../../components/DyldrawLogo";
import { GoogleLogoIcon } from "../../components/GoogleLogoIcon";
import { stopAskingGoogle } from "../../desktop/googleSignIn";
import { IS_DESKTOP } from "../../desktop/isDesktop";
import { authDialogAtom } from "../ui";
import { loadCloud, workspace } from "../Workspace";

const getErrorMessage = (error: any): string | null => {
  if (IS_DESKTOP) {
    // from google_sign_in
    switch (error?.message) {
      case "canceled":
        return null;
      case "timeout":
        return "Nothing came back from your browser. Continue with Google to try again.";
    }
  }
  switch (error?.code as string | undefined) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return null;
    case "auth/popup-blocked":
      return "Your browser blocked the Google window. Allow pop-ups for this page and try again.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Check both, or reset your password.";
    case "auth/invalid-email":
      return "That doesn't look like an email address.";
    case "auth/email-already-in-use":
      return "This email already has an account. Sign in instead.";
    case "auth/weak-password":
      return "Use at least 6 characters for your password.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a minute, then try again.";
    case "auth/network-request-failed":
      return "No connection to the internet. Try again when you're online.";
    case "auth/unauthorized-domain":
      return "Google sign-in isn't set up for this address. Use your email instead.";
  }
  return "Signing in didn't work. Try again in a moment.";
};

type Field = "email" | "password";

const getErrorField = (error: any): Field | null => {
  switch (error?.code as string | undefined) {
    case "auth/invalid-email":
    case "auth/email-already-in-use":
      return "email";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/weak-password":
      return "password";
  }
  return null;
};

type Mode = "sign-in" | "sign-up" | "reset";

const COPY: Record<Mode, { title: string; action: string }> = {
  "sign-in": { title: "Sign in", action: "Sign in" },
  "sign-up": { title: "Create your account", action: "Create account" },
  reset: { title: "Reset your password", action: "Email me a link" },
};

const MESSAGE_ID = "auth-message";
const PASSWORD_HINT_ID = "auth-password-hint";

const AuthDialog = () => {
  const setOpen = useSetAtom(authDialogAtom);
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isPasswordShown, setIsPasswordShown] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  /** the Mac app only: Google asks for the account in the browser */
  const [isInBrowser, setIsInBrowser] = useState(false);
  const [error, setError] = useState<{
    message: string;
    field: Field | null;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const isFirstModeRef = useRef(true);

  const focusField = (name: Field) => {
    // on a phone, the keyboard would cover what there is to read
    if (!window.matchMedia?.("(pointer: coarse)").matches) {
      const field = formRef.current?.querySelector<HTMLInputElement>(
        `[name="${name}"]`,
      );
      field?.focus();
      field?.select();
    }
  };

  useEffect(() => {
    if (error) {
      messageRef.current?.scrollIntoView?.({ block: "nearest" });
      if (error.field) {
        focusField(error.field);
      }
    }
  }, [error]);

  useEffect(() => {
    // what was pressed to get here is gone
    if (!isFirstModeRef.current) {
      focusField("email");
    }
    isFirstModeRef.current = false;
  }, [mode]);

  useEffect(() => {
    if (IS_DESKTOP && isInBrowser) {
      // when the dialog is closed, too
      return () => void stopAskingGoogle();
    }
  }, [isInBrowser]);

  const run = async (
    action: (cloud: Awaited<ReturnType<typeof loadCloud>>) => Promise<unknown>,
  ) => {
    if (isBusy) {
      return false;
    }
    setIsBusy(true);
    setError(null);
    setNotice(null);
    try {
      await workspace.connectAccount();
      await action(await loadCloud());
      return true;
    } catch (error: any) {
      console.warn(error);
      const message = getErrorMessage(error);
      setError(message ? { message, field: getErrorField(error) } : null);
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  const submit = async () => {
    const address = email.trim();
    if (mode === "reset") {
      if (await run((cloud) => cloud.sendPasswordReset(address))) {
        setNotice(`If ${address} has an account, a link is on its way.`);
        setMode("sign-in");
      }
      return;
    }
    const done = await run((cloud) =>
      mode === "sign-up"
        ? cloud.signUpWithEmail(address, password)
        : cloud.signInWithEmail(address, password),
    );
    if (done) {
      setOpen(false);
    }
  };

  const switchTo = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  return (
    <Dialog
      size={420}
      title={false}
      ariaLabel={COPY[mode].title}
      onCloseRequest={() => setOpen(false)}
      className="auth-dialog"
    >
      <div className="auth-dialog__logo">
        <DyldrawLogoIcon size={84} />
      </div>
      <h2>{COPY[mode].title}</h2>
      <p className="auth-dialog__intro">
        {mode === "reset"
          ? "Enter your email and we'll send you a link to choose a new one."
          : "Your boards on every device, updating while you draw. What's on this device comes along."}
      </p>
      {mode !== "reset" && (
        <>
          <button
            type="button"
            className="dd-button dd-button--large"
            aria-disabled={isBusy}
            onClick={async () => {
              const done = await run((cloud) => {
                if (IS_DESKTOP) {
                  setIsInBrowser(true);
                }
                return cloud.signInWithGoogle();
              });
              setIsInBrowser(false);
              if (done) {
                setOpen(false);
              }
            }}
          >
            <GoogleLogoIcon size={18} />
            {IS_DESKTOP && isInBrowser
              ? "Waiting for your browser…"
              : "Continue with Google"}
          </button>
          {IS_DESKTOP && isInBrowser ? (
            <div className="auth-dialog__switch auth-dialog__in-browser">
              <span role="status">Sign in on the page that opened</span>
              <button type="button" onClick={() => void stopAskingGoogle()}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="auth-dialog__divider">or with your email</div>
          )}
        </>
      )}
      <form
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          Email
          <input
            className="dd-input"
            type="email"
            name="email"
            autoComplete="email"
            enterKeyHint={mode === "reset" ? "send" : "next"}
            required
            value={email}
            aria-invalid={error?.field === "email" || undefined}
            aria-describedby={error?.field === "email" ? MESSAGE_ID : undefined}
            onChange={(event) => setEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === KEYS.ENTER && mode !== "reset" && !password) {
                event.preventDefault();
                passwordRef.current?.focus();
              }
            }}
          />
        </label>
        {mode !== "reset" && (
          <div className="auth-dialog__password">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              ref={passwordRef}
              className="dd-input"
              enterKeyHint="go"
              type={isPasswordShown ? "text" : "password"}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={error?.field === "password" || undefined}
              aria-describedby={
                error?.field === "password"
                  ? MESSAGE_ID
                  : mode === "sign-up"
                  ? PASSWORD_HINT_ID
                  : undefined
              }
              name="password"
              autoComplete={
                mode === "sign-up" ? "new-password" : "current-password"
              }
              required
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              aria-label={isPasswordShown ? "Hide password" : "Show password"}
              onClick={() => setIsPasswordShown(!isPasswordShown)}
            >
              {isPasswordShown ? "Hide" : "Show"}
            </button>
            {mode === "sign-up" && (
              <small id={PASSWORD_HINT_ID}>At least 6 characters</small>
            )}
          </div>
        )}
        <button
          type="submit"
          className="dd-button dd-button--primary dd-button--large"
          aria-disabled={isBusy}
        >
          {isBusy ? "One moment…" : COPY[mode].action}
        </button>
      </form>
      {/* Below the button, so that it stays where it was pressed. There from
          the start, or it isn't read out. */}
      <p
        ref={messageRef}
        id={MESSAGE_ID}
        role="alert"
        className="auth-dialog__message error"
      >
        {error?.message}
      </p>
      <p role="status" className="auth-dialog__message">
        {notice}
      </p>
      <div className="auth-dialog__switch">
        {mode === "sign-in" ? (
          <>
            <button type="button" onClick={() => switchTo("sign-up")}>
              Create an account
            </button>
            <button type="button" onClick={() => switchTo("reset")}>
              Forgot your password?
            </button>
          </>
        ) : (
          <button type="button" onClick={() => switchTo("sign-in")}>
            I have an account already
          </button>
        )}
      </div>
    </Dialog>
  );
};

export default AuthDialog;
