import type { LibraryItem, LibraryItems } from "@excalidraw/excalidraw/types";

/** `item` is null if it was deleted */
export type LibraryChange = { id: string; item: LibraryItem | null };

export interface LibraryTransport {
  /** The first call has the whole library, later ones what changed. */
  subscribe(onChanges: (changes: LibraryChange[]) => void): () => void;
  save(changes: LibraryChange[]): Promise<void>;
}

export interface LibraryHost {
  /** what's stored on this device, also if the editor hasn't loaded it yet */
  loadStored(): Promise<readonly LibraryItem[]>;
  /** runs after any updates that are under way */
  update(change: (current: LibraryItems) => LibraryItems): Promise<unknown>;
  /** item id → fingerprint of what the account has */
  loadKnown(): Promise<Record<string, string> | undefined>;
  saveKnown(known: Record<string, string>): Promise<unknown>;
}

const fingerprint = (item: LibraryItem) =>
  [
    item.status,
    item.name ?? "",
    ...item.elements.map((element) => `${element.id}:${element.versionNonce}`),
  ].join("|");

/**
 * Keeps the shape library the same on all devices of an account. Each item is a
 * record of its own, so adding on two devices at once keeps both.
 */
export class LibrarySync {
  private known = new Map<string, string>();
  /** items the editor has shown; only these can have been deleted by hand */
  private present = new Set<string>();
  /** on their way, so not in the account for certain */
  private unconfirmed = new Set<string>();
  private isReady = false;
  private isStopped = false;
  private unsubscribe: (() => void) | null = null;
  private work: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly host: LibraryHost,
    private readonly transport: LibraryTransport,
  ) {}

  async start() {
    const [known, stored] = await Promise.all([
      this.host.loadKnown(),
      this.host.loadStored(),
    ]);
    if (this.isStopped) {
      return;
    }
    this.known = new Map(Object.entries(known ?? {}));
    this.unsubscribe = this.transport.subscribe((changes) => {
      this.enqueue(() =>
        this.isReady ? this.receive(changes) : this.reconcile(changes, stored),
      );
    });
  }

  stop() {
    this.isStopped = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Resolves when everything so far has been handled. */
  settled() {
    return this.work;
  }

  /** Ids of the items that are safe in the account. */
  getSyncedIds(): ReadonlySet<string> {
    return new Set(
      [...this.known.keys()].filter((id) => !this.unconfirmed.has(id)),
    );
  }

  /** The editor's library changed, for whatever reason. */
  onLocalChange(items: LibraryItems) {
    if (!this.isReady || this.isStopped) {
      return;
    }
    const changes = this.diff(items);
    if (changes.length) {
      this.enqueue(() => this.send(changes));
    }
  }

  private enqueue(task: () => Promise<unknown>) {
    this.work = this.work
      .then(() => (this.isStopped ? undefined : task()))
      .catch((error) => console.warn("The library didn't sync", error));
  }

  private diff(items: LibraryItems) {
    const changes: LibraryChange[] = [];
    const ids = new Set<string>();
    for (const item of items) {
      ids.add(item.id);
      if (this.known.get(item.id) !== fingerprint(item)) {
        changes.push({ id: item.id, item });
      }
    }
    for (const id of this.present) {
      if (!ids.has(id) && this.known.has(id)) {
        changes.push({ id, item: null });
      }
    }
    this.present = ids;
    return changes;
  }

  private async send(changes: LibraryChange[]) {
    for (const { id, item } of changes) {
      this.unconfirmed.add(id);
      if (item) {
        this.known.set(id, fingerprint(item));
      } else {
        this.known.delete(id);
      }
    }
    // Firestore keeps this safe when offline, so don't wait for it
    this.transport
      .save(changes)
      .then(() => {
        changes.forEach(({ id }) => this.unconfirmed.delete(id));
        return this.host.saveKnown(Object.fromEntries(this.known));
      })
      .catch((error) => console.warn("The library didn't sync", error));
  }

  /** First contact: find out who changed what since last time. */
  private async reconcile(
    remote: LibraryChange[],
    stored: readonly LibraryItem[],
  ) {
    const mine = new Map(stored.map((item) => [item.id, item]));
    const incoming: LibraryChange[] = [];
    const outgoing: LibraryChange[] = [];
    const known = new Map<string, string>();
    const seen = new Set<string>();

    for (const { id, item } of remote) {
      seen.add(id);
      const local = mine.get(id);
      const before = this.known.get(id);
      if (!item) {
        if (local && before !== undefined) {
          incoming.push({ id, item: null });
        } else if (local) {
          outgoing.push({ id, item: local });
        }
        continue;
      }
      const theirs = fingerprint(item);
      known.set(id, theirs);
      if (!local) {
        if (before !== undefined) {
          outgoing.push({ id, item: null });
        } else {
          incoming.push({ id, item });
        }
      } else if (fingerprint(local) !== theirs) {
        if (before === theirs) {
          outgoing.push({ id, item: local });
        } else {
          incoming.push({ id, item });
        }
      }
    }
    for (const [id, item] of mine) {
      if (!seen.has(id)) {
        outgoing.push({ id, item });
      }
    }

    this.known = known;
    await this.apply(incoming);
    this.isReady = true;
    if (outgoing.length) {
      await this.send(outgoing);
    }
    await this.host.saveKnown(Object.fromEntries(this.known));
  }

  private async receive(changes: LibraryChange[]) {
    const news = changes.filter(({ id, item }) =>
      item ? this.known.get(id) !== fingerprint(item) : this.known.has(id),
    );
    if (!news.length) {
      return;
    }
    for (const { id, item } of news) {
      if (item) {
        this.known.set(id, fingerprint(item));
      } else {
        this.known.delete(id);
      }
    }
    await this.apply(news);
    await this.host.saveKnown(Object.fromEntries(this.known));
  }

  private async apply(changes: LibraryChange[]) {
    const byId = new Map(changes.map(({ id, item }) => [id, item]));
    await this.host.update((current) => {
      const next: LibraryItem[] = [];
      for (const item of current) {
        const change = byId.get(item.id);
        if (change === undefined) {
          next.push(item);
        } else if (change) {
          next.push(change);
        }
        byId.delete(item.id);
      }
      const added = [...byId.values()].filter((item) => !!item);
      added.sort((a, b) => b.created - a.created);
      const result = [...added, ...next];
      this.present = new Set(result.map((item) => item.id));
      return result;
    });
  }
}
