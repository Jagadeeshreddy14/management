"use client";

import { useEffect, useState } from "react";
import { RotateCcw, Search, CheckCircle2 } from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR } from "@/lib/money";
import type { PaymentMethod, ReturnRecord, SaleRecord } from "@/types/domain";

export default function PosReturnsPage() {
  const { activeStoreId } = useAppStore();
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [returns, setReturns] = useState<ReturnRecord[]>([]);
  const [query, setQuery] = useState("");
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);
  const [selectedItems, setSelectedItems] = useState<
    Record<string, { qty: number; restock: boolean }>
  >({});
  const [returnType, setReturnType] = useState<"full" | "partial" | "exchange">("partial");
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>("cash");
  const [reason, setReason] = useState("Customer returned item in sealed condition");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    if (!activeStoreId) return;
    const [salesRes, retRes] = await Promise.all([
      fetch(`/api/sales?storeId=${encodeURIComponent(activeStoreId)}`, {
        cache: "no-store",
      }),
      fetch(`/api/returns?storeId=${encodeURIComponent(activeStoreId)}`, {
        cache: "no-store",
      }),
    ]);
    if (salesRes.ok) {
      const s = await salesRes.json();
      setSales(
        (s.sales ?? []).filter(
          (row: SaleRecord) =>
            row.status === "completed" || row.status === "partial_return"
        )
      );
    }
    if (retRes.ok) {
      const r = await retRes.json();
      setReturns(r.returns ?? []);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId]);

  const selectSale = (sale: SaleRecord) => {
    setSelectedSale(sale);
    const initial: Record<string, { qty: number; restock: boolean }> = {};
    for (const item of sale.items) {
      initial[item.id] = { qty: 0, restock: true };
    }
    setSelectedItems(initial);
    setMessage("");
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSale || !activeStoreId) return;

    const itemsPayload = Object.entries(selectedItems)
      .filter(([, val]) => val.qty > 0)
      .map(([saleItemId, val]) => ({
        saleItemId,
        quantity: val.qty,
        restockAfterInspection: val.restock,
      }));

    if (itemsPayload.length === 0) {
      setMessage("Select at least one item quantity to return.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saleId: selectedSale.id,
          storeId: activeStoreId,
          returnType,
          refundMethod,
          reason,
          items: itemsPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Failed to process return");
        return;
      }
      setMessage(
        `Processed ${data.returnRecord.returnNumber} · Refunded ${formatINR(
          data.returnRecord.totalRefundPaise
        )}`
      );
      setSelectedSale(null);
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const filteredSales = sales.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.invoiceNumber.toLowerCase().includes(q) ||
      (s.customerName || "").toLowerCase().includes(q) ||
      (s.customerPhone || "").includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Returns, Exchanges &amp; Refunds
        </h1>
        <p className="text-xs text-slate-500 sm:text-sm">
          Inspect returned items, choose whether to restock inventory, and record refunds
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Invoice Lookup */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-5">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search invoice no, customer name or phone…"
              className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-xs outline-none focus:border-teal-600"
            />
          </div>

          <div className="max-h-[420px] space-y-2 overflow-y-auto">
            {filteredSales.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => selectSale(s)}
                className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                  selectedSale?.id === s.id
                    ? "border-teal-700 bg-teal-50/50"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex justify-between font-bold text-slate-900">
                  <span>{s.invoiceNumber}</span>
                  <span>{formatINR(s.grandTotalPaise)}</span>
                </div>
                <div className="mt-0.5 text-slate-500">
                  {s.customerName || "Walk-in"} · {s.items.length} items ·{" "}
                  {new Date(s.createdAt).toLocaleDateString("en-IN")}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Return Form */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-7">
          {!selectedSale ? (
            <div className="flex h-64 flex-col items-center justify-center text-center text-xs text-slate-400">
              <RotateCcw className="mb-2 h-8 w-8 text-slate-300" />
              Select an invoice on the left to initiate a return or exchange.
            </div>
          ) : (
            <form onSubmit={handleSubmitReturn} className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Return for {selectedSale.invoiceNumber}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {selectedSale.customerName || "Walk-in"}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {selectedSale.items.map((item) => {
                  const sel = selectedItems[item.id] ?? { qty: 0, restock: true };
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="min-w-[180px] flex-1">
                        <div className="font-bold text-slate-800">{item.productName}</div>
                        <div className="text-slate-500">
                          Sold: {item.quantity} {item.unit} ·{" "}
                          {formatINR(item.lineTotalPaise)}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div>
                          <label className="mr-1 text-[11px] text-slate-500">
                            Return Qty
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={item.quantity}
                            value={sel.qty}
                            onChange={(e) =>
                              setSelectedItems((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...sel,
                                  qty: Math.min(
                                    item.quantity,
                                    Math.max(0, Number(e.target.value) || 0)
                                  ),
                                },
                              }))
                            }
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-bold"
                          />
                        </div>
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={sel.restock}
                            onChange={(e) =>
                              setSelectedItems((prev) => ({
                                ...prev,
                                [item.id]: { ...sel, restock: e.target.checked },
                              }))
                            }
                          />
                          Restock after inspection
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Return Type
                  </label>
                  <select
                    value={returnType}
                    onChange={(e) =>
                      setReturnType(e.target.value as "full" | "partial" | "exchange")
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="partial">Partial Return</option>
                    <option value="full">Full Return</option>
                    <option value="exchange">Product Exchange</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Refund Method
                  </label>
                  <select
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="cash">Cash Refund</option>
                    <option value="upi">UPI Refund</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="udhaar">Adjust Customer Udhaar</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Inspection &amp; Return Reason
                </label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? "Processing…" : "Confirm Refund & Update Stock"}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Return History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Return History</h2>
        {returns.length === 0 ? (
          <p className="text-xs text-slate-400">No returns processed yet.</p>
        ) : (
          <div className="space-y-2">
            {returns.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900">{r.returnNumber}</span>{" "}
                  <span className="text-slate-500">against {r.invoiceNumber}</span>
                  <div className="text-[11px] text-slate-500">
                    {r.reason} · By {r.processedBy}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-rose-700">
                    -{formatINR(r.totalRefundPaise)}
                  </div>
                  <div className="text-[10px] uppercase text-slate-500">
                    {r.refundMethod}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
