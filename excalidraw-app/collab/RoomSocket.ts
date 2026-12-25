import { bytesToHexString } from "@excalidraw/common";
import throttle from "lodash.throttle";

import { WS_EVENTS } from "../app_constants";

/** something short-lived that only matters until there's a newer one */
export type RoomSignal = { n: number; data: Uint8Array; iv: Uint8Array };

export type RoomClient = {
  follows: string | null;
  signals: Record<string, RoomSignal>;
};

export type RoomMessage = {
  from: string;
  /** big messages are sent in parts */
  group: string;
  part: number;
  parts: number;
  data: Uint8Array;
  iv: Uint8Array;
};

export interface RoomStore {
  /** The first call has everyone who's listed, later ones what changed. */
  subscribeToClients(
    onChanges: (
      changes: { id: string; client: RoomClient | null; at: number | null }[],
    ) => void,
    onError: (error: Error) => void,
  ): () => void;
  /** Only has messages that were sent after joining. */
  subscribeToMessages(
    joinedAt: unknown,
    onMessages: (messages: RoomMessage[]) => void,
    onError: (error: Error) => void,
  ): () => void;
  /** Resolves with the server's time. */
  join(id: string, client: RoomClient): Promise<unknown>;
  writeClient(id: string, client: RoomClient): Promise<unknown>;
  removeClient(id: string): Promise<unknown>;
  removeClientOnUnload(id: string): void;
  /** Resolves with a function that deletes it again. */
  addMessage(message: RoomMessage): Promise<() => Promise<unknown>>;
}

type Listener = (...args: any[]) => void;

const SIGNAL_INTERVAL = 110;
const HEARTBEAT_INTERVAL = 50_000;
/** timers of hidden tabs may run just once a minute */
const GONE_AFTER = 130_000;
/** how long someone can be offline and still catch up */
const MESSAGE_LIFETIME = 10 * 60_000;
/** Firestore takes 1 MiB per document */
const MAX_PART_SIZE = 900_000;

const createId = () => {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return bytesToHexString(bytes);
};

/**
 * Connects the people in a room. It stands in for the socket.io connection that
 * Excalidraw uses and speaks the same events, but goes through our own database
 * rather than a separate server. All it ever sees is encrypted.
 */
export class RoomSocket {
  readonly id = createId();
  private listeners = new Map<string, Set<Listener>>();
  private clients = new Map<
    string,
    { follows: string | null; seen: Record<string, number>; seenAt: number }
  >();
  private partial = new Map<string, RoomMessage[]>();
  private sent: { at: number; remove: () => Promise<unknown> }[] = [];
  private me: RoomClient = { follows: null, signals: {} };
  private signalCount = 0;
  private cleanup: (() => void)[] = [];
  private hasJoined = false;
  private isClosed = false;
  private followers = "";
  private lastBeatAt = Date.now();

  constructor(private readonly store: RoomStore) {
    // once whoever made this had a chance to listen
    setTimeout(() => this.fire("init-room"));
  }

  on(event: string, listener: Listener) {
    const listeners = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, listeners.add(listener));
    return this;
  }

  once(event: string, listener: Listener) {
    const wrapped: Listener = (...args) => {
      this.off(event, wrapped);
      listener(...args);
    };
    // so that it can be removed by the original too
    Object.assign(wrapped, { listener });
    return this.on(event, wrapped);
  }

  off(event: string, listener?: Listener) {
    if (!listener) {
      this.listeners.delete(event);
    }
    for (const entry of this.listeners.get(event) ?? []) {
      if (entry === listener || (entry as any).listener === listener) {
        this.listeners.get(event)?.delete(entry);
      }
    }
    return this;
  }

  private fire(event: string, ...args: any[]) {
    if (!this.isClosed) {
      [...(this.listeners.get(event) ?? [])].forEach((run) => run(...args));
    }
  }

  emit(event: string, ...args: any[]) {
    if (this.isClosed) {
      return;
    }
    switch (event) {
      case "join-room":
        this.join().catch(this.onError);
        break;
      case WS_EVENTS.SERVER: {
        const [, data, iv] = args;
        this.send(new Uint8Array(data), iv).catch(this.onError);
        break;
      }
      case WS_EVENTS.SERVER_VOLATILE: {
        const [, data, iv, kind] = args;
        this.me.signals[kind] = {
          n: ++this.signalCount,
          data: new Uint8Array(data),
          iv,
        };
        // nobody there, nothing to send
        if (this.hasJoined && this.clients.size) {
          this.writeSoon();
        }
        break;
      }
      case WS_EVENTS.USER_FOLLOW_CHANGE: {
        const [{ userToFollow, action }] = args;
        this.me.follows = action === "FOLLOW" ? userToFollow.socketId : null;
        this.write();
        break;
      }
    }
  }

  close(opts?: { isUnload?: boolean }) {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.writeSoon.cancel();
    this.cleanup.forEach((dispose) => dispose());
    if (opts?.isUnload) {
      this.store.removeClientOnUnload(this.id);
    } else {
      this.store.removeClient(this.id).catch(() => {});
    }
  }

  private onError = (error: Error) => {
    if (!this.isClosed) {
      console.warn("Trouble with the live session", error);
      this.fire("connect_error", error);
    }
  };

  private async join() {
    if (this.hasJoined) {
      return;
    }
    this.hasJoined = true;

    await new Promise<void>((resolve, reject) => {
      let isFirst = true;
      this.cleanup.push(
        this.store.subscribeToClients(
          (changes) => {
            this.onClients(changes, isFirst);
            isFirst = false;
            resolve();
          },
          (error) => {
            this.onError(error);
            reject(error);
          },
        ),
      );
    });
    if (this.isClosed) {
      return;
    }
    const isAlone = !this.clients.size;
    const joinedAt = await this.store.join(this.id, this.me);
    if (this.isClosed) {
      // left while that was on its way
      await this.store.removeClient(this.id);
      return;
    }
    this.cleanup.push(
      this.store.subscribeToMessages(joinedAt, this.onMessages, this.onError),
    );

    const heartbeat = setInterval(this.beat, HEARTBEAT_INTERVAL);
    const onVisible = () => !document.hidden && this.write();
    document.addEventListener("visibilitychange", onVisible);
    this.cleanup.push(
      () => clearInterval(heartbeat),
      () => document.removeEventListener("visibilitychange", onVisible),
    );

    this.announceClients();
    if (isAlone) {
      this.fire("first-in-room");
    }
  }

  private announceClients() {
    this.fire("room-user-change", [this.id, ...this.clients.keys()]);
  }

  private onClients(
    changes: Parameters<Parameters<RoomStore["subscribeToClients"]>[0]>[0],
    isFirst: boolean,
  ) {
    const now = Date.now();
    const joined: string[] = [];
    let hasLeft = false;
    const news: RoomSignal[] = [];

    for (const { id, client, at } of changes) {
      if (id === this.id) {
        continue;
      }
      const known = this.clients.get(id);
      if (!client) {
        hasLeft = this.clients.delete(id) || hasLeft;
        continue;
      }
      if (isFirst && at && now - at > GONE_AFTER) {
        // left behind by a crash. If this clock is just wrong, they'll show up
        // with their next heartbeat
        continue;
      }
      if (!known) {
        joined.push(id);
      }
      const seen = known?.seen ?? {};
      for (const [kind, signal] of Object.entries(client.signals)) {
        const isForMe =
          kind !== "USER_VISIBLE_SCENE_BOUNDS" || this.me.follows === id;
        if (signal.n !== seen[kind] && isForMe) {
          news.push(signal);
        }
        seen[kind] = signal.n;
      }
      this.clients.set(id, { follows: client.follows, seen, seenAt: now });
    }

    if (!isFirst) {
      if (joined.length || hasLeft) {
        this.announceClients();
      }
      if (joined.length) {
        // it was no use telling anyone before
        this.write();
        if (this.isGreeter(joined)) {
          this.fire("new-user", joined[0]);
        }
      }
    }
    news.forEach(({ data, iv }) =>
      this.fire("client-broadcast", data.buffer, iv),
    );
    this.updateFollowers();
  }

  /** Two of those who were here send newcomers the drawing, that's plenty. */
  private isGreeter(joined: string[]) {
    return [this.id, ...this.clients.keys()]
      .filter((id) => !joined.includes(id))
      .sort()
      .slice(0, 2)
      .includes(this.id);
  }

  private updateFollowers() {
    const followers = [...this.clients]
      .filter(([, client]) => client.follows === this.id)
      .map(([id]) => id);
    if (followers.join() !== this.followers) {
      this.followers = followers.join();
      this.fire(WS_EVENTS.USER_FOLLOW_ROOM_CHANGE, followers);
    }
  }

  private onMessages = (messages: RoomMessage[]) => {
    for (const message of messages) {
      if (message.from === this.id) {
        continue;
      }
      let { data } = message;
      if (message.parts > 1) {
        const parts = this.partial.get(message.group) ?? [];
        parts[message.part] = message;
        this.partial.set(message.group, parts);
        if (Object.keys(parts).length < message.parts) {
          continue;
        }
        this.partial.delete(message.group);
        data = new Uint8Array(
          parts.reduce((sum, part) => sum + part.data.length, 0),
        );
        let offset = 0;
        for (const part of parts) {
          data.set(part.data, offset);
          offset += part.data.length;
        }
      }
      this.fire("client-broadcast", data.buffer, message.iv);
    }
  };

  private async send(data: Uint8Array, iv: Uint8Array) {
    const group = createId();
    const parts = Math.max(1, Math.ceil(data.length / MAX_PART_SIZE));
    await Promise.all(
      Array.from({ length: parts }, async (_, part) => {
        const remove = await this.store.addMessage({
          from: this.id,
          group,
          part,
          parts,
          data: data.slice(part * MAX_PART_SIZE, (part + 1) * MAX_PART_SIZE),
          iv,
        });
        this.sent.push({ at: Date.now(), remove });
      }),
    );
  }

  private write = () => {
    if (this.hasJoined && !this.isClosed) {
      this.store.writeClient(this.id, this.me).catch(() => {});
    }
  };

  private writeSoon = throttle(this.write, SIGNAL_INTERVAL);

  private beat = () => {
    const now = Date.now();
    if (now - this.lastBeatAt > MESSAGE_LIFETIME / 2) {
      // the computer was asleep, so nobody could be seen
      this.clients.forEach((client) => (client.seenAt = now));
      this.fire("woke-up");
    }
    this.lastBeatAt = now;

    let hasLeft = false;
    for (const [id, { seenAt }] of this.clients) {
      if (now - seenAt > GONE_AFTER) {
        this.clients.delete(id);
        hasLeft = true;
      }
    }
    if (hasLeft) {
      this.announceClients();
      this.updateFollowers();
    }
    this.write();

    const isOld = ({ at }: { at: number }) => now - at > MESSAGE_LIFETIME;
    this.sent.filter(isOld).forEach(({ remove }) => remove().catch(() => {}));
    this.sent = this.sent.filter((message) => !isOld(message));
  };
}
