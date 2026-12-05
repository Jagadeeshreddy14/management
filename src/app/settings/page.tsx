"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  Save,
  Plus,
  RefreshCw,
  AlertTriangle,
  Download,
  Tag,
  MapPin,
  Trash2,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { hasPermission } from "@/lib/rbac";
import { formatINR, rupeesToPaise } from "@/lib/money";
import {
  getQueuedOfflineSales,
  removeQueuedOfflineSale,
} from "@/lib/offline/db";
import type {
  Business,
  Category,
  InvoicePaperSize,
  OfflineQueuedSale,
  SaleRecord,
  StoreBranch,
  TaxPricingMode,
} from "@/types/domain";

export default function SettingsPage() {
  const { user, refreshSession, runAutoSync } = useAppStore();
  const [business, setBusiness] = useState<Business | null>(null);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [queuedOffline, setQueuedOffline] = useState<OfflineQueuedSale[]>([]);
  const [conflictSales, setConflictSales] = useState<SaleRecord[]>([]);

  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchCode, setNewBranchCode] = useState("");
  const [newBranchAddr, setNewBranchAddr] = useState("");
  const [newBranchPhone, setNewBranchPhone] = useState("");
  const [newCatName, setNewCatName] = useState("");
  const [zipStoreId, setZipStoreId] = useState("");
  const [zipCodeInput, setZipCodeInput] = useState("");
  const [zipAreaInput, setZipAreaInput] = useState("");
  const [zipChargeInput, setZipChargeInput] = useState("25");
  const [message, setMessage] = useState("");

  const canManage = user ? hasPermission(user.role, "settings:manage") : false;

  const loadSettings = async () => {
    const [setRes, salesRes, queued] = await Promise.all([
      fetch("/api/settings", { cache: "no-store" }),
      fetch("/api/sales?allStores=true", { cache: "no-store" }),
      getQueuedOfflineSales(),
    ]);

    if (setRes.ok) {
      const data = await setRes.json();
      setBusiness(data.business);
      const list: StoreBranch[] = data.branches ?? [];
      setBranches(list);
      if (!zipStoreId && list[0]) setZipStoreId(list[0].id);
      setCategories(data.categories ?? []);
    }
    if (salesRes.ok) {
      const sData = await salesRes.json();
      const all: SaleRecord[] = sData.sales ?? [];
      setConflictSales(
        all.filter((s) => s.syncConflict?.hasConflict && !s.syncConflict.resolved)
      );
    }
    setQueuedOffline(queued);
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business) return;
    setMessage("");
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: business.name,
        legalName: business.legalName || "",
        gstin: business.gstin || "",
        address: business.address,
        city: business.city,
        state: business.state,
        pincode: business.pincode,
        phone: business.phone,
        email: business.email || "",
        taxPricingMode: business.taxPricingMode,
        invoicePrefix: business.invoicePrefix,
        defaultPaperSize: business.defaultPaperSize,
        receiptFooter: business.receiptFooter,
        upiId: business.upiId || "",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.details?.join(", ") || data.error || "Failed to save settings");
      return;
    }
    setMessage("Saved business & GST settings.");
    await refreshSession();
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/branches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newBranchName,
        code: newBranchCode,
        address: newBranchAddr,
        phone: newBranchPhone,
        onlineOrderingEnabled: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Failed to add branch");
      return;
    }
    setNewBranchName("");
    setNewBranchCode("");
    setNewBranchAddr("");
    setNewBranchPhone("");
    setMessage(`Added branch "${data.branch.name}".`);
    await Promise.all([loadSettings(), refreshSession()]);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categoryName: newCatName }),
    });
    if (res.ok) {
      setNewCatName("");
      await loadSettings();
    }
  };

  const selectedZipBranch =
    branches.find((b) => b.id === zipStoreId) ?? branches[0] ?? null;

  const handleZipcodeMutation = async (payload: {
    action: "add" | "remove" | "toggle_active" | "set_restriction";
    code?: string;
    areaName?: string;
    deliveryChargePaise?: number;
    restrictDeliveryToZipcodes?: boolean;
  }) => {
    if (!selectedZipBranch) return;
    setMessage("");
    const res = await fetch("/api/branches/zipcodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeId: selectedZipBranch.id,
        ...payload,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Failed to update delivery zipcodes");
      return;
    }
    setMessage(`Updated delivery zipcodes for ${selectedZipBranch.name}.`);
    await Promise.all([loadSettings(), refreshSession()]);
  };

  const handleResolveConflict = async (saleId: string) => {
    const res = await fetch("/api/sync", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ saleId }),
    });
    if (res.ok) {
      setMessage("Marked stock conflict resolved.");
      await loadSettings();
    }
  };

  const handleExportBackup = async () => {
    const [prodRes, salesRes] = await Promise.all([
      fetch("/api/products"),
      fetch("/api/sales?allStores=true"),
    ]);
    const payload = {
      exportedAt: new Date().toISOString(),
      business,
      branches,
      categories,
      products: prodRes.ok ? (await prodRes.json()).products : [],
      sales: salesRes.ok ? (await salesRes.json()).sales : [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kiranapro-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Shop Settings, Branches &amp; Sync Center
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            Configure GSTIN, thermal invoice defaults, branches, offline queue &amp; backups
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportBackup}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Download className="h-3.5 w-3.5" /> Export JSON Backup
        </button>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {/* Offline Queue & Conflicts */}
      {(queuedOffline.length > 0 || conflictSales.length > 0) && (
        <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4" />
              Offline Sync Queue ({queuedOffline.length}) &amp; Conflicts (
              {conflictSales.length})
            </div>
            {queuedOffline.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await runAutoSync();
                  await loadSettings();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Force Sync Now
              </button>
            )}
          </div>

          {queuedOffline.map((q) => (
            <div
              key={q.localId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 text-xs"
            >
              <div>
                <div className="font-bold text-slate-900">
                  Queued Bill ({q.payload.items.length} items) ·{" "}
                  {formatINR(q.estimatedTotalPaise)}
                </div>
                <div className="text-slate-500">
                  Created {new Date(q.createdAt).toLocaleString("en-IN")} · Status:{" "}
                  {q.syncStatus}
                  {q.lastError ? ` (${q.lastError})` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await removeQueuedOfflineSale(q.localId);
                  await loadSettings();
                }}
                className="rounded-lg border border-rose-200 px-2.5 py-1 text-rose-700"
              >
                Discard
              </button>
            </div>
          ))}

          {conflictSales.map((cs) => (
            <div
              key={cs.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-white p-3 text-xs"
            >
              <div>
                <div className="font-bold text-rose-800">
                  Conflict on {cs.invoiceNumber}
                </div>
                <div className="text-slate-600">{cs.syncConflict?.reason}</div>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => handleResolveConflict(cs.id)}
                  className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white"
                >
                  Mark Reviewed &amp; Resolved
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Business & GST Form */}
        {business && (
          <form
            onSubmit={handleSaveBusiness}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs lg:col-span-7"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Shop Profile, GST &amp; Invoice Settings
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Shop Name
                </label>
                <input
                  disabled={!canManage}
                  value={business.name}
                  onChange={(e) =>
                    setBusiness({ ...business, name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  GSTIN (15-char)
                </label>
                <input
                  disabled={!canManage}
                  value={business.gstin || ""}
                  onChange={(e) =>
                    setBusiness({ ...business, gstin: e.target.value.toUpperCase() })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">
                  Business Address
                </label>
                <input
                  disabled={!canManage}
                  value={business.address}
                  onChange={(e) =>
                    setBusiness({ ...business, address: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">City</label>
                <input
                  disabled={!canManage}
                  value={business.city}
                  onChange={(e) =>
                    setBusiness({ ...business, city: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  State
                </label>
                <input
                  disabled={!canManage}
                  value={business.state}
                  onChange={(e) =>
                    setBusiness({ ...business, state: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Pincode
                </label>
                <input
                  disabled={!canManage}
                  value={business.pincode}
                  onChange={(e) =>
                    setBusiness({ ...business, pincode: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Phone
                </label>
                <input
                  disabled={!canManage}
                  value={business.phone}
                  onChange={(e) =>
                    setBusiness({ ...business, phone: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Tax Pricing Mode
                </label>
                <select
                  disabled={!canManage}
                  value={business.taxPricingMode}
                  onChange={(e) =>
                    setBusiness({
                      ...business,
                      taxPricingMode: e.target.value as TaxPricingMode,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                >
                  <option value="inclusive">Tax Inclusive (MRP includes GST)</option>
                  <option value="exclusive">Tax Exclusive (GST added on top)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Default Receipt Size
                </label>
                <select
                  disabled={!canManage}
                  value={business.defaultPaperSize}
                  onChange={(e) =>
                    setBusiness({
                      ...business,
                      defaultPaperSize: e.target.value as InvoicePaperSize,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                >
                  <option value="58mm">58mm Thermal</option>
                  <option value="80mm">80mm Thermal</option>
                  <option value="a4">A4 Tax Invoice</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Invoice Prefix
                </label>
                <input
                  disabled={!canManage}
                  value={business.invoicePrefix}
                  onChange={(e) =>
                    setBusiness({ ...business, invoicePrefix: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Shop UPI ID (printed on receipts)
                </label>
                <input
                  disabled={!canManage}
                  value={business.upiId || ""}
                  onChange={(e) =>
                    setBusiness({ ...business, upiId: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">
                  Receipt Footer Note
                </label>
                <input
                  disabled={!canManage}
                  value={business.receiptFooter}
                  onChange={(e) =>
                    setBusiness({ ...business, receiptFooter: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            {canManage && (
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 font-bold text-white hover:bg-teal-800"
              >
                <Save className="h-4 w-4" /> Save Settings
              </button>
            )}
          </form>
        )}

        {/* Branches & Categories */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
            <div className="mb-3 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">
                Store Branches ({branches.length})
              </h2>
            </div>

            <div className="space-y-2">
              {branches.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                >
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>{b.name}</span>
                    <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] ring-1 ring-slate-200">
                      {b.code}
                    </span>
                  </div>
                  <div className="mt-0.5 text-slate-500">
                    {b.address} · {b.phone}
                  </div>
                </div>
              ))}
            </div>

            {canManage && (
              <form
                onSubmit={handleAddBranch}
                className="mt-4 space-y-2 border-t border-slate-100 pt-3"
              >
                <div className="font-bold text-slate-800">Add New Branch</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="Branch Name"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    placeholder="Code (e.g. HSR-03)"
                    value={newBranchCode}
                    onChange={(e) => setNewBranchCode(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase"
                  />
                </div>
                <input
                  required
                  placeholder="Branch Address"
                  value={newBranchAddr}
                  onChange={(e) => setNewBranchAddr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
                <input
                  required
                  placeholder="Phone"
                  value={newBranchPhone}
                  onChange={(e) => setNewBranchPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" /> Create Branch
                </button>
              </form>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-teal-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  Available Delivery Zipcodes
                </h2>
              </div>
              {branches.length > 0 && (
                <select
                  value={selectedZipBranch?.id || ""}
                  onChange={(e) => setZipStoreId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {selectedZipBranch && (
              <div className="space-y-3">
                <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700">
                  <span>Only deliver to available zipcodes listed below</span>
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={selectedZipBranch.restrictDeliveryToZipcodes ?? true}
                    onChange={(e) =>
                      handleZipcodeMutation({
                        action: "set_restriction",
                        restrictDeliveryToZipcodes: e.target.checked,
                      })
                    }
                  />
                </label>

                <div className="space-y-1.5">
                  {(selectedZipBranch.serviceableZipcodes ?? []).length === 0 ? (
                    <p className="text-slate-400">
                      No delivery zipcodes configured for this branch yet.
                    </p>
                  ) : (
                    (selectedZipBranch.serviceableZipcodes ?? []).map((z) => (
                      <div
                        key={z.code}
                        className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2"
                      >
                        <div>
                          <span className="font-mono font-bold text-slate-900">
                            {z.code}
                          </span>{" "}
                          <span className="text-slate-600">· {z.areaName}</span>
                          <div className="text-[11px] text-slate-500">
                            Charge: {formatINR(z.deliveryChargePaise ?? 2500)} (Free ≥ ₹500)
                          </div>
                        </div>
                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleZipcodeMutation({
                                  action: "toggle_active",
                                  code: z.code,
                                })
                              }
                              className={`rounded-lg px-2 py-1 text-[10px] font-bold uppercase ${
                                z.isActive
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-slate-200 text-slate-600"
                              }`}
                            >
                              {z.isActive ? "Active" : "Paused"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleZipcodeMutation({
                                  action: "remove",
                                  code: z.code,
                                })
                              }
                              className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                              title="Remove zipcode"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {canManage && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await handleZipcodeMutation({
                        action: "add",
                        code: zipCodeInput,
                        areaName: zipAreaInput,
                        deliveryChargePaise: rupeesToPaise(Number(zipChargeInput) || 0),
                      });
                      setZipCodeInput("");
                      setZipAreaInput("");
                    }}
                    className="grid grid-cols-12 gap-2 border-t border-slate-100 pt-3"
                  >
                    <input
                      required
                      maxLength={6}
                      placeholder="6-digit PIN code"
                      value={zipCodeInput}
                      onChange={(e) => setZipCodeInput(e.target.value)}
                      className="col-span-4 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                    <input
                      required
                      placeholder="Area Name"
                      value={zipAreaInput}
                      onChange={(e) => setZipAreaInput(e.target.value)}
                      className="col-span-5 rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="₹ Fee"
                      value={zipChargeInput}
                      onChange={(e) => setZipChargeInput(e.target.value)}
                      className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5"
                    />
                    <button
                      type="submit"
                      className="col-span-12 rounded-xl bg-teal-700 py-2 font-bold text-white hover:bg-teal-800"
                    >
                      + Add Available Delivery Zipcode
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
            <div className="mb-2 flex items-center gap-2">
              <Tag className="h-4 w-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">Product Categories</h2>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <span
                  key={c.id}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700"
                >
                  {c.name}
                </span>
              ))}
            </div>
            <form onSubmit={handleAddCategory} className="mt-3 flex gap-2">
              <input
                placeholder="New category name"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white"
              >
                Add
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
