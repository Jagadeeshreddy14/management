"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Barcode,
  Search,
  Plus,
  Minus,
  Trash2,
  PauseCircle,
  PlayCircle,
  CreditCard,
  Banknote,
  Smartphone,
  UserPlus,
  Receipt,
  CheckCircle2,
  WifiOff,
  Split,
  X,
} from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { useAppStore } from "@/lib/client/session-store";
import {
  calculateBillTotals,
  calculateLineAmounts,
  formatINR,
  rupeesToPaise,
} from "@/lib/money";
import {
  cacheCustomersOffline,
  cacheProductsOffline,
  enqueueOfflineSale,
  getCachedCustomersOffline,
  getCachedProductsOffline,
  getOrCreateDeviceId,
  type CachedProduct,
} from "@/lib/offline/db";
import type {
  Category,
  CustomerSummary,
  PaymentMethod,
  SaleLineItem,
  SaleRecord,
} from "@/types/domain";
import { ReceiptPreviewModal } from "@/components/ReceiptPreviewModal";
import { getProductImageUrl } from "@/lib/product-images";

interface CartLine {
  key: string;
  product: CachedProduct;
  variantId?: string;
  variantLabel?: string;
  unitPricePaise: number;
  mrpPaise: number;
  sku: string;
  barcode: string;
  quantity: number;
  discountPercent: number;
}

export default function PosBillingPage() {
  const {
    user,
    business,
    branches,
    activeStoreId,
    isOnline,
    refreshQueueCount,
  } = useAppStore();

  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [heldBills, setHeldBills] = useState<SaleRecord[]>([]);
  const [recentBills, setRecentBills] = useState<SaleRecord[]>([]);

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");
  const barcodeRef = useRef<HTMLInputElement>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [billDiscountPercent, setBillDiscountPercent] = useState(0);
  const [billDiscountRupees, setBillDiscountRupees] = useState(0);
  const [isInterState, setIsInterState] = useState(false);

  const [showHeldDrawer, setShowHeldDrawer] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showQuickCustomer, setShowQuickCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");

  // Payment modal state
  const [paymentMode, setPaymentMode] = useState<"single" | "split">("single");
  const [singleMethod, setSingleMethod] = useState<PaymentMethod>("cash");
  const [cashTenderedRupees, setCashTenderedRupees] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [splitPayments, setSplitPayments] = useState<
    Array<{ method: PaymentMethod; rupees: string; reference: string }>
  >([
    { method: "upi", rupees: "", reference: "" },
    { method: "cash", rupees: "", reference: "" },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err" | "warn"; text: string } | null>(
    null
  );
  const [receiptSale, setReceiptSale] = useState<SaleRecord | null>(null);
  const [mobileTab, setMobileTab] = useState<"catalog" | "cart">("catalog");

  const loadPosData = async () => {
    if (!activeStoreId) return;
    if (!navigator.onLine) {
      const [cachedP, cachedC] = await Promise.all([
        getCachedProductsOffline(),
        getCachedCustomersOffline(),
      ]);
      setProducts(cachedP);
      setCustomers(cachedC);
      return;
    }

    try {
      const [prodRes, custRes, salesRes] = await Promise.all([
        fetch(`/api/products?storeId=${encodeURIComponent(activeStoreId)}`, {
          cache: "no-store",
        }),
        fetch("/api/customers", { cache: "no-store" }),
        fetch(`/api/sales?storeId=${encodeURIComponent(activeStoreId)}`, {
          cache: "no-store",
        }),
      ]);

      if (prodRes.ok) {
        const pData = await prodRes.json();
        setProducts(pData.products ?? []);
        setCategories(pData.categories ?? []);
        await cacheProductsOffline(pData.products ?? []);
      }
      if (custRes.ok) {
        const cData = await custRes.json();
        setCustomers(cData.customers ?? []);
        await cacheCustomersOffline(cData.customers ?? []);
      }
      if (salesRes.ok) {
        const sData = await salesRes.json();
        const allSales: SaleRecord[] = sData.sales ?? [];
        setHeldBills(allSales.filter((s) => s.status === "held"));
        setRecentBills(allSales.filter((s) => s.status === "completed").slice(0, 6));
      }
    } catch {
      const [cachedP, cachedC] = await Promise.all([
        getCachedProductsOffline(),
        getCachedCustomersOffline(),
      ]);
      setProducts(cachedP);
      setCustomers(cachedC);
    }
  };

  useEffect(() => {
    loadPosData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId, isOnline]);

  const taxPricingMode = business?.taxPricingMode ?? "inclusive";

  const computedLines = useMemo(() => {
    return cart.map((line) => {
      const calc = calculateLineAmounts({
        unitPricePaise: line.unitPricePaise,
        quantity: line.quantity,
        itemDiscountPercent: line.discountPercent,
        gstRatePercent: line.product.gstRatePercent,
        taxPricingMode,
        isInterState,
      });
      return {
        ...line,
        calc,
      };
    });
  }, [cart, taxPricingMode, isInterState]);

  const totals = useMemo(() => {
    const pseudoLines: Pick<
      SaleLineItem,
      | "unitPricePaise"
      | "quantity"
      | "discountPaise"
      | "taxableValuePaise"
      | "cgstPaise"
      | "sgstPaise"
      | "igstPaise"
      | "lineTotalPaise"
    >[] = computedLines.map((l) => ({
      unitPricePaise: l.unitPricePaise,
      quantity: l.quantity,
      discountPaise: l.calc.discountPaise,
      taxableValuePaise: l.calc.taxableValuePaise,
      cgstPaise: l.calc.cgstPaise,
      sgstPaise: l.calc.sgstPaise,
      igstPaise: l.calc.igstPaise,
      lineTotalPaise: l.calc.lineTotalPaise,
    }));
    return calculateBillTotals(
      pseudoLines,
      billDiscountPercent,
      rupeesToPaise(billDiscountRupees)
    );
  }, [computedLines, billDiscountPercent, billDiscountRupees]);

  const addProductToCart = (product: CachedProduct, variantId?: string) => {
    if (!product.isActive) return;
    const variant = variantId
      ? product.variants.find((v) => v.id === variantId)
      : undefined;
    const key = variant ? `${product.id}::${variant.id}` : product.id;

    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) =>
          c.key === key ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [
        ...prev,
        {
          key,
          product,
          variantId: variant?.id,
          variantLabel: variant?.label,
          unitPricePaise: variant ? variant.sellingPricePaise : product.sellingPricePaise,
          mrpPaise: variant ? variant.mrpPaise : product.mrpPaise,
          sku: variant ? variant.sku : product.sku,
          barcode: variant ? variant.barcode : product.barcode,
          quantity: 1,
          discountPercent: product.discountPercent || 0,
        },
      ];
    });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return;

    for (const p of products) {
      if (p.barcode.toLowerCase() === code || p.sku.toLowerCase() === code) {
        addProductToCart(p);
        setBarcodeInput("");
        setBanner({ type: "ok", text: `Scanned ${p.name}` });
        return;
      }
      const matchedVar = p.variants.find(
        (v) => v.barcode.toLowerCase() === code || v.sku.toLowerCase() === code
      );
      if (matchedVar) {
        addProductToCart(p, matchedVar.id);
        setBarcodeInput("");
        setBanner({ type: "ok", text: `Scanned ${p.name} (${matchedVar.label})` });
        return;
      }
    }
    setBanner({ type: "err", text: `No product found for barcode/SKU "${barcodeInput}"` });
    setBarcodeInput("");
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.isActive)
      .filter((p) => (selectedCategory ? p.categoryId === selectedCategory : true))
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q)
        );
      });
  }, [products, selectedCategory, search]);

  const handleAddQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCustName, phone: newCustPhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "err", text: data.error || "Failed to add customer" });
        return;
      }
      setCustomers((prev) => [...prev, data.customer]);
      setSelectedCustomerId(data.customer.id);
      setNewCustName("");
      setNewCustPhone("");
      setShowQuickCustomer(false);
    } catch {
      setBanner({ type: "err", text: "Cannot add customer while offline" });
    }
  };

  const submitSale = async (
    targetStatus: "completed" | "held",
    paymentsPayload: Array<{
      method: PaymentMethod;
      amountPaise: number;
      reference?: string;
      status: "success" | "pending" | "failed";
    }>
  ) => {
    if (cart.length === 0 || !activeStoreId) return;
    setSubmitting(true);
    setBanner(null);

    const idempotencyKey = uuidv4();
    const customer = customers.find((c) => c.id === selectedCustomerId);

    const salePayload = {
      idempotencyKey,
      storeId: activeStoreId,
      customerId: customer?.id,
      customerName: customer?.name,
      customerPhone: customer?.phone,
      isInterState,
      billDiscountPercent: billDiscountPercent,
      billDiscountPaise: rupeesToPaise(billDiscountRupees),
      status: targetStatus,
      offlineCreated: false,
      items: cart.map((c) => ({
        productId: c.product.id,
        variantId: c.variantId,
        quantity: c.quantity,
        discountPercent: c.discountPercent,
      })),
      payments: paymentsPayload,
    };

    const queueOfflineFallback = async (reason: string) => {
      if (targetStatus !== "completed") {
        setBanner({ type: "err", text: "Holding bills requires internet connection." });
        return;
      }
      const deviceId = await getOrCreateDeviceId();
      await enqueueOfflineSale({
        localId: `off_${idempotencyKey}`,
        idempotencyKey,
        deviceId,
        payload: {
          storeId: activeStoreId,
          customerId: customer?.id,
          customerName: customer?.name,
          customerPhone: customer?.phone,
          isInterState,
          billDiscountPercent,
          billDiscountPaise: rupeesToPaise(billDiscountRupees),
          items: salePayload.items,
          payments: paymentsPayload,
        },
        estimatedTotalPaise: totals.grandTotalPaise,
        createdAt: new Date().toISOString(),
        syncStatus: "pending",
        retryCount: 0,
      });
      await refreshQueueCount();

      // Build provisional offline receipt for printing
      const offlineSale: SaleRecord = {
        id: `offline_${idempotencyKey}`,
        businessId: business?.id ?? "",
        storeId: activeStoreId,
        invoiceNumber: `OFFLINE-${idempotencyKey.slice(0, 6).toUpperCase()}`,
        idempotencyKey,
        cashierId: user?.id ?? "",
        cashierName: user?.name ?? "Cashier",
        customerId: customer?.id,
        customerName: customer?.name,
        customerPhone: customer?.phone,
        isInterState,
        taxPricingMode,
        items: computedLines.map((l, idx) => ({
          id: `off_item_${idx}`,
          productId: l.product.id,
          variantId: l.variantId,
          productName: l.variantLabel
            ? `${l.product.name} (${l.variantLabel})`
            : l.product.name,
          sku: l.sku,
          barcode: l.barcode,
          hsnCode: l.product.hsnCode,
          unit: l.product.unit,
          quantity: l.quantity,
          mrpPaise: l.mrpPaise,
          unitPricePaise: l.unitPricePaise,
          discountPercent: l.discountPercent,
          discountPaise: l.calc.discountPaise,
          gstRatePercent: l.product.gstRatePercent,
          taxableValuePaise: l.calc.taxableValuePaise,
          cgstPaise: l.calc.cgstPaise,
          sgstPaise: l.calc.sgstPaise,
          igstPaise: l.calc.igstPaise,
          lineTotalPaise: l.calc.lineTotalPaise,
          batchDeductions: [],
        })),
        subtotalPaise: totals.subtotalPaise,
        itemDiscountPaise: totals.itemDiscountPaise,
        billDiscountPercent,
        billDiscountPaise: totals.billDiscountPaise,
        taxableTotalPaise: totals.taxableTotalPaise,
        cgstTotalPaise: totals.cgstTotalPaise,
        sgstTotalPaise: totals.sgstTotalPaise,
        igstTotalPaise: totals.igstTotalPaise,
        totalTaxPaise: totals.totalTaxPaise,
        roundOffPaise: totals.roundOffPaise,
        grandTotalPaise: totals.grandTotalPaise,
        payments: paymentsPayload.map((p, idx) => ({
          ...p,
          id: `off_pay_${idx}`,
          paidAt: new Date().toISOString(),
        })),
        paidAmountPaise: paymentsPayload
          .filter((p) => p.method !== "udhaar")
          .reduce((a, p) => a + p.amountPaise, 0),
        udhaarAmountPaise: paymentsPayload
          .filter((p) => p.method === "udhaar")
          .reduce((a, p) => a + p.amountPaise, 0),
        status: "completed",
        offlineCreated: true,
        deviceId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setReceiptSale(offlineSale);
      setCart([]);
      setBillDiscountPercent(0);
      setBillDiscountRupees(0);
      setShowPaymentModal(false);
      setBanner({
        type: "warn",
        text: `Saved offline (${reason}). Will auto-sync when internet returns.`,
      });
    };

    if (!navigator.onLine) {
      await queueOfflineFallback("Browser is offline");
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(salePayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "err", text: data.error || "Failed to complete sale" });
        return;
      }

      setCart([]);
      setBillDiscountPercent(0);
      setBillDiscountRupees(0);
      setSelectedCustomerId("");
      setShowPaymentModal(false);

      if (targetStatus === "completed") {
        setReceiptSale(data.sale);
        setBanner({
          type: "ok",
          text: `Invoice ${data.sale.invoiceNumber} completed & inventory updated.`,
        });
      } else {
        setBanner({
          type: "ok",
          text: `Bill ${data.sale.invoiceNumber} placed on hold (no stock deducted).`,
        });
      }

      await loadPosData();
      barcodeRef.current?.focus();
    } catch {
      await queueOfflineFallback("Connection interrupted");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPayment = async () => {
    if (paymentMode === "single") {
      await submitSale("completed", [
        {
          method: singleMethod,
          amountPaise: totals.grandTotalPaise,
          reference: paymentRef.trim() || undefined,
          status: "success",
        },
      ]);
      return;
    }

    const mapped = splitPayments
      .filter((sp) => Number(sp.rupees) > 0)
      .map((sp) => ({
        method: sp.method,
        amountPaise: rupeesToPaise(Number(sp.rupees)),
        reference: sp.reference.trim() || undefined,
        status: "success" as const,
      }));
    const sum = mapped.reduce((a, b) => a + b.amountPaise, 0);
    if (sum < totals.grandTotalPaise) {
      setBanner({
        type: "err",
        text: `Split payments (${formatINR(sum)}) must cover bill total (${formatINR(
          totals.grandTotalPaise
        )}).`,
      });
      return;
    }
    await submitSale("completed", mapped);
  };

  const resumeHeldBill = async (held: SaleRecord) => {
    const resumedLines: CartLine[] = [];
    for (const item of held.items) {
      const prod = products.find((p) => p.id === item.productId);
      if (prod) {
        resumedLines.push({
          key: item.variantId ? `${prod.id}::${item.variantId}` : prod.id,
          product: prod,
          variantId: item.variantId,
          unitPricePaise: item.unitPricePaise,
          mrpPaise: item.mrpPaise,
          sku: item.sku,
          barcode: item.barcode,
          quantity: item.quantity,
          discountPercent: item.discountPercent,
        });
      }
    }
    setCart(resumedLines);
    if (held.customerId) setSelectedCustomerId(held.customerId);
    setBillDiscountPercent(held.billDiscountPercent);
    setShowHeldDrawer(false);
    await fetch(`/api/sales/${held.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel_held" }),
    });
    await loadPosData();
  };

  const activeBranch = branches.find((b) => b.id === activeStoreId);
  const cashChangePaise =
    singleMethod === "cash" && Number(cashTenderedRupees) > 0
      ? Math.max(0, rupeesToPaise(Number(cashTenderedRupees)) - totals.grandTotalPaise)
      : 0;

  return (
    <div className="space-y-3">
      {/* Top Bar: Barcode Scanner + Held Bills + Mobile Tab Toggle */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <form onSubmit={handleBarcodeSubmit} className="flex flex-1 gap-2">
          <div className="relative flex-1">
            <Barcode className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-teal-700" />
            <input
              ref={barcodeRef}
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan barcode or enter SKU + press Enter…"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm font-medium outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Scan
          </button>
        </form>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHeldDrawer(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <PlayCircle className="h-4 w-4 text-amber-600" />
            Held Bills ({heldBills.length})
          </button>

          {/* Mobile Catalog/Cart switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileTab("catalog")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                mobileTab === "catalog" ? "bg-teal-700 text-white" : "text-slate-600"
              }`}
            >
              Items
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("cart")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                mobileTab === "cart" ? "bg-teal-700 text-white" : "text-slate-600"
              }`}
            >
              Bill ({cart.reduce((a, c) => a + c.quantity, 0)})
            </button>
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium ${
            banner.type === "ok"
              ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
              : banner.type === "warn"
              ? "border border-amber-200 bg-amber-50 text-amber-900"
              : "border border-red-200 bg-red-50 text-red-700"
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Product Catalog (7 cols on desktop) */}
        <div
          className={`space-y-3 lg:col-span-7 ${
            mobileTab === "cart" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by product name, brand, SKU or barcode…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-teal-600"
              />
            </div>
          </div>

          {/* Category Pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory("")}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                selectedCategory === ""
                  ? "bg-teal-700 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              All Items
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  selectedCategory === cat.id
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Product Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {filteredProducts.map((p) => {
              const outOfStock = (p.stockQuantity ?? 0) <= 0;
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3 shadow-xs transition hover:border-teal-500"
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {p.sku}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          outOfStock
                            ? "bg-red-100 text-red-700"
                            : (p.stockQuantity ?? 0) <= p.minStock
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {p.stockQuantity ?? 0} {p.unit}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <img
                        src={getProductImageUrl(p)}
                        alt={p.name}
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 bg-[#F4F7F4] object-contain p-0.5"
                      />
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-xs font-bold text-slate-900">
                          {p.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          MRP {formatINR(p.mrpPaise)} · GST {p.gstRatePercent}%
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => addProductToCart(p)}
                      className="flex w-full items-center justify-between rounded-xl bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-700 hover:text-white"
                    >
                      <span>{formatINR(p.sellingPricePaise)}</span>
                      <Plus className="h-3.5 w-3.5" />
                    </button>

                    {p.variants.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {p.variants.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => addProductToCart(p, v.id)}
                            className="rounded-lg border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-teal-600 hover:bg-teal-50"
                          >
                            +{v.packSize} ({formatINR(v.sellingPricePaise)})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Recent Bills quick reprint */}
          {recentBills.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-3">
              <div className="mb-2 text-xs font-bold text-slate-700">
                Recent Completed Bills (Click to Reprint)
              </div>
              <div className="flex flex-wrap gap-2">
                {recentBills.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setReceiptSale(b)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Receipt className="h-3.5 w-3.5 text-teal-700" />
                    {b.invoiceNumber} · {formatINR(b.grandTotalPaise)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Active Billing Cart (5 cols on desktop) */}
        <div
          className={`flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-5 ${
            mobileTab === "catalog" ? "hidden lg:flex" : "flex"
          }`}
        >
          {/* Customer selector */}
          <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-3">
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="">Walk-in Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone}) · Udhaar: {formatINR(c.outstandingUdhaarPaise)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowQuickCustomer(!showQuickCustomer)}
              className="rounded-xl border border-slate-200 p-2 text-teal-700 hover:bg-teal-50"
              title="Quick add customer"
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </div>

          {showQuickCustomer && (
            <form
              onSubmit={handleAddQuickCustomer}
              className="mb-3 space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-2.5"
            >
              <div className="text-[11px] font-bold text-teal-900">Quick Add Customer</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Customer name"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  required
                  placeholder="10-digit mobile"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 py-1.5 text-xs font-semibold text-white"
              >
                Save Customer
              </button>
            </form>
          )}

          {/* Cart items */}
          <div className="max-h-[340px] flex-1 space-y-2 overflow-y-auto pr-1">
            {computedLines.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Scan a barcode or tap products on the left to start billing.
              </div>
            ) : (
              computedLines.map((line) => (
                <div
                  key={line.key}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-900">
                        {line.product.name}
                        {line.variantLabel ? ` (${line.variantLabel})` : ""}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        MRP {formatINR(line.mrpPaise)} · Rate{" "}
                        {formatINR(line.unitPricePaise)} · GST {line.product.gstRatePercent}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.filter((c) => c.key !== line.key))
                      }
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((c) =>
                                c.key === line.key
                                  ? { ...c, quantity: c.quantity - 1 }
                                  : c
                              )
                              .filter((c) => c.quantity > 0)
                          )
                        }
                        className="px-2 py-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="px-2.5 text-xs font-bold">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((c) =>
                              c.key === line.key
                                ? { ...c, quantity: c.quantity + 1 }
                                : c
                            )
                          )
                        }
                        className="px-2 py-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <label className="text-[10px] text-slate-500">Disc%</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={line.discountPercent}
                        onChange={(e) =>
                          setCart((prev) =>
                            prev.map((c) =>
                              c.key === line.key
                                ? { ...c, discountPercent: Number(e.target.value) || 0 }
                                : c
                            )
                          )
                        }
                        className="w-12 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-right text-xs"
                      />
                    </div>

                    <div className="text-right text-xs font-bold text-slate-900">
                      {formatINR(line.calc.lineTotalPaise)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Discounts & Tax Mode */}
          <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Bill Disc (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={billDiscountPercent}
                  onChange={(e) => setBillDiscountPercent(Number(e.target.value) || 0)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Flat Disc (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={billDiscountRupees}
                  onChange={(e) => setBillDiscountRupees(Number(e.target.value) || 0)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-600">
              <input
                type="checkbox"
                checked={isInterState}
                onChange={(e) => setIsInterState(e.target.checked)}
                className="rounded border-slate-300"
              />
              Inter-State Supply (charge IGST instead of CGST + SGST)
            </label>

            <div className="space-y-1 rounded-xl bg-slate-50 p-3">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatINR(totals.subtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discounts</span>
                <span className="text-emerald-700">
                  -{formatINR(totals.itemDiscountPaise + totals.billDiscountPaise)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  GST ({taxPricingMode}){" "}
                  {isInterState ? "IGST" : "CGST+SGST"}
                </span>
                <span>{formatINR(totals.totalTaxPaise)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-base font-bold text-slate-900">
                <span>Payable</span>
                <span>{formatINR(totals.grandTotalPaise)}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={() => submitSale("held", [])}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <PauseCircle className="h-4 w-4 text-amber-600" />
                Hold
              </button>
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={() => {
                  setCashTenderedRupees((totals.grandTotalPaise / 100).toFixed(2));
                  setShowPaymentModal(true);
                }}
                className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
              >
                {!isOnline && <WifiOff className="h-4 w-4" />}
                <span>Checkout · {formatINR(totals.grandTotalPaise)}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Collect Payment</h3>
                <p className="text-xs text-slate-500">
                  Total Payable:{" "}
                  <strong className="text-teal-700">
                    {formatINR(totals.grandTotalPaise)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setPaymentMode("single")}
                className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
                  paymentMode === "single"
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 text-slate-700"
                }`}
              >
                Single Method
              </button>
              <button
                type="button"
                onClick={() => setPaymentMode("split")}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold ${
                  paymentMode === "split"
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 text-slate-700"
                }`}
              >
                <Split className="h-3.5 w-3.5" /> Split Payment
              </button>
            </div>

            {paymentMode === "single" ? (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "cash", label: "Cash", icon: Banknote },
                      { id: "upi", label: "UPI / QR", icon: Smartphone },
                      { id: "card", label: "Card", icon: CreditCard },
                      { id: "bank_transfer", label: "Bank NEFT", icon: Banknote },
                      { id: "udhaar", label: "Udhaar", icon: CreditCard },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSingleMethod(m.id)}
                        className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-xs font-semibold transition ${
                          singleMethod === m.id
                            ? "border-teal-700 bg-teal-50 text-teal-800"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {singleMethod === "cash" && (
                  <div className="rounded-xl bg-slate-50 p-3">
                    <label className="block text-xs font-semibold text-slate-700">
                      Cash Received (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={cashTenderedRupees}
                      onChange={(e) => setCashTenderedRupees(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                    />
                    <div className="mt-1.5 flex justify-between text-xs">
                      <span className="text-slate-500">Change to return:</span>
                      <span className="font-bold text-emerald-700">
                        {formatINR(cashChangePaise)}
                      </span>
                    </div>
                  </div>
                )}

                {singleMethod !== "cash" && singleMethod !== "udhaar" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Transaction / UTR / Auth Reference (optional)
                    </label>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="e.g. UPI-43409988"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {splitPayments.map((sp, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <select
                      value={sp.method}
                      onChange={(e) =>
                        setSplitPayments((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, method: e.target.value as PaymentMethod }
                              : row
                          )
                        )
                      }
                      className="col-span-5 rounded-xl border border-slate-300 px-2 py-2 text-xs font-semibold"
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="card">Card</option>
                      <option value="bank_transfer">Bank</option>
                      <option value="udhaar">Udhaar</option>
                    </select>
                    <input
                      type="number"
                      placeholder="Amount ₹"
                      value={sp.rupees}
                      onChange={(e) =>
                        setSplitPayments((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, rupees: e.target.value } : row
                          )
                        )
                      }
                      className="col-span-4 rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold"
                    />
                    <input
                      type="text"
                      placeholder="Ref"
                      value={sp.reference}
                      onChange={(e) =>
                        setSplitPayments((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, reference: e.target.value } : row
                          )
                        )
                      }
                      className="col-span-3 rounded-xl border border-slate-300 px-2 py-2 text-xs"
                    />
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmPayment}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Processing…" : "Confirm Payment & Generate Invoice"}
            </button>
          </div>
        </div>
      )}

      {/* Held Bills Drawer */}
      {showHeldDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
          <div className="flex h-full w-full max-w-md flex-col bg-white p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Held Bills</h3>
              <button
                type="button"
                onClick={() => setShowHeldDrawer(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto">
              {heldBills.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-400">
                  No held bills currently.
                </p>
              ) : (
                heldBills.map((hb) => (
                  <div
                    key={hb.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{hb.invoiceNumber}</span>
                      <span className="font-bold text-teal-700">
                        {formatINR(hb.grandTotalPaise)}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-500">
                      {hb.customerName || "Walk-in"} · {hb.items.length} items ·{" "}
                      {new Date(hb.createdAt).toLocaleTimeString("en-IN")}
                    </div>
                    <button
                      type="button"
                      onClick={() => resumeHeldBill(hb)}
                      className="mt-2.5 w-full rounded-lg bg-teal-700 py-1.5 font-semibold text-white hover:bg-teal-800"
                    >
                      Resume Bill in Cart
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Printable Invoice Modal */}
      {receiptSale && business && (
        <ReceiptPreviewModal
          sale={receiptSale}
          business={business}
          branch={activeBranch}
          invoiceType="sale"
          defaultEmail={
            customers.find((c) => c.id === receiptSale.customerId)?.email || ""
          }
          onClose={() => setReceiptSale(null)}
        />
      )}
    </div>
  );
}
