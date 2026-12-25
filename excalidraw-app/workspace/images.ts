import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import { isInitializedImageElement } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  FileId,
  InitializedExcalidrawImageElement,
  NonDeleted,
  Ordered,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { LocalData } from "../data/LocalData";

import { localStore } from "./localStore";

import type * as Cloud from "./cloud";

const RETRY_DELAYS = [1000, 2000, 4000, 8000, 15000, 30000, 60000];
const HOUSEKEEPING_KEY = "images-cleaned-at";
const HOUSEKEEPING_INTERVAL = 3 * 24 * 60 * 60 * 1000;

/**
 * Pictures are too big to travel with the elements. They're stored on this
 * device, uploaded once, and fetched by whoever is missing them.
 */
export class ImageSync {
  private uploaded = new Set<string>();
  private uploading = new Set<string>();
  private missing = new Map<FileId, number>();
  private cloud: { api: typeof Cloud; uid: string } | null = null;
  private timer: number | null = null;
  private running = false;
  /** in a live session, `Collab` exchanges the pictures with the others */
  inRoom = false;

  constructor(private readonly api: ExcalidrawImperativeAPI) {}

  async connect(cloud: typeof Cloud, uid: string) {
    this.cloud = { api: cloud, uid };
    this.uploaded = new Set(
      (await localStore.get<string[]>(`uploaded:${uid}`).catch(() => [])) ?? [],
    );
    this.missing.clear();
    this.check();
  }

  disconnect() {
    this.cloud = null;
    this.uploaded.clear();
  }

  reset() {
    this.missing.clear();
  }

  check(delay = 300) {
    if (this.timer === null) {
      this.timer = window.setTimeout(() => {
        this.timer = null;
        void this.run();
      }, delay);
    }
  }

  private async run() {
    if (this.running) {
      return this.check(500);
    }
    this.running = true;
    try {
      const elements = this.api
        .getSceneElements()
        .filter(
          (
            element,
          ): element is Ordered<
            NonDeleted<InitializedExcalidrawImageElement>
          > => isInitializedImageElement(element),
        );
      if (elements.length) {
        await this.store(elements);
        await this.fetchMissing(elements.map((element) => element.fileId));
        void this.upload(elements.map((element) => element.fileId));
      }
    } finally {
      this.running = false;
    }
  }

  /** Pictures that were just added, without waiting for the next check. */
  async flush() {
    const elements = this.api
      .getSceneElements()
      .filter((element) => isInitializedImageElement(element));
    if (elements.length) {
      await this.store(elements);
    }
  }

  private async store(elements: readonly ExcalidrawElement[]) {
    await LocalData.fileStorage.saveFiles({
      elements,
      files: this.api.getFiles(),
    });
    if (this.inRoom) {
      return;
    }
    let changed = false;
    const updated = this.api
      .getSceneElementsIncludingDeleted()
      .map((element) => {
        if (LocalData.fileStorage.shouldUpdateImageElementStatus(element)) {
          changed = true;
          return newElementWith(element, { status: "saved" });
        }
        return element;
      });
    if (changed) {
      this.api.updateScene({
        elements: updated,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
  }

  private async fetchMissing(ids: FileId[]) {
    const files = this.api.getFiles();
    const wanted = [...new Set(ids)].filter((id) => !files[id]);
    if (!wanted.length) {
      return;
    }
    const { loadedFiles } = await LocalData.fileStorage.getFiles(wanted);
    // `getFiles` remembers failures; forget them so that we may look again
    LocalData.fileStorage.forgetErrors();
    if (loadedFiles.length) {
      this.api.addFiles(loadedFiles);
    }
    const found = new Set(loadedFiles.map((file) => file.id));
    const remote = wanted.filter((id) => !found.has(id));
    if (!remote.length) {
      return;
    }
    const { cloud } = this;
    let retryIn = Infinity;

    await Promise.all(
      remote.map(async (id) => {
        const file = cloud && (await cloud.api.downloadImage(cloud.uid, id));
        if (file && this.cloud === cloud) {
          this.missing.delete(id);
          this.uploaded.add(id);
          this.api.addFiles([file]);
          return;
        }
        // The element can arrive before its picture has been stored or
        // uploaded. We never mark it as broken: that would travel to the
        // devices that do have the picture.
        const attempt = this.missing.get(id) ?? 0;
        this.missing.set(id, attempt + 1);
        if (attempt < RETRY_DELAYS.length) {
          retryIn = Math.min(retryIn, RETRY_DELAYS[attempt]);
        }
      }),
    );
    if (retryIn !== Infinity) {
      this.check(retryIn);
    }
  }

  private async upload(ids: FileId[]) {
    const { cloud } = this;
    if (!cloud) {
      return;
    }
    const files = this.api.getFiles();
    const pending = [...new Set(ids)].filter(
      (id) => files[id] && !this.uploaded.has(id) && !this.uploading.has(id),
    );
    if (!pending.length) {
      return;
    }
    await Promise.all(
      pending.map(async (id) => {
        this.uploading.add(id);
        try {
          await cloud.api.uploadImage(cloud.uid, files[id]);
          this.uploaded.add(id);
        } catch (error) {
          console.warn("Could not upload image yet", id, error);
          this.check(10_000);
        } finally {
          this.uploading.delete(id);
        }
      }),
    );
    void localStore
      .set(`uploaded:${cloud.uid}`, [...this.uploaded])
      .catch(() => {});
  }
}

/** Forgets pictures no board on this device uses any more. */
export const cleanUpImages = async () => {
  try {
    const last = (await localStore.get<number>(HOUSEKEEPING_KEY)) ?? 0;
    if (Date.now() - last < HOUSEKEEPING_INTERVAL) {
      return;
    }
    await localStore.set(HOUSEKEEPING_KEY, Date.now());
    await LocalData.fileStorage.clearObsoleteFiles({
      currentFileIds: [...(await localStore.getReferencedFileIds())],
    });
  } catch (error) {
    console.warn(error);
  }
};
