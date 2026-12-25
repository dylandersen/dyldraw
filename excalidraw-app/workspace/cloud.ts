/**
 * Everything that talks to Firebase. Loaded on demand (see `loadCloud`), so
 * people who aren't signed in never download it.
 */
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from "firebase/auth";
import {
  Bytes,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  getBlob,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from "firebase/storage";

import { dataURLToFile, getDataURL } from "@excalidraw/excalidraw/data/blob";

import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { BinaryFileData, LibraryItem } from "@excalidraw/excalidraw/types";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";

import {
  FIRESTORE_ORIGIN,
  firebaseAuth,
  firebaseFirestore,
  firebaseStorage,
} from "../data/firebaseApp";

import { askGoogle } from "../desktop/googleSignIn";
import { IS_DESKTOP } from "../desktop/isDesktop";

import { gunzipJSON, gzipJSON } from "./compression";
import { SHARED_BOARD_FIELDS } from "./types";

import type { User } from "firebase/auth";
import type {
  DocumentData,
  DocumentReference,
  QueryDocumentSnapshot,
} from "firebase/firestore";

import type { BoardTransport } from "./BoardSyncEngine";
import type { LibraryTransport } from "./LibrarySync";
import type { BoardVersion } from "./localStore";
import type { BoardMeta, RemoteRecord } from "./types";

export type { User };

// -----------------------------------------------------------------------------
// account
// -----------------------------------------------------------------------------

export const subscribeToAuth = (listener: (user: User | null) => void) =>
  onAuthStateChanged(firebaseAuth(), listener);

export const signInWithEmail = (email: string, password: string) =>
  signInWithEmailAndPassword(firebaseAuth(), email, password);

export const signUpWithEmail = async (
  email: string,
  password: string,
  name?: string,
) => {
  const credential = await createUserWithEmailAndPassword(
    firebaseAuth(),
    email,
    password,
  );
  if (name) {
    await updateProfile(credential.user, { displayName: name });
  }
  return credential;
};

export const signInWithGoogle = async () => {
  if (IS_DESKTOP) {
    const { idToken, accessToken } = await askGoogle();
    return signInWithCredential(
      firebaseAuth(),
      GoogleAuthProvider.credential(idToken, accessToken),
    );
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(firebaseAuth(), provider);
};

export const sendPasswordReset = (email: string) =>
  sendPasswordResetEmail(firebaseAuth(), email);

export const signOut = () => firebaseSignOut(firebaseAuth());

// -----------------------------------------------------------------------------
// paths
// -----------------------------------------------------------------------------

const boardsRef = (uid: string) =>
  collection(firebaseFirestore(), "users", uid, "boards");
const boardRef = (uid: string, boardId: string) => doc(boardsRef(uid), boardId);
const childRef = (
  uid: string,
  boardId: string,
  name: "elements" | "presence" | "versions",
) => collection(boardRef(uid, boardId), name);
const previewRef = (uid: string, boardId: string) =>
  doc(firebaseFirestore(), "users", uid, "previews", boardId);

// -----------------------------------------------------------------------------
// REST, for the few things the SDK can't do
// -----------------------------------------------------------------------------

type RestFields = Record<
  string,
  {
    stringValue?: string;
    integerValue?: string;
    booleanValue?: boolean;
  }
>;

const documentsPath = () =>
  `projects/${
    firebaseFirestore().app.options.projectId
  }/databases/(default)/documents`;
const restUrl = () => `${FIRESTORE_ORIGIN}/v1/${documentsPath()}`;

/** at hand for when a tab closes, as there's no time to ask for it then */
let idToken: string | null = null;

export const refreshIdToken = async () => {
  idToken = (await firebaseAuth().currentUser?.getIdToken()) ?? null;
};

// -----------------------------------------------------------------------------
// elements
// -----------------------------------------------------------------------------

/**
 * One document per element:
 *
 *   v, n  version and nonce, i.e. which edit this is
 *   x     deleted (such documents carry no data)
 *   d     the element as JSON (Firestore can't store nested arrays)
 *   z     …or gzipped JSON, for long pen strokes
 *   t     server time, lets clients ask for "everything since"
 */
type ElementDoc = {
  v: number;
  n: number;
  x?: boolean;
  d?: string;
  z?: Bytes;
  t: Timestamp | null;
};

/** element ids may come from imported files, so make them safe as doc ids */
const toDocId = (elementId: string) => `e-${encodeURIComponent(elementId)}`;
const fromDocId = (docId: string) => decodeURIComponent(docId.slice(2));

const COMPRESS_ABOVE = 60_000;
const MAX_BATCH_BYTES = 4_000_000;
/** commit times aren't strictly ordered between servers, so overlap a bit */
const CURSOR_OVERLAP = 30_000;
/** after this long deleted elements are really gone from the cloud… */
const TOMBSTONE_LIFETIME = 45 * 24 * 60 * 60 * 1000;
/** …so whoever was away for nearly as long has to start over */
const MAX_CURSOR_AGE = 40 * 24 * 60 * 60 * 1000;

const PERMANENT_ERRORS = new Set(["invalid-argument", "out-of-range"]);

const commitInBatches = async <T>(
  items: readonly T[],
  size: (item: T) => number,
  write: (batch: ReturnType<typeof writeBatch>, item: T) => void,
) => {
  const commits: Promise<void>[] = [];
  let batch = writeBatch(firebaseFirestore());
  let count = 0;
  let bytes = 0;
  for (const item of items) {
    const itemSize = size(item);
    if (count && (count >= 400 || bytes + itemSize > MAX_BATCH_BYTES)) {
      commits.push(batch.commit());
      batch = writeBatch(firebaseFirestore());
      count = 0;
      bytes = 0;
    }
    write(batch, item);
    count++;
    bytes += itemSize;
  }
  if (count) {
    commits.push(batch.commit());
  }
  await Promise.all(commits);
};

const decodeElementDoc = async (
  snapshot: QueryDocumentSnapshot<DocumentData>,
): Promise<RemoteRecord | null> => {
  const data = snapshot.data() as ElementDoc;
  let element: ExcalidrawElement | null = null;
  try {
    if (data.d) {
      element = JSON.parse(data.d);
    } else if (data.z) {
      element = JSON.parse(await gunzipJSON(data.z.toUint8Array()));
    }
  } catch (error) {
    console.error("Unreadable element", snapshot.id, error);
    return null;
  }
  if (!element && !data.x) {
    return null;
  }
  return {
    id: fromDocId(snapshot.id),
    version: data.v,
    nonce: data.n,
    deleted: !!data.x,
    element,
    serverTime: data.t?.toMillis() ?? 0,
  };
};

export const createTransport = (uid: string): BoardTransport => ({
  subscribe(boardId, since, { onRecords, onError }) {
    const elements = childRef(uid, boardId, "elements");
    const resume = since !== null && Date.now() - since < MAX_CURSOR_AGE;
    const source = resume
      ? query(
          elements,
          where("t", ">", Timestamp.fromMillis(since - CURSOR_OVERLAP)),
        )
      : elements;

    let active = true;
    let cleaned = resume;
    // unzipping is async, but the order of updates must be kept
    let queue: Promise<unknown> = Promise.resolve();

    const unsubscribe = onSnapshot(
      source,
      // needed to learn that an empty answer really came from the server
      { includeMetadataChanges: true },
      (snapshot) => {
        const changed = snapshot
          .docChanges()
          .filter(
            (change) =>
              change.type !== "removed" &&
              !change.doc.metadata.hasPendingWrites,
          )
          .map((change) => change.doc);
        const complete = !snapshot.metadata.fromCache;
        if (!changed.length && !complete) {
          return;
        }
        queue = queue.then(async () => {
          const records = await Promise.all(changed.map(decodeElementDoc));
          if (!active) {
            return;
          }
          onRecords(
            records.filter((record): record is RemoteRecord => !!record),
            complete,
          );
          if (complete && !cleaned) {
            cleaned = true;
            const horizon = Date.now() - TOMBSTONE_LIFETIME;
            const expired = changed.filter((entry) => {
              const data = entry.data() as ElementDoc;
              return data.x && data.t && data.t.toMillis() < horizon;
            });
            void commitInBatches(
              expired,
              () => 100,
              (batch, entry) => batch.delete(entry.ref),
            ).catch(() => {});
          }
        });
      },
      onError,
    );
    return () => {
      active = false;
      unsubscribe();
    };
  },

  async commit(boardId, elements) {
    const parent = childRef(uid, boardId, "elements");
    // synchronously, before the editor mutates them again
    const entries = elements.map((element) => ({
      ref: doc(parent, toDocId(element.id)),
      v: element.version,
      n: element.versionNonce,
      deleted: element.isDeleted,
      json: element.isDeleted ? "" : JSON.stringify(element),
    }));

    let bytes = 0;
    const writes = await Promise.all(
      entries.map(async ({ ref, v, n, deleted, json }) => {
        const base = { v, n, t: serverTimestamp() };
        if (deleted) {
          return { ref, size: 100, data: { ...base, x: true } };
        }
        if (json.length > COMPRESS_ABOVE) {
          const zipped = await gzipJSON(json);
          bytes += zipped.length;
          return {
            ref,
            size: zipped.length,
            data: { ...base, z: Bytes.fromUint8Array(zipped) },
          };
        }
        bytes += json.length;
        return { ref, size: json.length, data: { ...base, d: json } };
      }),
    );
    await commitInBatches(
      writes,
      (write) => write.size,
      (batch, { ref, data }) => batch.set(ref, data),
    );
    return { bytes };
  },

  isPermanentError: (error: any) => PERMANENT_ERRORS.has(error?.code),
});

/** what browsers accept for requests that outlive their page */
const MAX_KEEPALIVE_BYTES = 60_000;

/**
 * Sends the last changes when a tab closes. If it doesn't work out they're
 * still on this device, and go out with the next visit.
 */
export const commitOnUnload = (
  uid: string,
  boardId: string,
  elements: readonly ExcalidrawElement[],
) => {
  if (!idToken || !elements.length) {
    return;
  }
  const body = JSON.stringify({
    writes: elements.map((element) => {
      const fields: RestFields = {
        v: { integerValue: String(element.version) },
        n: { integerValue: String(element.versionNonce) },
        ...(element.isDeleted
          ? { x: { booleanValue: true } }
          : { d: { stringValue: JSON.stringify(element) } }),
      };
      return {
        update: {
          name: `${documentsPath()}/users/${uid}/boards/${boardId}/elements/${toDocId(
            element.id,
          )}`,
          fields,
        },
        updateTransforms: [
          { fieldPath: "t", setToServerValue: "REQUEST_TIME" },
        ],
      };
    }),
  });
  if (new Blob([body]).size > MAX_KEEPALIVE_BYTES) {
    return;
  }
  void fetch(`${restUrl()}:commit`, {
    method: "POST",
    keepalive: true,
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body,
  }).catch(() => {});
};

// -----------------------------------------------------------------------------
// boards
// -----------------------------------------------------------------------------

const toBoard = (id: string, data: DocumentData): BoardMeta => ({
  id,
  name: typeof data.name === "string" ? data.name : "Untitled",
  autoNamed: !!data.autoNamed,
  createdAt: data.createdAt ?? 0,
  updatedAt: data.updatedAt ?? 0,
  trashedAt: data.trashedAt ?? null,
  pinned: !!data.pinned,
  background: data.background ?? null,
  pattern: data.pattern ?? "none",
  count: data.count ?? 0,
});

export const subscribeToBoards = (
  uid: string,
  onBoards: (
    changes: { changed: BoardMeta[]; removed: string[] },
    /** ids of every board, once the server has answered */
    all: Set<string> | null,
  ) => void,
  onError: (error: Error) => void,
) =>
  onSnapshot(
    boardsRef(uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      const changed: BoardMeta[] = [];
      const removed: string[] = [];
      for (const { type, doc: entry } of snapshot.docChanges({
        includeMetadataChanges: true,
      })) {
        if (type === "removed") {
          removed.push(entry.id);
        } else if (!entry.metadata.hasPendingWrites) {
          changed.push(toBoard(entry.id, entry.data()));
        }
      }
      onBoards(
        { changed, removed },
        snapshot.metadata.fromCache
          ? null
          : new Set(snapshot.docs.map((entry) => entry.id)),
      );
    },
    onError,
  );

export const writeBoard = (
  uid: string,
  boardId: string,
  fields: Partial<BoardMeta>,
) => {
  const data: DocumentData = {};
  for (const field of SHARED_BOARD_FIELDS) {
    if (fields[field] !== undefined) {
      data[field] = fields[field];
    }
  }
  return setDoc(boardRef(uid, boardId), data, { merge: true });
};

const deleteAll = async (refs: DocumentReference[]) =>
  commitInBatches(
    refs,
    () => 100,
    (batch, ref) => batch.delete(ref),
  );

/** Deletes a board and everything in it. Safe to call again if interrupted. */
export const deleteBoard = async (uid: string, boardId: string) => {
  await deleteDoc(boardRef(uid, boardId));
  await deleteDoc(previewRef(uid, boardId));
  for (const name of ["presence", "versions", "elements"] as const) {
    for (;;) {
      const { docs } = await getDocs(
        query(childRef(uid, boardId, name), limit(400)),
      );
      if (!docs.length) {
        break;
      }
      await deleteAll(docs.map((entry) => entry.ref));
    }
  }
};

export const savePreview = (uid: string, boardId: string, dataURL: string) =>
  setDoc(previewRef(uid, boardId), { d: dataURL, at: Date.now() });

export const loadPreview = async (uid: string, boardId: string) => {
  const snapshot = await getDoc(previewRef(uid, boardId));
  return (snapshot.data()?.d as string | undefined) ?? null;
};

// -----------------------------------------------------------------------------
// images
// -----------------------------------------------------------------------------

const imageRef = (uid: string, fileId: string) =>
  storageRef(firebaseStorage(), `users/${uid}/files/${fileId}`);

/** Files are named after a hash of their contents, so they never change. */
export const uploadImage = async (uid: string, file: BinaryFileData) => {
  await uploadBytes(imageRef(uid, file.id), dataURLToFile(file.dataURL), {
    contentType: file.mimeType,
    cacheControl: "private, max-age=31536000, immutable",
  });
};

export const downloadImage = async (
  uid: string,
  fileId: FileId,
): Promise<BinaryFileData | null> => {
  try {
    let blob: Blob;
    try {
      blob = await getBlob(imageRef(uid, fileId));
    } catch (error: any) {
      if (error?.code === "storage/object-not-found") {
        return null;
      }
      // older browsers and proxies sometimes refuse the authorized request
      const response = await fetch(await getDownloadURL(imageRef(uid, fileId)));
      blob = await response.blob();
    }
    return {
      id: fileId,
      mimeType: blob.type as BinaryFileData["mimeType"],
      dataURL: await getDataURL(blob),
      created: Date.now(),
      lastRetrieved: Date.now(),
    };
  } catch (error) {
    console.warn("Image not available yet", fileId, error);
    return null;
  }
};

// -----------------------------------------------------------------------------
// version history
// -----------------------------------------------------------------------------

/** Firestore documents are limited to 1 MiB */
const MAX_VERSION_BYTES = 1_000_000;

export const saveVersion = async (uid: string, version: BoardVersion) => {
  if (!version.data || version.data.length > MAX_VERSION_BYTES) {
    return;
  }
  await setDoc(
    doc(childRef(uid, version.boardId, "versions"), String(version.at)),
    {
      at: version.at,
      device: version.device,
      count: version.count,
      label: version.label,
      z: Bytes.fromUint8Array(version.data),
    },
  );
};

/**
 * Without the drawings: together they can be many megabytes. The SDK can't
 * leave out fields, but the REST API can.
 */
export const listVersions = async (
  uid: string,
  boardId: string,
): Promise<BoardVersion[]> => {
  await refreshIdToken();
  const response = await fetch(
    `${restUrl()}/users/${uid}/boards/${boardId}:runQuery`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "versions" }],
          select: {
            fields: ["at", "device", "count", "label"].map((fieldPath) => ({
              fieldPath,
            })),
          },
          orderBy: [{ field: { fieldPath: "at" }, direction: "DESCENDING" }],
          limit: 60,
        },
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`Listing versions failed: ${response.status}`);
  }
  const results: { document?: { fields: RestFields } }[] =
    await response.json();
  const documents = results.flatMap(({ document }) => document ?? []);
  return documents.map(({ fields }) => ({
    boardId,
    at: Number(fields.at?.integerValue ?? 0),
    device: fields.device?.stringValue ?? "",
    count: Number(fields.count?.integerValue ?? 0),
    label: fields.label?.stringValue ?? null,
  }));
};

export const loadVersion = async (uid: string, boardId: string, at: number) => {
  const snapshot = await getDoc(
    doc(childRef(uid, boardId, "versions"), String(at)),
  );
  return (snapshot.data()?.z as Bytes | undefined)?.toUint8Array() ?? null;
};

export const deleteVersions = (
  uid: string,
  boardId: string,
  times: readonly number[],
) =>
  deleteAll(
    times.map((at) => doc(childRef(uid, boardId, "versions"), String(at))),
  );

// -----------------------------------------------------------------------------
// presence
// -----------------------------------------------------------------------------

export interface PresenceData {
  name: string;
  device: string;
  pointer: { x: number; y: number; tool: "pointer" | "laser" } | null;
  button: "up" | "down";
  selected: string[];
  /** visible part of the canvas, for following */
  view: [x1: number, y1: number, x2: number, y2: number] | null;
  idle: boolean;
}

export const writePresence = (
  uid: string,
  boardId: string,
  clientId: string,
  data: PresenceData,
) =>
  setDoc(doc(childRef(uid, boardId, "presence"), clientId), {
    ...data,
    t: serverTimestamp(),
  });

export const clearPresence = (uid: string, boardId: string, clientId: string) =>
  deleteDoc(doc(childRef(uid, boardId, "presence"), clientId));

export const subscribeToPresence = (
  uid: string,
  boardId: string,
  onPresence: (
    changes: {
      id: string;
      data: PresenceData | null;
      serverTime: number | null;
    }[],
  ) => void,
) =>
  onSnapshot(
    childRef(uid, boardId, "presence"),
    (snapshot) =>
      onPresence(
        snapshot.docChanges().map(({ type, doc: entry }) => ({
          id: entry.id,
          data: type === "removed" ? null : (entry.data() as PresenceData),
          serverTime: entry.data().t?.toMillis() ?? null,
        })),
      ),
    // cursors are a nicety; elements report connection problems
    () => {},
  );

/** Regular requests are cut off when a tab closes. `keepalive` ones aren't. */
export const clearPresenceOnUnload = (
  uid: string,
  boardId: string,
  clientId: string,
) => {
  if (!idToken) {
    return;
  }
  void fetch(
    `${restUrl()}/users/${uid}/boards/${boardId}/presence/${clientId}`,
    {
      method: "DELETE",
      keepalive: true,
      headers: { Authorization: `Bearer ${idToken}` },
    },
  ).catch(() => {});
};

// -----------------------------------------------------------------------------
// shape library
// -----------------------------------------------------------------------------

/** a document can be 1 MiB at most */
const MAX_LIBRARY_ITEM_BYTES = 900_000;

const libraryRef = (uid: string) =>
  collection(firebaseFirestore(), "users", uid, "library");

export const libraryTransport = (uid: string): LibraryTransport => ({
  subscribe: (onChanges) => {
    let hasStarted = false;
    let received: Promise<void> = Promise.resolve();
    return onSnapshot(
      libraryRef(uid),
      // or we'd never hear that what's cached is still up to date
      { includeMetadataChanges: true },
      (snapshot) => {
        // a cached view could be missing items
        if (!hasStarted && snapshot.metadata.fromCache) {
          return;
        }
        const docs = hasStarted
          ? snapshot.docChanges().map((change) => change.doc)
          : snapshot.docs;
        if (hasStarted && !docs.length) {
          return;
        }
        hasStarted = true;
        // unpacking is async, so keep the order
        received = received.then(async () => {
          const changes = await Promise.all(
            docs.map(async (doc) => {
              const packed: Bytes | null = doc.data().z ?? null;
              return {
                id: fromDocId(doc.id),
                item: packed
                  ? (JSON.parse(
                      await gunzipJSON(packed.toUint8Array()),
                    ) as LibraryItem)
                  : null,
              };
            }),
          );
          onChanges(changes);
        });
        received.catch((error) => console.warn("Unreadable library", error));
      },
      (error) => console.warn("The library isn't syncing", error),
    );
  },
  save: async (changes) => {
    const packed = await Promise.all(
      changes.map(async ({ id, item }) => ({
        id,
        z: item ? await gzipJSON(JSON.stringify(item)) : null,
      })),
    );
    const [ok, tooBig] = [
      packed.filter(({ z }) => !z || z.length <= MAX_LIBRARY_ITEM_BYTES),
      packed.filter(({ z }) => z && z.length > MAX_LIBRARY_ITEM_BYTES),
    ];
    if (tooBig.length) {
      console.warn(`${tooBig.length} library items are too big to sync`);
    }
    await commitInBatches(
      ok,
      ({ z }) => (z?.length ?? 0) + 200,
      (batch, { id, z }) =>
        batch.set(doc(libraryRef(uid), toDocId(id)), {
          z: z ? Bytes.fromUint8Array(z) : null,
          t: serverTimestamp(),
        }),
    );
  },
});

export { Bytes };

// -----------------------------------------------------------------------------
// the single drawing people saved before boards existed
// -----------------------------------------------------------------------------

export const loadLegacyScene = async (
  uid: string,
): Promise<ImportedDataState | null> => {
  try {
    const blob = await getBlob(
      storageRef(firebaseStorage(), `users/${uid}/latest.excalidraw.json`),
    );
    return JSON.parse(await blob.text());
  } catch (error: any) {
    if (error?.code === "storage/object-not-found") {
      return null;
    }
    throw error;
  }
};
