"use client";

import { useEffect, useState } from "react";
import {
  Boxes,
  ArrowLeftRight,
  SlidersHorizontal,
  AlertTriangle,
  Clock,
  X,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR } from "@/lib/money";
import { hasPermission } from "@/lib/rbac";
import type { StockBatch, StockMovement, StoreBranch } from "@/types/domain";

interface InventoryRow {
  productId: string;
  name: string;
  sku: string;
  barcode: string;
  categoryName: string;
  unit: string;
  minStock: number;
  purchasePricePaise: number;
  sellingPricePaise: number;
  quantity: number;
  valuationPaise: number;
  isOutOfStock: boolean;
  isLowStock: boolean;
  hasExpired: boolean;
  hasNearExpiry: boolean;
  batches: StockBatch[];
}

export default function InventoryPage() {
  const { user, activeStoreId } = useAppStore();
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [summary, setSummary] = useState({
    totalProducts: 0,
    totalValuationPaise: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    nearExpiryCount: 0,
    expiredCount: 0,
  });
  const [filter, setFilter] = useState<"all" | "low" | "expiring">("all");
  const [message, setMessage] = useState("");

  // Adjustment modal
  const [adjustItem, setAdjustItem] = useState<InventoryRow | null>(null);
  const [movementType, setMovementType] = useState<
    "purchase" | "adjustment_in" | "adjustment_out" | "damaged" | "expired"
  >("adjustment_in");
  const [adjQty, setAdjQty] = useState(5);
  const [adjReason, setAdjReason] = useState("Physical stock verification");
  const [batchNo, setBatchNo] = useState("");
  const [expiryDate, setExpiryDate] = useState("");

  // Transfer modal
  const [transferItem, setTransferItem] = useState<InventoryRow | null>(null);
  const [toStoreId, setToStoreId] = useState("");
  const [transferQty, setTransferQty] = useState(1);
  const [transferReason, setTransferReason] = useState("Branch replenishment");

  const canAdjust = user ? hasPermission(user.role, "inventory:adjust") : false;
  const canTransfer = user ? hasPermission(user.role, "inventory:transfer") : false;

  const loadInventory = async () => {
    if (!activeStoreId) return;
    const res = await fetch(
      `/api/inventory?storeId=${encodeURIComponent(activeStoreId)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const data = await res.json();
      setItems(data.items ?? []);
      setMovements(data.movements ?? []);
      setBranches(data.branches ?? []);
      setSummary(data.summary);
      const otherBranch = (data.branches ?? []).find(
        (b: StoreBranch) => b.id !== activeStoreId
      );
      if (otherBranch) setToStoreId(otherBranch.id);
    }
  };

  useEffect(() => {
    loadInventory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId]);

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem || !activeStoreId) return;
    const res = await fetch("/api/inventory/adjust", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeId: activeStoreId,
        productId: adjustItem.productId,
        movementType,
        quantity: Number(adjQty),
        reason: adjReason,
        batchNo: batchNo.trim() || undefined,
        expiryDate: expiryDate || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Adjustment failed");
      return;
    }
    setAdjustItem(null);
    setMessage(`Updated stock for ${adjustItem.name}.`);
    await loadInventory();
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferItem || !activeStoreId || !toStoreId) return;
    const res = await fetch("/api/inventory/adjust", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "transfer",
        fromStoreId: activeStoreId,
        toStoreId,
        productId: transferItem.productId,
        quantity: Number(transferQty),
        reason: transferReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Transfer failed");
      return;
    }
    setTransferItem(null);
    setMessage(`Transferred ${transferQty} units of ${transferItem.name}.`);
    await loadInventory();
  };

  const filteredItems = items.filter((item) => {
    if (filter === "low") return item.isLowStock || item.isOutOfStock;
    if (filter === "expiring") return item.hasNearExpiry || item.hasExpired;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Inventory, Batches &amp; FEFO
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            Real-time branch stock, expiry tracking, adjustments &amp; inter-branch transfers
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
          {(
            [
              { id: "all", label: `All (${items.length})` },
              { id: "low", label: `Low/Out (${summary.lowStockCount + summary.outOfStockCount})` },
              { id: "expiring", label: `Expiry (${summary.nearExpiryCount + summary.expiredCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                filter === tab.id ? "bg-teal-700 text-white" : "text-slate-600"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Inventory Valuation</div>
          <div className="mt-1 text-lg font-bold text-slate-900">
            {formatINR(summary.totalValuationPaise)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Low / Out of Stock</div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-bold text-amber-700">
            <AlertTriangle className="h-4 w-4" />
            {summary.lowStockCount + summary.outOfStockCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Near Expiry (14d)</div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-bold text-rose-700">
            <Clock className="h-4 w-4" />
            {summary.nearExpiryCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Expired Batches</div>
          <div className="mt-1 text-lg font-bold text-red-700">
            {summary.expiredCount}
          </div>
        </div>
      </div>

      {/* Inventory Table / Cards */}
      <div className="space-y-2.5">
        {filteredItems.map((item) => (
          <div
            key={item.productId}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{item.name}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                    {item.sku}
                  </span>
                  {item.isLowStock && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      LOW STOCK
                    </span>
                  )}
                  {item.isOutOfStock && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      OUT OF STOCK
                    </span>
                  )}
                  {item.hasNearExpiry && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                      NEAR EXPIRY
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Min Stock: {item.minStock} {item.unit} · Stock Value:{" "}
                  {formatINR(item.valuationPaise)}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="rounded-xl bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-900">
                  {item.quantity} {item.unit}
                </div>
                {canAdjust && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustItem(item);
                      setBatchNo("");
                      setExpiryDate("");
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust
                  </button>
                )}
                {canTransfer && branches.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTransferItem(item);
                      setTransferQty(1);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" /> Transfer
                  </button>
                )}
              </div>
            </div>

            {item.batches.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                {item.batches.map((b, idx) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                  >
                    <span className="font-bold text-slate-800">
                      {idx === 0 ? "FEFO #1 · " : ""}
                      {b.batchNo}
                    </span>{" "}
                    · Qty: <strong>{b.quantity}</strong>
                    {b.expiryDate ? ` · Exp: ${b.expiryDate}` : ""}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Stock Movement Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <Boxes className="h-4 w-4 text-teal-700" />
          <h2 className="text-sm font-bold text-slate-900">
            Recent Stock Movements (Audit Trail)
          </h2>
        </div>
        <div className="space-y-1.5 text-xs">
          {movements.slice(0, 15).map((m) => (
            <div
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2"
            >
              <div>
                <span className="font-bold text-slate-800">{m.productName}</span> ·{" "}
                <span className="uppercase text-slate-500">
                  {m.movementType.replace("_", " ")}
                </span>
                <div className="text-[11px] text-slate-500">
                  {m.reason} · By {m.performedBy}
                </div>
              </div>
              <div className="text-right">
                <span
                  className={`font-bold ${
                    m.quantityDelta >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                </span>
                <div className="text-[11px] text-slate-500">
                  Bal: {m.balanceAfter}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Stock Adjustment Modal */}
      {adjustItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Adjust Stock — {adjustItem.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustItem(null)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAdjustSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Movement Type
                </label>
                <select
                  value={movementType}
                  onChange={(e) =>
                    setMovementType(e.target.value as typeof movementType)
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                >
                  <option value="purchase">Stock Received (Purchase +)</option>
                  <option value="adjustment_in">Physical Count Surplus (+)</option>
                  <option value="adjustment_out">Physical Count Shortage (-)</option>
                  <option value="damaged">Damaged Stock (-)</option>
                  <option value="expired">Expired Stock Write-off (-)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Quantity ({adjustItem.unit})
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={adjQty}
                  onChange={(e) => setAdjQty(Number(e.target.value) || 1)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                />
              </div>
              {(movementType === "purchase" || movementType === "adjustment_in") && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Batch No (optional)
                    </label>
                    <input
                      value={batchNo}
                      onChange={(e) => setBatchNo(e.target.value)}
                      placeholder="BAT-2026-01"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Expiry Date
                    </label>
                    <input
                      type="date"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Reason / Reference
                </label>
                <input
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-teal-700 py-2.5 font-bold text-white hover:bg-teal-800"
              >
                Save Stock Adjustment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Inter-Branch Transfer Modal */}
      {transferItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Transfer Stock — {transferItem.name}
              </h3>
              <button
                type="button"
                onClick={() => setTransferItem(null)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleTransferSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Destination Branch
                </label>
                <select
                  value={toStoreId}
                  onChange={(e) => setToStoreId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                >
                  {branches
                    .filter((b) => b.id !== activeStoreId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Quantity (Available: {transferItem.quantity})
                </label>
                <input
                  type="number"
                  min={1}
                  max={transferItem.quantity}
                  required
                  value={transferQty}
                  onChange={(e) => setTransferQty(Number(e.target.value) || 1)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Transfer Note
                </label>
                <input
                  required
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-teal-700 py-2.5 font-bold text-white hover:bg-teal-800"
              >
                Confirm Branch Transfer
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
