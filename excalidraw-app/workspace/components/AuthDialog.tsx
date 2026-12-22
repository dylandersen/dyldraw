import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import clsx from "clsx";
import { useState } from "react";

import { useSetAtom } from "../../app-jotai";
import { DyldrawLogoIcon } from "../../components/DyldrawLogo";
import { GoogleLogoIcon } from "../../components/GoogleLogoIcon";
import { authDialogAtom } from "../ui";
import { loadCloud, workspace } from "../Workspace";

const getErrorMessage = (error: any): string | null => {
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

type Mode = "sign-in" | "sign-up" | "reset";

const COPY: Record<Mode, { title: string; action: string }> = {
  "sign-in": { title: "Welcome back", action: "Sign in" },
  "sign-up": { title: "Create your account", action: "Create account" },
  reset: { title: "Reset your password", action: "Email me a link" },
};

const AuthDialog = () => {
  const setOpen = useSetAtom(authDialogAtom);
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (
    action: (cloud: Awaited<ReturnType<typeof loadCloud>>) => Promise<unknown>,
  ) => {
    setIsBusy(true);
    setError(null);
    setNotice(null);
    try {
      await workspace.connectAccount();
      await action(await loadCloud());
      return true;
    } catch (error: any) {
      console.warn(error);
      setError(getErrorMessage(error));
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
            disabled={isBusy}
            onClick={async () => {
              if (await run((cloud) => cloud.signInWithGoogle())) {
                setOpen(false);
              }
            }}
          >
            <GoogleLogoIcon size={18} />
            Continue with Google
          </button>
          <div className="auth-dialog__divider">or with your email</div>
        </>
      )}
      <form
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
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        {mode !== "reset" && (
          <label>
            Password
            <input
              className="dd-input"
              type="password"
              name="password"
              autoComplete={
                mode === "sign-up" ? "new-password" : "current-password"
              }
              required
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
        )}
        {(error || notice) && (
          <p
            role={error ? "alert" : "status"}
            className={clsx("auth-dialog__message", { error })}
          >
            {error ?? notice}
          </p>
        )}
        <button
          type="submit"
          className="dd-button dd-button--primary dd-button--large"
          disabled={isBusy}
        >
          {isBusy ? "One moment…" : COPY[mode].action}
        </button>
      </form>
      <footer>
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
      </footer>
    </Dialog>
  );
};

export default AuthDialog;
