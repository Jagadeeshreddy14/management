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

let adminApp: App | null = null;
let adminDb: Firestore | null = null;
let adminAuth: Auth | null = null;

export function getFirebaseAdmin(): {
  app: App;
  db: Firestore;
  auth: Auth;
} | null {
  if (!isFirebaseAdminConfigured()) return null;

  if (!adminApp) {
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    adminApp =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            storageBucket:
              process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
              process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim(),
            credential: cert({
              projectId: process.env.FIREBASE_PROJECT_ID!,
              clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
              privateKey: privateKey!,
            }),
          });
  }
  if (!adminDb) {
    adminDb = getFirestore(adminApp);
    adminDb.settings({ ignoreUndefinedProperties: true });
  }
  if (!adminAuth) adminAuth = getAuth(adminApp);

  return { app: adminApp, db: adminDb, auth: adminAuth };
}
