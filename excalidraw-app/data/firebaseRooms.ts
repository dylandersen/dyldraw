/**
 * Where people in a live session meet:
 *
 *   rooms/{roomId}/clients/{id}    who's there, their cursor and whom they follow
 *   rooms/{roomId}/messages/{id}   changes to the drawing
 *
 * The room's id is only in its link, and everything is encrypted with the key
 * that's in there too.
 */
import {
  Bytes,
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";

import { FIRESTORE_ORIGIN, firebaseFirestore } from "./firebaseApp";
import { getFirebaseConfig } from "./firebaseConfig";

import type {
  RoomClient,
  RoomMessage,
  RoomSignal,
  RoomStore,
} from "../collab/RoomSocket";

/** the database cleans up after those who couldn't (see firestore.indexes) */
const EXPIRES_AFTER = 60 * 60_000;

const toDoc = ({ follows, signals }: RoomClient) => ({
  f: follows,
  s: Object.fromEntries(
    Object.entries(signals).map(([kind, { n, data, iv }]) => [
      kind,
      { n, d: Bytes.fromUint8Array(data), i: Bytes.fromUint8Array(iv) },
    ]),
  ),
  t: serverTimestamp(),
  x: Timestamp.fromMillis(Date.now() + EXPIRES_AFTER),
});

const fromBytes = (bytes: Bytes) => bytes.toUint8Array().slice();

export const createRoomStore = (roomId: string): RoomStore => {
  const room = (name: "clients" | "messages") =>
    collection(firebaseFirestore(), "rooms", roomId, name);
  const clientRef = (id: string) => doc(room("clients"), id);

  return {
    subscribeToClients: (onChanges, onError) =>
      onSnapshot(
        room("clients"),
        (snapshot) =>
          onChanges(
            snapshot.docChanges().map(({ type, doc: entry }) => {
              const data = entry.data();
              const signals: Record<string, RoomSignal> = {};
              for (const [kind, { n, d, i }] of Object.entries<any>(
                data.s ?? {},
              )) {
                signals[kind] = { n, data: fromBytes(d), iv: fromBytes(i) };
              }
              return {
                id: entry.id,
                client:
                  type === "removed" ? null : { follows: data.f, signals },
                at: data.t?.toMillis() ?? null,
              };
            }),
          ),
        onError,
      ),

    subscribeToMessages: (joinedAt, onMessages, onError) =>
      onSnapshot(
        query(room("messages"), where("t", ">=", joinedAt)),
        (snapshot) =>
          onMessages(
            snapshot
              .docChanges()
              .filter(({ type }) => type === "added")
              .map(({ doc: entry }): RoomMessage => {
                const { c, g, p, of, d, i } = entry.data();
                return {
                  from: c,
                  group: g,
                  part: p,
                  parts: of,
                  data: fromBytes(d),
                  iv: fromBytes(i),
                };
              }),
          ),
        onError,
      ),

    join: async (id, client) => {
      await setDoc(clientRef(id), toDoc(client));
      return (await getDocFromServer(clientRef(id))).data()?.t;
    },
    writeClient: (id, client) => setDoc(clientRef(id), toDoc(client)),
    removeClient: (id) => deleteDoc(clientRef(id)),
    removeClientOnUnload: (id) => {
      const { projectId } = getFirebaseConfig();
      void fetch(
        `${FIRESTORE_ORIGIN}/v1/projects/${projectId}/databases/(default)/documents/rooms/${roomId}/clients/${id}`,
        { method: "DELETE", keepalive: true },
      ).catch(() => {});
    },

    addMessage: async ({ from, group, part, parts, data, iv }) => {
      const ref = await addDoc(room("messages"), {
        c: from,
        g: group,
        p: part,
        of: parts,
        d: Bytes.fromUint8Array(data),
        i: Bytes.fromUint8Array(iv),
        t: serverTimestamp(),
        x: Timestamp.fromMillis(Date.now() + EXPIRES_AFTER),
      });
      return () => deleteDoc(ref);
    },
  };
};
