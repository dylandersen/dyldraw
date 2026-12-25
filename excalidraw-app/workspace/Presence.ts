import {
  CaptureUpdateAction,
  UserIdleState,
  getVisibleSceneBounds,
  zoomToFitBounds,
} from "@excalidraw/excalidraw";
import throttle from "lodash.throttle";

import type {
  AppState,
  Collaborator,
  ExcalidrawImperativeAPI,
  Gesture,
  SocketId,
} from "@excalidraw/excalidraw/types";

import { CLIENT_ID, getDeviceLabel } from "./clientIdentity";
import { devicesAtom, store } from "./state";

import type { Device } from "./state";
import type * as Cloud from "./cloud";
import type { PresenceData } from "./cloud";

const POINTER_INTERVAL = 130;
/** only sent while someone else is there */
const HEARTBEAT_INTERVAL = 20_000;
/** what was sent so recently, newcomers have seen */
const JUST_SENT = 5000;
/** missing two heartbeats means the other side is gone */
const STALE_AFTER = 50_000;
const IDLE_AFTER = 60_000;
const DEVICE_NAME_KEY = "dyldraw-device-name";

export const getDeviceName = () => {
  try {
    return localStorage.getItem(DEVICE_NAME_KEY) || getDeviceLabel();
  } catch {
    return getDeviceLabel();
  }
};

export const setDeviceName = (name: string) => {
  try {
    if (name.trim()) {
      localStorage.setItem(DEVICE_NAME_KEY, name.trim().slice(0, 40));
    } else {
      localStorage.removeItem(DEVICE_NAME_KEY);
    }
  } catch {
    // keep the default then
  }
};

type Peer = {
  data: PresenceData;
  seenAt: number;
  /** drawn cursor position, glides towards the reported one */
  x: number;
  y: number;
};

/** Live cursors of everyone (every device) that has the same board open. */
export class Presence {
  private peers = new Map<string, Peer>();
  private pointer: PresenceData["pointer"] = null;
  private button: "up" | "down" = "up";
  private lastActiveAt = Date.now();
  private heartbeat: number | null = null;
  private frame: number | null = null;
  private lastFrameAt = 0;
  private cleanup: (() => void)[] = [];
  private lastSent = "";
  private lastSentAt = 0;
  private stopped = false;
  private following: string | null = null;

  constructor(
    private readonly opts: {
      cloud: typeof Cloud;
      uid: string;
      boardId: string;
      api: ExcalidrawImperativeAPI;
      /** when the first one shows up, and once the last one is gone */
      onWatched: (watched: boolean) => void;
    },
  ) {}

  start() {
    const { cloud, uid, boardId, api } = this.opts;
    let isFirst = true;
    this.cleanup.push(
      cloud.subscribeToPresence(uid, boardId, (changes) => {
        const now = Date.now();
        const isInitial = isFirst;
        let hasNewcomer = false;
        isFirst = false;
        for (const { id, data, serverTime } of changes) {
          if (id === CLIENT_ID) {
            continue;
          }
          if (!data) {
            this.peers.delete(id);
            continue;
          }
          if (isInitial && serverTime && now - serverTime > STALE_AFTER * 2) {
            // left behind by a crashed tab. If it's this computer's clock that
            // is wrong, they'll show up with their next heartbeat
            if (now - serverTime > 24 * 60 * 60 * 1000) {
              void cloud.clearPresence(uid, boardId, id).catch(() => {});
            }
            continue;
          }
          const known = this.peers.get(id);
          hasNewcomer = hasNewcomer || (!known && !isInitial);
          this.peers.set(id, {
            data,
            seenAt: now,
            x: known?.data.pointer ? known.x : data.pointer?.x ?? 0,
            y: known?.data.pointer ? known.y : data.pointer?.y ?? 0,
          });
          if (this.following === id) {
            this.followView(data);
          }
        }
        this.onPeersChange();
        if (hasNewcomer && Date.now() - this.lastSentAt > JUST_SENT) {
          // there was no point in showing up before
          this.sendAgain();
        }
      }),
      api.onUserFollow(({ userToFollow, action }) => {
        this.following = action === "FOLLOW" ? userToFollow.socketId : null;
        const peer = this.following && this.peers.get(this.following);
        if (peer) {
          this.followView(peer.data);
        }
      }),
      api.onScrollChange(() => {
        if (this.peers.size) {
          this.sendSoon();
        }
      }),
    );

    const onVisibility = () => {
      if (document.hidden) {
        this.pointer = null;
      }
      this.send();
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanup.push(() =>
      document.removeEventListener("visibilitychange", onVisibility),
    );

    this.heartbeat = window.setInterval(this.beat, HEARTBEAT_INTERVAL);
    void cloud.refreshIdToken().catch(() => {});
    this.publishDevices();
    this.send();
  }

  stop() {
    this.stopped = true;
    this.sendSoon.cancel();
    this.cleanup.forEach((dispose) => dispose());
    if (this.heartbeat !== null) {
      window.clearInterval(this.heartbeat);
    }
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
    }
    const { cloud, uid, boardId, api } = this.opts;
    void cloud.clearPresence(uid, boardId, CLIENT_ID).catch(() => {});
    if (this.peers.size) {
      this.peers.clear();
      api.updateScene({ collaborators: new Map() });
    }
    store.set(devicesAtom, []);
    this.opts.onWatched(false);
  }

  private onPeersChange() {
    this.publishDevices();
    this.animate();
    this.opts.onWatched(this.peers.size > 0);
  }

  /** the tab is closing */
  leave() {
    const { cloud, uid, boardId } = this.opts;
    cloud.clearPresenceOnUnload(uid, boardId, CLIENT_ID);
  }

  announce() {
    this.publishDevices();
    this.send();
  }

  onPointer(payload: {
    pointer: { x: number; y: number; tool: "pointer" | "laser" };
    button: "down" | "up";
    pointersMap: Gesture["pointers"];
  }) {
    this.lastActiveAt = Date.now();
    if (payload.pointersMap.size >= 2) {
      return;
    }
    this.pointer = {
      x: Math.round(payload.pointer.x * 10) / 10,
      y: Math.round(payload.pointer.y * 10) / 10,
      tool: payload.pointer.tool,
    };
    this.button = payload.button;
    // nobody watching, nothing to send
    if (this.peers.size) {
      this.sendSoon();
    }
  }

  private beat = () => {
    const now = Date.now();
    let changed = false;
    for (const [id, peer] of this.peers) {
      if (now - peer.seenAt > STALE_AFTER) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.onPeersChange();
    }
    void this.opts.cloud.refreshIdToken().catch(() => {});
    if (!document.hidden && this.peers.size) {
      this.sendAgain();
    }
  };

  private sendAgain() {
    this.lastSent = "";
    this.send();
  }

  private send = () => {
    if (this.stopped) {
      return;
    }
    const { cloud, uid, boardId, api } = this.opts;
    const appState = api.getAppState();
    const bounds = getVisibleSceneBounds(appState);
    const data: PresenceData = {
      name: getDeviceName(),
      device: getDeviceLabel(),
      pointer: this.pointer,
      button: this.button,
      selected: Object.keys(appState.selectedElementIds).slice(0, 50),
      view: [
        Math.round(bounds[0]),
        Math.round(bounds[1]),
        Math.round(bounds[2]),
        Math.round(bounds[3]),
      ],
      idle: document.hidden || Date.now() - this.lastActiveAt > IDLE_AFTER,
    };
    const signature = JSON.stringify(data);
    if (signature === this.lastSent) {
      return;
    }
    this.lastSent = signature;
    this.lastSentAt = Date.now();
    void cloud.writePresence(uid, boardId, CLIENT_ID, data).catch(() => {});
  };

  private sendSoon = throttle(this.send, POINTER_INTERVAL);

  private followView({ view }: PresenceData) {
    if (!view) {
      return;
    }
    const { api } = this.opts;
    api.updateScene({
      appState: zoomToFitBounds({
        appState: api.getAppState(),
        bounds: view,
        fitToViewport: true,
        viewportZoomFactor: 1,
      }).appState as AppState,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }

  /** Reports arrive ~8 times a second; gliding in between looks live. */
  private animate = () => {
    if (this.frame !== null || this.stopped) {
      return;
    }
    const step = (time: number) => {
      this.frame = null;
      if (time - this.lastFrameAt < 30) {
        this.frame = requestAnimationFrame(step);
        return;
      }
      this.lastFrameAt = time;

      let moving = false;
      const collaborators = new Map<SocketId, Collaborator>();
      for (const [id, peer] of this.peers) {
        const { pointer } = peer.data;
        if (pointer) {
          const dx = pointer.x - peer.x;
          const dy = pointer.y - peer.y;
          if (Math.abs(dx) + Math.abs(dy) > 0.5) {
            peer.x += dx * 0.45;
            peer.y += dy * 0.45;
            moving = true;
          } else {
            peer.x = pointer.x;
            peer.y = pointer.y;
          }
        }
        collaborators.set(id as SocketId, {
          id,
          socketId: id as SocketId,
          username: peer.data.name,
          button: peer.data.button,
          userState: peer.data.idle ? UserIdleState.IDLE : UserIdleState.ACTIVE,
          selectedElementIds: Object.fromEntries(
            peer.data.selected.map((elementId) => [elementId, true as const]),
          ),
          ...(pointer && {
            pointer: { x: peer.x, y: peer.y, tool: pointer.tool },
          }),
        });
      }
      this.opts.api.updateScene({ collaborators });
      if (moving) {
        this.frame = requestAnimationFrame(step);
      }
    };
    this.frame = requestAnimationFrame(step);
  };

  private publishDevices() {
    const devices: Device[] = [
      {
        id: CLIENT_ID,
        name: getDeviceName(),
        device: getDeviceLabel(),
        isThis: true,
        idle: false,
      },
    ];
    for (const [id, { data }] of this.peers) {
      devices.push({
        id,
        name: data.name,
        device: data.device,
        isThis: false,
        idle: data.idle,
      });
    }
    store.set(devicesAtom, devices);
  }
}
