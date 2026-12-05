"use client";

import { create } from "zustand";
import type { Business, SafeUser, StoreBranch } from "@/types/domain";
import { getQueuedOfflineSales, syncQueuedOfflineSales } from "@/lib/offline/db";

interface AppSessionState {
  user: SafeUser | null;
  business: Business | null;
  branches: StoreBranch[];
  activeStoreId: string;
  loading: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  lastSyncMessage: string | null;
  setActiveStoreId: (storeId: string) => void;
  setOnline: (online: boolean) => void;
  refreshSession: () => Promise<void>;
  refreshQueueCount: () => Promise<void>;
  runAutoSync: () => Promise<{ syncedCount: number; conflictCount: number; failedCount: number }>;
  logout: () => Promise<void>;
}

export const useAppStore = create<AppSessionState>((set, get) => ({
  user: null,
  business: null,
  branches: [],
  activeStoreId: "",
  loading: true,
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  pendingSyncCount: 0,
  lastSyncMessage: null,

  setActiveStoreId: (storeId) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("kirana_active_store", storeId);
    }
    set({ activeStoreId: storeId });
  },

  setOnline: (online) => set({ isOnline: online }),

  refreshSession: async () => {
    set({ loading: true });
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) {
        set({ user: null, business: null, branches: [], loading: false });
        return;
      }
      const data = await res.json();
      const branches: StoreBranch[] = data.branches ?? [];
      const savedStore =
        typeof window !== "undefined" ? localStorage.getItem("kirana_active_store") : null;
      const u = data.user;
      const canUseSaved =
        savedStore &&
        u &&
        branches.some((b) => b.id === savedStore && b.isActive) &&
        (u.role === "shop_owner" ||
          u.role === "super_admin" ||
          u.role === "customer" ||
          u.storeIds?.includes(savedStore));
      const validSaved = canUseSaved ? savedStore : null;
      const fallbackStore = data.user?.defaultStoreId || branches[0]?.id || "";
      set({
        user: data.user ?? null,
        business: data.business ?? null,
        branches,
        activeStoreId: validSaved || fallbackStore,
        loading: false,
      });
    } catch {
      set({ loading: false });
    }
  },

  refreshQueueCount: async () => {
    const queued = await getQueuedOfflineSales();
    set({ pendingSyncCount: queued.length });
  },

  runAutoSync: async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return { syncedCount: 0, conflictCount: 0, failedCount: 0 };
    }
    const res = await syncQueuedOfflineSales();
    await get().refreshQueueCount();
    if (res.syncedCount > 0) {
      set({
        lastSyncMessage:
          res.conflictCount > 0
            ? `Synced ${res.syncedCount} offline bills (${res.conflictCount} stock conflict flagged for review).`
            : `Synced ${res.syncedCount} offline bills cleanly.`,
      });
    }
    return res;
  },

  logout: async () => {
    await fetch("/api/auth/session", { method: "DELETE" });
    set({ user: null, business: null, branches: [], activeStoreId: "" });
  },
}));
