import type { ExcalidrawElement } from "@excalidraw/element/types";

import { gunzipJSON, gzipJSON } from "./compression";
import { getDeviceLabel } from "./clientIdentity";
import { localStore } from "./localStore";

import type * as Cloud from "./cloud";
import type { BoardVersion } from "./localStore";

const MAX_AUTOMATIC_VERSIONS = 40;

export type CloudHandle = { api: typeof Cloud; uid: string } | null;

export const createVersion = async (
  cloud: CloudHandle,
  opts: {
    boardId: string;
    elements: readonly ExcalidrawElement[];
    background: string | null;
    label?: string | null;
  },
) => {
  const elements = opts.elements.filter((element) => !element.isDeleted);
  if (!elements.length) {
    return null;
  }
  const version: BoardVersion = {
    boardId: opts.boardId,
    at: Date.now(),
    device: getDeviceLabel(),
    count: elements.length,
    label: opts.label ?? null,
    data: await gzipJSON(
      JSON.stringify({ elements, background: opts.background }),
    ),
  };
  await localStore.putVersion(version);
  void cloud?.api
    .saveVersion(cloud.uid, version)
    .catch((error) => console.warn("Version not in the cloud", error));
  void prune(cloud, opts.boardId).catch(() => {});
  return version;
};

const prune = async (cloud: CloudHandle, boardId: string) => {
  const automatic = (await localStore.listVersions(boardId))
    .filter((version) => !version.label)
    .sort((a, b) => b.at - a.at)
    .slice(MAX_AUTOMATIC_VERSIONS)
    .map((version) => version.at);
  if (automatic.length) {
    await localStore.deleteVersions(boardId, automatic);
    await cloud?.api.deleteVersions(cloud.uid, boardId, automatic);
  }
};

/** From this device and all others, newest first. */
export const listVersions = async (cloud: CloudHandle, boardId: string) => {
  const local = await localStore.listVersions(boardId).catch(() => []);
  let remote: BoardVersion[] = [];
  if (cloud) {
    try {
      remote = await cloud.api.listVersions(cloud.uid, boardId);
    } catch (error) {
      console.warn("Showing this device's history only", error);
    }
  }
  const byTime = new Map(
    // what's on this device comes with its drawing
    [...remote, ...local].map((version) => [version.at, version]),
  );
  return [...byTime.values()].sort((a, b) => b.at - a.at);
};

export const readVersion = async (
  cloud: CloudHandle,
  version: BoardVersion,
): Promise<{ elements: ExcalidrawElement[]; background: string | null }> => {
  if (!version.data) {
    version.data =
      (await cloud?.api.loadVersion(cloud.uid, version.boardId, version.at)) ??
      undefined;
  }
  if (!version.data) {
    throw new Error("This version isn't available right now");
  }
  return JSON.parse(await gunzipJSON(version.data));
};
