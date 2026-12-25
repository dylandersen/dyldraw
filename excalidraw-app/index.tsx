import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";

import ExcalidrawApp from "./App";

const SignInHandoff = lazy(() => import("./desktop/SignInHandoff"));

window.__EXCALIDRAW_SHA__ = import.meta.env.VITE_APP_GIT_SHA;
const rootElement = document.getElementById("root")!;
const root = createRoot(rootElement);
registerSW();
// the Mac app opens the page like this to sign in with Google
const signInRequest = new URLSearchParams(window.location.search).get(
  "mac-sign-in",
);
root.render(
  <StrictMode>
    {signInRequest === null ? (
      <ExcalidrawApp />
    ) : (
      <Suspense fallback={null}>
        <SignInHandoff request={signInRequest} />
      </Suspense>
    )}
  </StrictMode>,
);
