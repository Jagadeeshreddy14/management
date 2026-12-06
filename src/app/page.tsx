"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  IndianRupee,
  TrendingUp,
  ShoppingBag,
  AlertTriangle,
  Clock,
  Package,
  CreditCard,
  Plus,
  Boxes,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { MotionReveal } from "@/components/MotionReveal";
import { formatINR } from "@/lib/money";
import type { SaleRecord, StockBatch } from "@/types/domain";

interface DashboardSummaryResponse {
  cards: {
    salesTotalPaise: number;
    grossProfitPaise: number;
    ordersCount: number;
    heldBillsCount: number;
    totalProducts: number;
    lowStockCount: number;
    expiringBatchesCount: number;
    customerOutstandingPaise: number;
    unresolvedConflictsCount: number;
  };
  paymentBreakdown: Record<string, number>;
  topProducts: Array<{ name: string; qty: number; revenuePaise: number }>;
  categorySales: Array<{ category: string; revenuePaise: number }>;
  dailySeries: Array<{ label: string; salesPaise: number }>;
  lowStockProducts: Array<{
    id: string;
    name: string;
    sku: string;
    quantity: number;
    minStock: number;
  }>;
  expiringBatches: StockBatch[];
  recentSales: SaleRecord[];
}

export default function DashboardPage() {
  const { activeStoreId, branches } = useAppStore();
  const [range, setRange] = useState<"today" | "yesterday" | "7d" | "30d">("today");
  const [branchFilter, setBranchFilter] = useState<string>("active");
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    if (!activeStoreId) return;
    setLoading(true);
    try {
      const storeParam = branchFilter === "all" ? "all" : activeStoreId;
      const res = await fetch(
        `/api/dashboard/summary?storeId=${encodeURIComponent(storeParam)}&range=${range}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId, range, branchFilter]);

  const maxDaily = Math.max(
    10000,
    ...(data?.dailySeries.map((d) => d.salesPaise) ?? [10000])
  );

  const totalPayments = Object.values(data?.paymentBreakdown ?? {}).reduce(
    (a, b) => a + b,
    0
  );

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-teal-700">
            Business overview
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Operations dashboard
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Your sales, stock health, and branch activity at a glance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 1 && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="active">Active Branch</option>
              <option value="all">All Branches</option>
            </select>
          )}

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "7 Days" },
                { id: "30d", label: "30 Days" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  range === opt.id
                    ? "bg-teal-700 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100"
            title="Refresh dashboard"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Quick Actions Bar */}
      <div className="flex flex-wrap gap-2">
        <Link
          href="/pos"
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800"
        >
          <Plus className="h-3.5 w-3.5" /> New POS Bill
        </Link>
        <Link
          href="/products"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Package className="h-3.5 w-3.5 text-teal-700" /> Add Product
        </Link>
        <Link
          href="/inventory"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Boxes className="h-3.5 w-3.5 text-teal-700" /> Adjust / Transfer Stock
        </Link>
        <Link
          href="/pos/returns"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Returns &amp; Refunds
        </Link>
      </div>

      {/* Sync Conflict Banner */}
      {(data?.cards.unresolvedConflictsCount ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span>
              <strong>{data?.cards.unresolvedConflictsCount}</strong> offline bill(s)
              created a stock sync conflict requiring review.
            </span>
          </div>
          <Link
            href="/settings"
            className="font-bold text-amber-900 underline hover:text-amber-700"
          >
            Review Conflicts →
          </Link>
        </div>
      )}

      {/* KPI Cards */}
      <MotionReveal className="kp-stagger-children grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          title="Sales Revenue"
          value={formatINR(data?.cards.salesTotalPaise ?? 0)}
          subtitle={`${data?.cards.ordersCount ?? 0} completed bills`}
          icon={<IndianRupee className="h-4.5 w-4.5 text-teal-700" />}
          tone="teal"
        />
        <KpiCard
          title="Gross Profit"
          value={formatINR(data?.cards.grossProfitPaise ?? 0)}
          subtitle="After purchase COGS"
          icon={<TrendingUp className="h-4.5 w-4.5 text-emerald-700" />}
          tone="emerald"
        />
        <KpiCard
          title="Low / Out of Stock"
          value={String(data?.cards.lowStockCount ?? 0)}
          subtitle={`${data?.cards.expiringBatchesCount ?? 0} expiring within 14d`}
          icon={<AlertTriangle className="h-4.5 w-4.5 text-amber-600" />}
          tone="amber"
        />
        <KpiCard
          title="Customer Udhaar"
          value={formatINR(data?.cards.customerOutstandingPaise ?? 0)}
          subtitle={`${data?.cards.heldBillsCount ?? 0} held POS bills`}
          icon={<CreditCard className="h-4.5 w-4.5 text-blue-700" />}
          tone="blue"
        />
      </MotionReveal>

      {/* Charts & Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 7-day sales bar chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">7-Day Sales Trend</h2>
              <p className="text-xs text-slate-500">Daily POS revenue (INR)</p>
            </div>
            <ShoppingBag className="h-4 w-4 text-slate-400" />
          </div>

          <div className="flex h-44 items-end gap-2 sm:gap-3">
            {(data?.dailySeries ?? []).map((day, idx) => {
              const pct = Math.max(6, Math.round((day.salesPaise / maxDaily) * 100));
              return (
                <div key={idx} className="flex flex-1 flex-col items-center gap-1.5">
                  <div className="text-[10px] font-semibold text-slate-600">
                    {day.salesPaise > 0 ? `₹${Math.round(day.salesPaise / 100)}` : "₹0"}
                  </div>
                  <div className="flex h-32 w-full items-end rounded-lg bg-slate-100 p-1">
                    <div
                      className="kp-chart-bar w-full rounded-md bg-teal-600 transition-all"
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment method breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Payment Method Breakdown
          </h2>
          <div className="space-y-2.5">
            {Object.entries(data?.paymentBreakdown ?? {}).map(([method, amount]) => {
              const pct =
                totalPayments > 0 ? Math.round((amount / totalPayments) * 100) : 0;
              return (
                <div key={method} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold uppercase text-slate-700">
                      {method.replace("_", " ")}
                    </span>
                    <span className="font-medium text-slate-900">
                      {formatINR(amount)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-teal-600"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Grid: Alerts + Top Products + Recent Invoices */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Reorder &amp; Expiry Alerts
            </h2>
            <Link
              href="/inventory"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
            >
              Inventory <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-2">
            {(data?.lowStockProducts ?? []).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-xl border border-amber-200/70 bg-amber-50/50 px-3 py-2 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate font-semibold text-slate-800">{item.name}</div>
                  <div className="text-[11px] text-slate-500">Min: {item.minStock}</div>
                </div>
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800">
                  {item.quantity} left
                </span>
              </div>
            ))}
            {(data?.expiringBatches ?? []).map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded-xl border border-rose-200/70 bg-rose-50/50 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-rose-600" />
                  <div>
                    <div className="font-semibold text-slate-800">Batch {b.batchNo}</div>
                    <div className="text-[11px] text-rose-700">Exp: {b.expiryDate}</div>
                  </div>
                </div>
                <span className="font-bold text-rose-800">{b.quantity} units</span>
              </div>
            ))}
            {(data?.lowStockProducts?.length ?? 0) === 0 &&
              (data?.expiringBatches?.length ?? 0) === 0 && (
                <p className="py-6 text-center text-xs text-slate-400">
                  All stock levels and batch expiries are healthy.
                </p>
              )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Top Selling Products</h2>
          <div className="space-y-2.5">
            {(data?.topProducts ?? []).map((p, i) => (
              <div
                key={i}
                className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs last:border-0"
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate font-semibold text-slate-800">{p.name}</div>
                  <div className="text-[11px] text-slate-500">{p.qty} units sold</div>
                </div>
                <span className="font-bold text-slate-900">
                  {formatINR(p.revenuePaise)}
                </span>
              </div>
            ))}
            {(data?.topProducts?.length ?? 0) === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">
                No completed bills in this date range yet.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Recent Invoices</h2>
            <Link
              href="/pos"
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Open POS →
            </Link>
          </div>
          <div className="space-y-2">
            {(data?.recentSales ?? []).slice(0, 5).map((sale) => (
              <div
                key={sale.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-800">{sale.invoiceNumber}</div>
                  <div className="text-[11px] text-slate-500">
                    {sale.customerName || "Walk-in"} · {sale.items.length} items
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-slate-900">
                    {formatINR(sale.grandTotalPaise)}
                  </div>
                  <span
                    className={`text-[10px] font-semibold uppercase ${
                      sale.status === "completed"
                        ? "text-emerald-700"
                        : sale.status === "held"
                        ? "text-amber-700"
                        : "text-rose-700"
                    }`}
                  >
                    {sale.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
  tone,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  tone: "teal" | "emerald" | "amber" | "blue";
}) {
  const bg = {
    teal: "bg-teal-50",
    emerald: "bg-emerald-50",
    amber: "bg-amber-50",
    blue: "bg-blue-50",
  }[tone];

  return (
    <div className="kp-motion-card rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500">{title}</span>
        <span className={`rounded-lg p-1.5 ${bg}`}>{icon}</span>
      </div>
      <div className="mt-2 text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500">{subtitle}</div>
    </div>
  );
}
