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
      if (!ord.customerLocation) {
        ord.customerLocation = { latitude: 12.9712, longitude: 77.6485 };
      }
      if (ord.id === "ord_seed_1" && !ord.liveLocation) {
        ord.liveLocation = {
          latitude: 12.9756,
          longitude: 77.6438,
          accuracyMeters: 15,
          updatedAt: new Date().toISOString(),
        };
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
    if (store.latitude === undefined || store.longitude === undefined) {
      const seedMatch = seed.stores.find((s) => s.id === store.id);
      store.latitude = seedMatch?.latitude ?? 12.9784;
      store.longitude = seedMatch?.longitude ?? 77.6408;
    }
    if (typeof store.acceptsOrders !== "boolean") {
      store.acceptsOrders = store.onlineOrderingEnabled ?? true;
    }
    if (!store.operatingHours) {
      store.operatingHours = "06:30 - 22:30";
    }
    if (!store.deliverySettings) {
      const seedMatch = seed.stores.find((s) => s.id === store.id);
      store.deliverySettings = seedMatch?.deliverySettings ?? {
        radiusKm: 20,
        minOrderAmountPaise: 19900,
        baseDeliveryFeePaise: 2000,
        perKmFeePaise: 200,
        freeDeliveryAbovePaise: 50000,
      };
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

  for (const seedCat of seed.categories) {
    if (!state.categories.some((c) => c.id === seedCat.id)) {
      state.categories.push(seedCat);
    }
  }

  for (const seedProd of seed.products) {
    if (!state.products.some((p) => p.id === seedProd.id)) {
      state.products.push(seedProd);
    }
  }

  for (const seedInv of seed.inventory) {
    if (
      !state.inventory.some(
        (i) => i.storeId === seedInv.storeId && i.productId === seedInv.productId
      )
    ) {
      state.inventory.push(seedInv);
    }
  }

  const ramesh = state.customers.find((c) => c.id === "cust_ramesh");
  const seedRamesh = seed.customers.find((c) => c.id === "cust_ramesh");
  if (ramesh && seedRamesh) {
    if (!ramesh.savedAddresses) ramesh.savedAddresses = seedRamesh.savedAddresses;
    if (!ramesh.wishlistProductIds) ramesh.wishlistProductIds = seedRamesh.wishlistProductIds;
    if (!ramesh.subscriptions) ramesh.subscriptions = seedRamesh.subscriptions;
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
