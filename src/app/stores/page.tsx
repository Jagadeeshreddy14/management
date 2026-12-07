"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  Plus,
  MapPin,
  Clock,
  SlidersHorizontal,
  Power,
  CheckCircle2,
  PauseCircle,
  X,
  Map as MapIcon,
  Trash2,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { hasPermission } from "@/lib/rbac";
import type { SafeUser, StoreBranch } from "@/types/domain";
import { StoresCoverageMap } from "@/components/StoresCoverageMap";
import { MapLocationPickerModal } from "@/components/MapLocationPickerModal";

export default function StoresManagementPage() {
  const { user, refreshSession } = useAppStore();
  const [stores, setStores] = useState<StoreBranch[]>([]);
  const [managers, setManagers] = useState<SafeUser[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    acceptingOrders: 0,
    inactive: 0,
  });
  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [deletingStoreId, setDeletingStoreId] = useState<string | null>(null);

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createCode, setCreateCode] = useState("");
  const [createAddress, setCreateAddress] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createHours, setCreateHours] = useState("06:30 - 22:30");
  const [createLat, setCreateLat] = useState(12.9716);
  const [createLon, setCreateLon] = useState(77.5946);
  const [createRadiusKm, setCreateRadiusKm] = useState("20");
  const [createMinOrderRupees, setCreateMinOrderRupees] = useState("199");
  const [createBaseFeeRupees, setCreateBaseFeeRupees] = useState("20");
  const [createPerKmRupees, setCreatePerKmRupees] = useState("2");
  const [createFreeAboveRupees, setCreateFreeAboveRupees] = useState("500");
  const [createDeliveryMinutes, setCreateDeliveryMinutes] = useState("30");

  // Edit modal state
  const [editingStore, setEditingStore] = useState<StoreBranch | null>(null);
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editHours, setEditHours] = useState("");
  const [editManagerId, setEditManagerId] = useState("");
  const [editLat, setEditLat] = useState(12.9716);
  const [editLon, setEditLon] = useState(77.5946);
  const [editRadiusKm, setEditRadiusKm] = useState("20");
  const [editMinOrderRupees, setEditMinOrderRupees] = useState("199");
  const [editBaseFeeRupees, setEditBaseFeeRupees] = useState("20");
  const [editPerKmRupees, setEditPerKmRupees] = useState("2");
  const [editFreeAboveRupees, setEditFreeAboveRupees] = useState("500");
  const [editDeliveryMinutes, setEditDeliveryMinutes] = useState("30");

  const [mapPickerTarget, setMapPickerTarget] = useState<"create" | "edit" | null>(null);

  const canManage = user ? hasPermission(user.role, "settings:manage") : false;

  const loadStores = async () => {
    const res = await fetch("/api/v1/stores", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setStores(data.stores ?? []);
      setManagers(data.managers ?? []);
      setSummary(data.summary);
    }
  };

  useEffect(() => {
    loadStores();
  }, []);

  const openEdit = (s: StoreBranch) => {
    setEditingStore(s);
    setEditName(s.name);
    setEditAddress(s.address);
    setEditPhone(s.phone);
    setEditHours(s.operatingHours || "06:30 - 22:30");
    setEditManagerId(s.managerId || "");
    setEditLat(s.latitude ?? 12.9716);
    setEditLon(s.longitude ?? 77.5946);
    setEditRadiusKm(String(s.deliverySettings?.radiusKm ?? 20));
    setEditMinOrderRupees(
      String(Math.round((s.deliverySettings?.minOrderAmountPaise ?? 19900) / 100))
    );
    setEditBaseFeeRupees(
      String(Math.round((s.deliverySettings?.baseDeliveryFeePaise ?? 2000) / 100))
    );
    setEditPerKmRupees(
      String(Math.round((s.deliverySettings?.perKmFeePaise ?? 200) / 100))
    );
    setEditFreeAboveRupees(
      String(Math.round((s.deliverySettings?.freeDeliveryAbovePaise ?? 50000) / 100))
    );
    setEditDeliveryMinutes(
      String(s.deliverySettings?.estimatedDeliveryMinutes ?? 30)
    );
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage("");
    setErrorMsg("");
    const res = await fetch("/api/v1/stores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: createName,
        code: createCode,
        address: createAddress,
        phone: createPhone,
        operatingHours: createHours,
        latitude: Number(createLat),
        longitude: Number(createLon),
        onlineOrderingEnabled: true,
        acceptsOrders: true,
        deliverySettings: {
          radiusKm: Number(createRadiusKm) || 20,
          minOrderAmountPaise: rupeesToPaise(Number(createMinOrderRupees) || 0),
          baseDeliveryFeePaise: rupeesToPaise(Number(createBaseFeeRupees) || 0),
          perKmFeePaise: rupeesToPaise(Number(createPerKmRupees) || 0),
          freeDeliveryAbovePaise: rupeesToPaise(Number(createFreeAboveRupees) || 0),
          estimatedDeliveryMinutes: Number(createDeliveryMinutes) || 30,
        },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.details?.join(", ") || data.error || "Failed to create store");
      return;
    }
    setShowCreateModal(false);
    setCreateName("");
    setCreateCode("");
    setCreateAddress("");
    setCreatePhone("");
    setMessage(`Created store ${data.store.name} (${data.store.code}).`);
    await Promise.all([loadStores(), refreshSession()]);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;
    setMessage("");
    setErrorMsg("");

    const [profileRes, settingsRes] = await Promise.all([
      fetch(`/api/v1/stores/${editingStore.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          address: editAddress,
          phone: editPhone,
          operatingHours: editHours,
          managerId: editManagerId,
          latitude: Number(editLat),
          longitude: Number(editLon),
        }),
      }),
      fetch(`/api/v1/stores/${editingStore.id}/delivery-settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          radiusKm: Number(editRadiusKm) || 20,
          minOrderAmountPaise: rupeesToPaise(Number(editMinOrderRupees) || 0),
          baseDeliveryFeePaise: rupeesToPaise(Number(editBaseFeeRupees) || 0),
          perKmFeePaise: rupeesToPaise(Number(editPerKmRupees) || 0),
          freeDeliveryAbovePaise: rupeesToPaise(Number(editFreeAboveRupees) || 0),
          estimatedDeliveryMinutes: Number(editDeliveryMinutes) || 30,
        }),
      }),
    ]);

    if (!profileRes.ok || !settingsRes.ok) {
      const errData = await (!profileRes.ok ? profileRes : settingsRes).json();
      setErrorMsg(errData.details?.join(", ") || errData.error || "Failed to update store");
      return;
    }

    setEditingStore(null);
    setMessage(`Updated store configuration and delivery settings for ${editName}.`);
    await Promise.all([loadStores(), refreshSession()]);
  };

  const handleStatusToggle = async (
    store: StoreBranch,
    patch: { isActive?: boolean; acceptsOrders?: boolean }
  ) => {
    setMessage("");
    setErrorMsg("");
    const res = await fetch(`/api/v1/stores/${store.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Failed to update store status");
      return;
    }
    setMessage(`Updated status for ${store.name}.`);
    await Promise.all([loadStores(), refreshSession()]);
  };

  const handleDeleteStore = async (store: StoreBranch) => {
    if (
      !window.confirm(
        `Delete store "${store.name}" (${store.code})? This will remove its branch inventory and cannot be undone.`
      )
    ) {
      return;
    }
    setDeletingStoreId(store.id);
    setMessage("");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/stores/${store.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to delete store");
        return;
      }
      setMessage(`Deleted store "${store.name}" (${store.code}).`);
      await Promise.all([loadStores(), refreshSession()]);
    } finally {
      setDeletingStoreId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#202820] sm:text-2xl">
            Multi-Store Management
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            Configure branch GPS coordinates, delivery radius (20–30 km+ configurable), distance fees &amp; store availability
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              setCreateCode(`PT00${stores.length + 1}`);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#168447] px-4 py-2 text-xs font-bold text-white hover:bg-[#126b39]"
          >
            <Plus className="h-4 w-4" /> Register New Store
          </button>
        )}
      </div>

      {message && (
        <div className="rounded-[12px] border border-[#168447]/30 bg-white px-4 py-2.5 text-xs font-semibold text-[#168447]">
          {message}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-[12px] border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold text-slate-500">Registered Stores</div>
          <div className="mt-1 text-2xl font-extrabold text-[#202820]">
            {summary.total}
          </div>
        </div>
        <div className="rounded-[12px] border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold text-slate-500">Accepting Orders</div>
          <div className="mt-1 text-2xl font-extrabold text-[#168447]">
            {summary.acceptingOrders}
          </div>
        </div>
        <div className="rounded-[12px] border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold text-slate-500">Inactive / Paused</div>
          <div className="mt-1 text-2xl font-extrabold text-[#F59E0B]">
            {summary.inactive}
          </div>
        </div>
      </div>

      {/* Store Radius Coverage Map */}
      <StoresCoverageMap stores={stores} />

      {/* Store Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {stores.map((s) => (
          <div
            key={s.id}
            className="flex flex-col justify-between rounded-[12px] border border-slate-200 bg-white p-4"
          >
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Building2 className="h-4 w-4 text-[#168447]" />
                    <span className="text-sm font-extrabold text-[#202820]">
                      {s.name}
                    </span>
                    <span className="rounded bg-[#F4F7F4] px-2 py-0.5 font-mono text-[11px] font-bold text-[#202820]">
                      {s.code}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                    <MapPin className="h-3.5 w-3.5 text-[#168447]" />
                    <span>{s.address}</span>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      !s.isActive
                        ? "bg-slate-200 text-slate-700"
                        : s.acceptsOrders
                        ? "bg-[#168447] text-white"
                        : "bg-[#F59E0B]/25 text-[#202820]"
                    }`}
                  >
                    {!s.isActive
                      ? "Inactive"
                      : s.acceptsOrders
                      ? "Open · Accepting Orders"
                      : "Open · Orders Paused"}
                  </span>
                  <span className="text-[11px] font-bold text-[#168447]">
                    Radius: {s.deliverySettings?.radiusKm ?? 20} km ·{" "}
                    Est. {s.deliverySettings?.estimatedDeliveryMinutes ?? 30} min
                  </span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 rounded-[10px] bg-[#F4F7F4] p-3 text-xs">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Distance Fee Formula
                  </div>
                  <div className="font-bold text-[#202820]">
                    {formatINR(s.deliverySettings?.baseDeliveryFeePaise ?? 2000)} +{" "}
                    {formatINR(s.deliverySettings?.perKmFeePaise ?? 200)}/km
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Min Order / Free Above
                  </div>
                  <div className="font-bold text-[#202820]">
                    {formatINR(s.deliverySettings?.minOrderAmountPaise ?? 19900)} /{" "}
                    {formatINR(s.deliverySettings?.freeDeliveryAbovePaise ?? 50000)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Hours &amp; Manager
                  </div>
                  <div className="flex items-center gap-1 font-medium text-slate-700">
                    <Clock className="h-3 w-3" /> {s.operatingHours || "06:30 - 22:30"} ·{" "}
                    {s.managerName || "Unassigned"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Verified GPS
                  </div>
                  <div className="font-mono text-[11px] text-slate-700">
                    {s.latitude?.toFixed(4)}, {s.longitude?.toFixed(4)}
                  </div>
                </div>
              </div>
            </div>

            {canManage && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusToggle(s, { acceptsOrders: !s.acceptsOrders })
                    }
                    disabled={!s.isActive}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-slate-200 px-2.5 py-1.5 font-semibold text-[#202820] hover:bg-[#F4F7F4] disabled:opacity-40"
                  >
                    {s.acceptsOrders ? (
                      <>
                        <PauseCircle className="h-3.5 w-3.5 text-[#F59E0B]" /> Pause Orders
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#168447]" /> Accept Orders
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStatusToggle(s, { isActive: !s.isActive })}
                    className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 font-semibold ${
                      s.isActive
                        ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                        : "border-[#168447] text-[#168447] hover:bg-[#168447]/10"
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    {s.isActive ? "Deactivate" : "Activate"}
                  </button>

                  {!s.isPrimary && (
                    <button
                      type="button"
                      disabled={deletingStoreId === s.id}
                      onClick={() => handleDeleteStore(s)}
                      className="inline-flex items-center gap-1 rounded-[8px] border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {deletingStoreId === s.id ? "Deleting…" : "Delete"}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => openEdit(s)}
                  className="inline-flex items-center gap-1 rounded-[8px] bg-[#168447] px-3 py-1.5 font-bold text-white hover:bg-[#126b39]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" /> Configure Radius &amp; Store
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Create Store Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/50 p-3">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-[14px] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-[#202820]">
                Register New Pavan Traders Store
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateStore} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">Store Name</label>
                  <input
                    required
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Pavan Traders - HSR Layout"
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Store Code</label>
                  <input
                    required
                    value={createCode}
                    onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
                    placeholder="PT003"
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2 font-mono uppercase"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold">Store Address</label>
                  <input
                    required
                    value={createAddress}
                    onChange={(e) => setCreateAddress(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Phone</label>
                  <input
                    required
                    value={createPhone}
                    onChange={(e) => setCreatePhone(e.target.value)}
                    placeholder="9845000111"
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Operating Hours</label>
                  <input
                    value={createHours}
                    onChange={(e) => setCreateHours(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="rounded-[10px] bg-[#F4F7F4] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-bold text-[#202820]">Store GPS Coordinates</span>
                  <button
                    type="button"
                    onClick={() => setMapPickerTarget("create")}
                    className="inline-flex items-center gap-1 font-bold text-[#168447] hover:underline"
                  >
                    <MapIcon className="h-3.5 w-3.5" /> Pick on Map
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.00001"
                    value={createLat}
                    onChange={(e) => setCreateLat(Number(e.target.value))}
                    className="rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                  <input
                    type="number"
                    step="0.00001"
                    value={createLon}
                    onChange={(e) => setCreateLon(Number(e.target.value))}
                    className="rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                <div>
                  <label className="mb-1 block font-semibold">Radius (km)</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={createRadiusKm}
                    onChange={(e) => setCreateRadiusKm(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Min Order ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={createMinOrderRupees}
                    onChange={(e) => setCreateMinOrderRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Base Fee ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={createBaseFeeRupees}
                    onChange={(e) => setCreateBaseFeeRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Per-km ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={createPerKmRupees}
                    onChange={(e) => setCreatePerKmRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Free ≥ ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={createFreeAboveRupees}
                    onChange={(e) => setCreateFreeAboveRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Delivery (min)</label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={createDeliveryMinutes}
                    onChange={(e) => setCreateDeliveryMinutes(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-[10px] border border-slate-200 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[10px] bg-[#168447] px-5 py-2 font-bold text-white"
                >
                  Create Store
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Store & Delivery Settings Modal */}
      {editingStore && (
        <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/50 p-3">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-[14px] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-[#202820]">
                Configure {editingStore.name} ({editingStore.code})
              </h2>
              <button
                type="button"
                onClick={() => setEditingStore(null)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">Store Name</label>
                  <input
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Phone</label>
                  <input
                    required
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold">Address</label>
                  <input
                    required
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Operating Hours</label>
                  <input
                    value={editHours}
                    onChange={(e) => setEditHours(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Store Manager</label>
                  <select
                    value={editManagerId}
                    onChange={(e) => setEditManagerId(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2 font-semibold"
                  >
                    <option value="">Unassigned</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-[10px] bg-[#F4F7F4] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-bold text-[#202820]">Verified GPS Location</span>
                  <button
                    type="button"
                    onClick={() => setMapPickerTarget("edit")}
                    className="inline-flex items-center gap-1 font-bold text-[#168447] hover:underline"
                  >
                    <MapIcon className="h-3.5 w-3.5" /> Pick on Map
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.00001"
                    value={editLat}
                    onChange={(e) => setEditLat(Number(e.target.value))}
                    className="rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                  <input
                    type="number"
                    step="0.00001"
                    value={editLon}
                    onChange={(e) => setEditLon(Number(e.target.value))}
                    className="rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                <div>
                  <label className="mb-1 block font-semibold">Radius (km)</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={editRadiusKm}
                    onChange={(e) => setEditRadiusKm(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Min Order ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={editMinOrderRupees}
                    onChange={(e) => setEditMinOrderRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Base Fee ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={editBaseFeeRupees}
                    onChange={(e) => setEditBaseFeeRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Per-km ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={editPerKmRupees}
                    onChange={(e) => setEditPerKmRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Free ≥ ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={editFreeAboveRupees}
                    onChange={(e) => setEditFreeAboveRupees(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Delivery (min)</label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={editDeliveryMinutes}
                    onChange={(e) => setEditDeliveryMinutes(e.target.value)}
                    className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStore(null)}
                  className="rounded-[10px] border border-slate-200 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[10px] bg-[#168447] px-5 py-2 font-bold text-white"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mapPickerTarget && (
        <MapLocationPickerModal
          initialLat={mapPickerTarget === "create" ? createLat : editLat}
          initialLon={mapPickerTarget === "create" ? createLon : editLon}
          initialAddress={mapPickerTarget === "create" ? createAddress : editAddress}
          branchName="Pavan Traders Store Location"
          showDeliveryCoverage={false}
          onConfirm={(sel) => {
            if (mapPickerTarget === "create") {
              setCreateLat(sel.latitude);
              setCreateLon(sel.longitude);
              if (sel.address) setCreateAddress(sel.address);
            } else {
              setEditLat(sel.latitude);
              setEditLon(sel.longitude);
              if (sel.address) setEditAddress(sel.address);
            }
            setMapPickerTarget(null);
          }}
          onClose={() => setMapPickerTarget(null)}
        />
      )}
    </div>
  );
}
