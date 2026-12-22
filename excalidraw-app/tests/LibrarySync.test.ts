import type { LibraryItem, LibraryItems } from "@excalidraw/excalidraw/types";

import { LibrarySync } from "../workspace/LibrarySync";

import type { LibraryChange } from "../workspace/LibrarySync";

const makeItem = (id: string, nonce = 1, name?: string) =>
  ({
    id,
    status: "unpublished",
    created: nonce,
    name,
    elements: [{ id: `${id}-el`, versionNonce: nonce }],
  } as unknown as LibraryItem);

class Account {
  docs = new Map<string, LibraryItem | null>();
  listeners = new Set<(changes: LibraryChange[]) => void>();
  saved: LibraryChange[][] = [];
}

class Device {
  items: LibraryItems = [];
  known: Record<string, string> | undefined;
  sync!: LibrarySync;

  constructor(private account: Account, items: LibraryItems = []) {
    this.items = items;
  }

  async signIn() {
    const { account } = this;
    this.sync = new LibrarySync(
      {
        loadStored: async () => this.items,
        update: async (change) => this.set(change(this.items)),
        loadKnown: async () => this.known,
        saveKnown: async (known) => {
          this.known = known;
        },
      },
      {
        subscribe: (listener) => {
          account.listeners.add(listener);
          listener([...account.docs].map(([id, item]) => ({ id, item })));
          return () => account.listeners.delete(listener);
        },
        save: async (changes) => {
          account.saved.push(changes);
          changes.forEach(({ id, item }) => account.docs.set(id, item));
          account.listeners.forEach((listener) => listener(changes));
        },
      },
    );
    await this.sync.start();
    await settle();
  }

  /** what the editor does: every change is reported back */
  set(items: LibraryItems) {
    this.items = items;
    this.sync?.onLocalChange(items);
  }

  ids() {
    return this.items.map((item) => item.id).sort();
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("LibrarySync", () => {
  it("merges what two devices had before signing in", async () => {
    const account = new Account();
    const a = new Device(account, [makeItem("a")]);
    const b = new Device(account, [makeItem("b")]);
    await a.signIn();
    await b.signIn();
    await settle();
    expect(a.ids()).toEqual(["a", "b"]);
    expect(b.ids()).toEqual(["a", "b"]);
  });

  it("passes on additions, edits and deletions", async () => {
    const account = new Account();
    const a = new Device(account);
    const b = new Device(account);
    await a.signIn();
    await b.signIn();
    a.set([makeItem("x"), makeItem("y")]);
    await settle();
    expect(b.ids()).toEqual(["x", "y"]);
    b.set(b.items.map((i) => (i.id === "x" ? makeItem("x", 1, "Named") : i)));
    await settle();
    expect(a.items.find((i) => i.id === "x")!.name).toBe("Named");
    a.set(a.items.filter((i) => i.id !== "y"));
    await settle();
    expect(b.ids()).toEqual(["x"]);
  });

  it("doesn't echo what it receives", async () => {
    const account = new Account();
    const a = new Device(account);
    const b = new Device(account);
    await a.signIn();
    await b.signIn();
    a.set([makeItem("x")]);
    await settle();
    expect(account.saved.length).toBe(1);
  });

  it("never deletes from the account because the editor starts out empty", async () => {
    const account = new Account();
    account.docs.set("x", makeItem("x"));
    const a = new Device(account);
    await a.signIn();
    expect(a.ids()).toEqual(["x"]);
    expect(account.docs.get("x")).not.toBeNull();
    expect(account.saved).toEqual([]);
  });

  it("tells a deletion made while away from an item it hasn't seen", async () => {
    const account = new Account();
    const a = new Device(account, [makeItem("x"), makeItem("y")]);
    const b = new Device(account);
    await a.signIn();
    await b.signIn();
    a.sync.stop();
    a.items = a.items.filter((i) => i.id !== "x");
    b.set([...b.items, makeItem("z")]);
    await settle();
    await a.signIn();
    await settle();
    expect(a.ids()).toEqual(["y", "z"]);
    expect(b.ids()).toEqual(["y", "z"]);
  });
});
