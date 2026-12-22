import type { ExcalidrawElement } from "@excalidraw/element/types";

/** `[version, versionNonce]` – uniquely identifies one edit of an element. */
export type VersionStamp = readonly [version: number, nonce: number];

export type CanvasPattern = "none" | "dots" | "grid" | "lines";

export interface BoardMeta {
  id: string;
  name: string;
  /** true until the person names the board themselves */
  autoNamed: boolean;
  createdAt: number;
  /** last time the drawing itself changed */
  updatedAt: number;
  trashedAt: number | null;
  pinned: boolean;
  background: string | null;
  pattern: CanvasPattern;
  /** number of visible elements, used for the board list */
  count: number;
}

const asBoardFields = <T extends keyof BoardMeta>(...fields: T[]) => fields;

/** The parts of a board that are shared between devices. */
export const SHARED_BOARD_FIELDS = asBoardFields(
  "name",
  "autoNamed",
  "createdAt",
  "updatedAt",
  "trashedAt",
  "pinned",
  "background",
  "pattern",
  "count",
);

export type SharedBoardField = typeof SHARED_BOARD_FIELDS[number];

/** A board as stored on this device. */
export interface LocalBoard extends BoardMeta {
  /** account the board belongs to, `null` while signed out */
  owner: string | null;
  /** whether the board is known to exist in the cloud */
  inCloud: boolean;
  /** fields changed here that the cloud has not confirmed yet */
  dirty: SharedBoardField[];
  /** elements changed here that the cloud has not confirmed yet */
  hasUnsyncedElements: boolean;
  /** the `updatedAt` this device has seen all elements of */
  pulledAt: number;
}

export type SyncState =
  /** signed out – saved on this device only */
  | "local"
  /** signed in, waiting for the first answer from the cloud */
  | "connecting"
  /** sending changes */
  | "syncing"
  /** everything is in the cloud */
  | "synced"
  /** no connection – changes are safe here and will be sent later */
  | "offline"
  /** the cloud refused something, retrying */
  | "error";

export interface SyncStatus {
  state: SyncState;
  /** number of elements waiting to be sent */
  pending: number;
  lastSyncedAt: number | null;
  error: string | null;
}

export interface RemoteRecord {
  id: string;
  version: number;
  nonce: number;
  deleted: boolean;
  /** `null` for tombstones */
  element: ExcalidrawElement | null;
  /** server commit time in ms */
  serverTime: number;
}
