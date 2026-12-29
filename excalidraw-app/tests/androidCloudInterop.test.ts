import { webcrypto } from "crypto";

import { convertToExcalidrawElements } from "@excalidraw/element";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import {
  compressData,
  decompressData,
} from "@excalidraw/excalidraw/data/encode";
import { restoreElements } from "@excalidraw/excalidraw/data/restore";

import type { AppState } from "@excalidraw/excalidraw/types";

import type { RemoteRecord } from "../workspace/types";

const exchange = process.env.DYLDRAW_EXCHANGE;
const id = process.env.DYLDRAW_TEST_ID ?? "";
// Test fixtures only, for the local demo project.
const key = "AAECAwQFBgcICQoLDA0ODw";
const shapeId = "web / ?#♥";

it.runIf(exchange === "read" || exchange === "write")(
  "exchanges account data, a room and a copy with the Android emulator",
  async () => {
    vi.stubGlobal("crypto", webcrypto);
    // jsdom's Blob doesn't implement stream(). Exercise the site's pako fallback.
    vi.stubGlobal("CompressionStream", undefined);
    vi.stubGlobal("DecompressionStream", undefined);
    try {
      const { USE_EMULATORS } = await import("../data/firebaseApp");
      const { getFirebaseConfig } = await import("../data/firebaseConfig");
      expect(USE_EMULATORS).toBe(true);
      expect(getFirebaseConfig().projectId).toBe("demo-dyldraw");
      expect(id).toMatch(/^[a-f0-9]{20}$/);
      const cloud = await import("../workspace/cloud");
      const { gzipJSON, gunzipJSON } = await import("../workspace/compression");
      const firebase = await import("../data/firebase");
      const { getSyncableElements } = await import("../data");
      const email = `${id}@example.test`;
      const credentials =
        exchange === "write"
          ? await cloud.signUpWithEmail(email, id, "Website")
          : await cloud.signInWithEmail(email, id);
      const uid = credentials.user.uid;
      const transport = cloud.createTransport(uid);
      const library = cloud.libraryTransport(uid);

      if (exchange === "write") {
        const now = Date.now();
        const elements = restoreElements(
          convertToExcalidrawElements(
            [
              {
                type: "rectangle",
                id: shapeId,
                x: 10,
                y: 12,
                width: 140,
                height: 90,
              },
              {
                type: "text",
                id: "label",
                x: 20,
                y: 24,
                text: "From the website",
              },
            ],
            { regenerateIds: false },
          ),
          null,
        );
        await cloud.writeBoard(uid, id, {
          name: "From the website",
          createdAt: now,
          updatedAt: now,
          autoNamed: false,
          background: "#fff9db",
          pattern: "dots",
          pinned: false,
          trashedAt: null,
          count: 2,
        });
        await transport.commit(id, elements);
        const data = JSON.stringify({ elements, background: "#fff9db" });
        await cloud.saveVersion(uid, {
          boardId: id,
          at: 10,
          label: "Web version",
          device: "Website",
          count: 2,
          data: await gzipJSON(data),
        });
        await library.save([
          {
            id: "web",
            item: {
              id: "web",
              created: now,
              status: "unpublished",
              elements: elements.filter(
                (element) => element.type === "rectangle",
              ),
            },
          },
        ]);
        const { RoomSocket } = await import("../collab/RoomSocket");
        const { createRoomStore } = await import("../data/firebaseRooms");
        const socket = new RoomSocket(createRoomStore(id));
        await firebase.saveToFirebase(
          { roomId: id, roomKey: key, socket },
          getSyncableElements(elements),
          getDefaultAppState() as AppState,
        );
        const bytes = await compressData(new TextEncoder().encode(data), {
          encryptionKey: key,
          metadata: null,
        });
        // jsdom's Blob is opaque to the Node fetch used by Firebase Storage.
        const send = globalThis.fetch;
        vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
          let body = options.body;
          if (body instanceof Blob) {
            const blob = body;
            body = await new Promise<ArrayBuffer>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as ArrayBuffer);
              reader.onerror = reject;
              reader.readAsArrayBuffer(blob);
            });
          }
          return send(url, { ...options, body });
        });
        await firebase.saveSharedScene(`d-${id}`, bytes);
      } else {
        const records = await new Promise<RemoteRecord[]>((resolve, reject) => {
          const all = new Map<string, RemoteRecord>();
          const stop = transport.subscribe(id, null, {
            onError: reject,
            onRecords(changes, complete) {
              changes.forEach((record) => all.set(record.id, record));
              if (complete) {
                stop();
                resolve(Array.from(all.values()));
              }
            },
          });
        });
        expect(records.find((record) => record.id === shapeId)?.deleted).toBe(
          true,
        );
        const reply = records.find(
          (record) => record.id === "android",
        )?.element;
        expect(reply?.type === "text" && reply.originalText).toBe(
          "Android → website ".repeat(3000),
        );
        const packed = await cloud.loadVersion(uid, id, 20);
        expect(packed).toBeTruthy();
        const version = JSON.parse(await gunzipJSON(packed!));
        expect(
          version.elements.map((item: { id: string }) => item.id),
        ).toContain("android");
        const libraryIds = await new Promise<string[]>((resolve) => {
          const stop = library.subscribe((items) => {
            stop();
            resolve(items.map((item) => item.id));
          });
        });
        expect(libraryIds).toContain("android");
        const room = await firebase.loadFromFirebase(id, key, null);
        expect(room?.map((item) => item.id)).toContain("android-room");
        const response = await firebase.fetchSharedScene(
          String(reply?.customData?.replyId),
        );
        expect(response.ok).toBe(true);
        const { data } = await decompressData(
          new Uint8Array(await response.arrayBuffer()),
          { decryptionKey: key },
        );
        expect(
          JSON.parse(new TextDecoder().decode(data)).elements.map(
            (item: { id: string }) => item.id,
          ),
        ).toContain("android-room");
      }
      await cloud.signOut();
    } finally {
      vi.unstubAllGlobals();
    }
  },
  30_000,
);
