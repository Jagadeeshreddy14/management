"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { v4 as uuidv4 } from "uuid";
import {
  ScanBarcode,
  Camera,
  CameraOff,
  Search,
  Plus,
  Minus,
  Trash2,
  Receipt,
  Mail,
  Banknote,
  Smartphone,
  CreditCard,
  ArrowLeft,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Volume2,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { calculateBillTotals, calculateLineAmounts, formatINR } from "@/lib/money";
import { getProductImageUrl } from "@/lib/product-images";
import { UpiQrSvg } from "@/components/UpiQrSvg";
import { ReceiptPreviewModal } from "@/components/ReceiptPreviewModal";
import type {
  CustomerSummary,
  PaymentMethod,
  Product,
  SaleRecord,
} from "@/types/domain";

type ProductWithStock = Product & { stockQuantity: number };

interface ScannedLine {
  key: string;
  product: ProductWithStock;
  variantId?: string;
  variantLabel?: string;
  unitPricePaise: number;
  mrpPaise: number;
  sku: string;
  barcode: string;
  quantity: number;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

function playScanBeep(freq = 920) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close().catch(() => {});
    }, 90);
  } catch {
    // Ignore audio context blocks
  }
}

export default function ExpressScanInvoicePage() {
  const router = useRouter();
  const { user, business, branches, activeStoreId, setActiveStoreId, logout } = useAppStore();

  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [scanInput, setScanInput] = useState("");
  const [cart, setCart] = useState<ScannedLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [upiRef, setUpiRef] = useState("");

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNote, setCameraNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [receiptSale, setReceiptSale] = useState<SaleRecord | null>(null);
  const [recentInvoices, setRecentInvoices] = useState<SaleRecord[]>([]);

  const scanInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const addByBarcodeRef = useRef<(code: string) => boolean>(() => false);

  const activeBranch = branches.find((b) => b.id === activeStoreId) ?? branches[0];

  const loadCatalog = async () => {
    if (!activeStoreId) return;
    setLoading(true);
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
        const p = await prodRes.json();
        setProducts((p.products ?? []).filter((x: ProductWithStock) => x.isActive));
      }
      if (custRes.ok) {
        const c = await custRes.json();
        setCustomers(c.customers ?? []);
      }
      if (salesRes.ok) {
        const s = await salesRes.json();
        setRecentInvoices((s.sales ?? []).slice(0, 5));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId]);

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const addProductLine = (
    product: ProductWithStock,
    variantId?: string
  ) => {
    const variant = variantId
      ? product.variants.find((v) => v.id === variantId)
      : undefined;
    const key = variant ? `${product.id}::${variant.id}` : product.id;

    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          key,
          product,
          variantId: variant?.id,
          variantLabel: variant?.label,
          unitPricePaise: variant?.sellingPricePaise ?? product.sellingPricePaise,
          mrpPaise: variant?.mrpPaise ?? product.mrpPaise,
          sku: variant?.sku ?? product.sku,
          barcode: variant?.barcode ?? product.barcode,
          quantity: 1,
        },
      ];
    });
    playScanBeep();
    setErrorMsg("");
    setStatusMsg(`Scanned: ${product.name}${variant ? ` (${variant.label})` : ""}`);
  };

  const findAndAddBarcode = (rawCode: string): boolean => {
    const clean = rawCode.trim().toLowerCase();
    if (!clean) return false;

    for (const p of products) {
      if (p.barcode.toLowerCase() === clean || p.sku.toLowerCase() === clean) {
        addProductLine(p);
        return true;
      }
      const matchedVariant = p.variants.find(
        (v) => v.barcode.toLowerCase() === clean || v.sku.toLowerCase() === clean
      );
      if (matchedVariant) {
        addProductLine(p, matchedVariant.id);
        return true;
      }
    }

    const fuzzy = products.find((p) => p.name.toLowerCase().includes(clean));
    if (fuzzy) {
      addProductLine(fuzzy);
      return true;
    }

    setErrorMsg(`No item found for barcode / SKU "${rawCode.trim()}"`);
    return false;
  };

  addByBarcodeRef.current = findAndAddBarcode;

  const startCamera = async () => {
    setErrorMsg("");
    setCameraNote("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraNote("Camera access unavailable on this browser. Use a USB scanner or search box.");
      return;
    }

    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      if (!DetectorCtor) {
        setCameraNote(
          "Camera preview active, but live BarcodeDetector is unsupported in this browser (Chrome/Edge Android & desktop supported). Use USB barcode scanner or quick-tap below."
        );
        return;
      }

      const detector = new DetectorCtor({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"],
      });

      setCameraNote("Point camera at any EAN/UPC/QR barcode to add item automatically.");
      scanTimerRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        try {
          const codes = await detector.detect(video);
          const raw = codes?.[0]?.rawValue?.trim();
          if (!raw) return;
          const now = Date.now();
          if (
            lastScannedRef.current.code === raw &&
            now - lastScannedRef.current.at < 1400
          ) {
            return;
          }
          lastScannedRef.current = { code: raw, at: now };
          addByBarcodeRef.current(raw);
        } catch {
          // Ignore single frame detection failures
        }
      }, 200);
    } catch {
      setCameraNote("Camera permission denied. Allow camera access or use USB scanner.");
      stopCamera();
    }
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    if (findAndAddBarcode(scanInput)) {
      setScanInput("");
    }
    scanInputRef.current?.focus();
  };

  const computedLines = useMemo(() => {
    const mode = business?.taxPricingMode || "inclusive";
    return cart.map((line) => ({
      ...line,
      calc: calculateLineAmounts({
        unitPricePaise: line.unitPricePaise,
        quantity: line.quantity,
        itemDiscountPercent: 0,
        gstRatePercent: line.product.gstRatePercent,
        taxPricingMode: mode,
        isInterState: false,
      }),
    }));
  }, [cart, business?.taxPricingMode]);

  const billTotals = useMemo(
    () =>
      calculateBillTotals(
        computedLines.map((l) => ({
          ...l.calc,
          unitPricePaise: l.unitPricePaise,
          quantity: l.quantity,
        })),
        0,
        0
      ),
    [computedLines]
  );

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const upiId = business?.upiId || "pavantraders@upi";
  const counterUpiUri = useMemo(() => {
    const query = new URLSearchParams({
      pa: upiId,
      pn: (business?.name || "Pavan Traders").slice(0, 40),
      am: (billTotals.grandTotalPaise / 100).toFixed(2),
      cu: "INR",
      tn: "Counter Scan Invoice",
    });
    return `upi://pay?${query.toString()}`;
  }, [upiId, business?.name, billTotals.grandTotalPaise]);

  const filteredCatalog = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [products, scanInput]);

  const handleCreateInvoice = async () => {
    if (computedLines.length === 0 || !activeStoreId) return;
    setSubmitting(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: activeStoreId,
          idempotencyKey: uuidv4(),
          customerId: selectedCustomer?.id,
          customerName: selectedCustomer?.name,
          customerPhone: selectedCustomer?.phone,
          isInterState: false,
          billDiscountPercent: 0,
          billDiscountPaise: 0,
          status: "completed",
          items: computedLines.map((l) => ({
            productId: l.product.id,
            variantId: l.variantId,
            quantity: l.quantity,
            discountPercent: 0,
          })),
          payments: [
            {
              method: paymentMethod,
              amountPaise: billTotals.grandTotalPaise,
              reference:
                paymentMethod === "upi" && upiRef.trim() ? upiRef.trim() : undefined,
              status: "success",
            },
          ],
          notes: "Created via Express Scan Portal",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not create invoice");
        return;
      }

      const createdSale: SaleRecord = data.sale;
      let emailStatusNote = "";
      const targetEmail = customerEmail.trim() || selectedCustomer?.email;
      if (targetEmail) {
        try {
          const emailRes = await fetch("/api/invoices/email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "sale",
              saleId: createdSale.id,
              toEmail: targetEmail,
            }),
          });
          const emailData = await emailRes.json();
          if (emailRes.ok && emailData.message) {
            emailStatusNote = ` · ${emailData.message}`;
          }
        } catch {
          // Non-blocking email failure
        }
      }

      playScanBeep(1240);
      setCart([]);
      setUpiRef("");
      setReceiptSale(createdSale);
      setStatusMsg(
        `Invoice ${createdSale.invoiceNumber} created (${formatINR(
          createdSale.grandTotalPaise
        )})${emailStatusNote}`
      );
      await loadCatalog();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7F4] text-[#202820]">
      {/* Standalone Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#168447] text-white">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-[#202820]">
                {business?.name || "Pavan Traders"} · Express Scan &amp; Invoice
              </h1>
              <p className="text-[11px] font-medium text-[#168447]">
                Dedicated Camera &amp; USB Barcode Invoice Portal
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {branches.length > 0 && (
              <select
                value={activeStoreId}
                onChange={(e) => setActiveStoreId(e.target.value)}
                className="rounded-[10px] border border-slate-200 bg-[#F4F7F4] px-3 py-1.5 font-semibold"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            )}

            <Link
              href="/pos"
              className="inline-flex items-center gap-1 rounded-[10px] border border-slate-200 bg-white px-3 py-1.5 font-bold text-[#202820] hover:bg-[#F4F7F4]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Full POS
            </Link>

            <button
              type="button"
              onClick={async () => {
                await logout();
                router.replace("/login");
              }}
              className="inline-flex items-center gap-1 rounded-[10px] border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-4 p-4">
        {statusMsg && (
          <div className="flex items-center justify-between rounded-[12px] border border-[#168447]/30 bg-white px-4 py-2.5 text-xs font-semibold text-[#168447]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {statusMsg}
            </span>
          </div>
        )}
        {errorMsg && (
          <div className="flex items-center gap-2 rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Camera + Barcode Scanner + Quick Catalog */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-[14px] border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#202820]/70">
                  <Volume2 className="h-4 w-4 text-[#168447]" />
                  Scan Barcode / Search Product
                </div>
                <button
                  type="button"
                  onClick={() => (cameraActive ? stopCamera() : startCamera())}
                  className={`inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-bold text-white ${
                    cameraActive
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "bg-[#168447] hover:bg-[#126b39]"
                  }`}
                >
                  {cameraActive ? (
                    <>
                      <CameraOff className="h-4 w-4" /> Stop Camera
                    </>
                  ) : (
                    <>
                      <Camera className="h-4 w-4" /> Start Camera Scan
                    </>
                  )}
                </button>
              </div>

              {cameraActive && (
                <div className="relative mb-3 overflow-hidden rounded-[12px] border-2 border-[#168447] bg-slate-900">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="h-56 w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-[#F59E0B] shadow" />
                </div>
              )}

              {cameraNote && (
                <div className="mb-3 rounded-[10px] bg-[#F4F7F4] px-3 py-2 text-[11px] font-medium text-[#202820]">
                  {cameraNote}
                </div>
              )}

              <form onSubmit={handleScanSubmit} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#168447]" />
                  <input
                    ref={scanInputRef}
                    autoFocus
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Scan EAN/UPC barcode (auto-focus) or type SKU / item name + Enter…"
                    className="w-full rounded-[10px] border border-slate-300 bg-[#F4F7F4] py-2.5 pr-3 pl-9 text-sm font-medium outline-none focus:border-[#168447] focus:bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-[10px] bg-[#168447] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#126b39]"
                >
                  Add Item
                </button>
              </form>
            </div>

            {/* Quick Tap Catalog Grid */}
            <div className="rounded-[14px] border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#202820]">
                  Quick Tap Products ({filteredCatalog.length})
                </h2>
                <span className="text-[11px] text-slate-500">
                  {activeBranch?.name || "Active Branch"}
                </span>
              </div>
              {loading ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Loading branch catalog…
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {filteredCatalog.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductLine(p)}
                      className="flex items-center gap-2.5 rounded-[12px] border border-slate-200 bg-white p-2.5 text-left transition hover:border-[#168447] hover:bg-[#F4F7F4]"
                    >
                      <img
                        src={getProductImageUrl(p)}
                        alt={p.name}
                        className="h-12 w-12 shrink-0 rounded-[8px] border border-slate-100 bg-[#F4F7F4] object-contain p-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-xs font-bold text-[#202820]">
                          {p.name}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px]">
                          <span className="font-extrabold text-[#168447]">
                            {formatINR(p.sellingPricePaise)}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {p.stockQuantity} {p.unit}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {recentInvoices.length > 0 && (
              <div className="rounded-[14px] border border-slate-200 bg-white p-4">
                <div className="mb-2 text-xs font-bold text-[#202820]">
                  Recent Invoices (Click to Print / Email)
                </div>
                <div className="flex flex-wrap gap-2">
                  {recentInvoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => setReceiptSale(inv)}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-slate-200 bg-[#F4F7F4] px-3 py-1.5 text-xs font-semibold hover:border-[#168447]"
                    >
                      <Receipt className="h-3.5 w-3.5 text-[#168447]" />
                      {inv.invoiceNumber} · {formatINR(inv.grandTotalPaise)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Live Express Invoice Builder */}
          <div className="space-y-4 rounded-[14px] border border-slate-200 bg-white p-4 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-[#168447]" />
                <h2 className="text-base font-extrabold text-[#202820]">
                  Invoice Cart ({cart.reduce((s, l) => s + l.quantity, 0)})
                </h2>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-semibold text-rose-600 hover:underline"
                >
                  Clear All
                </button>
              )}
            </div>

            {computedLines.length === 0 ? (
              <div className="rounded-[12px] bg-[#F4F7F4] py-12 text-center text-xs text-slate-500">
                Scan a product barcode or tap any item on the left to build the invoice.
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1 text-xs">
                {computedLines.map((line) => (
                  <div
                    key={line.key}
                    className="flex items-center justify-between gap-2 rounded-[10px] bg-[#F4F7F4] p-2.5"
                  >
                    <img
                      src={getProductImageUrl(line.product)}
                      alt={line.product.name}
                      className="h-10 w-10 shrink-0 rounded-[8px] bg-white object-contain p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-[#202820]">
                        {line.product.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatINR(line.unitPricePaise)} · GST {line.product.gstRatePercent}%
                      </div>
                    </div>
                    <div className="flex items-center rounded-[8px] bg-[#168447] text-white">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((l) =>
                                l.key === line.key ? { ...l, quantity: l.quantity - 1 } : l
                              )
                              .filter((l) => l.quantity > 0)
                          )
                        }
                        className="px-1.5 py-1"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[20px] text-center font-bold">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((l) =>
                              l.key === line.key ? { ...l, quantity: l.quantity + 1 } : l
                            )
                          )
                        }
                        className="px-1.5 py-1"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="w-16 text-right font-extrabold text-[#202820]">
                      {formatINR(line.calc.lineTotalPaise)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.filter((l) => l.key !== line.key))
                      }
                      className="p-1 text-rose-500 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Customer & Email Invoice */}
            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Customer (Optional)
                  </label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedCustomerId(nextId);
                      const c = customers.find((x) => x.id === nextId);
                      if (c?.email) setCustomerEmail(c.email);
                    }}
                    className="w-full rounded-[10px] border border-slate-300 bg-[#F4F7F4] px-2.5 py-2 font-semibold"
                  >
                    <option value="">Walk-in Customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Email Invoice (Auto-send)
                  </label>
                  <div className="relative">
                    <Mail className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#168447]" />
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="customer@example.com"
                      className="w-full rounded-[10px] border border-slate-300 py-2 pr-2.5 pl-8"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {(
                  [
                    { id: "cash", label: "Cash", icon: Banknote },
                    { id: "upi", label: "UPI QR", icon: Smartphone },
                    { id: "card", label: "Card", icon: CreditCard },
                  ] as const
                ).map((pm) => {
                  const Icon = pm.icon;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`flex items-center justify-center gap-1 rounded-[10px] border py-2 font-bold ${
                        paymentMethod === pm.id
                          ? "border-[#168447] bg-[#168447]/10 text-[#168447]"
                          : "border-slate-200 text-slate-600 hover:bg-[#F4F7F4]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {pm.label}
                    </button>
                  );
                })}
              </div>

              {paymentMethod === "upi" && billTotals.grandTotalPaise > 0 && (
                <div className="space-y-2 pt-1">
                  <UpiQrSvg
                    upiUri={counterUpiUri}
                    upiId={upiId}
                    amountPaise={billTotals.grandTotalPaise}
                    businessName={business?.name || "Pavan Traders"}
                  />
                  <input
                    value={upiRef}
                    onChange={(e) => setUpiRef(e.target.value.toUpperCase())}
                    placeholder="Optional UPI Transaction Ref / UTR"
                    className="w-full rounded-[10px] border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                  />
                </div>
              )}
            </div>

            {/* GST Totals & Generate Button */}
            <div className="space-y-1 rounded-[12px] bg-[#F4F7F4] p-3 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Taxable Value</span>
                <span>{formatINR(billTotals.taxableTotalPaise)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>CGST + SGST</span>
                <span>{formatINR(billTotals.totalTaxPaise)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-base font-extrabold text-[#202820]">
                <span>Grand Total</span>
                <span>{formatINR(billTotals.grandTotalPaise)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={computedLines.length === 0 || submitting}
              onClick={handleCreateInvoice}
              className="flex w-full items-center justify-center gap-2 rounded-[12px] bg-[#168447] py-3 text-sm font-bold text-white hover:bg-[#126b39] disabled:bg-slate-200 disabled:text-slate-500"
            >
              <Receipt className="h-4 w-4" />
              {submitting
                ? "Generating GST Invoice…"
                : `Create Invoice · ${formatINR(billTotals.grandTotalPaise)}`}
            </button>
          </div>
        </div>
      </main>

      {receiptSale && business && (
        <ReceiptPreviewModal
          sale={receiptSale}
          business={business}
          branch={activeBranch}
          invoiceType="sale"
          defaultEmail={customerEmail || selectedCustomer?.email || ""}
          onClose={() => setReceiptSale(null)}
        />
      )}
    </div>
  );
}
