import {
  Excalidraw,
  LiveCollaborationTrigger,
  useEditorInterface,
} from "@excalidraw/excalidraw";
import { trackEvent } from "@excalidraw/excalidraw/analytics";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { CommandPalette } from "@excalidraw/excalidraw/components/CommandPalette/CommandPalette";
import { ErrorDialog } from "@excalidraw/excalidraw/components/ErrorDialog";
import { ShareableLinkDialog } from "@excalidraw/excalidraw/components/ShareableLinkDialog";
import {
  EVENT,
  VERSION_TIMEOUT,
  getFrame,
  getVersion,
  isDevEnv,
  isRunningInIframe,
  preventUnload,
  resolvablePromise,
} from "@excalidraw/common";
import polyfill from "@excalidraw/excalidraw/polyfill";
import { useCallbackRefState } from "@excalidraw/excalidraw/hooks/useCallbackRefState";
import { t } from "@excalidraw/excalidraw/i18n";
import { isElementLink } from "@excalidraw/element";
import { useHandleLibrary } from "@excalidraw/excalidraw/data/library";
import clsx from "clsx";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  NonDeletedExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  UIAppState,
} from "@excalidraw/excalidraw/types";
import type { ResolvablePromise } from "@excalidraw/common/utils";

import CustomStats from "./CustomStats";
import {
  Provider,
  appJotaiStore,
  useAtom,
  useAtomValue,
  useAtomWithInitialValue,
  useSetAtom,
} from "./app-jotai";
import { useAppLangCode } from "./app-language/language-state";
import Collab, {
  collabAPIAtom,
  isCollaboratingAtom,
  isOfflineAtom,
} from "./collab/Collab";
import CollabError, { collabErrorIndicatorAtom } from "./collab/CollabError";
import { AppFooter } from "./components/AppFooter";
import { AppMainMenu } from "./components/AppMainMenu";
import { AppSidebar } from "./components/AppSidebar";
import { AppWelcomeScreen } from "./components/AppWelcomeScreen";
import DebugCanvas, {
  debugRenderer,
  isVisualDebuggerEnabled,
  loadSavedDebugState,
} from "./components/DebugCanvas";
import { TopErrorBoundary } from "./components/TopErrorBoundary";
import { exportToBackend, isCollaborationLink } from "./data";
import {
  LibraryIndexedDBAdapter,
  LibraryLocalStorageMigrationAdapter,
  LocalData,
} from "./data/LocalData";
import { renderEmbeddable } from "./desktop/LinkCard";
import { notePaint } from "./desktop/boot";
import { IS_DESKTOP } from "./desktop/isDesktop";
import { openLink, openPastedLink } from "./desktop/links";
import { AddPanel } from "./features/AddPanel";
import { CommentButton } from "./features/CommentButton";
import { CommentLayer } from "./features/CommentLayer";
import { WorkshopLayer } from "./features/WorkshopLayer";
import { Minimap, minimapAtom } from "./features/Minimap";
import { QuickConnect } from "./features/QuickConnect";
import { TableControls } from "./features/TableControls";
import { pasteTable } from "./features/tables";
import { diagramDialogAtom, replaceDialogAtom } from "./features/dialogs";
import { excalidrawAPIAtom } from "./features/api";
import { useCommands } from "./features/commands";
import { openSceneAsBoard } from "./features/files";
import { getFormFactor } from "./features/formFactor";
import { useAppShortcuts } from "./features/shortcuts";
import { presentationAtom } from "./features/slides";
import { ShareDialog, shareDialogStateAtom } from "./share/ShareDialog";
import { matchPageToCanvas } from "./pageColor";
import { useHandleAppTheme } from "./useHandleAppTheme";
import { AccountButton } from "./workspace/components/AccountButton";
import { BoardHeader } from "./workspace/components/BoardHeader";
import { followLink, loadFirstScene } from "./workspace/links";
import { authDialogAtom, boardsDialogAtom } from "./workspace/ui";
import { workspace } from "./workspace/Workspace";

import "./index.scss";

const BoardsDialog = lazy(() => import("./workspace/components/BoardsDialog"));
const AuthDialog = lazy(() => import("./workspace/components/AuthDialog"));
const ReplaceDialog = lazy(() => import("./features/ReplaceDialog"));
const DiagramDialog = lazy(() => import("./features/DiagramDialog"));
const Presentation = lazy(() => import("./features/Presentation"));
const DesktopBridge = IS_DESKTOP
  ? lazy(() => import("./desktop/DesktopBridge"))
  : null;

polyfill();

window.EXCALIDRAW_THROTTLE_RENDER = true;

let isSelfEmbedding = false;

if (window.self !== window.top) {
  try {
    const parentUrl = new URL(document.referrer);
    const currentUrl = new URL(window.location.href);
    if (parentUrl.origin === currentUrl.origin) {
      isSelfEmbedding = true;
    }
  } catch (error) {
    // ignore
  }
}

const UI_OPTIONS = {
  canvasActions: {
    toggleTheme: true,
    // everything is saved all the time
    loadScene: false,
    saveToActiveFile: false,
  },
} as const;

const ExcalidrawWrapper = () => {
  const [errorMessage, setErrorMessage] = useState("");
  const isCollabDisabled = isRunningInIframe();
  const { editorTheme, appTheme, setAppTheme } = useHandleAppTheme();
  const [langCode] = useAppLangCode();
  const editorInterface = useEditorInterface();

  const initialStatePromiseRef = useRef<{
    promise: ResolvablePromise<ExcalidrawInitialDataState | null>;
  }>({ promise: null! });
  if (!initialStatePromiseRef.current.promise) {
    initialStatePromiseRef.current.promise =
      resolvablePromise<ExcalidrawInitialDataState | null>();
  }

  const debugCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    trackEvent("load", "frame", getFrame());
    // Delayed so that the app has a time to load the latest SW
    setTimeout(() => {
      trackEvent("load", "version", getVersion());
    }, VERSION_TIMEOUT);
  }, []);

  const [excalidrawAPI, excalidrawRefCallback] =
    useCallbackRefState<ExcalidrawImperativeAPI>();

  const [, setShareDialogState] = useAtom(shareDialogStateAtom);
  const [collabAPI] = useAtom(collabAPIAtom);
  const [isCollaborating] = useAtomWithInitialValue(isCollaboratingAtom, () => {
    return isCollaborationLink(window.location.href);
  });
  const collabError = useAtomValue(collabErrorIndicatorAtom);
  const boardsView = useAtomValue(boardsDialogAtom);
  const isAuthDialogOpen = useAtomValue(authDialogAtom);
  const isReplaceDialogOpen = useAtomValue(replaceDialogAtom);
  const isDiagramDialogOpen = useAtomValue(diagramDialogAtom);
  const isMinimapOpen = useAtomValue(minimapAtom);
  const isPresenting = useAtomValue(presentationAtom) !== null;
  const setSharedAPI = useSetAtom(excalidrawAPIAtom);
  useEffect(() => setSharedAPI(excalidrawAPI), [excalidrawAPI, setSharedAPI]);

  useHandleLibrary({
    excalidrawAPI,
    adapter: LibraryIndexedDBAdapter,
    // TODO maybe remove this in several months (shipped: 24-03-11)
    migrationAdapter: LibraryLocalStorageMigrationAdapter,
  });

  const [, forceRefresh] = useState(false);

  useEffect(() => {
    if (isDevEnv()) {
      const debugState = loadSavedDebugState();

      if (debugState.enabled && !window.visualDebug) {
        window.visualDebug = {
          data: [],
        };
      } else {
        delete window.visualDebug;
      }
      forceRefresh((prev) => !prev);
    }
  }, [excalidrawAPI]);

  // boards
  // ---------------------------------------------------------------------------

  const hasStartedRef = useRef(false);
  useEffect(() => {
    if (!excalidrawAPI || (!isCollabDisabled && !collabAPI)) {
      return;
    }
    if (!hasStartedRef.current) {
      hasStartedRef.current = true;
      workspace.attach(excalidrawAPI);
      loadFirstScene(collabAPI, excalidrawAPI).then(
        (scene) => initialStatePromiseRef.current.promise.resolve(scene),
        (error) => {
          console.error(error);
          setErrorMessage(t("alerts.importBackendFailed"));
          initialStatePromiseRef.current.promise.resolve(null);
        },
      );
    }

    workspace.onBeforeSwitch = () => {
      if (collabAPI?.isCollaborating()) {
        collabAPI.stopCollaboration(false);
      }
    };

    const onHashChange = (event: HashChangeEvent) => {
      event.preventDefault();
      followLink(collabAPI, excalidrawAPI).catch((error) =>
        setErrorMessage(error.message),
      );
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      LocalData.saveSettings.flush();
      workspace.flush();
      if (
        LocalData.fileStorage.shouldPreventUnload(
          excalidrawAPI.getSceneElements(),
        ) &&
        import.meta.env.VITE_APP_DISABLE_PREVENT_UNLOAD !== "true"
      ) {
        preventUnload(event);
      }
    };
    window.addEventListener(EVENT.HASHCHANGE, onHashChange, false);
    window.addEventListener(EVENT.BEFORE_UNLOAD, onBeforeUnload);
    return () => {
      window.removeEventListener(EVENT.HASHCHANGE, onHashChange, false);
      window.removeEventListener(EVENT.BEFORE_UNLOAD, onBeforeUnload);
    };
  }, [isCollabDisabled, collabAPI, excalidrawAPI]);

  const onChange = (
    elements: readonly OrderedExcalidrawElement[],
    appState: AppState,
  ) => {
    if (collabAPI?.isCollaborating()) {
      collabAPI.syncElements();
    }
    workspace.onEditorChange(appState);
    LocalData.saveSettings(appState);
    matchPageToCanvas(appState, isPresenting);
    if (IS_DESKTOP) {
      notePaint(appState.isLoading);
    }

    // Render the debug scene if the debug canvas is available
    if (debugCanvasRef.current && excalidrawAPI) {
      debugRenderer(
        debugCanvasRef.current,
        appState,
        elements,
        window.devicePixelRatio,
      );
    }
  };

  const [latestShareableLink, setLatestShareableLink] = useState<string | null>(
    null,
  );

  const onExportToBackend = useCallback(
    async (
      exportedElements: readonly NonDeletedExcalidrawElement[],
      appState: Partial<AppState>,
      files: BinaryFiles,
    ) => {
      if (exportedElements.length === 0) {
        throw new Error(t("alerts.cannotExportEmptyCanvas"));
      }
      try {
        const { url, errorMessage } = await exportToBackend(
          exportedElements,
          {
            ...appState,
            viewBackgroundColor: appState.exportBackground
              ? appState.viewBackgroundColor
              : getDefaultAppState().viewBackgroundColor,
          },
          files,
        );

        if (errorMessage) {
          throw new Error(errorMessage);
        }

        if (url) {
          setLatestShareableLink(url);
        }
      } catch (error: any) {
        if (error.name !== "AbortError") {
          console.error(error);
          throw new Error(error.message);
        }
      }
    },
    [],
  );

  const uiOptions = useMemo(
    () => ({
      ...UI_OPTIONS,
      getFormFactor,
      canvasActions: {
        ...UI_OPTIONS.canvasActions,
        export: { onExportToBackend },
      },
    }),
    [onExportToBackend],
  );

  const renderCustomStats = (
    elements: readonly NonDeletedExcalidrawElement[],
    appState: UIAppState,
  ) => {
    return (
      <CustomStats
        setToast={(message) => excalidrawAPI!.setToast({ message })}
        appState={appState}
        elements={elements}
      />
    );
  };

  const isOffline = useAtomValue(isOfflineAtom);

  const onCollabDialogOpen = useCallback(
    () => setShareDialogState({ isOpen: true, type: "collaborationOnly" }),
    [setShareDialogState],
  );

  useAppShortcuts(excalidrawAPI);
  const commands = useCommands({
    excalidrawAPI,
    collabAPI,
    editorTheme,
    setAppTheme,
  });

  // browsers generally prevent infinite self-embedding, there are
  // cases where it still happens, and while we disallow self-embedding
  // by not whitelisting our own origin, this serves as an additional guard
  if (isSelfEmbedding) {
    return (
      <div className="self-embedding">
        <h1>I'm not a pretzel!</h1>
      </div>
    );
  }

  return (
    <div
      style={{ height: "100%" }}
      className={clsx("excalidraw-app", {
        "is-collaborating": isCollaborating,
        "is-presenting": isPresenting,
      })}
    >
      <Excalidraw
        excalidrawAPI={excalidrawRefCallback}
        onChange={onChange}
        onPaste={(data) =>
          // numbers can become a chart, so the editor asks about those
          !(
            excalidrawAPI &&
            !data.spreadsheet &&
            !data.elements &&
            ((IS_DESKTOP && openPastedLink(data.text, excalidrawAPI)) ||
              pasteTable(excalidrawAPI, data.text))
          )
        }
        // its server only works for excalidraw.com
        aiEnabled={false}
        onLibraryChange={workspace.onLibraryChange}
        initialData={initialStatePromiseRef.current.promise}
        isCollaborating={isCollaborating}
        onPointerUpdate={
          isCollaborating
            ? collabAPI?.onPointerUpdate
            : workspace.onPointerUpdate
        }
        onSceneFileOpen={async (scene, fileName) => {
          await openSceneAsBoard(scene, fileName);
          excalidrawAPI?.setToast({ message: "Opened as a new board" });
        }}
        UIOptions={uiOptions}
        langCode={langCode}
        renderCustomStats={renderCustomStats}
        detectScroll={false}
        handleKeyboardGlobally={true}
        autoFocus={true}
        theme={editorTheme}
        renderTopLeftUI={(isMobile) => <BoardHeader isMobile={isMobile} />}
        renderToolbarExtra={(isMobile) =>
          excalidrawAPI && (
            <>
              <AddPanel api={excalidrawAPI} isMobile={isMobile} />
              {!isMobile && <CommentButton />}
            </>
          )
        }
        renderTopRightUI={(isMobile) => {
          if (isMobile) {
            return null;
          }
          return (
            <div className="excalidraw-ui-top-right">
              {collabError.message && <CollabError collabError={collabError} />}
              {collabAPI && !isCollabDisabled && (
                <LiveCollaborationTrigger
                  isCollaborating={isCollaborating}
                  onSelect={() =>
                    setShareDialogState({ isOpen: true, type: "share" })
                  }
                  editorInterface={editorInterface}
                />
              )}
              <AccountButton />
            </div>
          );
        }}
        renderEmbeddable={IS_DESKTOP ? renderEmbeddable : undefined}
        libraryReturnUrl={IS_DESKTOP ? "dyldraw://open/" : undefined}
        onLinkOpen={(element, event) => {
          if (IS_DESKTOP && element.link && excalidrawAPI) {
            event.preventDefault();
            void openLink(element.link, excalidrawAPI);
            return;
          }
          if (element.link && isElementLink(element.link)) {
            event.preventDefault();
            excalidrawAPI?.scrollToContent(element.link, { animate: true });
          }
        }}
      >
        <AppMainMenu
          excalidrawAPI={excalidrawAPI}
          onCollabDialogOpen={onCollabDialogOpen}
          isCollaborating={isCollaborating}
          isCollabEnabled={!isCollabDisabled}
          theme={appTheme}
          setTheme={setAppTheme}
          refresh={() => forceRefresh((prev) => !prev)}
        />
        <AppWelcomeScreen />
        <AppFooter onChange={() => excalidrawAPI?.refresh()} />

        {isCollaborating && isOffline && (
          <div className="alert alert--warning">
            {t("alerts.collabOfflineWarning")}
          </div>
        )}
        {latestShareableLink && (
          <ShareableLinkDialog
            link={latestShareableLink}
            onCloseRequest={() => setLatestShareableLink(null)}
            setErrorMessage={setErrorMessage}
          />
        )}
        {excalidrawAPI && !isCollabDisabled && (
          <Collab excalidrawAPI={excalidrawAPI} />
        )}

        <ShareDialog
          collabAPI={collabAPI}
          onExportToBackend={async () => {
            if (excalidrawAPI) {
              try {
                await onExportToBackend(
                  excalidrawAPI.getSceneElements(),
                  excalidrawAPI.getAppState(),
                  excalidrawAPI.getFiles(),
                );
              } catch (error: any) {
                setErrorMessage(error.message);
              }
            }
          }}
        />

        <AppSidebar />

        {errorMessage && (
          <ErrorDialog onClose={() => setErrorMessage("")}>
            {errorMessage}
          </ErrorDialog>
        )}

        <Suspense fallback={null}>
          {boardsView && <BoardsDialog />}
          {isAuthDialogOpen && <AuthDialog />}
          {isReplaceDialogOpen && excalidrawAPI && (
            <ReplaceDialog api={excalidrawAPI} />
          )}
          {isDiagramDialogOpen && excalidrawAPI && (
            <DiagramDialog api={excalidrawAPI} />
          )}
          {isPresenting && excalidrawAPI && (
            <Presentation api={excalidrawAPI} />
          )}
        </Suspense>
        {DesktopBridge && excalidrawAPI && (
          <Suspense fallback={null}>
            <DesktopBridge
              api={excalidrawAPI}
              theme={appTheme}
              setTheme={setAppTheme}
            />
          </Suspense>
        )}
        {isMinimapOpen && !isPresenting && excalidrawAPI && (
          <Minimap api={excalidrawAPI} />
        )}

        {!isPresenting && excalidrawAPI && <QuickConnect api={excalidrawAPI} />}
        {!isPresenting && excalidrawAPI && (
          <TableControls api={excalidrawAPI} />
        )}
        {!isPresenting && excalidrawAPI && <CommentLayer api={excalidrawAPI} />}
        {!isPresenting && excalidrawAPI && (
          <WorkshopLayer api={excalidrawAPI} />
        )}

        <CommandPalette customCommandPaletteItems={commands} />
        {isVisualDebuggerEnabled() && excalidrawAPI && (
          <DebugCanvas
            appState={excalidrawAPI.getAppState()}
            scale={window.devicePixelRatio}
            ref={debugCanvasRef}
          />
        )}
      </Excalidraw>
    </div>
  );
};

const ExcalidrawApp = () => {
  return (
    <TopErrorBoundary>
      <Provider store={appJotaiStore}>
        <ExcalidrawWrapper />
      </Provider>
    </TopErrorBoundary>
  );
};

export default ExcalidrawApp;
