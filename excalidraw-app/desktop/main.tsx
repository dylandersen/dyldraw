import { setFileSystemAdapter } from "@excalidraw/excalidraw/data/filesystem";
import { setPublicUrl } from "@excalidraw/common";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import ExcalidrawApp from "../App";

import { TitleBar } from "./TitleBar";
import { nativePanels } from "./files";
import { PUBLIC_URL } from "./links";
import { mark } from "./native";

import "./dialogs.scss";

/** Where the Mac app starts, instead of index.tsx. */

mark("bundle evaluated");

window.__EXCALIDRAW_SHA__ = import.meta.env.VITE_APP_GIT_SHA;
// goes into the files people save, where `tauri://localhost` says nothing
window.EXCALIDRAW_EXPORT_SOURCE = new URL(PUBLIC_URL).origin;
setPublicUrl(PUBLIC_URL);
setFileSystemAdapter(nativePanels);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TitleBar />
    <ExcalidrawApp />
  </StrictMode>,
);
