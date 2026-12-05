"use client";

import { useEffect, useState } from "react";
import {
  Plus,
  Search,
  Download,
  Upload,
  Barcode,
  Edit3,
  Trash2,
  Printer,
  X,
  FileSpreadsheet,
  Boxes,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR, rupeesToPaise } from "@/lib/money";
import {
  downloadSampleProductTemplate,
  exportProductsToExcel,
  parseExcelProducts,
} from "@/lib/excel";
import { hasPermission } from "@/lib/rbac";
import type { Category, Product, ProductUnit } from "@/types/domain";
import { BarcodeSvg } from "@/components/BarcodeSvg";
import { getProductImageUrl, PRODUCT_IMAGE_PRESETS } from "@/lib/product-images";

type ProductWithStock = Product & { stockQuantity: number };

export default function ProductsPage() {
  const { user, activeStoreId, branches } = useAppStore();
  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [message, setMessage] = useState("");

  const [editing, setEditing] = useState<ProductWithStock | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [barcodeProduct, setBarcodeProduct] = useState<ProductWithStock | null>(null);

  // Quick Add Stock modal state
  const [stockTarget, setStockTarget] = useState<ProductWithStock | null>(null);
  const [stockQty, setStockQty] = useState(20);
  const [stockType, setStockType] = useState<"purchase" | "opening" | "adjustment_in">(
    "purchase"
  );
  const [stockBatchNo, setStockBatchNo] = useState("");
  const [stockExpiry, setStockExpiry] = useState("");
  const [stockReason, setStockReason] = useState("Initial / restock branch inventory");
  const [savingStock, setSavingStock] = useState(false);

  // Bulk Add Stock modal state
  const [showBulkStock, setShowBulkStock] = useState(false);
  const [bulkQuantities, setBulkQuantities] = useState<Record<string, string>>({});
  const [bulkReason, setBulkReason] = useState("Branch opening stock");

  // Form state
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [formCatId, setFormCatId] = useState("");
  const [brand, setBrand] = useState("");
  const [purchaseRupees, setPurchaseRupees] = useState("");
  const [sellingRupees, setSellingRupees] = useState("");
  const [wholesaleRupees, setWholesaleRupees] = useState("");
  const [mrpRupees, setMrpRupees] = useState("");
  const [gstRate, setGstRate] = useState(5);
  const [hsnCode, setHsnCode] = useState("2106");
  const [unit, setUnit] = useState<ProductUnit>("packet");
  const [minStock, setMinStock] = useState(10);
  const [imageUrl, setImageUrl] = useState("");
  const [openingStock, setOpeningStock] = useState(0);
  const [trackBatches, setTrackBatches] = useState(false);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [variants, setVariants] = useState<
    Array<{
      id?: string;
      label: string;
      packSize: string;
      sku: string;
      barcode: string;
      purchaseRupees: string;
      sellingRupees: string;
      wholesaleRupees: string;
      mrpRupees: string;
    }>
  >([]);

  const canWrite = user ? hasPermission(user.role, "products:write") : false;
  const canAdjustStock = user ? hasPermission(user.role, "inventory:adjust") : false;
  const activeBranch = branches.find((b) => b.id === activeStoreId);

  const loadProducts = async () => {
    if (!activeStoreId) return;
    const res = await fetch(
      `/api/products?storeId=${encodeURIComponent(activeStoreId)}&q=${encodeURIComponent(
        search
      )}&categoryId=${encodeURIComponent(categoryId)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const data = await res.json();
      setProducts(data.products ?? []);
      setCategories(data.categories ?? []);
    }
  };

  useEffect(() => {
    loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId, search, categoryId]);

  const openCreateModal = () => {
    setEditing(null);
    setName("");
    setSku(`SKU-${Date.now().toString().slice(-5)}`);
    setBarcode(`890${Date.now().toString().slice(-10)}`);
    setFormCatId(categories[0]?.id || "");
    setBrand("");
    setPurchaseRupees("80");
    setSellingRupees("95");
    setWholesaleRupees("90");
    setMrpRupees("105");
    setGstRate(5);
    setHsnCode("2106");
    setUnit("packet");
    setMinStock(10);
    setImageUrl("");
    setOpeningStock(20);
    setTrackBatches(false);
    setDiscountPercent(0);
    setIsActive(true);
    setVariants([]);
    setShowForm(true);
  };

  const openEditModal = (p: ProductWithStock) => {
    setEditing(p);
    setName(p.name);
    setSku(p.sku);
    setBarcode(p.barcode);
    setFormCatId(p.categoryId);
    setBrand(p.brand);
    setPurchaseRupees((p.purchasePricePaise / 100).toFixed(2));
    setSellingRupees((p.sellingPricePaise / 100).toFixed(2));
    setWholesaleRupees((p.wholesalePricePaise / 100).toFixed(2));
    setMrpRupees((p.mrpPaise / 100).toFixed(2));
    setGstRate(p.gstRatePercent);
    setHsnCode(p.hsnCode);
    setUnit(p.unit);
    setMinStock(p.minStock);
    setImageUrl(p.imageUrl || "");
    setOpeningStock(0);
    setTrackBatches(p.trackBatches);
    setDiscountPercent(p.discountPercent);
    setIsActive(p.isActive);
    setVariants(
      p.variants.map((v) => ({
        id: v.id,
        label: v.label,
        packSize: v.packSize,
        sku: v.sku,
        barcode: v.barcode,
        purchaseRupees: (v.purchasePricePaise / 100).toFixed(2),
        sellingRupees: (v.sellingPricePaise / 100).toFixed(2),
        wholesaleRupees: (v.wholesalePricePaise / 100).toFixed(2),
        mrpRupees: (v.mrpPaise / 100).toFixed(2),
      }))
    );
    setShowForm(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage("");
    const payload = {
      name,
      sku,
      barcode,
      categoryId: formCatId || categories[0]?.id || "cat_staples",
      brand: brand || "Generic",
      purchasePricePaise: rupeesToPaise(Number(purchaseRupees)),
      sellingPricePaise: rupeesToPaise(Number(sellingRupees)),
      wholesalePricePaise: rupeesToPaise(Number(wholesaleRupees)),
      mrpPaise: rupeesToPaise(Number(mrpRupees)),
      gstRatePercent: Number(gstRate),
      hsnCode,
      unit,
      minStock: Number(minStock),
      imageUrl: imageUrl.trim() || undefined,
      isActive,
      trackBatches,
      discountPercent: Number(discountPercent),
      openingStock: editing ? undefined : Number(openingStock),
      storeId: activeStoreId,
      variants: variants.map((v) => ({
        id: v.id,
        label: v.label,
        packSize: v.packSize,
        sku: v.sku,
        barcode: v.barcode,
        purchasePricePaise: rupeesToPaise(Number(v.purchaseRupees)),
        sellingPricePaise: rupeesToPaise(Number(v.sellingRupees)),
        wholesalePricePaise: rupeesToPaise(Number(v.wholesaleRupees)),
        mrpPaise: rupeesToPaise(Number(v.mrpRupees)),
      })),
    };

    const url = editing ? `/api/products/${editing.id}` : "/api/products";
    const method = editing ? "PUT" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Failed to save product");
      return;
    }
    setShowForm(false);
    setMessage(`Saved "${data.product.name}" successfully.`);
    await loadProducts();
  };

  const handleDelete = async (p: ProductWithStock) => {
    if (!window.confirm(`Delete product "${p.name}"?`)) return;
    const res = await fetch(`/api/products/${p.id}`, { method: "DELETE" });
    if (res.ok) {
      setMessage(`Deleted "${p.name}".`);
      await loadProducts();
    }
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseExcelProducts(
        file,
        categories[0]?.id || "cat_staples"
      );
      if (parsed.length === 0) {
        setMessage("No valid rows found in Excel file.");
        return;
      }
      const res = await fetch("/api/products/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId: activeStoreId, items: parsed }),
      });
      const data = await res.json();
      setMessage(
        `Imported ${data.created} product(s).${
          data.errors?.length ? ` Errors: ${data.errors.join("; ")}` : ""
        }`
      );
      await loadProducts();
    } catch {
      setMessage("Failed to parse Excel file.");
    } finally {
      e.target.value = "";
    }
  };

  const handleQuickAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockTarget || !activeStoreId) return;
    setSavingStock(true);
    setMessage("");
    try {
      const res = await fetch("/api/inventory/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: activeStoreId,
          productId: stockTarget.id,
          movementType: stockType,
          quantity: Number(stockQty),
          reason: stockReason,
          batchNo: stockBatchNo.trim() || undefined,
          expiryDate: stockExpiry || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Failed to add stock");
        return;
      }
      setMessage(
        `Added +${stockQty} ${stockTarget.unit} of "${stockTarget.name}" to ${
          activeBranch?.name || "selected branch"
        }.`
      );
      setStockTarget(null);
      await loadProducts();
    } finally {
      setSavingStock(false);
    }
  };

  const openBulkStockModal = () => {
    const initial: Record<string, string> = {};
    for (const p of products) {
      initial[p.id] = p.stockQuantity <= 0 ? "20" : "";
    }
    setBulkQuantities(initial);
    setShowBulkStock(true);
  };

  const handleBulkAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStoreId) return;
    const items = Object.entries(bulkQuantities)
      .map(([productId, val]) => ({
        productId,
        quantity: Number(val) || 0,
        movementType: "opening" as const,
      }))
      .filter((i) => i.quantity > 0);

    if (items.length === 0) {
      setMessage("Enter a positive quantity for at least one product.");
      return;
    }

    setSavingStock(true);
    setMessage("");
    try {
      const res = await fetch("/api/inventory/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "bulk",
          storeId: activeStoreId,
          reason: bulkReason,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Bulk stock update failed");
        return;
      }
      setShowBulkStock(false);
      setMessage(
        `Added stock for ${data.updatedCount} product(s) in ${
          activeBranch?.name || "branch"
        }.`
      );
      await loadProducts();
    } finally {
      setSavingStock(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Product Catalog
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            SKUs, barcodes, GST/HSN rates, pack variants &amp; Excel bulk import/export
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportProductsToExcel(products)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel
          </button>

          {canWrite && (
            <>
              <button
                type="button"
                onClick={downloadSampleProductTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Template
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <Upload className="h-3.5 w-3.5" /> Import Excel
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelImport}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" /> Add Product
              </button>
            </>
          )}

          {canAdjustStock && (
            <button
              type="button"
              onClick={openBulkStockModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#168447] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#126b39]"
            >
              <Boxes className="h-4 w-4" /> Bulk Add Stock
            </button>
          )}
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, barcode, or brand…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm outline-none focus:border-teal-600"
          />
        </div>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Desktop Data Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Product / Brand</th>
                <th className="px-4 py-3">SKU / Barcode</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Purchase</th>
                <th className="px-4 py-3 text-right">Selling / MRP</th>
                <th className="px-4 py-3 text-center">GST / HSN</th>
                <th className="px-4 py-3 text-right">Branch Stock</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={getProductImageUrl(p)}
                        alt={p.name}
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 bg-[#F4F7F4] object-contain p-0.5"
                      />
                      <div>
                        <div className="font-bold text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.brand} · Unit: {p.unit}
                          {p.variants.length > 0 ? ` · ${p.variants.length} variant(s)` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px]">
                    <div className="font-semibold text-slate-800">{p.sku}</div>
                    <div className="text-slate-500">{p.barcode}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{p.categoryName}</td>
                  <td className="px-4 py-3 text-right text-slate-600">
                    {formatINR(p.purchasePricePaise)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-bold text-slate-900">
                      {formatINR(p.sellingPricePaise)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      MRP {formatINR(p.mrpPaise)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                      {p.gstRatePercent}% · {p.hsnCode}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`rounded-full px-2 py-0.5 font-bold ${
                        p.stockQuantity <= 0
                          ? "bg-red-100 text-red-700"
                          : p.stockQuantity <= p.minStock
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {p.stockQuantity} {p.unit}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      {canAdjustStock && (
                        <button
                          type="button"
                          onClick={() => {
                            setStockTarget(p);
                            setStockQty(20);
                            setStockBatchNo("");
                            setStockExpiry("");
                          }}
                          className="rounded-lg bg-[#168447]/10 px-2 py-1 text-[11px] font-bold text-[#168447] hover:bg-[#168447] hover:text-white"
                          title="Add stock to active branch"
                        >
                          + Stock
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setBarcodeProduct(p)}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                        title="Print barcode label"
                      >
                        <Barcode className="h-4 w-4" />
                      </button>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="rounded-lg p-1.5 text-teal-700 hover:bg-teal-50"
                            title="Edit product"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p)}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete product"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Responsive Cards (<768px) */}
      <div className="grid grid-cols-1 gap-2.5 md:hidden">
        {products.map((p) => (
          <div
            key={p.id}
            className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src={getProductImageUrl(p)}
                  alt={p.name}
                  className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 bg-[#F4F7F4] object-contain p-0.5"
                />
                <div>
                  <div className="text-sm font-bold text-slate-900">{p.name}</div>
                  <div className="text-xs text-slate-500">
                    {p.sku} · {p.barcode}
                  </div>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  p.stockQuantity <= p.minStock
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {p.stockQuantity} {p.unit}
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
              <div>
                <span className="font-bold text-slate-900">
                  {formatINR(p.sellingPricePaise)}
                </span>{" "}
                <span className="text-slate-400 line-through">
                  {formatINR(p.mrpPaise)}
                </span>
                <span className="ml-2 text-slate-500">GST {p.gstRatePercent}%</span>
              </div>
              <div className="flex items-center gap-1">
                {canAdjustStock && (
                  <button
                    type="button"
                    onClick={() => {
                      setStockTarget(p);
                      setStockQty(20);
                      setStockBatchNo("");
                      setStockExpiry("");
                    }}
                    className="rounded-lg bg-[#168447] px-2 py-1 text-[11px] font-bold text-white"
                  >
                    + Stock
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBarcodeProduct(p)}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600"
                >
                  <Barcode className="h-4 w-4" />
                </button>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => openEditModal(p)}
                    className="rounded-lg border border-slate-200 p-1.5 text-teal-700"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Product Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                {editing ? `Edit: ${editing.name}` : "Add New Product"}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">
                    Product Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">SKU</label>
                  <input
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Barcode (EAN/UPC)
                  </label>
                  <input
                    required
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Category
                  </label>
                  <select
                    value={formCatId}
                    onChange={(e) => setFormCatId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Brand</label>
                  <input
                    required
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Purchase (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={purchaseRupees}
                    onChange={(e) => setPurchaseRupees(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Selling (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={sellingRupees}
                    onChange={(e) => setSellingRupees(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Wholesale (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={wholesaleRupees}
                    onChange={(e) => setWholesaleRupees(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    MRP (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={mrpRupees}
                    onChange={(e) => setMrpRupees(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    GST (%)
                  </label>
                  <select
                    value={gstRate}
                    onChange={(e) => setGstRate(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  >
                    <option value={0}>0% (Exempt)</option>
                    <option value={5}>5%</option>
                    <option value={12}>12%</option>
                    <option value={18}>18%</option>
                    <option value={28}>28%</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    HSN Code
                  </label>
                  <input
                    required
                    value={hsnCode}
                    onChange={(e) => setHsnCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Unit</label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as ProductUnit)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  >
                    {(
                      ["kg", "gram", "litre", "ml", "piece", "packet", "box", "dozen"] as const
                    ).map((u) => (
                      <option key={u} value={u}>
                        {u.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Min Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={minStock}
                    onChange={(e) => setMinStock(Number(e.target.value) || 0)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {!editing && (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Opening Stock
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={openingStock}
                      onChange={(e) => setOpeningStock(Number(e.target.value) || 0)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Product Discount (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(Number(e.target.value) || 0)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="flex flex-col justify-end gap-1.5">
                  <label className="flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={trackBatches}
                      onChange={(e) => setTrackBatches(e.target.checked)}
                    />
                    Track Expiry Batches (FEFO)
                  </label>
                  <label className="flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                    />
                    Active for Billing
                  </label>
                </div>
              </div>

              {/* Product Image Picker & URL */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <label className="mb-1.5 block font-semibold text-slate-700">
                  Product Image (Preset or Custom URL)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <img
                    src={getProductImageUrl({
                      id: editing?.id,
                      name,
                      categoryName:
                        categories.find((c) => c.id === formCatId)?.name || "",
                      imageUrl,
                    })}
                    alt={name || "Product preview"}
                    className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-1"
                  />
                  <select
                    value={
                      PRODUCT_IMAGE_PRESETS.some((pr) => pr.url === imageUrl)
                        ? imageUrl
                        : ""
                    }
                    onChange={(e) => {
                      if (e.target.value) setImageUrl(e.target.value);
                    }}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium"
                  >
                    <option value="">Auto-match by product / category</option>
                    {PRODUCT_IMAGE_PRESETS.map((pr) => (
                      <option key={pr.url} value={pr.url}>
                        {pr.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="/images/products/atta.jpg or https://..."
                    className="min-w-[180px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Variants / Pack sizes */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-bold text-slate-800">
                    Pack Variants (Optional)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setVariants((prev) => [
                        ...prev,
                        {
                          label: "500 g Pack",
                          packSize: "500 g",
                          sku: `${sku}-V${prev.length + 1}`,
                          barcode: `${barcode}${prev.length + 1}`,
                          purchaseRupees: "40",
                          sellingRupees: "50",
                          wholesaleRupees: "48",
                          mrpRupees: "55",
                        },
                      ])
                    }
                    className="rounded-lg bg-white px-2.5 py-1 font-semibold text-teal-700 ring-1 ring-slate-200 hover:bg-teal-50"
                  >
                    + Add Variant
                  </button>
                </div>
                {variants.map((v, idx) => (
                  <div
                    key={idx}
                    className="mb-2 grid grid-cols-2 gap-2 rounded-lg bg-white p-2 sm:grid-cols-5"
                  >
                    <input
                      placeholder="Label"
                      value={v.label}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, label: e.target.value, packSize: e.target.value } : row
                          )
                        )
                      }
                      className="rounded border border-slate-200 px-2 py-1"
                    />
                    <input
                      placeholder="SKU"
                      value={v.sku}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, sku: e.target.value } : row
                          )
                        )
                      }
                      className="rounded border border-slate-200 px-2 py-1"
                    />
                    <input
                      placeholder="Barcode"
                      value={v.barcode}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, barcode: e.target.value } : row
                          )
                        )
                      }
                      className="rounded border border-slate-200 px-2 py-1"
                    />
                    <input
                      type="number"
                      placeholder="Sell ₹"
                      value={v.sellingRupees}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, sellingRupees: e.target.value, mrpRupees: e.target.value }
                              : row
                          )
                        )
                      }
                      className="rounded border border-slate-200 px-2 py-1"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setVariants((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded bg-rose-50 px-2 py-1 font-semibold text-rose-700"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              {editing && editing.priceHistory.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-1 font-bold text-slate-800">Price History</div>
                  {editing.priceHistory.slice(0, 4).map((ph) => (
                    <div key={ph.id} className="text-[11px] text-slate-500">
                      {new Date(ph.changedAt).toLocaleDateString("en-IN")} ·{" "}
                      {formatINR(ph.oldSellingPricePaise)} →{" "}
                      {formatINR(ph.newSellingPricePaise)} by {ph.changedBy}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800"
                >
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Barcode Label Generator & Print Sheet */}
      {barcodeProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Barcode Label Sheet — {barcodeProduct.name}
              </h3>
              <button
                type="button"
                onClick={() => setBarcodeProduct(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="print-only-container my-4 grid grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 p-3 text-center"
                >
                  <div className="line-clamp-1 text-xs font-bold text-slate-900">
                    {barcodeProduct.name}
                  </div>
                  <div className="my-1">
                    <BarcodeSvg code={barcodeProduct.barcode} height={38} />
                  </div>
                  <div className="text-xs font-bold text-slate-800">
                    MRP {formatINR(barcodeProduct.mrpPaise)} · Sale{" "}
                    {formatINR(barcodeProduct.sellingPricePaise)}
                  </div>
                </div>
              ))}
            </div>

              <div className="no-print flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
              >
                <Printer className="h-4 w-4" /> Print Labels
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Stock Modal */}
      {stockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Add Stock — {stockTarget.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Branch: {activeBranch?.name} ({activeBranch?.code}) · Current:{" "}
                  <strong>
                    {stockTarget.stockQuantity} {stockTarget.unit}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleQuickAddStock} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Entry Type
                  </label>
                  <select
                    value={stockType}
                    onChange={(e) =>
                      setStockType(e.target.value as typeof stockType)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                  >
                    <option value="purchase">Purchase Received (+)</option>
                    <option value="opening">Opening Stock (+)</option>
                    <option value="adjustment_in">Stock Adjustment (+)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Quantity ({stockTarget.unit})
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={stockQty}
                    onChange={(e) => setStockQty(Number(e.target.value) || 1)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Batch No (optional)
                  </label>
                  <input
                    value={stockBatchNo}
                    onChange={(e) => setStockBatchNo(e.target.value)}
                    placeholder="BAT-01"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Expiry Date (optional)
                  </label>
                  <input
                    type="date"
                    value={stockExpiry}
                    onChange={(e) => setStockExpiry(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Reason / Invoice Ref
                </label>
                <input
                  required
                  value={stockReason}
                  onChange={(e) => setStockReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStock}
                  className="rounded-xl bg-[#168447] px-5 py-2 font-bold text-white hover:bg-[#126b39] disabled:opacity-50"
                >
                  {savingStock ? "Adding…" : `Add +${stockQty} ${stockTarget.unit}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Add Stock Modal (great for newly added branches) */}
      {showBulkStock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Bulk Add Stock — {activeBranch?.name} ({activeBranch?.code})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Pre-filled with +20 for all out-of-stock products. Edit quantities or leave blank to skip.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkStock(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleBulkAddStock}
              className="mt-3 flex min-h-0 flex-1 flex-col gap-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  required
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder="Reason (e.g. Branch opening stock)"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, string> = {};
                    for (const p of products) next[p.id] = "25";
                    setBulkQuantities(next);
                  }}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Set All to +25
                </button>
              </div>

              <div className="flex-1 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {products.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-slate-900">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        Current: {p.stockQuantity} {p.unit} · {p.sku}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">+</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={bulkQuantities[p.id] ?? ""}
                        onChange={(e) =>
                          setBulkQuantities((prev) => ({
                            ...prev,
                            [p.id]: e.target.value,
                          }))
                        }
                        className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-bold"
                      />
                      <span className="w-12 text-[11px] text-slate-500">{p.unit}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowBulkStock(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStock}
                  className="rounded-xl bg-[#168447] px-5 py-2 font-bold text-white hover:bg-[#126b39] disabled:opacity-50"
                >
                  {savingStock ? "Saving Stock…" : "Save Bulk Stock"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
