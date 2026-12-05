import fs from "node:fs/promises";
import path from "node:path";
import { createSeedDatabaseState, type DatabaseState } from "@/lib/server/seed";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

const DATA_DIR = path.join(process.cwd(), ".kirana-data");
const DATA_FILE = path.join(DATA_DIR, "db.json");
const FIRESTORE_DOC = "kiranapro_state/primary";

let writeQueue: Promise<void> = Promise.resolve();
let memoryFallbackState: DatabaseState | null = null;

function ensureStateMigrated(state: DatabaseState): DatabaseState {
  const seed = createSeedDatabaseState();

  if (!Array.isArray(state.deliveryOrders)) {
    state.deliveryOrders = seed.deliveryOrders;
  } else {
    for (const ord of state.deliveryOrders) {
      if (!ord.deliveryZipcode) {
        ord.deliveryZipcode = "560038";
      }
    }
  }

  for (const store of state.stores) {
    if (typeof store.restrictDeliveryToZipcodes !== "boolean") {
      store.restrictDeliveryToZipcodes = true;
    }
    if (!Array.isArray(store.serviceableZipcodes)) {
      const seedMatch = seed.stores.find((s) => s.id === store.id);
      store.serviceableZipcodes = seedMatch?.serviceableZipcodes ?? [];
    }
  }

  for (const seedUser of seed.users) {
    const exists = state.users.some(
      (u) => u.id === seedUser.id || u.email.toLowerCase() === seedUser.email.toLowerCase()
    );
    if (!exists) {
      state.users.push(seedUser);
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
    const seeded = createSeedDatabaseState();
    await writeLocalState(seeded);
    return seeded;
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
    const seeded = createSeedDatabaseState();
    await admin.db.doc(FIRESTORE_DOC).set(seeded);
    return seeded;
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
        : createSeedDatabaseState();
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
