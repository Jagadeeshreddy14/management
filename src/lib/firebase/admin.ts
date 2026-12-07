import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

export function isFirebaseAdminConfigured(): boolean {
  const mode = process.env.KIRANA_DATA_MODE ?? "auto";
  if (mode === "local") return false;
  return Boolean(
    process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY
  );
}

type FirebaseAdminCache = {
  app: App | null;
  db: Firestore | null;
  auth: Auth | null;
};

const globalForFirebaseAdmin = globalThis as typeof globalThis & {
  __kiranaFirebaseAdmin?: FirebaseAdminCache;
};
const cache =
  globalForFirebaseAdmin.__kiranaFirebaseAdmin ??
  (globalForFirebaseAdmin.__kiranaFirebaseAdmin = {
    app: null,
    db: null,
    auth: null,
  });

export function getFirebaseAdmin(): {
  app: App;
  db: Firestore;
  auth: Auth;
} | null {
  if (!isFirebaseAdminConfigured()) return null;

  let app = cache.app;
  if (!app) {
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    app =
      getApps().find((app) => app.name === "[DEFAULT]") ??
      initializeApp({
        storageBucket:
          process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
          process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim(),
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID!,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
          privateKey: privateKey!,
        }),
      });
    cache.app = app;
  }

  let db = cache.db;
  if (!db) {
    db = getFirestore(app);
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch (error) {
      // Hot reload can reuse an Admin Firestore instance after its settings were applied.
      if (
        !(error instanceof Error) ||
        !error.message.includes("Firestore has already been initialized")
      ) {
        throw error;
      }
    }
    cache.db = db;
  }

  let auth = cache.auth;
  if (!auth) {
    auth = getAuth(app);
    cache.auth = auth;
  }

  return { app, db, auth };
}
