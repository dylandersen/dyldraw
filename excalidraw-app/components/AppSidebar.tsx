import { DefaultSidebar, Sidebar } from "@excalidraw/excalidraw";
import { presentationIcon } from "@excalidraw/excalidraw/components/icons";
import { useUIAppState } from "@excalidraw/excalidraw/context/ui-appState";
import { Suspense, lazy } from "react";

import { useExcalidrawAPI } from "../features/api";
import { commentIcon, historyIcon } from "../workspace/components/icons";

const HistoryPanel = lazy(() => import("../workspace/components/HistoryPanel"));
const CommentsPanel = lazy(() => import("../features/CommentsPanel"));
const SlidesPanel = lazy(() => import("../features/SlidesPanel"));

export const AppSidebar = () => {
  const { openSidebar } = useUIAppState();
  const api = useExcalidrawAPI();

  return (
    <DefaultSidebar>
      <DefaultSidebar.TabTriggers>
        <Sidebar.TabTrigger tab="comments" title="Comments">
          {commentIcon}
        </Sidebar.TabTrigger>
        <Sidebar.TabTrigger tab="slides" title="Slides">
          {presentationIcon}
        </Sidebar.TabTrigger>
        <Sidebar.TabTrigger tab="history" title="Version history">
          {historyIcon}
        </Sidebar.TabTrigger>
      </DefaultSidebar.TabTriggers>
      <Sidebar.Tab tab="comments">
        <Suspense fallback={null}>
          {api && openSidebar?.tab === "comments" && (
            <CommentsPanel api={api} />
          )}
        </Suspense>
      </Sidebar.Tab>
      <Sidebar.Tab tab="slides">
        <Suspense fallback={null}>
          {api && openSidebar?.tab === "slides" && <SlidesPanel api={api} />}
        </Suspense>
      </Sidebar.Tab>
      <Sidebar.Tab tab="history">
        <Suspense fallback={null}>
          {openSidebar?.tab === "history" && <HistoryPanel />}
        </Suspense>
      </Sidebar.Tab>
    </DefaultSidebar>
  );
};
