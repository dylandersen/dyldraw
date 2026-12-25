import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
} from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";

import { IS_DESKTOP } from "../desktop/isDesktop";

import { getFirebaseConfig } from "./firebaseConfig";

import type { Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import type { FirebaseStorage } from "firebase/storage";

/** `VITE_APP_FIREBASE_EMULATORS=true yarn start` – see firebase-project/ */
export const USE_EMULATORS =
  import.meta.env.VITE_APP_FIREBASE_EMULATORS === "true";

const EMULATOR_HOST = "127.0.0.1";
export const FIRESTORE_ORIGIN = USE_EMULATORS
  ? `http://${EMULATOR_HOST}:8085`
  : "https://firestore.googleapis.com";

export const STORAGE_ORIGIN = USE_EMULATORS
  ? `http://${EMULATOR_HOST}:9199`
  : "https://firebasestorage.googleapis.com";

const app = () =>
  getApps().length ? getApp() : initializeApp(getFirebaseConfig());

let auth: Auth | null = null;
let firestore: Firestore | null = null;
let storage: FirebaseStorage | null = null;

export const firebaseAuth = () => {
  if (!auth) {
    auth = IS_DESKTOP
      ? // there are no pop-ups, so it doesn't need the script for them
        initializeAuth(app(), {
          persistence: [indexedDBLocalPersistence, browserLocalPersistence],
        })
      : getAuth(app());
    if (USE_EMULATORS) {
      connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, {
        disableWarnings: true,
      });
    }
  }
  return auth;
};

export const firebaseFirestore = () => {
  if (!firestore) {
    firestore = getFirestore(app());
    if (USE_EMULATORS) {
      connectFirestoreEmulator(firestore, EMULATOR_HOST, 8085);
    }
  }
  return firestore;
};

export const firebaseStorage = () => {
  if (!storage) {
    storage = getStorage(app());
    if (USE_EMULATORS) {
      connectStorageEmulator(storage, EMULATOR_HOST, 9199);
    }
  }
  return storage;
};
