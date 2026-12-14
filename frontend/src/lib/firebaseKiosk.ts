import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { firebaseConfig } from "./firebase.ts";

/*
  A SECOND Firebase app, used only by the shared-tablet screen (/kiosk).

  Why a separate app: the tablet signs in as an anonymous identity of its own. A named Firebase app keeps its own
  sign-in state (stored under its own key), so the tablet's identity can never replace a real person's session on the
  same browser, and the real session can never be mistaken for the tablet's. It also gets its own offline cache (below).
*/
function start() {
  const app = initializeApp(firebaseConfig, "kiosk");
  const auth = getAuth(app);
  /*
    The tablet keeps what it has read AND the check-ins it has made on its own storage (IndexedDB), so it keeps
    working when the internet drops, and taps made offline are sent when the connection returns. Only this app
    gets the persistent cache: the signed-in app keeps Firestore's default memory cache, so nothing about a
    person's work stays on a shared device. The multiple-tab manager lets a second /kiosk tab open without an error.
  */
  let db;
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    // already initialised (hot reload while developing), or this browser has no IndexedDB: use what exists / the default
    db = getFirestore(app);
  }
  if (import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true") {
    connectAuthEmulator(auth, `http://127.0.0.1:${import.meta.env.VITE_EMULATOR_AUTH_PORT ?? 9099}`, { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", Number(import.meta.env.VITE_EMULATOR_FIRESTORE_PORT ?? 8080));
  }
  return { auth, db };
}

const configured = Object.values(firebaseConfig).every(Boolean);
export const kioskFirebase = configured ? start() : null;
