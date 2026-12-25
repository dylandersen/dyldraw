import type {
  ExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import type { RemoteRecord, SyncStatus, VersionStamp } from "./types";

/** Talks to the cloud. Implemented with Firestore, faked in tests. */
export interface BoardTransport {
  /**
   * Streams every element changed after `since` (all of them if `null`) and
   * keeps streaming live changes. `complete` is true once the server has
   * answered, i.e. the records aren't merely a cached, partial view.
   */
  subscribe(
    boardId: string,
    since: number | null,
    handlers: {
      onRecords: (records: RemoteRecord[], complete: boolean) => void;
      onError: (error: Error) => void;
    },
  ): () => void;
  /**
   * Must serialize `elements` synchronously: the editor mutates in place.
   * Resolves once the server has confirmed.
   */
  commit(
    boardId: string,
    elements: readonly ExcalidrawElement[],
  ): Promise<{ bytes: number }>;
  /** whether retrying the same write can never succeed */
  isPermanentError(error: unknown): boolean;
}

/** Saves to this device. */
export interface BoardPersistence {
  write(
    boardId: string,
    records: { element: ExcalidrawElement; acked: VersionStamp | null }[],
    cursor: number | null,
  ): Promise<void>;
}

/** The live editor, reduced to what syncing needs. */
export interface SceneAdapter {
  getElements(): readonly OrderedExcalidrawElement[];
  getElementsMap(): ReadonlyMap<string, OrderedExcalidrawElement>;
  /** elements the person is drawing, resizing or typing in right now */
  getBusyIds(): ReadonlySet<string>;
  isSyncable(element: OrderedExcalidrawElement): boolean;
  applyRemote(records: RemoteRecord[]): void;
  /** makes an element's version greater than `version` */
  bumpAbove(element: OrderedExcalidrawElement, version: number): void;
}

export interface BoardSnapshot {
  acked: Map<string, VersionStamp>;
  persisted: Map<string, VersionStamp>;
  cursor: number | null;
}

const MAX_ELEMENTS_PER_COMMIT = 400;
const LOCAL_SAVE_DELAY = 250;
/** first change after a quiet spell goes out almost immediately… */
const QUICK_SEND_DELAY = 40;
/** …then at most this often while someone keeps drawing */
const MIN_SEND_INTERVAL = 180;
const MAX_SEND_INTERVAL = 1500;
const BYTES_PER_MS = 400;
/**
 * With nobody watching on another screen there's no hurry, and every write
 * costs money: a stroke then goes out once, not ten times while it's drawn.
 */
const UNWATCHED_SEND_DELAY = 2000;
const RETRY_DELAYS = [1000, 2000, 5000, 10000, 30000];
/** how long another tab gets to send its own change before we do it for it */
const PEER_GRACE_PERIOD = 4000;

/**
 * Same rule the editor uses to reconcile: higher version wins, and on a tie
 * the lower nonce does. Everybody applying the same rule is what makes all
 * clients converge.
 */
export const isNewer = (a: VersionStamp, b: VersionStamp) =>
  a[0] > b[0] || (a[0] === b[0] && a[1] < b[1]);

const isSame = (a: VersionStamp | undefined, b: VersionStamp) =>
  !!a && a[0] === b[0] && a[1] === b[1];

const stampOf = (element: ExcalidrawElement): VersionStamp => [
  element.version,
  element.versionNonce,
];

/**
 * Keeps one open board saved on this device and in step with the cloud.
 *
 * There is no "save": the engine is told that something may have changed, finds
 * out which elements differ from what is stored, and writes only those. Each
 * element is its own record, so two people editing different things never
 * overwrite each other.
 */
export class BoardSyncEngine {
  readonly boardId: string;

  /** what the server holds, as far as we know */
  private acked: Map<string, VersionStamp>;
  /** what this device's storage holds */
  private persisted: Map<string, VersionStamp>;
  private cursor: number | null;
  private savedCursor: number | null;

  private ackChanged = new Set<string>();
  private deferred = new Map<
    string,
    { record: RemoteRecord; local: VersionStamp }
  >();
  private rejected = new Map<string, VersionStamp>();
  private heldForPeer = new Map<
    string,
    { stamp: VersionStamp; until: number }
  >();

  private transport: BoardTransport | null = null;
  private unsubscribe: (() => void) | null = null;
  /** tells the current stream from earlier ones that are still trickling in */
  private stream = 0;
  private hydrated = false;
  private inFlight = false;
  private failures = 0;
  private sequence = 0;
  private lastRemoteSequence = new Map<string, number>();
  private lastSendAt = 0;
  private sendInterval = MIN_SEND_INTERVAL;

  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private disposed = false;

  private online = true;
  private watched = true;
  private status: SyncStatus = {
    state: "local",
    pending: 0,
    lastSyncedAt: null,
    error: null,
  };

  constructor(
    private readonly opts: {
      boardId: string;
      scene: SceneAdapter;
      persistence: BoardPersistence;
      snapshot?: Partial<BoardSnapshot>;
      onStatus?: (status: SyncStatus) => void;
      /** elements just saved here, to hand to other tabs */
      onLocalChange?: (elements: ExcalidrawElement[]) => void;
      onSaveError?: (error: unknown) => void;
      now?: () => number;
    },
  ) {
    this.boardId = opts.boardId;
    this.acked = new Map(opts.snapshot?.acked);
    this.persisted = new Map(opts.snapshot?.persisted);
    this.cursor = opts.snapshot?.cursor ?? null;
    this.savedCursor = this.cursor;
  }

  private now() {
    return this.opts.now?.() ?? Date.now();
  }

  getStatus() {
    return this.status;
  }

  /**
   * Call on any editor change. It's on the hot path (every pointer move), so
   * all it does is make sure the timers are running.
   */
  noteChange() {
    if (this.disposed) {
      return;
    }
    if (this.saveTimer === null) {
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        void this.flushLocal();
      }, LOCAL_SAVE_DELAY);
    }
    this.scheduleSend();
  }

  // ---------------------------------------------------------------------------
  // this device
  // ---------------------------------------------------------------------------

  /** Elements that are not stored on this device yet. */
  collectUnsaved(): OrderedExcalidrawElement[] {
    const unsaved: OrderedExcalidrawElement[] = [];
    for (const element of this.opts.scene.getElements()) {
      if (!isSame(this.persisted.get(element.id), stampOf(element))) {
        // never stored & already gone
        if (element.isDeleted && !this.persisted.has(element.id)) {
          continue;
        }
        unsaved.push(element);
      }
    }
    return unsaved;
  }

  flushLocal(): Promise<void> {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const changed = this.collectUnsaved();
    if (
      !changed.length &&
      !this.ackChanged.size &&
      this.cursor === this.savedCursor
    ) {
      return this.saving;
    }

    const toWrite = new Map(changed.map((element) => [element.id, element]));
    if (this.ackChanged.size) {
      const elements = this.opts.scene.getElementsMap();
      for (const id of this.ackChanged) {
        const element = elements.get(id);
        if (element) {
          toWrite.set(id, element);
        }
      }
      this.ackChanged.clear();
    }

    const previous = new Map<string, VersionStamp | undefined>();
    const records = Array.from(toWrite.values(), (element) => {
      previous.set(element.id, this.persisted.get(element.id));
      this.persisted.set(element.id, stampOf(element));
      return {
        // shallow copy: the editor mutates elements in place
        element: { ...element } as ExcalidrawElement,
        acked: this.acked.get(element.id) ?? null,
      };
    });
    const { cursor } = this;
    this.savedCursor = cursor;

    if (changed.length) {
      this.opts.onLocalChange?.(records.map((record) => record.element));
    }

    this.saving = this.opts.persistence
      .write(this.boardId, records, cursor)
      .catch((error) => {
        // try again with the next change
        for (const [id, stamp] of previous) {
          if (stamp) {
            this.persisted.set(id, stamp);
          } else {
            this.persisted.delete(id);
          }
        }
        this.opts.onSaveError?.(error);
      });
    if (this.retryTimer === null) {
      this.updateIdleStatus();
    }
    return this.saving;
  }

  /** Changes made in another tab of this browser. */
  receiveFromPeer(elements: readonly ExcalidrawElement[]) {
    const until = this.now() + PEER_GRACE_PERIOD;
    const records: RemoteRecord[] = [];
    for (const element of elements) {
      const stamp = stampOf(element);
      this.heldForPeer.set(element.id, { stamp, until });
      records.push({
        id: element.id,
        version: element.version,
        nonce: element.versionNonce,
        deleted: element.isDeleted,
        element,
        serverTime: 0,
      });
    }
    this.merge(records);
    this.noteChange();
  }

  // ---------------------------------------------------------------------------
  // cloud
  // ---------------------------------------------------------------------------

  connect(transport: BoardTransport) {
    this.disconnect();
    this.transport = transport;
    this.failures = 0;
    this.setStatus({ state: this.online ? "connecting" : "offline" });
    this.subscribe();
  }

  disconnect() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.stream++;
    this.transport = null;
    this.hydrated = false;
    for (const timer of [this.sendTimer, this.retryTimer]) {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
    this.sendTimer = null;
    this.retryTimer = null;
    this.setStatus({ state: "local", pending: 0, error: null });
  }

  setOnline(online: boolean) {
    this.online = online;
    if (!this.transport) {
      return;
    }
    if (!online) {
      this.setStatus({
        state: "offline",
        pending: this.collectUnsent().length,
      });
    } else {
      this.failures = 0;
      this.setStatus({ state: this.hydrated ? "syncing" : "connecting" });
      if (!this.unsubscribe) {
        this.subscribe();
      }
      this.scheduleSend(true);
    }
  }

  /** Whether anyone is looking at this board on another screen right now. */
  setWatched(watched: boolean) {
    if (this.watched !== watched) {
      this.watched = watched;
      if (watched) {
        this.sendNow();
      }
    }
  }

  /** Doesn't wait for more changes, e.g. because the page may be closed. */
  sendNow() {
    if (this.sendTimer !== null) {
      clearTimeout(this.sendTimer);
      this.sendTimer = null;
    }
    this.scheduleSend(true);
  }

  dispose() {
    void this.flushLocal();
    this.disconnect();
    this.disposed = true;
  }

  private subscribe() {
    const { transport } = this;
    if (!transport) {
      return;
    }
    const since = this.hasMissedChanges() ? null : this.cursor;
    const stream = ++this.stream;
    const seen = since === null ? new Set<string>() : null;
    this.unsubscribe?.();
    this.unsubscribe = transport.subscribe(this.boardId, since, {
      onRecords: (records, complete) => {
        // A late answer from an earlier stream would move the cursor past
        // changes that this one has yet to deliver.
        if (this.disposed || this.stream !== stream) {
          return;
        }
        if (seen && !this.hydrated) {
          records.forEach((record) => seen.add(record.id));
        }
        this.receive(records);
        if (complete && !this.hydrated) {
          this.hydrated = true;
          this.failures = 0;
          if (seen) {
            this.dropPurged(seen);
          }
        }
        this.updateIdleStatus();
        this.noteChange();
      },
      onError: (error) => {
        // A late answer from an earlier stream would move the cursor past
        // changes that this one has yet to deliver.
        if (this.disposed || this.stream !== stream) {
          return;
        }
        // Firestore ends the stream on error
        this.unsubscribe = null;
        this.hydrated = false;
        this.fail(error, () => this.subscribe());
      },
    });
  }

  /**
   * Whether the server confirmed something newer than what's on the canvas,
   * which happens when the page was closed while a remote change was waiting
   * for the person to let go of an element.
   */
  private hasMissedChanges() {
    const elements = this.opts.scene.getElementsMap();
    for (const [id, stamp] of this.acked) {
      const element = elements.get(id);
      if (
        element &&
        !this.deferred.has(id) &&
        isNewer(stamp, stampOf(element))
      ) {
        return true;
      }
    }
    return false;
  }

  private receive(records: RemoteRecord[]) {
    for (const record of records) {
      this.lastRemoteSequence.set(record.id, ++this.sequence);
      this.cursor = Math.max(this.cursor ?? 0, record.serverTime);
      this.acked.set(record.id, [record.version, record.nonce]);
      this.ackChanged.add(record.id);
      this.heldForPeer.delete(record.id);
    }
    this.merge(records);
  }

  /** Applies whatever is newer than what's on the canvas. */
  private merge(records: RemoteRecord[]) {
    const elements = this.opts.scene.getElementsMap();
    const busy = this.opts.scene.getBusyIds();
    const toApply: RemoteRecord[] = [];

    for (const record of records) {
      const local = elements.get(record.id);
      const stamp: VersionStamp = [record.version, record.nonce];
      if (!local) {
        if (!record.deleted) {
          toApply.push(record);
        }
        continue;
      }
      const localStamp = stampOf(local);
      if (isSame(stamp, localStamp) || isNewer(localStamp, stamp)) {
        this.deferred.delete(record.id);
        continue;
      }
      if (busy.has(record.id)) {
        // never yank something out of the person's hands, decide afterwards
        this.deferred.set(record.id, { record, local: localStamp });
        continue;
      }
      this.deferred.delete(record.id);
      toApply.push(record);
    }

    if (toApply.length) {
      this.opts.scene.applyRemote(toApply);
    }
  }

  private settleDeferred() {
    if (!this.deferred.size) {
      return;
    }
    const busy = this.opts.scene.getBusyIds();
    const elements = this.opts.scene.getElementsMap();
    const toApply: RemoteRecord[] = [];
    for (const [id, { record, local }] of this.deferred) {
      if (busy.has(id)) {
        continue;
      }
      this.deferred.delete(id);
      const element = elements.get(id);
      if (!element || isSame(local, stampOf(element))) {
        // nothing came of the local edit: take the remote one
        toApply.push(record);
      } else if (!isNewer(stampOf(element), [record.version, record.nonce])) {
        // the person finished their edit after the remote one: theirs wins
        this.opts.scene.bumpAbove(element, record.version);
      }
    }
    if (toApply.length) {
      this.opts.scene.applyRemote(toApply);
    }
  }

  /**
   * We asked for everything, so something the server once confirmed but no
   * longer has was deleted long ago (old tombstones get cleaned up).
   */
  private dropPurged(seen: ReadonlySet<string>) {
    const purged: RemoteRecord[] = [];
    for (const element of this.opts.scene.getElements()) {
      const acked = this.acked.get(element.id);
      if (
        acked &&
        !seen.has(element.id) &&
        !element.isDeleted &&
        isSame(acked, stampOf(element))
      ) {
        purged.push({
          id: element.id,
          version: element.version + 1,
          nonce: element.versionNonce,
          deleted: true,
          element: null,
          serverTime: 0,
        });
        this.acked.set(element.id, [element.version + 1, element.versionNonce]);
      }
    }
    if (purged.length) {
      this.merge(purged);
    }
  }

  /** Elements the server doesn't have yet, or has an older version of. */
  collectUnsent(): OrderedExcalidrawElement[] {
    const unsent: OrderedExcalidrawElement[] = [];
    for (const element of this.opts.scene.getElements()) {
      const stamp = stampOf(element);
      const acked = this.acked.get(element.id);
      if (isSame(acked, stamp)) {
        continue;
      }
      if (acked) {
        if (!isNewer(stamp, acked)) {
          continue;
        }
      } else if (element.isDeleted || !this.opts.scene.isSyncable(element)) {
        continue;
      }
      if (isSame(this.rejected.get(element.id), stamp)) {
        continue;
      }
      unsent.push(element);
    }
    return unsent;
  }

  private scheduleSend(immediately = false) {
    if (
      !this.transport ||
      !this.hydrated ||
      this.inFlight ||
      this.sendTimer !== null ||
      this.retryTimer !== null
    ) {
      return;
    }
    const sinceLast = this.now() - this.lastSendAt;
    const delay = immediately
      ? 0
      : this.watched
      ? Math.max(QUICK_SEND_DELAY, this.sendInterval - sinceLast)
      : UNWATCHED_SEND_DELAY;
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      void this.send();
    }, delay);
  }

  private async send() {
    const { transport } = this;
    if (!transport || !this.hydrated || this.inFlight) {
      return;
    }
    this.settleDeferred();

    const now = this.now();
    let waitingForPeer = false;
    const unsent = this.collectUnsent().filter((element) => {
      const held = this.heldForPeer.get(element.id);
      if (held && isSame(held.stamp, stampOf(element)) && held.until > now) {
        waitingForPeer = true;
        return false;
      }
      return true;
    });

    if (!unsent.length) {
      this.updateIdleStatus();
      if (waitingForPeer) {
        this.sendTimer = setTimeout(() => {
          this.sendTimer = null;
          void this.send();
        }, PEER_GRACE_PERIOD);
      }
      return;
    }

    const batch = unsent.slice(0, MAX_ELEMENTS_PER_COMMIT);
    this.inFlight = true;
    this.lastSendAt = now;
    this.setStatus({
      state: this.online ? "syncing" : "offline",
      pending: unsent.length,
    });

    try {
      const bytes = await this.commit(transport, batch);
      this.failures = 0;
      // big changes go out less often, so that they can't pile up
      this.sendInterval = Math.min(
        MAX_SEND_INTERVAL,
        Math.max(MIN_SEND_INTERVAL, bytes / BYTES_PER_MS),
      );
      this.inFlight = false;
      if (this.disposed) {
        // the board was closed meanwhile, but what's sent is sent
        void this.opts.persistence
          .write(
            this.boardId,
            batch.map((element) => ({
              element: { ...element },
              acked: this.acked.get(element.id) ?? null,
            })),
            this.cursor,
          )
          .catch(() => {});
        return;
      }
      if (this.transport !== transport) {
        return;
      }
      if (this.saveTimer === null) {
        // remember the confirmation, but don't hurry
        this.saveTimer = setTimeout(() => {
          this.saveTimer = null;
          void this.flushLocal();
        }, LOCAL_SAVE_DELAY);
      }
      this.updateIdleStatus();
      this.scheduleSend(unsent.length > batch.length);
    } catch (error: any) {
      this.inFlight = false;
      if (!this.disposed && this.transport === transport) {
        this.fail(error, () => this.scheduleSend(true));
      }
    }
  }

  private async commit(
    transport: BoardTransport,
    batch: readonly OrderedExcalidrawElement[],
  ): Promise<number> {
    const sequence = this.sequence;
    const stamps = batch.map(
      (element) => [element.id, stampOf(element)] as const,
    );
    try {
      const { bytes } = await transport.commit(this.boardId, batch);
      for (const [id, stamp] of stamps) {
        // A newer answer from the server beats our own confirmation: someone
        // may have overwritten the element right after us.
        if ((this.lastRemoteSequence.get(id) ?? 0) > sequence) {
          continue;
        }
        this.acked.set(id, stamp);
        this.ackChanged.add(id);
      }
      return bytes;
    } catch (error) {
      if (!transport.isPermanentError(error)) {
        throw error;
      }
      // One bad element must not hold back all the others: narrow it down.
      if (batch.length > 1) {
        const middle = Math.ceil(batch.length / 2);
        const first = await this.commit(transport, batch.slice(0, middle));
        const second = await this.commit(transport, batch.slice(middle));
        return first + second;
      }
      console.error("Element can't be synced", batch[0].id, error);
      this.rejected.set(...stamps[0]);
      return 0;
    }
  }

  private fail(error: Error, retry: () => void) {
    const delay =
      RETRY_DELAYS[Math.min(this.failures, RETRY_DELAYS.length - 1)];
    this.failures++;
    console.warn(`Dyldraw sync failed, retrying in ${delay} ms`, error);
    this.setStatus({
      state: this.online ? "error" : "offline",
      pending: this.collectUnsent().length,
      error: error.message,
    });
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      retry();
    }, delay);
  }

  private updateIdleStatus() {
    if (!this.transport || !this.hydrated || this.inFlight) {
      return;
    }
    const pending = this.collectUnsent().length;
    if (!this.online) {
      this.setStatus({ state: "offline", pending });
    } else if (pending) {
      this.setStatus({ state: "syncing", pending, error: null });
    } else {
      this.setStatus({
        state: "synced",
        pending: 0,
        lastSyncedAt: this.now(),
        error: null,
      });
    }
  }

  private setStatus(next: Partial<SyncStatus>) {
    const status = { ...this.status, ...next };
    const changed =
      status.state !== this.status.state ||
      status.pending !== this.status.pending ||
      status.error !== this.status.error;
    this.status = status;
    if (changed && !this.disposed) {
      this.opts.onStatus?.(status);
    }
  }
}
