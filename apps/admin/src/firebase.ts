import { initializeApp } from "firebase/app";
import { connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import { FIREBASE_WEB_CONFIG, LOCAL } from "@hackos/shared/local";

// The local login and database (Firebase emulators on this computer).
export const app = initializeApp(FIREBASE_WEB_CONFIG);

// initializeAuth without a popup resolver: getAuth() would load Google's sign-in scripts.
export const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
connectAuthEmulator(auth, `http://${LOCAL.authEmulator.host}:${LOCAL.authEmulator.port}`, { disableWarnings: true });

// Offline persistence: the scanner's check-ins queue here and upload when the
// local server answers again (plan A13 step 10).
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
connectFirestoreEmulator(db, LOCAL.firestoreEmulator.host, LOCAL.firestoreEmulator.port);
