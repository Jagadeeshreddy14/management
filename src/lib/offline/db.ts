import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { CustomerSummary, OfflineQueuedSale, Product } from "@/types/domain";

export interface CachedProduct extends Product {
  stockQuantity?: number;
}

interface KiranaOfflineSchema extends DBSchema {
  products: {
    key: string;
    value: CachedProduct;
  };
  customers: {
    key: string;
    value: CustomerSummary;
  };
  queued_sales: {
    key: string;
    value: OfflineQueuedSale;
    indexes: { "by-status": string };
  };
  meta: {
    key: string;
    value: { key: string; value: string };
  };
}

let dbPromise: Promise<IDBPDatabase<KiranaOfflineSchema>> | null = null;

function getOfflineDb(): Promise<IDBPDatabase<KiranaOfflineSchema>> | null {
  if (typeof window === "undefined") return null;
  if (!dbPromise) {
    dbPromise = openDB<KiranaOfflineSchema>("kiranapro_offline_v1", 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("products")) {
          db.createObjectStore("products", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("customers")) {
          db.createObjectStore("customers", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("queued_sales")) {
          const store = db.createObjectStore("queued_sales", { keyPath: "localId" });
          store.createIndex("by-status", "syncStatus");
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
      },
    });
  }
  return dbPromise;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const db = await getOfflineDb();
  if (!db) return "server";
  const existing = await db.get("meta", "device_id");
  if (existing?.value) return existing.value;
  const generated = `dev_${crypto.randomUUID().slice(0, 12)}`;
  await db.put("meta", { key: "device_id", value: generated });
  return generated;
}

export async function cacheProductsOffline(products: CachedProduct[]): Promise<void> {
  const db = await getOfflineDb();
  if (!db) return;
  const tx = db.transaction("products", "readwrite");
  await tx.store.clear();
  for (const p of products) {
    await tx.store.put(p);
  }
  await tx.done;
}

export async function getCachedProductsOffline(): Promise<CachedProduct[]> {
  const db = await getOfflineDb();
  if (!db) return [];
  return db.getAll("products");
}

export async function cacheCustomersOffline(customers: CustomerSummary[]): Promise<void> {
  const db = await getOfflineDb();
  if (!db) return;
  const tx = db.transaction("customers", "readwrite");
  await tx.store.clear();
  for (const c of customers) {
    await tx.store.put(c);
  }
  await tx.done;
}

export async function getCachedCustomersOffline(): Promise<CustomerSummary[]> {
  const db = await getOfflineDb();
  if (!db) return [];
  return db.getAll("customers");
}

export async function enqueueOfflineSale(sale: OfflineQueuedSale): Promise<void> {
  const db = await getOfflineDb();
  if (!db) return;
  await db.put("queued_sales", sale);
}

export async function getQueuedOfflineSales(): Promise<OfflineQueuedSale[]> {
  const db = await getOfflineDb();
  if (!db) return [];
  return db.getAll("queued_sales");
}

export async function removeQueuedOfflineSale(localId: string): Promise<void> {
  const db = await getOfflineDb();
  if (!db) return;
  await db.delete("queued_sales", localId);
}

export async function updateQueuedOfflineSale(sale: OfflineQueuedSale): Promise<void> {
  const db = await getOfflineDb();
  if (!db) return;
  await db.put("queued_sales", sale);
}

export async function syncQueuedOfflineSales(): Promise<{
  syncedCount: number;
  conflictCount: number;
  failedCount: number;
}> {
  const queue = await getQueuedOfflineSales();
  if (queue.length === 0) {
    return { syncedCount: 0, conflictCount: 0, failedCount: 0 };
  }

  let syncedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;

  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sales: queue.map((q) => ({
          idempotencyKey: q.idempotencyKey,
          storeId: q.payload.storeId,
          customerId: q.payload.customerId,
          customerName: q.payload.customerName,
          customerPhone: q.payload.customerPhone,
          isInterState: q.payload.isInterState,
          billDiscountPercent: q.payload.billDiscountPercent,
          billDiscountPaise: q.payload.billDiscountPaise,
          status: "completed",
          offlineCreated: true,
          deviceId: q.deviceId,
          notes: q.payload.notes,
          items: q.payload.items,
          payments: q.payload.payments,
        })),
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody?.error || `Sync failed (${res.status})`;
      for (const q of queue) {
        await updateQueuedOfflineSale({
          ...q,
          syncStatus: "failed",
          lastError: msg,
          retryCount: q.retryCount + 1,
        });
      }
      return { syncedCount: 0, conflictCount: 0, failedCount: queue.length };
    }

    const data = (await res.json()) as {
      synced: Array<{
        idempotencyKey: string;
        hasConflict: boolean;
      }>;
    };

    for (const item of data.synced) {
      const match = queue.find((q) => q.idempotencyKey === item.idempotencyKey);
      if (match) {
        await removeQueuedOfflineSale(match.localId);
        syncedCount += 1;
        if (item.hasConflict) conflictCount += 1;
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    for (const q of queue) {
      await updateQueuedOfflineSale({
        ...q,
        syncStatus: "failed",
        lastError: msg,
        retryCount: q.retryCount + 1,
      });
      failedCount += 1;
    }
  }

  return { syncedCount, conflictCount, failedCount };
}
