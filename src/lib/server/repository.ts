import fs from "node:fs/promises";
import path from "node:path";
import { createEmptyDatabaseState, type DatabaseState } from "@/lib/server/seed";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

const DATA_DIR = path.join(process.cwd(), ".kirana-data");
const DATA_FILE = path.join(DATA_DIR, "db.json");
const FIRESTORE_DOC = getFirestoreStateDocumentPath();

let writeQueue: Promise<void> = Promise.resolve();
let memoryFallbackState: DatabaseState | null = null;

export function getFirestoreStateDocumentPath(
  demoMode = process.env.KIRANAPRO_DEMO_MODE === "true"
): string {
  return demoMode ? "kiranapro_state/demo" : "kiranapro_state/primary";
}

function ensureStateMigrated(state: DatabaseState): DatabaseState {
  if (!Array.isArray(state.businesses)) state.businesses = [];
  if (!Array.isArray(state.stores)) state.stores = [];
  if (!Array.isArray(state.users)) state.users = [];
  if (!Array.isArray(state.categories)) state.categories = [];
  if (!Array.isArray(state.products)) state.products = [];
  if (!Array.isArray(state.inventory)) state.inventory = [];
  if (!Array.isArray(state.batches)) state.batches = [];
  if (!Array.isArray(state.movements)) state.movements = [];
  if (!Array.isArray(state.sales)) state.sales = [];
  if (!Array.isArray(state.returns)) state.returns = [];
  if (!Array.isArray(state.customers)) state.customers = [];
  if (!Array.isArray(state.passwordResetTokens)) state.passwordResetTokens = [];
  if (!Array.isArray(state.auditLogs)) state.auditLogs = [];
  for (const user of state.users) {
    if (typeof user.sessionVersion !== "number") user.sessionVersion = 0;
  }

  if (!Array.isArray(state.deliveryOrders)) {
    state.deliveryOrders = [];
  } else {
    for (const ord of state.deliveryOrders) {
      if (!ord.deliveryZipcode) {
        ord.deliveryZipcode = "";
      }
    }
  }

  for (const store of state.stores) {
    if (typeof store.restrictDeliveryToZipcodes !== "boolean") {
      store.restrictDeliveryToZipcodes = true;
    }
    if (!Array.isArray(store.serviceableZipcodes)) {
      store.serviceableZipcodes = [];
    }
    if (typeof store.acceptsOrders !== "boolean") {
      store.acceptsOrders = store.onlineOrderingEnabled ?? true;
    }
    if (!store.operatingHours) {
      store.operatingHours = "06:30 - 22:30";
    }
    if (!store.deliverySettings) {
      store.deliverySettings = {
        radiusKm: 20,
        minOrderAmountPaise: 19900,
        baseDeliveryFeePaise: 2000,
        perKmFeePaise: 200,
        freeDeliveryAbovePaise: 50000,
        estimatedDeliveryMinutes: 30,
      };
    }
    if (
      !Number.isInteger(store.deliverySettings.estimatedDeliveryMinutes) ||
      store.deliverySettings.estimatedDeliveryMinutes! < 1 ||
      store.deliverySettings.estimatedDeliveryMinutes! > 240
    ) {
      store.deliverySettings.estimatedDeliveryMinutes = 30;
    }
  }

  return state;
}

async function readLocalState(): Promise<DatabaseState> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as DatabaseState;
    return ensureStateMigrated(parsed);
  } catch {
    const empty = createEmptyDatabaseState();
    await writeLocalState(empty);
    return empty;
  }
}

async function writeLocalState(state: DatabaseState): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${DATA_FILE}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(state, null, 2), "utf8");
    await fs.rename(tmpFile, DATA_FILE);
  } catch {
    memoryFallbackState = state;
  }
}

export async function getDatabaseState(): Promise<DatabaseState> {
  const admin = getFirebaseAdmin();
  if (admin) {
    const snap = await admin.db.doc(FIRESTORE_DOC).get();
    if (snap.exists) {
      return ensureStateMigrated(snap.data() as DatabaseState);
    }
    const empty = createEmptyDatabaseState();
    await admin.db.doc(FIRESTORE_DOC).set(empty);
    return empty;
  }

  if (memoryFallbackState) return ensureStateMigrated(structuredClone(memoryFallbackState));
  return readLocalState();
}

export async function mutateDatabaseState<T>(
  mutator: (state: DatabaseState) => Promise<T> | T
): Promise<T> {
  const admin = getFirebaseAdmin();
  if (admin) {
    const docRef = admin.db.doc(FIRESTORE_DOC);
    return admin.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const state: DatabaseState = snap.exists
        ? ensureStateMigrated(snap.data() as DatabaseState)
        : createEmptyDatabaseState();
      const result = await mutator(state);
      tx.set(docRef, state);
      return result;
    });
  }

  let result!: T;
  const run = writeQueue.then(async () => {
    const state = memoryFallbackState
      ? ensureStateMigrated(structuredClone(memoryFallbackState))
      : await readLocalState();
    result = await mutator(state);
    await writeLocalState(state);
  });
  writeQueue = run.catch(() => {});
  await run;
  return result;
}

export function getStorageModeLabel(): "firebase" | "local" {
  return getFirebaseAdmin() ? "firebase" : "local";
}
