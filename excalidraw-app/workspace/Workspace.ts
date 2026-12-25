import { isHiddenElement } from "@excalidraw/element";
import {
  CaptureUpdateAction,
  getSceneVersion,
  reconcileElements,
  restoreAppState,
  restoreElements,
} from "@excalidraw/excalidraw";
import { bumpVersion, isInvisiblySmallElement } from "@excalidraw/element";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { restoreLibraryItems } from "@excalidraw/excalidraw/data/restore";
import {
  DEFAULT_CANVAS_BACKGROUND,
  setCanvasPattern,
} from "@excalidraw/excalidraw/scene/canvasPattern";
import throttle from "lodash.throttle";

import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import type {
  ExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  LibraryItems,
} from "@excalidraw/excalidraw/types";

import { LibraryIndexedDBAdapter, LocalData } from "../data/LocalData";
import { afterFirstPaint } from "../desktop/boot";
import { IS_DESKTOP } from "../desktop/isDesktop";
import { mark } from "../desktop/native";
import {
  importFromLocalStorage,
  importUsernameFromLocalStorage,
} from "../data/localStorage";

import { BoardSyncEngine } from "./BoardSyncEngine";
import { LibrarySync } from "./LibrarySync";
import { Presence } from "./Presence";
import { getAutomaticName } from "./boardName";
import { createId } from "./clientIdentity";
import { createHeadlessScene } from "./headlessScene";
import { ImageSync, cleanUpImages } from "./images";
import { clearJournal, localStore, writeJournal } from "./localStore";
import { renderPreview } from "./previews";
import {
  accountAtom,
  boardsAtom,
  currentBoardIdAtom,
  boardListAtom,
  storageErrorAtom,
  store,
  syncStatusAtom,
} from "./state";
import { SHARED_BOARD_FIELDS } from "./types";
import { CLOUD_PATIENCE } from "./ui";
import { createVersion, listVersions, readVersion } from "./versions";

import type { SceneAdapter } from "./BoardSyncEngine";
import type * as Cloud from "./cloud";
import type { BoardVersion, StoredScene } from "./localStore";
import type { Account } from "./state";
import type {
  BoardMeta,
  CanvasPattern,
  LocalBoard,
  SharedBoardField,
  SyncStatus,
} from "./types";
import type { CloudHandle } from "./versions";

const LAST_BOARD_KEY = "dyldraw-last-board";
const SESSION_KEY = "dyldraw-session";
const VIEW_PREFIX = "dyldraw-view:";
const PURGE_KEY = "dyldraw-purge";
const LEGACY_IMPORTED_KEY = "dyldraw-legacy-imported";
const ROOM_PREFIX = "dyldraw-room:";

const VERSION_INTERVAL = 10 * 60 * 1000;
const PREVIEW_DELAY = 3500;
/** big drawings take a while to render, so theirs come less often */
const PREVIEW_LOAD = 1 / 60;
const CLOUD_PREVIEW_INTERVAL = 5 * 60_000;
const BACKGROUND_SYNC_TIMEOUT = 45_000;
/** how long other windows get to answer */
const PEER_PATIENCE = 300;
/** boards kept ready for offline use without having been opened here */
const PREFETCHED_BOARDS = 12;

export type CloudModule = typeof Cloud;

let cloudModule: Promise<CloudModule> | null = null;

/** Firebase is ~100 kB gzipped, so it's only loaded once it's needed. */
export const loadCloud = () => {
  if (!cloudModule) {
    cloudModule = import("./cloud");
    cloudModule.catch(() => {
      cloudModule = null;
    });
  }
  return cloudModule;
};

const readStorage = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorage = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // private mode; everything still works for this visit
  }
};

/** Whether Firebase was ever here. It's too big to download just to ask it. */
const hasSignedInBefore = async () => {
  try {
    const databases = await indexedDB.databases();
    return databases.some(({ name }) => name === "firebaseLocalStorageDb");
  } catch {
    // older browsers can't tell
    return true;
  }
};

const whenIdle = (run: () => void, timeout = 4000) => {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout });
  } else {
    // the Mac app draws its first board around that time
    setTimeout(run, IS_DESKTOP ? 2000 : 200);
  }
};

export const getBoardIdFromUrl = (url = window.location.href) =>
  url.match(/#board=([\w-]+)/)?.[1] ?? null;

type PeerMessage =
  | { type: "elements"; boardId: string; elements: ExcalidrawElement[] }
  | { type: "boards"; boards: LocalBoard[] }
  | { type: "removed"; boardId: string }
  | { type: "what's open?" }
  | { type: "open"; boardId: string }
  | { type: "signed-out"; uid: string };

/**
 * The person's boards and the one that's open.
 *
 * Nothing here is ever "saved" or "loaded" by hand: whatever happens on the
 * canvas is stored on this device within a fraction of a second and, when
 * signed in, streamed to every other device showing the same board.
 */
export class Workspace {
  private api: ExcalidrawImperativeAPI | null = null;
  private engine: BoardSyncEngine | null = null;
  private presence: Presence | null = null;
  private images: ImageSync | null = null;
  private cloud: CloudHandle = null;

  private boards = new Map<string, LocalBoard>();
  private currentId: string | null = null;
  /** what storage held when the current board was opened */
  private opened: StoredScene | null = null;
  private switching: Promise<unknown> = Promise.resolve();
  /** a linked board we haven't heard of (yet) */
  private wantedBoardId: string | null = null;

  private channel: BroadcastChannel | null = null;
  private authSubscribed = false;
  private hasWarned = false;
  private stopBoards: (() => void) | null = null;
  private boardsKnown = false;
  private retryBoards: number | null = null;
  private boardListTimer: number | null = null;

  private lastVersionAt = new Map<string, number>();
  private lastCount = 0;
  private lastCloudPreviewAt = 0;
  private previewTimer: number | null = null;
  private previewDelay = PREVIEW_DELAY;
  private unsentPreview: { boardId: string; dataURL: string } | null = null;
  private viewSaver = throttle(() => this.saveView(), 500);
  private boardListeners = new Set<(boardId: string) => void>();
  private started = false;
  private inRoom = false;
  /** boards the person opened or made on purpose, even if they're blank */
  private askedFor = new Set<string>();
  private library: LibrarySync | null = null;
  /** gets a chance to end a live session before another board is shown */
  onBeforeSwitch: (() => void) | null = null;

  // ---------------------------------------------------------------------------
  // starting up
  // ---------------------------------------------------------------------------

  private startup: Promise<void> | null = null;

  private start() {
    if (!this.startup) {
      this.startup = (async () => {
        try {
          const boards = await localStore.loadBoards();
          this.boards = new Map(boards.map((board) => [board.id, board]));
        } catch (error) {
          console.error(error);
          this.onStorageError();
        }
        if (IS_DESKTOP) {
          mark("boards loaded");
        }
        this.publish();
        this.listen();
      })();
    }
    return this.startup;
  }

  private listen() {
    if (this.started) {
      return;
    }
    this.started = true;

    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel("dyldraw");
      this.channel.onmessage = ({ data }: MessageEvent<PeerMessage>) =>
        this.onPeerMessage(data);
    }

    window.addEventListener("online", () => this.onConnectionChange(true));
    window.addEventListener("offline", () => this.onConnectionChange(false));
    window.addEventListener("pagehide", () => this.onLeave());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.flush();
        this.sendNow();
        this.updatePreviewNow();
      }
    });

    // Only fetch Firebase right away for people who were signed in last time
    const session = readStorage(SESSION_KEY);
    if (session) {
      if (IS_DESKTOP) {
        // the board is here already, so nobody waits for Firebase
        void afterFirstPaint().then(() => this.connectAccount());
      } else {
        void this.connectAccount();
      }
    } else if (session === null) {
      // first visit with this version: we don't know, so have a look
      void hasSignedInBefore().then((hasAccount) => {
        if (hasAccount) {
          whenIdle(() => void this.connectAccount(), 3000);
        } else if (!this.authSubscribed) {
          writeStorage(SESSION_KEY, "");
          store.set(accountAtom, null);
        }
      });
    } else {
      store.set(accountAtom, null);
    }
    whenIdle(() => void cleanUpImages(), 20_000);
  }

  ready() {
    return this.start();
  }

  /** whether the link points to a board that hasn't arrived here yet */
  isWaitingForBoard() {
    return !!this.wantedBoardId;
  }

  /**
   * Opens a board as soon as the list from the account is here. Returns `false`
   * if there's nothing to wait for.
   */
  waitForBoard(boardId: string) {
    if (this.boardsKnown || !this.isSignedIn()) {
      return false;
    }
    this.wantedBoardId = boardId;
    return true;
  }

  /** The board to show first. */
  async loadInitialScene(
    opts: { boardId?: string; name?: string } = {},
  ): Promise<ExcalidrawInitialDataState> {
    await this.start();
    if (this.engine) {
      // the editor has been mounted anew
      await this.closeCurrent();
    }

    if (opts.boardId) {
      await this.importLegacyLocalScene();
      return this.readBoard(
        this.boards.get(opts.boardId) ??
          this.addBoard({
            id: opts.boardId,
            ...(opts.name && { name: opts.name }),
          }),
      );
    }

    if (new URLSearchParams(window.location.search).has("new")) {
      window.history.replaceState({}, "", window.location.pathname);
      const board = this.addBoard();
      this.askedFor.add(board.id);
      return this.readBoard(board);
    }

    const linked = getBoardIdFromUrl();
    if (linked && !this.boards.has(linked)) {
      this.wantedBoardId = linked;
    } else if (linked && readStorage(SESSION_KEY)) {
      this.askedFor.add(linked);
    }
    await this.importLegacyLocalScene();

    const candidates = [linked, readStorage(LAST_BOARD_KEY)];
    let board = candidates
      .map((id) => (id ? this.boards.get(id) : null))
      .find((entry) => entry && this.isVisible(entry) && !entry.trashedAt);
    board ??= this.mostRecentBoard() ?? this.addBoard();

    return this.readBoard(board);
  }

  private async readBoard(
    board: LocalBoard,
  ): Promise<ExcalidrawInitialDataState> {
    let scene: StoredScene;
    try {
      scene = await localStore.loadScene(board.id);
    } catch (error) {
      console.error(error);
      this.onStorageError();
      scene = {
        elements: [],
        acked: new Map(),
        persisted: new Map(),
        cursor: null,
      };
    }
    this.opened = scene;
    this.setCurrent(board.id);
    setCanvasPattern(board.pattern);

    const view = this.readView(board.id);
    return {
      elements: restoreElements(scene.elements, null, {
        repairBindings: true,
        deleteInvisibleElements: true,
      }),
      appState: {
        // tools, colors and settings are the same wherever you go
        ...(this.api && !this.api.getAppState().isLoading
          ? null
          : importFromLocalStorage().appState),
        scrollX: 0,
        scrollY: 0,
        zoom: getDefaultAppState().zoom,
        viewBackgroundColor: board.background ?? DEFAULT_CANVAS_BACKGROUND,
        name: board.name,
        ...view,
      },
      scrollToContent: !view,
    };
  }

  /** Called on every editor change. Hot path – keep it cheap. */
  onEditorChange(appState: AppState) {
    if (!this.api || appState.isLoading) {
      return;
    }
    if (!this.engine) {
      if (!this.opened) {
        return;
      }
      this.startEngine();
    }
    this.engine?.noteChange();
    this.images?.check();
    this.viewSaver();

    const board = this.current;
    if (
      board &&
      appState.viewBackgroundColor !==
        (board.background ?? DEFAULT_CANVAS_BACKGROUND)
    ) {
      this.patchBoard(board.id, { background: appState.viewBackgroundColor });
    }
  }

  attach(api: ExcalidrawImperativeAPI) {
    if (this.api === api) {
      return;
    }
    if (this.api) {
      this.presence?.stop();
      this.presence = null;
      this.engine?.dispose();
      this.engine = null;
    }
    this.api = api;
    this.images = new ImageSync(api);
    this.warnAboutStorage();
    if (this.cloud) {
      void this.images.connect(this.cloud.api, this.cloud.uid);
      this.connectLibrary();
    }
  }

  getAPI() {
    return this.api;
  }

  /** The browser refuses to keep anything, and that has to be hard to miss. */
  private onStorageError() {
    store.set(storageErrorAtom, true);
    this.warnAboutStorage();
  }

  private warnAboutStorage() {
    if (this.api && !this.hasWarned && store.get(storageErrorAtom)) {
      this.hasWarned = true;
      this.api.setToast({
        message: IS_DESKTOP
          ? "Your drawing isn't being saved. Make some room on this Mac's disk, then open Dyldraw again."
          : "Your drawing isn't being saved. Allow site data for this page, or leave private browsing.",
        duration: Infinity,
        closable: true,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // live sessions with other people
  // ---------------------------------------------------------------------------

  setInRoom(inRoom: boolean) {
    this.inRoom = inRoom;
    if (this.images) {
      this.images.inRoom = inRoom;
    }
    // the session shows everybody's cursors itself
    this.updatePresence();
  }

  /** Joining a session again continues with the same board. */
  linkRoom(roomId: string) {
    if (this.currentId) {
      writeStorage(ROOM_PREFIX + roomId, this.currentId);
    }
  }

  getRoomBoardId(roomId: string) {
    const known = readStorage(ROOM_PREFIX + roomId);
    return known && this.boards.has(known) ? known : `r-${roomId}`;
  }

  showBoardInUrl() {
    if (this.currentId) {
      this.updateUrl(this.currentId, true);
    }
  }

  onPointerUpdate = (payload: Parameters<Presence["onPointer"]>[0]) => {
    this.presence?.onPointer(payload);
  };

  // ---------------------------------------------------------------------------
  // the open board
  // ---------------------------------------------------------------------------

  get current() {
    return this.currentId ? this.boards.get(this.currentId) ?? null : null;
  }

  private setCurrent(boardId: string) {
    this.currentId = boardId;
    store.set(currentBoardIdAtom, boardId);
    writeStorage(LAST_BOARD_KEY, boardId);
    this.lastCount = this.boards.get(boardId)?.count ?? 0;
    this.boardListeners.forEach((listener) => listener(boardId));
  }

  onBoardOpened(listener: (boardId: string) => void) {
    this.boardListeners.add(listener);
    return () => {
      this.boardListeners.delete(listener);
    };
  }

  private createSceneAdapter(api: ExcalidrawImperativeAPI): SceneAdapter {
    return {
      getElements: () => api.getSceneElementsIncludingDeleted(),
      getElementsMap: () => api.getSceneElementsMapIncludingDeleted(),
      getBusyIds: () => {
        const state = api.getAppState();
        const busy = new Set<string>();
        for (const element of [
          state.editingTextElement,
          state.resizingElement,
          state.newElement,
          state.multiElement,
        ]) {
          if (element) {
            busy.add(element.id);
          }
        }
        if (
          state.selectedElementsAreBeingDragged ||
          state.isResizing ||
          state.isRotating ||
          state.isCropping
        ) {
          Object.keys(state.selectedElementIds).forEach((id) => busy.add(id));
        }
        return busy;
      },
      isSyncable: (element) => !isInvisiblySmallElement(element),
      applyRemote: (records) => {
        const existing = api.getSceneElementsIncludingDeleted();
        const existingMap = api.getSceneElementsMapIncludingDeleted();
        const incoming: ExcalidrawElement[] = [];
        for (const { id, deleted, element, version, nonce } of records) {
          if (element && !deleted) {
            incoming.push(element);
            continue;
          }
          const local = existingMap.get(id);
          if (local) {
            incoming.push({
              ...local,
              isDeleted: true,
              version,
              versionNonce: nonce,
              updated: Date.now(),
            });
          }
        }
        api.updateScene({
          elements: reconcileElements(
            existing,
            restoreElements(incoming, existing) as RemoteExcalidrawElement[],
            api.getAppState(),
          ),
          // other people's changes aren't ours to undo
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        this.images?.check();
        this.schedulePreview();
      },
      bumpAbove: (element, version) => {
        bumpVersion(element, version);
      },
    };
  }

  private startEngine() {
    const { api, opened, current: board } = this;
    if (!api || !opened || !board) {
      return;
    }
    this.opened = null;
    const engine = new BoardSyncEngine({
      boardId: board.id,
      scene: this.createSceneAdapter(api),
      persistence: { write: localStore.writeElements },
      snapshot: opened,
      onStatus: (status) => this.onSyncStatus(board.id, status),
      onLocalChange: (elements) => this.onActivity(board.id, elements),
      onSaveError: (error) => {
        console.error(error);
        this.onStorageError();
      },
    });
    this.engine = engine;
    engine.setWatched(false);
    store.set(syncStatusAtom, engine.getStatus());
    void engine.flushLocal().then(() => clearJournal(board.id));
    this.connectBoard();
    this.keepOpeningVersion(board);
    this.schedulePreview();
  }

  private connectBoard() {
    const { engine } = this;
    const cloud = this.cloudFor(this.current);
    if (engine && cloud) {
      engine.setOnline(navigator.onLine !== false);
      engine.connect(cloud.api.createTransport(cloud.uid));
    }
    this.updatePresence();
  }

  private updatePresence() {
    this.presence?.stop();
    this.presence = null;
    const { engine, api, current: board } = this;
    const cloud = this.cloudFor(board);
    if (engine && api && cloud && board && !this.inRoom) {
      this.presence = new Presence({
        cloud: cloud.api,
        uid: cloud.uid,
        boardId: board.id,
        api,
        onWatched: (watched) => engine.setWatched(watched),
      });
      this.presence.start();
    }
  }

  private onSyncStatus(boardId: string, status: SyncStatus) {
    if (boardId === this.currentId) {
      store.set(syncStatusAtom, status);
    }
    const board = this.boards.get(boardId);
    if (!board) {
      return;
    }
    if (status.state === "synced") {
      if (board.hasUnsyncedElements || board.pulledAt !== board.updatedAt) {
        this.updateLocal(boardId, {
          hasUnsyncedElements: false,
          pulledAt: board.updatedAt,
        });
      }
    } else if (status.pending && !board.hasUnsyncedElements) {
      this.updateLocal(boardId, { hasUnsyncedElements: true });
    }
  }

  /** The drawing changed here (or in another tab of this browser). */
  private onActivity(boardId: string, changed: ExcalidrawElement[]) {
    this.tellPeers({ type: "elements", boardId, elements: changed });

    const { api } = this;
    const board = this.boards.get(boardId);
    if (!api || !board || boardId !== this.currentId) {
      return;
    }
    const visible = api.getSceneElements();
    const patch: Partial<BoardMeta> = {
      updatedAt: Date.now(),
      count: visible.length,
    };
    if (board.autoNamed) {
      patch.name = getAutomaticName(visible) ?? board.name;
    }
    if (!visible.length && this.lastCount >= 3) {
      // the canvas was just cleared: keep what was there
      const justDeleted = api
        .getSceneElementsIncludingDeleted()
        .filter((element) => element.updated > Date.now() - 3000)
        .map((element) => ({ ...element, isDeleted: false }));
      void this.addVersion(board, justDeleted, "Before clearing");
    } else if (
      Date.now() - (this.lastVersionAt.get(boardId) ?? 0) >
      VERSION_INTERVAL
    ) {
      void this.addVersion(board, visible);
    }
    this.lastCount = visible.length;
    this.patchBoard(boardId, patch, { quiet: true });
    if (board.owner && this.cloud) {
      this.updateLocal(boardId, { hasUnsyncedElements: true });
    }
    this.schedulePreview();
  }

  openBoard(
    boardId: string,
    opts: { replaceUrl?: boolean; keepUrl?: boolean } = {},
  ) {
    // one at a time: a fast double click must not interleave two switches
    const run = this.switching.then(() => this.switchTo(boardId, opts));
    this.switching = run.catch((error) => console.error(error));
    return run;
  }

  private async switchTo(
    boardId: string,
    opts: { replaceUrl?: boolean; keepUrl?: boolean },
  ) {
    const board = this.boards.get(boardId);
    const { api } = this;
    if (!board || !api) {
      return false;
    }
    if (!opts.keepUrl) {
      this.updateUrl(boardId, opts.replaceUrl);
    }
    if (boardId === this.currentId) {
      return true;
    }
    this.onBeforeSwitch?.();
    await this.closeCurrent();

    const scene = await this.readBoard(board);
    this.images?.reset();
    api.updateScene({
      elements: scene.elements,
      appState: {
        ...restoreAppState(scene.appState, api.getAppState()),
        ...(scene.appState as Partial<AppState>),
        selectedElementIds: {},
        selectedGroupIds: {},
        editingGroupId: null,
        selectedLinearElement: null,
        activeEmbeddable: null,
        croppingElementId: null,
        isLoading: false,
        // the same tools and settings, wherever you go
        openMenu: null,
        openPopup: null,
        openDialog: null,
      } as unknown as AppState,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.history.clear();
    if (scene.scrollToContent) {
      this.showEverything();
    }
    this.startEngine();
    this.images?.check(0);
    return true;
  }

  private showEverything() {
    const { api } = this;
    if (!api) {
      return;
    }
    if (api.getSceneElements().length) {
      api.scrollToContent(undefined, {
        fitToContent: true,
        animate: false,
      });
    } else {
      api.updateScene({
        appState: {
          scrollX: 0,
          scrollY: 0,
          zoom: getDefaultAppState().zoom,
        },
      });
    }
  }

  private async closeCurrent() {
    const { engine } = this;
    this.saveView();
    this.updatePreviewNow();
    this.presence?.stop();
    this.presence = null;
    this.pushBoardsLater.flush();
    if (engine) {
      const closing = this.currentId;
      await engine.flushLocal();
      const { state } = engine.getStatus();
      engine.dispose();
      this.engine = null;
      if (closing && state !== "synced" && state !== "local") {
        void this.syncInBackground(closing);
      }
    }
  }

  private updateUrl(boardId: string, replace = false) {
    const url = `${window.location.pathname}${window.location.search}#board=${boardId}`;
    if (window.location.hash === `#board=${boardId}`) {
      return;
    }
    window.history[replace ? "replaceState" : "pushState"]({}, "", url);
  }

  // ---------------------------------------------------------------------------
  // where you were looking
  // ---------------------------------------------------------------------------

  private readView(boardId: string) {
    try {
      const view = JSON.parse(readStorage(VIEW_PREFIX + boardId) ?? "null");
      if (view) {
        return {
          scrollX: view.x,
          scrollY: view.y,
          zoom: { value: view.z },
        } as Pick<AppState, "scrollX" | "scrollY" | "zoom">;
      }
    } catch {
      // start at the content then
    }
    return null;
  }

  private saveView() {
    const state = this.api?.getAppState();
    if (state && this.currentId && !state.isLoading) {
      writeStorage(
        VIEW_PREFIX + this.currentId,
        JSON.stringify({
          x: Math.round(state.scrollX),
          y: Math.round(state.scrollY),
          z: state.zoom.value,
        }),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // managing boards
  // ---------------------------------------------------------------------------

  private isVisible(board: LocalBoard) {
    const account = store.get(accountAtom);
    const uid =
      account === undefined ? readStorage(SESSION_KEY) || null : account?.uid;
    return board.owner === null || board.owner === uid;
  }

  private mostRecentBoard(except?: string) {
    let recent: LocalBoard | null = null;
    for (const board of this.boards.values()) {
      if (
        board.id !== except &&
        !board.trashedAt &&
        this.isVisible(board) &&
        (!recent || board.updatedAt > recent.updatedAt)
      ) {
        recent = board;
      }
    }
    return recent;
  }

  private publish() {
    store.set(
      boardsAtom,
      [...this.boards.values()].filter((board) => this.isVisible(board)),
    );
  }

  private addBoard(props: Partial<LocalBoard> = {}) {
    const now = Date.now();
    const board: LocalBoard = {
      id: createId(),
      name: "Untitled",
      autoNamed: !props.name,
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      pinned: false,
      background: null,
      pattern: "none",
      count: 0,
      owner: this.cloud?.uid ?? (readStorage(SESSION_KEY) || null),
      inCloud: false,
      dirty: [],
      hasUnsyncedElements: false,
      pulledAt: 0,
      ...props,
    };
    this.boards.set(board.id, board);
    this.persistBoards([board]);
    return board;
  }

  private persistBoards(boards: LocalBoard[]) {
    this.publish();
    void localStore.putBoards(boards).catch((error) => {
      console.error(error);
      this.onStorageError();
    });
    this.tellPeers({ type: "boards", boards });
  }

  /** bookkeeping of this device only */
  private updateLocal(boardId: string, patch: Partial<LocalBoard>) {
    const board = this.boards.get(boardId);
    if (board) {
      const next = { ...board, ...patch };
      this.boards.set(boardId, next);
      this.persistBoards([next]);
    }
  }

  private patchBoard(
    boardId: string,
    patch: Partial<BoardMeta>,
    opts: { quiet?: boolean } = {},
  ) {
    const board = this.boards.get(boardId);
    if (!board) {
      return;
    }
    const changed = (Object.keys(patch) as SharedBoardField[]).filter(
      (field) => patch[field] !== board[field],
    );
    if (!changed.length) {
      return;
    }
    const next = {
      ...board,
      ...patch,
      dirty: [...new Set([...board.dirty, ...changed])],
    };
    this.boards.set(boardId, next);
    this.persistBoards([next]);
    // the other devices don't know about a new board until it's been sent
    if (opts.quiet && next.inCloud) {
      this.pushBoardsLater();
    } else {
      this.pushBoardsSoon();
    }
  }

  /** Creates a board without opening it. Existing ones are left as they are. */
  async addBoardWith(props: {
    id?: string;
    name?: string;
    elements?: readonly ExcalidrawElement[];
    files?: readonly BinaryFileData[];
    background?: string | null;
    pattern?: CanvasPattern;
  }) {
    await this.start();
    const existing = props.id && this.boards.get(props.id);
    if (existing) {
      if (existing.trashedAt) {
        this.restoreBoard(existing.id);
      }
      return existing.id;
    }
    const board = this.addBoard({
      ...(props.id && { id: props.id }),
      ...(props.name && { name: props.name }),
      background: props.background ?? null,
      pattern: props.pattern ?? "none",
      count: props.elements?.length ?? 0,
      hasUnsyncedElements: !!props.elements?.length,
    });
    if (props.elements?.length) {
      await this.writeScene(board.id, props.elements);
      if (props.files?.length) {
        await LocalData.fileStorage.saveFiles({
          elements: props.elements,
          files: Object.fromEntries(props.files.map((file) => [file.id, file])),
        });
      }
    }
    return board.id;
  }

  /** Creates a board and opens it. */
  async createBoard(
    props: Parameters<Workspace["addBoardWith"]>[0] & {
      replaceUrl?: boolean;
      keepUrl?: boolean;
    } = {},
  ) {
    const { replaceUrl, keepUrl, ...board } = props;
    const id = await this.addBoardWith(board);
    this.askedFor.add(id);
    await this.openBoard(id, { replaceUrl, keepUrl });
    return id;
  }

  hasBoard(boardId: string) {
    return this.boards.has(boardId);
  }

  getBoard(boardId: string) {
    return this.boards.get(boardId) ?? null;
  }

  /** The drawing of any board, e.g. to export it. */
  async readScene(boardId: string) {
    if (boardId === this.currentId) {
      await this.engine?.flushLocal();
    }
    const { elements } = await localStore.loadScene(boardId);
    return elements.filter((element) => !element.isDeleted);
  }

  private writeScene(boardId: string, elements: readonly ExcalidrawElement[]) {
    return localStore.writeElements(
      boardId,
      restoreElements(elements, null, { repairBindings: true }).map(
        (element) => ({ element, acked: null }),
      ),
      null,
    );
  }

  renameBoard(boardId: string, name: string) {
    const trimmed = name.trim().slice(0, 120);
    if (trimmed) {
      this.patchBoard(boardId, { name: trimmed, autoNamed: false });
    } else {
      const elements =
        boardId === this.currentId ? this.api?.getSceneElements() : null;
      this.patchBoard(boardId, {
        name: (elements && getAutomaticName(elements)) || "Untitled",
        autoNamed: true,
      });
    }
    if (boardId === this.currentId) {
      this.api?.updateScene({
        appState: { name: this.boards.get(boardId)?.name ?? null },
      });
    }
  }

  togglePinned(boardId: string) {
    this.patchBoard(boardId, { pinned: !this.boards.get(boardId)?.pinned });
  }

  setPattern(pattern: CanvasPattern) {
    if (this.currentId) {
      this.patchBoard(this.currentId, { pattern });
      this.showPattern(pattern);
    }
  }

  private showPattern(pattern: CanvasPattern) {
    if (setCanvasPattern(pattern)) {
      this.api?.refresh();
    }
  }

  async duplicateBoard(boardId: string) {
    const source = this.boards.get(boardId);
    if (!source) {
      return null;
    }
    if (boardId === this.currentId) {
      await this.engine?.flushLocal();
    }
    const { elements } = await localStore.loadScene(boardId);
    return this.createBoard({
      name: `${source.name} copy`,
      elements: elements.filter((element) => !element.isDeleted),
      background: source.background,
      pattern: source.pattern,
    });
  }

  /** @returns whether it can be restored */
  async trashBoard(boardId: string): Promise<boolean> {
    const board = this.boards.get(boardId);
    if (!board) {
      return false;
    }
    if (boardId === this.currentId) {
      const next = this.mostRecentBoard(boardId) ?? this.addBoard();
      await this.openBoard(next.id, { replaceUrl: true });
    }
    if (!board.count && board.autoNamed) {
      // nothing in it, so there's nothing to restore either
      await this.deleteBoardForever(boardId);
      return false;
    }
    this.patchBoard(boardId, { trashedAt: Date.now(), pinned: false });
    return true;
  }

  restoreBoard(boardId: string) {
    this.patchBoard(boardId, { trashedAt: null });
  }

  async deleteBoardForever(boardId: string) {
    const board = this.boards.get(boardId);
    if (!board) {
      return;
    }
    await this.removeLocal(boardId);
    if (board.owner && board.inCloud) {
      this.setPurgeList((ids) => [...new Set([...ids, boardId])]);
      await this.purge();
    }
  }

  async emptyTrash() {
    for (const board of [...this.boards.values()]) {
      if (board.trashedAt && this.isVisible(board)) {
        await this.deleteBoardForever(board.id);
      }
    }
  }

  private async removeLocal(boardId: string) {
    if (boardId === this.currentId) {
      const next = this.mostRecentBoard(boardId) ?? this.addBoard();
      await this.openBoard(next.id, { replaceUrl: true });
    }
    this.boards.delete(boardId);
    this.publish();
    writeStorage(VIEW_PREFIX + boardId, null);
    this.tellPeers({ type: "removed", boardId });
    await localStore.deleteBoard(boardId).catch((error) => {
      console.error(error);
    });
  }

  private setPurgeList(update: (ids: string[]) => string[]) {
    const uid = this.cloud?.uid;
    if (uid) {
      const key = `${PURGE_KEY}:${uid}`;
      const next = update(JSON.parse(readStorage(key) ?? "[]"));
      writeStorage(key, next.length ? JSON.stringify(next) : null);
      return next;
    }
    return [];
  }

  /** Finishes deleting boards, even if a previous attempt was cut short. */
  private async purge() {
    const { cloud } = this;
    if (!cloud) {
      return;
    }
    for (const boardId of this.setPurgeList((ids) => ids)) {
      try {
        await cloud.api.deleteBoard(cloud.uid, boardId);
        this.setPurgeList((ids) => ids.filter((id) => id !== boardId));
      } catch (error) {
        console.warn("Will finish deleting later", error);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // version history
  // ---------------------------------------------------------------------------

  private async addVersion(
    board: LocalBoard,
    elements: readonly ExcalidrawElement[],
    label?: string,
  ) {
    this.lastVersionAt.set(board.id, Date.now());
    try {
      return await createVersion(this.cloudFor(board), {
        boardId: board.id,
        elements,
        background: board.background,
        label,
      });
    } catch (error) {
      console.warn("Could not keep a version", error);
      return null;
    }
  }

  private cloudFor(board: LocalBoard | null): CloudHandle {
    return board && this.cloud && board.owner === this.cloud.uid
      ? this.cloud
      : null;
  }

  private keepOpeningVersion(board: LocalBoard) {
    if (this.lastVersionAt.has(board.id) || !board.count) {
      return;
    }
    this.lastVersionAt.set(board.id, Date.now());
    whenIdle(async () => {
      const known = await localStore.listVersions(board.id).catch(() => []);
      const newest = Math.max(0, ...known.map((version) => version.at));
      if (newest < board.updatedAt && board.id === this.currentId && this.api) {
        await this.addVersion(board, this.api.getSceneElements());
      }
    }, 10_000);
  }

  saveNamedVersion(label: string) {
    const { api, current } = this;
    return api && current
      ? this.addVersion(current, api.getSceneElements(), label)
      : null;
  }

  listVersions() {
    const { current } = this;
    return current
      ? listVersions(this.cloudFor(current), current.id)
      : Promise.resolve([]);
  }

  readVersion(version: BoardVersion) {
    return readVersion(this.cloudFor(this.current), version);
  }

  async restoreVersion(version: BoardVersion) {
    const { api, current } = this;
    if (!api || !current || version.boardId !== current.id) {
      return;
    }
    await this.addVersion(current, api.getSceneElements(), "Before restoring");
    const { elements, background } = await this.readVersion(version);
    const existing = api.getSceneElementsIncludingDeleted();
    const restored = new Map(elements.map((element) => [element.id, element]));
    const known = new Map(existing.map((element) => [element.id, element]));

    const next: ExcalidrawElement[] = elements.map((element) =>
      bumpVersion({ ...element }, known.get(element.id)?.version),
    );
    for (const element of existing) {
      if (!restored.has(element.id)) {
        next.push(
          // what people said since then is still worth reading
          element.isDeleted || isHiddenElement(element)
            ? element
            : bumpVersion({ ...element, isDeleted: true }),
        );
      }
    }
    api.updateScene({
      elements: restoreElements(next, null, { repairBindings: true }),
      appState: background ? { viewBackgroundColor: background } : undefined,
      // so that restoring can be undone
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  // ---------------------------------------------------------------------------
  // thumbnails
  // ---------------------------------------------------------------------------

  private schedulePreview() {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
    }
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      whenIdle(() => this.updatePreview());
    }, this.previewDelay);
  }

  /** for when somebody is about to see the thumbnail */
  updatePreviewNow() {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
      this.updatePreview();
    } else {
      this.sendPreview();
    }
  }

  private updatePreview() {
    const { api, current: board } = this;
    if (!api || !board) {
      return;
    }
    const cloud = this.cloudFor(board);
    const startedAt = performance.now();
    void renderPreview(board.id, {
      // a snapshot: this may finish after another board was opened
      elements: api.getSceneElements().slice(),
      background: board.background ?? DEFAULT_CANVAS_BACKGROUND,
      files: { ...api.getFiles() } as BinaryFiles,
    })
      .then((preview) => {
        this.previewDelay = Math.max(
          PREVIEW_DELAY,
          (performance.now() - startedAt) / PREVIEW_LOAD,
        );
        if (!cloud || !preview) {
          return;
        }
        this.unsentPreview = { boardId: board.id, dataURL: preview };
        if (
          Date.now() - this.lastCloudPreviewAt > CLOUD_PREVIEW_INTERVAL ||
          board.id !== this.currentId ||
          document.hidden
        ) {
          this.sendPreview();
        }
      })
      .catch((error) => console.warn("No thumbnail", error));
  }

  private sendPreview() {
    const { cloud, unsentPreview } = this;
    if (!cloud || !unsentPreview) {
      return;
    }
    const { boardId, dataURL } = unsentPreview;
    this.unsentPreview = null;
    this.lastCloudPreviewAt = Date.now();
    void cloud.api
      .savePreview(cloud.uid, boardId, dataURL)
      .catch((error) => console.warn("Thumbnail not in the cloud", error));
  }

  // ---------------------------------------------------------------------------
  // account
  // ---------------------------------------------------------------------------

  getCloud() {
    return this.cloud;
  }

  getSyncStatus() {
    return store.get(syncStatusAtom);
  }

  /** the person renamed this device */
  announceDevice() {
    this.presence?.announce();
  }

  /** Safe to call repeatedly. */
  async connectAccount() {
    if (this.authSubscribed) {
      return;
    }
    this.authSubscribed = true;
    try {
      const cloud = await loadCloud();
      cloud.subscribeToAuth((user) => {
        void this.onAuth(cloud, user);
      });
    } catch (error) {
      // offline without a cached copy; try again when the network is back
      console.warn("Can't reach the account service", error);
      this.authSubscribed = false;
      if (!readStorage(SESSION_KEY)) {
        store.set(accountAtom, null);
      }
    }
  }

  private async onAuth(cloud: CloudModule, user: Cloud.User | null) {
    await this.start();
    if (!user) {
      this.disconnectAccount();
      writeStorage(SESSION_KEY, "");
      store.set(accountAtom, null);
      this.publish();
      const { current } = this;
      if (this.wantedBoardId) {
        // keep looking for it, they might sign in now
        this.api?.setToast({
          message: "Sign in to open that board on this device.",
          duration: 6000,
        });
      }
      if (current && !this.isVisible(current)) {
        const next = this.mostRecentBoard() ?? this.addBoard();
        await this.openBoard(next.id, { replaceUrl: true });
      }
      return;
    }
    if (this.cloud?.uid === user.uid) {
      return;
    }
    this.disconnectAccount();
    writeStorage(SESSION_KEY, user.uid);
    this.cloud = { api: cloud, uid: user.uid };
    const account: Account = {
      uid: user.uid,
      name: user.displayName || user.email?.split("@")[0] || "You",
      email: user.email,
      photoURL: user.photoURL,
    };
    store.set(accountAtom, account);

    // drawings made before signing in come along
    const adopted: LocalBoard[] = [];
    for (const board of this.boards.values()) {
      if (board.owner === null) {
        const next = {
          ...board,
          owner: user.uid,
          hasUnsyncedElements: board.count > 0,
        };
        this.boards.set(board.id, next);
        adopted.push(next);
      }
    }
    if (adopted.length) {
      this.persistBoards(adopted);
    }
    this.publish();

    void this.images?.connect(cloud, user.uid);
    this.subscribeToBoards();
    this.connectBoard();
    this.connectLibrary();
  }

  private connectLibrary() {
    const { api, cloud } = this;
    this.library?.stop();
    this.library = null;
    if (!api || !cloud) {
      return;
    }
    const key = `library:${cloud.uid}`;
    this.library = new LibrarySync(
      {
        loadStored: async () => {
          const stored = await LibraryIndexedDBAdapter.load();
          return restoreLibraryItems(stored?.libraryItems, "unpublished");
        },
        update: (change) => api.updateLibrary({ libraryItems: change }),
        loadKnown: () => localStore.get<Record<string, string>>(key),
        saveKnown: (known) => localStore.set(key, known),
      },
      cloud.api.libraryTransport(cloud.uid),
    );
    void this.library.start().catch((error) => {
      console.warn("The library isn't syncing", error);
    });
  }

  onLibraryChange = (items: LibraryItems) => {
    this.library?.onLocalChange(items);
  };

  private disconnectAccount() {
    this.library?.stop();
    this.library = null;
    this.stopBoards?.();
    this.stopBoards = null;
    this.boardsKnown = false;
    this.stopWaitingForBoards();
    store.set(boardListAtom, "loading");
    if (this.retryBoards !== null) {
      window.clearTimeout(this.retryBoards);
      this.retryBoards = null;
    }
    this.presence?.stop();
    this.presence = null;
    this.engine?.disconnect();
    this.images?.disconnect();
    this.cloud = null;
  }

  async signOut() {
    const { cloud } = this;
    if (!cloud) {
      return;
    }
    await this.engine?.flushLocal();
    await this.waitUntilSynced(4000);
    const { uid } = cloud;
    const libraryIds = this.library?.getSyncedIds();
    this.disconnectAccount();
    if (libraryIds?.size) {
      // like the boards: it's in the account, so don't leave it here
      await localStore.set(`library:${uid}`, {});
      await this.api?.updateLibrary({
        libraryItems: (items) => items.filter(({ id }) => !libraryIds.has(id)),
      });
    }
    await cloud.api.signOut();
    // don't leave drawings behind on a shared computer, unless this is the
    // only copy; those come back when the person signs in again
    for (const board of [...this.boards.values()]) {
      if (
        board.owner === uid &&
        board.inCloud &&
        !board.hasUnsyncedElements &&
        !board.dirty.length
      ) {
        await this.removeLocalCopy(board.id);
      }
    }
    this.tellPeers({ type: "signed-out", uid });
  }

  private async removeLocalCopy(boardId: string) {
    if (boardId === this.currentId) {
      const next =
        [...this.boards.values()].find(
          (board) => board.owner === null && !board.trashedAt,
        ) ?? this.addBoard({ owner: null });
      await this.openBoard(next.id, { replaceUrl: true });
    }
    this.boards.delete(boardId);
    this.publish();
    await localStore.deleteBoard(boardId).catch(() => {});
  }

  private waitUntilSynced(timeout: number) {
    return new Promise<void>((resolve) => {
      const isDone = () => store.get(syncStatusAtom).state === "synced";
      if (!this.engine || isDone()) {
        return resolve();
      }
      const unsubscribe = store.sub(syncStatusAtom, () => {
        if (isDone()) {
          finish();
        }
      });
      const timer = setTimeout(() => finish(), timeout);
      const finish = () => {
        clearTimeout(timer);
        unsubscribe();
        resolve();
      };
    });
  }

  // ---------------------------------------------------------------------------
  // the list of boards in the cloud
  // ---------------------------------------------------------------------------

  private subscribeToBoards() {
    const { cloud } = this;
    if (!cloud) {
      return;
    }
    if (this.boardListTimer === null && !this.boardsKnown) {
      this.boardListTimer = window.setTimeout(
        () => store.set(boardListAtom, "unreachable"),
        CLOUD_PATIENCE,
      );
    }
    this.stopBoards?.();
    this.stopBoards = cloud.api.subscribeToBoards(
      cloud.uid,
      ({ changed, removed }, all) => {
        if (this.cloud !== cloud) {
          return;
        }
        this.mergeBoards(cloud.uid, changed);
        void this.dropRemovedBoards(removed, all);
        if (all && !this.boardsKnown) {
          this.boardsKnown = true;
          this.stopWaitingForBoards();
          store.set(boardListAtom, "known");
          void this.onBoardsKnown();
        } else if (this.boardsKnown) {
          void this.leaveBlankPage(true);
        }
      },
      (error) => {
        console.warn("Board list unavailable, retrying", error);
        if (!this.boardsKnown) {
          store.set(boardListAtom, "unreachable");
        }
        this.retryBoards = window.setTimeout(
          () => this.subscribeToBoards(),
          10_000,
        );
      },
    );
  }

  private stopWaitingForBoards() {
    if (this.boardListTimer !== null) {
      window.clearTimeout(this.boardListTimer);
      this.boardListTimer = null;
    }
  }

  private mergeBoards(uid: string, remote: BoardMeta[]) {
    const touched: LocalBoard[] = [];
    for (const incoming of remote) {
      const local = this.boards.get(incoming.id);
      const next: LocalBoard = local
        ? { ...local, inCloud: true }
        : {
            ...incoming,
            owner: uid,
            inCloud: true,
            dirty: [],
            hasUnsyncedElements: false,
            pulledAt: 0,
          };
      if (local) {
        for (const field of SHARED_BOARD_FIELDS) {
          // what was just changed here wins until it's been sent
          if (!local.dirty.includes(field)) {
            (next as any)[field] = incoming[field];
          }
        }
        next.updatedAt = Math.max(local.updatedAt, incoming.updatedAt);
      }
      this.boards.set(incoming.id, next);
      touched.push(next);

      if (incoming.id === this.currentId) {
        this.applyBoardSettings(next);
        if (next.trashedAt && !local?.trashedAt) {
          void this.leaveRemovedBoard("This board was moved to the trash");
        }
      }
    }
    if (touched.length) {
      this.persistBoards(touched);
    }
  }

  /** background, pattern and name changed on another device */
  private applyBoardSettings(board: LocalBoard) {
    const { api } = this;
    if (!api) {
      return;
    }
    const state = api.getAppState();
    const viewBackgroundColor = board.background ?? DEFAULT_CANVAS_BACKGROUND;
    if (
      !state.isLoading &&
      (state.viewBackgroundColor !== viewBackgroundColor ||
        state.name !== board.name)
    ) {
      api.updateScene({
        appState: { viewBackgroundColor, name: board.name },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
    this.showPattern(board.pattern);
  }

  private async dropRemovedBoards(removed: string[], all: Set<string> | null) {
    const gone = new Set(removed);
    if (all) {
      for (const board of this.boards.values()) {
        if (
          board.owner === this.cloud?.uid &&
          board.inCloud &&
          !all.has(board.id)
        ) {
          gone.add(board.id);
        }
      }
    }
    for (const id of gone) {
      const board = this.boards.get(id);
      if (!board) {
        continue;
      }
      if (board.hasUnsyncedElements) {
        // changed here after it was deleted elsewhere: bring it back
        this.updateLocal(id, { inCloud: false });
        this.pushBoardsSoon();
        continue;
      }
      if (id === this.currentId) {
        await this.leaveRemovedBoard(
          "This board was deleted on another device",
        );
      }
      await this.removeLocal(id);
    }
  }

  private async leaveRemovedBoard(message: string) {
    const next = this.mostRecentBoard(this.currentId ?? "") ?? this.addBoard();
    await this.openBoard(next.id, { replaceUrl: true });
    this.api?.setToast({ message, duration: 4000 });
  }

  /** First complete answer after signing in. */
  private async onBoardsKnown() {
    const { cloud } = this;
    if (!cloud) {
      return;
    }
    await this.importLegacyCloudScene(cloud).catch((error) =>
      console.warn("Will import the old drawing next time", error),
    );
    if (this.cloud !== cloud) {
      return;
    }

    const wanted = this.wantedBoardId && this.boards.get(this.wantedBoardId);
    if (this.wantedBoardId && !wanted) {
      this.api?.setToast({
        message: "That board isn't in your account. Showing your latest one.",
        duration: 6000,
      });
      this.showBoardInUrl();
    }
    this.wantedBoardId = null;
    if (wanted) {
      await this.openBoard(wanted.id, { replaceUrl: true });
    } else {
      await this.leaveBlankPage();
    }
    await this.removeUntouched();

    this.pushBoardsSoon();
    void this.purge();
    whenIdle(() => void this.syncOthers(), 5000);
  }

  /**
   * Signing in on a new device should show your work, and so should the first
   * thing you draw on another one. Not if the blank page is there on purpose,
   * or if someone is just starting on it.
   */
  private async leaveBlankPage(isLive = false) {
    const { api, current } = this;
    if (
      !api ||
      !current ||
      this.inRoom ||
      !this.isUntouched(current) ||
      this.askedFor.has(current.id)
    ) {
      return;
    }
    const { newElement, multiElement, editingTextElement } = api.getAppState();
    if (
      newElement ||
      multiElement ||
      editingTextElement ||
      api.getSceneElements().length
    ) {
      return;
    }
    const recent = this.mostRecentBoard(current.id);
    if (!recent || (isLive && !recent.count)) {
      return;
    }
    await this.openBoard(recent.id, { replaceUrl: true });
    if (isLive) {
      await this.removeUntouched();
      api.setToast({
        message: "This is what you're drawing on your other device.",
        duration: 5000,
      });
    }
  }

  /** blank pages nobody did anything with */
  private async removeUntouched() {
    const blank = () =>
      [...this.boards.values()].filter(
        (board) => board.id !== this.currentId && this.isUntouched(board),
      );
    if (!blank().length) {
      return;
    }
    // someone may be about to draw on it in another window
    const open = await this.askWhatIsOpen();
    for (const board of blank()) {
      if (!open.has(board.id)) {
        await this.removeLocal(board.id);
      }
    }
  }

  private openElsewhere = new Set<string>();

  /** the boards that other windows show */
  private async askWhatIsOpen() {
    if (this.channel) {
      this.openElsewhere.clear();
      this.tellPeers({ type: "what's open?" });
      await new Promise((resolve) => setTimeout(resolve, PEER_PATIENCE));
    }
    return this.openElsewhere;
  }

  private isUntouched(board: LocalBoard) {
    return !board.count && !board.inCloud && board.autoNamed && !board.pinned;
  }

  private pushBoards = async () => {
    const { cloud } = this;
    if (!cloud || !this.boardsKnown) {
      return;
    }
    await Promise.all(
      [...this.boards.values()].map(async (board) => {
        if (
          board.owner !== cloud.uid ||
          (board.inCloud && !board.dirty.length) ||
          this.isUntouched(board)
        ) {
          return;
        }
        const fields = board.inCloud
          ? Object.fromEntries(
              board.dirty.map((field) => [field, board[field]]),
            )
          : board;
        try {
          await cloud.api.writeBoard(cloud.uid, board.id, fields);
          const now = this.boards.get(board.id);
          if (now) {
            this.updateLocal(board.id, {
              inCloud: true,
              dirty: now.dirty.filter((field) => now[field] !== board[field]),
            });
          }
        } catch (error) {
          console.warn("Board details not sent yet", error);
        }
      }),
    );
  };

  /** names and times change with every stroke, but nobody waits for them */
  private pushBoardsLater = throttle(this.pushBoards, 30_000, {
    leading: false,
  });
  private pushBoardsSoon = throttle(this.pushBoards, 400, { leading: false });

  // ---------------------------------------------------------------------------
  // boards that aren't open
  // ---------------------------------------------------------------------------

  private backgroundSyncs = new Map<string, Promise<void>>();

  /** Uploads and downloads whatever is outstanding for a board. */
  private syncInBackground(boardId: string): Promise<void> {
    const running = this.backgroundSyncs.get(boardId);
    if (running) {
      return running;
    }
    const run = (async () => {
      const { cloud } = this;
      const board = this.boards.get(boardId);
      if (!cloud || board?.owner !== cloud.uid) {
        return;
      }
      const stored = await localStore.loadScene(boardId);
      const { updatedAt } = board;
      await new Promise<void>((resolve) => {
        const finish = async (synced: boolean) => {
          clearTimeout(timer);
          await engine.flushLocal();
          engine.dispose();
          if (synced) {
            this.updateLocal(boardId, {
              hasUnsyncedElements: false,
              pulledAt: updatedAt,
            });
          }
          resolve();
        };
        const timer = setTimeout(
          () => void finish(false),
          BACKGROUND_SYNC_TIMEOUT,
        );
        const engine = new BoardSyncEngine({
          boardId,
          scene: createHeadlessScene(stored.elements),
          persistence: { write: localStore.writeElements },
          snapshot: stored,
          onStatus: ({ state }) => {
            // opened meanwhile: leave it to the real one
            if (state === "synced" || boardId === this.currentId) {
              void finish(state === "synced");
            }
          },
        });
        engine.connect(cloud.api.createTransport(cloud.uid));
      });
    })()
      .catch((error) => console.warn("Background sync failed", error))
      .finally(() => this.backgroundSyncs.delete(boardId));
    this.backgroundSyncs.set(boardId, run);
    return run;
  }

  /** Makes sure that everything is uploaded, and recent work is at hand. */
  private async syncOthers() {
    const others = [...this.boards.values()]
      .filter(
        (board) =>
          board.owner === this.cloud?.uid && board.id !== this.currentId,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const unsent = others.filter((board) => board.hasUnsyncedElements);
    const outdated = others
      .filter((board) => !board.trashedAt)
      .slice(0, PREFETCHED_BOARDS)
      .filter((board) => board.updatedAt > board.pulledAt);
    for (const board of new Set([...unsent, ...outdated])) {
      if (!this.cloud) {
        return;
      }
      await this.syncInBackground(board.id);
    }
  }

  // ---------------------------------------------------------------------------
  // tabs, connection, closing
  // ---------------------------------------------------------------------------

  private tellPeers(message: PeerMessage) {
    this.channel?.postMessage(message);
  }

  private onPeerMessage(message: PeerMessage) {
    switch (message.type) {
      case "elements":
        if (message.boardId === this.currentId) {
          this.engine?.receiveFromPeer(message.elements);
        }
        break;
      case "boards":
        for (const board of message.boards) {
          this.boards.set(board.id, board);
          if (board.id === this.currentId) {
            this.applyBoardSettings(board);
          }
        }
        this.publish();
        break;
      case "removed":
        if (message.boardId === this.currentId) {
          void this.leaveRemovedBoard(
            IS_DESKTOP
              ? "This board was deleted in another window"
              : "This board was deleted in another tab",
          );
        }
        this.boards.delete(message.boardId);
        this.publish();
        break;
      case "what's open?":
        if (this.currentId) {
          this.tellPeers({ type: "open", boardId: this.currentId });
        }
        break;
      case "open":
        this.openElsewhere.add(message.boardId);
        break;
      case "signed-out":
        // Firebase tells every tab about the account itself
        for (const board of [...this.boards.values()]) {
          if (board.owner === message.uid && board.id !== this.currentId) {
            this.boards.delete(board.id);
          }
        }
        this.publish();
        break;
    }
  }

  private onConnectionChange(online: boolean) {
    this.engine?.setOnline(online);
    if (online) {
      if (readStorage(SESSION_KEY)) {
        void this.connectAccount();
      }
      this.pushBoardsSoon();
      this.images?.check();
      whenIdle(() => void this.syncOthers(), 5000);
    }
  }

  flush() {
    this.saveView();
    void this.engine?.flushLocal();
  }

  /** Resolves once everything on the canvas is stored on this device. */
  async saveEverything() {
    this.saveView();
    await this.engine?.flushLocal();
    // which can change their elements
    await this.images?.flush();
    await this.engine?.flushLocal();
  }

  /**
   * The app is about to close, and there's a moment for what's still on its way
   * to the cloud. What doesn't make it goes out the next time.
   */
  async sendEverything(timeout: number) {
    this.presence?.leave();
    this.engine?.sendNow();
    await Promise.all([
      this.getSyncStatus().state === "syncing" && this.waitUntilSynced(timeout),
      Promise.race([
        Promise.all([
          this.pushBoardsLater.flush(),
          this.pushBoardsSoon.flush(),
        ]),
        new Promise((resolve) => setTimeout(resolve, timeout)),
      ]),
    ]);
  }

  /** Also right after the start, while the account is still being looked up. */
  isSignedIn() {
    const account = store.get(accountAtom);
    return account === undefined ? !!readStorage(SESSION_KEY) : !!account;
  }

  /** Whatever waits for a good moment to be sent to the cloud. */
  private sendNow() {
    this.engine?.sendNow();
    this.pushBoardsLater.flush();
  }

  private onLeave() {
    const { engine } = this;
    if (engine) {
      writeJournal(engine.boardId, engine.collectUnsaved());
      const cloud = this.cloudFor(this.current);
      if (engine.getStatus().state !== "local") {
        cloud?.api.commitOnUnload(
          cloud.uid,
          engine.boardId,
          engine.collectUnsent(),
        );
      }
    }
    this.flush();
    this.presence?.leave();
  }

  // ---------------------------------------------------------------------------
  // drawings from before boards existed
  // ---------------------------------------------------------------------------

  private async importLegacyLocalScene() {
    if (readStorage(LEGACY_IMPORTED_KEY)) {
      return;
    }
    const { elements, appState } = importFromLocalStorage();
    const visible = elements.filter((element) => !element.isDeleted);
    if (visible.length) {
      const board = this.addBoard({
        owner: null,
        background: appState?.viewBackgroundColor ?? null,
        count: visible.length,
        name: getAutomaticName(visible) ?? "My first board",
        autoNamed: true,
        updatedAt: Math.max(
          ...visible.map((element) => element.updated || 0),
          1,
        ),
      });
      await this.writeScene(board.id, visible);
    }
    writeStorage(LEGACY_IMPORTED_KEY, "1");
  }

  private async importLegacyCloudScene(cloud: NonNullable<CloudHandle>) {
    const key = `${LEGACY_IMPORTED_KEY}:${cloud.uid}`;
    // the same id everywhere, so two devices importing it get one board
    const id = `saved-${cloud.uid.slice(0, 12)}`;
    if (readStorage(key) || this.boards.has(id)) {
      return;
    }
    const scene = await cloud.api.loadLegacyScene(cloud.uid);
    const visible = (scene?.elements ?? []).filter(
      (element) => !element.isDeleted,
    ) as ExcalidrawElement[];
    if (visible.length && !(await this.isAlreadyHere(visible))) {
      this.addBoard({
        id,
        owner: cloud.uid,
        name: getAutomaticName(visible) ?? "Saved drawing",
        autoNamed: true,
        background: scene?.appState?.viewBackgroundColor ?? null,
        count: visible.length,
        updatedAt: Math.max(
          ...visible.map((element) => element.updated || 0),
          1,
        ),
        hasUnsyncedElements: true,
      });
      await this.writeScene(id, visible);
    }
    writeStorage(key, "1");
  }

  /** whether a board on this device already has all of these elements */
  private async isAlreadyHere(elements: readonly ExcalidrawElement[]) {
    for (const board of this.boards.values()) {
      const stored = await localStore.loadScene(board.id);
      const ids = new Set(stored.elements.map((element) => element.id));
      if (elements.every((element) => ids.has(element.id))) {
        return true;
      }
    }
    return false;
  }

  getUsername() {
    return (
      store.get(accountAtom)?.name ?? importUsernameFromLocalStorage() ?? ""
    );
  }

  getSceneVersion() {
    return this.api
      ? getSceneVersion(this.api.getSceneElementsIncludingDeleted())
      : 0;
  }
}

export type { OrderedExcalidrawElement };

export const workspace = new Workspace();
